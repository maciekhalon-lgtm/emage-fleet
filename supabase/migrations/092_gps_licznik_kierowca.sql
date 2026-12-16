-- ============================================================================
-- Emage FLEET — kontrola licznika z GPS także u kierowcy (uruchom po 091)
--  Kierowca nie widzi tabeli gps_odometer (tylko kierownik/serwis/mechanik). Ta funkcja zwraca ostatni dzienny
--  przebieg z GPS każdego auta (z ostatnich 5 dni) – aplikacja porównuje z nim wpisany licznik przy przejęciu,
--  zdaniu i tankowaniu i blokuje literówki (różnica > 3000 km), np. dodatkową cyfrę.
-- ============================================================================
create or replace function public.odo_gps_all() returns table(vehicle_id uuid, km numeric, day date)
language sql stable security definer set search_path = public as $$
  select distinct on (g.vehicle_id) g.vehicle_id, g.km::numeric, g.day
  from public.gps_odometer g
  where g.km > 0 and g.day >= current_date - 5
  order by g.vehicle_id, g.day desc
$$;
revoke all on function public.odo_gps_all() from public, anon;
grant execute on function public.odo_gps_all() to authenticated;
