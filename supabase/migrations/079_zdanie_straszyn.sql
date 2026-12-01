-- ============================================================================
-- Emage FLEET — zdanie auta „Straszyn” (uruchom po 078)
--  return_place: gdzie zdano auto – baza / straszyn / dom (return_home zostaje: true = pod domem kierowcy).
-- ============================================================================
alter table public.bookings add column if not exists return_place text;
alter table public.bookings drop constraint if exists bookings_return_place_check;
alter table public.bookings add constraint bookings_return_place_check check (return_place is null or return_place in ('baza','straszyn','dom'));
update public.bookings set return_place = case when return_home then 'dom' else 'baza' end where return_km is not null and return_place is null;

create or replace function public.event_booking() returns trigger
language plpgsql security definer set search_path = public, private as $$
begin
  if new.return_km is not null and (tg_op = 'INSERT' or old.return_km is null) then
    perform private.event_add('zdanie', new.vehicle_id, new.driver_id,
      private.drv_name(new.driver_id) || ' zdał(a) ' || private.plate(new.vehicle_id)
        || case when new.return_home then ' pod domem' when new.return_place = 'straszyn' then ' w Straszynie' else ' na bazę' end,
      to_char(new.return_km, 'FM999G999G999') || ' km'
        || case when new.return_fuel = 100 then ' · bak pełny' when new.return_fuel is not null then ' · bak niepełny' else '' end
        || coalesce(' · ' || nullif(new.return_note, ''), ''), new.id, false);
  end if;
  return null;
end $$;
