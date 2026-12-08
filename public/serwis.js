/* Emage FLEET — serwis w trzech krokach (kierownik floty i serwisu):
   1. Zgłoszenia – usterki, informacje serwisowe (np. „wymienić rozrząd”) i zbliżające się terminy oleju i rozrządu
      (30 dni albo 2 000 km przed terminem). Zaznaczasz jedno lub kilka (także z różnych aut) → „Zrób zlecenie”.
   2. Zlecenia – warsztat, data, numer ZL/RRRR/NNN (nadaje baza), wydruk / PDF (każde auto na osobnej kartce).
   3. Zakończ naprawę – dla każdego auta: co zrobiono, przebieg, koszt, faktura. Zapis tworzy wpis w książce serwisowej
      (baza sama zamyka usterki, odnawia olej i rozrząd, dopisuje koszt); niezrobione wracają do Zgłoszeń.
   Dane: work_orders, work_order_items (migracja 038). Kierowca widzi tylko swoje usterki (widok w usterki.js). */
'use strict';
const WO_SOON_DAYS = 30, WO_SOON_KM = 2000, WO_OWN = 'EMAGE SERWIS';   // własny warsztat – domyślny na zleceniu
const WO_KIND = {usterka: 'usterka', olej: 'wymiana oleju', rozrzad: 'wymiana rozrządu', inne: 'informacja serwisowa'};
/* Dodatkowe prace do zaznaczenia przy zleceniu i przy zakończeniu naprawy */
const WO_EXTRAS = [['olej', 'Wymiana oleju i filtra oleju'], ['inne', 'Filtr powietrza'], ['inne', 'Filtr paliwa'], ['inne', 'Filtr kabinowy'], ['inne', 'Klocki hamulcowe przód'], ['inne', 'Klocki hamulcowe tył'],
  ['inne', 'Tarcze hamulcowe'], ['inne', 'Płyn hamulcowy'], ['inne', 'Płyn chłodniczy'], ['inne', 'Pasek osprzętu'], ['inne', 'Akumulator'], ['inne', 'Geometria kół']];
/* checkboxy dodatkowych prac dla auta (pomija to, co już jest na zleceniu) */
function woExtrasHtml(pre, vid, have){
  const has = t => have.some(h => normTxt(h)===normTxt(t)) || (t.startsWith('Wymiana oleju') && have.some(h => /olej/i.test(h)));
  return `<div class="wo-extras"><span class="label">${pre==='wm' || pre==='we' ? 'Dodatkowo do wykonania' : 'Wykonano dodatkowo'}</span><div class="wo-ex-list">${WO_EXTRAS.map(([k, t], i) => has(t) ? '' :
    `<label class="check small"><input type="checkbox" data-wo-ex="${pre}-${esc(vid)}" data-kind="${k}" value="${esc(t)}"> ${esc(t)}</label>`).join('')}</div>
    <input data-wo-ex-txt="${pre}-${esc(vid)}" placeholder="Inne – wpisz, np. wymiana amortyzatorów (kilka po przecinku)"></div>`;
}
function woExtrasOf(pre, vid){
  const xs = [...document.querySelectorAll(`[data-wo-ex="${pre}-${vid}"]:checked`)].map(i => ({kind: i.dataset.kind, title: i.value}));
  const txt = ($(`[data-wo-ex-txt="${pre}-${vid}"]`) || {}).value || '';
  txt.split(/[,;]+/).map(s => s.trim()).filter(Boolean).forEach(t => xs.push({kind: /olej/i.test(t) ? 'olej' : 'inne', title: t.slice(0, 200)}));
  return xs;
}
const SVC_TYPES = [['rozrzad', 'Wymiana rozrządu'], ['olej', 'Wymiana oleju'], ['inne', 'Inne (wpisz)']];
const woOn = () => typeof optOn==='function' && optOn('workOrders') && optOn('woItems') && (P().manage || P().service);
const woStaff = () => !!(P().manage || P().service);
const woPicked = new Set();
let woShowDone = false;
const normTxt = x => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ');
const issueKind = i => i.serviceType==='olej' ? 'olej' : i.serviceType==='rozrzad' ? 'rozrzad' : i.serviceType==='inne' ? 'inne' : 'usterka';
const dlKind = d => d.type==='Serwis olejowy' ? 'olej' : d.type==='Wymiana rozrządu' ? 'rozrzad' : null;
/* pozycje już na otwartym zleceniu */
function woOpenRefs(){
  const open = new Set(S.workOrders.filter(o => o.status==='otwarte').map(o => o.id)), iss = new Set(), dl = new Set();
  S.woItems.forEach(x => { if (open.has(x.orderId) && x.status==='zlecone'){ if (x.issueId) iss.add(x.issueId); if (x.deadlineId) dl.add(x.deadlineId); } });
  return {iss, dl};
}
/* Do zrobienia: [{key, vid, kind, title, sub, cls, issue?, deadline?}] */
function woTodo(){
  const {iss, dl} = woOpenRefs(), out = [];
  const live = vid => { const v = byId('vehicles', vid); return v && v.status!=='wycofany'; };
  S.issues.filter(i => i.status!=='naprawione' && live(i.vehicleId) && !iss.has(i.id)).forEach(i => {
    const sev = ISSUE_SEV[i.severity] || ISSUE_SEV.drobna, k = issueKind(i);
    out.push({key: 'i:' + i.id, vid: i.vehicleId, kind: k, title: i.title, issue: i, d: i.date,
      sub: `${fdate(i.date)}${i.createdBy ? ' · ' + esc(pName(i.createdBy)) : ''}${i.km ? ' · przy ' + km(i.km) : ''}`, cls: k==='usterka' ? sev.cls : 'info', sev: k==='usterka' ? sev.l : ''}); });
  S.deadlines.filter(d => dlKind(d) && live(d.vehicleId) && !dl.has(d.id)).forEach(d => {
    const sk = d.kmDue ? svcKm(d.vehicleId) : null, left = sk && sk.km ? Number(d.kmDue) - sk.km : null, days = d.date ? diffDays(today(), d.date) : null;
    const soon = (days!=null && days <= WO_SOON_DAYS) || (left!=null && left <= WO_SOON_KM); if (!soon) return;
    const late = (days!=null && days < 0) || (left!=null && left <= 0);
    out.push({key: 'd:' + d.id, vid: d.vehicleId, kind: dlKind(d), title: d.type, deadline: d, d: d.date || '',
      sub: [left!=null ? (left > 0 ? `za ${new Intl.NumberFormat('pl-PL').format(left)} km` : `przekroczony o ${new Intl.NumberFormat('pl-PL').format(-left)} km`) + (sk.gps ? '' : ' (bez GPS)') : '', left > 0 && typeof kmForecast==='function' ? kmFcTxt(kmForecast(d)) : '', days!=null ? (days >= 0 ? `do ${fdate(d.date)}` : `po terminie od ${fdate(d.date)}`) : ''].filter(Boolean).join(' · '),
      cls: late ? 'bad' : 'warn', sev: late ? 'po terminie' : 'zbliża się'}); });
  return out;
}

