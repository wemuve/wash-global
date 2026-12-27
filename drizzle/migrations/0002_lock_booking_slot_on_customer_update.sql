CREATE OR REPLACE FUNCTION public.enforce_booking_integrity()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_min numeric;
  v_is_staff boolean := auth.uid() IS NOT NULL AND (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'manager'));
BEGIN
  IF current_user NOT IN ('anon','authenticated') OR v_is_staff THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.status := 'pending';
    NEW.discount_amount := 0;
    IF NEW.service_id IS NOT NULL THEN
      SELECT s.base_price * COALESCE((SELECT p.price_multiplier FROM package_tiers p WHERE p.id = NEW.package_id AND p.is_active), 1)
        INTO v_min FROM services s WHERE s.id = NEW.service_id AND s.is_active;
      IF v_min IS NULL THEN RAISE EXCEPTION 'Unknown service'; END IF;
      IF NEW.total_amount IS NULL OR NEW.total_amount < v_min THEN NEW.total_amount := v_min; END IF;
    END IF;
    IF NEW.total_amount IS NULL OR NEW.total_amount < 0 OR NEW.total_amount > 100000 THEN
      RAISE EXCEPTION 'Invalid booking amount';
    END IF;
  ELSE
    NEW.total_amount := OLD.total_amount;
    NEW.discount_amount := OLD.discount_amount;
    NEW.scheduled_date := OLD.scheduled_date;
    NEW.scheduled_time := OLD.scheduled_time;
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'cancelled' THEN
      NEW.status := OLD.status;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
REVOKE EXECUTE ON FUNCTION public.enforce_booking_integrity() FROM PUBLIC, anon, authenticated;