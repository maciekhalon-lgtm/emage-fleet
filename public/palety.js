/* Emage FLEET — palety z trasy Gdańsk (migracja 083).
   Kierowca odbiera palety w Gdańsku (wpisuje „zabrane”), na bazie przeładunek – część jedzie dalej, część zostaje u nas
   (przy zdaniu auta wpisuje „zostało na aucie”). Palety, które zostały u nas, trzeba oddać do Gdańska („oddane” wpisuje kierownik).
   Dwa liczniki: ile wyjechało z Gdańska (w miesiącu) i saldo palet do oddania (zostało − oddane ± korekty). */
'use strict';
const palOn = () => optOn('palletMoves');
const PAL_KIND = {zabrane: 'Wyjechało z Gdańska', zostalo: 'Zostało u nas', oddane: 'Oddane do Gdańska', korekta: 'Korekta salda'};
const PAL_PILL = {zabrane: 'info', zostalo: 'warn', oddane: 'ok', korekta: ''};
const palSaldoSign = m => m.kind==='zostalo' || m.kind==='korekta' ? 1 : m.kind==='oddane' ? -1 : 0;   // „zabrane” nie zmienia salda
let palMonth = '', palEditOpen = false;

const palRoute = b => { const r = b && b.routeId && byId('routes', b.routeId); return r && r.pallets ? r : null; };
const palOf = (bid, kind) => S.palletMoves.find(m => m.bookingId===bid && m.kind===kind);
const palQty = m => `EUR ${m.eur} · jednorazowe ${m.jedn}`;
const palInputs = (pfx, m) => `<div class="ho-pal-in"><label>EUR <input id="${pfx}-eur" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="${m ? m.eur : ''}"></label>
  <label>Jednorazowe <input id="${pfx}-jedn" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="${m ? m.jedn : ''}"></label></div>`;
function palReadPair(pfx, what){
  const e = $('#' + pfx + '-eur'), j = $('#' + pfx + '-jedn'); if (!e || !j) return null;
  if (e.value==='' || j.value==='') return {err: `Wpisz, ${what} (EUR i jednorazowe – 0, jeśli żadnych).`, focus: '#' + pfx + (e.value==='' ? '-eur' : '-jedn')};
  const eur = Math.round(Number(e.value)), jedn = Math.round(Number(j.value));
  if (!(eur >= 0) || !(jedn >= 0) || eur > 999 || jedn > 999) return {err: 'Sprawdź liczbę palet.', focus: '#' + pfx + '-eur'};
  return {eur, jedn};
}

/* ---------- kierowca: kafelek w „Moje auto” – ile palet zabrał z magazynu w Gdańsku ---------- */
function palDriverBox(b){
  const r = palRoute(b); if (!r || !b || b.returned) return '';
  const z = palOf(b.id, 'zabrane');
  if (z && !palEditOpen) return `<div class="d-state info pal-box"><span>Palety z Gdańska: <b>${esc(palQty(z))}</b></span><button type="button" class="small ghost" data-pal-dedit>Popraw</button></div>`;
  return `<div class="panel pal-box"><b>Palety zabrane z magazynu w Gdańsku</b>${palInputs('pd', z)}
    <div class="ho-pal-act"><button type="button" class="primary" data-pal-dsave="${esc(b.id)}">Zapisz</button>${z ? '<button type="button" class="ghost" data-pal-dcancel>Anuluj</button>' : ''}</div>
    <span class="muted small">Wpisz od razu po załadunku w Gdańsku. Przy zdaniu auta podasz, ile palet zostało na aucie.</span><div class="warnline" id="pd-warn" hidden></div></div>`;
}
async function palDriverSave(bid){
  const w = $('#pd-warn'), v = palReadPair('pd', 'ile palet zabrałeś');
  if (v && v.err){ w.textContent = v.err; w.hidden = false; $(v.focus).focus(); return; }
  const b = byId('bookings', bid) || {}, z = palOf(bid, 'zabrane');
  try {
    if (z) await db.collection('palletMoves').doc(z.id).update({eur: v.eur, jedn: v.jedn});
    else await db.collection('palletMoves').doc().set({date: today(), kind: 'zabrane', eur: v.eur, jedn: v.jedn, bookingId: bid, vehicleId: b.vehicleId, driverId: myDriverId() || b.driverId || null, routeId: b.routeId || null});
    palEditOpen = false; toast('Zapisano palety zabrane z Gdańska'); render();
  } catch(err){ handleWriteErr(err); }
}