function viewRequests(){
  const items = woTodo(), byV = {};
  items.forEach(x => (byV[x.vid] = byV[x.vid] || []).push(x));
  [...woPicked].forEach(k => { if (!items.some(x => x.key===k)) woPicked.delete(k); });
  const sevO = {bad: 0, warn: 1, info: 2, off: 3};
  const vids = Object.keys(byV).sort((a, b) => Math.min(...byV[a].map(x => sevO[x.cls] ?? 3)) - Math.min(...byV[b].map(x => sevO[x.cls] ?? 3)) || String((byId('vehicles', a) || {}).plate).localeCompare((byId('vehicles', b) || {}).plate));
  const inWs = S.woItems.filter(x => x.status==='zlecone' && S.workOrders.some(o => o.id===x.orderId && o.status==='otwarte')).length;
  const head = `<div class="bar"><h2>Zgłoszenia</h2><div class="tools">
      ${canCreate('issues') ? `<button data-new="issues">${ic('alert')}Zgłoś usterkę</button>` : ''}
      <button class="primary" data-svc-info>${ic('plus')}Informacja serwisowa</button></div></div>
    <p class="muted small wo-steps">Zaznacz pozycje (mogą być z kilku aut) i kliknij „Zrób zlecenie”.${inWs ? ` W warsztacie: <a href="#zlecenia">${inWs} ${isPlural(inWs, 'pozycja', 'pozycje', 'pozycji')}</a>.` : ''}</p>`;
  const row = x => `<label class="wo-item ${x.cls}" ${x.issue ? `data-issue-row="${esc(x.issue.id)}"` : ''}><input type="checkbox" data-wo-pick="${esc(x.key)}" ${woPicked.has(x.key) ? 'checked' : ''}>
      <span class="wo-t"><b>${esc(x.title)}</b>${x.issue && typeof isAccident==='function' && isAccident(x.issue) ? ' <span class="pill bad">szkoda</span>' : ''}<span class="sub">${x.sub}</span>${x.issue && x.issue.description ? `<span class="sub">${esc(String(x.issue.description).slice(0, 160))}</span>` : ''}${x.issue ? photoStrip(x.issue.photos) : ''}</span>
      <span class="wo-p"><span class="pill ${x.kind==='usterka' ? 'off' : 'info'}">${WO_KIND[x.kind]}</span>${x.sev ? `<span class="pill ${x.cls}">${esc(x.sev)}</span>` : ''}</span>
      <span class="wo-a">${x.issue && canEditDoc('issues', x.issue) ? `<button type="button" class="small" data-wo-noorder="${esc(x.issue.id)}" title="Np. uzupełniona apteczka – zamyka zgłoszenie bez zlecenia do warsztatu">${ic('check')}Załatwione</button><button type="button" class="small ghost" data-edit="issues" data-id="${esc(x.issue.id)}">Otwórz zgłoszenie</button>` : x.deadline ? `<button type="button" class="small ghost" data-edit="deadlines" data-id="${esc(x.deadline.id)}">Termin</button>` : ''}</span></label>`;
  const groups = vids.map(vid => { const v = byId('vehicles', vid) || {}, xs = byV[vid], all = xs.every(x => woPicked.has(x.key));
    return `<div class="panel wo-veh"><div class="sec-head">${plate(v.plate || '?')}<span class="muted small">${esc([v.make, v.model].filter(Boolean).join(' '))}</span>
      <span class="wo-vbtn"><button type="button" class="small ghost" data-wo-all="${esc(vid)}">${all ? 'Odznacz' : 'Zaznacz wszystkie'}</button></span></div>${xs.map(row).join('')}</div>`; }).join('');
  const n = woPicked.size, cars = new Set(items.filter(x => woPicked.has(x.key)).map(x => x.vid)).size;
  const bar = n ? `<div class="wo-bar-fix"><span><b>${n}</b> ${isPlural(n, 'pozycja', 'pozycje', 'pozycji')} · ${cars} ${isPlural(cars, 'auto', 'auta', 'aut')}</span><button type="button" class="ghost small" data-wo-clear>Wyczyść</button>${items.some(x => woPicked.has(x.key) && x.issue) ? `<button type="button" class="small" data-wo-noorder="*">${ic('check')}Załatwione bez zlecenia</button>` : ''}<button type="button" class="primary" data-wo-make>${ic('clip')}Zrób zlecenie</button></div>` : '';
  const done = S.issues.filter(i => i.status==='naprawione').sort((a, b) => (b.resolvedAt || b.date).localeCompare(a.resolvedAt || a.date));
  const doneHtml = `<details class="panel fold" ${woShowDone ? 'open' : ''} data-wo-done><summary class="sec-head"><h3>Naprawione</h3><span class="count">${done.length}</span></summary>${woShowDone ? `<div class="dl">${done.slice(0, 60).map(i => issueRow(i)).join('')}</div>` : ''}</details>`;
  return head + (typeof mechPanel==='function' ? mechPanel() : '') + (groups || `<div class="panel"><div class="empty"><p>Nic do zrobienia – brak otwartych usterek, informacji serwisowych i zbliżających się wymian oleju i rozrządu.</p></div></div>`) + doneHtml + bar;
}

