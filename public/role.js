/* Emage FLEET — role: role użytkowników i uprawnienia (interfejs; baza egzekwuje je osobno regułami RLS) */
'use strict';
const ROLES = {
  floty:    {name:'Kierownik floty',   desc:'Pełne uprawnienia, zatwierdza konta i nadaje role', perm:{vehicles:'rw',deadlines:'rw',bookings:'rw',drivers:'rw',costs:'rw',issues:'rw',docs:'rw',routes:'rw',serviceEntries:'rw',blockOverrides:'rw',tires:'rw',contracts:'rw',equipment:'rw',workshops:'rw',visits:'rw',workOrders:'rw',woItems:'rw',service:true,reports:'rw',history:'r',manage:true}},
  serwisu:  {name:'Kierownik serwisu', desc:'Pojazdy, terminy, zgłoszenia usterek (także własne), zlecenia dla warsztatu, książka serwisowa, dokumenty i koszty', perm:{vehicles:'rw',deadlines:'rw',drivers:'r',costs:'rw',issues:'rw',docs:'rw',serviceEntries:'rw',tires:'rw',contracts:'r',equipment:'rw',workshops:'rw',visits:'rw',workOrders:'rw',woItems:'rw',service:true,reports:'r'}},
  mechanik: {name:'Mechanik',          desc:'Terminy serwisowe (olej, rozrząd) i usterki – zgłasza wykonanie, kierownik floty potwierdza', perm:{vehicles:'r',deadlines:'r',issues:'r',mechanic:true}},
  kierowca: {name:'Kierowca',          desc:'Moje auto, grafik, załadunek, tankowania i zgłoszenia usterek', perm:{vehicles:'r',deadlines:'r',bookings:'own',drivers:'r',costs:'own',issues:'own',docs:'r',mycar:true}},
};
const DRIVER_CATS = ['Paliwo','Ładowanie','Myjnia','Opłaty i parkingi'];

/* Profil zalogowanej osoby (z tabeli profiles) */
let me = null;            // {id, email, full_name, status, role, driver_id}
let profiles = [];        // wszystkie profile – widzi je tylko kierownik floty
const names = {};         // id → imię i nazwisko (funkcja people() w bazie)

const roleOf = () => (me && me.status==='active' && ROLES[me.role]) ? me.role : null;
const P = () => (ROLES[roleOf()]||{}).perm || {};
const myDriverId = () => (me && me.driver_id) || '';
/* Kierownik floty powiązany z wpisem kierowcy też prowadzi auta (zakładka „Moje auto”) */
const canDrive = () => !!P().mycar || (!!P().manage && !!myDriverId());
const canCreate = col => canWrite && ['rw','own'].includes(P()[col]) && !(col==='issues' && P().noIssueCreate);
/* Kierownik serwisu (bez uprawnień kierownika floty): bez Grafiku i Pracowników */
const serviceOnly = () => !!P().service && !P().manage;
function mine(col, doc){
  if (!doc) return false;
  if (col==='costs' || col==='issues') return !!myId && doc.createdBy===myId;
  if (col==='bookings') return (!!myId && doc.createdBy===myId) || (!!myDriverId() && (doc.driverId===myDriverId() || doc.coDriverId===myDriverId()));
  return false;
}
const canEditDoc = (col, doc) => canWrite && !(doc && doc.virtual) && (P()[col]==='rw' || (P()[col]==='own' && mine(col, doc) && !(col==='issues' && doc.status && doc.status!=='nowe')));
/* Koszty do sum i wykresów: wpisy z aplikacji + tankowania z kart paliwowych, które nie mają swojego wpisu
   (karty importuje kierownik floty; tankowanie połączone z wpisem kierowcy liczy się raz – z wpisu). */
