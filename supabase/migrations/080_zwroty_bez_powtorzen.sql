-- ============================================================================
-- Emage FLEET — zwroty: jeden kod = jeden skan (uruchom po 079)
--  Kodu, który już jest w zwrotach (u dowolnego kierowcy), nie da się zeskanować drugi raz.
--  Wcześniejsze powtórzenia zostają (kierownik może je usunąć w „Zwroty”).
-- ============================================================================
create or replace function public.return_scans_no_dup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.code := trim(new.code);
  if exists (select 1 from public.return_scans r where r.code = new.code and r.id <> new.id) then
    raise exception 'Zwrot % już zeskanowany', new.code using errcode = '23505';
  end if;
  return new;
end $$;
drop trigger if exists return_scans_no_dup on public.return_scans;
create trigger return_scans_no_dup before insert or update of code on public.return_scans
  for each row execute function public.return_scans_no_dup();