/* ---------- informacja serwisowa (np. „wymienić rozrząd”) ---------- */
function openSvcInfo(vid){
  const vs = S.vehicles.filter(v => v.status!=='wycofany').sort((a, b) => a.plate.localeCompare(b.plate));
  editing = {col: 'svc-info', base: {}, special: async () => {
    const w = $('#dlg-warn'), vId = $('#si-veh').value, t = $('#si-type').value, txt = $('#si-title').value.trim(), note = $('#si-note').value.trim();
    if (!vId){ w.textContent = 'Wybierz auto.'; w.hidden = false; return; }
    const title = t==='inne' ? txt : (SVC_TYPES.find(x => x[0]===t) || [, ''])[1] + (txt ? ' – ' + txt : '');
    if (!title){ w.textContent = 'Wpisz, co trzeba zrobić.'; w.hidden = false; return; }
    const btn = $('#dlg-save'); btn.disabled = true;
    try {
      const {error} = await sb.from('issues').insert({vehicle_id: vId, title: title.slice(0, 200), description: note || null, severity: 'drobna', status: 'nowe', date: today(), service_type: t});
      if (error) throw dbErr(error);
      await refresh('issues'); closeForm(); toast('Dodano do zgłoszeń');
    } catch(err){ handleWriteErr(err); } finally { btn.disabled = false; }
  }};
  $('#dlg-title').textContent = 'Informacja serwisowa';
  $('#dlg-body').innerHTML = `<div class="field full"><label for="si-veh">Auto *</label><select id="si-veh"><option value="">— wybierz —</option>${vs.map(v => `<option value="${esc(v.id)}" ${v.id===vid ? 'selected' : ''}>${esc(v.plate)} · ${esc(v.make + ' ' + v.model)}</option>`).join('')}</select></div>
    <div class="field"><label for="si-type">Co trzeba zrobić *</label><select id="si-type">${SVC_TYPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
    <div class="field"><label for="si-title">Dopisek / nazwa</label><input id="si-title" placeholder="np. z pompą wody, klocki przód"></div>
    <div class="field full"><label for="si-note">Szczegóły</label><textarea id="si-note" placeholder="opcjonalnie"></textarea></div>
    <p class="muted small field full">Rozrząd i olej z tej informacji po zakończeniu naprawy same ustawią kolejny termin (od przebiegu przy naprawie).</p>
    <div class="warnline" id="dlg-warn" hidden></div>`;
  $('#dlg-save').textContent = 'Dodaj'; $('#dlg-del').hidden = true; $('#scrim').hidden = false;
}

