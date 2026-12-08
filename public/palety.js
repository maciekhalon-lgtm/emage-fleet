/* Emage FLEET — palety (trasa Gdańsk): kierowca przy zdaniu auta wpisuje przywiezione palety (EUR / jednorazowe) – trafiają na stan;
   kierownik floty wydaje palety z magazynu (komu), robi korektę stanu (inwentaryzacja) i rozlicza miesiąc: saldo na początek,
   przyjęte, wydane, saldo na koniec. Tabela pallet_moves (migracja 083). */
'use strict';
const palOn = () => optOn('palletMoves');
const PAL_KIND = {przyjecie: 'Przyjęcie', wydanie: 'Wydanie', korekta: 'Korekta'};
const palSign = m => m.kind==='wydanie' ? -1 : 1;
let palMonth = '';

/* ---------- kierowca: pola w oknie zdania auta (tylko trasa z zaznaczonymi paletami) ---------- */
const palRoute = b => { const r = b && b.routeId && byId('routes', b.routeId); return r && r.pallets ? r : null; };
function palField(b){
  const r = palRoute(b); if (!r) return '';   // pole „Palety” przy trasie istnieje dopiero po migracji 083
  const done = S.palletMoves.find(m => m.bookingId===b.id && m.kind==='przyjecie');
  if (done) return `<div class="field full"><span class="pill ok">Palety już wpisane: EUR ${done.eur}, jednorazowe ${done.jedn}</span></div>`;
  return `<div class="field full ho-pal"><span class="label">Palety przywiezione na magazyn (${esc(r.name)}) *</span>
    <div class="ho-pal-in"><label>EUR <input id="ho-pal-eur" type="number" inputmode="numeric" min="0" step="1" placeholder="0"></label>
    <label>Jednorazowe <input id="ho-pal-jedn" type="number" inputmode="numeric" min="0" step="1" placeholder="0"></label></div>
    <span class="muted small">Wpisz 0, jeśli nie przywiozłeś palet danego rodzaju.</span></div>`;
}
function palRead(){
  const e = $('#ho-pal-eur'), j = $('#ho-pal-jedn'); if (!e || !j) return null;
  if (e.value==='' || j.value===''){ return {err: 'Wpisz, ile palet przywiozłeś (EUR i jednorazowe – 0, jeśli żadnych).', focus: e.value==='' ? '#ho-pal-eur' : '#ho-pal-jedn'}; }
  const eur = Math.round(Number(e.value)), jedn = Math.round(Number(j.value));
  if (!(eur >= 0) || !(jedn >= 0) || eur > 99 || jedn > 99) return {err: 'Sprawdź liczbę palet (0–99).', focus: '#ho-pal-eur'};
  return {eur, jedn};
}
async function palSaveReturn(pal, bid, vehicleId){
  if (!pal || pal.eur + pal.jedn <= 0) return;
  const b = byId('bookings', bid) || {};
  try {
    await db.collection('palletMoves').doc().set({date: today(), kind: 'przyjecie', eur: pal.eur, jedn: pal.jedn, bookingId: bid, vehicleId,
      driverId: P().manage ? (b.driverId || null) : (myDriverId() || null), routeId: b.routeId || null});
  } catch(err){ if (!/duplicate|unique/i.test(String(err && err.message))) handleWriteErr(err); }
}

/* ---------- stan i rozliczenie ---------- */
function palSum(list){ return list.reduce((t, m) => ({eur: t.eur + palSign(m) * (m.eur || 0), jedn: t.jedn + palSign(m) * (m.jedn || 0)}), {eur: 0, jedn: 0}); }
function palMonthCalc(month){
  const start = month + '-01', all = S.palletMoves;
  const before = palSum(all.filter(m => m.date < start));
  const inM = all.filter(m => m.date.slice(0, 7)===month);
  const part = k => ({eur: inM.filter(m => m.kind===k).reduce((s, m) => s + m.eur, 0), jedn: inM.filter(m => m.kind===k).reduce((s, m) => s + m.jedn, 0)});
  const end = palSum(all.filter(m => m.date.slice(0, 7) <= month));
  return {before, przyjecie: part('przyjecie'), wydanie: part('wydanie'), korekta: part('korekta'), end, rows: inM.sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt))};
}
const palWho = m => m.kind==='wydanie' ? (m.recipient || '—') : m.kind==='przyjecie' ? [m.driverId ? dName(m.driverId) : '', m.vehicleId ? ((byId('vehicles', m.vehicleId) || {}).plate || '') : ''].filter(Boolean).join(' · ') || (m.recipient || 'ręcznie') : (m.recipient || 'inwentaryzacja');
const palNum = n => n > 0 ? '+' + n : String(n);

