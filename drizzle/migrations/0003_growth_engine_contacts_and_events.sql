CREATE OR REPLACE FUNCTION public.normalize_phone_e164(p_phone text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE d text; plus boolean;
BEGIN
  IF p_phone IS NULL THEN RETURN NULL; END IF;
  plus := btrim(p_phone) LIKE '+%';
  d := regexp_replace(p_phone, '\D', '', 'g');
  IF d LIKE '00%' THEN d := substr(d, 3); plus := true; END IF;
  IF d ~ '^260\d{9}$' THEN RETURN '+' || d; END IF;
  IF plus AND d ~ '^[1-9]\d{7,14}$' THEN RETURN '+' || d; END IF;
  IF d ~ '^0\d{9}$' THEN RETURN '+260' || substr(d, 2); END IF;
  IF d ~ '^[79]\d{8}$' THEN RETURN '+260' || d; END IF;
  RETURN NULL;
END $$;

CREATE TABLE public.marketing_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164 text NOT NULL UNIQUE,
  email text,
  first_name text,
  last_name text,
  company_name text,
  customer_type text CHECK (customer_type IN ('residential','commercial','corporate','construction','institutional','property_management','other')),
  location text,
  preferred_channel text CHECK (preferred_channel IN ('whatsapp','email','phone')),
  service_interests text[] NOT NULL DEFAULT '{}',
  lead_source text,
  lifecycle_stage text NOT NULL DEFAULT 'lead' CHECK (lifecycle_stage IN ('lead','booked','customer')),
  email_marketing_ok boolean NOT NULL DEFAULT false,
  whatsapp_marketing_ok boolean NOT NULL DEFAULT false,
  consent_at timestamptz,
  consent_source text,
  consent_version text,
  opted_out_at timestamptz,
  last_interaction_at timestamptz NOT NULL DEFAULT now(),
  mautic_contact_id bigint,
  mautic_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.marketing_contacts TO authenticated;
GRANT ALL ON public.marketing_contacts TO service_role;
ALTER TABLE public.marketing_contacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff can view marketing contacts" ON public.marketing_contacts FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'manager'::public.app_role));
CREATE POLICY "Staff can update marketing contacts" ON public.marketing_contacts FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'manager'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'manager'::public.app_role));
CREATE INDEX marketing_contacts_email_idx ON public.marketing_contacts (lower(email));
CREATE TRIGGER marketing_contacts_updated_at BEFORE UPDATE ON public.marketing_contacts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.marketing_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL CHECK (event_type IN ('lead.created','lead.updated','quote.requested','quote.created','quote.sent','quote.accepted','quote.rejected','booking.requested','booking.confirmed','booking.cancelled','job.started','job.completed','invoice.issued','invoice.paid','customer.reviewed','customer.opted_out','customer.service_due')),
  dedupe_key text NOT NULL UNIQUE,
  contact_id uuid REFERENCES public.marketing_contacts(id) ON DELETE CASCADE,
  reference_type text,
  reference_id uuid,
  service_category text,
  status_value text,
  source_system text NOT NULL DEFAULT 'wewash-website',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  sync_status text NOT NULL DEFAULT 'pending' CHECK (sync_status IN ('pending','processing','sent','failed','skipped')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  last_error text,
  synced_at timestamptz
);
GRANT SELECT ON public.marketing_events TO authenticated;
GRANT ALL ON public.marketing_events TO service_role;
ALTER TABLE public.marketing_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff can view marketing events" ON public.marketing_events FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'manager'::public.app_role));
CREATE INDEX marketing_events_contact_idx ON public.marketing_events (contact_id);
CREATE INDEX marketing_events_due_idx ON public.marketing_events (sync_status, next_attempt_at);
CREATE INDEX marketing_events_occurred_idx ON public.marketing_events (occurred_at DESC);