/* ---------- krok 2: zlecenie ---------- */
function openWoMake(keys){
  const all = woTodo(), xs = all.filter(x => keys.includes(x.key)); if (!xs.length) return toast('Zaznacz pozycje do zlecenia');
  const ws = S.workshops.slice().sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const byV = {}; xs.forEach(x => (byV[x.vid] = byV[x.vid] || []).push(x));
  editing = {col: 'wo-make', base: {}, special: async () => {
    const w = $('#dlg-warn'), wsId = $('#wo-ws').value, wsTxt = $('#wo-ws-txt').value.trim(), date = $('#wo-date').value, note = $('#wo-note').value.trim();
    const wsObj = byId('workshops', wsId), wsName = wsObj ? wsObj.name : wsTxt;
    if (!wsName){ w.textContent = 'Wybierz albo wpisz warsztat.'; w.hidden = false; return; }
    if (!date){ w.textContent = 'Podaj datę oddania auta.'; w.hidden = false; return; }
    const btn = $('#dlg-save'); btn.disabled = true;
    try {
      const id = newId();
      const {error} = await sb.from('work_orders').insert({id, workshop_id: wsObj ? wsObj.id : null, workshop: wsName, date, note: note || null}); if (error) throw dbErr(error);
      const rows = xs.map(x => ({order_id: id, vehicle_id: x.vid, issue_id: x.issue ? x.issue.id : null, deadline_id: x.deadline ? x.deadline.id : null, kind: x.kind, title: String(x.title).slice(0, 200), status: 'zlecone'}));
      Object.keys(byV).forEach(vid => woExtrasOf('wm', vid).forEach(e => rows.push({order_id: id, vehicle_id: vid, issue_id: null, deadline_id: null, kind: e.kind, title: e.title, status: 'zlecone'})));
      const r2 = await sb.from('work_order_items').insert(rows); if (r2.error) throw dbErr(r2.error);
      xs.forEach(x => woPicked.delete(x.key));
      await Promise.all(['workOrders', 'woItems', 'issues'].map(c => refresh(c)));
      closeForm(); toast('Zlecenie zapisane'); location.hash = 'zlecenia'; render();
      setTimeout(() => printWorkOrders(id), 200);
    } catch(err){ handleWriteErr(err); } finally { btn.disabled = false; }
  }};
  $('#dialog').classList.add('dlg-wide');
  $('#dlg-title').textContent = 'Nowe zlecenie dla warsztatu';
  const own = ws.find(w => normTxt(w.name)===normTxt(WO_OWN));
  $('#dlg-body').innerHTML = `<div class="field"><label for="wo-ws">Warsztat *</label><select id="wo-ws"><option value="" ${own ? '' : 'selected'}>${own ? 'inny – wpisz poniżej' : esc(WO_OWN) + ' (nasz warsztat)'}</option>${ws.map(w => `<option value="${esc(w.id)}" ${own && w.id===own.id ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select>
      <input id="wo-ws-txt" placeholder="nazwa warsztatu" value="${own ? '' : esc(WO_OWN)}" style="margin-top:6px" ${own ? 'hidden' : ''}></div>
    <div class="field"><label for="wo-date">Data oddania auta *</label><input id="wo-date" type="date" value="${addDays(today(), 1)}"></div>
    <div class="field full"><label for="wo-note">Uwagi do warsztatu</label><textarea id="wo-note" placeholder="np. proszę o kontakt przed wymianą części powyżej 1000 zł"></textarea></div>
    <div class="field full"><span class="label">Na zleceniu (${xs.length} ${isPlural(xs.length, 'pozycja', 'pozycje', 'pozycji')}, ${Object.keys(byV).length} ${isPlural(Object.keys(byV).length, 'auto', 'auta', 'aut')})</span>
      <div class="wo-sum">${Object.entries(byV).map(([vid, ys]) => `<div>${vPlate(vid)}<ul>${ys.map(x => `<li><b>${esc(x.title)}</b>${woItemInfo({kind: x.kind, issueId: x.issue && x.issue.id, deadlineId: x.deadline && x.deadline.id}).map(t => `<span class="sub pre">${esc(t)}</span>`).join('')}</li>`).join('')}</ul>${woExtrasHtml('wm', vid, ys.map(x => x.title))}</div>`).join('')}</div></div>
    <p class="muted small field full">Po zapisaniu otworzy się wydruk (albo zapis do PDF) – każde auto na osobnej kartce.</p>
    <div class="warnline" id="dlg-warn" hidden></div>`;
  $('#wo-ws').addEventListener('change', e => { $('#wo-ws-txt').hidden = !!e.target.value; });
  $('#dlg-save').textContent = 'Zapisz zlecenie'; $('#dlg-del').hidden = true; $('#scrim').hidden = false;
}

function viewWorkOrders(){
  if (!woStaff()) return '';
  if (!woOn()) return `<div class="bar"><h2>Zlecenia</h2></div><div class="panel empty"><h3>Moduł czeka na bazę</h3><p>Uruchom w Supabase migrację <b>038_zlecenia.sql</b>.</p></div>`;
  const items = o => S.woItems.filter(x => x.orderId===o.id);
  const card = o => { const xs = items(o), byV = {}; xs.forEach(x => (byV[x.vehicleId] = byV[x.vehicleId] || []).push(x));
    const w = byId('workshops', o.workshopId), open = o.status==='otwarte';
    return `<div class="panel wo-card ${o.status}"><div class="sec-head"><h3>${esc(o.no || 'Zlecenie')}</h3><span class="muted small">${esc(o.workshop || (w ? w.name : ''))}${w && w.phone ? ` · <a href="tel:${esc(String(w.phone).replace(/\s/g, ''))}">${esc(w.phone)}</a>` : ''} · oddanie ${fdate(o.date)}</span>
        <span class="pill ${open ? 'warn' : o.status==='zakonczone' ? 'ok' : 'off'}">${open ? 'w warsztacie' : o.status==='zakonczone' ? 'zakończone' : 'anulowane'}</span></div>
      ${o.note ? `<p class="muted small sec-empty">${esc(o.note)}</p>` : ''}
      <div class="wo-sum">${Object.entries(byV).map(([vid, ys]) => `<div>${vPlate(vid)}<ul>${ys.map(x => `<li class="${x.status}">${x.status==='zrobione' ? '✓ ' : x.status==='niezrobione' ? '✗ ' : ''}<b>${esc(x.title)}</b>${woItemInfo(x).map(t => `<span class="sub pre">${esc(t)}</span>`).join('')}</li>`).join('')}</ul></div>`).join('')}</div>
      <div class="wo-act"><button class="small" data-wo-print="${esc(o.id)}">${ic('clip')}Drukuj / PDF</button>
        ${open && canWrite ? `<button class="small" data-wo-edit="${esc(o.id)}">Edytuj zlecenie</button><button class="small primary" data-wo-finish="${esc(o.id)}">${ic('check')}Zakończ naprawę</button><button class="small ghost" data-wo-cancel="${esc(o.id)}">Anuluj zlecenie</button>` : ''}</div></div>`; };
  const open = S.workOrders.filter(o => o.status==='otwarte').sort((a, b) => a.date.localeCompare(b.date));
  const closed = S.workOrders.filter(o => o.status!=='otwarte').sort((a, b) => (b.closedAt || b.createdAt || '').localeCompare(a.closedAt || a.createdAt || '')).slice(0, 30);
  const ws = S.workshops.slice().sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  return `<div class="bar"><h2>Zlecenia</h2><div class="tools"><a class="btn primary" href="#usterki">${ic('plus')}Nowe zlecenie ze zgłoszeń</a></div></div>

    ${open.map(card).join('') || '<div class="panel"><div class="empty"><p>Brak otwartych zleceń. Zrób je w Zgłoszeniach.</p></div></div>'}
    ${closed.length ? `<details class="panel fold"><summary class="sec-head"><h3>Zakończone i anulowane</h3><span class="count">${closed.length}</span></summary>${closed.map(card).join('')}</details>` : ''}
    <details class="panel fold"><summary class="sec-head"><h3>Warsztaty</h3><span class="count">${ws.length}</span></summary>
      <div class="dl">${ws.map(w => `<div class="mini"><span>${ic('wrench')}</span><span><b>${esc(w.name)}</b><span class="sub">${esc([w.kind, w.address, w.phone].filter(Boolean).join(' · '))}</span></span><span class="mini-r">${canCreate('workshops') ? `<button class="small ghost" data-edit="workshops" data-id="${esc(w.id)}">Edytuj</button>` : ''}</span></div>`).join('') || '<p class="muted sec-empty">Dodaj warsztaty, z którymi współpracujesz – wybierzesz je przy zleceniu.</p>'}</div>
      ${canCreate('workshops') ? `<p class="sec-empty"><button class="small" data-new="workshops">${ic('plus')}Warsztat</button></p>` : ''}</details>`;
}

/* Pełny opis pozycji zlecenia: kto i kiedy zgłosił, przy jakim przebiegu, waga, szczegóły, notatki terminu */
function woItemInfo(x){
  const i = x.issueId ? byId('issues', x.issueId) : null, d = x.deadlineId ? byId('deadlines', x.deadlineId) : null, out = [];
  if (i){
    out.push([WO_KIND[x.kind] || '', i.date ? 'zgłoszone ' + fdate(i.date) : '', i.createdBy ? pName(i.createdBy) : '', i.km ? 'przy ' + km(i.km) : '', x.kind==='usterka' && ISSUE_SEV[i.severity] ? ISSUE_SEV[i.severity].l.toLowerCase() : ''].filter(Boolean).join(' · '));
    if (i.description) out.push(i.description);
    if (i.repairNote) out.push('Uwagi: ' + i.repairNote);
  } else if (d){
    const sk = d.kmDue ? svcKm(d.vehicleId) : null;
    out.push([WO_KIND[x.kind] || '', d.kmDue ? 'termin przy ' + km(d.kmDue) + (sk && sk.km ? ` (teraz ${km(sk.km)})` : '') : '', d.date ? 'do ' + fdate(d.date) : '', d.lastDoneKm ? 'ostatnio przy ' + km(d.lastDoneKm) : ''].filter(Boolean).join(' · '));
    if (d.note) out.push(d.note);
  } else out.push(x.kind==='olej' ? 'wymiana oleju' : x.kind==='rozrzad' ? WO_KIND.rozrzad : 'dodatkowa praca');
  return out.filter(Boolean);
}

/* ---------- wydruk: strona tytułowa + każde auto na osobnej kartce ---------- */
function printWorkOrders(id){
  const o = byId('workOrders', id); if (!o) return;
  const xs = S.woItems.filter(x => x.orderId===id && x.status!=='niezrobione'), byV = {};
  xs.forEach(x => (byV[x.vehicleId] = byV[x.vehicleId] || []).push(x));
  const w = byId('workshops', o.workshopId), box = '<span class="wo-box"></span>';
  let el = $('#print-area'); if (!el){ el = document.createElement('div'); el.id = 'print-area'; document.body.appendChild(el); }
  const head = sub => `<div class="pa-h"><div><b>Emage Group</b><span>Zlecenie dla warsztatu ${esc(o.no || '')}</span></div><div class="pa-r">${fdate(o.date)}${sub ? `<br>${sub}` : ''}</div></div>`;
  const cars = Object.keys(byV);
  // jeden dokument: nagłówek zlecenia + auta po kolei; nowa kartka tylko, gdy auto nie mieści się na bieżącej
  el.innerHTML = `<div class="pa wo-print">${head('')}
      <table class="pa-t"><tr><th>Warsztat</th><td><b>${esc(o.workshop || (w ? w.name : ''))}</b>${w && (w.address || w.phone) ? ` · ${esc([w.address, w.phone].filter(Boolean).join(' · '))}` : ''}</td></tr>
        <tr><th>Data oddania</th><td>${fdate(o.date)}</td></tr>
        ${o.note ? `<tr><th>Uwagi do zlecenia</th><td>${esc(o.note).replace(/\n/g, '<br>')}</td></tr>` : ''}</table>
    ${cars.map(vid => { const v = byId('vehicles', vid) || {}, sk = svcKm(vid);
      return `<div class="wo-car"><h1>${esc(v.plate || '')} · ${esc([v.make, v.model].filter(Boolean).join(' '))}</h1>
        <table class="pa-t wo-v"><tr><th>VIN</th><td>${esc(v.vin || '')}</td><th>Rok / paliwo</th><td>${esc([v.year, v.fuel].filter(Boolean).join(' · '))}</td></tr>
          <tr><th>Przebieg</th><td>${sk.km ? km(sk.km) : ''} (sprawdź: __________ km)</td><th>Opony</th><td>${esc(v.tireSize || '')}</td></tr></table>
        <table class="pa-t wo-t"><tr><th style="width:24px"></th><th>Do zrobienia</th><th style="width:32%">Uwagi warsztatu, części, koszt</th></tr>
          ${byV[vid].map(x => `<tr><td>${box}</td><td><b>${esc(x.title)}</b>${woItemInfo(x).map(t => `<br><span class="pa-s">${esc(t).replace(/\n/g, '<br>')}</span>`).join('')}</td><td></td></tr>`).join('')}
          <tr><td>${box}</td><td>&nbsp;</td><td></td></tr></table></div>`; }).join('')}
      <div class="pa-sign wo-car"><div>Zlecający (Emage)</div><div>Warsztat – przyjęcie</div><div>Odbiór ${cars.length > 1 ? 'aut' : 'auta'}</div></div></div>`;
  document.documentElement.classList.add('print-doc');
  setTimeout(() => { window.print(); document.documentElement.classList.remove('print-doc'); }, 60);
}

/* ---------- krok 3: zakończenie naprawy ---------- */
function openWoFinish(id){
  const o = byId('workOrders', id); if (!o) return;
  const xs = S.woItems.filter(x => x.orderId===id && x.status==='zlecone'), byV = {};
  xs.forEach(x => (byV[x.vehicleId] = byV[x.vehicleId] || []).push(x));
  const vids = Object.keys(byV);
  editing = {col: 'wo-finish', base: {}, special: async () => {
    const w = $('#dlg-warn'), date = $('#wf-date').value, nf = n => new Intl.NumberFormat('pl-PL').format(n);
    if (!date){ w.textContent = 'Podaj datę naprawy.'; w.hidden = false; return; }
    const plan = [];
    for (const vid of vids){
      const done = byV[vid].filter(x => $(`#wf-x-${x.id}`).checked), kmV = Math.round(Number(String($(`#wf-km-${vid}`).value).replace(/\s/g, ''))), cost = Number(String($(`#wf-cost-${vid}`).value || '0').replace(/\s/g, '').replace(',', '.'));
      const plateV = (byId('vehicles', vid) || {}).plate || '';
      if (done.length && !(kmV > 0)){ w.textContent = `${plateV}: wpisz przebieg przy naprawie.`; w.hidden = false; $(`#wf-km-${vid}`).focus(); return; }
      if (isNaN(cost) || cost < 0){ w.textContent = `${plateV}: koszt musi być liczbą.`; w.hidden = false; return; }
      const ex = woExtrasOf('wf', vid);
      if (ex.length && !(kmV > 0)){ w.textContent = `${plateV}: wpisz przebieg przy naprawie.`; w.hidden = false; $(`#wf-km-${vid}`).focus(); return; }
      plan.push({vid, done, ex, rest: byV[vid].filter(x => !done.includes(x)), km: kmV, cost, extra: $(`#wf-desc-${vid}`).value.trim(), file: ($(`#wf-file-${vid}`).files || [])[0] || null});
    }
    const btn = $('#dlg-save'); btn.disabled = true;
    try {
      for (const p of plan){
        let entryId = null;
        if (p.done.length || p.ex.length){
          const row = {vehicle_id: p.vid, date, km: p.km, workshop: o.workshop || null, cost: p.cost || null,
            description: ([...p.done, ...p.ex].map(x => x.title).join('; ') + (p.extra ? ' – ' + p.extra : '')).slice(0, 500), note: o.no ? 'Zlecenie ' + o.no : null,
            oil_change: [...p.done, ...p.ex].some(x => x.kind==='olej'), timing_change: p.done.some(x => x.kind==='rozrzad'),
            issue_ids: p.done.map(x => x.issueId).filter(Boolean)};
          if (p.file){ const up = await uploadDocFile(p.file); Object.assign(row, {storage_path: up.id, file_name: p.file.name, content_type: up.contentType}); }
          const r = await sb.from('service_entries').insert(row).select('id').single(); if (r.error) throw dbErr(r.error);
          entryId = r.data.id;
          if (p.done.length){ const u = await sb.from('work_order_items').update({status: 'zrobione', service_entry_id: entryId}).in('id', p.done.map(x => x.id)); if (u.error) throw dbErr(u.error); }
          if (p.ex.length){ const u = await sb.from('work_order_items').insert(p.ex.map(e => ({order_id: id, vehicle_id: p.vid, kind: e.kind, title: e.title, status: 'zrobione', service_entry_id: entryId}))); if (u.error) throw dbErr(u.error); }
        }
        if (p.rest.length){ const u = await sb.from('work_order_items').update({status: 'niezrobione'}).in('id', p.rest.map(x => x.id)); if (u.error) throw dbErr(u.error); }
      }
      const r = await sb.from('work_orders').update({status: 'zakonczone', closed_at: new Date().toISOString()}).eq('id', id); if (r.error) throw dbErr(r.error);
      await Promise.all(['workOrders', 'woItems', 'issues', 'deadlines', 'serviceEntries', 'costs', 'vehicles'].map(c => refresh(c)));
      const back = plan.reduce((s, p) => s + p.rest.length, 0);
      closeForm(); toast(`Naprawa zakończona – zapisano w historii napraw${back ? `; ${back} niezrobione wróciły do zgłoszeń` : ''}`);
    } catch(err){ handleWriteErr(err); } finally { btn.disabled = false; }
  }};
  $('#dialog').classList.add('dlg-wide');
  $('#dlg-title').textContent = `Zakończ naprawę ${o.no || ''}`;
  $('#dlg-body').innerHTML = `<div class="field"><label for="wf-date">Data naprawy *</label><input id="wf-date" type="date" value="${today()}"></div><div class="field"><span class="label">Warsztat</span><b>${esc(o.workshop || '')}</b></div>
    ${vids.map(vid => { const v = byId('vehicles', vid) || {}, sk = svcKm(vid);
      return `<fieldset class="field full wf-veh"><legend>${plate(v.plate || '?')} <span class="muted small">${esc([v.make, v.model].filter(Boolean).join(' '))}</span></legend>
        <div class="wf-items">${byV[vid].map(x => `<label class="check"><input type="checkbox" id="wf-x-${esc(x.id)}" checked> <span><b>${esc(x.title)}</b>${woItemInfo(x).map(t => `<span class="sub pre">${esc(t)}</span>`).join('')}</span></label>`).join('')}</div>
        ${woExtrasHtml('wf', vid, byV[vid].map(x => x.title))}
        <div class="wf-grid"><div><label for="wf-km-${esc(vid)}">Przebieg (km) *</label><input id="wf-km-${esc(vid)}" type="text" inputmode="numeric" value="${sk.km ? Math.round(sk.km) : ''}"></div>
          <div><label for="wf-cost-${esc(vid)}">Koszt netto (zł)</label><input id="wf-cost-${esc(vid)}" type="text" inputmode="decimal" placeholder="np. 1 850"></div>
          <div class="wf-wide"><label for="wf-desc-${esc(vid)}">Co jeszcze zrobiono / części</label><input id="wf-desc-${esc(vid)}" placeholder="opcjonalnie"></div>
          <div class="wf-wide"><label for="wf-file-${esc(vid)}">Faktura (PDF albo zdjęcie)</label><input id="wf-file-${esc(vid)}" type="file" accept="${DOC_TYPES.join(',')}"></div></div></fieldset>`; }).join('')}
    <p class="muted small field full">Odznacz to, czego nie zrobiono – wróci do Zgłoszeń. Zrobione usterki zamkną się same, a wymiana oleju (także zaznaczona dodatkowo) i rozrządu ustawi kolejny termin od wpisanego przebiegu.</p>
    <div class="warnline" id="dlg-warn" hidden></div>`;
  $('#dlg-save').textContent = 'Zakończ naprawę'; $('#dlg-del').hidden = true; $('#scrim').hidden = false;
}
async function woCancel(id){
  const o = byId('workOrders', id); if (!o) return;
  if (!confirmTwice('wo-cancel-' + id, 'Kliknij jeszcze raz „Anuluj zlecenie” – pozycje wrócą do Zgłoszeń.')) return;
  try {
    const ids = S.woItems.filter(x => x.orderId===id && x.status==='zlecone').map(x => x.id);
    if (ids.length){ const u = await sb.from('work_order_items').update({status: 'niezrobione'}).in('id', ids); if (u.error) throw dbErr(u.error); }
    const r = await sb.from('work_orders').update({status: 'anulowane', closed_at: new Date().toISOString()}).eq('id', id); if (r.error) throw dbErr(r.error);
    await Promise.all(['workOrders', 'woItems', 'issues'].map(c => refresh(c))); toast('Zlecenie anulowane – pozycje wróciły do Zgłoszeń');
  } catch(err){ handleWriteErr(err); }
}
let woConfirm = {k: '', t: 0};
function confirmTwice(k, msg){ const now = Date.now(); if (woConfirm.k===k && now - woConfirm.t < 5000){ woConfirm = {k: '', t: 0}; return true; } woConfirm = {k, t: now}; toast(msg); return false; }
/* zlecenie z karty auta: wszystkie otwarte pozycje tego auta */
function woForVehicle(vid){
  const keys = woTodo().filter(x => x.vid===vid).map(x => x.key);
  if (!keys.length) return toast('To auto nie ma otwartych zgłoszeń ani zbliżających się wymian oleju i rozrządu. Dodaj informację serwisową.');
  openWoMake(keys);
}
/* zgłoszenie załatwione bez zlecenia do warsztatu (np. uzupełniona apteczka, kamizelka, trójkąt) – zamyka usterkę z adnotacją */
async function woNoOrder(id){
  const all = id==='*', ids = all ? woTodo().filter(x => woPicked.has(x.key) && x.issue && canEditDoc('issues', x.issue)).map(x => x.issue.id) : [id];
  if (!ids.length) return toast('Zaznacz zgłoszenia usterek – terminów serwisowych nie da się tak zamknąć');
  const skip = all ? [...woPicked].filter(k => k.startsWith('d:')).length : 0;
  if (!confirmTwice('noorder' + ids.join(','), `Kliknij jeszcze raz, żeby zamknąć ${ids.length} ${isPlural(ids.length, 'zgłoszenie', 'zgłoszenia', 'zgłoszeń')} bez zlecenia`)) return;
  try {
    const at = new Date().toISOString();
    await dbUpdateMany('issues', ids.map(i => { const is = byId('issues', i), note = [is && is.repairNote, `Załatwione bez zlecenia (${fdate(today())})`].filter(Boolean).join(' · ');
      return [i, {status: 'naprawione', resolvedAt: today(), repairNote: note.slice(0, 500), updatedAt: at, ...(myId ? {updatedBy: myId} : {})}]; }));
    ids.forEach(i => woPicked.delete('i:' + i));
    toast(`Zamknięto ${ids.length} ${isPlural(ids.length, 'zgłoszenie', 'zgłoszenia', 'zgłoszeń')} bez zlecenia${skip ? ` · ${skip} ${isPlural(skip, 'termin został', 'terminy zostały', 'terminów zostało')} zaznaczone` : ''}`); render();
  } catch(err){ handleWriteErr(err); }
}
const woCount = () => woOn() ? S.workOrders.filter(o => o.status==='otwarte').length : 0;