/* ---------- okno zdania auta: ile zostało na aucie (i ile zabrał, jeśli nie wpisał wcześniej) ---------- */
function palField(b){
  const r = palRoute(b); if (!r) return '';
  const z = palOf(b.id, 'zabrane'), zo = palOf(b.id, 'zostalo');
  if (zo) return `<div class="field full"><span class="pill ok">Palety wpisane: zabrane ${z ? esc(palQty(z)) : '—'}, zostało ${esc(palQty(zo))}</span></div>`;
  return `<div class="field full ho-pal"><span class="label">Palety – ${esc(r.name)}</span>
    ${z ? `<span class="muted small">Zabrane z Gdańska: <b>${esc(palQty(z))}</b></span>` : `<span class="small"><b>Ile palet zabrałeś z magazynu w Gdańsku? *</b></span>${palInputs('ho-palz')}`}
    <span class="small"><b>Ile palet zostało na aucie (zostają u nas na bazie)? *</b></span>${palInputs('ho-pal')}
    <span class="muted small">Wpisz 0, jeśli nic nie zostało.</span></div>`;
}
function palRead(){
  if (!$('#ho-pal-eur')) return null;
  const z = $('#ho-palz-eur') ? palReadPair('ho-palz', 'ile palet zabrałeś z Gdańska') : null;
  if (z && z.err) return z;
  const zo = palReadPair('ho-pal', 'ile palet zostało na aucie');
  if (zo.err) return zo;
  return {z, zo};
}
async function palSaveReturn(pal, bid, vehicleId){
  if (!pal) return;
  const b = byId('bookings', bid) || {}, base = {date: today(), bookingId: bid, vehicleId, driverId: P().manage ? (b.driverId || null) : (myDriverId() || null), routeId: b.routeId || null};
  const add = async (kind, v) => { try { await db.collection('palletMoves').doc().set({...base, kind, eur: v.eur, jedn: v.jedn}); }
    catch(err){ if (!/duplicate|unique/i.test(String(err && err.message))) handleWriteErr(err); } };
  if (pal.z) await add('zabrane', pal.z);
  await add('zostalo', pal.zo);
}

/* ---------- kierownik: Listy przewozowe → Palety ---------- */
function palSaldo(list){ return list.reduce((t, m) => ({eur: t.eur + palSaldoSign(m) * m.eur, jedn: t.jedn + palSaldoSign(m) * m.jedn}), {eur: 0, jedn: 0}); }
function palMonthCalc(month){
  const start = month + '-01', all = S.palletMoves, inM = all.filter(m => m.date.slice(0, 7)===month);
  const part = k => ({eur: inM.filter(m => m.kind===k).reduce((s, m) => s + m.eur, 0), jedn: inM.filter(m => m.kind===k).reduce((s, m) => s + m.jedn, 0)});
  const z = part('zabrane'), zo = part('zostalo');
  return {before: palSaldo(all.filter(m => m.date < start)), zabrane: z, zostalo: zo, dalej: {eur: z.eur - zo.eur, jedn: z.jedn - zo.jedn},
    oddane: part('oddane'), korekta: part('korekta'), end: palSaldo(all.filter(m => m.date.slice(0, 7) <= month)),
    rows: inM.sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt))};
}
const palWho = m => m.kind==='oddane' || m.kind==='korekta' ? (m.recipient || '') : [m.driverId ? dName(m.driverId) : '', m.vehicleId ? ((byId('vehicles', m.vehicleId) || {}).plate || '') : ''].filter(Boolean).join(' · ');
const palSigned = (m, k) => { const s = palSaldoSign(m), v = m[k]; if (!Number(v)) return '0'; return m.kind==='korekta' ? (v > 0 ? '+' + v : String(v)) : s < 0 ? '−' + v : s > 0 ? '+' + v : String(v); };

