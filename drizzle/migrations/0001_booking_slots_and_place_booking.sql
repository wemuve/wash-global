CREATE INDEX IF NOT EXISTS bookings_slot_idx ON public.bookings (scheduled_date, scheduled_time) WHERE status <> 'cancelled';
CREATE INDEX IF NOT EXISTS bookings_user_id_idx ON public.bookings (user_id);

CREATE OR REPLACE FUNCTION public.booking_slot_capacity()
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT greatest(1, least(50, coalesce((
    SELECT CASE WHEN (value #>> '{}') ~ '^[0-9]{1,2}$' THEN (value #>> '{}')::integer END
    FROM public.app_settings WHERE key = 'booking_slot_capacity'), 1)));
$$;

CREATE OR REPLACE FUNCTION public.booking_slots_for(p_date date)
RETURNS TABLE(slot text) LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT to_char(make_time(h, 0, 0), 'HH24:MI')
  FROM generate_series(
    CASE WHEN extract(isodow FROM p_date) = 7 THEN 8 ELSE 7 END,
    CASE WHEN extract(isodow FROM p_date) = 7 THEN 14 ELSE 15 END) AS h;
$$;

CREATE OR REPLACE FUNCTION public.get_booking_availability(p_date date)
RETURNS TABLE(slot text, available boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.slot,
    (p_date + s.slot::time) >= ((now() AT TIME ZONE 'Africa/Lusaka') + interval '2 hours')
    AND p_date <= ((now() AT TIME ZONE 'Africa/Lusaka')::date + 60)
    AND (SELECT count(*) FROM public.bookings b
         WHERE b.scheduled_date = p_date AND b.scheduled_time = s.slot AND b.status <> 'cancelled')
        < public.booking_slot_capacity()
  FROM public.booking_slots_for(p_date) s
  ORDER BY s.slot;
$$;

CREATE OR REPLACE FUNCTION public.place_booking(
  p_customer_name text,
  p_customer_phone text,
  p_customer_address text,
  p_scheduled_date date,
  p_scheduled_time text,
  p_total_amount numeric,
  p_customer_email text DEFAULT NULL,
  p_special_instructions text DEFAULT NULL,
  p_service_id uuid DEFAULT NULL,
  p_package_id uuid DEFAULT NULL,
  p_source text DEFAULT 'website',
  p_vehicle jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name text := btrim(coalesce(p_customer_name, ''));
  v_phone text := regexp_replace(coalesce(p_customer_phone, ''), '[\s\-()]', '', 'g');
  v_address text := btrim(coalesce(p_customer_address, ''));
  v_email text := nullif(btrim(coalesce(p_customer_email, '')), '');
  v_notes text := nullif(btrim(coalesce(p_special_instructions, '')), '');
  v_time text := btrim(coalesce(p_scheduled_time, ''));
  v_amount numeric := p_total_amount;
  v_min numeric;
  v_now timestamp := now() AT TIME ZONE 'Africa/Lusaka';
  v_vehicle jsonb := coalesce(p_vehicle, '{}'::jsonb);
  v_row public.bookings;
BEGIN
  IF length(v_name) < 2 OR length(v_name) > 100 THEN
    RAISE EXCEPTION 'Please enter your full name';
  END IF;
  IF v_phone !~ '^\+?[0-9]{9,15}$' THEN
    RAISE EXCEPTION 'Please enter a valid phone number';
  END IF;
  IF length(v_address) < 5 OR length(v_address) > 500 THEN
    RAISE EXCEPTION 'Please enter the service address';
  END IF;
  IF v_email IS NOT NULL AND (length(v_email) > 255 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN
    RAISE EXCEPTION 'Please enter a valid email address';
  END IF;
  IF v_notes IS NOT NULL AND length(v_notes) > 2000 THEN
    RAISE EXCEPTION 'Notes are too long';
  END IF;
  IF jsonb_typeof(v_vehicle) <> 'object' OR length(v_vehicle::text) > 2000 THEN
    RAISE EXCEPTION 'Invalid vehicle details';
  END IF;

  IF p_service_id IS NOT NULL THEN
    SELECT s.base_price * coalesce((SELECT p.price_multiplier FROM public.package_tiers p
                                    WHERE p.id = p_package_id AND p.is_active), 1)
      INTO v_min FROM public.services s WHERE s.id = p_service_id AND s.is_active;
    IF v_min IS NULL THEN RAISE EXCEPTION 'Unknown service'; END IF;
    IF v_amount IS NULL OR v_amount < v_min THEN v_amount := v_min; END IF;
  END IF;
  IF v_amount IS NULL OR v_amount < 0 OR v_amount > 100000 THEN
    RAISE EXCEPTION 'Invalid booking amount';
  END IF;

  IF p_scheduled_date IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.booking_slots_for(p_scheduled_date) s WHERE s.slot = v_time) THEN
    RAISE EXCEPTION 'That time is outside our working hours. Please choose another time.';
  END IF;
  IF (p_scheduled_date + v_time::time) < v_now + interval '2 hours' THEN
    RAISE EXCEPTION 'That time is too soon. Please choose a time at least 2 hours from now.';
  END IF;
  IF p_scheduled_date > v_now::date + 60 THEN
    RAISE EXCEPTION 'Bookings open up to 60 days ahead. Please choose an earlier date.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_scheduled_date::text || ' ' || v_time, 0));

  IF EXISTS (SELECT 1 FROM public.bookings b
             WHERE b.scheduled_date = p_scheduled_date AND b.scheduled_time = v_time
               AND b.status <> 'cancelled'
               AND regexp_replace(b.customer_phone, '[\s\-()]', '', 'g') = v_phone) THEN
    RAISE EXCEPTION 'You already have a booking at this time.';
  END IF;
  IF (SELECT count(*) FROM public.bookings b
      WHERE b.scheduled_date = p_scheduled_date AND b.scheduled_time = v_time
        AND b.status <> 'cancelled') >= public.booking_slot_capacity() THEN
    RAISE EXCEPTION 'That time has just been taken. Please choose another time.';
  END IF;

  INSERT INTO public.bookings (
    user_id, service_id, package_id, customer_name, customer_phone, customer_email, customer_address,
    scheduled_date, scheduled_time, total_amount, special_instructions, status, currency, source,
    discount_amount, vehicle_make, vehicle_model, vehicle_year, vehicle_color, vehicle_type,
    license_plate, parking_details, vehicle_notes, water_available, electricity_available
  ) VALUES (
    auth.uid(), p_service_id, CASE WHEN p_service_id IS NOT NULL THEN p_package_id END,
    v_name, v_phone, v_email, v_address,
    p_scheduled_date, v_time, round(v_amount, 2), v_notes, 'pending', 'ZMW',
    CASE WHEN p_source IN ('website', 'quote', 'dashboard') THEN p_source ELSE 'website' END,
    0,
    left(v_vehicle ->> 'vehicle_make', 50), left(v_vehicle ->> 'vehicle_model', 50),
    CASE WHEN (v_vehicle ->> 'vehicle_year') ~ '^(19|20)[0-9]{2}$' THEN (v_vehicle ->> 'vehicle_year')::integer END,
    left(v_vehicle ->> 'vehicle_color', 30), left(v_vehicle ->> 'vehicle_type', 30),
    left(v_vehicle ->> 'license_plate', 20), left(v_vehicle ->> 'parking_details', 300),
    left(v_vehicle ->> 'vehicle_notes', 500),
    CASE WHEN v_vehicle ? 'water_available' THEN (v_vehicle ->> 'water_available') = 'true' END,
    CASE WHEN v_vehicle ? 'electricity_available' THEN (v_vehicle ->> 'electricity_available') = 'true' END
  ) RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'customer_name', v_row.customer_name,
    'customer_phone', v_row.customer_phone,
    'customer_email', v_row.customer_email,
    'customer_address', v_row.customer_address,
    'scheduled_date', v_row.scheduled_date,
    'scheduled_time', v_row.scheduled_time,
    'total_amount', v_row.total_amount,
    'currency', v_row.currency,
    'status', v_row.status,
    'special_instructions', v_row.special_instructions,
    'vehicle_make', v_row.vehicle_make,
    'vehicle_model', v_row.vehicle_model,
    'vehicle_year', v_row.vehicle_year,
    'vehicle_color', v_row.vehicle_color,
    'vehicle_type', v_row.vehicle_type,
    'license_plate', v_row.license_plate
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.booking_slot_capacity() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.booking_slots_for(date) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_booking_availability(date) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.place_booking(text, text, text, date, text, numeric, text, text, uuid, uuid, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.booking_slot_capacity() TO service_role;
GRANT EXECUTE ON FUNCTION public.booking_slots_for(date) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_booking_availability(date) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.place_booking(text, text, text, date, text, numeric, text, text, uuid, uuid, text, jsonb) TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "Public can create bookings" ON public.bookings;
CREATE POLICY "Staff can create bookings" ON public.bookings
  FOR INSERT TO authenticated
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin'::app_role))
           OR (select public.has_role((select auth.uid()), 'manager'::app_role)));