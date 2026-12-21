/* Emage FLEET — mechanik: zgłasza wykonanie terminu (olej, rozrząd, przegląd gwarancyjny) albo naprawę usterki;
   kierownik floty potwierdza (dopiero wtedy przestawia się termin / zamyka usterka) albo odrzuca. Tabela mech_reports (migracja 082). */
'use strict';
const mechOn = () => optOn('mechReports');
const mechPendingOf = (kind, refId) => S.mechReports.find(r => r.kind===kind && r.refId===refId && r.status==='czeka');
const mechPendingAll = () => S.mechReports.filter(r => r.status==='czeka').sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

/* przycisk przy terminie / usterce – tylko dla mechanika */
function mechBtn(kind, refId){
  if (!P().mechanic || !mechOn()) return '';
  const p = mechPendingOf(kind, refId);
  if (p) return `<span class="pill warn" title="Zgłoszone ${fdate(p.doneDate)}${p.km ? ' · ' + km(p.km) : ''}">Czeka na kierownika</span>`;
  return `<button type="button" class="small primary" data-mech-rep="${esc(kind + ':' + refId)}">${ic('check')}${kind==='termin' ? 'Wykonane' : 'Naprawione'}</button>`;
}

/* GPS / ostatni przebieg auta – podpowiedź do formularza */
function mechKm(vid){
  const g = typeof hoGpsEst==='function' ? hoGpsEst(vid) : null;
  const v = byId('vehicles', vid);
  return g || (v && v.km ? Math.round(Number(v.km)) : '');
}

function openMechReport(kind, refId){
  const ref = byId(kind==='termin' ? 'deadlines' : 'issues', refId); if (!ref) return;
  const vid = ref.vehicleId, v = byId('vehicles', vid) || {};
  const title = kind==='termin' ? ref.type : ref.title;
  editing = {col: 'mech-rep', base: {}, special: async () => {
    const w = $('#dlg-warn'), date = $('#mr-date').value, kmV = Number(String($('#mr-km').value).replace(/\s/g, '')) || null, note = $('#mr-note').value.trim();
    if (!date){ w.textContent = 'Podaj datę wykonania.'; w.hidden = false; return; }
    if (kind==='termin' && isKmDl(ref) && !kmV){ w.textContent = 'Wpisz przebieg przy wymianie – od niego liczy się kolejny termin.'; w.hidden = false; $('#mr-km').focus(); return; }
    const btn = $('#dlg-save'); btn.disabled = true;
    try {
      const used = typeof partsReadUsed==='function' ? partsReadUsed() : [];
      if (used.length && typeof partsUsedCheck==='function' && !partsUsedCheck(used, w)){ btn.disabled = false; return; }
      await db.collection('mechReports').doc().set({kind, refId, vehicleId: vid, title: String(title || '').slice(0, 200), doneDate: date, km: kmV, note: note || null, status: 'czeka', ...(used.length ? {parts: used} : {})});
      closeForm(); toast('Wysłano do potwierdzenia przez kierownika floty');
    } catch(err){ handleWriteErr(err); } finally { btn.disabled = false; }
  }};
  $('#dlg-title').textContent = kind==='termin' ? 'Zgłoś wykonanie' : 'Zgłoś naprawę';
  $('#dlg-body').innerHTML = `<p class="field full">${plate(v.plate || '?')} <b>${esc(title || '')}</b></p>
    <div class="field"><label for="mr-date">Kiedy wykonano *</label><input id="mr-date" type="date" value="${today()}" max="${today()}"></div>
    <div class="field"><label for="mr-km">Przebieg (km)${kind==='termin' && isKmDl(ref) ? ' *' : ''}</label><input id="mr-km" type="number" inputmode="numeric" value="${esc(mechKm(vid))}"></div>
    <div class="field full"><label for="mr-note">Co zrobiono</label><textarea id="mr-note" placeholder="np. olej 5W30 + filtr oleju i powietrza"></textarea></div>
    ${typeof partsPicker==='function' ? partsPicker(vid) : ''}
    <p class="muted small field full">Termin przestawi się (a usterka zamknie), gdy kierownik floty potwierdzi.</p>
    <div class="warnline" id="dlg-warn" hidden></div>`;
  $('#dlg-save').textContent = 'Wyślij do potwierdzenia'; $('#dlg-del').hidden = true; $('#scrim').hidden = false;
}

