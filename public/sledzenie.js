/* Emage FLEET — link śledzenia dla klienta (przy liście przewozowym). Tabela track_links (migracja 082),
   strona dla klienta: sledzenie.html?t=<token> (pozycja auta z GPS + przewidywany przyjazd, tylko w dniach ważności linku). */
'use strict';
const trOn = () => optOn('trackLinks') && !!P().manage;
const trUrl = l => `${location.origin}/sledzenie?t=${l.token}`;
const trActive = l => !l.revoked && l.validTo >= today();

function trPanel(w){
  if (!trOn() || !w || w.status==='anulowany') return '';
  const ls = S.trackLinks.filter(l => l.waybillId===w.id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const cur = ls.find(trActive);
  const range = l => l.validFrom===l.validTo ? fdate(l.validFrom) : `${fdate(l.validFrom)} – ${fdate(l.validTo)}`;
  const body = cur
    ? `<div class="tr-link"><input readonly value="${esc(trUrl(cur))}" aria-label="Link śledzenia" data-tr-sel>
        <button type="button" class="small primary" data-tr-copy="${esc(cur.id)}">${ic('copy')}Kopiuj</button>
        ${navigator.share ? `<button type="button" class="small" data-tr-share="${esc(cur.id)}">Udostępnij</button>` : ''}
        <a class="small btn ghost" href="${esc(trUrl(cur))}" target="_blank" rel="noopener">Podgląd</a></div>
      <p class="muted small">${plate((byId('vehicles', cur.vehicleId) || {}).plate || '?')} · ważny ${range(cur)}${cur.destName ? ` · cel: <b>${esc(cur.destName)}</b>` : ''}${cur.destLat==null ? ' · <span style="color:var(--warn)">bez celu na mapie – klient zobaczy tylko pozycję auta</span>' : ''}${cur.arrivedAt ? ' · <b>dojechało</b>' : ''}</p>
      <div class="row-act"><button type="button" class="small ghost danger" data-tr-off="${esc(cur.id)}">Wyłącz link</button></div>`
    : `<p class="muted small">Klient dostaje link do mapy z pozycją auta i przewidywaną godziną przyjazdu. Link działa tylko w dniu dostawy – bez numeru auta i nazwiska kierowcy.</p>
      <div class="row-act"><button type="button" class="small primary" data-tr-new="${esc(w.id)}">${ic('pin')}Utwórz link dla klienta</button></div>`;
  return `<div class="panel tr-panel"><div class="sec-head"><h3>Śledzenie dla klienta</h3></div>${body}</div>`;
}

/* cel dostawy: klient z Planera o tej nazwie (ma współrzędne), a jak nie ma – adres z listu przez wyszukiwarkę adresów */
function trClientFor(w){
  const n = s => String(s || '').toLowerCase().replace(/[^a-ząćęłńóśźż0-9]+/g, ' ').trim();
  const keys = [w.whName, w.rName].map(n).filter(Boolean);
  return (S.clients || []).filter(c => c.lat && c.lng).find(c => keys.some(k => n(c.name)===k || (k.length > 4 && n(c.name).includes(k)) || (n(c.name).length > 4 && k.includes(n(c.name)))));
}
async function trGeocode(q){
  try { const r = await fetch('https://photon.komoot.io/api/?limit=1&q=' + encodeURIComponent(q), {signal: AbortSignal.timeout(8000)});
    const f = ((await r.json()).features || [])[0]; return f ? {lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0]} : null; } catch(_){ return null; }
}

