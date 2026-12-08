-- ============================================================================
-- Emage FLEET — 085: część pasuje do konkretnych aut (numery rejestracyjne) zamiast modeli (uruchom po 084)
-- parts.vehicle_ids – lista aut; pusta = część pasuje do wszystkich. Stare parts.models zostaje tylko do odczytu.
-- ============================================================================
alter table public.parts add column if not exists vehicle_ids uuid[] not null default '{}';
-- części z wpisanymi modelami: przypisz auta tych modeli (marka + model zawiera wpisany tekst)
update public.parts p set vehicle_ids = coalesce((select array_agg(v.id) from public.vehicles v
  where v.status <> 'wycofany' and exists (select 1 from unnest(p.models) m where lower(trim(coalesce(v.make,'') || ' ' || coalesce(v.model,''))) like '%' || lower(m) || '%')), '{}')
where cardinality(p.models) > 0 and cardinality(p.vehicle_ids) = 0;