document.addEventListener('change', e => {
  const c = e.target.closest && e.target.closest('[data-wo-pick]'); if (!c) return;
  c.checked ? woPicked.add(c.dataset.woPick) : woPicked.delete(c.dataset.woPick); render();
});
document.addEventListener('toggle', e => { if (e.target.matches && e.target.matches('[data-wo-done]')){ const o = e.target.open; if (o!==woShowDone){ woShowDone = o; render(); } } }, true);
document.addEventListener('click', e => {
  const t = e.target.closest('[data-wo-noorder],[data-svc-info],[data-wo-all],[data-wo-clear],[data-wo-make],[data-wo-print],[data-wo-finish],[data-wo-cancel],[data-wo-veh]'); if (!t || t.closest('#dialog')) return;
  e.preventDefault();
  if (t.dataset.svcInfo!==undefined) return openSvcInfo(t.dataset.svcInfo || '');
  if (t.dataset.woAll){ const ks = woTodo().filter(x => x.vid===t.dataset.woAll).map(x => x.key), all = ks.every(k => woPicked.has(k)); ks.forEach(k => all ? woPicked.delete(k) : woPicked.add(k)); render(); return; }
  if (t.dataset.woClear!==undefined){ woPicked.clear(); render(); return; }
  if (t.dataset.woNoorder) return woNoOrder(t.dataset.woNoorder);
  if (t.dataset.woMake!==undefined) return openWoMake([...woPicked]);
  if (t.dataset.woPrint) return printWorkOrders(t.dataset.woPrint);
  if (t.dataset.woFinish) return openWoFinish(t.dataset.woFinish);
  if (t.dataset.woCancel) return woCancel(t.dataset.woCancel);
  if (t.dataset.woVeh) return woForVehicle(t.dataset.woVeh);
});

