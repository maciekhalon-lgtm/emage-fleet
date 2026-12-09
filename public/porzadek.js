/* Emage FLEET — układ stron: grupy menu z zakładkami (Grafik, Serwis, Raporty, Pracownicy),
   książka serwisowa wszystkich aut, lista kierowców i Ustawienia w jednym miejscu */
'use strict';

/* ---------- grupy menu i zakładki ---------- */
const GROUPS = {
  rezerwacje: [['przydzial','Grafik', () => !serviceOnly()], ['trasy','Trasy', () => !!P().manage]],
  planer:     [['mapa-tras','Planer tras', () => typeof mtOn==='function' && mtOn()]],
  listy:      [['listy','Listy przewozowe', () => !!P().manage], ['zwroty','Zwroty', () => !!P().manage && optOn('returns')], ['palety','Palety', () => !!P().manage && optOn('palletMoves')], ['zlecenia-tr','Zlecenia transportowe', () => !!P().manage && optOn('transportOrders')]],
  serwis:     [['usterki','Zgłoszenia', () => true], ['serwis-terminy','Terminy', () => typeof cdOn==='function' && cdOn()], ['zlecenia','Zlecenia', () => typeof woOn==='function' && woOn()], ['ksiazka','Historia napraw', () => !!P().service], ['plan','Plan serwisu', () => planOn() && !(typeof woOn==='function' && woOn())], ['opony','Opony', () => tiresOn()], ['magazyn','Magazyn części', () => typeof partsCanSee==='function' && partsCanSee() && partsOn()]],
  paliwo:     [['karty','Karty', () => !!P().manage], ['spalanie','Spalanie', () => !!P().manage], ['poza','Poza transportem', () => !!P().manage]],
  koszty:     [['koszty','Podsumowanie', () => !!(P().manage || P().reports)], ['rozliczenie','Według aut', () => !!P().manage], ['wydatki','Wydatki', () => true], ['umowy','Leasing i umowy', () => contractsOn()]],
  ludzie:     [['kierowcy','Kierowcy', () => !serviceOnly()], ['karta-pracy','Karta pracy', () => !!P().manage && optOn('workEvents')], ['uzytkownicy','Użytkownicy', () => !!P().manage]],
  ustawienia: [['ustawienia','Ustawienia', () => !!P().manage], ['historia','Historia zmian', () => !!P().history]],
};
/* Zakładki „w środku” innej zakładki: przełącznik na górze strony zamiast osobnej pozycji w menu */
const INNER = {
  pojazdy:  [['pojazdy','Lista aut', () => true], ['ranking','Ranking aut', () => !!P().manage], ['terminy','Terminy', () => !!(P().manage || P().service)]],
  kierowcy: [['kierowcy','Lista kierowców', () => true], ['ranking-kierowcy','Ranking kierowców', () => !!P().manage]],
};
const innerParent = t => Object.keys(INNER).find(p => INNER[p].some(([k]) => k===t && k!==p)) || '';
const groupOf = t => { t = innerParent(t) || t; return Object.keys(GROUPS).find(g => GROUPS[g].some(([k]) => k===t)) || ''; };
const MECH_TABS = ['serwis-terminy', 'usterki', 'magazyn'];
const tabAllowed = t => { if (P().mechanic) return MECH_TABS.includes(t); const par = innerParent(t); if (par){ const e = INNER[par].find(([k]) => k===t); if (!e[2]()) return false; t = par; }
  const g = groupOf(t); if (!g) return true; const e = GROUPS[g].find(([k]) => k===t); return !!(e && e[2]()); };