let cardFuelMemo = {k: '', v: []};
function cardFuelCosts(){
  const rows = S.fuelCardRows || [];
  const k = rows.length + '|' + (rows[0] || {}).id + '|' + S.costs.length + '|' + (S.costs[0] || {}).id;
  if (cardFuelMemo.k===k) return cardFuelMemo.v;
  // tankowanie z karty, które kierowca wpisał (to samo auto, ±1 dzień, litry ±3 l / 5%) – liczy się raz, z wpisu kierowcy
  const fills = S.costs.filter(c => (c.category==='Paliwo' || c.category==='Ładowanie') && c.vehicleId && !String(c.note || '').startsWith('Karta:'));
  const used = new Set(), matched = new Set();
  rows.filter(r => r.kind!=='other' && r.vehicleId && Number(r.liters) > 0).sort((a, b) => String(a.txDate).localeCompare(b.txDate)).forEach(r => {
    const L = Number(r.liters), tol = Math.max(3, L * 0.05);
    const c = fills.filter(c => !used.has(c.id) && c.vehicleId===r.vehicleId && Math.abs(diffDays(c.date, r.txDate)) <= 1 && Math.abs((Number(c.liters) || 0) - L) <= tol)
      .sort((a, b) => Math.abs((Number(a.liters) || 0) - L) - Math.abs((Number(b.liters) || 0) - L))[0];
    if (c){ used.add(c.id); matched.add(r.id); }
  });
  // karta w EUR/CZK (np. UTA za granicą): przeliczamy po kursie NBP z dnia tankowania (pobierany w tle; do tego czasu pomijamy)
  const pln = r => { const cur = r.currency || 'PLN'; if (cur==='PLN') return Number(r.amount);
    const x = typeof ctRate==='function' ? ctRate(cur, r.txDate) : null; return x && !x.approx ? Number(r.amount) * x.rate : null; };
  let waiting = false;
  const v = rows.filter(r => r.kind!=='other' && r.vehicleId && !r.costId && !matched.has(r.id) && Number(r.amount) > 0 && (pln(r)!=null || !(waiting = true)))
    .map(r => ({id: 'fc_' + r.id, virtual: true, cardRow: r.id, vehicleId: r.vehicleId, date: r.txDate, category: 'Paliwo', amount: Math.round(pln(r) * 100) / 100,
      net: Math.round(pln(r) * (Number(r.amountNet) > 0 && Number(r.amount) > 0 ? Number(r.amountNet) / Number(r.amount) : 1 / (1 + (r.vatRate!=null ? Number(r.vatRate) : (r.currency || 'PLN')==='PLN' ? fuelVat(r.txDate) : (VAT_OF[r.currency] ?? 0.23) * 100) / 100)) * 100) / 100, amountOrig: r.currency && r.currency!=='PLN' ? Number(r.amount) : null, liters: Number(r.liters) || null,
      odometer: Number(r.odometer) || null, station: r.station || '', currency: 'PLN', note: 'karta paliwowa' + (r.cardNo ? ' ' + r.cardNo : ''), full: false}));
  if (!waiting) cardFuelMemo = {k, v};   // gdy czekamy na kurs NBP – liczymy jeszcze raz przy następnym odświeżeniu
  return v;
}
/* ---------- koszty netto (migracja 064) ----------
   Wszystkie sumy kosztów liczymy netto. Wpis kierowcy (paragon) i pozycje z kart są brutto → netto po stawce VAT kraju waluty;
   pozycja z karty – netto z wyciągu, gdy jest. Wpisy kierowników są netto, chyba że zaznaczono „brutto”. */
const VAT_OF = {PLN: 0.23, EUR: 0.19, CZK: 0.21};
/* stawka VAT (%) kwoty brutto: paliwo w złotych – z Ustawień wg daty tankowania, inne koszty w złotych 23%, za granicą – stawka kraju waluty */
const vatPct = c => { const cur = c.currency || 'PLN'; return cur==='PLN' ? (c.category==='Paliwo' ? fuelVat(c.date) : 23) : (VAT_OF[cur] ?? 0.23) * 100; };
/* tankowania brutto w złotych bez ustawionej stawki VAT w danym dniu (liczone po 23%) – miesiące do informacji */
const fuelVatMissing = list => [...new Set(list.filter(c => c.category==='Paliwo' && (c.currency || 'PLN')==='PLN' && (c.virtual || c.net==null) && (c.gross || c.virtual || cardByCost().has(c.id))
  && !(cardByCost().get(c.id) || {}).amountNet && fuelVatOf(c.date)==null).map(c => String(c.date).slice(0, 7)))].sort();
let cardByCostMemo = {k: '', m: new Map()};
function cardByCost(){
  const rows = S.fuelCardRowsAll || S.fuelCardRows || [], k = rows.length + '|' + (rows[0] || {}).id + '|' + (rows[rows.length - 1] || {}).costId;
  if (cardByCostMemo.k!==k){ const m = new Map(); rows.forEach(r => { if (r.costId) m.set(r.costId, r); }); cardByCostMemo = {k, m}; }
  return cardByCostMemo.m;
}
function costNet(c){
  if (!c) return 0;
  if (c.net!=null) return Number(c.net) || 0;
  const a = Number(c.amount || 0); if (!a) return 0;
  const r = cardByCost().get(c.id);
  if (r && Number(r.amountNet) > 0 && Number(r.amount) > 0) return a * Number(r.amountNet) / Number(r.amount);
  if (c.gross || r) return a / (1 + (r && r.vatRate!=null ? Number(r.vatRate) : vatPct(c)) / 100);
  return a;
}
/* kwota pojedynczego wpisu tak, jak ją wpisano – z oznaczeniem „brutto”, gdy to paragon / karta */
const amtTxt = c => zl2(c.amount) + (c.gross || c.virtual || cardByCost().has(c.id) ? ' brutto' : '');
const netSum = list => list.reduce((s, c) => s + costNet(c), 0);
const visibleCosts = () => P().costs==='own' ? S.costs : S.costs.concat(cardFuelCosts());   // kierowca: baza zwraca tylko jego wpisy
const pName = id => names[id] || (me && id===me.id ? me.full_name : '') || 'Użytkownik';
