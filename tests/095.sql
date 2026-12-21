-- Wyłącznie baza tymczasowa z atrapami Supabase.
begin;
grant select,insert,update,delete on all tables in schema public to authenticated;
insert into auth.users(id,email) values ('00000000-0000-0000-0000-00000000000a','fleet335@example.invalid');
update profiles set status='active',role='floty' where email='fleet335@example.invalid';
create function pg_temp.test_price_error() returns trigger language plpgsql as $$
begin
  if new.price=19 then raise exception 'test_price_error' using errcode='23514'; end if;
  return new;
end $$;
create trigger test_price_failure before update of price on parts for each row execute function pg_temp.test_price_error();
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',true);
do $$
declare
  p uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); i uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
  m jsonb:=jsonb_build_object('id',gen_random_uuid(),'partId',p,'qty',5,'kind','dostawa','date',current_date);
  a jsonb:=jsonb_build_array(jsonb_build_object('partId',p,'qty',1),jsonb_build_object('partId',p,'qty',1));
begin
  insert into vehicles(id,plate,make,model,km) values(v,'TEST335','Ford','Transit',100);
  insert into issues(id,vehicle_id,title,severity) values(i,v,'Test','istotna');
  perform fleet_stock_095(m,jsonb_build_object('id',p,'name','Filtr','unit','szt','min_qty',0,'vehicle_ids',array[v]));
  m:=m||jsonb_build_object('id',gen_random_uuid(),'expected',5,'price',12);
  begin
    perform fleet_stock_095(m||jsonb_build_object('price',19));
    raise exception 'error not simulated';
  exception when check_violation then null;end;
  if not exists(select 1 from parts where id=p and stock=5) then raise exception 'partial delivery';end if;
  perform fleet_stock_095(m);
  perform fleet_stock_095(m);
  if not exists(select 1 from parts where id=p and stock=10 and price=12) then raise exception 'delivery';end if;
  begin
    perform fleet_stock_095(m||jsonb_build_object('id',gen_random_uuid()));
    raise exception 'stale stock accepted';
  exception when check_violation then null;end;
  insert into mech_reports(id,kind,ref_id,vehicle_id,parts) values(r,'usterka',i,v,a);
  perform fleet_repair_095(r,a);
  perform fleet_repair_095(r,a);
  if not exists(select 1 from parts where id=p and stock=8) or not exists(select 1 from issues where id=i and status='naprawione') then raise exception 'approval';end if;
  update mech_reports set status='czeka' where id=r;
  if not exists(select 1 from parts where id=p and stock=10) then raise exception 'reverse';end if;
  perform fleet_repair_095(r,a);
  if not exists(select 1 from parts where id=p and stock=8) then raise exception 'reapprove';end if;
  i:=gen_random_uuid(); r:=gen_random_uuid();
  insert into issues(id,vehicle_id,title,severity) values(i,v,'Test2','istotna');
  a:=a||jsonb_build_array(jsonb_build_object('partId',gen_random_uuid(),'qty',1));
  insert into mech_reports(id,kind,ref_id,vehicle_id,parts) values(r,'usterka',i,v,a);
  begin
    perform fleet_repair_095(r,a); raise exception 'missing part accepted';
  exception when check_violation then null;end;
  if not exists(select 1 from parts where id=p and stock=8) or not exists(select 1 from issues where id=i and status='nowe') or not exists(select 1 from mech_reports where id=r and status='czeka') then raise exception 'rollback';end if;
end $$;
rollback;