function viewPallets(){
  if (!P().manage) return '';
  if (!palOn()) return `<div class="bar"><h2>Palety</h2></div>${loadingOr('palletMoves', `<div class="panel empty"><p>Moduł palet wymaga uruchomienia migracji 083 w bazie.</p></div>`)}`;
  if (!palMonth) palMonth = today().slice(0, 7);
  const c = palMonthCalc(palMonth), now = palSaldo(S.palletMoves);
  const routes = S.routes.filter(r => r.pallets).map(r => r.name);
  const months = [...new Set([today().slice(0, 7), ...S.palletMoves.map(m => m.date.slice(0, 7))])].sort().reverse();
  const tr = (label, o, sign = '', strong) => `<tr${strong ? ' class="pal-end"' : ''}><td>${strong ? `<b>${label}</b>` : label}</td>${['eur', 'jedn'].map(k => `<td class="num">${strong ? '<b>' : ''}${sign && o[k] ? sign : ''}${o[k]}${strong ? '</b>' : ''}</td>`).join('')}<td class="num">${strong ? '<b>' : ''}${sign && (o.eur + o.jedn) ? sign : ''}${o.eur + o.jedn}${strong ? '</b>' : ''}</td></tr>`;
  const head = `<div class="bar"><h2>Palety – Gdańsk</h2><div class="tools"><button class="ghost" data-pal-xlsx>${ic('download')}Excel</button>
      <button class="ghost" data-pal-new="korekta">Korekta salda</button><button class="ghost" data-pal-new="zostalo">${ic('plus')}Dopisz</button><button class="primary" data-pal-new="oddane">Oddaj do Gdańska</button></div></div>
    <div class="zw-sum pal-sum"><div><b>${now.eur}</b><span>EUR do oddania</span></div><div><b>${now.jedn}</b><span>jednorazowych do oddania</span></div><div><b>${c.zabrane.eur + c.zabrane.jedn}</b><span>wyjechało z Gdańska w tym miesiącu</span></div></div>
    <p class="muted small">${routes.length ? `Kierowcy wpisują palety na trasie: <b>${esc(routes.join(', '))}</b> – „zabrane” po załadunku w Gdańsku, „zostało na aucie” przy zdaniu auta. Inne trasy włączysz w Pojazdy → Trasy (pole „Palety”).` : 'Żadna trasa nie ma włączonych palet – zaznacz pole „Palety” przy trasie Gdańsk w Pojazdy → Trasy.'}</p>`;
  const settle = `<div class="panel"><div class="sec-head"><h3>Rozliczenie: ${esc(monthLabel(palMonth))}</h3>
      <select data-pal-month aria-label="Miesiąc">${months.map(m => `<option value="${m}" ${m===palMonth ? 'selected' : ''}>${esc(monthLabel(m))}</option>`).join('')}</select></div>
    <div class="tablewrap"><table class="pal-tbl"><thead><tr><th></th><th class="num">EUR</th><th class="num">Jednorazowe</th><th class="num">Razem</th></tr></thead><tbody>
      ${tr('Wyjechało z Gdańska (zabrane przez kierowców)', c.zabrane)}
      ${tr('Pojechało dalej po przeładunku', c.dalej)}
      ${tr('Zostało u nas', c.zostalo)}
      <tr class="pal-gap"><td colspan="4"></td></tr>
      ${tr('Do oddania na początek miesiąca', c.before)}
      ${tr('Doszło (zostało u nas)', c.zostalo, '+')}
      ${tr('Oddane do Gdańska', c.oddane, '−')}
      ${c.korekta.eur || c.korekta.jedn ? tr('Korekty', c.korekta) : ''}
      ${tr('Do oddania na koniec miesiąca', c.end, '', true)}
    </tbody></table></div></div>`;
  const list = c.rows.length ? `<div class="panel tablewrap"><table class="stack pal-moves"><thead><tr><th>Data</th><th>Rodzaj</th><th class="num">EUR</th><th class="num">Jednorazowe</th><th>Kierowca / auto · opis</th><th>Notatka</th><th></th></tr></thead><tbody>
      ${c.rows.map(m => `<tr><td class="num" data-l="Data">${fdate(m.date)}</td><td data-l="Rodzaj"><span class="pill ${PAL_PILL[m.kind]}">${PAL_KIND[m.kind]}</span></td>
        <td class="num" data-l="EUR">${palSigned(m, 'eur')}</td><td class="num" data-l="Jednorazowe">${palSigned(m, 'jedn')}</td>
        <td data-l="Kto">${esc(palWho(m))}</td><td data-l="Notatka">${esc(m.note || '')}</td>
        <td class="r"><button type="button" class="ghost small" data-pal-edit="${esc(m.id)}">Edytuj</button><button type="button" class="ghost small" data-pal-del="${esc(m.id)}" title="Usuń wpis" aria-label="Usuń wpis">${ic('x')}</button></td></tr>`).join('')}
    </tbody></table></div>` : `<div class="panel empty"><p>W tym miesiącu nie ma jeszcze wpisów palet.</p></div>`;
  return head + settle + list;
}

