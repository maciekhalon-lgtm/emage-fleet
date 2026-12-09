-- ============================================================================
-- Emage FLEET — 086: linki śledzenia dla klientów z trasy zaplanowanej w Planerze (uruchom po 085)
-- Jeden „kurs” (run_id) = auto + dzień + przystanki w kolejności z planu; każdy klient dostaje swój link (stop_seq).
-- Przyjazd liczy funkcja „powiadomienia” (GET ?sledz=…): trasa drogowa od auta przez przystanki przed tym klientem,
-- których auto jeszcze nie odwiedziło (z dzisiejszego GPS), plus postój na każdym (stop_min).
-- ============================================================================
alter table public.track_links add column if not exists plan_id   uuid;
alter table public.track_links add column if not exists run_id    uuid;
alter table public.track_links add column if not exists stop_seq  integer;
alter table public.track_links add column if not exists stop_min  integer not null default 30;
alter table public.track_links add column if not exists run_start timestamptz;
create index if not exists track_links_run on public.track_links(run_id, stop_seq);