function innerTabs(){
  const par = INNER[tab] ? tab : innerParent(tab); if (!par || (par==='pojazdy' && cardId)) return '';
  const list = INNER[par].filter(([, , ok]) => ok()); if (list.length < 2) return '';
  return `<div class="seg inner-tabs" role="group" aria-label="Widok">${list.map(([k, l]) => { const c = k==='liczniki' && P().manage ? odoAllCount() : k==='wyposazenie' || k==='terminy' ? tabCount(k).n || 0 : 0;
    return `<a href="#${k}" class="${k===tab ? 'on' : ''}" ${k===tab ? 'aria-current="true"' : ''}>${l}${c ? ` <span class="count bad">${c}</span>` : ''}</a>`; }).join('')}</div>`;
}
/* Liczniki przy zakładkach */
function tabCount(t){
  if (t==='usterki'){ const oi = openIssues(); return {n: oi.length, bad: oi.some(i => i.severity==='stop')}; }
  if (t==='terminy'){ const u = S.deadlines.filter(d => !isKmDl(d) && dlState(d).cls==='bad').length; return {n: u, bad: u > 0}; }
  if (t==='uzytkownicy' && P().manage){ const n = pendingUsers().length + pendingRequests().length + openDisputes().length; return {n, bad: n > 0}; }
  if (t==='liczniki' && P().manage){ const n = odoAllCount(); return {n, bad: n > 0}; }
  if (t==='karty' && P().manage){ const n = suspTodoCount(); return {n, bad: n > 0}; }
  if (t==='spalanie' && P().manage && typeof spData==='function'){ const fl = typeof flaggedCosts==='function' ? flaggedCosts().length : 0, n = spData().ok.filter(r => r.rate > theftOf(r.v.id)).length + fl; return {n, bad: n > 0}; }
  if (t==='opony' && typeof tiresOn==='function' && tiresOn()){ const n = tireProblems().filter(x => x.t.location==='na_aucie').length; return {n, bad: tireProblems().some(x => x.t.location==='na_aucie' && x.w.some(([c]) => c==='bad'))}; }
  if (t==='wyposazenie' && typeof eqOn==='function' && eqOn()){ const p = eqProblems(); return {n: p.length, bad: p.some(x => x.s.cls==='bad')}; }
  if (t==='umowy' && typeof contractsOn==='function' && contractsOn()){ const p = contractProblems(); return {n: p.length, bad: p.some(x => x.i.warn.some(([c]) => c==='bad'))}; }
  if (t==='plan' && typeof planOn==='function') return planCount();
  if (t==='serwis-terminy' && typeof cdCount==='function') return cdCount();
  if (t==='zlecenia' && typeof woCount==='function'){ const n = woCount(); return {n, bad: false}; }
  if (t==='przydzial'){ const cf = conflicts().size; return {n: cf, bad: cf > 0}; }
  return {n: 0, bad: false};
}
function groupCount(g){ const c = GROUPS[g].filter(([, , ok]) => ok()).map(([k]) => tabCount(k)); return {n: c.reduce((s, x) => s + x.n, 0), bad: c.some(x => x.bad)}; }
function subTabs(){
  const g = groupOf(tab); if (!g) return innerTabs();
  const list = GROUPS[g].filter(([, , ok]) => ok());
  if (list.length < 2) return innerTabs();
  return `<nav class="subtabs" aria-label="Zakładki">${list.map(([k, l]) => { const c = tabCount(k);
    return `<a href="#${k}" ${k===(innerParent(tab) || tab) ? 'aria-current="page"' : ''}>${l}${c.n ? ` <span class="count ${c.bad ? 'bad' : ''}">${c.n}</span>` : ''}</a>`; }).join('')}</nav>` + innerTabs();
}
/* Link w menu prowadzi do pierwszej dostępnej zakładki grupy */
/* górne menu na komputerze: stopniowo ciaśniej, aż wszystko się zmieści (bez przewijania i nachodzenia) */
function fitNav(){
  const side = document.getElementById('side'), nav = document.getElementById('tabs'); if (!side || !nav) return;
  side.classList.remove('nav-c1', 'nav-c2', 'nav-c3');
  if (innerWidth <= 1000) return;
  for (const c of ['nav-c1', 'nav-c2', 'nav-c3']){ if (nav.scrollWidth <= nav.clientWidth + 1) break; side.classList.add(c); }
}
addEventListener('resize', () => { clearTimeout(fitNav.t); fitNav.t = setTimeout(fitNav, 80); });
/* Menu pamięta ostatnio otwartą zakładkę w każdej grupie – „Serwis” wraca tam, gdzie skończyłeś (mniej klikania) */
const navLast = (() => { try { return JSON.parse(localStorage.getItem('ef-nav-last') || '{}'); } catch(_){ return {}; } })();
function navRemember(t){
  const g = groupOf(t); if (!g || navLast[g]===t) return;
  navLast[g] = t; try { localStorage.setItem('ef-nav-last', JSON.stringify(navLast)); } catch(_){}
}
function syncNav(){
  document.querySelectorAll('[data-group]').forEach(a => {
    const g = a.dataset.group, first = GROUPS[g].find(([, , ok]) => ok());
    a.hidden = !first || !!P().mycar || (a.id==='bb-usterki' && canDrive()) || (!!P().mechanic && g!=='serwis');
    const last = navLast[g] && tabAllowed(navLast[g]) && groupOf(navLast[g])===g ? navLast[g] : null;
    if (first) a.setAttribute('href', '#' + (last || first[0]));
    const c = a.querySelector('.count'); if (c){ const x = groupCount(g); c.textContent = x.n; c.hidden = !x.n; c.classList.toggle('bad', x.bad); }
  });
  document.querySelectorAll('#tabs a[data-tab], #bottombar a[data-tab]').forEach(a => { if (P().mechanic) a.hidden = true; else if (a.dataset.tab!=='moje' && a.hidden) a.hidden = false; });
  requestAnimationFrame(fitNav);
}