function viewPallets(){
  if (!P().manage) return '';
  if (!palOn()) return `<div class="bar"><h2>Palety</h2></div>${loadingOr('palletMoves', `<div class="panel empty"><p>Moduł palet wymaga uruchomienia migracji 083 w bazie.</p></div>`)}`;
  if (!palMonth) palMonth = today().slice(0, 7);
  const c = palMonthCalc(palMonth), now = palSum(S.palletMoves);
  const routes = S.routes.filter(r => r.pallets).map(r => r.name);
  const months = [...new Set([today().slice(0, 7), ...S.palletMoves.map(m => m.date.slice(0, 7))])].sort().reverse();
  const cell = (o, k) => `<td class="num">${o[k]}</td>`;
  const head = `<div class="bar"><h2>Palety</h2><div class="tools"><button class="ghost" data-pal-xlsx>${ic('download')}Excel</button>
      <button class="ghost" data-pal-new="korekta">Korekta stanu</button><button class="ghost" data-pal-new="przyjecie">${ic('plus')}Przyjmij</button><button class="primary" data-pal-new="wydanie">Wydaj z magazynu</button></div></div>
    <div class="zw-sum pal-sum"><div><b>${now.eur}</b><span>palet EUR na stanie</span></div><div><b>${now.jedn}</b><span>jednorazowych na stanie</span></div><div><b>${now.eur + now.jedn}</b><span>razem</span></div></div>
    <p class="muted small">${routes.length ? `Kierowcy wpisują palety przy zdaniu auta na trasie: <b>${esc(routes.join(', '))}</b>. Inne trasy włączysz w Pojazdy → Trasy (pole „Palety”).` : 'Żadna trasa nie ma włączonych palet – zaznacz pole „Palety” przy trasie Gdańsk w Pojazdy → Trasy.'}</p>`;
  const settle = `<div class="panel"><div class="sec-head"><h3>Rozliczenie: ${esc(monthLabel(palMonth))}</h3>
      <select data-pal-month aria-label="Miesiąc">${months.map(m => `<option value="${m}" ${m===palMonth ? 'selected' : ''}>${esc(monthLabel(m))}</option>`).join('')}</select></div>
    <div class="tablewrap"><table class="pal-tbl"><thead><tr><th></th><th class="num">EUR</th><th class="num">Jednorazowe</th><th class="num">Razem</th></tr></thead><tbody>
      <tr><td>Stan na początek miesiąca</td>${cell(c.before, 'eur')}${cell(c.before, 'jedn')}<td class="num">${c.before.eur + c.before.jedn}</td></tr>
      <tr><td>Przyjęte (przywiezione)</td><td class="num">+${c.przyjecie.eur}</td><td class="num">+${c.przyjecie.jedn}</td><td class="num">+${c.przyjecie.eur + c.przyjecie.jedn}</td></tr>
      <tr><td>Wydane z magazynu</td><td class="num">−${c.wydanie.eur}</td><td class="num">−${c.wydanie.jedn}</td><td class="num">−${c.wydanie.eur + c.wydanie.jedn}</td></tr>
      ${c.korekta.eur || c.korekta.jedn ? `<tr><td>Korekty</td><td class="num">${palNum(c.korekta.eur)}</td><td class="num">${palNum(c.korekta.jedn)}</td><td class="num">${palNum(c.korekta.eur + c.korekta.jedn)}</td></tr>` : ''}
      <tr class="pal-end"><td><b>Stan na koniec miesiąca</b></td><td class="num"><b>${c.end.eur}</b></td><td class="num"><b>${c.end.jedn}</b></td><td class="num"><b>${c.end.eur + c.end.jedn}</b></td></tr>
    </tbody></table></div></div>`;
  const list = c.rows.length ? `<div class="panel tablewrap"><table class="stack pal-moves"><thead><tr><th>Data</th><th>Rodzaj</th><th class="num">EUR</th><th class="num">Jednorazowe</th><th>Kierowca / auto · komu</th><th>Notatka</th><th></th></tr></thead><tbody>
      ${c.rows.map(m => `<tr><td class="num" data-l="Data">${fdate(m.date)}</td><td data-l="Rodzaj"><span class="pill ${m.kind==='przyjecie' ? 'ok' : m.kind==='wydanie' ? 'info' : 'warn'}">${PAL_KIND[m.kind]}</span></td>
        <td class="num" data-l="EUR">${m.kind==='korekta' ? palNum(m.eur) : (m.kind==='wydanie' ? '−' : '+') + m.eur}</td><td class="num" data-l="Jednorazowe">${m.kind==='korekta' ? palNum(m.jedn) : (m.kind==='wydanie' ? '−' : '+') + m.jedn}</td>
        <td data-l="Kto / komu">${esc(palWho(m))}</td><td data-l="Notatka">${esc(m.note || '')}</td>
        <td class="r"><button type="button" class="ghost small" data-pal-edit="${esc(m.id)}" >Edytuj</button><button type="button" class="ghost small" data-pal-del="${esc(m.id)}" title="Usuń wpis" aria-label="Usuń wpis">${ic('x')}</button></td></tr>`).join('')}
    </tbody></table></div>` : `<div class="panel empty"><p>W tym miesiącu nie ma jeszcze ruchów palet.</p></div>`;
  return head + settle + list;
}

