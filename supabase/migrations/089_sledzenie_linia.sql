-- ============================================================================
-- Emage FLEET — 089: planowana trasa na stronie śledzenia (uruchom po 088)
-- route_line – przebieg drogi od aktualnej pozycji auta przez niezaliczone punkty do celu ([[lat,lng],…], uproszczony),
-- liczony razem z przyjazdem (co ~90 s), żeby klient widział linię trasy na mapie.
-- ============================================================================
alter table public.track_links add column if not exists route_line jsonb;
