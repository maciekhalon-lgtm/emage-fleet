/* Emage FLEET — terminy: terminy i przypomnienia */
'use strict';
function viewDeadlines(){
  if (dlFilter==='soon' || dlFilter==='later') dlFilter = 'urgent';
  const chips = [['urgent','Pilne'],['over','Po terminie'],['plan','Plan 8 tygodni'],['all','Pokaż wszystkie']];
  const moreBtns = (P().manage ? `<button data-action="cal-open" title="Terminy w kalendarzu Google lub iPhone">${ic('cal')}W kalendarzu</button>` : '');
  const bulkN = typeof bulkMissing==='function' ? bulkMissing().length : 0;
  const bulkBtn = canCreate('deadlines') && typeof openStdBulk==='function' ? `<button class="${bulkN ? 'warn' : ''}" data-action="std-bulk" title="Przegląd, OC, olej i rozrząd wszystkich aut w jednej tabeli">${ic('plus')}Uzupełnij terminy${bulkN ? ` (${bulkN} ${isPlural(bulkN, 'auto', 'auta', 'aut')} z brakami)` : ''}</button>` : '';
  const head = `<div class="bar ${barOpen()}"><h2>Terminy i przypomnienia</h2><div class="tools"><div class="seg" role="group" aria-label="Pokaż">${chips.map(([k,l])=>`<button class="small ${dlFilter===k?'on':''}" aria-pressed="${dlFilter===k}" data-dlf="${k}">${l}</button>`).join('')}</div>${moreMenu(moreBtns)}${bulkBtn}${canCreate('deadlines')?'<button class="primary" data-new="deadlines">+ Dodaj termin</button>':''}</div></div>`;
  if (!S.deadlines.length) return head + loadingOr('deadlines', emptyBlock('Brak zapisanych terminów','Zapisz daty przeglądów technicznych, końca polis OC/AC, serwisów i wymiany opon. Strona podświetli to, co zbliża się w ciągu 30 dni.', '<button class="primary" data-new="deadlines">+ Dodaj termin</button>', '', 'deadlines'));
  const kmNote = `<p class="muted small" style="margin:0 0 10px">Olej, rozrząd i przegląd gwarancyjny (liczone w km) są w <a href="#serwis-terminy">Serwis → Terminy</a>.</p>`;
  if (dlFilter==='plan') return head + kmNote + deadlinePlan();
  const all = S.deadlines.filter(d => !isKmDl(d)).map(d => ({d, s:dlState(d)})).sort((a,b)=> a.s.d - b.s.d || String(a.d.date||'9999').localeCompare(String(b.d.date||'9999')));
  // pilne: po terminie albo w ciągu 60 dni (przy terminach na km – gdy zbliża się przypomnienie)
  const f = all.filter(({s}) => dlFilter==='all' || (dlFilter==='over' && s.d<=0) || (dlFilter==='urgent' && s.d<=60));
  const hidden = all.length - f.length;
  const groups = [['Po terminie lub dziś', x=>x.s.d<=0],['W ciągu 14 dni', x=>x.s.d>0&&x.s.d<=14],['W ciągu 60 dni',x=>x.s.d>14&&x.s.d<=60],['Później',x=>x.s.d>60]];
  let html='';
  for (const [name, fn] of groups){
    const items = f.filter(fn); if (!items.length) continue;
    html += `<div class="dl-group label">${name} · ${items.length}</div>` + items.map(({d,s}) => {
      const v = byId('vehicles', d.vehicleId);
      const cyc = [d.intervalMonths?'co '+d.intervalMonths+' mies.':'', d.intervalKm?'co '+km(d.intervalKm):''].filter(Boolean).join(' lub ');
      const kmInfo = (d.kmDue ? (() => { const sk = svcKm(d.vehicleId); return `<span class="sub num">${d.date ? 'lub przy' : 'przy'} ${km(d.kmDue)}${sk.km ? ` (teraz ${km(sk.km)}${sk.gps ? ' z GPS' : ''})` : ''}</span>${sk.gps || !(S.gpsOdometer || []).length ? '' : `<span class="sub"><span class="pill off" title="Brak aktualnego odczytu z lokalizatora (ostatni: ${sk.day ? fdate(sk.day) : 'nigdy'}) – liczone z najwyższego wpisanego licznika">przebieg bez GPS</span></span>`}`; })() : '') + (d.lastDoneKm || d.lastDoneDate ? `<span class="sub">Ostatnio: ${d.lastDoneDate ? fdate(d.lastDoneDate) : ''}${d.lastDoneKm ? (d.lastDoneDate ? ' przy ' : 'przy ') + km(d.lastDoneKm) : ''}</span>` : '') + (cyc ? `<span class="sub">Cykl: ${cyc}</span>` : '') + (d.note && !d.kmDue ? `<span class="sub">${esc(d.note)}</span>` : '');
      return `<div class="dl-row ${s.cls==='ok'?'':s.cls}" ${canEditDoc('deadlines',d)?'data-edit="deadlines" tabindex="0"':'style="cursor:default"'} data-id="${esc(d.id)}">
        <div class="dl-date">${d.date ? fdate(d.date) : d.kmDue ? `<span class="num">${km(d.kmDue)}</span>` : '—'}</div>
        <div style="min-width:0"><b>${esc(d.type)}</b>${kmInfo}</div>
        <div class="is-veh" style="min-width:0">${vPlate(d.vehicleId)} <span class="sub">${esc(vName(d.vehicleId))}</span></div>
        <div class="is-pills"><span class="pill ${s.cls}">${esc(s.txt)}</span></div>
        <div>${canEditDoc('deadlines',d) && d.type!=='Koniec gwarancji'?`<button class="small" data-renew="${esc(d.id)}" title="Oznacz jako wykonane i ustaw kolejny termin">Wykonane</button>`:''}</div>
      </div>`; }).join('');
  }
  const more = hidden && dlFilter!=='all' ? `<p class="muted small" style="margin:0">${hidden} ${isPlural(hidden,'dalszy termin ukryty','dalsze terminy ukryte','dalszych terminów ukrytych')} – <a href="#" data-dlf="all">pokaż wszystkie</a>.</p>` : '';
  return head + kmNote + `<div class="panel dl">${html || `<div class="empty"><p>${dlFilter==='urgent' ? 'Nic pilnego – wszystkie terminy są dalej niż 60 dni.' : 'Brak terminów w tym filtrze.'}</p></div>`}</div>` + more;
}
/* domyślne cykle: [miesiące, km] */
const DL_INTERVALS = {'Przegląd techniczny':[12,null],'Ubezpieczenie OC':[12,null],'Ubezpieczenie AC':[12,null],'Serwis olejowy':[null,12000],'Wymiana rozrządu':[null,80000],'Wymiana opon':[6,null],'Przegląd gwarancyjny':[null,30000],'Koniec gwarancji':[null,null],'Legalizacja tachografu':[24,null],'Leasing – koniec umowy':[null,null],'Inne':[null,null]};
function renew(id){
  const d = byId('deadlines', id); if (!d) return;
  if (typeof openWarrantyDone==='function' && d.type==='Przegląd gwarancyjny' && canCreate('serviceEntries')) return openWarrantyDone(d.vehicleId);
  if (typeof openWarranty==='function' && d.type==='Koniec gwarancji') return openWarranty(d.vehicleId);
  if (d.type==='Ubezpieczenie OC') return openPolicyRenew(id);
  const def = DL_INTERVALS[d.type] || [12,null];
  const kmOnly = isKmDl(d), months = kmOnly ? null : Number(d.intervalMonths) || def[0] || 12;
  const kmStep = Number(d.intervalKm) || (d.kmDue || kmOnly ? def[1] : null);
  const v = byId('vehicles', d.vehicleId);
  openForm('deadlines', id);
  if (editing) editing.renew = {type: d.type, vehicleId: d.vehicleId, months, kmStep};
  setTimeout(()=>{
    $('#dlg-title').textContent = 'Wykonane – wpisz kiedy i przy jakim przebiegu';
    const dd = $('#f-deadlines-lastDoneDate'), dk = $('#f-deadlines-lastDoneKm');
    if (dd) dd.value = today();
    if (dk) dk.value = v && v.km ? Math.round(Number(v.km)) : '';
    const im = $('#f-deadlines-intervalMonths'), ik = $('#f-deadlines-intervalKm');
    if (im && !im.value && months) im.value = months; if (ik && !ik.value && kmStep) ik.value = kmStep;
    const svcOk = canCreate('serviceEntries') && !!P().service && !/Ubezpieczenie|Leasing|gwarancji/.test(d.type), svcOn = ['Wymiana rozrządu','Serwis olejowy','Wymiana opon','Przegląd techniczny','Inne'].includes(d.type);
    if (svcOk){ const w = document.createElement('div'); w.className = 'field full';
      w.innerHTML = `<label class="check small"><input type="checkbox" id="rn-svc" ${svcOn ? 'checked' : ''}> Zapisz też w książce serwisowej (${esc(d.type)})</label>`;
      $('#wrap-deadlines-intervalKm')?.before(w); }
    dlDoneUi();
    if (dk){ dk.focus(); dk.select(); }
  },30);
}
/* Odnowienie OC: tylko dane nowej polisy (towarzystwo, numer, ważna do, składka, assistance).
   Zapis w danych auta – baza (017) sama przestawia termin „Ubezpieczenie OC” i notatkę. Składka → koszt „Ubezpieczenie”. */
