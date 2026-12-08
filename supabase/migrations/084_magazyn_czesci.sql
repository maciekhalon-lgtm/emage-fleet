-- ============================================================================
-- Emage FLEET — 084: magazyn części do busów (uruchom po 083)
--
-- • parts – części na stanie (filtry, oleje, klocki…): stan, próg zamówienia, pasuje do modeli aut.
-- • part_moves – ruchy: dostawa (+), zuzycie (−, na auto), korekta (±). Stan części liczy trigger z ruchów.
-- • mech_reports.parts – mechanik przy „Wykonane/Naprawione” zaznacza użyte części [{partId, qty}];
--   ze stanu schodzą dopiero po potwierdzeniu przez kierownika floty (trigger przy zmianie statusu na „zatwierdzone”).
-- • Gdy stan spadnie do progu zamówienia → dzwonek + telefon kierownika floty („Zamów: filtr oleju – zostało 2 szt.”).
-- Zmieniać magazyn (części, dostawy, korekty) może tylko kierownik floty; mechanik i kierownik serwisu widzą stan.
-- ============================================================================
create table if not exists public.parts (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  code       text,
  unit       text not null default 'szt',
  stock      numeric not null default 0,
  min_qty    numeric not null default 0,
  models     text[] not null default '{}',
  supplier   text,
  price      numeric,
  note       text,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.part_moves (
  id             uuid primary key default gen_random_uuid(),
  part_id        uuid not null references public.parts(id) on delete cascade,
  date           date not null default current_date,
  kind           text not null check (kind in ('dostawa','zuzycie','korekta')),
  qty            numeric not null,                   -- dostawa/zuzycie > 0, korekta ± (różnica)
  vehicle_id     uuid references public.vehicles(id) on delete set null,
  mech_report_id uuid references public.mech_reports(id) on delete set null,
  price          numeric,
  note           text,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  constraint part_moves_qty check (kind = 'korekta' or qty > 0)
);
create index if not exists part_moves_part on public.part_moves(part_id, date desc);
alter table public.mech_reports add column if not exists parts jsonb;

alter table public.parts enable row level security;
alter table public.part_moves enable row level security;
grant select, insert, update, delete on public.parts, public.part_moves to authenticated;
drop policy if exists parts_read on public.parts;
create policy parts_read on public.parts for select using (public.is_staff() or public.app_role() = 'mechanik');
drop policy if exists parts_fleet on public.parts;
create policy parts_fleet on public.parts for all using (public.is_fleet()) with check (public.is_fleet());
drop policy if exists part_moves_read on public.part_moves;
create policy part_moves_read on public.part_moves for select using (public.is_staff() or public.app_role() = 'mechanik');
drop policy if exists part_moves_fleet on public.part_moves;
create policy part_moves_fleet on public.part_moves for all using (public.is_fleet()) with check (public.is_fleet());

-- stan części = suma ruchów (trigger po każdej zmianie ruchu)
create or replace function public.part_moves_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare d numeric;
begin
  if tg_op in ('UPDATE','DELETE') then
    d := case old.kind when 'zuzycie' then old.qty else -old.qty end;
    update public.parts set stock = stock + d where id = old.part_id;
  end if;
  if tg_op in ('INSERT','UPDATE') then
    d := case new.kind when 'zuzycie' then -new.qty else new.qty end;
    update public.parts set stock = stock + d where id = new.part_id;
  end if;
  return null;
end $$;
drop trigger if exists part_moves_stock on public.part_moves;
create trigger part_moves_stock after insert or update or delete on public.part_moves for each row execute function public.part_moves_stock();

-- powiadomienie: stan spadł do progu zamówienia
alter table public.events drop constraint if exists events_kind_check;
alter table public.events add constraint events_kind_check check (kind in ('zdanie','tankowanie','usterka','karta','zmiana','bak','upust','mechanik','magazyn'));
create or replace function public.parts_low_alert() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare t text; b text;
begin
  if new.active and new.min_qty > 0 and new.stock <= new.min_qty and (old.stock > old.min_qty or old.min_qty <> new.min_qty and old.stock > new.min_qty) then
    t := 'Zamów: ' || new.name;
    b := 'Zostało ' || trim(to_char(new.stock, 'FM999G990D99')) || ' ' || new.unit || ' (próg zamówienia ' || trim(to_char(new.min_qty, 'FM999G990D99')) || ')' || coalesce(' · ' || nullif(new.supplier, ''), '');
    perform private.event_add('magazyn', null, null, t, b, new.id, false);
    begin perform private.push(array['floty'], null, left(t, 120), left(b, 140), 'part-' || new.id); exception when others then null; end;
  end if;
  return null;
end $$;
drop trigger if exists parts_low_alert on public.parts;
create trigger parts_low_alert after update of stock, min_qty on public.parts for each row execute function public.parts_low_alert();

-- potwierdzone zgłoszenie mechanika → zużycie części ze stanu (dokładnie raz)
create or replace function public.mech_reports_parts() returns trigger
language plpgsql security definer set search_path = public as $$
declare p jsonb;
begin
  if new.status = 'zatwierdzone' and old.status is distinct from 'zatwierdzone' and jsonb_typeof(new.parts) = 'array' then
    for p in select * from jsonb_array_elements(new.parts) loop
      if (p->>'qty')::numeric > 0 and exists (select 1 from public.parts where id = (p->>'partId')::uuid) then
        insert into public.part_moves (part_id, date, kind, qty, vehicle_id, mech_report_id, note, created_by)
        values ((p->>'partId')::uuid, new.done_date, 'zuzycie', (p->>'qty')::numeric, new.vehicle_id, new.id, left(coalesce(new.title, ''), 200), auth.uid());
      end if;
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists mech_reports_parts on public.mech_reports;
create trigger mech_reports_parts after update of status on public.mech_reports for each row execute function public.mech_reports_parts();
