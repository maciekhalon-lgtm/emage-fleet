/* Emage FLEET — Zwroty: kierowca skanuje kody zwrotów (aparat, zdjęcie, czytnik / ręcznie), każdy skan osobno
   z datą i godziną; zdaje zwroty na magazyn główny. Kierownik floty: lista wszystkich zwrotów, Excel,
   dołączenie zdanych zwrotów do listu przewozowego i wydruk specyfikacji zwrotów. Tabela return_scans (migracja 073). */
'use strict';
const zwOn = () => optOn('returns');
const zwMyOpen = () => (S.returns || []).filter(r => r.driverId===myDriverId() && r.status==='u_kierowcy').length;
const ZW_SRC = {kamera: 'aparat', zdjecie: 'zdjęcie', reka: 'ręcznie'};
let zwSel = new Set(), zwPending = null;   // zaznaczone w „Zwroty” / czekające na nowy list
let zwHandArm = 0, zwDomArm = 0, zwDomEdit = null, zwWbCancelArm = null, zwLast = null, zwF = {from: '', to: '', drv: '', st: ''}, zwPick = new Set(), zwPickOpen = false;
const zwTs = ts => { const d = new Date(ts); return {day: d.toLocaleDateString('sv-SE', {timeZone: 'Europe/Warsaw'}), time: d.toLocaleTimeString('pl-PL', {timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit', second: '2-digit'})}; };
const zwWhen = ts => { const x = zwTs(ts); return `${fdate(x.day)} ${x.time}`; };
const zwDrvName = id => { const d = id && byId('drivers', id); return d ? d.name : '—'; };
const zwPlate = id => { const v = id && byId('vehicles', id); return v ? v.plate : ''; };
const zwSort = xs => xs.slice().sort((a, b) => String(b.scannedAt).localeCompare(String(a.scannedAt)));
const zwStatus = r => r.waybillId ? 'lista' : r.status==='zdany' ? 'zdany' : r.status==='dom' ? 'dom' : 'u_kierowcy';
function zwStatusPill(r){
  if (r.waybillId){ const w = byId('waybills', r.waybillId); return `<span class="pill ok">list ${w ? esc(wbNo(w)) : ''}</span>`; }
  if (r.status==='zdany') return `<span class="pill info" title="Zdany na magazyn ${r.handedAt ? esc(zwWhen(r.handedAt)) : ''}">na magazynie</span>`;
  if (r.status==='dom') return `<span class="pill" title="Zdany na Magazyn DOM kierowcy ${r.handedAt ? esc(zwWhen(r.handedAt)) : ''}">Magazyn DOM</span>`;
  return '<span class="pill warn">u kierowcy</span>';
}

/* ---------- klient zwrotu: wybór, wpis ręczny, podpowiedź z lokalizacji telefonu ---------- */
let zwCl = null, zwGeo = {state: '', at: 0, near: null, dist: null};   // zwCl = {id, name, gps}
try { const x = JSON.parse(localStorage.getItem('zw-klient') || 'null'); if (x && x.name) zwCl = {id: x.id || null, name: x.name}; } catch(_){}
const zwClSave = () => { try { localStorage.setItem('zw-klient', JSON.stringify(zwCl ? {id: zwCl.id, name: zwCl.name} : null)); } catch(_){} };
const zwClName = r => r.clientName || (r.clientId && byId('clients', r.clientId) ? byId('clients', r.clientId).name : '');
function zwClientList(){   // klienci z dzisiejszej trasy kierowcy na górze, potem wszyscy
  const act = typeof myActive==='function' ? myActive() : null, rid = act && act.routeId, seen = new Set(), out = [];
  const add = (id, name, tag) => { const k = String(name || '').trim(); if (!k || seen.has(k.toLowerCase())) return; seen.add(k.toLowerCase()); out.push({id: id || null, name: k, tag}); };
  if (rid) (S.routeStops || []).filter(x => x.routeId===rid).sort((a, b) => (a.pos || 0) - (b.pos || 0)).forEach(x => { const c = x.clientId && byId('clients', x.clientId); add(c ? c.id : null, c ? c.name : x.client, 'trasa'); });
  (S.clients || []).slice().sort((a, b) => String(a.name).localeCompare(b.name, 'pl')).forEach(c => add(c.id, c.name, ''));
  return out;
}
function zwMatchClient(name){ const k = String(name || '').trim().toLowerCase(); if (!k) return null;
  const c = zwClientList().find(x => x.name.toLowerCase()===k); return c ? {id: c.id, name: c.name} : {id: null, name: String(name).trim().slice(0, 120)}; }
function zwLocate(auto){   // najbliższy klient z bazy (z punktem na mapie) w promieniu 500 m od telefonu
  if (!navigator.geolocation){ if (!auto) toast('Lokalizacja niedostępna w tej przeglądarce'); return; }
  zwGeo = {...zwGeo, state: 'szukam'}; if (!auto) render();
  navigator.geolocation.getCurrentPosition(p => {
    const me_ = {lat: p.coords.latitude, lng: p.coords.longitude}, R_ = 6371, rad = x => x * Math.PI / 180;
    const d = c => { const dl = rad(c.lat - me_.lat), dg = rad(c.lng - me_.lng), a = Math.sin(dl / 2) ** 2 + Math.cos(rad(me_.lat)) * Math.cos(rad(c.lat)) * Math.sin(dg / 2) ** 2; return 2 * R_ * Math.asin(Math.sqrt(a)); };
    const best = (S.clients || []).filter(c => c.lat!=null && c.lng!=null).map(c => ({c, km: d(c)})).sort((a, b) => a.km - b.km)[0];
    zwGeo = {state: 'ok', at: Date.now(), near: best && best.km <= 0.5 ? best.c : null, dist: best ? best.km : null};
    if (zwGeo.near && (!zwCl || zwCl.gps || auto)) { zwCl = {id: zwGeo.near.id, name: zwGeo.near.name, gps: true}; zwClSave(); }
    render();
  }, () => { zwGeo = {...zwGeo, state: 'brak'}; if (!auto) toast('Brak dostępu do lokalizacji – wybierz klienta z listy'); render(); }, {enableHighAccuracy: true, timeout: 12000, maximumAge: 60000});
}
function zwClientBox(){
  const list = zwClientList(), g = zwGeo;
  const hint = g.state==='szukam' ? 'Szukam klienta po lokalizacji…'
    : zwCl && zwCl.gps ? `Podpowiedź z lokalizacji: jesteś u tego klienta${g.dist!=null ? ` (${Math.round(g.dist * 1000)} m)` : ''}.`
    : g.state==='ok' && !g.near ? 'W pobliżu nie ma klienta z bazy – wybierz z listy albo wpisz nazwę.' : '';
  return `<div class="zw-client"><label for="zw-cl">Klient (zwroty od)</label>
    <div class="zw-row"><input id="zw-cl" list="zw-cl-list" data-zw-cl value="${esc(zwCl ? zwCl.name : '')}" placeholder="Wybierz albo wpisz nazwę klienta" autocomplete="off">
      <button type="button" class="btn ghost zw-geo" data-zw-geo title="Znajdź klienta po lokalizacji telefonu" aria-label="Znajdź klienta po lokalizacji">${ic('pin')}</button>
      ${zwCl ? `<button type="button" class="btn ghost zw-geo" data-zw-clx title="Bez klienta" aria-label="Wyczyść klienta">${ic('x')}</button>` : ''}</div>
    <datalist id="zw-cl-list">${list.map(c => `<option value="${esc(c.name)}">${c.tag==='trasa' ? 'z Twojej trasy' : ''}</option>`).join('')}</datalist>
    ${hint ? `<span class="zw-hint">${esc(hint)}</span>` : ''}</div>`;
}

/* ---------- dodawanie skanu ---------- */
let zwLastCode = '', zwLastAt = 0, zwAc = null;
function zwBeep(ok = true){
  try { zwAc = zwAc || new (window.AudioContext || window.webkitAudioContext)(); const o = zwAc.createOscillator(), g = zwAc.createGain();
    o.frequency.value = ok ? 1250 : 380; g.gain.value = .08; o.connect(g); g.connect(zwAc.destination); o.start(); o.stop(zwAc.currentTime + (ok ? .09 : .25)); } catch(_){}
  try { navigator.vibrate && navigator.vibrate(ok ? 60 : [80, 60, 80]); } catch(_){}
}
async function zwAdd(raw, src){
  const code = String(raw || '').trim().slice(0, 200); if (!code) return false;
  if (src==='kamera' && code===zwLastCode && Date.now() - zwLastAt < (zwLast && zwLast.blocked && zwLast.code===code ? 8000 : 2500)) return false;   // ten sam kod wciąż w kadrze
  zwLastCode = code; zwLastAt = Date.now();
  const drv = myDriverId(); if (!drv){ toast('Twoje konto nie jest połączone z kierowcą – poproś kierownika floty.'); return false; }
  const act = typeof myActive==='function' ? myActive() : null;
  let dup = (S.returns || []).some(r => r.code===code);
  if (!dup){ try { const {data} = await sb.rpc('return_code_seen', {p_code: code}); dup = Number(data) > 0; } catch(_){} }   // skan u innego kierowcy (migracja 077)
  if (dup) return zwRejectDup(code);   // jeden zwrot = jeden skan (baza też tego pilnuje – migracja 080)
  try {
    await db.collection('returns').doc().set({code, scannedAt: new Date().toISOString(), driverId: drv, vehicleId: act ? act.vehicleId : null, bookingId: act ? act.id : null, src, note: '', status: 'u_kierowcy', handedAt: null, waybillId: null, clientId: zwCl ? zwCl.id : null, clientName: zwCl ? zwCl.name : null});
    zwLast = {code, at: Date.now(), cl: zwCl ? zwCl.name : ''}; zwBeep(true);
    zwCamMsg();
    if (!$('#zw-cam')) render();
    return true;
  } catch(e){ if (/już zeskanowany/i.test(String(e && e.message))) return zwRejectDup(code); handleWriteErr(e); zwBeep(false); return false; }
}
function zwRejectDup(code){
  zwLast = {code, at: Date.now(), blocked: true}; zwBeep(false); zwCamMsg();
  toast(`Zwrot ${code} był już zeskanowany – nie dodano drugi raz`);
  if (!$('#zw-cam')) render();
  return false;
}

/* ---------- aparat (pełny ekran, poza widokiem – odświeżanie listy nie przerywa skanowania) ---------- */
let zwReader = null, zwStream = null, zwTorch = false, zwLib = null;
function zwLoadLib(){
  if (window.ZXing) return Promise.resolve();
  if (zwLib) return zwLib;
  zwLib = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js'; s.onload = ok; s.onerror = () => { zwLib = null; no(new Error('lib')); }; document.head.appendChild(s); });
  return zwLib;
}
function zwCamMsg(){
  const el = $('#zw-cam-last'); if (!el) return;
  const n = (S.returns || []).filter(r => r.status==='u_kierowcy' && r.driverId===myDriverId()).length;
  el.innerHTML = zwLast ? `<b>${esc(zwLast.code)}</b>${zwLast.cl ? `<span>klient: ${esc(zwLast.cl)}</span>` : ''}${zwLast.blocked ? '<span class="pill bad">już zeskanowany – nie dodano</span>' : ''}<span>do zdania: ${n}</span>` : `<span>Nakieruj kod w ramkę${zwCl ? ` · klient: ${esc(zwCl.name)}` : ''}</span>`;
  const box = $('#zw-cam'); if (box && zwLast && Date.now() - zwLast.at < 600){ const c = zwLast.blocked ? 'miss' : 'hit'; box.classList.add(c); setTimeout(() => box.classList.remove(c), 600); }
}
function zwCamStop(){
  if (zwReader){ try { zwReader.reset(); } catch(_){} zwReader = null; }
  zwStream = null; zwTorch = false; const el = $('#zw-cam'); if (el) el.remove(); document.documentElement.classList.remove('zw-cam-open'); render();
}
async function zwCamStart(){
  if (!navigator.mediaDevices || !window.isSecureContext){ toast('Aparat niedostępny w tej przeglądarce – użyj „Zdjęcie kodu”.'); return; }
  const box = document.createElement('div'); box.id = 'zw-cam'; box.className = 'zw-cam';
  box.innerHTML = `<video playsinline muted autoplay></video><div class="zw-aim"></div>
    <div class="zw-cam-top"><button type="button" class="zw-cam-btn" data-zw-torch hidden>Latarka</button><button type="button" class="zw-cam-btn" data-zw-camstop>Zakończ</button></div>
    <div class="zw-cam-last" id="zw-cam-last"><span>Wczytywanie aparatu…</span></div>`;
  document.body.appendChild(box); document.documentElement.classList.add('zw-cam-open');
  try { await zwLoadLib(); } catch(_){ zwCamStop(); toast('Nie udało się wczytać skanera – sprawdź internet albo użyj „Zdjęcie kodu”.'); return; }
  const v = box.querySelector('video');
  try {
    zwReader = new ZXing.BrowserMultiFormatReader(null, 150);
    await zwReader.decodeFromConstraints({video: {facingMode: {ideal: 'environment'}, width: {ideal: 1280}, height: {ideal: 720}}}, v, res => { if (res) zwAdd(res.getText(), 'kamera'); });
    zwStream = v.srcObject; zwLast = null; zwCamMsg();
    try { const tr = zwStream && zwStream.getVideoTracks()[0], cap = tr && tr.getCapabilities && tr.getCapabilities(); if (cap && cap.torch) box.querySelector('[data-zw-torch]').hidden = false; } catch(_){}
  } catch(err){ zwCamStop(); toast(err && err.name==='NotAllowedError' ? 'Brak zgody na aparat – zezwól na dostęp do aparatu w ustawieniach przeglądarki.' : 'Nie udało się włączyć aparatu.'); }
}
document.addEventListener('visibilitychange', () => { if (document.hidden && zwReader) zwCamStop(); });
async function zwPhoto(file){
  toast('Odczytuję kod ze zdjęcia…');
  let codes = [];
  try {
    const bmp = await createImageBitmap(file), sc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    if ('BarcodeDetector' in window){ try { codes = (await new BarcodeDetector().detect(bmp)).map(x => x.rawValue); } catch(_){} }
    if (!codes.length){ await zwLoadLib();
      const url = await new Promise(r => c.toBlob(b => r(URL.createObjectURL(b)), 'image/jpeg', .92));
      try { const h = new Map(); h.set(ZXing.DecodeHintType.TRY_HARDER, true); const res = await new ZXing.BrowserMultiFormatReader(h).decodeFromImageUrl(url); codes = [res.getText()]; } catch(_){} finally { URL.revokeObjectURL(url); } }
  } catch(_){}
  if (!codes.length){ zwBeep(false); toast('Nie znaleziono kodu na zdjęciu. Zrób ostre zdjęcie z bliska, kod na środku.'); return; }
  for (const c of [...new Set(codes)]) await zwAdd(c, 'zdjecie');
  toast(codes.length > 1 ? `Dodano ${codes.length} kody ze zdjęcia` : 'Dodano kod ze zdjęcia');
}

/* ---------- kierowca: Skanuj zwroty ---------- */
function viewMyReturns(){
  if (zwOn() && Date.now() - zwGeo.at > 120000 && zwGeo.state!=='szukam' && zwGeo.state!=='brak' && (S.clients || []).some(c => c.lat!=null)) setTimeout(() => zwLocate(true), 0);
  const back = `<a class="ghost btn small" href="#moje">${ic('back')}Wróć</a>`;
  if (!zwOn()) return `<div class="section driver"><div class="bar"><h2>Zwroty</h2><div class="tools">${back}</div></div>${loadingOr('returns', `<div class="panel empty"><p>Skanowanie zwrotów nie jest jeszcze włączone.</p></div>`)}</div>`;
  const me_ = myDriverId(), mine = zwSort((S.returns || []).filter(r => r.driverId===me_)), open = mine.filter(r => r.status==='u_kierowcy');
  const codeCount = new Map(); (S.returns || []).forEach(r => codeCount.set(r.code, (codeCount.get(r.code) || 0) + 1));
  const armed = Date.now() - zwHandArm < 5000;
  const row = r => { const v = zwPlate(r.vehicleId);
    return `<li class="zw-item${zwLast && zwLast.code===r.code && Date.now() - zwLast.at < 3000 ? ' flash' : ''}"><div><b class="zw-code">${esc(r.code)}</b>${codeCount.get(r.code) > 1 ? ' <span class="pill warn" title="Ten sam kod zeskanowano więcej niż raz">powtórzony</span>' : ''}
      <span class="muted small">${zwClName(r) ? `<b>${esc(zwClName(r))}</b> · ` : ''}${esc(zwWhen(r.scannedAt))}${v ? ' · ' + esc(v) : ''}${r.src ? ' · ' + esc(ZW_SRC[r.src] || r.src) : ''}</span></div>
      <button type="button" class="ghost small zw-del" data-zw-del="${esc(r.id)}" aria-label="Usuń skan ${esc(r.code)}">${ic('x')}</button></li>`; };
  const home = zwHomeOn(), domArmed = Date.now() - zwDomArm < 5000;
  const handed = mine.filter(r => r.status==='zdany'), byDay = new Map();
  handed.forEach(r => { const k = zwTs(r.handedAt || r.scannedAt).day; byDay.set(k, (byDay.get(k) || 0) + 1); });
  return `<div class="section driver zw">
    <div class="bar"><h2>Skanuj zwroty</h2><div class="tools">${back}</div></div>
    <section class="zw-scan">
      ${zwClientBox()}
      <button type="button" class="d-main zw-cambtn" data-zw-cam>${ic('scan')}Skanuj aparatem</button>
      <div class="zw-row"><label class="btn ghost zw-photo">${ic('camera')}Zdjęcie kodu<input type="file" accept="image/*" capture="environment" data-zw-photo hidden></label></div>
      <form class="zw-form" data-zw-form autocomplete="off"><label for="zw-code">Albo wpisz kod / zeskanuj czytnikiem i Enter</label>
        <div class="zw-row"><input id="zw-code" inputmode="text" enterkeyhint="done" placeholder="np. 5901234123457"><button class="primary" type="submit">Dodaj</button></div></form>
      ${zwLast && Date.now() - zwLast.at < 8000 ? `<p class="zw-lastmsg">${zwLast.blocked ? `<span class="neg">Już zeskanowany – nie dodano:</span> <b>${esc(zwLast.code)}</b>` : `Dodano: <b>${esc(zwLast.code)}</b>`}</p>` : ''}
    </section>
    <section class="panel d-card"><div class="sec-head"><h3>Do zdania na magazyn <span class="muted">(${open.length})</span></h3></div><div class="zw-body">
      ${open.length ? `<ul class="zw-list">${open.map(row).join('')}</ul>
        <button type="button" class="d-main ${armed ? 'warn' : ''}" data-zw-hand>${ic('check')}${armed ? `Na pewno? Zdaję ${open.length} ${isPlural(open.length, 'zwrot', 'zwroty', 'zwrotów')}` : `Zdaj zwroty na magazyn główny (${open.length})`}</button>
        ${home ? `<button type="button" class="d-main ghost ${domArmed ? 'warn' : ''}" data-zw-hand="dom">${ic('check')}${domArmed ? `Na pewno? Zdaję ${open.length} na Magazyn DOM` : `Zdaj na Magazyn DOM (${open.length})`}</button>` : ''}
        <p class="muted small">Zdaj, gdy oddasz zwroty na magazynie głównym${home ? ' albo odłożysz je na swój Magazyn DOM (list z nich wystawisz w „Utwórz list przewozowy”)' : ''}. Po zdaniu nie można ich już usunąć.</p>`
      : `<p class="muted">Nie masz zwrotów do zdania. Zeskanuj pierwszy kod powyżej.</p>`}</div></section>
    ${byDay.size ? `<details class="panel d-card zw-hist"><summary>Zdane wcześniej</summary><ul class="zw-body">${[...byDay].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 30).map(([d, n]) => `<li><span>${fdate(d)}</span><b>${n}</b></li>`).join('')}</ul></details>` : ''}
  </div>`;
}

/* ---------- kierownik: Zwroty ---------- */
function zwFiltered(){
  const f = zwF, q = String(f.q || '').trim().toLowerCase();
  // wyszukiwanie po kodzie / kliencie – we wszystkich zwrotach, bez względu na okres
  return zwSort((S.returns || []).filter(r => { const d = zwTs(r.scannedAt).day;
    if (q) return String(r.code).toLowerCase().includes(q) || zwClName(r).toLowerCase().includes(q);
    return (!f.from || d >= f.from) && (!f.to || d <= f.to) && (!f.drv || r.driverId===f.drv) && (!f.st || zwStatus(r)===f.st) && (!f.cl || zwClName(r)===f.cl); }));
}
function viewReturns(){
  if (!P().manage) return '';
  if (!zwOn()) return `<div class="bar"><h2>Zwroty</h2></div>${loadingOr('returns', `<div class="panel empty"><p>Moduł zwrotów wymaga uruchomienia migracji 073 w bazie.</p></div>`)}`;
  if (!zwF.from && !zwF.to){ zwF.from = today().slice(0, 8) + '01'; zwF.to = today(); }
  const rows = zwFiltered(), all = S.returns || [];
  const cnt = k => all.filter(r => zwStatus(r)===k).length;
  const cls = [...new Set(all.map(zwClName).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pl'));
  const drvs = [...new Set(all.map(r => r.driverId).filter(Boolean))].map(id => byId('drivers', id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const head = `<div class="bar"><h2>Zwroty</h2><div class="tools"><button class="ghost" data-zw-xlsx ${rows.length ? '' : 'disabled'}>${ic('download')}Excel</button></div></div>
    <div class="zw-sum"><div><b>${cnt('u_kierowcy')}</b><span>u kierowców</span></div>${cnt('dom') ? `<div><b>${cnt('dom')}</b><span>w Magazynach DOM kierowców</span></div>` : ''}<div><b>${cnt('zdany')}</b><span>na magazynie, bez listu</span></div><div><b>${cnt('lista')}</b><span>na listach przewozowych</span></div></div>
    <div class="wb-filters zw-filters">
      <input type="search" id="zw-q" data-zw-q placeholder="Szukaj po kodzie zwrotu lub kliencie…" value="${esc(zwF.q || '')}" aria-label="Szukaj zwrotu">
      <label>Od <input type="date" data-zw-f="from" value="${esc(zwF.from)}"></label><label>Do <input type="date" data-zw-f="to" value="${esc(zwF.to)}"></label>
      <select data-zw-f="drv" aria-label="Kierowca"><option value="">Wszyscy kierowcy</option>${drvs.map(d => `<option value="${esc(d.id)}" ${zwF.drv===d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>
      ${cls.length ? `<select data-zw-f="cl" aria-label="Klient"><option value="">Wszyscy klienci</option>${cls.map(c => `<option ${zwF.cl===c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>` : ''}
      <select data-zw-f="st" aria-label="Status"><option value="">Każdy status</option>${[['u_kierowcy', 'U kierowcy'], ['dom', 'W Magazynie DOM kierowcy'], ['zdany', 'Na magazynie, bez listu'], ['lista', 'Na liście przewozowym']].map(([k, l]) => `<option value="${k}" ${zwF.st===k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
  if (!rows.length) return head + `<div class="panel empty"><p>${all.length ? 'Brak zwrotów dla tych filtrów.' : 'Kierowcy nie zeskanowali jeszcze żadnych zwrotów. Skanują je w swoim panelu: „Skanuj zwroty”.'}</p></div>`;
  const shown = rows.slice(0, 1000), canSel = r => r.status==='zdany' && !r.waybillId;
  [...zwSel].forEach(id => { const r = byId('returns', id); if (!r || !canSel(r)) zwSel.delete(id); });
  const selable = shown.filter(canSel), allOn = selable.length && selable.every(r => zwSel.has(r.id));
  const wbs = (S.waybills || []).filter(w => w.status!=='anulowany').sort((a, b) => (b.year - a.year) || (b.no - a.no)).slice(0, 60);
  const bar = zwSel.size ? `<div class="zw-selbar"><b>Zaznaczono: ${zwSel.size}</b>
      <select data-zw-towb aria-label="List przewozowy"><option value="">Wybierz list przewozowy…</option>${wbs.map(w => `<option value="${esc(w.id)}">${esc(wbNo(w))} · ${fdate(w.date)} · ${esc(w.rName || '')}</option>`).join('')}</select>
      <button type="button" class="primary" data-zw-addwb>Dodaj do specyfikacji listu</button>
      <button type="button" class="ghost" data-zw-newwb>${ic('plus')}Nowy list z tymi zwrotami</button>
      <button type="button" class="ghost" data-zw-selclear>Odznacz</button></div>`
    : `<p class="muted small zw-selhint">Zaznacz ptaszkiem zwroty zdane na magazyn, żeby dodać je do specyfikacji listu przewozowego. Zwrotów, które są jeszcze u kierowcy, nie można dodać.</p>`;
  return head + bar + `<p class="muted small">${zwF.q ? 'Wyniki wyszukiwania we wszystkich zwrotach (bez filtra okresu): ' : ''}${rows.length} ${isPlural(rows.length, 'zwrot', 'zwroty', 'zwrotów')}${rows.length > shown.length ? ` – pokazuję ${shown.length} najnowszych, w Excelu są wszystkie` : ''}</p>
    <div class="panel tablewrap"><table class="zw-tbl stack"><thead><tr><th class="zw-ck">${selable.length ? `<input type="checkbox" data-zw-selall ${allOn ? 'checked' : ''} aria-label="Zaznacz wszystkie zdane">` : ''}</th><th>Lp.</th><th>Kod zwrotu</th><th>Klient</th><th>Data skanu</th><th>Godzina</th><th>Kierowca</th><th>Auto</th><th>Status</th><th>Zdany na magazyn</th><th></th></tr></thead><tbody>
    ${shown.map((r, i) => { const t = zwTs(r.scannedAt);
      const ck = canSel(r) ? `<input type="checkbox" data-zw-sel="${esc(r.id)}" ${zwSel.has(r.id) ? 'checked' : ''} aria-label="Zaznacz ${esc(r.code)}">`
        : `<input type="checkbox" disabled title="${r.waybillId ? 'Już na liście przewozowym' : r.status==='dom' ? 'W Magazynie DOM – list wystawia kierowca' : 'Niezdany na magazyn – nie może trafić na specyfikację'}" aria-label="Niedostępny">`;
      return `<tr class="${zwSel.has(r.id) ? 'zw-on' : ''}"><td class="zw-ck">${ck}</td><td class="num" data-l="Lp.">${rows.length - i}</td><td data-l="Kod"><b class="zw-code">${esc(r.code)}</b>${r.note ? `<span class="sub">${esc(r.note)}</span>` : ''}</td>
        <td data-l="Klient"><input class="zw-clin" list="zw-cl-all" data-zw-setcl="${esc(r.id)}" value="${esc(zwClName(r))}" placeholder="przypisz klienta" aria-label="Klient zwrotu ${esc(r.code)}"></td><td class="num" data-l="Data">${fdate(t.day)}</td><td class="num" data-l="Godzina">${t.time}</td>
        <td data-l="Kierowca">${esc(zwDrvName(r.driverId))}</td><td data-l="Auto">${esc(zwPlate(r.vehicleId))}</td><td data-l="Status">${zwStatusPill(r)}</td><td class="num" data-l="Zdany">${r.handedAt ? esc(zwWhen(r.handedAt)) : '—'}</td>
        <td class="r"><button type="button" class="ghost small" data-zw-mdel="${esc(r.id)}" title="Usuń zwrot" aria-label="Usuń zwrot ${esc(r.code)}">${ic('x')}</button></td></tr>`; }).join('')}</tbody></table></div>
    <datalist id="zw-cl-all">${[...new Set([...(S.clients || []).map(c => c.name), ...cls])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'pl')).map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
}
function zwExcel(rows, name){
  const H = ['Lp.', 'Kod zwrotu', 'Klient', 'Data skanu', 'Godzina skanu', 'Kierowca', 'Nr rej.', 'Źródło', 'Status', 'Zdany na magazyn', 'List przewozowy', 'Notatka'];
  const data = zwSort(rows).reverse().map((r, i) => { const t = zwTs(r.scannedAt), w = r.waybillId && byId('waybills', r.waybillId);
    return [{v: i + 1, s: 9}, {v: String(r.code), s: 9}, {v: zwClName(r), s: 9}, {v: {date: t.day}, s: 6}, {v: t.time, s: 9}, {v: zwDrvName(r.driverId), s: 9}, {v: zwPlate(r.vehicleId), s: 9}, {v: ZW_SRC[r.src] || r.src || '', s: 9},
      {v: r.waybillId ? 'na liście' : r.status==='zdany' ? 'na magazynie' : r.status==='dom' ? 'Magazyn DOM kierowcy' : 'u kierowcy', s: 9}, {v: r.handedAt ? zwWhen(r.handedAt) : '', s: 9}, {v: w ? wbNo(w) : '', s: 9}, {v: r.note || '', s: 9}]; });
  const blob = xlsxMini({sheets: [{name: 'Zwroty', cols: [6, 26, 28, 12, 13, 24, 12, 10, 14, 20, 15, 30], rows: [H.map(v => ({v, s: 3})), ...data]}]}), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* ---------- list przewozowy: specyfikacja zwrotów ---------- */
// tylko zwroty zdane na magazyn i jeszcze bez listu (baza też tego pilnuje – migracja 074)
async function zwAttachIds(ids, wid){
  const ok = ids.filter(id => { const r = byId('returns', id); return r && r.status==='zdany' && !r.waybillId; });
  if (ok.length < ids.length) toast(`${ids.length - ok.length} pominięto – niezdane na magazyn albo już na liście`);
  try { return ok.length ? await dbBulkUpdate('returns', ok, {waybillId: wid}) : 0; } catch(e){ handleWriteErr(e); return 0; }
}
async function zwAfterWbSave(wid){   // nowy list wystawiony z „Nowy list z tymi zwrotami”
  if (!zwPending || !zwPending.length) return; const ids = zwPending; zwPending = null;
  const n = await zwAttachIds(ids, wid); if (n) toast(`Do specyfikacji listu dołączono ${n} ${isPlural(n, 'zwrot', 'zwroty', 'zwrotów')}`);
}
const zwOfWaybill = id => zwSort((S.returns || []).filter(r => r.waybillId===id)).reverse();
function zwSpecHtml(w){
  const xs = zwOfWaybill(w.id); if (!xs.length) return '';
  /* kody w 1–3 kolumnach obok siebie (numeracja w dół kolumny), żeby specyfikacja mieściła się na jednej kartce A4 (ok. 100 kodów bez pomniejszania) */
  const cols = xs.length <= 20 ? 1 : xs.length <= 60 ? 2 : 3, per = Math.ceil(xs.length / cols);
  const when = r => { const t = zwTs(r.scannedAt), d = String(t.day || ''); return `${d ? d.slice(8, 10) + '.' + d.slice(5, 7) : ''} ${t.time}`; };
  const cell = i => { const r = xs[i]; return r ? `<td class="r">${i + 1}</td><td><b>${esc(r.code)}</b></td><td class="zw-gs">${when(r)}</td>` : '<td class="r"></td><td></td><td></td>'; };
  const head = Array.from({length: cols}, () => '<th class="r">Lp.</th><th>Kod zwrotu</th><th>Skan</th>').join('');
  const body = Array.from({length: per}, (_, r) => `<tr>${Array.from({length: cols}, (_, c) => cell(c * per + r)).join('')}</tr>`).join('');
  return `<div class="wb-doc zw-spec">
    <h1 class="wb-title">SPECYFIKACJA ZWROTÓW <small>do listu przewozowego nr</small> <b>${esc(wbNo(w))}</b> <small>z dnia</small> <b>${fdate(w.date)}</b></h1>
    <div class="wb-kv"><span>Odbiorca:</span><div>${esc(w.rName || '')}</div></div>
    <table class="zw-spec-t zw-c${cols}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
    <p class="wb-big">ŁĄCZNA LICZBA ZWROTÓW: <b>${xs.length}</b></p>
    <div class="wb-sign"><div><span>.................................</span>Podpis magazyniera wydającego</div><div><span>...................................</span>Podpis odbierającego</div></div>
  </div>`;
}
function zwWaybillPanel(w){
  if (!zwOn() || !P().manage) return '';
  const on = zwOfWaybill(w.id), free = zwSort((S.returns || []).filter(r => r.status==='zdany' && !r.waybillId));
  const pick = zwPickOpen && free.length ? `<div class="zw-pick"><p class="muted small">Zaznacz zwroty zdane na magazyn, które jadą z tym listem.</p>
      <label class="check"><input type="checkbox" data-zw-pickall ${free.every(r => zwPick.has(r.id)) ? 'checked' : ''}> Zaznacz wszystkie (${free.length})</label>
      <ul class="zw-pick-list">${free.map(r => `<li><label class="check"><input type="checkbox" data-zw-pick="${esc(r.id)}" ${zwPick.has(r.id) ? 'checked' : ''}><b class="zw-code">${esc(r.code)}</b><span class="muted small">${esc(zwWhen(r.scannedAt))} · ${esc(zwDrvName(r.driverId))}${zwPlate(r.vehicleId) ? ' · ' + esc(zwPlate(r.vehicleId)) : ''}</span></label></li>`).join('')}</ul>
      <div class="zw-row"><button type="button" class="primary" data-zw-attach="${esc(w.id)}" ${zwPick.size ? '' : 'disabled'}>Dołącz zaznaczone (${zwPick.size})</button><button type="button" class="ghost" data-zw-pickclose>Anuluj</button></div></div>` : '';
  return `<section class="panel zw-wb"><div class="sec-head"><h3>Specyfikacja zwrotów <span class="muted">(${on.length})</span></h3><div class="tools">
      ${on.length ? `<button type="button" class="ghost small" data-zw-specprint="${esc(w.id)}">${ic('print')}Drukuj specyfikację</button>` : ''}
      ${w.status!=='anulowany' && free.length && !zwPickOpen ? `<button type="button" class="ghost small" data-zw-pickopen>${ic('plus')}Dołącz zwroty z magazynu (${free.length})</button>` : ''}</div></div>
    ${pick}
    ${on.length ? `<ul class="zw-list">${on.map(r => `<li class="zw-item"><div><b class="zw-code">${esc(r.code)}</b><span class="muted small">${esc(zwWhen(r.scannedAt))} · ${esc(zwDrvName(r.driverId))}${zwPlate(r.vehicleId) ? ' · ' + esc(zwPlate(r.vehicleId)) : ''}</span></div>
        <button type="button" class="ghost small" data-zw-detach="${esc(r.id)}" title="Odłącz od listu" aria-label="Odłącz ${esc(r.code)} od listu">${ic('x')}</button></li>`).join('')}</ul>
      <p class="muted small">Specyfikacja drukuje się razem z listem („Drukuj / PDF”) jako druga strona albo osobno.</p>`
      : !pick ? `<p class="muted small">${free.length ? 'Do tego listu nie dołączono jeszcze zwrotów.' : 'Brak zwrotów zdanych na magazyn, które nie są jeszcze na żadnym liście.'}</p>` : ''}
  </section>`;
}
function zwSpecPrint(id){
  const w = byId('waybills', id); if (!w) return;
  let el = $('#print-area'); if (!el){ el = document.createElement('div'); el.id = 'print-area'; document.body.appendChild(el); }
  el.innerHTML = `<div class="pa wb-print">${zwSpecHtml(w)}</div>`;
  if (typeof wbFitA4==='function') wbFitA4(el.querySelector('.wb-print .wb-doc'), zwSpecHtml(w));
  document.documentElement.classList.add('print-doc');
  setTimeout(() => { window.print(); document.documentElement.classList.remove('print-doc'); }, 60);
}

/* ---------- zdarzenia ---------- */
document.addEventListener('submit', e => {
  if (!e.target.matches || !e.target.matches('[data-zw-form]')) return;
  e.preventDefault(); const i = $('#zw-code'); const v = i ? i.value : ''; if (i) i.value = '';
  zwAdd(v, 'reka').then(() => { const n = $('#zw-code'); if (n) n.focus(); });
});
let zwQT = 0;
document.addEventListener('input', e => {
  const t = e.target; if (!t || t.id!=='zw-q') return;
  zwF.q = t.value; clearTimeout(zwQT);
  zwQT = setTimeout(() => { const el = $('#zw-q'); if (!el || el.value!==zwF.q) return; const pos = el.selectionStart; zwSel = new Set(); render(); const n = $('#zw-q'); if (n){ n.focus(); n.setSelectionRange(pos, pos); } }, 250);
});
document.addEventListener('change', async e => {
  const t = e.target; if (!t.dataset) return;
  if (t.dataset.zwCl!=null){ zwCl = zwMatchClient(t.value); zwClSave(); return render(); }
  if (t.dataset.zwSetcl && P().manage){ const c = zwMatchClient(t.value);
    try { await db.collection('returns').doc(t.dataset.zwSetcl).update({clientId: c ? c.id : null, clientName: c ? c.name : null}); toast(c ? `Klient: ${c.name}` : 'Usunięto klienta przy zwrocie'); } catch(err){ handleWriteErr(err); } return; }
  if (t.dataset.zwPhoto!=null){ const f = t.files && t.files[0]; t.value = ''; if (f) zwPhoto(f); return; }
  if (t.dataset.zwF){ zwF[t.dataset.zwF] = t.value; return render(); }
  if (t.dataset.zwSel){ if (t.checked) zwSel.add(t.dataset.zwSel); else zwSel.delete(t.dataset.zwSel); return render(); }
  if (t.dataset.zwSelall!=null){ const ok = zwFiltered().slice(0, 1000).filter(r => r.status==='zdany' && !r.waybillId); if (t.checked) ok.forEach(r => zwSel.add(r.id)); else ok.forEach(r => zwSel.delete(r.id)); return render(); }
  if (t.dataset.zwPick){ if (t.checked) zwPick.add(t.dataset.zwPick); else zwPick.delete(t.dataset.zwPick); return render(); }
  if (t.dataset.zwPickall!=null){ const free = (S.returns || []).filter(r => r.status==='zdany' && !r.waybillId); zwPick = new Set(t.checked ? free.map(r => r.id) : []); return render(); }
});
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-zw-geo],[data-zw-clx],[data-zw-addwb],[data-zw-newwb],[data-zw-selclear],[data-zw-cam],[data-zw-camstop],[data-zw-torch],[data-zw-del],[data-zw-hand],[data-zw-xlsx],[data-zw-mdel],[data-zw-pickopen],[data-zw-pickclose],[data-zw-attach],[data-zw-detach],[data-zw-specprint],[data-zd-new],[data-zd-edit],[data-zd-cancel],[data-zd-print],[data-zd-save],[data-zd-discard]');
  if (!b) return;
  const d = b.dataset;
  if (d.zwGeo!=null) return zwLocate(false);
  if (d.zwClx!=null){ zwCl = null; zwClSave(); render(); const i = $('#zw-cl'); if (i) i.focus(); return; }
  if (d.zwCam!=null) return zwCamStart();
  if (d.zwCamstop!=null) return zwCamStop();
  if (d.zwTorch!=null){ try { const tr = zwStream.getVideoTracks()[0]; zwTorch = !zwTorch; await tr.applyConstraints({advanced: [{torch: zwTorch}]}); b.textContent = zwTorch ? 'Latarka: wł.' : 'Latarka'; } catch(_){ toast('Latarka niedostępna'); } return; }
  if (d.zwDel){ try { await db.collection('returns').doc(d.zwDel).delete(); toast('Usunięto skan'); render(); } catch(err){ handleWriteErr(err); } return; }
  if (d.zwHand!=null){
    const dom = d.zwHand==='dom' && zwHomeOn();
    if (dom){ if (Date.now() - zwDomArm > 5000){ zwDomArm = Date.now(); render(); setTimeout(() => { if (Date.now() - zwDomArm >= 5000) render(); }, 5100); return; } zwDomArm = 0; }
    else { if (Date.now() - zwHandArm > 5000){ zwHandArm = Date.now(); render(); setTimeout(() => { if (Date.now() - zwHandArm >= 5000) render(); }, 5100); return; } zwHandArm = 0; }
    const open = (S.returns || []).filter(r => r.driverId===myDriverId() && r.status==='u_kierowcy'), at = new Date().toISOString();
    try { await dbBulkUpdate('returns', open.map(r => r.id), {status: dom ? 'dom' : 'zdany', handedAt: at}); toast(`Zdano ${open.length} ${isPlural(open.length, 'zwrot', 'zwroty', 'zwrotów')} ${dom ? 'na Magazyn DOM' : 'na magazyn główny'}`); zwLast = null; render(); } catch(err){ handleWriteErr(err); render(); }
    return; }
  if (await zwDomClick(b, d)) return;
  if (!P().manage) return;
  if (d.zwXlsx!=null) return zwExcel(zwFiltered(), `Zwroty_${zwF.from || 'od'}_${zwF.to || 'do'}.xlsx`);
  if (d.zwMdel){ if (b.dataset.armed!=='1'){ b.dataset.armed = '1'; b.classList.add('danger'); b.title = 'Kliknij ponownie, żeby usunąć'; setTimeout(() => { b.dataset.armed = ''; b.classList.remove('danger'); }, 4000); return; }
    try { await db.collection('returns').doc(d.zwMdel).delete(); toast('Usunięto zwrot'); render(); } catch(err){ handleWriteErr(err); } return; }
  if (d.zwSelclear!=null){ zwSel = new Set(); return render(); }
  if (d.zwAddwb!=null){ const wid = ($('[data-zw-towb]') || {}).value; if (!wid) return toast('Wybierz list przewozowy');
    const n = await zwAttachIds([...zwSel], wid); if (n){ zwSel = new Set(); const w = byId('waybills', wid); toast(`Dodano ${n} ${isPlural(n, 'zwrot', 'zwroty', 'zwrotów')} do specyfikacji listu ${w ? wbNo(w) : ''}`); render(); } return; }
  if (d.zwNewwb!=null){ zwPending = [...zwSel]; zwSel = new Set(); wbEdit = wbNewDraft(); wbView = null; wbSet = null; location.hash = '#listy'; render(); scrollTo(0, 0);
    toast(`Wystaw list – ${zwPending.length} ${isPlural(zwPending.length, 'zwrot dołączy', 'zwroty dołączą', 'zwrotów dołączy')} się do jego specyfikacji`); return; }
  if (d.zwPickopen!=null){ zwPickOpen = true; zwPick = new Set(); return render(); }
  if (d.zwPickclose!=null){ zwPickOpen = false; zwPick = new Set(); return render(); }
  if (d.zwAttach){ const ids = [...zwPick].filter(id => { const r = byId('returns', id); return r && r.status==='zdany'; });
    try { await dbBulkUpdate('returns', ids, {waybillId: d.zwAttach}); toast(`Dołączono ${ids.length} ${isPlural(ids.length, 'zwrot', 'zwroty', 'zwrotów')} do listu`); zwPickOpen = false; zwPick = new Set(); render(); } catch(err){ handleWriteErr(err); } return; }
  if (d.zwDetach){ try { await db.collection('returns').doc(d.zwDetach).update({waybillId: null}); toast('Zwrot odłączony – wraca do „na magazynie”'); render(); } catch(err){ handleWriteErr(err); } return; }
  if (d.zwSpecprint) return zwSpecPrint(d.zwSpecprint);
});

/* ---------- Magazyn DOM: kierowca zdaje zwroty na swój wirtualny magazyn i sam wystawia list przewozowy (migracja 091) ----------
   Na liście nic się nie zmienia (nadawca, magazyn nadawczy i odbiorca z zapisanych przez kierownika) – DOM to tylko miejsce
   „odłożenia” zwrotów, z którego kierowca wystawia list. Numeracja wspólna z listami kierownika. */
const zwHomeOn = () => { if (!zwOn() || !optOn('waybills')) return false; const d = byId('drivers', myDriverId()); return !!(d && d.homeWh && d.active!==false); };
const zwDomCount = () => (S.returns || []).filter(r => r.driverId===myDriverId() && r.status==='dom').length;
function viewMyWaybills(){
  const back = `<a class="ghost btn small" href="#moje">${ic('back')}Wróć</a>`;
  if (!zwHomeOn()) return `<div class="section driver"><div class="bar"><h2>Listy przewozowe</h2><div class="tools">${back}</div></div><div class="panel empty"><p>Ta opcja nie jest dla Ciebie włączona – włącza ją kierownik floty.</p></div></div>`;
  if (zwDomEdit) return zwDomEditor();
  const mine = (S.returns || []).filter(r => r.driverId===myDriverId());
  return `<div class="section driver zw"><div class="bar"><h2>Utwórz list przewozowy</h2><div class="tools">${back}</div></div>${zwDomPanel(mine)}</div>`;
}
const zwMyWbs = () => (S.waybills || []).filter(w => me && w.createdBy===me.id).sort((a, b) => (b.year - a.year) || (b.no - a.no));
function zwDomPanel(mine){
  const dom = mine.filter(r => r.status==='dom'), wbs = zwMyWbs().slice(0, 15);
  const wbRow = w => { const n = zwOfWaybill(w.id).length, armed = zwWbCancelArm===w.id, off = w.status==='anulowany';
    return `<li class="zd-wb${off ? ' muted' : ''}"><div><b>${esc(wbNo(w))}</b> <span class="muted small">${fdate(w.date)}</span> ${wbStatPill(w)}
        <span class="muted small zd-sub">${esc(w.rName || '')}${w.pallets ? ` · palety: ${w.pallets}` : ''}${n ? ` · zwroty: ${n}` : ''}${w.plate ? ` · ${esc(w.plate)}` : ''}</span></div>
      ${off ? '' : `<div class="zd-acts"><button type="button" class="small primary" data-zd-print="${esc(w.id)}">${ic('print')}Drukuj / PDF</button>
        ${w.printedAt ? '' : `<button type="button" class="small ghost" data-zd-edit="${esc(w.id)}">Popraw</button>`}
        <button type="button" class="small ghost ${armed ? 'danger' : ''}" data-zd-cancel="${esc(w.id)}">${armed ? 'Na pewno anulować?' : 'Anuluj list'}</button></div>`}</li>`; };
  return `<section class="panel d-card zd"><div class="sec-head"><h3>Magazyn DOM <span class="muted">(${dom.length})</span></h3></div><div class="zw-body">
      ${dom.length ? `<details class="zd-list"><summary>Zwroty w Twoim Magazynie DOM: <b>${dom.length}</b></summary><ul class="zw-list">${dom.map(r => `<li class="zw-item"><div><b class="zw-code">${esc(r.code)}</b><span class="muted small">${zwClName(r) ? `<b>${esc(zwClName(r))}</b> · ` : ''}${esc(zwWhen(r.scannedAt))}</span></div></li>`).join('')}</ul></details>
        <button type="button" class="d-main" data-zd-new>${ic('plus')}Wystaw list przewozowy (${dom.length} ${isPlural(dom.length, 'zwrot', 'zwroty', 'zwrotów')})</button>`
      : `<p class="muted">Brak zwrotów w Magazynie DOM. Zeskanowane zwroty zdasz na DOM w „Skanuj zwroty” przyciskiem „Zdaj na Magazyn DOM”.</p><button type="button" class="d-main ghost" data-zd-new>${ic('plus')}Wystaw list bez zwrotów</button>`}
    </div></section>
    <section class="panel d-card zd"><div class="sec-head"><h3>Moje listy przewozowe</h3></div><div class="zw-body">
      ${wbs.length ? `<ul class="zd-wbs">${wbs.map(wbRow).join('')}</ul><p class="muted small">List możesz poprawić do czasu wydruku. Anulowanie listu przenosi jego zwroty z powrotem do Magazynu DOM.</p>`
        : '<p class="muted">Nie wystawiłeś jeszcze żadnego listu.</p>'}</div></section>`;
}
function zwDomDraft(w){
  const last = zwMyWbs().find(x => x.status!=='anulowany'), src = w || last, act = typeof myActive==='function' ? myActive() : null;
  const sndOpts = zwDomSenders(), recs = S.wbRecipients || [];
  // nowy list: domyślnie nadawca AUTO-PARTNER z magazynem Zgorzelec i odbiorca AUTO-PARTNER z magazynem Kowale (poprawiany list – jego dane)
  const AP = /AUTO.?PARTNER/i;
  const cfg = wbCfg();   // kierownik może ustawić domyślnych w „Ustawieniach listów”; bez ustawienia – AUTO-PARTNER Zgorzelec → Kowale
  const defSnd = (sndOpts.find(o => o.id===cfg.drvSender) || sndOpts.find(o => AP.test(o.name) && /ZGORZELEC/i.test(o.wh)) || sndOpts.find(o => AP.test(o.name) && o.id!=='def') || {}).id || '';
  const defRec = (recs.find(r => r.id===cfg.drvRecipient) || recs.find(r => AP.test(r.name) && /KOWALE/i.test([r.whName, r.whAddress].join(' '))) || recs.find(r => AP.test(r.name)) || {}).id || '';
  const sndId = w ? (sndOpts.find(o => o.text.trim()===String(w.sender || '').trim() && o.wh.trim()===String(w.senderWh || '').trim()) || sndOpts.find(o => o.text.trim()===String(w.sender || '').trim()) || {}).id
    : defSnd || (src ? (sndOpts.find(o => o.text.trim()===String(src.sender || '').trim()) || {}).id : '');
  const recId = w ? (w.recipientId && recs.some(r => r.id===w.recipientId) ? w.recipientId : '') : defRec || (src && src.recipientId && recs.some(r => r.id===src.recipientId) ? src.recipientId : '');
  const it = w && (w.items || [])[0] || {};
  const domIds = (S.returns || []).filter(r => r.driverId===myDriverId() && r.status==='dom').map(r => r.id);
  const onIds = w ? zwOfWaybill(w.id).map(r => r.id) : [];
  return {id: w ? w.id : null, sndId: sndId || '', recId, name: it.name || (last && (last.items || [])[0] && last.items[0].name) || 'ZWROTY', pallets: w ? (w.pallets ?? '') : '',
    weightKg: w ? (w.weightKg ?? '') : '', vehicleId: w ? (w.vehicleId || '') : (act ? act.vehicleId : ''), departDate: w ? (w.departDate || '') : today(), note: w ? (w.note || '') : '',
    sel: new Set([...onIds, ...(w ? [] : domIds)]), onIds};
}
function zwDomSenders(){
  const c = wbCfg();
  return [{id: 'def', name: wbSenderName(c.head), text: c.head, wh: ''}, ...wbSenders().map(s => ({id: s.id, name: s.name, text: wbSndText(s), wh: wbSndWh(s)}))];
}
function zwDomEditor(){
  const d = zwDomEdit, snd = zwDomSenders(), recs = (S.wbRecipients || []).slice().sort((a, b) => String(a.name).localeCompare(b.name, 'pl'));
  const pool = zwSort((S.returns || []).filter(r => r.driverId===myDriverId() && (r.status==='dom' || d.onIds.includes(r.id)))).reverse();
  const vs = S.vehicles.filter(v => v.status!=='wycofany').sort((a, b) => String(a.plate).localeCompare(b.plate));
  const s = snd.find(o => o.id===d.sndId), r = recs.find(x => x.id===d.recId);
  const allOn = pool.length && pool.every(x => d.sel.has(x.id));
  return `<div class="section driver zw zd-ed">
    <div class="bar"><h2>${d.id ? `Popraw list ${esc(wbNo(byId('waybills', d.id) || {}))}` : 'Nowy list przewozowy'}</h2><div class="tools"><button type="button" class="ghost btn small" data-zd-discard>${ic('back')}Wróć</button></div></div>
    <section class="panel d-card"><div class="zw-body zd-form">
      <label>Nadawca *<select data-zd-f="sndId"><option value="">— wybierz nadawcę —</option>${snd.map(o => `<option value="${esc(o.id)}" ${o.id===d.sndId ? 'selected' : ''}>${esc(o.name)}${o.wh ? ' · ' + esc(o.wh.split('\n')[0]) : ''}</option>`).join('')}</select></label>
      ${s ? `<p class="muted small zd-prev">${esc(s.text).replace(/\n/g, '<br>')}${s.wh ? `<br><b>Magazyn nadawczy:</b> ${esc(s.wh).replace(/\n/g, ', ')}` : ''}</p>` : ''}
      <label>Odbiorca *<select data-zd-f="recId"><option value="">— wybierz odbiorcę —</option>${recs.map(x => `<option value="${esc(x.id)}" ${x.id===d.recId ? 'selected' : ''}>${esc(x.name)}${x.whName ? ' · ' + esc(x.whName) : ''}</option>`).join('')}</select></label>
      ${r ? `<p class="muted small zd-prev">${esc([r.name, r.address].filter(Boolean).join(', '))}${r.whName || r.whAddress ? `<br><b>Magazyn odbiorczy:</b> ${esc([r.whName, r.whAddress].filter(Boolean).join(', '))}` : ''}</p>` : ''}
      ${!recs.length ? '<p class="neg small">Kierownik floty nie zapisał jeszcze żadnego odbiorcy – poproś go o dodanie odbiorcy w „Ustawieniach listów”.</p>' : ''}
      <label>Nazwa / rodzaj towaru *<input data-zd-f="name" value="${esc(d.name)}"></label>
      <div class="zd-2"><label>Liczba palet *<input type="number" min="0" step="1" inputmode="numeric" data-zd-f="pallets" value="${esc(d.pallets)}"></label>
        <label>Waga (kg)<input type="number" min="0" step="0.1" inputmode="decimal" data-zd-f="weightKg" value="${esc(d.weightKg)}"></label></div>
      <div class="zd-2"><label>Nr rej. pojazdu<select data-zd-f="vehicleId"><option value="">— bez pojazdu —</option>${vs.map(v => `<option value="${esc(v.id)}" ${v.id===d.vehicleId ? 'selected' : ''}>${esc(v.plate)}</option>`).join('')}</select></label>
        <label>Data wyjazdu<input type="date" data-zd-f="departDate" value="${esc(d.departDate)}"></label></div>
      <label>Uwagi (opcjonalnie)<input data-zd-f="note" value="${esc(d.note)}"></label>
      <div class="zd-ret"><div class="zd-ret-h"><b>Zwroty na specyfikacji: ${d.sel.size} z ${pool.length}</b>${pool.length ? `<label class="check"><input type="checkbox" data-zd-all ${allOn ? 'checked' : ''}> wszystkie</label>` : ''}</div>
        ${pool.length ? `<ul class="zw-pick-list">${pool.map(x => `<li><label class="check"><input type="checkbox" data-zd-sel="${esc(x.id)}" ${d.sel.has(x.id) ? 'checked' : ''}><b class="zw-code">${esc(x.code)}</b><span class="muted small">${esc(zwWhen(x.scannedAt))}${zwClName(x) ? ' · ' + esc(zwClName(x)) : ''}</span></label></li>`).join('')}</ul>`
          : '<p class="muted small">Brak zwrotów w Magazynie DOM – list wystawisz bez specyfikacji zwrotów.</p>'}</div>
      <p class="warn-t" id="zd-err" hidden></p>
      <div class="row-act"><button type="button" class="ghost" data-zd-discard>Anuluj</button><button type="button" data-zd-save>${d.id ? 'Zapisz zmiany' : 'Wystaw list'}</button><button type="button" class="primary" data-zd-save="print">${d.id ? 'Zapisz i drukuj' : 'Wystaw i drukuj'}</button></div>
    </div></section></div>`;
}
async function zwDomSave(andPrint){
  const d = zwDomEdit, err = m => { const e = $('#zd-err'); if (e){ e.textContent = m; e.hidden = false; e.scrollIntoView({block: 'center'}); } };
  const s = zwDomSenders().find(o => o.id===d.sndId), r = (S.wbRecipients || []).find(x => x.id===d.recId);
  if (!s) return err('Wybierz nadawcę.');
  if (!r) return err('Wybierz odbiorcę.');
  if (!String(d.name || '').trim()) return err('Wpisz nazwę / rodzaj towaru, np. ZWROTY.');
  const pal = Math.round(Number(d.pallets));
  if (d.pallets==='' || !(pal >= 0)) return err('Wpisz liczbę palet (0, jeśli bez palet).');
  const v = d.vehicleId ? byId('vehicles', d.vehicleId) : null;
  const rec = {rName: r.name || '', rAddress: r.address || '', whName: r.whName || '', whAddress: r.whAddress || ''};
  const items = [{place: wbPlaceOf(rec), name: String(d.name).trim(), inna: 0, karton: 0, paleta: pal}];
  const btns = document.querySelectorAll('[data-zd-save]'); btns.forEach(x => { x.disabled = true; });
  try {
    const ref = db.collection('waybills').doc(d.id || undefined), base = d.id ? byId('waybills', d.id) : null;
    const row = {date: base ? base.date : today(), sender: s.text, senderWh: s.wh, recipientId: r.id, rName: r.name, rAddress: r.address || '', rRegon: r.regon || '', rNip: r.nip || '', whName: r.whName || '', whAddress: r.whAddress || '',
      items, pallets: pal, weightKg: d.weightKg==='' || d.weightKg==null ? null : Number(d.weightKg), vehicleId: d.vehicleId || null, plate: v ? v.plate : '', departDate: d.departDate || null, note: d.note || ''};
    if (d.id) await ref.update(row); else await ref.set({...row, status: 'wystawiony', printedAt: null, printedBy: null});
    const at = new Date().toISOString(), add = [...d.sel].filter(id => !d.onIds.includes(id)), drop = d.onIds.filter(id => !d.sel.has(id));
    if (add.length) await dbBulkUpdate('returns', add, {status: 'zdany', waybillId: ref.id, handedAt: at});
    if (drop.length) await dbBulkUpdate('returns', drop, {status: 'dom', waybillId: null});
    const w = byId('waybills', ref.id);
    toast(d.id ? 'Zapisano zmiany listu' : `Wystawiono list ${w ? wbNo(w) : ''}${d.sel.size ? ` · ${d.sel.size} ${isPlural(d.sel.size, 'zwrot', 'zwroty', 'zwrotów')}` : ''}`);
    zwDomEdit = null; render(); scrollTo(0, 0);
    if (andPrint) wbPrint(ref.id);
  } catch(e){ handleWriteErr(e); btns.forEach(x => { x.disabled = false; }); }
}
async function zwDomClick(b, d){
  if (!zwHomeOn()) return false;
  if (d.zdCancel==null && zwWbCancelArm){ zwWbCancelArm = null; }
  if (d.zdNew!=null){ zwDomEdit = zwDomDraft(null); render(); scrollTo(0, 0); return true; }
  if (d.zdEdit){ const w = byId('waybills', d.zdEdit); if (w && !w.printedAt && w.status!=='anulowany'){ zwDomEdit = zwDomDraft(w); render(); scrollTo(0, 0); } else toast('Wydrukowanego listu nie można poprawić – anuluj go i wystaw nowy.'); return true; }
  if (d.zdDiscard!=null){ zwDomEdit = null; render(); scrollTo(0, 0); return true; }
  if (d.zdSave!=null){ await zwDomSave(d.zdSave==='print'); return true; }
  if (d.zdPrint){ wbPrint(d.zdPrint); return true; }
  if (d.zdCancel){ if (zwWbCancelArm!==d.zdCancel){ zwWbCancelArm = d.zdCancel; render(); setTimeout(() => { if (zwWbCancelArm===d.zdCancel){ zwWbCancelArm = null; render(); } }, 5000); return true; }
    zwWbCancelArm = null;
    try { await db.collection('waybills').doc(d.zdCancel).update({status: 'anulowany'}); await refresh('returns'); toast('List anulowany – zwroty wróciły do Magazynu DOM'); render(); } catch(err){ handleWriteErr(err); }
    return true; }
  return false;
}
document.addEventListener('input', e => {
  const t = e.target; if (!zwDomEdit || !t.dataset || !t.dataset.zdF) return;
  zwDomEdit[t.dataset.zdF] = t.value;
});
document.addEventListener('change', e => {
  const t = e.target; if (!zwDomEdit || !t.dataset) return;
  if (t.dataset.zdF){ zwDomEdit[t.dataset.zdF] = t.value; if (t.dataset.zdF==='sndId' || t.dataset.zdF==='recId') render(); return; }
  if (t.dataset.zdSel){ if (t.checked) zwDomEdit.sel.add(t.dataset.zdSel); else zwDomEdit.sel.delete(t.dataset.zdSel); return render(); }
  if (t.dataset.zdAll!=null){ const pool = (S.returns || []).filter(r => r.driverId===myDriverId() && (r.status==='dom' || zwDomEdit.onIds.includes(r.id)));
    zwDomEdit.sel = new Set(t.checked ? pool.map(r => r.id) : []); return render(); }
});