/* kierownik floty: lista do potwierdzenia (Serwis → Terminy, Zgłoszenia, Pulpit) */
function mechPanel(kind){
  if (!P().manage || !mechOn()) return '';
  const xs = mechPendingAll().filter(r => !kind || r.kind===kind); if (!xs.length) return '';
  return `<div class="panel mech-panel"><div class="sec-head"><h3>Do potwierdzenia od mechanika</h3><span class="count bad">${xs.length}</span></div>
    ${xs.map(r => `<div class="mini mech-row">${vPlate(r.vehicleId)}<span><b>${esc(r.title || (r.kind==='termin' ? 'Termin' : 'Usterka'))}</b>
      <span class="sub">${r.kind==='termin' ? 'wykonane' : 'naprawione'} ${fdate(r.doneDate)}${r.km ? ' · ' + km(r.km) : ''} · ${esc(r.createdBy ? pName(r.createdBy) : 'mechanik')}${r.note ? ' · ' + esc(r.note) : ''}${r.parts && r.parts.length && typeof partsUsedTxt==='function' ? `<br>Części: <b>${esc(partsUsedTxt(r.parts))}</b> – zejdą ze stanu po potwierdzeniu${typeof partsSwapSel==='function' ? partsSwapSel(r) : ''}` : ''}</span></span>
      <span class="mech-act"><button type="button" class="small ghost" data-mech-no="${esc(r.id)}">Odrzuć</button><button type="button" class="small primary" data-mech-ok="${esc(r.id)}">${ic('check')}Potwierdź</button></span></div>`).join('')}</div>`;
}
/* mechanik: jego ostatnie zgłoszenia i decyzje */
function mechMine(){
  if (!P().mechanic || !mechOn()) return '';
  const xs = S.mechReports.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 8); if (!xs.length) return '';
  const st = {czeka: ['warn', 'czeka'], zatwierdzone: ['ok', 'potwierdzone'], odrzucone: ['bad', 'odrzucone']};
  return `<details class="panel fold"><summary class="sec-head"><h3>Moje zgłoszenia</h3><span class="count">${xs.length}</span></summary><div class="dl">
    ${xs.map(r => `<div class="mini">${vPlate(r.vehicleId)}<span><b>${esc(r.title || '')}</b><span class="sub">${fdate(r.doneDate)}${r.km ? ' · ' + km(r.km) : ''}${r.decisionNote ? ' · ' + esc(r.decisionNote) : ''}</span></span>
      <span class="pill ${st[r.status][0]}">${st[r.status][1]}</span>${r.status==='czeka' ? `<button type="button" class="small ghost" data-mech-del="${esc(r.id)}">Wycofaj</button>` : ''}</div>`).join('')}</div></details>`;
}

async function mechDecide(id, ok, note){
  await db.collection('mechReports').doc(id).update({status: ok ? 'zatwierdzone' : 'odrzucone', decidedBy: myId, decidedAt: new Date().toISOString(), decisionNote: note || null});
  if (ok && typeof partsOn==='function' && partsOn()){ await refresh('partMoves'); await refresh('parts'); }   // zużycie części dopisuje baza (migracja 084)
}
async function mechApprove(id){
  const r = byId('mechReports', id); if (!r) return;
  if (r.kind==='usterka'){
    const i = byId('issues', r.refId);
    try {
      if (i && i.status!=='naprawione'){
        const note = [i.repairNote, `Mechanik ${fdate(r.doneDate)}${r.km ? ', ' + km(r.km) : ''}${r.note ? ': ' + r.note : ''}`].filter(Boolean).join(' · ').slice(0, 500);
        await db.collection('issues').doc(i.id).update({status: 'naprawione', resolvedAt: r.doneDate, repairNote: note, updatedAt: new Date().toISOString(), ...(myId ? {updatedBy: myId} : {})});
      }
      await mechDecide(id, true); toast('Potwierdzono – usterka zamknięta');
    } catch(err){ handleWriteErr(err); }
    return;
  }
  const d = byId('deadlines', r.refId);
  if (!d){ try { await mechDecide(id, true, 'termin już nie istnieje'); } catch(err){ handleWriteErr(err); } return; }
  if (d.type==='Przegląd gwarancyjny' || d.type==='Koniec gwarancji'){   // osobny formularz gwarancji – potwierdzamy i otwieramy go
    try { await mechDecide(id, true); } catch(err){ return handleWriteErr(err); }
    renew(d.id);
    setTimeout(() => { const wd = $('#wd-d'), wk = $('#wd-k'); if (wd) wd.value = r.doneDate; if (wk && r.km){ wk.value = r.km; wk.dispatchEvent(new Event('input', {bubbles: true})); } }, 60);
    return;
  }
  renew(d.id);   // zwykły formularz „Wykonane” – z datą i przebiegiem od mechanika; po zapisie zgłoszenie się potwierdza
  if (editing && editing.renew) editing.renew.mechReport = id;
  setTimeout(() => {
    const dd = $('#f-deadlines-lastDoneDate'), dk = $('#f-deadlines-lastDoneKm');
    if (dd) dd.value = r.doneDate; if (dk && r.km) dk.value = r.km;
    if (typeof dlDoneUi==='function') dlDoneUi();
    $('#dlg-title').textContent = 'Potwierdź wykonanie (zgłosił mechanik)';
  }, 60);
}

document.addEventListener('click', async e => {
  const a = e.target.closest('[data-mech-rep]');
  if (a){ e.preventDefault(); e.stopPropagation(); const [k, id] = a.dataset.mechRep.split(':'); openMechReport(k, id); return; }
  const ok = e.target.closest('[data-mech-ok]');
  if (ok){ e.preventDefault(); e.stopPropagation(); mechApprove(ok.dataset.mechOk); return; }
  const no = e.target.closest('[data-mech-no]');
  if (no){ e.preventDefault(); e.stopPropagation();
    if (no.dataset.armed!=='1'){ no.dataset.armed = '1'; no.textContent = 'Na pewno odrzucić?'; no.classList.add('danger'); return; }
    try { await mechDecide(no.dataset.mechNo, false); toast('Odrzucono zgłoszenie mechanika'); } catch(err){ handleWriteErr(err); } return; }
  const del = e.target.closest('[data-mech-del]');
  if (del){ e.preventDefault(); e.stopPropagation(); try { await db.collection('mechReports').doc(del.dataset.mechDel).delete(); toast('Wycofano zgłoszenie'); } catch(err){ handleWriteErr(err); } }
});