CREATE OR REPLACE FUNCTION public.marketing_upsert_contact(
  p_phone text, p_email text, p_name text, p_company text, p_customer_type text, p_services text[], p_source text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_phone text := public.normalize_phone_e164(p_phone); v_id uuid; v_name text := btrim(coalesce(p_name, ''));
  v_first text; v_last text;
BEGIN
  IF v_phone IS NULL THEN RETURN NULL; END IF;
  v_first := nullif(split_part(v_name, ' ', 1), '');
  v_last := nullif(btrim(substr(v_name, length(split_part(v_name, ' ', 1)) + 1)), '');
  INSERT INTO public.marketing_contacts AS mc (phone_e164, email, first_name, last_name, company_name, customer_type, service_interests, lead_source)
  VALUES (v_phone, nullif(lower(btrim(p_email)), ''), v_first, v_last, nullif(btrim(p_company), ''), p_customer_type,
          coalesce(array_remove(p_services, NULL), '{}'), nullif(btrim(p_source), ''))
  ON CONFLICT (phone_e164) DO UPDATE SET
    email = coalesce(excluded.email, mc.email),
    first_name = coalesce(excluded.first_name, mc.first_name),
    last_name = coalesce(excluded.last_name, mc.last_name),
    company_name = coalesce(excluded.company_name, mc.company_name),
    customer_type = coalesce(excluded.customer_type, mc.customer_type),
    service_interests = ARRAY(SELECT DISTINCT s FROM unnest(mc.service_interests || excluded.service_interests) s WHERE s IS NOT NULL AND s <> ''),
    lead_source = coalesce(mc.lead_source, excluded.lead_source),
    last_interaction_at = now()
  RETURNING mc.id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.marketing_log_event(
  p_type text, p_key text, p_contact uuid, p_ref_type text, p_ref_id uuid, p_service text, p_status text, p_payload jsonb
) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.marketing_events (event_type, dedupe_key, contact_id, reference_type, reference_id, service_category, status_value, payload)
  VALUES (p_type, p_key, p_contact, p_ref_type, p_ref_id, p_service, p_status, coalesce(p_payload, '{}'::jsonb))
  ON CONFLICT (dedupe_key) DO NOTHING;
$$;

CREATE OR REPLACE FUNCTION public.marketing_on_lead() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_contact uuid;
BEGIN
  BEGIN
    v_contact := public.marketing_upsert_contact(NEW.customer_phone, NEW.customer_email, NEW.customer_name, NEW.company_name,
      CASE NEW.user_type::text WHEN 'home' THEN 'residential' WHEN 'business' THEN 'commercial' WHEN 'government' THEN 'institutional' END,
      NEW.service_interest, NEW.source);
    PERFORM public.marketing_log_event('lead.created', 'lead.created:' || NEW.id, v_contact, 'lead', NEW.id,
      NEW.service_interest[1], NEW.status::text,
      jsonb_strip_nulls(jsonb_build_object('source', NEW.source, 'utm_source', NEW.utm_source, 'utm_medium', NEW.utm_medium, 'utm_campaign', NEW.utm_campaign)));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'marketing_on_lead skipped: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
CREATE TRIGGER marketing_lead_created AFTER INSERT ON public.leads FOR EACH ROW EXECUTE FUNCTION public.marketing_on_lead();

CREATE OR REPLACE FUNCTION public.marketing_on_booking() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_contact uuid; v_service text; v_event text;
BEGIN
  BEGIN
    SELECT name INTO v_service FROM public.services WHERE id = NEW.service_id;
    v_contact := public.marketing_upsert_contact(NEW.customer_phone, NEW.customer_email, NEW.customer_name, NEW.company_name,
      CASE NEW.customer_type::text WHEN 'home' THEN 'residential' WHEN 'business' THEN 'commercial' WHEN 'government' THEN 'institutional' END,
      CASE WHEN v_service IS NULL THEN NULL ELSE ARRAY[v_service] END, NEW.source);
    IF TG_OP = 'INSERT' THEN
      v_event := 'booking.requested';
    ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
      v_event := CASE NEW.status::text WHEN 'confirmed' THEN 'booking.confirmed' WHEN 'cancelled' THEN 'booking.cancelled'
                 WHEN 'in_progress' THEN 'job.started' WHEN 'completed' THEN 'job.completed' END;
    END IF;
    IF v_event IS NOT NULL THEN
      PERFORM public.marketing_log_event(v_event, v_event || ':' || NEW.id, v_contact, 'booking', NEW.id, v_service, NEW.status::text,
        jsonb_strip_nulls(jsonb_build_object('scheduled_date', NEW.scheduled_date, 'scheduled_time', NEW.scheduled_time, 'source', NEW.source)));
      IF v_contact IS NOT NULL AND v_event IN ('booking.requested', 'booking.confirmed') THEN
        UPDATE public.marketing_contacts SET lifecycle_stage = 'booked' WHERE id = v_contact AND lifecycle_stage = 'lead';
      ELSIF v_contact IS NOT NULL AND v_event = 'job.completed' THEN
        UPDATE public.marketing_contacts SET lifecycle_stage = 'customer' WHERE id = v_contact;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'marketing_on_booking skipped: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
CREATE TRIGGER marketing_booking_events AFTER INSERT OR UPDATE OF status ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.marketing_on_booking();

CREATE OR REPLACE FUNCTION public.marketing_on_quote() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_contact uuid; v_event text;
BEGIN
  BEGIN
    v_contact := public.marketing_upsert_contact(NEW.customer_phone, NEW.customer_email, NEW.customer_name, NULL, NULL, NULL, 'quote');
    IF TG_OP = 'INSERT' THEN
      PERFORM public.marketing_log_event('quote.created', 'quote.created:' || NEW.id, v_contact, 'quote', NEW.id, NULL, NEW.status,
        jsonb_strip_nulls(jsonb_build_object('quote_number', NEW.quote_number)));
    ELSE
      IF OLD.sent_at IS NULL AND NEW.sent_at IS NOT NULL THEN
        PERFORM public.marketing_log_event('quote.sent', 'quote.sent:' || NEW.id, v_contact, 'quote', NEW.id, NULL, NEW.status,
          jsonb_strip_nulls(jsonb_build_object('quote_number', NEW.quote_number, 'valid_until', NEW.valid_until)));
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('accepted', 'rejected') THEN
        v_event := 'quote.' || NEW.status;
        PERFORM public.marketing_log_event(v_event, v_event || ':' || NEW.id, v_contact, 'quote', NEW.id, NULL, NEW.status,
          jsonb_strip_nulls(jsonb_build_object('quote_number', NEW.quote_number)));
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'marketing_on_quote skipped: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
CREATE TRIGGER marketing_quote_events AFTER INSERT OR UPDATE OF status, sent_at ON public.quotes FOR EACH ROW EXECUTE FUNCTION public.marketing_on_quote();

CREATE OR REPLACE FUNCTION public.marketing_on_invoice() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_contact uuid;
BEGIN
  BEGIN
    v_contact := public.marketing_upsert_contact(NEW.customer_phone, NEW.customer_email, NEW.customer_name, NULL, NULL, NULL, 'invoice');
    IF TG_OP = 'INSERT' THEN
      PERFORM public.marketing_log_event('invoice.issued', 'invoice.issued:' || NEW.id, v_contact, 'invoice', NEW.id, NULL, NEW.status,
        jsonb_strip_nulls(jsonb_build_object('invoice_number', NEW.invoice_number)));
    ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'paid' THEN
      PERFORM public.marketing_log_event('invoice.paid', 'invoice.paid:' || NEW.id, v_contact, 'invoice', NEW.id, NULL, NEW.status,
        jsonb_strip_nulls(jsonb_build_object('invoice_number', NEW.invoice_number)));
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'marketing_on_invoice skipped: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
CREATE TRIGGER marketing_invoice_events AFTER INSERT OR UPDATE OF status ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.marketing_on_invoice();

-- An opt-out always removes both permissions and is recorded once.
CREATE OR REPLACE FUNCTION public.marketing_on_opt_out() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.opted_out_at IS NOT NULL THEN
    NEW.email_marketing_ok := false;
    NEW.whatsapp_marketing_ok := false;
    IF OLD.opted_out_at IS NULL THEN
      PERFORM public.marketing_log_event('customer.opted_out', 'customer.opted_out:' || NEW.id || ':' || extract(epoch FROM NEW.opted_out_at)::bigint,
        NEW.id, 'contact', NEW.id, NULL, 'opted_out', '{}'::jsonb);
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER marketing_contact_opt_out BEFORE UPDATE ON public.marketing_contacts FOR EACH ROW EXECUTE FUNCTION public.marketing_on_opt_out();

-- Visitors may only add permission for a number they have just used on a form; never read, never undo an opt-out.
CREATE OR REPLACE FUNCTION public.record_marketing_consent(p_phone text, p_email_ok boolean, p_whatsapp_ok boolean, p_source text, p_version text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_phone text := public.normalize_phone_e164(p_phone); v_id uuid; v_email boolean; v_wa boolean;
BEGIN
  IF v_phone IS NULL OR NOT (coalesce(p_email_ok, false) OR coalesce(p_whatsapp_ok, false)) THEN RETURN false; END IF;
  UPDATE public.marketing_contacts SET
    email_marketing_ok = email_marketing_ok OR coalesce(p_email_ok, false),
    whatsapp_marketing_ok = whatsapp_marketing_ok OR coalesce(p_whatsapp_ok, false),
    consent_at = now(),
    consent_source = left(coalesce(p_source, 'website'), 60),
    consent_version = left(coalesce(p_version, 'unknown'), 40)
  WHERE phone_e164 = v_phone AND opted_out_at IS NULL AND last_interaction_at > now() - interval '30 minutes'
  RETURNING id, email_marketing_ok, whatsapp_marketing_ok INTO v_id, v_email, v_wa;
  IF v_id IS NULL THEN RETURN false; END IF;
  PERFORM public.marketing_log_event('lead.updated', 'consent:' || v_id || ':' || v_email || ':' || v_wa, v_id, 'contact', v_id, NULL, 'consent_given',
    jsonb_build_object('email_marketing_ok', v_email, 'whatsapp_marketing_ok', v_wa));
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.marketing_claim_events(p_limit integer DEFAULT 20)
RETURNS SETOF public.marketing_events LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.marketing_events e SET sync_status = 'processing', locked_at = now()
  WHERE e.id IN (
    SELECT id FROM public.marketing_events
    WHERE (sync_status = 'pending' AND next_attempt_at <= now())
       OR (sync_status = 'processing' AND locked_at < now() - interval '10 minutes')
    ORDER BY occurred_at LIMIT least(greatest(p_limit, 1), 50) FOR UPDATE SKIP LOCKED)
  RETURNING e.*;
$$;

REVOKE ALL ON FUNCTION public.marketing_upsert_contact(text, text, text, text, text, text[], text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketing_log_event(text, text, uuid, text, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketing_claim_events(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketing_on_lead() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketing_on_booking() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketing_on_quote() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketing_on_invoice() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketing_on_opt_out() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_marketing_consent(text, boolean, boolean, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.marketing_claim_events(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_marketing_consent(text, boolean, boolean, text, text) TO anon, authenticated;