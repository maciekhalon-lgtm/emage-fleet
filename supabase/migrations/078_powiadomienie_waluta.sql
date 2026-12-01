-- ============================================================================
-- Emage FLEET — powiadomienie o tankowaniu: kwota w walucie tankowania + przeliczenie na zł (uruchom po 077)
--  Wcześniej przy tankowaniu za granicą tekst pokazywał kwotę w zł z kodem obcej waluty (np. „535,57 CZK”).
-- ============================================================================
-- tankowanie wpisane przez kierowcę: na liście powiadomień z km i spalaniem odcinka; push dla wybranych kierowców
create or replace function public.event_cost() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare leg jsonb; txt text; watch boolean := false;
begin
  if new.category in ('Paliwo','Ładowanie') and exists (select 1 from public.profiles p where p.id = new.created_by and p.role = 'kierowca') then
    begin leg := private.fuel_leg(new); exception when others then leg := null; end;
    txt := coalesce(to_char(new.liters, 'FM999990D0') || ' l · ', '') || case when coalesce(new.currency, 'PLN') <> 'PLN' and new.amount_orig is not null
              then to_char(new.amount_orig, 'FM999G990D00') || ' ' || new.currency || ' (≈ ' || to_char(new.amount, 'FM999G990D00') || ' zł)'
              else to_char(new.amount, 'FM999G990D00') || ' zł' end
        || coalesce(' · licznik ' || to_char(new.odometer, 'FM999G999G999'), '')
        || coalesce(' · odcinek ' || to_char((leg->>'km')::numeric, 'FM999G999') || ' km · ' || replace(leg->>'rate', '.', ',') || ' l/100 km', '')
        || case when cardinality(new.flags) > 0 then ' · podejrzane: ' || array_to_string(new.flags, ', ') else '' end;
    perform private.event_add('tankowanie', new.vehicle_id, new.driver_id,
      private.drv_name(new.driver_id) || ' zatankował(a) ' || private.plate(new.vehicle_id), txt, new.id, cardinality(new.flags) > 0);
    -- wybrani kierowcy: powiadomienie na telefon przy każdym tankowaniu (podejrzane i tak idzie osobno – bez dubla)
    begin
      select exists (select 1 from public.settings s, jsonb_array_elements_text(coalesce(s.value->'fuelDrivers', '[]'::jsonb)) d(id)
                      where s.key = 'notify' and d.id in (new.driver_id::text, coalesce(new.co_driver_id::text, '-'))) into watch;
      if watch and coalesce(cardinality(new.flags), 0) = 0 then
        perform private.push(array['floty'], null, left(private.drv_name(new.driver_id) || ' zatankował(a) ' || private.plate(new.vehicle_id), 120), left(txt, 140), 'fuel-' || new.id);
      end if;
    exception when others then null;   -- powiadomienie nigdy nie blokuje zapisu
    end;
  end if;
  return null;
end $$;
