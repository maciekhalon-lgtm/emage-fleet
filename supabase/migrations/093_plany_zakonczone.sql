-- ============================================================================
-- Emage FLEET — trasy jednorazowe w Planerze można zakończyć (uruchom po 092)
--  • route_plans.done_at – zakończona trasa jednorazowa (ze zlecenia / szkic): znika z mapy i listy,
--    trafia do zwiniętej sekcji „Zakończone” (można przywrócić albo usunąć).
--  • Zlecenie transportowe ze statusem „zrealizowane” lub „anulowane” samo kończy swoją trasę w Planerze
--    (tylko trasy nieprzypisane do stałej trasy firmy).
-- ============================================================================
alter table public.route_plans add column if not exists done_at timestamptz;

create or replace function public.transport_order_plan_done() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.plan_id is not null and new.status in ('zrealizowane','anulowane') and old.status is distinct from new.status then
    update public.route_plans set done_at = coalesce(done_at, now()) where id = new.plan_id and route_id is null;
  end if;
  return null;
end $$;
drop trigger if exists transport_orders_plan_done on public.transport_orders;
create trigger transport_orders_plan_done after update of status on public.transport_orders for each row execute function public.transport_order_plan_done();