function openPolicyRenew(id){
  const d = byId('deadlines', id), v = d && byId('vehicles', d.vehicleId); if (!d || !v) return;
  const val = x => x==null ? '' : esc(String(x));
  editing = {col:'policy-renew', id, base:{}, special: () => savePolicyRenew(id)};
  $('#dialog').classList.remove('dlg-wide');
  $('#dlg-title').textContent = `Nowa polisa OC · ${v.plate}`;
  $('#dlg-body').innerHTML = `
    <p class="muted small field full" style="margin:0">Obecna polisa: ${esc([v.insurer, v.policyNo].filter(Boolean).join(' · ') || d.note || 'brak danych')} – ważna do ${fdate(d.date)}.</p>
    <label class="field"><span class="label">Towarzystwo *</span><input id="pr-ins" value="${val(v.insurer)}" placeholder="np. Generali"></label>
    <label class="field"><span class="label">Numer nowej polisy *</span><input id="pr-no" placeholder="${v.policyNo ? 'poprzednia: ' + val(v.policyNo) : 'np. 50018290257'}"></label>
    <label class="field"><span class="label">Ważna do *</span><input id="pr-to" type="date" value="${d.date ? addMonths(d.date, 12) : addMonths(today(), 12)}"></label>
    <label class="field"><span class="label">Składka (zł, bez VAT)</span><input id="pr-cost" inputmode="decimal" placeholder="doda się do kosztów"></label>
    <label class="field full"><span class="label">Telefon assistance</span><input id="pr-tel" type="tel" value="${val(v.assistancePhone)}"></label>
    <div class="warnline" id="dlg-warn" hidden></div>`;
  $('#dlg-save').textContent = 'Zapisz polisę'; $('#dlg-del').hidden = true; $('#scrim').hidden = false;
  setTimeout(() => $('#pr-no')?.focus(), 40);
}
async function savePolicyRenew(id){
  const d = byId('deadlines', id), v = d && byId('vehicles', d.vehicleId), warn = $('#dlg-warn'); if (!v) return;
  const fail = t => { warn.textContent = t; warn.hidden = false; }; warn.hidden = true;
  const ins = $('#pr-ins').value.trim(), no = $('#pr-no').value.trim(), to = $('#pr-to').value, tel = $('#pr-tel').value.trim();
  const cost = Number(String($('#pr-cost').value).replace(',', '.')) || 0;
  if (!ins) return fail('Podaj towarzystwo.');
  if (!no) return fail('Podaj numer nowej polisy.');
  if (!to) return fail('Podaj, do kiedy polisa jest ważna.');
  if (to <= today()) return fail('Data „ważna do” musi być w przyszłości.');
  const btn = $('#dlg-save'); btn.disabled = true;
  try {
    if (canEditDoc('vehicles', v)) await db.collection('vehicles').doc(v.id).update({insurer: ins, policyNo: no, policyUntil: to, assistancePhone: tel || null});
    else await db.collection('deadlines').doc(id).update({date: to, note: [ins, no].join(' · ')});
    if (cost > 0) await db.collection('costs').doc().set({date: today(), vehicleId: v.id, category: 'Ubezpieczenie', amount: cost, currency: 'PLN', note: `Polisa OC ${ins} ${no}`.slice(0, 500)});
    await Promise.all(['vehicles', 'deadlines', 'costs'].map(c => typeof refresh==='function' ? refresh(c) : null));
    closeForm(); toast(`Zapisano polisę – OC ważne do ${fdate(to)}`);
  } catch(err){ handleWriteErr(err); }
  finally { btn.disabled = false; }
}
/* Formularz terminu: „ostatnio wykonano” (km, data) + cykl → następny termin liczy się sam (można go poprawić ręcznie) */
function dlDoneUi(e){
  if (!editing || editing.col!=='deadlines') return;
  const g = n => $('#f-deadlines-' + n), num = n => Number(String((g(n) || {}).value || '').replace(/\s/g, '')) || 0;
  const type = (g('type') || {}).value || '';
  const lk = $('#wrap-deadlines-lastDoneKm label'), ld = $('#wrap-deadlines-lastDoneDate label');
  const verb = type==='Wymiana rozrządu' ? 'Rozrząd wymieniony' : type==='Serwis olejowy' ? 'Olej wymieniony' : type==='Wymiana opon' ? 'Opony zmienione' : 'Ostatnio wykonano';
  if (lk) lk.textContent = verb + ' przy (km)'; if (ld) ld.textContent = verb + ' – data';
  const src = e && e.target && e.target.id;
  const doneKm = num('lastDoneKm'), stepKm = num('intervalKm'), doneDate = (g('lastDoneDate') || {}).value, stepM = num('intervalMonths');
  const fromDone = !src || /lastDone|interval/.test(src);
  const kmOnly = isKmDl(type);
  ['date', 'intervalMonths'].forEach(n => { const w = $('#wrap-deadlines-' + n); if (w) w.hidden = kmOnly; });
  if (kmOnly && g('date')) g('date').value = '';
  const kl = $('#wrap-deadlines-kmDue label'); if (kl) kl.textContent = kmOnly ? 'Następny przy przebiegu (km) *' : 'Następny przy przebiegu (km)';
  const dl0 = $('#wrap-deadlines-date label'); if (dl0) dl0.textContent = 'Następny termin *';
  if (fromDone && doneKm && stepKm && g('kmDue')) g('kmDue').value = doneKm + stepKm;
  if (fromDone && doneDate && stepM && g('date') && !kmOnly) g('date').value = addMonths(doneDate, stepM);
  const v = byId('vehicles', (g('vehicleId') || {}).value) || {}, cur = Number(v.km) || 0, due = num('kmDue');
  let info = $('#dl-done-info');
  if (!info){ info = document.createElement('p'); info.id = 'dl-done-info'; info.className = 'muted small field full dl-done-info'; $('#wrap-deadlines-date')?.after(info); }
  const nf = n => new Intl.NumberFormat('pl-PL').format(n);
  info.innerHTML = due && cur ? (cur >= due ? `<b class="neg">Przebieg przekroczony o ${nf(cur - due)} km</b> – auto ma ${nf(cur)} km, następny był przy ${nf(due)} km.` : `Zostało ${nf(due - cur)} km (auto ma ${nf(cur)} km).`)
    : kmOnly ? (doneKm ? 'Następny przebieg = ostatnie wykonanie + cykl km.' : `${type} liczy się tylko z przebiegu – wpisz, przy jakim przebiegu ostatnio wykonano, a następny policzy się sam.`)
    : (doneKm || doneDate ? 'Następny termin liczy się od ostatniego wykonania + cykl.' : 'Wpisz, kiedy i przy jakim przebiegu ostatnio wykonano – następny termin policzy się sam.');
}
async function renewAfterSave(rn, deadlineId){
  let decision='';
  if (rn.mechReport){
    try {await mechDecide(rn.mechReport,true);decision=' (potwierdzone zgłoszenie mechanika)';}
    catch(err){decision=' (nie potwierdzono zgłoszenia mechanika — sprawdź listę zgłoszeń)';}
  }
  if (!rn.svc) return decision;
  if ((rn.type==='Wymiana rozrządu' || rn.type==='Serwis olejowy') && !rn.km) return decision;
  await db.collection('serviceEntries').doc().set({vehicleId: rn.vehicleId, date: rn.date, km: rn.km || null, description: rn.type,
    timingChange: rn.type==='Wymiana rozrządu', oilChange: rn.type==='Serwis olejowy', deadlineId, issueIds: []});
  await Promise.all(['serviceEntries', 'deadlines', 'vehicles', 'costs'].map(refresh));
  return ' i dodano wpis w książce serwisowej'+decision;
}


