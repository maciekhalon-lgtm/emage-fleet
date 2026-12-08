-- ============================================================================
-- Emage FLEET — 083: palety (trasa Gdańsk) – stan magazynu i rozliczenie miesięczne (uruchom po 082)
--
-- • routes.pallets – trasa, na której kierowca przy zdaniu auta wpisuje przywiezione palety (domyślnie trasy „Gdańsk”).
-- • pallet_moves – ruchy palet: przyjecie (kierowca przy zdaniu albo kierownik), wydanie (kierownik: komu),
--   korekta (inwentaryzacja – może być na minus). Osobno palety EUR i jednorazowe. Stan = suma ruchów.
-- ============================================================================
alter table public.routes add column if not exists pallets boolean not null default false;
update public.routes set pallets = true where name ilike '%gdańsk%' or name ilike '%gdansk%' or code ilike '%gda%';

create table if not exists public.pallet_moves (
  id         uuid primary key default gen_random_uuid(),
  date       date not null default current_date,
  kind       text not null check (kind in ('przyjecie','wydanie','korekta')),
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
  constraint pallet_moves_qty check (kind = 'korekta' or (eur >= 0 and jedn >= 0 and eur + jedn > 0))
);
create index if not exists pallet_moves_date on public.pallet_moves(date);
-- jedno przyjęcie na jedno zdanie auta (drugie kliknięcie / druga osoba z obsady nie doda palet drugi raz)
create unique index if not exists pallet_moves_one_per_booking on public.pallet_moves(booking_id) where kind = 'przyjecie' and booking_id is not null;

alter table public.pallet_moves enable row level security;
grant select, insert, update, delete on public.pallet_moves to authenticated;
drop policy if exists pallet_moves_fleet on public.pallet_moves;
create policy pallet_moves_fleet on public.pallet_moves for all using (public.is_fleet()) with check (public.is_fleet());
drop policy if exists pallet_moves_own_select on public.pallet_moves;
create policy pallet_moves_own_select on public.pallet_moves for select using (created_by = auth.uid());
drop policy if exists pallet_moves_driver_insert on public.pallet_moves;
create policy pallet_moves_driver_insert on public.pallet_moves for insert
  with check (public.app_role() = 'kierowca' and created_by = auth.uid() and kind = 'przyjecie' and driver_id = public.app_driver_id());
