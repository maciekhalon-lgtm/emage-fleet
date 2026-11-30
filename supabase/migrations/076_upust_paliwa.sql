-- ============================================================================
-- Emage FLEET — alarm spadku paliwa na postoju (uruchom po 075)
--  Funkcja „powiadomienia” (tryb work, harmonogram emage-fleet-praca co 15 min) czyta z Geotab poziom paliwa.
--  Gdy auto stoi, a poziom spadł o ≥ minL litrów i ≥ minPct % i spadek się utrzymuje – zdarzenie „upust” na dzwonku
--  kierownika floty + powiadomienie na telefon. Ustawienia: settings 'fuelDrop' = {"on":true,"minL":8,"minPct":6}.
-- ============================================================================
alter table public.events drop constraint if exists events_kind_check;
alter table public.events add constraint events_kind_check check (kind in ('zdanie','tankowanie','usterka','karta','zmiana','bak','upust'));
insert into public.settings (key, value) values ('fuelDrop', '{"on":true,"minL":8,"minPct":6}'::jsonb) on conflict (key) do nothing;