const PACE_DAYS = 14;   // okno do tempa jazdy (prognoza terminów na km)
/* Tempo jazdy auta: km z ostatnich 14 dni (PACE_DAYS) podzielone przez liczbę dni, z których są odczyty (GPS, a bez GPS – wszystkie liczniki).
   Mniej niż 7 dni danych = za mało, żeby prognozować. → {rate (km/dzień), days, km} albo null */
let vehPaceMemo = {k: '', m: new Map()};
function vehPace(vid){
  const k = today() + '|' + (S.gpsOdometer || []).length + '|' + S.costs.length + '|' + S.bookings.length;
  if (vehPaceMemo.k!==k) vehPaceMemo = {k, m: new Map()};
  if (vehPaceMemo.m.has(vid)) return vehPaceMemo.m.get(vid);
  let res = null;
  if (typeof odoRange==='function'){
    const t = today(), r = odoRange(vid, addDays(t, -PACE_DAYS), t, 'gps'), a = r && (r.anchor || r.first), z = r && r.last;
    const days = a && z ? diffDays(String(a.d).slice(0, 10), String(z.d).slice(0, 10)) : 0;
    if (r && r.km > 0 && days >= 7) res = {rate: r.km / days, days, km: r.km};
  }
  vehPaceMemo.m.set(vid, res); return res;
}
const kmPerDay = vid => { const p = vehPace(vid); return p ? p.rate : 0; };
/* prognozowana data dojechania do kmDue terminu → {date, rate, days} albo null (brak przebiegu / za mało danych / już przekroczony) */
function kmForecast(d){
  if (!d || !d.kmDue) return null;
  const sk = svcKm(d.vehicleId), p = vehPace(d.vehicleId); if (!sk || !sk.km || !p || p.rate < 5) return null;
  const left = Number(d.kmDue) - sk.km; if (left <= 0) return null;
  return {date: addDays(today(), Math.floor(left / p.rate)), rate: p.rate, days: p.days};
}
const kmFcTxt = f => f ? `prognoza ok. ${fdate(f.date).slice(0, 5)} (${DOW[(parse(f.date).getDay() + 6) % 7]})` : '';
/* Kiedy termin faktycznie wypadnie: data albo (wcześniej) dzień, w którym auto dojedzie do km_due */
function dueEstimate(d){
  const v = byId('vehicles', d.vehicleId) || {};
  let when = d.date, byKm = false, rate = 0;
  const sk = d.kmDue ? svcKm(d.vehicleId) : null;
  if (d.kmDue && sk && sk.km){
    rate = kmPerDay(d.vehicleId);
    const left = Number(d.kmDue) - sk.km;
    const kd = left <= 0 ? today() : rate > 0 ? addDays(today(), Math.floor(left / rate)) : null;
    if (kd && (!when || kd < when)){ when = kd; byKm = true; }
  }
  return {when, byKm, rate};
}
function deadlinePlan(){
  const t = today(), mon = mondayOf(t), end = addDays(mon, 7 * 8 - 1);
  const items = S.deadlines.filter(d => (byId('vehicles', d.vehicleId) || {}).status!=='wycofany').map(d => ({d, e: dueEstimate(d)})).filter(x => x.e.when && x.e.when <= end).sort((a, b) => a.e.when < b.e.when ? -1 : 1);
  if (!items.length) return '<div class="panel"><div class="empty"><p>W najbliższych 8 tygodniach nie ma żadnych terminów.</p></div></div>';
  const weeks = [{k:'over', l:'Po terminie', f: x => x.e.when < t}];
  for (let i = 0; i < 8; i++){ const a = addDays(mon, 7 * i), b = addDays(a, 6);
    weeks.push({k: a, l: i===0 ? 'Ten tydzień' : i===1 ? 'Przyszły tydzień' : `Tydzień ${fdate(a).slice(0, 5)} – ${fdate(b).slice(0, 5)}`, sub: i < 2 ? `${fdate(a).slice(0, 5)} – ${fdate(b).slice(0, 5)}` : '', f: x => x.e.when >= (i===0 ? t : a) && x.e.when <= b}); }
  const html = weeks.map(w => { const xs = items.filter(w.f); if (!xs.length) return '';
    const cars = new Set(xs.map(x => x.d.vehicleId)).size;
    return `<div class="pl-week ${w.k==='over' ? 'over' : ''}"><div class="pl-h"><b>${w.l}</b>${w.sub ? `<span class="muted small">${w.sub}</span>` : ''}<span class="pill ${w.k==='over' ? 'bad' : 'soon'}">${xs.length} ${isPlural(xs.length,'termin','terminy','terminów')} · ${cars} ${isPlural(cars,'auto','auta','aut')}</span></div>
      ${xs.map(({d, e}) => `<div class="pl-it" ${canEditDoc('deadlines', d) ? `data-edit="deadlines" data-id="${esc(d.id)}" tabindex="0"` : ''}>
        <span class="pl-d num">${fdate(e.when).slice(0, 5)}<em>${DOW[(parse(e.when).getDay() + 6) % 7]}</em></span>
        ${vPlate(d.vehicleId)}
        <span class="pl-t"><b>${esc(d.type)}</b><span class="sub">${e.byKm ? `prognoza wg przebiegu: ${km(d.kmDue)} (jeździ ok. ${Math.round(e.rate)} km/dzień)` : d.kmDue ? `${d.date ? 'albo ' : ''}przy ${km(d.kmDue)}` : 'termin kalendarzowy'}</span></span>
        ${canEditDoc('deadlines', d) && d.type!=='Koniec gwarancji' ? `<button class="small" data-renew="${esc(d.id)}">Wykonane</button>` : ''}</div>`).join('')}</div>`; }).join('');
  return `<p class="muted small" style="margin:0">Terminy „na kilometry” (olej, rozrząd, przegląd gwarancyjny) są przeliczone na datę według tego, ile auto jeździło w ostatnich 14 dniach (liczone z dni, z których są dane – minimum 7). Termin „data albo km” – liczy się to, co wypadnie wcześniej.</p><div class="panel pl">${html}</div>`;
}
