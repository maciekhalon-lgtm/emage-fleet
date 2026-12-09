/* Emage FLEET — zlecenia transportowe (migracja 087). Tylko kierownik floty.
   „Przyjęte” – zlecenie od klienta dla nas (nasze auto i kierowca), „Zlecone” – nasze zlecenie dla przewoźnika.
   Punkty trasy (załadunki / rozładunki), towar, stawka, warunki, wydruk A4. Ze zlecenia: trasa w Planerze
   (z linkami śledzenia dla klientów) i list przewozowy. */
'use strict';
const ztOn = () => optOn('transportOrders') && !!P().manage;
const ZT_KIND = {przyjete: 'Przyjęte od klienta', zlecone: 'Zlecone przewoźnikowi'};
const ZT_STAT = {nowe: ['', 'nowe'], potwierdzone: ['info', 'potwierdzone'], w_realizacji: ['warn', 'w realizacji'], zrealizowane: ['ok', 'zrealizowane'], anulowane: ['off', 'anulowane']};
const ZT_TERMS = `1. Przewoźnik zobowiązany jest do posiadania ważnego ubezpieczenia OC przewoźnika.
2. Zakaz przeładunku i doładunku bez zgody zleceniodawcy.
3. Kierowca zobowiązany jest do kontroli ilości i stanu towaru przy załadunku oraz do zabezpieczenia ładunku.
4. O wszelkich opóźnieniach i problemach przewoźnik informuje zleceniodawcę niezwłocznie.
5. Podstawą zapłaty jest faktura wraz z oryginałem potwierdzonych dokumentów przewozowych (CMR / list przewozowy).
6. Przyjęcie zlecenia do realizacji oznacza akceptację powyższych warunków.`;
let ztQ = '', ztKind = '', ztStat = '', ztEdit = null, ztView = null;

const ztNum = n => n==null || n==='' ? '' : new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 2}).format(Number(n));
const ztMoney = o => o.price!=null ? `${new Intl.NumberFormat('pl-PL', {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(Number(o.price))} ${o.currency || 'PLN'}` : '';
const ztCity = s => { const a = String(s && (s.address || s.name) || ''); const m = a.match(/\d{2}-\d{3}\s+([^,\n]+)/); return (m ? m[1] : (a.split(/[,\n]/).pop() || a)).trim(); };
const ztLoads = o => (o.stops || []).filter(s => s.type==='zaladunek'), ztUnloads = o => (o.stops || []).filter(s => s.type!=='zaladunek');
const ztRoute = o => { const a = ztLoads(o)[0], b = ztUnloads(o).slice(-1)[0]; return [a && ztCity(a), b && ztCity(b)].filter(Boolean).join(' → '); };
const ztParties = () => { const m = new Map(); S.transportOrders.slice().sort((a, b) => String(b.createdAt).localeCompare(a.createdAt)).forEach(o => { const k = String(o.partyName || '').trim(); if (k && !m.has(k.toLowerCase())) m.set(k.toLowerCase(), o); }); return [...m.values()]; };

