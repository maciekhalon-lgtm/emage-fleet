-- ============================================================================
-- Emage FLEET — tankowania wykryte z GPS (poziom paliwa Geotab) (uruchom po 093)
--  • fuel_fills – skok poziomu paliwa w górę = tankowanie (czas, miejsce, ok. litrów). Wykrywa funkcja „powiadomienia”
--    co 15 minut (tryb work, razem z upustami), porównuje z wpisanymi tankowaniami i transakcjami kart paliwowych.
--  • status: nowe → wpisane (jest wpis kierowcy) / karta (jest transakcja z karty) / brak (po czasie na wpis – alert dla
--    kierownika) → prosba (kierownik poprosił kierowcę o uzupełnienie) → wpisane; albo zaakceptowane (kierownik: bez wpisu OK).
--  • Prośba do kierowcy: push + baner w aplikacji kierowcy z przyciskiem „Dodaj tankowanie”.
--  • settings 'fuelFill': {on, minL (próg litrów), graceMin (ile minut kierowca ma na wpis)}.
-- ============================================================================
create table if not exists public.fuel_fills (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  driver_id uuid references public.drivers(id) on delete set null,
  at timestamptz not null,
  lat double precision, lng double precision, place text,
  litres numeric, pct_before numeric, pct_after numeric,
  status text not null default 'nowe' check (status in ('nowe','wpisane','karta','brak','prosba','zaakceptowane')),
  cost_id uuid references public.costs(id) on delete set null,
  card_row_id uuid,
  alerted_at timestamptz, asked_at timestamptz, asked_by uuid, decided_by uuid, decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (vehicle_id, at)
);
create index if not exists fuel_fills_status on public.fuel_fills (status, at desc);
alter table public.fuel_fills enable row level security;
drop policy if exists fuel_fills_staff on public.fuel_fills;
create policy fuel_fills_staff on public.fuel_fills for select using (public.is_fleet() or public.app_role() in ('serwis'));
drop policy if exists fuel_fills_fleet_upd on public.fuel_fills;
create policy fuel_fills_fleet_upd on public.fuel_fills for update using (public.is_fleet()) with check (public.is_fleet());
-- kierowca widzi tylko prośby o uzupełnienie swoich tankowań
drop policy if exists fuel_fills_driver on public.fuel_fills;
create policy fuel_fills_driver on public.fuel_fills for select using (driver_id = public.app_driver_id() and status = 'prosba');
grant select, update on public.fuel_fills to authenticated;

insert into public.settings (key, value) values ('fuelFill', '{"on":true,"minL":15,"graceMin":120}'::jsonb) on conflict (key) do nothing;

-- prośba kierownika → push do kierowcy
create or replace function public.fuel_fill_ask() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare uid uuid[]; pl text; t text;
begin
  if new.status = 'prosba' and old.status is distinct from 'prosba' and new.driver_id is not null then
    select array_agg(p.id) into uid from public.profiles p where p.driver_id = new.driver_id and p.status = 'active';
    select plate into pl from public.vehicles where id = new.vehicle_id;
    t := to_char(new.at at time zone 'Europe/Warsaw', 'DD.MM HH24:MI');
    if uid is not null then
      begin perform private.push(null, uid, 'Dodaj tankowanie', coalesce(pl, '') || ' · ' || t || ' · ok. ' || round(coalesce(new.litres, 0)) || ' l – kierownik prosi o wpis tankowania', 'fill-' || new.id); exception when others then null; end;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists fuel_fills_ask on public.fuel_fills;
create trigger fuel_fills_ask after update of status on public.fuel_fills for each row execute function public.fuel_fill_ask();

alter table public.events drop constraint if exists events_kind_check;
alter table public.events add constraint events_kind_check check (kind in ('zdanie','tankowanie','usterka','karta','zmiana','bak','upust','mechanik','magazyn','list','tank_gps'));

do $$ begin
  alter publication supabase_realtime add table public.fuel_fills;
exception when duplicate_object then null; when undefined_object then null; end $$;
