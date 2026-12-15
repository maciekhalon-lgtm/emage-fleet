-- ============================================================================
-- Emage FLEET — Magazyn DOM i własne listy przewozowe kierowcy (uruchom po 090)
--  • drivers.home_wh – kierownik floty włącza wybranym kierowcom „Magazyn DOM i własne listy przewozowe”.
--  • return_scans.status 'dom' – zwroty zdane na wirtualny Magazyn DOM kierowcy (zostają u niego, czekają na list).
--  • Kierowca z włączoną opcją: widzi nadawców (settings 'waybill') i książkę odbiorców, wystawia i poprawia
--    swoje listy (tylko przed wydrukiem), drukuje je i anuluje. Dołącza do nich wyłącznie swoje zwroty z DOM.
--  • Numeracja wspólna z listami kierownika (funkcja waybill_no liczy wszystkie listy – security definer).
--  • Anulowanie listu wystawionego przez kierowcę: zwroty wracają do jego Magazynu DOM.
--  • Powiadomienie dla kierownika floty, gdy kierowca wystawi list.
-- ============================================================================
alter table public.drivers add column if not exists home_wh boolean not null default false;

create or replace function public.app_home_wh() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select d.home_wh and coalesce(d.active, true) from public.drivers d where d.id = public.app_driver_id()), false)
$$;
grant execute on function public.app_home_wh() to authenticated;

-- czy list wystawił kierowca (a nie kierownik / serwis)
create or replace function public.waybill_by_driver(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = uid and p.driver_id is not null and p.role = 'kierowca')
$$;

-- ---------- zwroty: status 'dom' ----------
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.return_scans'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%u_kierowcy%' loop
    execute format('alter table public.return_scans drop constraint %I', c);
  end loop;
end $$;
alter table public.return_scans add constraint return_scans_status_check check (status in ('u_kierowcy','dom','zdany'));

-- kierowca z Magazynem DOM: przenosi swoje zwroty u_kierowcy → dom, dołącza zwroty z DOM do swojego listu (→ zdany)
-- i odłącza je z powrotem (→ dom)
drop policy if exists return_scans_home_upd on public.return_scans;
create policy return_scans_home_upd on public.return_scans for update
  using (driver_id = public.app_driver_id() and public.app_home_wh()
         and (status = 'dom' or (status = 'zdany' and waybill_id in (select w.id from public.waybills w where w.created_by = auth.uid()))))
  with check (driver_id = public.app_driver_id() and status in ('dom','zdany')
         and (waybill_id is null or waybill_id in (select w.id from public.waybills w where w.created_by = auth.uid() and w.status <> 'anulowany'))
         and (status = 'zdany' or waybill_id is null));

-- ---------- listy przewozowe kierowcy ----------
drop policy if exists waybills_driver_sel on public.waybills;
create policy waybills_driver_sel on public.waybills for select using (created_by = auth.uid() and public.app_home_wh());
drop policy if exists waybills_driver_ins on public.waybills;
create policy waybills_driver_ins on public.waybills for insert with check (created_by = auth.uid() and public.app_home_wh());
drop policy if exists waybills_driver_upd on public.waybills;
create policy waybills_driver_upd on public.waybills for update using (created_by = auth.uid() and public.app_home_wh()) with check (created_by = auth.uid());

drop policy if exists waybill_recipients_driver on public.waybill_recipients;
create policy waybill_recipients_driver on public.waybill_recipients for select using (public.app_home_wh());

drop policy if exists settings_select_waybill on public.settings;
create policy settings_select_waybill on public.settings for select using (key = 'waybill' and public.app_home_wh());

-- strażnik: kierowca nie nadaje numeru sam, nie zmienia autora, a po wydruku może już tylko anulować
create or replace function public.waybill_driver_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_fleet() then return new; end if;
  if tg_op = 'INSERT' then
    new.no := null; new.created_by := auth.uid(); new.status := 'wystawiony'; new.printed_at := null; new.printed_by := null;
    return new;
  end if;
  new.created_by := old.created_by;
  if old.status = 'anulowany' then new.status := 'anulowany'; end if;
  if old.printed_at is not null then
    new.date := old.date; new.sender := old.sender; new.sender_wh := old.sender_wh; new.recipient_id := old.recipient_id;
    new.r_name := old.r_name; new.r_address := old.r_address; new.r_regon := old.r_regon; new.r_nip := old.r_nip;
    new.wh_name := old.wh_name; new.wh_address := old.wh_address; new.items := old.items; new.pallets := old.pallets;
    new.weight_kg := old.weight_kg; new.vehicle_id := old.vehicle_id; new.plate := old.plate; new.depart_date := old.depart_date; new.note := old.note;
  end if;
  return new;
end $$;
drop trigger if exists waybills_a_driver_guard on public.waybills;
create trigger waybills_a_driver_guard before insert or update on public.waybills for each row execute function public.waybill_driver_guard();

-- anulowany list kierowcy: zwroty wracają do jego Magazynu DOM
create or replace function public.waybill_cancel_home() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'anulowany' and old.status is distinct from 'anulowany' and public.waybill_by_driver(new.created_by) then
    update public.return_scans set status = 'dom', waybill_id = null where waybill_id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists waybills_cancel_home on public.waybills;
create trigger waybills_cancel_home after update of status on public.waybills for each row execute function public.waybill_cancel_home();

-- powiadomienie dla kierownika floty
alter table public.events drop constraint if exists events_kind_check;
alter table public.events add constraint events_kind_check check (kind in ('zdanie','tankowanie','usterka','karta','zmiana','bak','upust','mechanik','magazyn','list'));

create or replace function public.event_driver_waybill() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare who text; drv uuid; t text; b text;
begin
  if not public.waybill_by_driver(new.created_by) then return null; end if;
  select p.full_name, p.driver_id into who, drv from public.profiles p where p.id = new.created_by;
  t := coalesce(who, 'Kierowca') || ' wystawił list przewozowy ' || new.no || '/' || new.year;
  b := coalesce(new.r_name, '') || coalesce(' · palety: ' || nullif(new.pallets, 0), '') || coalesce(' · ' || nullif(new.plate, ''), '');
  perform private.event_add('list', new.vehicle_id, drv, t, b, new.id, false);
  begin perform private.push(array['floty'], null, left(t, 120), left(b, 140), 'wb-' || new.id); exception when others then null; end;
  return null;
end $$;
drop trigger if exists waybills_driver_event on public.waybills;
create trigger waybills_driver_event after insert on public.waybills for each row execute function public.event_driver_waybill();
