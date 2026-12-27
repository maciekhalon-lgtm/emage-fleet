/* Emage FLEET — Pojazdy → Ranking: kierowcy i auta z tego, co kierowcy wpisali w aplikacji.
   Km: przejęcie → zdanie auta (liczniki wpisane przez kierowcę; przy obsadzie po połowie).
   Spalanie: tankowania wpisane w aplikacji – litry tankowania / km od poprzedniego tankowania tego auta,
   tylko jednoznaczne odcinki przypisujemy kierowcy. Karty paliwowe tylko sprawdzają wpisy (powiadomienia „karta”). */
'use strict';
let rkView = 'veh', rkPer = 'mies', rkCls = 'do25', rkSort = {drv: ['rate', 1], veh: ['rate', 1]};   // auta: w swojej klasie od najniższego spalania; kierowcy: osobny ranking dla każdej klasy aut
const rkOn = () => !!P().manage;
function rkRange(){   // ten miesiąc / poprzedni / ogółem od początku rozliczeń
  const t = today(), m0 = t.slice(0, 8) + '01';
  if (rkPer==='prev') return settleClamp(prevMonth(t.slice(0, 7)) + '-01', addDays(m0, -1));
  if (rkPer==='all') return [settleStart(), t];
  return settleClamp(m0, t);
}
/* odcinki spalania z wpisów kierowców: {vid, drv, km, l, date} */
/* Spalanie metodą „do pełna – do pełna”: odcinek zaczyna się od tankowania do pełna albo od przejęcia auta
   (przejmowane z pełnym bakiem – chyba że kierowca zaznaczył inny poziom), kończy na następnym tankowaniu do pełna.
   Litry odcinka = wszystkie tankowania po starcie (też dotankowania) + tankowanie kończące. */