/* ---------- formularz kierownika: oddanie / dopisanie / korekta / edycja ---------- */
function openPalMove(kind, id){
  const m = id ? byId('palletMoves', id) : null; if (m) kind = m.kind;
  const now = palSaldo(S.palletMoves.filter(x => !m || x.id!==m.id));
  const kor = kind==='korekta', pickKind = !m && (kind==='zostalo' || kind==='zabrane');
  editing = {col: 'pal-move', base: {}, special: async () => {
    const w = $('#dlg-warn'), warn = t => { w.textContent = t; w.hidden = false; };
    const k = pickKind ? $('#pal-kind').value : kind, date = $('#pal-date').value, rec = ($('#pal-rec') || {}).value || '', note = $('#pal-note').value.trim();
    let eur = Math.round(Number($('#pal-eur').value || 0)), jedn = Math.round(Number($('#pal-jedn').value || 0));
    if (!date) return warn('Podaj datę.');
    if (kor){ eur -= now.eur; jedn -= now.jedn; if (!eur && !jedn) return warn('Saldo się zgadza – nie ma czego korygować.'); }
    else { if (eur < 0 || jedn < 0 || (k==='oddane' && eur + jedn <= 0)) return warn('Wpisz liczbę palet.');
      if (k==='oddane' && (eur > now.eur || jedn > now.jedn) && w.dataset.over!==`${eur}/${jedn}`){ w.dataset.over = `${eur}/${jedn}`;
        return warn(`Do oddania jest tylko EUR ${now.eur} i jednorazowych ${now.jedn}. Kliknij jeszcze raz, żeby zapisać mimo to.`); } }
    const btn = $('#dlg-save'); btn.disabled = true;
    try {
      const data = {date, kind: k, eur, jedn, recipient: rec.trim() || null, note: note || null};
      if (pickKind){ data.vehicleId = $('#pal-veh').value || null; data.driverId = $('#pal-drv').value || null; }
      if (m) await db.collection('palletMoves').doc(m.id).update(data); else await db.collection('palletMoves').doc().set(data);
      closeForm(); toast(k==='oddane' ? 'Zapisano oddanie palet do Gdańska' : kor ? 'Zapisano korektę salda' : 'Zapisano');
    } catch(err){ handleWriteErr(err); } finally { btn.disabled = false; }
  }};
  const vs = S.vehicles.filter(v => v.status!=='wycofany').sort((a, b) => a.plate.localeCompare(b.plate));
  const ds = S.drivers.filter(d => d.active!==false).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  $('#dlg-title').textContent = m ? `Edytuj: ${PAL_KIND[kind]}` : kind==='oddane' ? 'Oddaj palety do Gdańska' : kor ? 'Korekta salda palet do oddania' : 'Dopisz palety';
  $('#dlg-body').innerHTML = `${pickKind ? `<div class="field full"><label for="pal-kind">Co dopisujesz</label><select id="pal-kind"><option value="zostalo">Zostało u nas (do oddania)</option><option value="zabrane">Wyjechało z Gdańska (zabrane)</option></select></div>
      <div class="field"><label for="pal-drv">Kierowca</label><select id="pal-drv"><option value="">—</option>${ds.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="pal-veh">Auto</label><select id="pal-veh"><option value="">—</option>${vs.map(v => `<option value="${esc(v.id)}">${esc(v.plate)}</option>`).join('')}</select></div>` : ''}
    <div class="field"><label for="pal-date">Data *</label><input id="pal-date" type="date" value="${esc(m ? m.date : today())}"></div>
    ${kind==='oddane' ? `<div class="field"><label for="pal-rec">Kto zawiózł / jak</label><input id="pal-rec" value="${esc(m ? m.recipient || '' : '')}" placeholder="np. Skóra, WGM 3312V"></div>` : '<div class="field"></div>'}
    <div class="field"><label for="pal-eur">${kor ? 'Faktyczne saldo EUR' : 'Palety EUR'}</label><input id="pal-eur" type="number" inputmode="numeric" step="1" ${kor ? '' : 'min="0"'} value="${m ? (kor ? now.eur + m.eur : m.eur) : (kor ? now.eur : '')}"></div>
    <div class="field"><label for="pal-jedn">${kor ? 'Faktyczne saldo jednorazowych' : 'Palety jednorazowe'}</label><input id="pal-jedn" type="number" inputmode="numeric" step="1" ${kor ? '' : 'min="0"'} value="${m ? (kor ? now.jedn + m.jedn : m.jedn) : (kor ? now.jedn : '')}"></div>
    <p class="muted small field full">${kor ? `Wpisz, ile palet faktycznie mamy do oddania – aplikacja zapisze różnicę (teraz: EUR ${now.eur}, jednorazowe ${now.jedn}).` : `Do oddania teraz: EUR ${now.eur}, jednorazowe ${now.jedn}.`}</p>
    <div class="field full"><label for="pal-note">Notatka</label><input id="pal-note" value="${esc(m ? m.note || '' : '')}"></div>
    <div class="warnline" id="dlg-warn" hidden></div>`;
  $('#dlg-save').textContent = m ? 'Zapisz' : kind==='oddane' ? 'Zapisz oddanie' : kor ? 'Zapisz korektę' : 'Dopisz';
  $('#dlg-del').hidden = true; $('#scrim').hidden = false;
}

function palExcel(){
  const c = palMonthCalc(palMonth), n = v => ({v, s: 9}), row = (l, o, sg = 1) => [l, sg * o.eur, sg * o.jedn, sg * (o.eur + o.jedn)].map(n);
  const sum = [['', 'EUR', 'Jednorazowe', 'Razem'].map(v => ({v, s: 3})), row('Wyjechało z Gdańska', c.zabrane), row('Pojechało dalej po przeładunku', c.dalej), row('Zostało u nas', c.zostalo),
    row('Do oddania na początek miesiąca', c.before), row('Oddane do Gdańska', c.oddane, -1), row('Korekty', c.korekta), row('Do oddania na koniec miesiąca', c.end)];
  const rows = [['Data', 'Rodzaj', 'EUR', 'Jednorazowe', 'Kierowca / auto · opis', 'Notatka'].map(v => ({v, s: 3})),
    ...c.rows.slice().reverse().map(m => [{v: {date: m.date}, s: 6}, n(PAL_KIND[m.kind]), n(m.kind==='oddane' ? -m.eur : m.eur), n(m.kind==='oddane' ? -m.jedn : m.jedn), n(palWho(m)), n(m.note || '')])];
  const blob = xlsxMini({sheets: [{name: 'Rozliczenie', cols: [34, 10, 14, 10], rows: sum}, {name: 'Wpisy', cols: [12, 22, 8, 12, 30, 30], rows}]}), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `Palety Gdańsk ${palMonth}.xlsx`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

document.addEventListener('click', async e => {
  const ds = e.target.closest('[data-pal-dsave]'); if (ds){ e.preventDefault(); palDriverSave(ds.dataset.palDsave); return; }
  if (e.target.closest('[data-pal-dedit]')){ e.preventDefault(); palEditOpen = true; render(); return; }
  if (e.target.closest('[data-pal-dcancel]')){ e.preventDefault(); palEditOpen = false; render(); return; }
  const n = e.target.closest('[data-pal-new]'); if (n){ e.preventDefault(); openPalMove(n.dataset.palNew); return; }
  const ed = e.target.closest('[data-pal-edit]'); if (ed){ e.preventDefault(); openPalMove(null, ed.dataset.palEdit); return; }
  if (e.target.closest('[data-pal-xlsx]')){ e.preventDefault(); palExcel(); return; }
  const d = e.target.closest('[data-pal-del]');
  if (d){ e.preventDefault();
    if (d.dataset.armed!=='1'){ d.dataset.armed = '1'; d.classList.add('danger'); toast('Kliknij jeszcze raz, żeby usunąć wpis'); return; }
    try { await db.collection('palletMoves').doc(d.dataset.palDel).delete(); toast('Usunięto wpis'); } catch(err){ handleWriteErr(err); } }
});
document.addEventListener('change', e => { const s = e.target.closest('[data-pal-month]'); if (s){ palMonth = s.value; render(); } });
