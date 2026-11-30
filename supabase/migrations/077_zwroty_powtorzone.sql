-- ============================================================================
-- Emage FLEET — zwroty: czy kod był już skanowany (przez kogokolwiek) (uruchom po 076)
--  Kierowca widzi tylko swoje skany, więc o powtórzeniu u innego kierowcy dowiaduje się z tej funkcji:
--  zwraca liczbę wcześniejszych skanów tego kodu (bez danych innych kierowców).
-- ============================================================================
create or replace function public.return_code_seen(p_code text) returns integer
language sql stable security definer set search_path = public as $$
  select case when public.is_active() then (select count(*)::int from public.return_scans where code = trim(p_code)) else 0 end
$$;
revoke all on function public.return_code_seen(text) from public;
grant execute on function public.return_code_seen(text) to authenticated;