/* ---------- książka serwisowa wszystkich aut ---------- */
let svcVeh = '';
function viewServiceBook(){
  const add = canCreate('serviceEntries') ? `<button class="primary" data-new="serviceEntries" ${svcVeh ? `data-veh="${esc(svcVeh)}"` : ''}>${ic('plus')}Wpis serwisowy</button>` : '';
  const vs = S.vehicles.slice().sort((a, b) => String(a.plate).localeCompare(b.plate));
  const head = `<div class="bar"><h2>Historia napraw</h2><div class="tools"><select id="svc-veh" style="width:auto" aria-label="Pojazd"><option value="">Wszystkie auta</option>${vs.map(v => `<option value="${esc(v.id)}" ${v.id===svcVeh ? 'selected' : ''}>${esc(v.plate)}</option>`).join('')}</select>${add}</div></div>`;
  const list = S.serviceEntries.filter(x => !svcVeh || x.vehicleId===svcVeh).sort((a, b) => a.date<b.date ? 1 : a.date>b.date ? -1 : 0);
  if (!list.length) return head + loadingOr('serviceEntries', `<div class="panel empty"><p>Brak wpisów serwisowych${svcVeh ? ' dla tego auta' : ''}. Zapisuj tu naprawy i wymiany: co zrobiono, przy jakim przebiegu, gdzie i za ile.</p></div>`);
  const sum = list.reduce((s, x) => s + Number(x.cost || 0), 0);
  const rows = list.slice(0, 300).map(x => `<tr ${canEditDoc('serviceEntries', x) ? `class="click" data-edit="serviceEntries" data-id="${esc(x.id)}"` : ''}>
      <td class="num">${fdate(x.date)}${x.km ? `<span class="sub">${km(x.km)}</span>` : ''}</td><td>${vPlate(x.vehicleId)}</td>
      <td><b>${esc(x.description)}</b><span class="sub">${[x.workshop, x.note].filter(Boolean).map(esc).join(' · ')}</span>
        <span class="svc-tags">${x.oilChange ? '<span class="pill soon">olej</span>' : ''}${x.timingChange ? '<span class="pill soon">rozrząd</span>' : ''}${x.tiresSet ? `<span class="pill info">opony ${esc((TIRES[x.tiresSet] || '').toLowerCase())}</span>` : ''}${(x.issueIds || []).length ? `<span class="pill ok">usterki: ${x.issueIds.length}</span>` : ''}</span></td>
      <td class="r num">${x.cost ? zl2(x.cost) : '—'}</td><td>${x.assetId ? `<a class="btn small" data-file="${esc(x.assetId)}" href="#" target="_blank" rel="noopener">Faktura</a>` : ''}</td></tr>`).join('');
  // warsztaty z ostatnich 12 miesięcy: ile wizyt, ile kosztowały, średnio na wizytę
  const y1 = addDays(today(), -365), ws = {};
  list.filter(x => x.date >= y1 && (x.workshop || '').trim()).forEach(x => { const k = x.workshop.trim(); (ws[k] = ws[k] || {n:0, c:0, cars:new Set()}); ws[k].n++; ws[k].c += Number(x.cost || 0); ws[k].cars.add(x.vehicleId); });
  const wl = Object.entries(ws).sort((a, b) => b[1].c - a[1].c);
  const wsPanel = wl.length >= 2 ? `<details class="panel fold"><summary class="sec-head"><h3>Warsztaty – ostatnie 12 miesięcy</h3><span class="muted small">${wl.length} ${isPlural(wl.length,'warsztat','warsztaty','warsztatów')}</span></summary>
    ${wl.slice(0, 10).map(([k, x]) => `<div class="mini"><span><b>${esc(k)}</b><span class="sub">${x.n} ${isPlural(x.n,'wizyta','wizyty','wizyt')} · ${x.cars.size} ${isPlural(x.cars.size,'auto','auta','aut')}</span></span><span class="muted small">średnio ${x.n ? zl(x.c / x.n) : '—'}</span><span class="mini-r num"><b>${zl(x.c)}</b></span></div>`).join('')}</details>` : '';
  return head + wsPanel + `<div class="panel tablewrap"><table><thead><tr><th>Data</th><th>Auto</th><th>Co zrobiono</th><th class="r">Koszt</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="muted small" style="margin:0">${list.length} ${isPlural(list.length,'wpis','wpisy','wpisów')} · razem ${zl(sum)}</p>`;
}
document.addEventListener('change', e => { if (e.target.id==='svc-veh'){ svcVeh = e.target.value; render(); } });

