ALTER POLICY "Staff can view marketing contacts" ON public.marketing_contacts
  USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) OR (select public.has_role((select auth.uid()), 'manager'::public.app_role)));
ALTER POLICY "Staff can update marketing contacts" ON public.marketing_contacts
  USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) OR (select public.has_role((select auth.uid()), 'manager'::public.app_role)))
  WITH CHECK ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) OR (select public.has_role((select auth.uid()), 'manager'::public.app_role)));
ALTER POLICY "Staff can view marketing events" ON public.marketing_events
  USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) OR (select public.has_role((select auth.uid()), 'manager'::public.app_role)));