-- ============================================================================
-- Emage FLEET — 082: rola „Mechanik” + link śledzenia dla klienta (uruchom po 081)
--
-- 1. Mechanik (profiles.role = 'mechanik'): widzi Serwis → Terminy i Zgłoszenia (usterki). Nie zmienia ich sam –
--    zgłasza wykonanie (wymiana oleju, rozrząd, naprawa usterki) w mech_reports. Kierownik floty zatwierdza
--    (wtedy aplikacja przestawia termin / zamyka usterkę) albo odrzuca. Nowe zgłoszenie → dzwonek + telefon kierownika.
-- 2. track_links: link śledzenia auta dla klienta (strona sledzenie.html?t=…). Pozycję z GPS i czas dojazdu
--    podaje funkcja „powiadomienia” (GET ?sledz=…) – tylko w dniach ważności linku. Tabela tylko dla kierownika floty.
-- ============================================================================

-- ---------- 1. rola mechanika ----------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('floty','serwisu','kierowca','mechanik'));

create table if not exists public.mech_reports (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('termin','usterka')),
  ref_id        uuid not null,                      -- deadlines.id albo issues.id
  vehicle_id    uuid not null references public.vehicles(id) on delete cascade,
  title         text,
  done_date     date not null default current_date,
  km            integer,
  note          text,
  status        text not null default 'czeka' check (status in ('czeka','zatwierdzone','odrzucone')),
  decision_note text,
  decided_by    uuid,
  decided_at    timestamptz,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists mech_reports_status on public.mech_reports(status, created_at desc);
alter table public.mech_reports enable row level security;
grant select, insert, update, delete on public.mech_reports to authenticated;
drop policy if exists mech_reports_staff on public.mech_reports;
create policy mech_reports_staff on public.mech_reports for all using (public.is_staff()) with check (public.is_staff());
drop policy if exists mech_reports_own_select on public.mech_reports;
create policy mech_reports_own_select on public.mech_reports for select using (public.app_role() = 'mechanik' and created_by = auth.uid());
drop policy if exists mech_reports_own_insert on public.mech_reports;
create policy mech_reports_own_insert on public.mech_reports for insert with check (public.app_role() = 'mechanik' and created_by = auth.uid() and status = 'czeka');
drop policy if exists mech_reports_own_delete on public.mech_reports;
create policy mech_reports_own_delete on public.mech_reports for delete using (public.app_role() = 'mechanik' and created_by = auth.uid() and status = 'czeka');

-- mechanik musi widzieć wszystkie usterki i przebiegi z GPS (do terminów na km) oraz historię napraw
drop policy if exists issues_mech_select on public.issues;
create policy issues_mech_select on public.issues for select using (public.app_role() = 'mechanik');
drop policy if exists gps_odometer_mech on public.gps_odometer;
create policy gps_odometer_mech on public.gps_odometer for select using (public.app_role() = 'mechanik');
drop policy if exists odo_gps_mech on public.odo_gps;
create policy odo_gps_mech on public.odo_gps for select using (public.app_role() = 'mechanik');
drop policy if exists service_entries_mech on public.service_entries;
create policy service_entries_mech on public.service_entries for select using (public.app_role() = 'mechanik');

-- powiadomienie dla kierownika floty o nowym zgłoszeniu mechanika
alter table public.events drop constraint if exists events_kind_check;
alter table public.events add constraint events_kind_check check (kind in ('zdanie','tankowanie','usterka','karta','zmiana','bak','upust','mechanik'));

create or replace function public.event_mech_report() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare who text; t text; b text;
begin
  who := coalesce((select full_name from public.profiles where id = new.created_by), 'Mechanik');
  t := who || ': ' || coalesce(new.title, case when new.kind = 'termin' then 'termin wykonany' else 'usterka naprawiona' end) || ' – ' || private.plate(new.vehicle_id);
  b := 'Do potwierdzenia · ' || to_char(new.done_date, 'DD.MM') || coalesce(' · ' || to_char(new.km, 'FM999G999G999') || ' km', '') || coalesce(' · ' || nullif(new.note, ''), '');
  perform private.event_add('mechanik', new.vehicle_id, null, t, b, new.id, false);
  begin perform private.push(array['floty'], null, left(t, 120), left(b, 140), 'mech-' || new.id); exception when others then null; end;
  return null;
end $$;
drop trigger if exists mech_reports_event on public.mech_reports;
create trigger mech_reports_event after insert on public.mech_reports for each row execute function public.event_mech_report();

-- ---------- 2. link śledzenia dla klienta ----------
create table if not exists public.track_links (
  id           uuid primary key default gen_random_uuid(),
  token        text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  waybill_id   uuid,
  vehicle_id   uuid not null references public.vehicles(id) on delete cascade,
  dest_name    text,
  dest_address text,
  dest_lat     double precision,
  dest_lng     double precision,
  valid_from   date not null default current_date,
  valid_to     date not null default current_date,
  revoked      boolean not null default false,
  last_lat     double precision,
  last_lng     double precision,
  last_at      timestamptz,
  last_driving boolean,
  eta_min      integer,
  dist_km      numeric,
  arrived_at   timestamptz,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists track_links_waybill on public.track_links(waybill_id);
alter table public.track_links enable row level security;
grant select, insert, update, delete on public.track_links to authenticated;
drop policy if exists track_links_fleet on public.track_links;
create policy track_links_fleet on public.track_links for all using (public.is_fleet()) with check (public.is_fleet());
