-- ============================================================================
-- Emage FLEET — 088: jedno zlecenie transportowe = jeden link śledzenia (uruchom po 087)
-- Kurs ze zlecenia: wszystkie punkty liczą się w trasie, ale link dla klienta jest jeden – do ostatniego punktu
-- (rozładunku). Punkty po drodze mają is_waypoint = true (nie mają własnego linku na liście), stop_label = Załadunek / Rozładunek.
-- Strona klienta pokazuje cały przebieg: które punkty auto już zaliczyło i przewidywane godziny pozostałych.
-- ============================================================================
alter table public.track_links add column if not exists is_waypoint boolean not null default false;
alter table public.track_links add column if not exists stop_label  text;
-- istniejące kursy utworzone ze zleceń: link zostaje tylko przy ostatnim punkcie
update public.track_links t set is_waypoint = true
where t.run_id is not null and t.plan_id in (select plan_id from public.transport_orders where plan_id is not null)
  and t.stop_seq < (select max(x.stop_seq) from public.track_links x where x.run_id = t.run_id);
