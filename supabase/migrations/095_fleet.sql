-- 095: współpracuje z wersją 335. Wymaga 001–094. Najpierw izolowany TEST.
begin;
alter table public.parts add column if not exists substitute_group text;
alter table public.part_moves add column if not exists reversal_of uuid;
create unique index if not exists ef_one_reversal on public.part_moves(reversal_of) where reversal_of is not null;

-- Domyślne uprawnienia wywołującego. Identyfikator ruchu jest stały dla formularza.
create or replace function public.fleet_stock_095(m jsonb, initial_part jsonb default null)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  pid uuid := (m->>'partId')::uuid;
  mid uuid := (m->>'id')::uuid;
  amount numeric := (m->>'qty')::numeric;
  cost numeric := (m->>'price')::numeric;
  op text := m->>'kind';
  actual numeric;
  prior public.part_moves%rowtype;
  item public.parts%rowtype;
begin
  if not coalesce(public.is_fleet(),false) then raise exception 'Brak uprawnień'; end if;
  if pid is null or mid is null or amount is null or amount::text in ('NaN','Infinity','-Infinity') or cost<0 then raise exception 'Nieprawidłowy ruch'; end if;
  perform pg_advisory_xact_lock(hashtextextended(mid::text,0));
  select * into prior from public.part_moves where id=mid;
  if found then
    if prior.part_id=pid and prior.qty=amount and prior.kind=op and prior.price is not distinct from cost
       and prior.date=(m->>'date')::date and prior.note is not distinct from (m->>'note')
       and prior.vehicle_id is not distinct from (m->>'vehicleId')::uuid and prior.created_by=auth.uid() then return; end if;
    raise exception 'Ten ruch już zapisano. Sprawdź historię.';
  end if;
  if initial_part is not null then
    select * into item from jsonb_populate_record(null::public.parts,initial_part);
    if item.id is distinct from pid or op is distinct from 'dostawa' or amount<0 or item.price<0 or item.min_qty<0 then raise exception 'Nieprawidłowa część'; end if;
    insert into public.parts(id,name,code,unit,min_qty,vehicle_ids,supplier,price,note,substitute_group)
    values(pid,item.name,item.code,item.unit,item.min_qty,coalesce(item.vehicle_ids,'{}'::uuid[]),item.supplier,item.price,item.note,item.substitute_group);
    if amount=0 then return; end if;
  end if;
  select stock into actual from public.parts where id=pid and active for update;
  if not found or (initial_part is null and actual is distinct from (m->>'expected')::numeric) then
    raise exception 'Stan zmienił się. Odśwież magazyn i sprawdź stan.' using errcode='23514';
  end if;
  if op='korekta' and actual+amount<0 then raise exception 'Ujemna korekta stanu'; end if;
  insert into public.part_moves(id,part_id,date,kind,qty,vehicle_id,price,note)
  values(mid,pid,(m->>'date')::date,op,amount,(m->>'vehicleId')::uuid,cost,m->>'note');
  if op='dostawa' and cost is not null then
    update public.parts set price=cost where id=pid;
    if not found then raise exception 'Nie zapisano ceny'; end if;
  end if;
end $$;
revoke all on function public.fleet_stock_095(jsonb,jsonb) from public,anon;
grant execute on function public.fleet_stock_095(jsonb,jsonb) to authenticated;

-- Podczas cofnięcia przywróć dokładnie wcześniej zużyte ilości, z historią.
create or replace function public.mech_reports_parts() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare p jsonb;
begin
  if old.status=new.status then return null; end if;
  if old.status='zatwierdzone' then
    insert into public.part_moves(part_id,date,kind,qty,vehicle_id,mech_report_id,note,created_by,reversal_of)
    select a.part_id,current_date,'korekta',a.qty,a.vehicle_id,a.mech_report_id,'Cofnięcie decyzji mechanika',auth.uid(),a.id
    from public.part_moves a where a.mech_report_id=new.id and a.kind='zuzycie'
      and not exists(select 1 from public.part_moves b where b.reversal_of=a.id);
  elsif new.status='zatwierdzone' then
    if exists(select 1 from public.part_moves a where a.mech_report_id=new.id and a.kind='zuzycie'
      and not exists(select 1 from public.part_moves b where b.reversal_of=a.id)) then
      raise exception 'Istnieje wcześniejszy rozchód. Sprawdź historię części.' using errcode='23514';
    end if;
    if jsonb_typeof(new.parts)='array' then
      for p in select * from jsonb_array_elements(new.parts) loop
        if not exists (select 1 from public.parts where id=(p->>'partId')::uuid and active)
          or coalesce((p->>'qty')::numeric,0)<=0 or (p->>'qty')::numeric::text in ('NaN','Infinity','-Infinity')
        then raise exception 'Sprawdź numer i ilość części.' using errcode='23514'; end if;
        insert into public.part_moves(part_id,date,kind,qty,vehicle_id,mech_report_id,note,created_by)
        values((p->>'partId')::uuid,new.done_date,'zuzycie',(p->>'qty')::numeric,new.vehicle_id,new.id,left(coalesce(new.title,''),200),auth.uid());
      end loop;
    end if;
  end if;
  return null;
end $$;

create or replace function public.fleet_repair_095(report_id uuid,expected_parts jsonb)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare r public.mech_reports%rowtype; i public.issues%rowtype;
begin
  if not coalesce(public.is_staff(),false) then raise exception 'Brak uprawnień'; end if;
  select * into strict r from public.mech_reports where id=report_id and kind='usterka' for update;
  if r.status='zatwierdzone' then return; end if;
  if r.status<>'czeka' or r.parts is distinct from expected_parts then raise exception 'Zgłoszenie zmienione. Odśwież listę.' using errcode='23514'; end if;
  select * into strict i from public.issues where id=r.ref_id and vehicle_id=r.vehicle_id for update;
  if i.status<>'naprawione' then
    update public.issues set status='naprawione',resolved_at=r.done_date,updated_at=now(),updated_by=auth.uid(),
      repair_note=left(concat_ws(E'\n',nullif(i.repair_note,''),'Mechanik '||r.done_date::text,case when r.km is not null then r.km::text||' km' end,r.note),500)
    where id=i.id;
    if not found then raise exception 'Nie zapisano usterki'; end if;
  end if;
  update public.mech_reports set status='zatwierdzone',decided_by=auth.uid(),decided_at=now(),decision_note=null where id=r.id;
  if not found then raise exception 'Nie zapisano decyzji'; end if;
end $$;
revoke all on function public.fleet_repair_095(uuid,jsonb) from public,anon;
grant execute on function public.fleet_repair_095(uuid,jsonb) to authenticated;
commit;
