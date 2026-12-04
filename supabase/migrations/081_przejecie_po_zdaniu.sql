-- ============================================================================
-- 081: przejęcie wpisane dopiero po zdaniu auta
--  Godzina przejęcia (pickup_ts) to chwila wpisu. Gdy ktoś uzupełnia przejęcie po zdaniu, wychodziło
--  „przejęcie później niż zdanie” i dzień wypadał z karty pracy. Teraz w takim wypadku przejęcie dostaje
--  godzinę zdania, a funkcja karty pracy bierze początek zmiany z GPS.
-- ============================================================================
create or replace function public.bookings_odo_ts() returns trigger
language plpgsql as $$
begin
  if new.pickup_km is not null and (tg_op = 'INSERT' or old.pickup_km is null) then new.pickup_ts := now();
  elsif tg_op = 'UPDATE' then new.pickup_ts := coalesce(old.pickup_ts, new.pickup_ts); end if;
  if new.return_km is not null and (tg_op = 'INSERT' or old.return_km is null) then new.return_ts := now();
  elsif tg_op = 'UPDATE' then new.return_ts := coalesce(old.return_ts, new.return_ts); end if;
  if new.pickup_ts is not null and new.return_ts is not null and new.pickup_ts > new.return_ts then new.pickup_ts := new.return_ts; end if;
  return new;
end $$;
