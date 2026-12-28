-- ============================================================================
-- Emage FLEET — odświeżanie na żywo dla zgłoszeń mechanika, magazynu, palet, zleceń i linków śledzenia (uruchom po 095)
-- Tabele nie były w publikacji supabase_realtime, więc otwarta aplikacja nie widziała nowych wpisów. Danych nie zmienia.
-- Można uruchomić ponownie.
-- ============================================================================
do $$ declare t text; begin
  foreach t in array array['mech_reports','parts','part_moves','pallet_moves','transport_orders','track_links'] loop
    if to_regclass('public.' || t) is not null
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- przebieg w powiadomieniu po polsku: 536 955 km (było 536,955)
create or replace function public.event_mech_report() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare who text; t text; b text;
begin
  who := coalesce((select full_name from public.profiles where id = new.created_by), 'Mechanik');
  t := who || ': ' || coalesce(new.title, case when new.kind = 'termin' then 'termin wykonany' else 'usterka naprawiona' end) || ' – ' || private.plate(new.vehicle_id);
  b := 'Do potwierdzenia · ' || to_char(new.done_date, 'DD.MM') || coalesce(' · ' || replace(to_char(new.km, 'FM999G999G999'), ',', ' ') || ' km', '') || coalesce(' · ' || nullif(new.note, ''), '');
  perform private.event_add('mechanik', new.vehicle_id, null, t, b, new.id, false);
  begin perform private.push(array['floty'], null, left(t, 120), left(b, 140), 'mech-' || new.id); exception when others then null; end;
  return null;
end $$;