/* ---------- formularz: wydanie / przyjęcie / korekta (kierownik) ---------- */
function openPalMove(kind, id){
  const m = id ? byId('palletMoves', id) : null; if (m) kind = m.kind;
  const now = palSum(S.palletMoves.filter(x => !m || x.id!==m.id));
  const recips = [...new Set(S.palletMoves.filter(x => x.kind==='wydanie' && x.recipient).map(x => x.recipient))].sort((a, b) => a.localeCompare(b, 'pl'));
  editing = {col: 'pal-move', base: {}, special: async () => {
    const w = $('#dlg-warn'), warn = t => { w.textContent = t; w.hidden = false; };
    const date = $('#pal-date').value, rec = ($('#pal-rec') || {}).value || '', note = $('#pal-note').value.trim();
    let eur = Math.round(Number($('#pal-eur').value || 0)), jedn = Math.round(Number($('#pal-jedn').value || 0));
    if (!date) return warn('Podaj datę.');
    if (kind==='korekta'){ eur -= now.eur; jedn -= now.jedn; if (!eur && !jedn) return warn('Stan się zgadza – nie ma czego korygować.'); }
    else { if (eur < 0 || jedn < 0 || eur + jedn <= 0) return warn('Wpisz liczbę palet.');
      if (kind==='wydanie' && !rec.trim()) return warn('Wpisz, komu wydajesz palety.');
      if (kind==='wydanie' && (eur > now.eur || jedn > now.jedn) && w.dataset.over!==`${eur}/${jedn}`){ w.dataset.over = `${eur}/${jedn}`;
        return warn(`Na stanie jest tylko EUR ${now.eur} i jednorazowych ${now.jedn}. Kliknij jeszcze raz, żeby wydać mimo to (stan zejdzie na minus).`); } }
    const btn = $('#dlg-save'); btn.disabled = true;
    try {
      const data = {date, kind, eur, jedn, recipient: rec.trim() || null, note: note || null};
      if (m) await db.collection('palletMoves').doc(m.id).update(data); else await db.collection('palletMoves').doc().set(data);
      closeForm(); toast(kind==='wydanie' ? 'Wydano palety z magazynu' : kind==='przyjecie' ? 'Przyjęto palety na stan' : 'Zapisano korektę stanu');
    } catch(err){ handleWriteErr(err); } finally { btn.disabled = false; }
  }};
  const kor = kind==='korekta';
  $('#dlg-title').textContent = m ? `Edytuj: ${PAL_KIND[kind].toLowerCase()}` : kind==='wydanie' ? 'Wydaj palety z magazynu' : kind==='przyjecie' ? 'Przyjmij palety na stan' : 'Korekta stanu palet';
  $('#dlg-body').innerHTML = `<div class="field"><label for="pal-date">Data *</label><input id="pal-date" type="date" value="${esc(m ? m.date : today())}"></div>
    ${kind==='wydanie' ? `<div class="field"><label for="pal-rec">Komu *</label><input id="pal-rec" list="pal-recs" value="${esc(m ? m.recipient || '' : '')}" placeholder="firma / osoba"><datalist id="pal-recs">${recips.map(r => `<option value="${esc(r)}">`).join('')}</datalist></div>`
      : kind==='przyjecie' ? `<div class="field"><label for="pal-rec">Skąd</label><input id="pal-rec" value="${esc(m ? m.recipient || '' : '')}" placeholder="np. zwrot od klienta"></div>` : '<div class="field"></div>'}
    <div class="field"><label for="pal-eur">${kor ? 'Faktyczny stan EUR' : 'Palety EUR'}</label><input id="pal-eur" type="number" inputmode="numeric" step="1" ${kor ? '' : 'min="0"'} value="${m ? (kor ? now.eur + m.eur : m.eur) : (kor ? now.eur : '')}"></div>
    <div class="field"><label for="pal-jedn">${kor ? 'Faktyczny stan jednorazowych' : 'Palety jednorazowe'}</label><input id="pal-jedn" type="number" inputmode="numeric" step="1" ${kor ? '' : 'min="0"'} value="${m ? (kor ? now.jedn + m.jedn : m.jedn) : (kor ? now.jedn : '')}"></div>
    ${kor ? `<p class="muted small field full">Wpisz, ile palet faktycznie jest na magazynie – aplikacja zapisze różnicę względem stanu (EUR ${now.eur}, jednorazowe ${now.jedn}).</p>` : `<p class="muted small field full">Na stanie: EUR ${now.eur}, jednorazowe ${now.jedn}.</p>`}
    <div class="field full"><label for="pal-note">Notatka</label><input id="pal-note" value="${esc(m ? m.note || '' : '')}"></div>
    <div class="warnline" id="dlg-warn" hidden></div>`;
  $('#dlg-save').textContent = m ? 'Zapisz' : kind==='wydanie' ? 'Wydaj' : kind==='przyjecie' ? 'Przyjmij' : 'Zapisz korektę';
  $('#dlg-del').hidden = true; $('#scrim').hidden = false;
}