let rkLegMemo = {k: '', m: new Map()};
function rkVehLegs(vid){
  const mk = String(rkStamp);
  if (rkLegMemo.k!==mk) rkLegMemo = {k: mk, m: new Map()};
  if (rkLegMemo.m.has(vid)) return rkLegMemo.m.get(vid);
  const r = rkVehLegsRaw(vid); rkLegMemo.m.set(vid, r); return r;
}
const RK_GAP_KM = 5;
// Rozliczaj cały pomiar przed przycięciem okresu. Sam autor tankowania nie dowodzi, kto jechał.
function rkAssignment(x){
  const reject = why => ({why});
  if (!(x.a > 0 && x.z > x.a)) return reject('Błędny licznik');
  const hits = [];
  for (const b of S.bookings){
    if (b.vehicleId!==x.vid || !b.pickup) continue;
    const start = String(b.pickup.at || b.from || '').slice(0,10);
    const end = String(b.returned?.at || '').slice(0,10);
    if (start > x.date || (end && end < x.d0)) continue;
    const a = pickOdo(b), z = b.returned && odoAt('zdanie', b.id, b.vehicleId, b.returned.km);
    if (!(a > 0) || (b.returned && !(z >= a))) return reject('Sprawdź liczniki zmian');
    if (a >= x.z || (z!=null && z <= x.a) || z===a) continue;
    if (!b.driverId || !start || !end || !b.returned) return reject('Niepełny lub otwarty przydział');
    if (b.coDriverId) return reject('Podwójna obsada');
    hits.push({b,start,end,a:Math.max(a,x.a),z:Math.min(z,x.z)});
  }
  hits.sort((a,b)=>a.a-b.a);
  if (!hits.length) return reject('Brak przydziału dla pomiaru');
  const first = hits[0], last = hits[hits.length-1], driverId = first.b.driverId;
  if (hits.some(h=>h.b.driverId!==driverId)) return reject('Zmiana kierowcy między tankowaniami');
  if (first.start>x.d0 || last.end<x.date) return reject('Pomiar poza datami zmian');
  let cursor = x.a, free = 0, prev;   // free – km bez przydziału; do 5 km to zaokrąglenie licznika i przestawienie auta
  for (const h of hits){
    if (h.a>cursor) free += h.a-cursor;
    if (free>RK_GAP_KM) return reject('Luka w przebiegu między przydziałami');
    if (cursor-h.a>RK_GAP_KM || h.end<h.start || (prev && (prev.end>h.start ||
        Date.parse(prev.b.returnTs)>Date.parse(h.b.pickupTs)))) return reject('Nakładające się lub niespójne zmiany');
    cursor=Math.max(cursor,h.z);
    prev=h;
  }
  if (free+x.z-cursor>RK_GAP_KM) return reject('Niepełne pokrycie przebiegu');
  if (x.c.coDriverId || (x.drv && x.drv!==driverId)) return reject('Inna obsada przy tankowaniu');
  if (Date.parse(x.c.createdAt)>Date.parse(last.b.returnTs)) return reject('Wpis tankowania po zdaniu');
  return {owner:last.b, shifts:hits.map(h=>h.b.id)};
}
function rkOwner(x){ return rkAssignment(x).owner || null; }
function bkFuelRate(b){
  if (!b?.pickup || !b.returned) return null;
  const own = [];
  let multi = false;
  for (const raw of rkVehLegs(b.vehicleId)){
    const x = rkDriverLeg(raw);
    const match = rkAssignment(x);
    if (!match.shifts?.includes(b.id)) continue;
    if (match.shifts.length>1) multi = true;
    own.push(x);
  }
  if (!own.length) return {why: 'Brak pełnego pomiaru dla jednego kierowcy na tej zmianie'};
  const km = own.reduce((n,x)=>n+x.km,0), l = own.reduce((n,x)=>n+x.l,0);
  return {rate: l/km*100, km, l, mode:multi?'series':'own', a:own[0].a, z:own[own.length-1].z};
}
var rkStamp = 0;   // podbijane przy każdym render() – wyniki liczone raz na odświeżenie ekranu
const RK_MIN_RATE = 4;   // l/100 km – niżej spalanie busa jest nierealne (brakujący wpis tankowania)
function rkVehLegsRaw(vid){
  const events = [];
  const source = P().costs==='own' ? (S.fuelAll || []).filter(isFuel) : appFuel();
  for (const c of source){
    if (c.vehicleId!==vid || String(c.note || '').startsWith('Karta:')) continue;
    if (c.flagState!=='ok' && (c.flags || []).some(f => String(f).startsWith('Możliwy duplikat'))) continue;
    events.push({c, date:c.date, ts:c.createdAt, odo:odoAt('tankowanie',c.id,vid,c.odometer)});
  }
  for (const b of S.bookings){
    if (b.vehicleId!==vid || Number(b.pickup?.fuel)!==100 || b.pickupFuelDoubt) continue;
    events.push({booking:b,date:String(b.pickup.at || b.from).slice(0,10), ts:b.pickupTs, odo:pickOdo(b)});
  }
  // Zachowaj chronologię także po cofnięciu licznika. Starsze wpisy mogą nie mieć czasu.
  events.sort((a,b)=>String(a.date).localeCompare(String(b.date)) ||
    (a.ts && b.ts ? Date.parse(a.ts)-Date.parse(b.ts) : 0) ||
    a.odo-b.odo || Number(!!a.c)-Number(!!b.c) || Number(a.c?.full===true)-Number(b.c?.full===true));
  const out = [], odd = [], issues = [];
  let anchor = null, last = null, acc = 0, pickup = null;
  for (const e of events){
    const c = e.c;
    if (!c && anchor){
      // Zachowaj pełny pomiar auta. Osobny start kierowcy tylko tuż po tankowaniu.
      if (!acc && e.odo===anchor.odo && !anchor.c) anchor=e;
      if (!acc && anchor.c && e.odo>=anchor.odo && e.odo-anchor.odo<=5 &&
          !e.booking.coDriverId && e.booking.driverId && !pickupLate(e.booking))
        pickup = e;
      continue;
    }
    if ((c && !costOk(c)) || !(e.odo > 0) || !Number.isFinite(e.odo) || (c && !(Number(c.liters)>0 && Number.isFinite(Number(c.liters)))) ||
        (last!=null && e.odo < last)){
      issues.push({date:e.date, why:'Sprawdź licznik lub litry'});
      pickup = anchor = last = null; acc = 0; continue;
    }
    last = e.odo;
    if (!c){ anchor = e; continue; }
    acc += Number(c.liters);
    if (c.full!==true) continue;
    if (anchor){
      const km = e.odo-anchor.odo, rate = acc/km*100;
      const x = {vid, drv:fillDriver(c) || c.driverId || '', km, l:acc, date:e.date, d0:anchor.date, c, rate, a:anchor.odo, z:e.odo};
      if (pickup && pickup.odo-anchor.odo<=km*0.01){
        const dist = e.odo-pickup.odo, adjusted = acc/dist*100;
        if (dist>=50 && adjusted>=RK_MIN_RATE && adjusted<=40){
          const part = {...x,a:pickup.odo,d0:pickup.date,km:dist,rate:adjusted,fromPickup:true};
          const check = rkAssignment(part);
          if (check.owner && check.shifts[0]===pickup.booking.id && !rkOwner(x)) x.driverLeg = part;
        }
      }
      if (km>=50 && km<=5000 && rate>=RK_MIN_RATE && rate<=40) out.push(x);
      else {
        if (km>=100 && km<=5000 && rate<RK_MIN_RATE) odd.push({...x, odd:true});
        if (km>=50 || anchor.c) issues.push({date:e.date, why:'Pomiar poza zakresem – sprawdź tankowania i km'});
      }
    }
    anchor = e; pickup = null; acc = 0;
  }
  out.odd = odd; out.issues = issues;
  return out;
}
/* licznik GPS auta na koniec dnia (dzienny odczyt z lokalizatora) */
function rkGpsDayEnd(vid, day){ const g = (S.gpsOdometer || []).find(x => x.vehicleId===vid && x.day===day && Number(x.km) > 0); return g ? Number(g.km) : null; }
function rkDriverLeg(x){ return x.driverLeg || x; }
function rkLegs(from, to, odd, vid, forDriver=false){
  const out = [], start = settleStart();
  if (from > to) return out;
  for (const v of S.vehicles){
    if (vid!=null && vid!==v.id) continue;
    const legs = rkVehLegs(v.id);
    for (const raw of (odd ? legs.odd : legs)){
      const x = forDriver && !odd ? rkDriverLeg(raw) : raw;
      if (x.date < from || x.d0 > to) continue;
      const lo = x.d0 < start && x.date >= start ? (from > start ? from : start) : from;
      if (lo > to) continue;
      const a = x.d0 < lo ? rkGpsDayEnd(v.id,addDays(lo,-1)) : x.a;
      const z = x.date > to ? rkGpsDayEnd(v.id,to) : x.z;
      if (a==null || z==null || a<x.a || z>x.z || z<=a) continue;
      if (x.d0>=lo && x.date<=to) out.push(x);
      else out.push({...x, original:x, a, z, km:z-a, l:x.l*(z-a)/x.km, d0:x.d0<lo?lo:x.d0,
        date:x.date>to?to:x.date, part:true});
    }
  }
  return out;
}
const RK_MIN_KM = 500, RK_DRV_MIN_KM = RK_MIN_KM;    // wynik auta i kierowcy pokazujemy od 500 km – pojedyncze tankowanie „do pełna” waha się o ±5–10 l
const RK_DRV_PRE_KM = 300;   // kierowca: od 300 km wynik „wstępny” (zwykle jedna zmiana), od 500 km – pełny
function rkDrvParts(from, to, odd){
  const out = [];
  for (const x of rkLegs(from,to,odd,null,true)){
    if (x.part) continue;
    const {owner:b} = rkAssignment(x);

    if (b) out.push({vid:x.vid, drv:b.driverId, km:x.km, l:x.l, date:x.date, fromPickup:x.fromPickup});
  }
  return out;
}
// Każdy zamknięty odcinek trafia do pomiarów albo szacunków, nigdy do obu.
// Liczymy udziały w litrach, nie średnią arytmetyczną ze wskaźników.
function rkEstimates(legs){
  const result = new Map(), byCar = new Map();
  for (const b of S.bookings){
    if (!b.pickup) continue;
    if (!byCar.has(b.vehicleId)) byCar.set(b.vehicleId,[]);
    byCar.get(b.vehicleId).push(b);
  }
  for (const x of legs){
    const raw=x.original || x, match=rkAssignment(raw);
    if (match.owner && !x.part) continue;
    const spans=[], cuts=new Set([x.a,x.z]);
    for (const b of byCar.get(x.vid) || []){
      const start=b.pickup.at || b.from, end=b.returned?.at;
      if (start>x.date || (end && end<x.d0)) continue;
      const a=pickOdo(b), z=b.returned && odoAt('zdanie',b.id,x.vid,b.returned.km);
      if (!(a>0) || a>=x.z || (z!=null && z<=x.a)) continue;
      const lo=Math.max(a,x.a), hi=z==null?x.z:Math.min(z,x.z);
      if (hi<=lo) continue;
      const valid=b.driverId && start && end && end>=start && z-a<20000 &&
        b.coDriverId!==b.driverId && !(Date.parse(b.returnTs)<Date.parse(b.pickupTs));
      spans.push({lo,hi,crew:valid?crewOf(b):[]});
      cuts.add(lo); cuts.add(hi);
    }
    const points=[...cuts].sort((a,b)=>a-b);
    for (let i=1;i<points.length;i++){
      const lo=points[i-1],hi=points[i];
      const hits=spans.filter(s=>s.lo<=lo && s.hi>=hi);
      if (hits.length!==1 || !hits[0].crew.length) continue;
      const crew=hits[0].crew, km=(hi-lo)/crew.length;
      const why=crew.length>1?'Podwójna obsada':match.why || 'Podział okresu wg GPS';
      for (const id of crew){
        if (!result.has(id)) result.set(id,{km:0,l:0,reasons:new Map(),vehicles:new Set()});
        const row=result.get(id);
        row.km+=km; row.l+=x.l*km/x.km; row.vehicles.add(x.vid);
        row.reasons.set(why,(row.reasons.get(why)||0)+km);
      }
    }
  }
  return result;
}
function rkSummary(measuredKm, measuredL, ref){
  const estKm=ref?.km || 0, estL=ref?.l || 0;
  const totalKm=measuredKm+estKm, totalL=measuredL+estL;
  return {estKm,estL,totalKm,totalL,overall:totalKm>0?100*totalL/totalKm:null};
}
function rkSummaryCell(x){
  if (x.overall==null) return '—';
  const fmt=n=>n.toLocaleString('pl-PL',{maximumFractionDigits:1});
  const label=x.estKm ? (x.lkm?'pomiar + szacunek':'szacunek') : (x.lkm<RK_DRV_MIN_KM?'krótki pomiar':'pomiar');
  return `<b class="num">${x.estKm?'≈ ':''}${x.overall.toFixed(1).replace('.',',')}</b>
    <span class="sub">${label}</span><span class="sub">${fmt(x.totalL)} l / ${fmt(x.totalKm)} km</span>`;
}
function rkData(){
  const [from, to] = rkRange(), legs = rkLegs(from, to), dparts = rkDrvParts(from, to), oparts = rkDrvParts(from, to, true);
  const counted = legs.filter(x=>byId('vehicles',x.vid)?.status!=='wycofany');
  const totals = new Map();
  for (const x of counted) totals.set(x.vid,(totals.get(x.vid)||0)+x.km);
  const ranked = counted.filter(x=>totals.get(x.vid)>=RK_MIN_KM);
  const fleetKm = ranked.reduce((a, x) => a + x.km, 0), fleetL = ranked.reduce((a, x) => a + x.l, 0);
  const fleetRate = fleetKm >= 300 ? fleetL / fleetKm * 100 : null;
  // średnia klasy (do 2,5 t / powyżej) – auta i kierowców porównujemy z autami tej samej klasy
  const clsOf = vid => wcls(byId('vehicles', vid)), clsRate = {};
  WCLS.forEach(([k]) => { const xs = ranked.filter(x => clsOf(x.vid)===k), km = xs.reduce((a, x) => a + x.km, 0), l = xs.reduce((a, x) => a + x.l, 0);
    clsRate[k] = km >= 300 ? l / km * 100 : null; });
  const cardEv = (S.events || []).filter(e => e.kind==='karta' && String(e.at).slice(0, 10) >= from && String(e.at).slice(0, 10) <= to);
  // kierowcy: dwa osobne rankingi – liczą się tylko auta wybranej klasy (do 2,5 t albo do 3,5 t)
  const inCls = vid => clsOf(vid)===rkCls;
  const context = rkEstimates(rkLegs(from,to,false,null,true).filter(x=>inCls(x.vid)));
  const drv = S.drivers.map(d => {
    const ref=context.get(d.id);
    const reason=ref && [...ref.reasons].sort((a,b)=>b[1]-a[1])[0]?.[0];
    let km = 0; const days = new Set(), veh = new Set();
    S.bookings.forEach(b => { const crew = crewOf(b); if (!crew.includes(d.id) || !inCls(b.vehicleId)) return;
      bkDays(b, from, to).forEach(x => {days.add(x); veh.add(b.vehicleId);});
      const p = b.pickup, r = b.returned;
      if (p && r && r.at >= from && r.at <= to && bkKm(b) > 0){ const k = bkKm(b); if (k < 20000){ km += k / crew.length; veh.add(b.vehicleId); } } });
    const fills = appFuel().filter(c => (fillDriver(c) || c.driverId)===d.id && c.date >= from && c.date <= to && inCls(c.vehicleId));
    const lg = dparts.filter(x => x.drv===d.id && inCls(x.vid)), lkm = lg.reduce((a, x) => a + x.km, 0), ll = lg.reduce((a, x) => a + x.l, 0);
    const rate = lkm >= RK_DRV_PRE_KM ? ll / lkm * 100 : null, pre = rate!=null && lkm < RK_DRV_MIN_KM;
    // odcinki z nierealnie niskim spalaniem (brak wpisu tankowania): ile litrów brakuje do średniej klasy
    const og = oparts.filter(x => x.drv===d.id && inCls(x.vid)), okm = og.reduce((a, x) => a + x.km, 0), ol = og.reduce((a, x) => a + x.l, 0);
    const miss = okm > 0 ? Math.max(0, okm * (clsRate[rkCls] || 7) / 100 - ol) : 0;
    // ile by spalił „przeciętny” kierowca na tych samych odcinkach (średnia klasy każdego auta) → różnica w %
    const expL = lg.reduce((a, x) => a + x.km * (clsRate[clsOf(x.vid)] || fleetRate || 0) / 100, 0);
    const norm = lkm > 0 && expL > 0 ? expL / lkm * 100 : null;   // norma = średnie spalanie aut, którymi jeździł (ważone jego km)
    return {d, name: d.name, km: Math.round(km), days: days.size, fills: fills.length, liters: fills.reduce((a, c) => a + Number(c.liters || 0), 0), rate, diff: rate!=null && expL > 0 ? (ll - expL) / expL * 100 : null,
      pre, okm, miss, norm, reason, ...rkSummary(lkm,ll,ref), fromPickup:lg.some(x=>x.fromPickup), dL: rate!=null && norm!=null ? rate - norm : null, plates: [...new Set([...veh,...(ref?.vehicles || []),...fills.map(c=>c.vehicleId),...lg.map(x => x.vid)])],
      card: cardEv.filter(e => e.driverId===d.id && (!e.vehicleId || inCls(e.vehicleId))).length, veh: veh.size, lkm, fullFills: fills.filter(c => c.full===true).length};
  });
  const rkSt = settleRange(from, to);   // koszty netto aut – jak w Koszty → Według aut
  const veh = S.vehicles.filter(v => v.status!=='wycofany').map(v => {
    let km = 0; const days = new Set(), who = new Set();
    S.bookings.forEach(b => { if (b.vehicleId!==v.id) return;
      bkDays(b, from, to).forEach(x => days.add(x));
      const p = b.pickup, r = b.returned;
      if (p && r && r.at >= from && r.at <= to && bkKm(b) > 0 && bkKm(b) < 20000){ km += bkKm(b); crewOf(b).forEach(x => who.add(x)); } });
    const lg = legs.filter(x => x.vid===v.id), lkm = lg.reduce((a, x) => a + x.km, 0), ll = lg.reduce((a, x) => a + x.l, 0);
    const rate = lkm >= RK_MIN_KM ? ll / lkm * 100 : null;
    const vf = appFuel().filter(c => c.vehicleId===v.id && c.date >= from && c.date <= to && !String(c.note || '').startsWith('Karta:'));
    const sr = rkSt.rows.find(x => x.v.id===v.id), cost = sr ? sr.total : 0;
    const cr = clsRate[wcls(v)];
    return {v, cls: wcls(v), km, days: days.size, rate, diff: rate!=null && cr ? (rate - cr) / cr * 100 : null, who: who.size, card: cardEv.filter(e => e.vehicleId===v.id).length,
      cost, costKm: sr && sr.perKm!=null ? sr.perKm : km >= 100 ? cost / km : null, lkm, fills: vf.length, fullFills: vf.filter(c => c.full===true).length};
  });
  return {from, to, fleetRate, clsRate, drv, veh};
}
const RK_CLS = [['do25', 'Do 2,5 t'], ['pow25', 'Do 3,5 t']], rkClsName = () => (RK_CLS.find(x => x[0]===rkCls) || RK_CLS[0])[1];
function viewRankingDrivers(){ rkView = 'drv'; return viewRankingFleet(true); }
/* powód braku wyniku – zamiast samego „—” */
function rkWhy(x, min = RK_MIN_KM){
  const nf = new Intl.NumberFormat('pl-PL');
  if (x.lkm > 0) return `${nf.format(Math.round(x.lkm))} z ${nf.format(min)} km od pełnego baku`;
  if (x.d){
    if (x.okm) return 'Sprawdź litry i przebieg';
    if (x.reason) return x.reason;
    if (!x.days && !x.km && !x.fills) return 'Brak jazd w tej klasie i okresie';
    if (x.fullFills) return 'Brak pełnego pomiaru przypisanego kierowcy';
    return 'Brak zamkniętego pomiaru do pełna';
  }
  if (x.fullFills===1) return 'jedno tankowanie do pełna – odcinek zamknie następne tankowanie do pełna';
  if (x.fills) return 'tankowania bez „do pełna” – brak zamkniętego odcinka';
  if (x.km || x.days) return 'brak tankowań w aplikacji';
  return 'nie jeździło w tym okresie';
}
function viewRankingFleet(drvTab){
  if (!drvTab) rkView = 'veh';
  if (!rkOn()) return `<div class="bar"><h2>Ranking</h2></div><div class="panel empty"><p>Ranking widzi kierownik floty.</p></div>`;
  const R = rkData(), nf = new Intl.NumberFormat('pl-PL'), f1 = x => x.toFixed(1).replace('.', ',');
  const pers = [['mies', 'Ten miesiąc'], ['prev', 'Poprzedni'], ['all', `Ogółem (od ${fdate(settleStart())})`]];
  const isDrv = rkView==='drv';
  const head = `<div class="bar"><h2>Ranking</h2><div class="tools">
      <div class="seg"><button type="button" class="${isDrv ? '' : 'on'}" data-rk-go="ranking">Auta</button><button type="button" class="${isDrv ? 'on' : ''}" data-rk-go="ranking-kierowcy">Kierowcy</button></div>
      <div class="seg">${pers.map(([k, l]) => `<button type="button" class="${rkPer===k ? 'on' : ''}" data-rk-per="${k}">${l}</button>`).join('')}</div></div></div>
    ${rkPer==='all' && today() < settleStart() ? `<div class="notice"><span>Nowy okres rozliczeniowy zaczyna się <b>${fdate(settleStart())}</b>. „Ogółem” policzy się od tego dnia – wcześniejsze tankowania nie wpływają na wyniki (miesiąc można obejrzeć osobno).</span></div>` : ''}
    ${isDrv ? `<div class="rk-clsbar"><div class="seg">${RK_CLS.map(([k, l]) => `<button type="button" class="${rkCls===k ? 'on' : ''}" data-rk-cls="${k}">${l}</button>`).join('')}</div>
      <p class="rk-line">${fdate(R.from)} – ${fdate(R.to)} · średnie spalanie aut ${esc(rkClsName().toLowerCase())}: <b>${R.clsRate[rkCls]!=null ? f1(R.clsRate[rkCls]) + ' l/100 km' : '—'}</b> · sklasyfikowani ${R.drv.filter(x=>x.lkm>=RK_DRV_MIN_KM).length} · z szacunkiem ${R.drv.filter(x=>x.estKm>0).length} · bez danych ${R.drv.filter(x=>x.overall==null).length}</p></div>` : `<div class="rk-sum">${WCLS.map(([k, l]) => `<div><span>Średnia ${esc(l.toLowerCase())}</span><b>${R.clsRate[k]!=null ? f1(R.clsRate[k]) : '—'}</b><em>l/100 km</em></div>`).join('')}
      <div><span>Okres</span><b class="rk-per">${fdate(R.from)} – ${fdate(R.to)}</b><em>${R.veh.filter(x => x.rate!=null).length} z ${R.veh.length} aut z wynikiem</em></div></div>`}`;
  const [sk, dir] = rkSort[rkView];
  const cmp = (a, b) => { const x = a[sk], y = b[sk]; if (x==null && y==null) return 0; if (x==null) return 1; if (y==null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * dir; };
  const th = (k, l, r) => `<th class="${r ? 'r' : ''} click" data-rk-sort="${k}">${l}${sk===k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
  const diffCell = x => x.diff==null ? '<span class="muted">—</span>' : `<span class="pill ${x.diff > 15 ? 'bad' : x.diff > 5 ? 'warn' : x.diff < -5 ? 'ok' : 'off'}">${x.diff > 0 ? '+' : ''}${Math.round(x.diff)}%</span>`;
  const rateCell = x => `<b class="num ${x.rate > (x.v ? theftOf(x.v.id) : THEFT_RATE) ? 'neg' : ''}">${f1(x.rate)}</b>`;
  const cardCell = x => x.card ? `<span class="pill bad">${x.card}</span>` : '<span class="muted">0</span>';
  const marks = xs => { const by = ['rate', 'diff', 'costKm'].includes(sk) && dir > 0, ids = xs.map(x => x.id);
    return {top: new Set(by ? ids.slice(0, 3) : []), low: new Set(by && ids.length > 5 ? ids.slice(-3) : [])}; };
  const how = `<details class="rk-how"><summary>Jak liczymy</summary><p class="muted small">Spalanie liczymy z tankowań wpisanych w aplikacji, od pełnego baku do pełnego baku. Pełny bak to tankowanie „do pełna” albo przejęcie auta z zaznaczonym pełnym bakiem. Dotankowania po drodze wliczamy. Przy podziale okresu szacujemy litry proporcjonalnie do km z GPS. Bez odczytu granicznego pomijamy odcinek przecinający granicę. Wynik wstępny kierowcy od 300 km, ocena od ${nf.format(RK_MIN_KM)} km, bo pojedyncze tankowanie „do pełna” waha się o kilka litrów. Kilometry kierowcy liczymy od przejęcia do zdania auta, z GPS. Do wyniku kierowcy liczymy tylko odcinki w całości pokryte jedną lub kilkoma zakończonymi zmianami tego samego kierowcy na tym samym aucie, bez luk w przebiegu i bez podwójnej obsady. Części odcinków podzielonych granicą okresu i jazdy wspólne uwzględniamy wyłącznie w szacunku kierowcy. „vs średnia” porównuje z autami tej samej klasy (do 2,5 t albo powyżej 2,5 t). Koszt/km to wszystkie koszty auta w okresie podzielone przez jego km. Karty paliwowe tylko sprawdzają wpisy, a niezgodności przychodzą jako powiadomienia.</p></details>`;
  const noRes = (rows, label, nameOf, attr) => rows.length ? `<div class="panel rk-none"><div class="sec-head"><h3>Bez wyniku – za mało danych <span class="muted">(${rows.length})</span></h3></div>
      ${rows.map(x => `<div class="rk-none-row click" ${attr(x)}><span>${nameOf(x)}</span><span class="muted small">${esc(rkWhy(x))}</span></div>`).join('')}</div>` : '';
  if (isDrv){
    const withR = R.drv.map(x => ({...x,id:x.d.id}));
    // Najpierw wyniki klasyfikowane, dalej wstępne, na końcu pozostali kierowcy.
    const group = x => x.overall==null ? 3 : x.rate==null ? 2 : x.pre ? 1 : 0;
    withR.sort((a,b)=>group(a)-group(b) || cmp(a,b) || b.lkm-a.lkm || b.km-a.km || String(a.name).localeCompare(String(b.name),'pl'));
    const avg = R.clsRate[rkCls];   // ocena względem średniej aut tej klasy
    const verdict = x => { if (x.pre || avg==null) return ''; const d = x.rate - avg;
      return d <= -0.5 ? '<span class="pill ok">oszczędny</span>' : d < 0.5 ? '<span class="pill off">w normie</span>' : d < 1 ? '<span class="pill warn">trochę za dużo</span>' : '<span class="pill bad">za dużo</span>'; };
    const plates = x => x.plates.map(id => { const v = byId('vehicles', id); return v ? esc(v.plate) : ''; }).filter(Boolean).join(', ');
    const missIco = x => x.miss >= 5 ? ` <span class="pill bad" title="Na ${nf.format(Math.round(x.okm))} km spalanie wychodzi poniżej ${f1(RK_MIN_RATE)} l/100 – brakuje wpisu tankowania, tej trasy nie liczymy">brakuje tankowań – ok. ${nf.format(Math.max(5, Math.round(x.miss / 5) * 5))} l</span>` : '';
    const cardIco = x => x.card ? ` <span class="pill bad" title="Tankowania niezgodne z kartą paliwową">karta: ${x.card}</span>` : '';
    return head + (withR.length ? `<div class="panel tablewrap"><table class="rk2-tbl rk-drv"><thead><tr><th>#</th>${th('name', 'Kierowca')}${th('overall','Łącznie l/100 km',1)}${th('rate','Do rankingu l/100 km',1)}<th>Ocena lub powód</th>${th('km','Km zmian',1)}${th('lkm','Km pomiaru',1)}${th('estKm','Km szacowane',1)}<th>Auta</th></tr></thead><tbody>
      ${withR.map((x, i) => `<tr class="click" data-drv-hist="${esc(x.id)}"><td class="num">${x.pre || x.rate==null ? "—" : i + 1}</td><td><b>${esc(x.d.name)}</b>${x.d.active===false?' <span class="muted small">nieaktywny</span>':''}${missIco(x)}${cardIco(x)}</td>
        <td class="r">${rkSummaryCell(x)}</td><td class="r">${x.rate!=null ? `<b class="num">${f1(x.rate)}</b>` : '<span class="muted">—</span>'}${x.fromPickup ? '<span class="sub">od przejęcia</span>' : ''}</td>
        <td>${x.rate==null ? `<span class="muted small">${esc(rkWhy(x,RK_DRV_PRE_KM))}</span>` : verdict(x) + (x.pre ? ' <span class="pill off" title="Mniej niż 500 km – wynik z jednej, dwóch zmian, jeszcze niepewny">wstępny</span>' : '')}</td>
        <td class="r num">${nf.format(x.km)}</td><td class="r num">${x.lkm ? nf.format(Math.round(x.lkm)) : '—'}</td><td class="r num">${x.estKm?nf.format(Math.round(x.estKm)):"—"}</td><td class="small muted">${plates(x)}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">„Łącznie” obejmuje pomiary i szacunki z zamkniętych odcinków. Litry na odcinkach wspólnych dzielimy według km, w podwójnej obsadzie po połowie. Luki i nakładanie przydziałów pomijamy. Szacunek zakłada jednakowe spalanie auta na całym odcinku. Nie wpływa na miejsce ani ocenę. Km zmian dotyczą dnia zdania auta. „Od przejęcia” oznacza pełny bak zgłoszony do 5 km od stacji i do 1% odcinka, bez dotankowania po drodze przed przejęciem. Liczą się tylko auta ${esc(rkClsName().toLowerCase())} – drugi ranking jest osobny i nie wpływa na ten. Kolejność: od najniższego spalania. Ocena porównuje ze średnią aut tej klasy. „Wstępny” – mniej niż 500 km (jedna, dwie zmiany), wynik jeszcze się wyrówna. „Brakuje tankowań” – na trasie wyszło poniżej 4 l/100, więc brakuje wpisu tankowania i ta trasa się nie liczy. Kliknij kierowcę, żeby zobaczyć jego tankowania, przejęcia i zdania.</p>`
      : '<div class="panel empty">Brak kierowców w ewidencji.</div>')
      + how.replace('</p></details>', ' ' + rkGpsNote().replace(/<\/?p[^>]*>/g, '') + '</p></details>');
  }
  const zl2 = x => new Intl.NumberFormat('pl-PL', {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(x);
  const all = R.veh.map(x => ({...x, id: x.v.id, name: x.v.plate}));
  const sect = ([k, l]) => {
    const xs = all.filter(x => x.cls===k && x.rate!=null).sort(cmp); if (!xs.length) return '';
    const {top, low} = marks(xs);
    return `<div class="panel tablewrap rk2-sect"><div class="sec-head"><h3>${esc(l)} <span class="muted">· średnia ${R.clsRate[k]!=null ? f1(R.clsRate[k]) + ' l/100 km' : '—'}</span></h3></div><table class="rk2-tbl"><thead><tr><th>#</th>${th('name', 'Auto')}${th('rate', 'Spalanie l/100', 1)}${th('diff', 'vs średnia klasy', 1)}${th('km', 'Km', 1)}${th('days', 'Dni w grafiku', 1)}${th('costKm', 'Koszt / km', 1)}${th('cost', 'Koszty', 1)}${th('card', 'Niezgodne z kartą', 1)}</tr></thead><tbody>
    ${xs.map((x, i) => `<tr class="click ${top.has(x.id) ? 'rk-top' : low.has(x.id) ? 'rk-low' : ''}" data-rk-veh="${esc(x.id)}"><td class="num">${i + 1}</td><td>${plate(x.v.plate)}<span class="sub">${esc([x.v.make, x.v.model].filter(Boolean).join(' '))}</span></td>
      <td class="r">${rateCell(x)}</td><td class="r">${diffCell(x)}</td><td class="r num">${x.km ? nf.format(Math.round(x.km)) : '—'}</td><td class="r num">${x.days || '—'}</td>
      <td class="r num">${x.costKm!=null ? `<b>${zl2(x.costKm)}</b> <span class="muted small">zł</span>` : '<span class="muted">—</span>'}</td><td class="r num">${x.cost ? zl(x.cost) : '—'}</td><td class="r">${cardCell(x)}</td></tr>`).join('')}</tbody></table></div>`;
  };
  const none = all.filter(x => x.rate==null).sort((a, b) => b.lkm - a.lkm || b.km - a.km || String(a.v.plate).localeCompare(b.v.plate));
  const body = WCLS.map(sect).join('');
  return head + rkGpsNote() + (body || `<div class="panel empty"><p>Żadne auto nie ma jeszcze ${nf.format(RK_MIN_KM)} km od pełnego baku w tym okresie.</p></div>`)
    + noRes(none, 'aut', x => `${plate(x.v.plate)} <span class="muted small">${esc(wclsName(x.cls).toLowerCase())}</span>`, x => `data-rk-veh="${esc(x.id)}"`)
    + `<p class="muted small">Kliknij auto, żeby zobaczyć, którzy kierowcy nim jeździli i jakie mieli spalanie.</p>` + how;
}
/* Kierowcy na jednym aucie (okno po kliknięciu auta w rankingu) */
function openRkVehicle(vid){
  const v = byId('vehicles', vid); if (!v) return;
  const [from, to] = rkRange(), legs = rkLegs(from, to).filter(x => x.vid===vid), nf = new Intl.NumberFormat('pl-PL'), f1 = x => x.toFixed(1).replace('.', ',');
  const vKm = legs.reduce((a, x) => a + x.km, 0), vL = legs.reduce((a, x) => a + x.l, 0), vRate = vKm >= RK_MIN_KM ? vL / vKm * 100 : null;
  const cardEv = (S.events || []).filter(e => e.kind==='karta' && e.vehicleId===vid && String(e.at).slice(0, 10) >= from && String(e.at).slice(0,10)<=to);
  const m = {}; const g = id => m[id] = m[id] || {id, km: 0, days: new Set(), fills: 0, l: 0, lkm: 0, ll: 0};
  S.bookings.forEach(b => { if (b.vehicleId!==vid) return; const crew = crewOf(b);
    crew.forEach(id => { const o = g(id); bkDays(b, from, to).forEach(x => o.days.add(x)); });
    const p = b.pickup, r = b.returned;
    if (p && r && r.at >= from && r.at <= to && bkKm(b) > 0 && bkKm(b) < 20000) crew.forEach(id => g(id).km += bkKm(b) / crew.length); });
  appFuel().filter(c => c.vehicleId===vid && c.date >= from && c.date <= to && !String(c.note || '').startsWith('Karta:')).forEach(c => { const id = fillDriver(c) || c.driverId; if (!id) return; const o = g(id); o.fills++; o.l += Number(c.liters || 0); });
  rkDrvParts(from, to).filter(x => x.vid===vid).forEach(x => { const o = g(x.drv); o.lkm += x.km; o.ll += x.l; });
  const context=rkEstimates(rkLegs(from,to,false,vid,true));
  for (const id of context.keys()) g(id);
  const rows = Object.values(m).filter(o => byId('drivers', o.id) && (context.has(o.id) || o.lkm || o.km || o.fills || o.days.size)).map(o => {
    const rate = o.lkm >= RK_MIN_KM ? o.ll / o.lkm * 100 : null;
    const ref=context.get(o.id);
    return {...o, name: dName(o.id), ...rkSummary(o.lkm,o.ll,ref), rate, diff: rate!=null && vRate ? (rate - vRate) / vRate * 100 : null, card: cardEv.filter(e => e.driverId===o.id).length};
  }).sort((a, b) => (a.rate==null) - (b.rate==null) || (a.rate || 0) - (b.rate || 0) || b.km - a.km);
  editing = {col: 'rk-veh', id: vid, base: {}, special: () => closeForm()};
  $('#dialog').classList.add('dlg-wide');
  $('#dlg-title').textContent = `${v.plate} – kierowcy`;
  $('#dlg-body').innerHTML = `<p class="muted small field full" style="margin:0;display:block">${esc([v.make, v.model].filter(Boolean).join(' '))} · ${fdate(from)} – ${fdate(to)} · spalanie auta: <b>${vRate!=null ? f1(vRate) + ' l/100 km' : 'za mało danych (' + nf.format(Math.round(vKm)) + ' z ' + nf.format(RK_MIN_KM) + ' km)'}</b> · z wpisów kierowców w aplikacji.</p>
    <div class="field full tablewrap"><table class="rk2-tbl"><thead><tr><th>#</th><th>Kierowca</th><th class="r">Do rankingu l/100</th><th class="r">Łącznie l/100</th><th class="r">vs auto</th><th class="r">Km</th><th class="r">Dni</th><th class="r">Tankowania</th><th class="r">Niezgodne z kartą</th></tr></thead><tbody>
    ${rows.map((o, i) => `<tr class="click" data-drv-hist="${esc(o.id)}"><td class="num">${o.rate==null?"—":i+1}</td><td><b>${esc(o.name)}</b></td>
      <td class="r">${o.rate!=null ? `<b class="num ${o.rate > theftOf(v.id) ? 'neg' : ''}">${f1(o.rate)}</b>` : '<span class="muted">—</span>'}</td>
      <td class="r">${rkSummaryCell(o)}<span class="sub">Pomiar ${nf.format(Math.round(o.lkm))} km · szacunek ${nf.format(Math.round(o.estKm))} km</span></td><td class="r">${o.diff==null ? '<span class="muted">—</span>' : `<span class="pill ${o.diff > 15 ? 'bad' : o.diff > 5 ? 'warn' : o.diff < -5 ? 'ok' : 'off'}">${o.diff > 0 ? '+' : ''}${Math.round(o.diff)}%</span>`}</td>
      <td class="r num">${o.km ? nf.format(Math.round(o.km)) : '—'}</td><td class="r num">${o.days.size || '—'}</td>
      <td class="r num">${o.fills ? `${o.fills} <span class="muted small">· ${nf.format(Math.round(o.l))} l</span>` : '—'}</td>
      <td class="r">${o.card ? `<span class="pill bad">${o.card}</span>` : '<span class="muted">0</span>'}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">Nikt nie jeździł tym autem w tym okresie (brak przejęć, zdań i tankowań w aplikacji).</td></tr>'}</tbody></table></div>
    <p class="muted small field full" style="margin:0">Łącznie obejmuje również szacunki według km. Do rankingu zaliczamy pomiar od ${new Intl.NumberFormat('pl-PL').format(RK_MIN_KM)} km od pełnego baku. Kliknij kierowcę, żeby zobaczyć jego historię.</p>
    <div class="field full" style="display:block"><button type="button" class="small" data-rk-card="${esc(vid)}">${ic('truck')}Karta auta</button></div>`;
  $('#dlg-save').textContent = 'Zamknij'; $('#dlg-del').hidden = true; $('#scrim').hidden = false;
}
document.addEventListener('click', e => {
  const rv = e.target.closest('[data-rk-veh]'); if (rv){ openRkVehicle(rv.dataset.rkVeh); return; }
  const rc = e.target.closest('[data-rk-card]'); if (rc){ const id = rc.dataset.rkCard; closeForm(); cardTab = 'paliwo'; pendingCard = id; if (location.hash==='#pojazdy'){ tab = 'pojazdy'; cardId = id; render(); } else location.hash = 'pojazdy'; return; }
  const g = e.target.closest('[data-rk-go]'); if (g){ location.hash = g.dataset.rkGo; return; }
  const p = e.target.closest('[data-rk-per]'); if (p){ rkPer = p.dataset.rkPer; render(); return; }
  const c = e.target.closest('[data-rk-cls]'); if (c){ rkCls = c.dataset.rkCls; render(); return; }
  const s = e.target.closest('[data-rk-sort]'); if (s){ const k = s.dataset.rkSort, cur = rkSort[rkView];
    rkSort[rkView] = [k, cur[0]===k ? -cur[1] : (k==='rate' || k==='name' || k==='card' || k==='diff' || k==='dL' || k==='norm' || k==='costKm' ? 1 : -1)]; render(); }
});

/* kiedy ostatnio dociągnięto liczniki z GPS (co 15 min) – nowe wpisy liczą się od razu z licznika kierowcy */
function rkGpsNote(){
  const last = (S.odoGps || []).reduce((m, g) => g.checkedAt && g.checkedAt > m ? g.checkedAt : m, '');
  const t = last ? new Date(last).toLocaleTimeString('pl-PL', {hour: '2-digit', minute: '2-digit'}) : '';
  return `<p class="muted small rk-gps">Ranking liczy się na bieżąco z wpisów kierowców; liczniki z GPS dociągamy co 15 minut${t ? ` (ostatnio ${t})` : ''} i wtedy wynik się doprecyzowuje.</p>`;
}