/* ---------- edycja otwartego zlecenia: warsztat, data, uwagi, usuwanie i dopisywanie pozycji ---------- */
function openWoEdit(id){
  const o = byId('workOrders', id); if (!o || o.status!=='otwarte') return;
  const items = S.woItems.filter(x => x.orderId===id), ws = S.workshops.slice().sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const vids = [...new Set(items.map(x => x.vehicleId))];
  const todo = woTodo(), tByV = {}; todo.forEach(x => (tByV[x.vid] = tByV[x.vid] || []).push(x));
  const otherV = Object.keys(tByV).filter(v => !vids.includes(v)).sort((a, b) => ((byId('vehicles', a) || {}).plate || '').localeCompare((byId('vehicles', b) || {}).plate || ''));
  const wsSel = ws.find(w => w.id===o.workshopId);
  editing = {col: 'wo-edit', base: {}, special: async () => {
    const w = $('#dlg-warn'), warn = t => { w.textContent = t; w.hidden = false; };
    const wsId = $('#woe-ws').value, wsObj = byId('workshops', wsId), wsName = wsObj ? wsObj.name : $('#woe-ws-txt').value.trim(), date = $('#woe-date').value, note = $('#woe-note').value.trim();
    if (!wsName) return warn('Wybierz albo wpisz warsztat.'); if (!date) return warn('Podaj datę oddania auta.');
    const del = [...document.querySelectorAll('[data-woe-del]:checked')].map(c => c.dataset.woeDel);
    const addKeys = [...document.querySelectorAll('[data-woe-add]:checked')].map(c => c.dataset.woeAdd);
    const adds = todo.filter(x => addKeys.includes(x.key)).map(x => ({order_id: id, vehicle_id: x.vid, issue_id: x.issue ? x.issue.id : null, deadline_id: x.deadline ? x.deadline.id : null, kind: x.kind, title: String(x.title).slice(0, 200), status: 'zlecone'}));
    [...new Set([...vids, ...adds.map(a => a.vehicle_id)])].forEach(vid => woExtrasOf('we', vid).forEach(e => adds.push({order_id: id, vehicle_id: vid, issue_id: null, deadline_id: null, kind: e.kind, title: e.title, status: 'zlecone'})));
    if (items.length - del.length + adds.length <= 0) return warn('Na zleceniu nie zostałaby żadna pozycja – zamiast tego anuluj zlecenie.');
    const ren = [...document.querySelectorAll('[data-woe-title]')].map(i => ({id: i.dataset.woeTitle, title: i.value.trim()}))
      .filter(r => !del.includes(r.id) && r.title !== ((items.find(x => x.id===r.id) || {}).title || ''));
    if (ren.some(r => !r.title)) return warn('Pozycja nie może być pusta – wpisz treść albo zaznacz „usuń”.');
    const btn = $('#dlg-save'); btn.disabled = true;
    try {
      const r1 = await sb.from('work_orders').update({workshop_id: wsObj ? wsObj.id : null, workshop: wsName, date, note: note || null}).eq('id', id); if (r1.error) throw dbErr(r1.error);
      for (const r of ren){ const rr = await sb.from('work_order_items').update({title: r.title.slice(0, 200)}).eq('id', r.id); if (rr.error) throw dbErr(rr.error); }
      if (del.length){ const r2 = await sb.from('work_order_items').delete().in('id', del); if (r2.error) throw dbErr(r2.error); }
      if (adds.length){ const r3 = await sb.from('work_order_items').insert(adds); if (r3.error) throw dbErr(r3.error); }
      addKeys.forEach(k => woPicked.delete(k));
      await Promise.all(['workOrders', 'woItems', 'issues'].map(c => refresh(c)));
      closeForm(); toast(`Zapisano zmiany w zleceniu${ren.length ? ` · poprawiono ${ren.length}` : ''}${del.length ? ` · usunięto ${del.length}` : ''}${adds.length ? ` · dodano ${adds.length}` : ''}`);
      if (del.length || adds.length || ren.length) setTimeout(() => printWorkOrders(id), 200);   // pozycje się zmieniły – od razu aktualny wydruk dla warsztatu
    } catch(err){ handleWriteErr(err); } finally { btn.disabled = false; }
  }};
  const itemRow = x => `<li class="woe-item"><div class="woe-row"><input class="woe-title" data-woe-title="${esc(x.id)}" value="${esc(x.title)}" maxlength="200" aria-label="Treść pozycji">
    <label class="check small"><input type="checkbox" data-woe-del="${esc(x.id)}"> usuń</label></div>${woItemInfo(x).slice(0, 1).map(t => `<span class="sub pre">${esc(t)}</span>`).join('')}</li>`;
  const todoRow = x => `<li><label class="check small"><input type="checkbox" data-woe-add="${esc(x.key)}"> <b>${esc(x.title)}</b></label><span class="sub">${x.sub || ''}</span></li>`;
  $('#dialog').classList.add('dlg-wide');
  $('#dlg-title').textContent = `Edytuj zlecenie ${o.no || ''}`.trim();
  $('#dlg-body').innerHTML = `<div class="field"><label for="woe-ws">Warsztat *</label><select id="woe-ws"><option value="" ${wsSel ? '' : 'selected'}>inny – wpisz poniżej</option>${ws.map(w => `<option value="${esc(w.id)}" ${wsSel && w.id===wsSel.id ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select>
      <input id="woe-ws-txt" placeholder="nazwa warsztatu" value="${wsSel ? '' : esc(o.workshop || '')}" style="margin-top:6px" ${wsSel ? 'hidden' : ''}></div>
    <div class="field"><label for="woe-date">Data oddania auta *</label><input id="woe-date" type="date" value="${esc(o.date || today())}"></div>
    <div class="field full"><label for="woe-note">Uwagi do warsztatu</label><textarea id="woe-note">${esc(o.note || '')}</textarea></div>
    <div class="field full"><span class="label">Pozycje na zleceniu – treść możesz poprawić, „usuń” zdejmuje pozycję (usterka wróci do Zgłoszeń)</span>
      <div class="wo-sum">${vids.map(vid => `<div>${vPlate(vid)}<ul>${items.filter(x => x.vehicleId===vid).map(itemRow).join('')}
        ${(tByV[vid] || []).map(todoRow).join('')}</ul>${woExtrasHtml('we', vid, items.filter(x => x.vehicleId===vid).map(x => x.title))}</div>`).join('')}</div></div>
    ${otherV.length ? `<details class="field full"><summary class="small"><b>Dodaj pozycje innych aut</b> (${otherV.length} ${isPlural(otherV.length, 'auto', 'auta', 'aut')} ma otwarte zgłoszenia lub terminy)</summary>
      <div class="wo-sum">${otherV.map(vid => `<div>${vPlate(vid)}<ul>${tByV[vid].map(todoRow).join('')}</ul></div>`).join('')}</div></details>` : ''}
    <p class="muted small field full">Gdy zmienisz pozycje, po zapisaniu otworzy się nowy wydruk dla warsztatu.</p>
    <div class="warnline" id="dlg-warn" hidden></div>`;
  $('#woe-ws').addEventListener('change', e => { $('#woe-ws-txt').hidden = !!e.target.value; });
  $('#dlg-save').textContent = 'Zapisz zmiany'; $('#dlg-del').hidden = true; $('#scrim').hidden = false;
}
document.addEventListener('click', e => { const b = e.target.closest('[data-wo-edit]'); if (!b || b.closest('#dialog')) return; e.preventDefault(); openWoEdit(b.dataset.woEdit); });