/* ---------- kierowcy ---------- */
let drvMonth = today().slice(0, 7);
/* Zestawienie kierowców za miesiąc (np. do rozliczeń i premii): dni pracy, tankowania, spalanie, usterki, szkody, złe liczniki */
async function driversXlsx(){
  let X; try { X = await loadXLSX(); } catch(_){ return toast('Nie udało się wczytać modułu Excel – sprawdź połączenie'); }
  const a = drvMonth + '-01', b = (d => { d.setMonth(d.getMonth() + 1); d.setDate(0); return isoOf(d); })(parse(a));
  const rows = S.drivers.filter(d => d.active!==false).sort((x, y) => x.name.localeCompare(y.name, 'pl')).map(d => {
    const s = drvCardStats(d.id, a, b > today() ? today() : b);
    const iss = S.issues.filter(i => i.date>=a && i.date<=b && S.bookings.some(k => k.vehicleId===i.vehicleId && crewOf(k).includes(d.id) && k.from<=i.date && k.to>=i.date));
    return {'Kierowca': d.name, 'Dni pracy (grafik)': s.days, 'Tankowania': s.fuel.length, 'Litry': +s.fuel.reduce((x, c) => x + Number(c.liters || 0), 0).toFixed(1),
      'Kwota tankowań (zł)': +s.fuel.reduce((x, c) => x + Number(c.amount || 0), 0).toFixed(2), 'Km na jego odcinkach': Math.round(s.km), 'Spalanie l/100': s.rate != null ? +s.rate.toFixed(1) : '',
      'Usterki w jego dniach': iss.filter(i => !/^Szkoda:/.test(i.title)).length, 'Szkody': iss.filter(i => /^Szkoda:/.test(i.title)).length, 'Złe liczniki': s.bad.length, 'Sprawy do wyjaśnienia': s.flagged.length + s.susp.length};
  });
  const wb = X.utils.book_new(), ws = X.utils.json_to_sheet(rows);
  ws['!cols'] = [{wch:24},{wch:12},{wch:11},{wch:9},{wch:14},{wch:14},{wch:12},{wch:14},{wch:8},{wch:12},{wch:14}];
  X.utils.book_append_sheet(wb, ws, 'Kierowcy ' + drvMonth);
  await saveFile(`Emage-FLEET-kierowcy-${drvMonth}.xlsx`, new Uint8Array(X.write(wb, {type:'array', bookType:'xlsx'})));
}
document.addEventListener('click', e => { if (e.target.closest('[data-action="drv-xlsx"]')){ e.preventDefault(); driversXlsx(); } });
document.addEventListener('change', e => { if (e.target.id==='drv-month' && e.target.value){ drvMonth = e.target.value; } });
function viewDrivers(){
  const t = today();
  const head = `<div class="bar"><h2>Kierowcy</h2><div class="tools">${P().manage ? `<input type="month" id="drv-month" value="${drvMonth}" style="width:auto" aria-label="Miesiąc zestawienia"><button data-action="drv-xlsx">${ic('chart')}Zestawienie (Excel)</button>` : ''}${canCreate('drivers') ? `<button class="primary" data-new="drivers">${ic('plus')}Dodaj kierowcę</button>` : ''}</div></div>`;
  if (!S.drivers.length) return head + loadingOr('drivers', emptyBlock('Brak kierowców', 'Dodaj osoby, które korzystają z aut służbowych – z kategorią i ważnością prawa jazdy.', `<button class="primary" data-new="drivers">${ic('plus')}Dodaj kierowcę</button>`, '', 'drivers'));
  const list = S.drivers.slice().sort((a, b) => (a.active===false) - (b.active===false) || a.name.localeCompare(b.name, 'pl'));
  const rows = list.map(d => {
    const veh = S.vehicles.filter(v => respOf(v).includes(d.id) && v.status!=='wycofany');
    const now = S.bookings.find(b => holds(b) && crewOf(b).includes(d.id));
    const docs = [['licenseExpiry','Prawo jazdy'],['medicalExpiry','Badania'],['psychExpiry','Psychotesty']].map(([k, l]) => { if (!d[k]) return ''; const x = diffDays(t, d[k]);
      return x < 0 ? `<span class="pill bad">${l} wygasło</span>` : x <= 30 ? `<span class="pill warn">${l} do ${fdate(d[k])}</span>` : ''; }).join(' ');
    return `<tr ${P().manage ? `class="click" data-drv-card="${esc(d.id)}"` : canEditDoc('drivers', d) ? `class="click" data-edit="drivers" data-id="${esc(d.id)}"` : ''} ${d.active===false ? 'style="opacity:.6"' : ''}>
      <td><b>${esc(d.name)}</b>${d.active===false ? ' <span class="pill off">nieaktywny</span>' : ''}<span class="sub">${esc([d.phone, d.categories ? 'kat. ' + d.categories : ''].filter(Boolean).join(' · '))}</span></td>
      <td>${now ? `${vPlate(now.vehicleId)}<span class="sub">${now.routeId ? esc(rLabel(now.routeId)) : 'w trasie'}</span>` : '<span class="muted">—</span>'}</td>
      <td>${veh.length ? veh.map(v => esc(v.plate)).join(', ') : '<span class="muted">—</span>'}${typeof canResp==='function' && canResp() && d.active!==false ? ` <button class="small ghost" data-resp-drv="${esc(d.id)}">${veh.length ? 'Zmień' : 'Przypisz'}</button>` : ''}</td>
      <td>${docs || '<span class="muted small">ważne</span>'}</td></tr>`;
  }).join('');
  return head + (typeof respPanel==='function' ? respPanel() : '') + `<div class="panel tablewrap"><table><thead><tr><th>Kierowca</th><th>Teraz</th><th>Odpowiada za</th><th>Dokumenty</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/* ---------- ustawienia (kierownik floty) ---------- */
/* początek okresu rozliczeniowego (settings 'period'.start) – od tej daty liczą się wyniki „ogółem” kierowców i aut */
/* ---------- alarm spadku paliwa na postoju (migracja 076, settings 'fuelDrop', liczy funkcja co 15 min) ---------- */
const fuelDropCfg = () => { const s = (S.settings || []).find(x => x.id==='fuelDrop'); return {on: !s || s.on!==false, minL: Number(s && s.minL) || 8, minPct: Number(s && s.minPct) || 6, has: !!s}; };
function fuelDropPanel(){
  if (!P().manage) return '';
  const c = fuelDropCfg();
  return `<div class="panel"><div class="sec-head"><h3>Spadek paliwa na postoju</h3><span class="pill ${c.on ? 'ok' : 'off'}">${c.on ? 'włączony' : 'wyłączony'}</span></div><div class="re-box">
    <p class="muted" style="margin:0">Co 15 minut sprawdzamy poziom paliwa z lokalizatorów. Gdy auto <b>stoi</b>, a poziom spadł co najmniej o podaną liczbę litrów i procent baku – i spadek utrzymuje się przez 20 minut – dostaniesz powiadomienie (dzwonek i telefon). Jeden postój = jedno powiadomienie. Auta bez odczytu poziomu paliwa (np. DZG 82027) nie są sprawdzane.</p>
    <div class="row-act" style="justify-content:flex-start;align-items:end;flex-wrap:wrap">
      <label class="check"><input type="checkbox" id="fd-on" ${c.on ? 'checked' : ''}> Włączony</label>
      <label style="display:grid;gap:4px">Co najmniej (l)<input type="number" id="fd-l" min="2" max="60" step="1" value="${c.minL}" style="width:110px"></label>
      <label style="display:grid;gap:4px">i co najmniej (% baku)<input type="number" id="fd-p" min="2" max="50" step="1" value="${c.minPct}" style="width:110px"></label>
      <button type="button" class="small primary" data-fd-save>Zapisz</button></div></div></div>`;
}
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-fd-save]')) return;
  const l = Number(($('#fd-l') || {}).value), p = Number(($('#fd-p') || {}).value), on = !!($('#fd-on') || {}).checked;
  if (!(l >= 2 && l <= 60) || !(p >= 2 && p <= 50)) return toast('Podaj próg: 2–60 l i 2–50%');
  try { await db.collection('settings').doc('fuelDrop').set({on, minL: l, minPct: p}); toast(on ? `Alarm: spadek ≥ ${l} l i ≥ ${p}% na postoju` : 'Alarm spadku paliwa wyłączony'); render(); } catch(err){ handleWriteErr(err); }
});
function settlePanel(){
  if (!P().manage) return '';
  return `<div class="panel"><div class="sec-head"><h3>Początek rozliczeń</h3><span class="pill">${fdate(settleStart())}</span></div><div class="re-box">
    <p class="muted" style="margin:0">Od tej daty liczą się wyniki „ogółem” w Rankingu, Spalaniu i kartach kierowców. Odcinek spalania zaczęty wcześniej, a zakończony po tej dacie, nie liczy się. Wcześniejsze miesiące można obejrzeć osobno, ale nie wchodzą do sum, średnich ani porównań.</p>
    <div class="row-act" style="justify-content:flex-start;align-items:end"><label style="display:grid;gap:4px">Rozliczenia od<input type="date" id="settle-start" value="${esc(settleStart())}" style="width:auto"></label><button type="button" class="small primary" data-settle-save>Zapisz</button></div></div></div>`;
}
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-settle-save]')) return;
  const v = ($('#settle-start') || {}).value; if (!v) return toast('Wybierz datę');
  try { await db.collection('settings').doc('period').set({start: v}); rkStamp = (typeof rkStamp==='number' ? rkStamp + 1 : 0); toast('Rozliczenia od ' + fdate(v)); render(); } catch(err){ handleWriteErr(err); }
});
function budgetPanel(){
  const fb = Number(budget().monthly) || 0;
  return `<div class="panel"><div class="sec-head"><h3>Budżet floty</h3></div><div class="budget"><div><span class="label">Miesięcznie (zł)</span>
    <div class="budget-edit"><input id="budget-in" type="number" min="0" inputmode="numeric" placeholder="np. 15000" value="${fb || ''}" aria-label="Budżet miesięczny w zł"><button class="small" data-action="save-budget">Zapisz</button></div></div>
    <span class="muted small" style="flex:1;min-width:220px">Wykorzystanie widać w Raportach i na Pulpicie. Limity pojedynczych aut ustawisz w danych pojazdu.</span></div></div>`;
}
/* ---------- VAT na paliwo w Polsce (migracja 067, settings 'vat'.fuelPL) ----------
   Okresy „od – do – stawka”; tankowanie bierze stawkę z okresu, w który wpada jego data. Zmiana jednego okresu nie rusza innych miesięcy. */
let vatDraft = null;
function fuelVatPanel(){
  if (!P().manage) return '';
  const rows = vatDraft || fuelVatPeriods().map(p => ({...p})).sort((a, b) => a.from < b.from ? -1 : 1);
  const cur = fuelVatOf(today()), lastTo = rows.reduce((m, p) => (p.to || '9999-12-31') > m ? (p.to || '9999-12-31') : m, '');
  return `<div class="panel"><div class="sec-head"><h3>VAT na paliwo w Polsce</h3><span class="pill ${cur!=null ? 'ok' : 'warn'}">${cur!=null ? 'dziś ' + cur + '%' : 'brak stawki na dziś'}</span></div>
    <div class="re-box"><p class="muted" style="margin:0">Stawka, po której paragony kierowców i pozycje z kart (gdy plik nie podaje netto) przeliczamy na netto. Liczy się data tankowania. Tankowania za granicą – stawka kraju (DE 19%, CZ 21%).</p>
    <div class="tablewrap"><table class="vat-tbl"><thead><tr><th>Od</th><th>Do</th><th class="r">Stawka</th><th></th></tr></thead><tbody>
    ${rows.map((p, i) => `<tr><td><input type="date" data-vat-i="${i}" data-vat-k="from" value="${esc(p.from || '')}" aria-label="Od"></td><td><input type="date" data-vat-i="${i}" data-vat-k="to" value="${esc(p.to || '')}" aria-label="Do"></td>
      <td class="r"><select data-vat-i="${i}" data-vat-k="rate" aria-label="Stawka">${[23, 8, 5, 0].map(r => `<option value="${r}" ${Number(p.rate)===r ? 'selected' : ''}>${r}%</option>`).join('')}</select></td>
      <td class="r"><button type="button" class="small ghost" data-vat-del="${i}" title="Usuń okres">Usuń</button></td></tr>`).join('')}</tbody></table></div>
    <div class="row-act"><button type="button" class="small" data-vat-add>Dodaj miesiąc</button><button type="button" class="small primary" data-vat-save ${vatDraft ? '' : 'disabled'}>Zapisz</button>${vatDraft ? '<button type="button" class="small ghost" data-vat-cancel>Anuluj</button>' : ''}</div>
    <p class="muted small" style="margin:0">Po ${lastTo && lastTo < '9999' ? fdate(lastTo) : '—'} nie ma ustawionej stawki – takie tankowania liczymy po 23% i Koszty pokażą „brak stawki VAT”. Dodaj kolejny miesiąc, gdy znana będzie stawka.</p></div></div>`;
}
document.addEventListener('change', e => {
  const t = e.target; if (!t.dataset || t.dataset.vatI==null) return;
  vatDraft = vatDraft || fuelVatPeriods().map(p => ({...p})).sort((a, b) => a.from < b.from ? -1 : 1);
  const p = vatDraft[Number(t.dataset.vatI)]; if (!p) return;
  p[t.dataset.vatK] = t.dataset.vatK==='rate' ? Number(t.value) : t.value; render();
});
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-vat-add],[data-vat-del],[data-vat-save],[data-vat-cancel]'); if (!t) return;
  if (t.dataset.vatCancel!=null){ vatDraft = null; return render(); }
  vatDraft = vatDraft || fuelVatPeriods().map(p => ({...p})).sort((a, b) => a.from < b.from ? -1 : 1);
  if (t.dataset.vatAdd!=null){   // następny miesiąc po ostatnim okresie, stawka jak w ostatnim
    const last = vatDraft[vatDraft.length - 1], start = last && last.to ? addDays(last.to, 1) : today().slice(0, 7) + '-01', m = start.slice(0, 7);
    vatDraft.push({from: start, to: setlRange(m)[1], rate: last ? Number(last.rate) : 23}); return render();
  }
  if (t.dataset.vatDel!=null){ vatDraft.splice(Number(t.dataset.vatDel), 1); return render(); }
  const bad = vatDraft.find(p => !p.from || (p.to && p.to < p.from));
  if (bad) return toast('Uzupełnij daty: „od” jest wymagane, „do” nie może być wcześniej niż „od”.', 'err');
  const xs = vatDraft.slice().sort((a, b) => a.from < b.from ? -1 : 1);
  for (let i = 1; i < xs.length; i++) if (!xs[i - 1].to || xs[i - 1].to >= xs[i].from) return toast(`Okresy nachodzą na siebie: ${fdate(xs[i - 1].from)} i ${fdate(xs[i].from)}.`, 'err');
  try { await db.collection('settings').doc('vat').set({fuelPL: xs.map(p => ({from: p.from, to: p.to || null, rate: Number(p.rate)}))}); vatDraft = null; toast('Zapisano stawki VAT na paliwo'); render(); }
  catch(err){ handleWriteErr(err); }
});
/* Ustawienia w sekcjach – widać jedną naraz (wybór pamiętany w tej przeglądarce) */
let setSec = (() => { try { return localStorage.getItem('ef-set-sec') || 'firma'; } catch(_){ return 'firma'; } })();
const SET_SECS = [
  ['firma', 'Firma i budżet', () => dataQualityPanel() + settlePanel() + budgetPanel() + fuelVatPanel()],
  ['powiadomienia', 'Powiadomienia', () => pushSetupPanel() + fuelDropPanel() + (typeof fuelWatchPanel==='function' ? fuelWatchPanel() : '') + (typeof reportEmailPanel==='function' ? reportEmailPanel() : '') + calendarPanel()],
  ['gps', 'Lokalizatory GPS', () => typeof geotabPanel==='function' ? geotabPanel() : ''],
  ['moduly', 'Moduły i kontrole', () => modulesPanel() + checklistPanel()],
  ['kopia', 'Kopia danych', () => (P().manage ? `<div class="panel"><div class="sec-head"><h3>Kopia danych</h3><button class="small" data-action="backup">${ic('clip')}Pobierz kopię (JSON)</button></div><p class="muted sec-empty">Wszystkie dane floty w jednym pliku: auta, kierowcy, grafik, koszty, terminy, usterki, książka serwisowa, karty paliwowe, trasy i przystanki. Zrób kopię raz w miesiącu i trzymaj ją na dysku firmy. Zdjęcia i skany zostają w Supabase.</p></div>` : '')],
];
function viewSettings(){
  if (!P().manage) return '';
  const cur = SET_SECS.find(x => x[0]===setSec) || SET_SECS[0];
  return `<div class="section settings"><div class="bar"><h2>Ustawienia</h2></div>
    <div class="seg inner-tabs set-tabs" role="group" aria-label="Sekcja ustawień">${SET_SECS.map(([k, l]) => `<button type="button" class="${k===cur[0] ? 'on' : ''}" aria-pressed="${k===cur[0]}" data-set-sec="${k}">${l}</button>`).join('')}</div>
    ${cur[2]()}
  </div>`;
}
document.addEventListener('click', e => { const b = e.target.closest('[data-set-sec]'); if (!b) return; e.preventDefault(); setSec = b.dataset.setSec; try { localStorage.setItem('ef-set-sec', setSec); } catch(_){} render(); });

/* Kompletność danych: czego brakuje, żeby działały alarmy (bak → podejrzane tankowania, opony → przypomnienie o sezonie,
   polisa → druk szkody, telefon i dokumenty kierowcy → ostrzeżenia w grafiku). Kliknięcie otwiera formularz. */
let dqOpen = false;   // rozwinięty tylko po kliknięciu „Uzupełnij” na Pulpicie
document.addEventListener('click', e => { if (e.target.closest('[data-dq-open]')){ dqOpen = true; setSec = 'firma'; } }, true);
function dqChecks(){
  const vs = S.vehicles.filter(v => v.status!=='wycofany'), ds = S.drivers.filter(d => d.active!==false);
  const checks = [
    ['vehicles', 'VIN', 'potrzebny do druku szkody i zlecenia warsztatowego', vs.filter(v => !v.vin)],
    ['vehicles', 'Pojemność baku', 'bez niej podejrzane tankowania liczą się od 90 l', vs.filter(v => !v.tankL)],
    ['vehicles', 'Założone opony', 'przypomnienie o zmianie opon działa tylko, gdy wiadomo, jakie są', vs.filter(v => !v.tires)],
    ['vehicles', 'Polisa OC (ubezpieczyciel, numer, ważność)', 'dane trafiają do zgłoszenia szkody', vs.filter(v => !v.insurer || !v.policyNo || !v.policyUntil)],
    ['vehicles', 'Telefon assistance', 'kierowca dzwoni z ekranu „Moje auto” i ze zgłoszenia szkody', vs.filter(v => !v.assistancePhone)],
    ['drivers', 'Telefon kierowcy', 'szybki kontakt z pulpitu i grafiku', ds.filter(d => !d.phone)],
    ['drivers', 'Ważność prawa jazdy / badań', 'grafik ostrzega o przeterminowanych dokumentach', ds.filter(d => !d.licenseExpiry || !d.medicalExpiry)],
  ].filter(c => c[3].length);
  const total = vs.length * 5 + ds.length * 2, miss = checks.reduce((s, c) => s + c[3].length, 0);
  return {checks, total, pct: total ? Math.round((1 - miss / total) * 100) : 100};
}
function dataQualityPanel(){
  const {checks, total, pct} = dqChecks();
  if (!total) return '';
  if (!checks.length) return `<div class="panel"><div class="sec-head"><h3>Kompletność danych</h3><span class="pill ok">100%</span></div></div>`;
  const name = (col, x) => col==='vehicles' ? x.plate : x.name;
  const open = dqOpen; dqOpen = false;
  return `<details class="panel fold dq" ${open ? 'open' : ''}><summary class="sec-head"><h3>Kompletność danych</h3><span class="pill ${pct >= 90 ? 'ok' : pct >= 70 ? 'soon' : 'bad'}">${pct}%</span><span class="muted small dq-sum">${checks.length} ${isPlural(checks.length,'rzecz','rzeczy','rzeczy')} do uzupełnienia – rozwiń</span></summary>
    <p class="muted small sec-empty">Uzupełnione dane włączają alarmy i druki. Kliknij rejestrację albo nazwisko, żeby uzupełnić.</p>
    ${checks.map(([col, l, why, xs]) => `<div class="dq-row"><div><b>${l}</b><span class="sub">${why}</span></div><span class="count">${xs.length}</span>
      ${dqBulk(l, xs)}<div class="dq-list">${xs.slice(0, 9).map(x => `<button type="button" class="chip" data-edit="${col}" data-id="${esc(x.id)}">${esc(name(col, x) || '?')}</button>`).join('')}${xs.length > 9 ? `<span class="muted small">+${xs.length - 9}</span>` : ''}</div></div>`).join('')}
  </details>`;
}

/* Szybkie uzupełnienie jednym kliknięciem dla wszystkich aut z brakiem (bak, opony) – zwykle cała flota to te same busy */
function dqBulk(label, xs){
  if (xs.length < 2 || !canWrite) return '';
  if (label==='Pojemność baku') return `<div class="dq-bulk"><input id="dq-tank" type="number" min="20" max="400" inputmode="numeric" value="90" aria-label="Pojemność baku w litrach"><span class="muted small">l</span><button class="small" data-dq-bulk="tank">Ustaw wszystkim (${xs.length})</button></div>`;
  if (label==='Założone opony') return `<div class="dq-bulk"><select id="dq-tires" aria-label="Rodzaj opon">${Object.entries(TIRES).map(([k, v]) => `<option value="${k}" ${k===(today().slice(5) >= '10-15' || today().slice(5) < '04-15' ? 'zimowe' : 'letnie') ? 'selected' : ''}>${v}</option>`).join('')}</select><button class="small" data-dq-bulk="tires">Ustaw wszystkim (${xs.length})</button></div>`;
  return '';
}
async function dqBulkSave(kind, btn){
  const {checks} = dqChecks();
  const c = checks.find(x => x[1]===(kind==='tank' ? 'Pojemność baku' : 'Założone opony')); if (!c) return;
  const val = kind==='tank' ? Number($('#dq-tank').value) : $('#dq-tires').value;
  if (kind==='tank' && !(val >= 20 && val <= 400)){ toast('Podaj pojemność baku 20–400 l'); return; }
  btn.disabled = true;
  try {
    await dbBulkUpdate('vehicles', c[3].map(v => v.id), kind==='tank' ? {tankL: val} : {tires: val});
    toast(`Uzupełniono ${c[3].length} ${isPlural(c[3].length,'auto','auta','aut')}`);
  } catch(err){ handleWriteErr(err); }
  finally { btn.disabled = false; }
}
document.addEventListener('click', e => { const b = e.target.closest('[data-dq-bulk]'); if (!b) return; e.preventDefault(); dqBulkSave(b.dataset.dqBulk, b); });

/* Kopia danych do pliku JSON (kierownik floty) */
async function backupJson(){
  const cols = ['vehicles','drivers','bookings','routes','routeStops','costs','deadlines','issues','serviceEntries','docs','settings','loadings','loadingReports','fuelCardImports','fuelCardRows'];
  const data = {app:'Emage FLEET', exportedAt: new Date().toISOString(), by: me.full_name || '', tables: {}};
  cols.forEach(c => { if (Array.isArray(S[c])) data.tables[c] = S[c]; });
  const n = Object.values(data.tables).reduce((s, x) => s + x.length, 0);
  await saveFile(`Emage-FLEET-kopia-${today()}.json`, new Blob([JSON.stringify(data, null, 1)], {type:'application/json'}));
  toast(`Kopia gotowa: ${n} rekordów`);
}
document.addEventListener('click', e => { if (e.target.closest('[data-action="backup"]')){ e.preventDefault(); backupJson(); } });