function openTrNew(wid){
  const w = byId('waybills', wid); if (!w) return;
  const vs = S.vehicles.filter(v => v.status!=='wycofany').sort((a, b) => a.plate.localeCompare(b.plate));
  const cl = (S.clients || []).filter(c => c.lat && c.lng).sort((a, b) => String(a.name).localeCompare(b.name, 'pl'));
  const match = trClientFor(w), from = w.departDate || w.date || today();
  const addr = (w.whAddress || w.rAddress || '').replace(/\n/g, ', ');
  editing = {col: 'tr-new', base: {}, special: async () => {
    const warn = $('#dlg-warn'), vid = $('#tr-veh').value, cid = $('#tr-dest').value, vf = $('#tr-from').value, vt = $('#tr-to').value;
    if (!vid){ warn.textContent = 'Wybierz auto, które wiezie towar.'; warn.hidden = false; return; }
    if (!vf || !vt || vt < vf){ warn.textContent = 'Sprawdź daty ważności linku.'; warn.hidden = false; return; }
    const btn = $('#dlg-save'); btn.disabled = true;
    try {
      let dest = {destName: w.whName || w.rName || '', destAddress: addr || null, destLat: null, destLng: null};
      if (cid && cid!=='addr'){ const c = byId('clients', cid); if (c) dest = {destName: c.name, destAddress: c.address || addr || null, destLat: Number(c.lat), destLng: Number(c.lng)}; }
      else if (cid==='addr' && addr){ const g = await trGeocode(addr); if (g){ dest.destLat = g.lat; dest.destLng = g.lng; } else toast('Nie znaleziono adresu na mapie – link pokaże tylko pozycję auta'); }
      await db.collection('trackLinks').doc().set({waybillId: w.id, vehicleId: vid, validFrom: vf, validTo: vt, ...dest});
      closeForm(); toast('Utworzono link śledzenia – skopiuj go i wyślij klientowi');
    } catch(err){ handleWriteErr(err); } finally { btn.disabled = false; }
  }};
  $('#dlg-title').textContent = 'Link śledzenia dla klienta';
  $('#dlg-body').innerHTML = `<div class="field"><label for="tr-veh">Auto *</label><select id="tr-veh"><option value="">— wybierz —</option>${vs.map(v => `<option value="${esc(v.id)}" ${v.id===w.vehicleId ? 'selected' : ''}>${esc(v.plate)} · ${esc([v.make, v.model].filter(Boolean).join(' '))}</option>`).join('')}</select></div>
    <div class="field"><label for="tr-dest">Cel dostawy</label><select id="tr-dest">
      ${addr ? `<option value="addr" ${match ? '' : 'selected'}>Adres z listu: ${esc(addr.slice(0, 60))}</option>` : ''}
      ${cl.map(c => `<option value="${esc(c.id)}" ${match && match.id===c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
      <option value="" ${!addr && !match ? 'selected' : ''}>Bez celu (tylko pozycja auta)</option></select></div>
    <div class="field"><label for="tr-from">Ważny od *</label><input id="tr-from" type="date" value="${esc(from)}"></div>
    <div class="field"><label for="tr-to">Ważny do *</label><input id="tr-to" type="date" value="${esc(addDays(from, 1))}"></div>
    <p class="muted small field full">Klient widzi pozycję auta i przewidywaną godzinę przyjazdu – bez numeru rejestracyjnego i kierowcy. Poza datami ważności link nic nie pokazuje.</p>
    <div class="warnline" id="dlg-warn" hidden></div>`;
  $('#dlg-save').textContent = 'Utwórz link'; $('#dlg-del').hidden = true; $('#scrim').hidden = false;
}

document.addEventListener('click', async e => {
  const n = e.target.closest('[data-tr-new]'); if (n){ e.preventDefault(); openTrNew(n.dataset.trNew); return; }
  const c = e.target.closest('[data-tr-copy]');
  if (c){ e.preventDefault(); const l = byId('trackLinks', c.dataset.trCopy); if (!l) return;
    try { await navigator.clipboard.writeText(trUrl(l)); toast('Skopiowano link'); } catch(_){ const i = document.querySelector('[data-tr-sel]'); if (i){ i.select(); toast('Zaznaczono link – skopiuj go'); } } return; }
  const sh = e.target.closest('[data-tr-share]');
  if (sh){ e.preventDefault(); const l = byId('trackLinks', sh.dataset.trShare); if (!l) return;
    try { await navigator.share({title: 'Śledzenie dostawy – Emage Group', text: 'Tu zobaczysz, gdzie jest nasze auto i kiedy dojedzie:', url: trUrl(l)}); } catch(_){} return; }
  const off = e.target.closest('[data-tr-off]');
  if (off){ e.preventDefault();
    if (off.dataset.armed!=='1'){ off.dataset.armed = '1'; off.textContent = 'Na pewno wyłączyć?'; return; }
    try { await db.collection('trackLinks').doc(off.dataset.trOff).update({revoked: true}); toast('Link wyłączony – klient już nic nie zobaczy'); } catch(err){ handleWriteErr(err); } return; }
  const sel = e.target.closest('[data-tr-sel]'); if (sel) sel.select();
});

/* ---------- kurs z Planera tras: linki dla klientów z odliczaniem przyjazdu ---------- */
function trPlanRuns(pid){
  const by = {}; S.trackLinks.filter(l => l.planId===pid && l.runId && trActive(l)).forEach(l => (by[l.runId] = by[l.runId] || []).push(l));
  return Object.values(by).map(xs => xs.sort((a, b) => a.stopSeq - b.stopSeq));
}
function trPlanVehicle(r){
  const b = r && r.routeId ? S.bookings.find(x => x.routeId===r.routeId && x.pickup && !x.returned) || S.bookings.find(x => x.routeId===r.routeId && x.from<=today() && x.to>=today()) : null;
  return b ? b.vehicleId : '';
}
function openTrPlan(pid, vidPre){
  const r = byId('routePlans', pid); if (!r) return;
  const runs = trPlanRuns(pid), st = mtStops(r).filter(s => !s.off).map(s => ({s, c: mtClient(s.clientId)}));
  const zt = (S.transportOrders || []).find(o => o.planId===pid);   // kurs ze zlecenia: jeden link dla klienta (do rozładunku)
  const ztLabels = zt ? (zt.stops || []).filter(x => x.lat != null && x.lng != null).map(x => x.type==='zaladunek' ? 'Załadunek' : 'Rozładunek') : [];
  const ok = st.filter(x => x.c && x.c.lat && x.c.lng), miss = st.filter(x => !(x.c && x.c.lat && x.c.lng));
  const vs = S.vehicles.filter(v => v.status!=='wycofany').sort((a, b) => a.plate.localeCompare(b.plate)), defV = vidPre || trPlanVehicle(r) || (((S.transportOrders || []).find(o => o.planId===pid) || {}).vehicleId) || '';
  const stopMin = Number(((r.calc || {}).stopMin)) || 30;
  const runHtml = xs => `<div class="tr-run"><div class="mt-row"><b>${plate((byId('vehicles', xs[0].vehicleId) || {}).plate || '?')}</b><span class="muted small">${fdate(xs[0].validFrom)} · postój ${xs[0].stopMin} min</span>
      <button type="button" class="small" data-tr-copyall="${esc(xs[0].runId)}">${ic('copy')}Kopiuj wszystkie</button><button type="button" class="small ghost danger" data-tr-runoff="${esc(xs[0].runId)}">Wyłącz linki</button></div>
    <ol class="tr-stops">${xs.filter(l => !l.isWaypoint).map(l => `<li><span><b>${xs.some(x => x.isWaypoint) ? `Link dla klienta – cały przebieg (${xs.length} ${isPlural(xs.length, 'punkt', 'punkty', 'punktów')}), do: ` : ''}${esc(l.destName || '')}</b>${l.arrivedAt ? ' <span class="pill ok">dojechało</span>' : l.etaMin!=null ? ` <span class="muted small">ok. ${new Date(Date.now() + l.etaMin * 60000).toLocaleTimeString('pl-PL', {hour: '2-digit', minute: '2-digit'})}</span>` : ''}</span>
      <span class="tr-acts"><button type="button" class="small primary" data-tr-copy="${esc(l.id)}">Kopiuj link</button>${navigator.share ? `<button type="button" class="small" data-tr-share="${esc(l.id)}">Udostępnij</button>` : ''}<a class="small" href="${esc(trUrl(l))}" target="_blank" rel="noopener">Podgląd</a></span></li>`).join('')}</ol></div>`;
  editing = {col: 'tr-plan', base: {}, special: async () => {
    const w = $('#dlg-warn'), warn = t => { w.textContent = t; w.hidden = false; };
    const vid = $('#trp-veh').value, date = $('#trp-date').value, sm = Math.max(0, Math.round(Number($('#trp-min').value) || 0));
    if (!vid) return warn('Wybierz auto, które jedzie tą trasą.'); if (!date) return warn('Podaj dzień.'); if (!ok.length) return warn('Żaden przystanek nie ma punktu na mapie.');
    const btn = $('#dlg-save'); btn.disabled = true;
    try {
      const runId = newId(), start = date===today() ? new Date().toISOString() : new Date(date + 'T00:00:00').toISOString();
      await dbInsertMany('trackLinks', ok.map((x, i) => ({planId: pid, runId, stopSeq: i + 1, stopMin: sm, runStart: start, vehicleId: vid, validFrom: date, validTo: date,
        destName: x.c.name, destAddress: x.c.address || null, destLat: Number(x.c.lat), destLng: Number(x.c.lng),
        ...(zt ? {isWaypoint: i < ok.length - 1, stopLabel: ztLabels[i] || null} : {})})));
      toast(zt ? 'Utworzono link dla klienta – jeden na całe zlecenie' : `Utworzono ${ok.length} ${isPlural(ok.length, 'link', 'linki', 'linków')} – wyślij je klientom`); openTrPlan(pid, vid);
    } catch(err){ handleWriteErr(err); } finally { btn.disabled = false; }
  }};
  $('#dialog').classList.add('dlg-wide');
  $('#dlg-title').textContent = `Śledzenie dla klientów – ${r.name || 'trasa'}`;
  $('#dlg-body').innerHTML = `${runs.length ? `<div class="field full"><span class="label">Aktywne linki</span>${runs.map(runHtml).join('')}</div><p class="field full muted small">Możesz też utworzyć nowy kurs poniżej (np. inne auto albo inny dzień).</p>` : ''}
    <div class="field"><label for="trp-veh">Auto *</label><select id="trp-veh"><option value="">— wybierz —</option>${vs.map(v => `<option value="${esc(v.id)}" ${v.id===defV ? 'selected' : ''}>${esc(v.plate)} · ${esc([v.make, v.model].filter(Boolean).join(' '))}</option>`).join('')}</select></div>
    <div class="field"><label for="trp-date">Dzień *</label><input id="trp-date" type="date" value="${today()}"></div>
    <div class="field"><label for="trp-min">Postój u klienta (min)</label><input id="trp-min" type="number" inputmode="numeric" min="0" step="5" value="${stopMin}"></div>
    <div class="field full"><span class="label">${zt ? 'Przebieg zlecenia' : 'Przystanki w kolejności z planu'} (${ok.length})</span><ol class="tr-stops">${ok.map((x, i) => `<li>${zt && ztLabels[i] ? `<span class="muted small">${ztLabels[i]}:</span> ` : ''}<b>${esc(x.c.name)}</b>${x.c.address ? ` <span class="muted small">${esc(x.c.address)}</span>` : ''}</li>`).join('')}</ol>
      ${miss.length ? `<p class="small" style="color:var(--warn)">Bez punktu na mapie (pominięte): ${esc(miss.map(x => x.c ? x.c.name : '?').join(', '))}</p>` : ''}</div>
    ${zt ? `<p class="small field full"><b>Zlecenie ${esc(zt.no || '')}: jeden link dla klienta.</b> Klient widzi cały przebieg (załadunek → rozładunek), które punkty auto już zaliczyło i przewidywaną godzinę rozładunku.</p>` : ''}
    <p class="muted small field full" ${zt ? 'hidden' : ''}>Każdy klient dostaje swój link: mapa z autem i przewidywany przyjazd liczony od aktualnej pozycji przez przystanki przed nim (z postojem). Przystanki, przy których auto już było, aplikacja pomija. Link działa tylko w wybranym dniu – bez numeru auta i kierowcy.</p>
    <div class="warnline" id="dlg-warn" hidden></div>`;
  $('#dlg-save').textContent = zt ? (runs.length ? 'Utwórz nowy link' : 'Utwórz link dla klienta') : runs.length ? 'Utwórz nowy kurs' : 'Utwórz linki'; $('#dlg-del').hidden = true; $('#scrim').hidden = false;
}
document.addEventListener('click', async e => {
  const p = e.target.closest('[data-tr-plan]'); if (p){ e.preventDefault(); openTrPlan(p.dataset.trPlan); return; }
  const ca = e.target.closest('[data-tr-copyall]');
  if (ca){ e.preventDefault(); const xs = S.trackLinks.filter(l => l.runId===ca.dataset.trCopyall && !l.revoked && !l.isWaypoint).sort((a, b) => a.stopSeq - b.stopSeq);
    const t = xs.map(l => `${l.destName}: ${trUrl(l)}`).join('\n');
    try { await navigator.clipboard.writeText(t); toast(`Skopiowano ${xs.length} ${isPlural(xs.length, 'link', 'linki', 'linków')} z nazwami klientów`); } catch(_){ toast('Nie udało się skopiować'); } return; }
  const ro = e.target.closest('[data-tr-runoff]');
  if (ro){ e.preventDefault(); if (ro.dataset.armed!=='1'){ ro.dataset.armed = '1'; ro.textContent = 'Na pewno wyłączyć?'; return; }
    const ids = S.trackLinks.filter(l => l.runId===ro.dataset.trRunoff).map(l => l.id);
    try { await dbBulkUpdate('trackLinks', ids, {revoked: true}); toast('Linki wyłączone – klienci już nic nie zobaczą'); const pid = (S.trackLinks.find(l => l.runId===ro.dataset.trRunoff) || {}).planId; if (pid) openTrPlan(pid); } catch(err){ handleWriteErr(err); } }
});