/* ---------- lista ---------- */
function viewTransportOrders(){
  if (!P().manage) return '';
  if (!optOn('transportOrders')) return `<div class="bar"><h2>Zlecenia transportowe</h2></div>${loadingOr('transportOrders', `<div class="panel empty"><p>Moduł zleceń transportowych wymaga uruchomienia migracji 087 w bazie.</p></div>`)}`;
  if (ztEdit) return ztEditor();
  if (ztView && byId('transportOrders', ztView)) return ztPreview(byId('transportOrders', ztView));
  const q = ztQ.trim().toLowerCase();
  const list = S.transportOrders.filter(o => (!ztKind || o.kind===ztKind) && (!ztStat || o.status===ztStat)
      && (!q || [o.no, o.refNo, o.partyName, o.goods, o.carrierPlates, ...(o.stops || []).map(s => s.name + ' ' + s.address)].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => String(b.date).localeCompare(a.date) || String(b.no).localeCompare(a.no));
  const head = `<div class="bar"><h2>Zlecenia transportowe</h2><div class="tools"><button class="ghost" data-zt-new="zlecone">${ic('plus')}Zlecenie dla przewoźnika</button><button class="primary" data-zt-new="przyjete">${ic('plus')}Zlecenie od klienta</button></div></div>
    <div class="wb-filters"><input type="search" data-zt-q placeholder="Szukaj: numer, klient, przewoźnik, miejsce, towar…" value="${esc(ztQ)}" aria-label="Szukaj zleceń">
      <select data-zt-f="kind" aria-label="Rodzaj"><option value="">Wszystkie rodzaje</option>${Object.entries(ZT_KIND).map(([k, l]) => `<option value="${k}" ${ztKind===k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select data-zt-f="stat" aria-label="Status"><option value="">Każdy status</option>${Object.entries(ZT_STAT).map(([k, [, l]]) => `<option value="${k}" ${ztStat===k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
  if (!S.transportOrders.length) return head + `<div class="panel empty"><p>Nie ma jeszcze zleceń. „Zlecenie od klienta” – przyjmujesz przewóz dla swojego auta; „Zlecenie dla przewoźnika” – zlecasz przewóz firmie zewnętrznej.</p></div>`;
  const rows = list.map(o => { const [t, l] = ZT_STAT[o.status] || ['', o.status], un = ztUnloads(o).slice(-1)[0];
    return `<tr class="click" data-zt-open="${esc(o.id)}"><td data-l="Numer"><b>${esc(o.no || '—')}</b>${o.refNo ? `<span class="sub">${esc(o.refNo)}</span>` : ''}</td>
      <td data-l="Rodzaj"><span class="pill ${o.kind==='zlecone' ? 'info' : ''}">${o.kind==='zlecone' ? 'dla przewoźnika' : 'od klienta'}</span></td>
      <td data-l="Kontrahent">${esc(o.partyName || '')}</td><td data-l="Trasa">${esc(ztRoute(o))}</td>
      <td class="num" data-l="Rozładunek">${un && un.date ? fdate(un.date) + (un.time ? ' ' + esc(un.time) : '') : ''}</td>
      <td data-l="Auto">${o.kind==='zlecone' ? esc(o.carrierPlates || '') : o.vehicleId ? esc((byId('vehicles', o.vehicleId) || {}).plate || '') : ''}</td>
      <td class="num" data-l="Stawka">${ztMoney(o)}</td><td data-l="Status"><span class="pill ${t}">${l}</span></td></tr>`; }).join('');
  return head + `<div class="panel tablewrap"><table class="stack zt-tbl"><thead><tr><th>Numer</th><th>Rodzaj</th><th>Kontrahent</th><th>Trasa</th><th class="num">Rozładunek</th><th>Auto</th><th class="num">Stawka</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="8" class="muted">Brak zleceń dla tych filtrów.</td></tr>'}</tbody></table></div>`;
}

/* ---------- podgląd zlecenia ---------- */
function ztPreview(o){
  const planOk = o.planId && byId('routePlans', o.planId), wbOk = o.waybillId && byId('waybills', o.waybillId);
  return `<div class="bar"><button class="ghost" data-zt-back>← Zlecenia</button><h2>${esc(o.no || 'Zlecenie')}</h2><div class="tools">
      <button class="ghost" data-zt-edit="${esc(o.id)}">Edytuj</button><button class="primary" data-zt-print="${esc(o.id)}">Drukuj / PDF</button></div></div>
    <div class="panel zt-acts"><label>Status <select data-zt-status="${esc(o.id)}">${Object.entries(ZT_STAT).map(([k, [, l]]) => `<option value="${k}" ${o.status===k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${planOk ? `<button class="small" data-zt-plan-open="${esc(o.planId)}">${ic('pin')}Trasa w Planerze</button>${o.kind==='przyjete' && typeof openTrPlan==='function' ? `<button class="small primary" data-zt-track="${esc(o.planId)}">Linki śledzenia dla klientów</button>` : ''}`
        : `<button class="small" data-zt-plan="${esc(o.id)}">${ic('pin')}Utwórz trasę w Planerze</button>`}
      ${wbOk ? `<button class="small" data-zt-wb-open="${esc(o.waybillId)}">List przewozowy ${esc(typeof wbNo==='function' ? wbNo(wbOk) : '')}</button>` : `<button class="small" data-zt-wb="${esc(o.id)}">Utwórz list przewozowy</button>`}</div>
    <div class="panel"><div class="wb-doc-wrap">${ztDocHtml(o)}</div></div>`;
}

/* ---------- dokument (podgląd i wydruk A4) ---------- */
function ztDocHtml(o){
  const us = (typeof wbCfg==='function' && wbCfg().head) || 'Emage Group', ln = x => String(x || '').split('\n').map(esc).join('<br>');
  const party = [o.partyName, o.partyAddress, o.partyNip ? 'NIP ' + o.partyNip : '', o.partyContact].filter(Boolean).map(esc).join('<br>');
  const [orderer, carrier] = o.kind==='zlecone' ? [ln(us), party] : [party, ln(us)];
  const v = o.vehicleId ? byId('vehicles', o.vehicleId) : null, d = o.driverId ? byId('drivers', o.driverId) : null;
  const veh = o.kind==='zlecone' ? o.carrierPlates : v && v.plate, drv = o.kind==='zlecone' ? o.carrierDriver : d && d.name;
  const pts = (o.stops || []).map((s, i) => `<tr><td>${i + 1}</td><td><b>${s.type==='zaladunek' ? 'Załadunek' : 'Rozładunek'}</b></td><td>${s.date ? fdate(s.date) : ''}${s.time ? '<br>' + esc(s.time) : ''}</td>
    <td><b>${esc(s.name || '')}</b>${s.address ? '<br>' + ln(s.address) : ''}${s.note ? `<br><i>${esc(s.note)}</i>` : ''}</td></tr>`).join('');
  return `<div class="wb-doc zt-doc">
    <div class="zt-top"><h1>${o.kind==='zlecone' ? 'ZLECENIE TRANSPORTOWE' : 'POTWIERDZENIE PRZYJĘCIA ZLECENIA'}</h1><div class="zt-no">nr <b>${esc(o.no || '—')}</b> z dnia ${fdate(o.date)}${o.refNo ? `<br>nr zlecenia klienta: <b>${esc(o.refNo)}</b>` : ''}</div></div>
    <div class="zt-sides"><div><span class="zt-lbl">Zleceniodawca</span>${orderer}</div><div><span class="zt-lbl">Przewoźnik</span>${carrier}</div></div>
    <table class="zt-pts"><thead><tr><th>#</th><th>Rodzaj</th><th>Data / godz.</th><th>Miejsce</th></tr></thead><tbody>${pts || '<tr><td colspan="4">—</td></tr>'}</tbody></table>
    <div class="zt-grid"><div><span class="zt-lbl">Towar</span>${esc(o.goods || '—')}</div><div><span class="zt-lbl">Palety</span>${ztNum(o.pallets) || '—'}</div><div><span class="zt-lbl">Waga</span>${o.weightKg ? ztNum(o.weightKg) + ' kg' : '—'}</div><div><span class="zt-lbl">LDM</span>${ztNum(o.loadingMeters) || '—'}</div>
      <div><span class="zt-lbl">Pojazd</span>${esc(veh || '—')}</div><div><span class="zt-lbl">Kierowca</span>${esc(drv || '—')}</div>
      <div><span class="zt-lbl">Stawka (fracht)</span><b>${ztMoney(o) || '—'}</b>${o.price!=null ? ' netto' : ''}</div><div><span class="zt-lbl">Termin płatności</span>${o.paymentDays ? o.paymentDays + ' dni od otrzymania faktury i dokumentów' : '—'}</div></div>
    ${o.note ? `<div class="zt-box"><span class="zt-lbl">Uwagi</span>${ln(o.note)}</div>` : ''}
    ${o.terms ? `<div class="zt-box zt-terms"><span class="zt-lbl">Warunki</span>${ln(o.terms)}</div>` : ''}
    <div class="zt-sign"><div>Zleceniodawca – podpis i pieczęć</div><div>Przewoźnik – podpis i pieczęć</div></div></div>`;
}
function ztPrint(id){
  const o = byId('transportOrders', id); if (!o) return;
  let el = $('#print-area'); if (!el){ el = document.createElement('div'); el.id = 'print-area'; document.body.appendChild(el); }
  el.innerHTML = `<div class="pa wb-print">${ztDocHtml(o)}</div>`;
  if (typeof wbFitA4==='function') wbFitA4(el.querySelector('.wb-print .wb-doc'), ztDocHtml(o));
  document.documentElement.classList.add('print-doc');
  setTimeout(() => { window.print(); document.documentElement.classList.remove('print-doc'); }, 60);
}

/* ---------- edytor ---------- */
function ztBlankStop(type){ return {type, date: today(), time: '', name: '', address: '', lat: null, lng: null, clientId: '', note: ''}; }
function ztNewDraft(kind, src){
  const d = src ? JSON.parse(JSON.stringify(src)) : {kind, status: 'nowe', date: today(), refNo: '', partyName: '', partyNip: '', partyAddress: '', partyContact: '',
    stops: [ztBlankStop('zaladunek'), ztBlankStop('rozladunek')], goods: '', pallets: '', weightKg: '', loadingMeters: '', price: '', currency: kind==='zlecone' ? 'PLN' : 'EUR', paymentDays: kind==='zlecone' ? 60 : 30,
    vehicleId: '', driverId: '', carrierPlates: '', carrierDriver: '', terms: kind==='zlecone' ? ZT_TERMS : '', note: ''};
  return d;
}
function ztEditor(){
  const d = ztEdit, vs = S.vehicles.filter(v => v.status!=='wycofany').sort((a, b) => a.plate.localeCompare(b.plate));
  const ds = S.drivers.filter(x => x.active!==false).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const cl = (S.clients || []).slice().sort((a, b) => String(a.name).localeCompare(b.name, 'pl'));
  const f = (k, label, extra = '') => `<label class="field">${label}<input data-zt-d="${k}" value="${esc(d[k] ?? '')}" ${extra}></label>`;
  const stop = (s, i) => `<div class="zt-stop"><div class="zt-stop-h"><select data-zt-s="${i}" data-k="type" aria-label="Rodzaj punktu"><option value="zaladunek" ${s.type==='zaladunek' ? 'selected' : ''}>Załadunek</option><option value="rozladunek" ${s.type!=='zaladunek' ? 'selected' : ''}>Rozładunek</option></select>
      <input type="date" data-zt-s="${i}" data-k="date" value="${esc(s.date || '')}" aria-label="Data"><input data-zt-s="${i}" data-k="time" value="${esc(s.time || '')}" placeholder="godz. np. 8:00–12:00" aria-label="Godzina">
      <span class="zt-stop-b"><button type="button" class="small ghost icon" data-zt-up="${i}" ${i ? '' : 'disabled'} aria-label="W górę">↑</button><button type="button" class="small ghost icon" data-zt-down="${i}" ${i < d.stops.length - 1 ? '' : 'disabled'} aria-label="W dół">↓</button><button type="button" class="small ghost icon" data-zt-sdel="${i}" aria-label="Usuń punkt">${ic('x')}</button></span></div>
    <select data-zt-s="${i}" data-k="clientId" aria-label="Miejsce z Planera"><option value="">— wpisz adres poniżej albo wybierz punkt z Planera —</option>${cl.map(c => `<option value="${esc(c.id)}" ${s.clientId===c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    <div class="zt-stop-a"><input data-zt-s="${i}" data-k="name" value="${esc(s.name || '')}" placeholder="Nazwa (firma / magazyn)"><input data-zt-s="${i}" data-k="address" value="${esc(s.address || '')}" placeholder="Adres: ulica, kod, miejscowość, kraj"></div>
    <input data-zt-s="${i}" data-k="note" value="${esc(s.note || '')}" placeholder="Uwagi do punktu (np. awizacja, nr referencyjny)"></div>`;
  const parties = ztParties();
  const nextNo = (() => { const y = String(d.date || today()).slice(0, 4), n = Math.max(0, ...S.transportOrders.map(o => { const m = String(o.no || '').match(new RegExp('^ZT/' + y + '/(\\d+)$')); return m ? Number(m[1]) : 0; })); return `ZT/${y}/${String(n + 1).padStart(3, '0')}`; })();
  return `<div class="bar"><button class="ghost" data-zt-cancel>← Anuluj</button><h2>${d.id ? 'Edytuj ' + esc(d.no || 'zlecenie') : `Nowe zlecenie <span class="muted zt-next">nr ${nextNo} – nada się sam przy zapisie</span>`}</h2><div class="tools"><button data-zt-save>Zapisz</button><button class="primary" data-zt-save="print">Zapisz i drukuj</button></div></div>
    <div class="panel zt-form"><div class="seg">${Object.entries(ZT_KIND).map(([k, l]) => `<button type="button" class="${d.kind===k ? 'on' : ''}" data-zt-kind="${k}">${l}</button>`).join('')}</div>
      <div class="zt-row">${f('date', 'Data zlecenia', 'type="date"')}${f('refNo', d.kind==='zlecone' ? 'Referencja przewoźnika (opcjonalnie)' : 'Nr zlecenia klienta (opcjonalnie)')}
        <label class="field">Status<select data-zt-d="status">${Object.entries(ZT_STAT).map(([k, [, l]]) => `<option value="${k}" ${d.status===k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div></div>
    <div class="panel zt-form"><h3>${d.kind==='zlecone' ? 'Przewoźnik' : 'Zleceniodawca (klient)'}</h3>
      <div class="zt-row">${f('partyName', 'Nazwa firmy *', 'list="zt-parties"')}<datalist id="zt-parties">${parties.map(o => `<option value="${esc(o.partyName)}">`).join('')}</datalist>${f('partyNip', 'NIP')}${f('partyContact', 'Kontakt (osoba, telefon, e-mail)')}</div>
      <label class="field">Adres<textarea data-zt-d="partyAddress" rows="2">${esc(d.partyAddress || '')}</textarea></label></div>
    <div class="panel zt-form"><h3>Punkty trasy</h3>${d.stops.map(stop).join('')}
      <div class="row-act"><button type="button" class="small" data-zt-sadd="zaladunek">${ic('plus')}Załadunek</button><button type="button" class="small" data-zt-sadd="rozladunek">${ic('plus')}Rozładunek</button></div>
      <p class="muted small">Adresy bez punktu z Planera aplikacja sama znajdzie na mapie przy zapisie – potrzebne do trasy w Planerze i linków śledzenia.</p></div>
    <div class="panel zt-form"><h3>Towar</h3><div class="zt-row">${f('goods', 'Opis towaru')}${f('pallets', 'Palety', 'type="number" inputmode="numeric" min="0"')}${f('weightKg', 'Waga (kg)', 'type="number" inputmode="decimal" min="0"')}${f('loadingMeters', 'LDM', 'type="number" inputmode="decimal" min="0" step="0.1"')}</div></div>
    <div class="panel zt-form"><h3>Realizacja i stawka</h3><div class="zt-row">
      ${d.kind==='zlecone' ? `${f('carrierPlates', 'Nr rej. pojazdu przewoźnika')}${f('carrierDriver', 'Kierowca przewoźnika (imię, telefon)')}`
        : `<label class="field">Nasze auto<select data-zt-d="vehicleId"><option value="">—</option>${vs.map(v => `<option value="${esc(v.id)}" ${d.vehicleId===v.id ? 'selected' : ''}>${esc(v.plate)} · ${esc([v.make, v.model].filter(Boolean).join(' '))}</option>`).join('')}</select></label>
           <label class="field">Kierowca<select data-zt-d="driverId"><option value="">—</option>${ds.map(x => `<option value="${esc(x.id)}" ${d.driverId===x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`}
      ${f('price', 'Stawka netto', 'type="number" inputmode="decimal" min="0" step="0.01"')}
      <label class="field">Waluta<select data-zt-d="currency">${['PLN', 'EUR', 'CZK'].map(c => `<option ${d.currency===c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      ${f('paymentDays', 'Termin płatności (dni)', 'type="number" inputmode="numeric" min="0"')}</div>
      <label class="field">Uwagi<textarea data-zt-d="note" rows="2">${esc(d.note || '')}</textarea></label>
      <label class="field">Warunki zlecenia (drukują się na dokumencie)<textarea data-zt-d="terms" rows="${d.terms ? 7 : 2}">${esc(d.terms || '')}</textarea></label>
      ${d.kind==='zlecone' && !d.terms ? `<button type="button" class="small ghost" data-zt-terms>Wstaw standardowe warunki</button>` : ''}
      <div class="warnline" id="zt-warn" hidden></div></div>
    <div class="bar"><span></span><div class="tools"><button class="ghost" data-zt-cancel>Anuluj</button><button data-zt-save>Zapisz</button><button class="primary" data-zt-save="print">Zapisz i drukuj</button></div></div>`;
}
async function ztGeocode(q){
  try { const r = await fetch('https://photon.komoot.io/api/?limit=1&q=' + encodeURIComponent(q), {signal: AbortSignal.timeout(8000)});
    const f = ((await r.json()).features || [])[0]; return f ? {lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0]} : null; } catch(_){ return null; }
}
async function ztSave(print){
  const d = ztEdit, w = $('#zt-warn'), warn = t => { w.textContent = t; w.hidden = false; w.scrollIntoView({block: 'center'}); };
  if (!String(d.partyName || '').trim()) return warn(d.kind==='zlecone' ? 'Wpisz przewoźnika.' : 'Wpisz zleceniodawcę (klienta).');
  const stops = d.stops.filter(s => s.clientId || String(s.name || '').trim() || String(s.address || '').trim());
  if (!stops.some(s => s.type==='zaladunek') || !stops.some(s => s.type!=='zaladunek')) return warn('Dodaj co najmniej jeden załadunek i jeden rozładunek.');
  const btns = [...document.querySelectorAll('[data-zt-save]')]; btns.forEach(b => { b.disabled = true; });
  try {
    let miss = 0;
    for (const s of stops){
      const c = s.clientId && byId('clients', s.clientId);
      if (c){ s.name = s.name || c.name; s.address = s.address || c.address || ''; s.lat = c.lat != null ? Number(c.lat) : s.lat; s.lng = c.lng != null ? Number(c.lng) : s.lng; }
      if ((s.lat == null || s.lng == null) && s.address){ const g = await ztGeocode(s.address); if (g){ s.lat = g.lat; s.lng = g.lng; } else miss++; }
    }
    const n = v => v==='' || v==null ? null : Number(v);
    const data = {kind: d.kind, status: d.status, date: d.date || today(), refNo: d.refNo || null, partyName: d.partyName.trim(), partyNip: d.partyNip || null, partyAddress: d.partyAddress || null, partyContact: d.partyContact || null,
      stops, goods: d.goods || null, pallets: n(d.pallets), weightKg: n(d.weightKg), loadingMeters: n(d.loadingMeters), price: n(d.price), currency: d.currency || 'PLN', paymentDays: n(d.paymentDays),
      vehicleId: d.kind==='przyjete' ? d.vehicleId || null : null, driverId: d.kind==='przyjete' ? d.driverId || null : null,
      carrierPlates: d.kind==='zlecone' ? d.carrierPlates || null : null, carrierDriver: d.kind==='zlecone' ? d.carrierDriver || null : null, terms: d.terms || null, note: d.note || null};
    let id = d.id;
    if (id) await db.collection('transportOrders').doc(id).update(data);
    else { id = newId(); await db.collection('transportOrders').doc(id).set(data); }
    ztEdit = null; ztView = id; render(); scrollTo(0, 0);
    toast(`Zapisano zlecenie${miss ? ` – ${miss} ${isPlural(miss, 'adresu', 'adresów', 'adresów')} nie znaleziono na mapie` : ''}`);
    if (print) setTimeout(() => ztPrint(id), 150);
  } catch(err){ handleWriteErr(err); } finally { btns.forEach(b => { b.disabled = false; }); }
}

/* ---------- ze zlecenia: trasa w Planerze i list przewozowy ---------- */
async function ztMakePlan(id){
  const o = byId('transportOrders', id); if (!o) return;
  const pts = (o.stops || []).filter(s => s.lat != null && s.lng != null);
  if (!pts.length) return toast('Żaden punkt zlecenia nie ma miejsca na mapie – popraw adresy w zleceniu');
  try {
    const stops = [];
    for (const s of pts){
      let cid = s.clientId && byId('clients', s.clientId) ? s.clientId : null;
      if (!cid){ const same = (S.clients || []).find(c => c.lat && Math.abs(c.lat - s.lat) < 0.0005 && Math.abs(c.lng - s.lng) < 0.0005);
        if (same) cid = same.id; else { cid = newId(); await db.collection('clients').doc(cid).set({name: (s.name || ztCity(s) || 'Punkt').slice(0, 120), address: s.address || null, lat: s.lat, lng: s.lng, note: o.no || null}); } }
      stops.push({id: newId(), clientId: cid});
    }
    const pid = newId();
    await db.collection('routePlans').doc(pid).set({name: `${o.no} ${o.partyName || ''}`.trim().slice(0, 120), color: null, startClientId: null, endClientId: null, stops, via: [], routeId: null, note: o.goods || null});
    await db.collection('transportOrders').doc(id).update({planId: pid});
    toast('Utworzono trasę w Planerze');
    if (typeof mtActive!=='undefined'){ mtActive = pid; mtTab = 'routes'; } location.hash = 'mapa-tras';
  } catch(err){ handleWriteErr(err); }
}
function ztMakeWaybill(id){
  const o = byId('transportOrders', id); if (!o || typeof wbNewDraft!=='function') return;
  const un = ztUnloads(o).slice(-1)[0] || {}, ld = ztLoads(o)[0] || {}, v = o.vehicleId ? byId('vehicles', o.vehicleId) : null;
  const d = wbNewDraft({rName: o.kind==='przyjete' ? (un.name || '') : (un.name || ''), rAddress: un.address || '', whName: un.name || '', whAddress: un.address || '',
    items: [{place: '', name: o.goods || '', inna: '', karton: '', paleta: o.pallets ? String(o.pallets) : ''}], weightKg: o.weightKg || '', vehicleId: o.vehicleId || '', plate: o.kind==='zlecone' ? (o.carrierPlates || '') : (v ? v.plate : ''),
    departDate: ld.date || '', note: o.no + (o.refNo ? ' / ' + o.refNo : '')});
  d.ztOrder = id; wbEdit = d; wbView = null; location.hash = 'listy'; render(); scrollTo(0, 0);
  toast('Uzupełniono list danymi ze zlecenia – sprawdź i wystaw');
}

/* ---------- zdarzenia ---------- */
const ztSet = (k, v) => { if (!ztEdit) return; ztEdit[k] = v; if (k==='partyName'){ const p = ztParties().find(o => String(o.partyName).toLowerCase()===String(v).trim().toLowerCase()); if (p){ ['partyNip', 'partyAddress', 'partyContact'].forEach(x => { if (!ztEdit[x]) ztEdit[x] = p[x] || ''; }); if (ztEdit.kind==='zlecone' && p.paymentDays!=null && ztEdit.paymentDays==='') ztEdit.paymentDays = p.paymentDays; render(); } } };
document.addEventListener('input', e => {
  const t = e.target;
  if (t.matches('[data-zt-q]')){ ztQ = t.value; clearTimeout(window.__ztq); window.__ztq = setTimeout(() => { render(); const i = $('[data-zt-q]'); if (i){ i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); return; }
  if (t.matches('[data-zt-d]') && t.tagName!=='SELECT'){ ztEdit && (ztEdit[t.dataset.ztD] = t.value); return; }
  if (t.matches('[data-zt-s]') && t.tagName!=='SELECT'){ const s = ztEdit && ztEdit.stops[Number(t.dataset.ztS)]; if (s){ s[t.dataset.k] = t.value; if (t.dataset.k==='address'){ s.lat = null; s.lng = null; s.clientId = ''; } } }
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.matches('[data-zt-f]')){ if (t.dataset.ztF==='kind') ztKind = t.value; else ztStat = t.value; render(); return; }
  if (t.matches('[data-zt-d]')){ ztSet(t.dataset.ztD, t.value); if (t.tagName==='SELECT') render(); return; }
  if (t.matches('[data-zt-s]') && ztEdit){ const s = ztEdit.stops[Number(t.dataset.ztS)]; if (!s) return; s[t.dataset.k] = t.value;
    if (t.dataset.k==='clientId'){ const c = byId('clients', t.value); if (c){ s.name = c.name; s.address = c.address || ''; s.lat = c.lat != null ? Number(c.lat) : null; s.lng = c.lng != null ? Number(c.lng) : null; } render(); } return; }
  if (t.matches('[data-zt-status]')){ try { await db.collection('transportOrders').doc(t.dataset.ztStatus).update({status: t.value}); toast('Zmieniono status'); } catch(err){ handleWriteErr(err); } }
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-zt-new],[data-zt-open],[data-zt-back],[data-zt-edit],[data-zt-print],[data-zt-cancel],[data-zt-save],[data-zt-kind],[data-zt-sadd],[data-zt-sdel],[data-zt-up],[data-zt-down],[data-zt-terms],[data-zt-plan],[data-zt-plan-open],[data-zt-track],[data-zt-wb],[data-zt-wb-open]');
  if (!b) return; const d = b.dataset; e.preventDefault();
  if (d.ztNew){ ztEdit = ztNewDraft(d.ztNew); ztView = null; render(); return scrollTo(0, 0); }
  if (d.ztOpen){ ztView = d.ztOpen; render(); return scrollTo(0, 0); }
  if (d.ztBack!=null){ ztView = null; render(); return; }
  if (d.ztEdit){ const o = byId('transportOrders', d.ztEdit); if (o){ ztEdit = ztNewDraft(o.kind, o); if (!ztEdit.stops || !ztEdit.stops.length) ztEdit.stops = [ztBlankStop('zaladunek'), ztBlankStop('rozladunek')]; render(); scrollTo(0, 0); } return; }
  if (d.ztPrint) return ztPrint(d.ztPrint);
  if (d.ztCancel!=null){ ztEdit = null; render(); return; }
  if (d.ztSave!=null) return ztSave(d.ztSave==='print');
  if (d.ztKind && ztEdit){ ztEdit.kind = d.ztKind; if (d.ztKind==='zlecone' && !ztEdit.terms) ztEdit.terms = ZT_TERMS; render(); return; }
  if (d.ztSadd && ztEdit){ ztEdit.stops.push(ztBlankStop(d.ztSadd)); render(); return; }
  if (d.ztSdel!=null && ztEdit){ ztEdit.stops.splice(Number(d.ztSdel), 1); render(); return; }
  if ((d.ztUp!=null || d.ztDown!=null) && ztEdit){ const i = Number(d.ztUp ?? d.ztDown), j = d.ztUp!=null ? i - 1 : i + 1, s = ztEdit.stops; if (j < 0 || j >= s.length) return; [s[i], s[j]] = [s[j], s[i]]; render(); return; }
  if (d.ztTerms!=null && ztEdit){ ztEdit.terms = ZT_TERMS; render(); return; }
  if (d.ztPlan) return ztMakePlan(d.ztPlan);
  if (d.ztPlanOpen){ if (typeof mtActive!=='undefined'){ mtActive = d.ztPlanOpen; mtTab = 'routes'; } location.hash = 'mapa-tras'; return; }
  if (d.ztTrack){ if (typeof openTrPlan==='function') openTrPlan(d.ztTrack, (S.transportOrders.find(o => o.planId===d.ztTrack) || {}).vehicleId); return; }
  if (d.ztWb) return ztMakeWaybill(d.ztWb);
  if (d.ztWbOpen){ wbView = d.ztWbOpen; wbEdit = null; location.hash = 'listy'; render(); }
});
