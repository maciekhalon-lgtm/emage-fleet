-- ============================================================================
-- Emage FLEET — 083: palety z trasy Gdańsk (uruchom po 082)
--
-- Kierowca odbiera palety na magazynie w Gdańsku (wpisuje: ile zabrał), na bazie jest przeładunek – część jedzie dalej,
-- część zostaje u nas (przy zdaniu auta wpisuje: ile zostało na aucie). Palety, które zostały u nas, trzeba oddać do Gdańska.
--   zabrane  – wyjechało z Gdańska (licznik miesięczny, nie zmienia salda)
--   zostalo  – zostało u nas → zwiększa saldo „do oddania”
--   oddane   – oddane do Gdańska (wpisuje kierownik) → zmniejsza saldo
--   korekta  – poprawka salda (inwentaryzacja, może być na minus)
-- Osobno palety EUR i jednorazowe. routes.pallets = trasa, na której kierowca wpisuje palety (domyślnie Gdańsk).
-- ============================================================================
alter table public.routes add column if not exists pallets boolean not null default false;
update public.routes set pallets = true where name ilike '%gdańsk%' or name ilike '%gdansk%';

create table if not exists public.pallet_moves (
  id         uuid primary key default gen_random_uuid(),
  date       date not null default current_date,
  kind       text not null check (kind in ('zabrane','zostalo','oddane','korekta')),
  eur        integer not null default 0,
  jedn       integer not null default 0,
  booking_id uuid references public.bookings(id) on delete set null,
  vehicle_id uuid references public.vehicles(id) on delete set null,
  driver_id  uuid references public.drivers(id) on delete set null,
  route_id   uuid references public.routes(id) on delete set null,
  recipient  text,
  note       text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint pallet_moves_qty check (
    kind = 'korekta' or (eur >= 0 and jedn >= 0 and eur <= 999 and jedn <= 999 and (kind <> 'oddane' or eur + jedn > 0)))
);
create index if not exists pallet_moves_date on public.pallet_moves(date);
-- na jeden przejazd (przejęcie auta) jeden wpis „zabrane” i jeden „zostało”
create unique index if not exists pallet_moves_one_per_booking on public.pallet_moves(booking_id, kind) where kind in ('zabrane','zostalo') and booking_id is not null;

alter table public.pallet_moves enable row level security;
grant select, insert, update, delete on public.pallet_moves to authenticated;
drop policy if exists pallet_moves_fleet on public.pallet_moves;
create policy pallet_moves_fleet on public.pallet_moves for all using (public.is_fleet()) with check (public.is_fleet());
drop policy if exists pallet_moves_own_select on public.pallet_moves;
create policy pallet_moves_own_select on public.pallet_moves for select using (created_by = auth.uid());
drop policy if exists pallet_moves_driver_insert on public.pallet_moves;
create policy pallet_moves_driver_insert on public.pallet_moves for insert
  with check (public.app_role() = 'kierowca' and created_by = auth.uid() and kind in ('zabrane','zostalo') and driver_id = public.app_driver_id());
-- kierowca może poprawić swój wpis „zabrane” tego samego dnia (pomyłka przy wpisywaniu)
drop policy if exists pallet_moves_driver_update on public.pallet_moves;
create policy pallet_moves_driver_update on public.pallet_moves for update
  using (public.app_role() = 'kierowca' and created_by = auth.uid() and kind = 'zabrane' and date >= current_date - 1)
  with check (public.app_role() = 'kierowca' and created_by = auth.uid() and kind = 'zabrane' and driver_id = public.app_driver_id());