function palExcel(){
  const c = palMonthCalc(palMonth), n = v => ({v, s: 9});
  const sum = [['', 'EUR', 'Jednorazowe', 'Razem'].map(v => ({v, s: 3})),
    ['Stan na początek miesiąca', c.before.eur, c.before.jedn, c.before.eur + c.before.jedn].map(n),
    ['Przyjęte', c.przyjecie.eur, c.przyjecie.jedn, c.przyjecie.eur + c.przyjecie.jedn].map(n),
    ['Wydane', -c.wydanie.eur, -c.wydanie.jedn, -(c.wydanie.eur + c.wydanie.jedn)].map(n),
    ['Korekty', c.korekta.eur, c.korekta.jedn, c.korekta.eur + c.korekta.jedn].map(n),
    ['Stan na koniec miesiąca', c.end.eur, c.end.jedn, c.end.eur + c.end.jedn].map(n)];
  const rows = [['Data', 'Rodzaj', 'EUR', 'Jednorazowe', 'Kierowca / auto · komu', 'Notatka'].map(v => ({v, s: 3})),
    ...c.rows.slice().reverse().map(m => [{v: {date: m.date}, s: 6}, n(PAL_KIND[m.kind]), n(palSign(m) * m.eur), n(palSign(m) * m.jedn), n(palWho(m)), n(m.note || '')])];
  const blob = xlsxMini({sheets: [{name: 'Rozliczenie', cols: [30, 10, 14, 10], rows: sum}, {name: 'Ruchy', cols: [12, 12, 8, 12, 34, 30], rows}]}), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `Palety ${palMonth}.xlsx`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

document.addEventListener('click', async e => {
  const n = e.target.closest('[data-pal-new]'); if (n){ e.preventDefault(); openPalMove(n.dataset.palNew); return; }
  const ed = e.target.closest('[data-pal-edit]'); if (ed){ e.preventDefault(); openPalMove(null, ed.dataset.palEdit); return; }
  const x = e.target.closest('[data-pal-xlsx]'); if (x){ e.preventDefault(); palExcel(); return; }
  const d = e.target.closest('[data-pal-del]');
  if (d){ e.preventDefault();
    if (d.dataset.armed!=='1'){ d.dataset.armed = '1'; d.classList.add('danger'); d.title = 'Kliknij jeszcze raz, żeby usunąć'; toast('Kliknij jeszcze raz, żeby usunąć wpis'); return; }
    try { await db.collection('palletMoves').doc(d.dataset.palDel).delete(); toast('Usunięto wpis'); } catch(err){ handleWriteErr(err); } }
});
document.addEventListener('change', e => { const s = e.target.closest('[data-pal-month]'); if (s){ palMonth = s.value; render(); } });
