-- ============================================================================
-- Emage FLEET — 087: zlecenia transportowe (uruchom po 086)
--   kind = 'przyjete' – zlecenie od klienta dla nas (wykonujemy własnym autem i kierowcą)
--   kind = 'zlecone'  – nasze zlecenie dla przewoźnika zewnętrznego
-- Numer ZT/RRRR/NNN (wspólna numeracja w roku). Punkty trasy (załadunki / rozładunki) w stops:
--   [{type:'zaladunek'|'rozladunek', date, time, name, address, lat, lng, clientId, note}]
-- Ze zlecenia: trasa w Planerze (plan_id) z linkami śledzenia oraz list przewozowy (waybill_id).
-- Tylko kierownik floty.
-- ============================================================================
create table if not exists public.transport_orders (
  id              uuid primary key default gen_random_uuid(),
  no              text,
  kind            text not null default 'przyjete' check (kind in ('przyjete','zlecone')),
  status          text not null default 'nowe' check (status in ('nowe','potwierdzone','w_realizacji','zrealizowane','anulowane')),
  date            date not null default current_date,
  ref_no          text,
  party_name      text,
  party_nip       text,
  party_address   text,
  party_contact   text,
  stops           jsonb not null default '[]',
  goods           text,
  pallets         integer,
  weight_kg       numeric,
  loading_meters  numeric,
  price           numeric,
  currency        text not null default 'PLN',
  payment_days    integer,
  vehicle_id      uuid references public.vehicles(id) on delete set null,
  driver_id       uuid references public.drivers(id) on delete set null,
  carrier_plates  text,
  carrier_driver  text,
  terms           text,
  note            text,
  plan_id         uuid,
  waybill_id      uuid,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists transport_orders_no on public.transport_orders(no) where no is not null;
alter table public.transport_orders enable row level security;
grant select, insert, update, delete on public.transport_orders to authenticated;
drop policy if exists transport_orders_fleet on public.transport_orders;
create policy transport_orders_fleet on public.transport_orders for all using (public.is_fleet()) with check (public.is_fleet());

create or replace function public.transport_order_no() returns trigger
language plpgsql security definer set search_path = public as $$
declare y text := to_char(coalesce(new.date, current_date), 'YYYY'); n int;
begin
  if tg_op = 'UPDATE' then new.updated_at := now(); new.no := old.no; return new; end if;
  if new.no is not null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('transport_order_no' || y));
  select coalesce(max(substring(no from '^ZT/' || y || '/([0-9]+)$')::int), 0) + 1 into n from public.transport_orders where no like 'ZT/' || y || '/%';
  new.no := 'ZT/' || y || '/' || lpad(n::text, 3, '0');
  return new;
end $$;
drop trigger if exists transport_orders_no on public.transport_orders;
create trigger transport_orders_no before insert or update on public.transport_orders for each row execute function public.transport_order_no();
