/* Emage FLEET — Grafik → Mapa tras: klienci (punkty ze współrzędnymi) i plany tras na mapie.
   Plan = start → przystanki (klienci) → koniec + punkty przejazdowe; przejazd po drogach z OSRM, adresy z Photon,
   mapa OpenStreetMap (Leaflet). Plan można przypiąć do trasy z zakładki Trasy (albo utworzyć nową) – wtedy jego
   przystanki stają się przystankami tej trasy (route_stops), które kierowca widzi w telefonie.
   Dane w bazie (migracje 059–061), zmienia kierownik floty.
   Mapa jest jedna i żyje poza render() – przenosimy ją do strony po każdym odświeżeniu, żeby nie migała. */
'use strict';
const MT_COLORS = ['#245dcc', '#137e64', '#9d3bb5', '#b65616', '#c0263d', '#0f7d8c', '#6b5b00', '#4b3fb0'];
let mtSub = 'trasa';
let plMode = 'mapa';
let plSel = new Set(), plWeigh = true; try { plSel = new Set(JSON.parse(localStorage.getItem('ef-pl-sel') || '[]')); plWeigh = localStorage.getItem('ef-pl-weigh')!=='0'; } catch(_){}   // tryb planera: mapa / koszty / wycena
const plCfg = () => { const s = (S.settings || []).find(x => x.id==='planner') || {}; return {drvMult: Number(s.drvMult) > 0 ? Number(s.drvMult) : 1.6, margin: s.margin!=null && s.margin!=='' ? Number(s.margin) : 20}; };
let mtBases = null, plBase = 'map', plPanel = true, plQ = '', plPrev = 'pulpit', plMe = null, plTmp = null;
try { plBase = localStorage.getItem('ef-pl-base')==='sat' ? 'sat' : 'map'; } catch(_){}   // zakładka w szczegółach planu: trasa / koszty / czas
let mtLineDrag = null, mtDragEnd = 0, mtMovePin = null;
let mtTab = 'routes', mtActive = null, mtFilter = '', mtPicking = null, mtMap = null, mtLayer = null, mtEl = null, mtLoad = null, mtFitted = false;
const mtCalc = new Map();
let mtHidden = new Set(); try { mtHidden = new Set(JSON.parse(localStorage.getItem('ef-mt-hidden') || '[]')); } catch(_){}
const mtSaveHidden = () => { try { localStorage.setItem('ef-mt-hidden', JSON.stringify([...mtHidden])); } catch(_){} };
const mtOn = () => !!P().manage && optOn('clients') && optOn('routePlans');
const mtClient = id => (S.clients || []).find(c => c.id===id);
const mtHasXY = c => c && c.lat!=null && c.lng!=null && c.lat!=='' && c.lng!=='';
const mtAllRoutes = () => (S.routePlans || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'pl'));
const mtRoutes = () => mtAllRoutes().filter(r => !r.doneAt);   // plany tras (bez zakończonych tras jednorazowych)
let mtFoldOne = false, mtFoldDone = true;
const mtPlan = id => (S.routePlans || []).find(p => p.id===id);
const mtColor = r => r.color || MT_COLORS[Math.max(0, mtRoutes().findIndex(x => x.id===r.id)) % MT_COLORS.length];
const mtStops = r => (r && Array.isArray(r.stops) ? r.stops : []).filter(s => s && s.clientId);
/* aktywne przystanki – odznaczony klient (s.off: chwilowo nie zamawia) zostaje na liście, ale nie jedzie trasą ani do kierowcy */
const mtActStops = r => mtStops(r).filter(s => !s.off);
const mtLinked = r => r && r.routeId ? byId('routes', r.routeId) : null;
const mtRStops = rid => (S.routeStops || []).filter(s => s.routeId===rid).sort((a, b) => (a.pos || 0) - (b.pos || 0));
/* zapis planu; gdy plan jest przypięty do trasy, przystanki trasy (kierowca) idą za planem */
async function mtSavePlan(r, patch){
  // koszty (calc) od migracji 063 w osobnej tabeli – kierowcy jej nie widzą
  if ('calc' in patch && optOn('planCalc')){ const {calc, ...rest} = patch; await db.collection('planCalc').doc(r.id).set({calc: calc || {}}); r.calc = calc || {}; patch = rest; if (!Object.keys(patch).length) return; }
  await db.collection('routePlans').doc(r.id).update(patch);
  const np = {...r, ...patch};
  if (np.routeId && ('stops' in patch || ('routeId' in patch && (mtStops(np).length || np.startClientId)))) await mtSyncRoute(np);
}
async function mtSyncRoute(r){
  const rid = r.routeId; if (!rid) return;
  const rows = mtRStops(rid), used = new Set();
  const want = mtActStops(r);
  for (let i = 0; i < want.length; i++){
    const c = mtClient(want[i].clientId); if (!c) continue;
    const ex = rows.find(x => !used.has(x.id) && x.clientId===c.id);
    if (ex){ used.add(ex.id);
      if (ex.pos!==i + 1 || ex.client!==c.name || (ex.address || null)!==(c.address || null)) await db.collection('routeStops').doc(ex.id).update({pos: i + 1, client: c.name, address: c.address || null}); }
    else await db.collection('routeStops').doc().set({routeId: rid, pos: i + 1, client: c.name, address: c.address || null, phone: c.phone || null, note: c.note || null, clientId: c.id});
  }
  for (const x of rows) if (!used.has(x.id)) await db.collection('routeStops').doc(x.id).delete();
}
/* punkty trasy na mapie: start, przystanki z klientem ze współrzędnymi, koniec */
/* punkty przejazdowe (via): [{lat, lng, after}] – after = 'start' albo id przystanku, za którym leży punkt */
const mtVia = r => Array.isArray(r.via) ? r.via : [];
function mtPoints(r){
  const pts = [], via = mtVia(r);
  const add = (c, lab, key) => { if (mtHasXY(c)) pts.push({c, lab, key, lat: Number(c.lat), lng: Number(c.lng)}); };
  const vias = key => via.forEach((v, vi) => { if (v.after===key && v.lat!=null && v.lng!=null) pts.push({via: true, vi, key, lat: Number(v.lat), lng: Number(v.lng)}); });
  add(mtClient(r.startClientId), 'S', 'start'); vias('start');
  let n = 0; mtStops(r).forEach(s => { if (!s.off) add(mtClient(s.clientId), String(++n), s.id); vias(s.id); });
  add(mtClient(r.endClientId), 'K', 'end');
  return pts;
}
/* odległość w km (do wyboru odcinka, na którym leży nowy punkt przejazdowy) */
const mtDist = (a, b) => { const R = 6371, t = Math.PI / 180, dl = (b.lat - a.lat) * t, dg = (b.lng - a.lng) * t;
  const x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dg / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
function mtViaInsert(r, ll){
  const pts = mtPoints(r), via = mtVia(r).slice(); if (pts.length < 2) return null;
  let best = 0, bd = Infinity;
  for (let i = 0; i < pts.length - 1; i++){ const d = mtDist(pts[i], ll) + mtDist(ll, pts[i + 1]) - mtDist(pts[i], pts[i + 1]); if (d < bd){ bd = d; best = i; } }
  const a = pts[best], nv = {lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6), after: a.key==='end' ? (pts[best - 1] || {}).key : a.key};
  let at = a.via ? a.vi + 1 : via.findIndex(v => v.after===a.key);
  if (at < 0) at = via.length;
  via.splice(at, 0, nv);
  return via;
}
const mtSaveVia = (r, via) => mtWrite(() => mtSavePlan(r, {via}));

/* ---------- biblioteka mapy (ładowana dopiero na tej stronie) ---------- */
function mtLib(){
  if (window.L) return Promise.resolve();
  if (mtLoad) return mtLoad;
  mtLoad = new Promise((ok, bad) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css'; document.head.append(css);
    const js = document.createElement('script'); js.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js'; js.onload = ok; js.onerror = () => { mtLoad = null; bad(); }; document.head.append(js);
  });
  return mtLoad;
}
function mtMount(){
  const slot = document.getElementById('mt-slot'); if (!slot) return;
  if (!mtEl){ mtEl = document.createElement('div'); mtEl.id = 'mt-map'; mtEl.setAttribute('aria-label', 'Mapa klientów i tras'); }
  slot.append(mtEl);
  mtLib().then(() => {
    if (!mtMap){
      mtMap = L.map(mtEl, {zoomControl: false}).setView([52.1, 19.4], 6);
      L.control.zoom({position: 'bottomright'}).addTo(mtMap);
      mtBases = {
        map: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · przejazd OSRM'}),
        sat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {maxZoom: 19, attribution: 'Zdjęcia &copy; Esri, Maxar, Earthstar · przejazd OSRM'})};
      mtBases[plBase].addTo(mtMap);
      mtLayer = L.layerGroup().addTo(mtMap);
      mtMap.on('click', ({latlng}) => {
        if (mtLineDrag || Date.now() - mtDragEnd < 400) return;
        if (!mtPicking){ mtMapMenu(latlng); return; }
        const d = mtPicking; mtPicking = null; mtNotice('');
        mtClientForm({...d, lat: latlng.lat.toFixed(6), lng: latlng.lng.toFixed(6)}, d._link, d._addTo);
      });
      mtMap.on('mousemove', e => { if (!mtLineDrag) return; mtLineDrag.m.setLatLng(e.latlng); });
      mtMap.on('mouseup', e => mtLineDrop(e.latlng));
      document.addEventListener('mouseup', () => { if (mtLineDrag) mtLineDrop(mtLineDrag.m.getLatLng()); });
      document.addEventListener('touchend', () => { if (mtLineDrag) mtLineDrop(mtLineDrag.m.getLatLng()); });
    }
    setTimeout(() => { mtMap.invalidateSize(); mtDraw(); if (!mtFitted){ mtFitted = true; mtFit(); } }, 30);
  }).catch(() => mtNotice('Nie udało się wczytać mapy. Sprawdź połączenie z internetem i odśwież stronę.'));
}
function mtFit(){
  if (!mtMap) return;
  const xs = (S.clients || []).filter(mtHasXY).map(c => [Number(c.lat), Number(c.lng)]);
  if (xs.length) mtMap.fitBounds(xs, {padding: [35, 35], maxZoom: 14});
}
/* komunikat na mapie z przyciskiem „Cofnij” (np. po przeciągnięciu pinezki) */
function mtNoticeUndo(t, undo){
  const n = document.getElementById('mt-notice'); if (!n) return;
  n.innerHTML = `${esc(t)} <button type="button" class="link" data-mt-undo>Cofnij</button>`; n.hidden = false;
  mtNoticeUndo.fn = undo; clearTimeout(mtNotice.t); mtNotice.t = setTimeout(() => { n.hidden = true; mtNoticeUndo.fn = null; }, 8000);
}
document.addEventListener('click', e => { if (!e.target.closest('[data-mt-undo]') || !mtNoticeUndo.fn) return; const f = mtNoticeUndo.fn; mtNoticeUndo.fn = null; mtNotice(''); f(); toast('Cofnięto'); });
function mtNotice(t){ const n = document.getElementById('mt-notice'); if (!n) return; n.textContent = t; n.hidden = !t; clearTimeout(mtNotice.t); if (t && !mtPicking) mtNotice.t = setTimeout(() => { n.hidden = true; }, 5000); }

/* ---------- przejazd po drogach (OSRM) ----------
   Serwer tras odrzuca część zapytań, gdy przyjdzie ich kilkanaście naraz (wszystkie trasy przy otwarciu planera) –
   dlatego najwyżej 2 zapytania jednocześnie i do 4 prób z rosnącą przerwą; dopiero potem „linia poglądowa”. */
let mtRoadBusy = 0; const mtRoadWait = [];
const MT_OSRM = ['https://routing.openstreetmap.de/routed-car/route/v1/driving/', 'https://router.project-osrm.org/route/v1/driving/'];   // drugi serwer, gdy pierwszy nie odpowiada
/* wyznaczone przejazdy zapamiętane w przeglądarce (30 dni) – planer nie pyta serwera o trasy, które się nie zmieniły */
const MT_RC_KEY = 'mt-road-v1', MT_RC_TTL = 30 * 864e5;
let mtRC = null;
function mtRCLoad(){ if (mtRC) return mtRC; try { mtRC = JSON.parse(localStorage.getItem(MT_RC_KEY) || '{}') || {}; } catch(_){ mtRC = {}; } return mtRC; }
function mtRCGet(key){ const c = mtRCLoad()[key]; if (!c || Date.now() - c.at > MT_RC_TTL) return null; return {distance: c.d, duration: c.t, geometry: {coordinates: c.g}}; }
function mtRCPut(key, route){
  const rc = mtRCLoad(), g = mtSimplify(route.geometry.coordinates, 0.00025).map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]);
  rc[key] = {d: route.distance, t: route.duration, g, at: Date.now()};
  Object.keys(rc).sort((a, b) => rc[b].at - rc[a].at).slice(60).forEach(k => { delete rc[k]; });
  for (let i = 0; i < 3; i++){ try { localStorage.setItem(MT_RC_KEY, JSON.stringify(rc)); return; } catch(_){ const o = Object.keys(rc).sort((a, b) => rc[a].at - rc[b].at).slice(0, 10); if (!o.length) return; o.forEach(k => { delete rc[k]; }); } }
}
/* uproszczenie linii (Douglas-Peucker), tolerancja w stopniach (~25 m) – tysiące punktów z serwera → kilkaset, przebieg po drogach bez zmian */
function mtSimplify(pts, tol){
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const k = Math.cos((pts[0][1] || 50) * Math.PI / 180), st = [[0, pts.length - 1]];
  while (st.length){
    const [a, b] = st.pop(), ax = pts[a][0], ay = pts[a][1], dx = (pts[b][0] - ax) * k, dy = pts[b][1] - ay, L2 = dx * dx + dy * dy;
    let m = -1, md = tol * tol;
    for (let i = a + 1; i < b; i++){ const px = (pts[i][0] - ax) * k, py = pts[i][1] - ay;
      let d; if (!L2) d = px * px + py * py; else { const t = Math.max(0, Math.min(1, (px * dx + py * dy) / L2)), qx = px - t * dx, qy = py - t * dy; d = qx * qx + qy * qy; }
      if (d > md){ md = d; m = i; } }
    if (m > 0){ keep[m] = 1; st.push([a, m], [m, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function mtRoadQueue(res, done){ mtRoadWait.push({res, done, tries: 0}); mtRoadPump(); }
function mtRoadPump(){
  while (mtRoadBusy < 2 && mtRoadWait.length){
    const job = mtRoadWait.shift(); mtRoadBusy++;
    fetch(MT_OSRM[job.tries % MT_OSRM.length] + job.res.key + '?overview=full&geometries=geojson', {signal: AbortSignal.timeout(25000)})
      .then(x => { if (!x.ok) throw Error(); return x.json(); })
      .then(d => { if (d.code!=='Ok' || !d.routes || !d.routes[0]) throw Error(d.code || ''); Object.assign(job.res, {status: 'ready', data: d.routes[0]}); try { mtRCPut(job.res.key, d.routes[0]); } catch(_){} job.done(); })
      .catch(err => { job.tries++;
        if (job.tries < 4 && !/NoRoute|InvalidQuery/.test(String(err && err.message))) setTimeout(() => { mtRoadWait.push(job); mtRoadPump(); }, [1500, 4000, 9000][job.tries - 1]);
        else { job.res.status = 'error'; job.done(); } })
      .finally(() => { mtRoadBusy--; mtRoadPump(); });
  }
}
/* trasy jednorazowe: zwijanie sekcji, zakończenie i przywrócenie (migracja 093) */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-mt-fold],[data-mt-done],[data-mt-undone]'); if (!b) return;
  const d = b.dataset;
  if (d.mtFold){ if (d.mtFold==='one') mtFoldOne = !mtFoldOne; else mtFoldDone = !mtFoldDone; render(); return; }
  if (!P().manage) return;
  const id = d.mtDone || d.mtUndone, r = byId('routePlans', id); if (!r) return;
  try {
    await db.collection('routePlans').doc(id).update({doneAt: d.mtDone ? new Date().toISOString() : null});
    if (d.mtDone){ if (mtActive===id) mtActive = null; mtCalc.delete(id); toast(`Trasa „${r.name}” zakończona – jest w sekcji „Zakończone”`); }
    else toast(`Przywrócono trasę „${r.name}”`);
    render(); if (typeof mtDraw==='function') mtDraw();
  } catch(err){ handleWriteErr(err); }
});
/* „Ponów” przy trasie z linią poglądową */
document.addEventListener('click', e => { const b = e.target.closest('[data-mt-reroute]'); if (!b) return; mtCalc.delete(b.dataset.mtReroute); const r = mtRoutes().find(x => x.id===b.dataset.mtReroute); if (r){ document.querySelectorAll(`[data-mt-metric="${r.id}"]`).forEach(n => { n.innerHTML = mtMetric(r); }); mtDraw(); } });
function mtRoad(r){
  const pts = mtPoints(r), key = pts.map(p => p.lng.toFixed(5) + "," + p.lat.toFixed(5)).join(';');
  const prev = mtCalc.get(r.id);
  if (prev && prev.key===key) return prev;
  const cached = pts.length < 2 ? null : mtRCGet(key);
  const res = cached ? {key, status: 'ready', data: cached} : {key, status: pts.length < 2 ? 'empty' : 'loading'};
  mtCalc.set(r.id, res);
  if (res.status==='loading') mtRoadQueue(res, () => { if (mtCalc.get(r.id)===res){ document.querySelectorAll(`[data-mt-metric="${r.id}"]`).forEach(n => { n.innerHTML = mtMetric(r); }); mtDraw(); if (typeof dmDraw==='function') dmDraw(); } });
  return res;
}
function mtMetric(r){
  const x = mtRoad(r);
  if (x.status==='ready'){
    const mins = Math.round(x.data.duration / 60), kmR = x.data.distance / 1000;
    const rt = mtLinked(r), inv = rt && Number(rt.km) > 0 ? ` · do faktury ${new Intl.NumberFormat('pl-PL').format(rt.km)} km` : '';
    return `${kmR.toLocaleString('pl-PL', {maximumFractionDigits: 1})} km · ${mins >= 60 ? Math.floor(mins / 60) + ' godz. ' : ''}${mins % 60} min${inv}`;
  }
  if (x.status==='error') return `Przejazd niedostępny – linia poglądowa <span class="link" role="button" tabindex="0" data-mt-reroute="${esc(r.id)}">Ponów</span>`;
  return {empty: 'Ustaw co najmniej dwa punkty ze współrzędnymi', loading: 'Wyznaczanie przejazdu…'}[x.status];
}

/* ---------- rysowanie ---------- */
function mtDraw(){
  if (!mtMap || !mtLayer || mtPicking) return;
  mtLayer.clearLayers();
  const used = new Set();
  const shown = mtRoutes().filter(r => !mtHidden.has(r.id)).sort((a, b) => Number(a.id===mtActive) - Number(b.id===mtActive));
  shown.forEach(r => {
    const pts = mtPoints(r), calc = mtRoad(r), col = mtColor(r);
    const coords = calc.data ? calc.data.geometry.coordinates.map(([lng, lat]) => [lat, lng]) : pts.map(p => [p.lat, p.lng]);
    const act = r.id===mtActive;
    if (coords.length > 1){
      const line = L.polyline(coords, {color: col, weight: act ? 6 : 4, opacity: .88, dashArray: calc.data ? null : '6 8', interactive: act}).addTo(mtLayer);
      if (act){
        // wybrana trasa: złap linię i przeciągnij – powstaje punkt przejazdowy (trasa pojedzie przez to miejsce)
        L.polyline(coords, {color: col, weight: 22, opacity: 0, interactive: true, className: 'mt-grab'}).addTo(mtLayer)
          .on('mousedown', e => mtLineStart(r, e)).on('click', e => { L.DomEvent.stopPropagation(e); if (Date.now() - mtDragEnd < 400) return; const v = mtViaInsert(r, e.latlng); if (v) mtSaveVia(r, v); });
      }
    }
    if (act) pts.filter(p => p.via).forEach(p => mtViaMarker(r, p));
    const lab = {};
    pts.filter(p => !p.via).forEach(p => { used.add(p.c.id); (lab[p.c.id] = lab[p.c.id] || []).push(p.lab); });
    Object.entries(lab).forEach(([cid, ls]) => mtMarker(mtClient(cid), col, ls.join('/'), r));
  });
  (S.clients || []).filter(c => mtHasXY(c) && !used.has(c.id)).forEach(c => mtMarker(c, '#516579', '•'));
}
function mtMarker(c, color, label, r){
  const pin = L.divIcon({className: '', html: `<span class="mt-pin" style="background:${esc(color)}">${esc(label)}</span>`, iconSize: [30, 30], iconAnchor: [15, 15]});
  // pinezkę klienta łapiesz myszką (albo palcem) i przeciągasz – jak w Mapach Google; zapis od razu, z możliwością cofnięcia
  const m = L.marker([Number(c.lat), Number(c.lng)], {icon: pin, title: c.name, alt: c.name, draggable: !mtPicking, autoPan: true}).addTo(mtLayer);
  const act = mtPlan(mtActive);
  m.on('dragstart', () => { mtMap.closePopup(); });
  m.on('dragend', () => { const ll = m.getLatLng(), prev = {lat: Number(c.lat), lng: Number(c.lng)};
    mtDragEnd = Date.now();
    mtWrite(() => db.collection('clients').doc(c.id).update({lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6)}))
      .then(() => mtNoticeUndo(`Przesunięto „${c.name}”.`, () => mtWrite(() => db.collection('clients').doc(c.id).update(prev)))); });
  m.bindPopup(`<div class="mt-pop"><b>${esc(c.name)}</b>${c.address ? `<br>${esc(c.address)}` : ''}${r ? `<br><span class="muted small">${esc(r.name)}</span>` : ''}
    <div class="mt-pop-a"><button type="button" class="small" data-mt-edit-client="${esc(c.id)}">Edytuj klienta</button>${act ? `<button type="button" class="small primary" data-mt-add-stop="${esc(c.id)}">Dodaj do „${esc(act.name)}”</button>` : ''}</div></div>`);
  m.on('click', () => { if (mtPicking) mtMap.fire('click', {latlng: m.getLatLng()}); });
}
/* punkt przejazdowy wybranej trasy: przeciągnij albo usuń */
function mtViaMarker(r, p){
  const ic_ = L.divIcon({className: '', html: '<span class="mt-via"></span>', iconSize: [18, 18], iconAnchor: [9, 9]});
  const m = L.marker([p.lat, p.lng], {icon: ic_, draggable: true, title: 'Punkt przejazdowy', alt: 'Punkt przejazdowy', zIndexOffset: 500}).addTo(mtLayer);
  m.on('dragend', () => { const ll = m.getLatLng(), via = mtVia(r).slice(); via[p.vi] = {...via[p.vi], lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6)}; mtDragEnd = Date.now(); mtSaveVia(r, via); });
  m.bindPopup(`<div class="mt-pop"><b>Punkt przejazdowy</b><br><span class="muted small">Trasa „${esc(r.name)}” jedzie przez to miejsce – tu się nie zatrzymuje. Przeciągnij, żeby zmienić drogę.</span>
    <div class="mt-pop-a"><button type="button" class="small" data-mt-via-del="${esc(r.id)}|${p.vi}">Usuń punkt przejazdowy</button></div></div>`);
}
/* przeciąganie linii trasy */
function mtLineStart(r, e){
  if (mtPicking || !e.latlng) return;
  L.DomEvent.stop(e); mtMap.dragging.disable();
  const ic_ = L.divIcon({className: '', html: '<span class="mt-via drag"></span>', iconSize: [18, 18], iconAnchor: [9, 9]});
  mtLineDrag = {r, from: e.latlng, m: L.marker(e.latlng, {icon: ic_, interactive: false}).addTo(mtLayer)};
}
function mtLineDrop(ll){
  const d = mtLineDrag; if (!d) return;
  mtLineDrag = null; mtMap.dragging.enable();
  const moved = mtMap.latLngToContainerPoint(ll).distanceTo(mtMap.latLngToContainerPoint(d.from));
  if (moved < 6){ d.m.remove(); return; }   // to było kliknięcie, nie przeciągnięcie
  mtDragEnd = Date.now();
  const via = mtViaInsert(d.r, d.from); if (!via) return;
  const i = via.findIndex(v => v.lat===+d.from.lat.toFixed(6) && v.lng===+d.from.lng.toFixed(6));
  if (i >= 0) via[i] = {...via[i], lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6)};
  mtSaveVia(d.r, via);
}
/* klik w puste miejsce na mapie: nowy klient albo przystanek w tym miejscu */
function mtMapMenu(ll, label){
  const act = mtPlan(mtActive);
  L.popup().setLatLng(ll).setContent(`<div class="mt-pop"><b>${label ? esc(label) : 'To miejsce'}</b><br><span class="muted small" id="mt-rev">${label ? '' : `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`}</span>
    <div class="mt-pop-a"><button type="button" class="small" data-mt-here="${ll.lat.toFixed(6)},${ll.lng.toFixed(6)}">Dodaj klienta tutaj</button>${act ? `<button type="button" class="small primary" data-mt-here="${ll.lat.toFixed(6)},${ll.lng.toFixed(6)}" data-mt-here-route="${esc(act.id)}">Dodaj jako przystanek do „${esc(act.name)}”</button>` : ''}</div></div>`).openOn(mtMap);
  if (!label) mtReverse(ll.lat, ll.lng).then(a => { const el = document.getElementById('mt-rev'); if (el && a) el.textContent = a; });
}
async function mtReverse(lat, lng){
  try {
    const x = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&limit=1`, {signal: AbortSignal.timeout(8000)});
    if (!x.ok) return '';
    const f = ((await x.json()).features || [])[0]; if (!f) return '';
    const p = f.properties || {};
    return [p.street ? [p.street, p.housenumber].filter(Boolean).join(' ') : p.name, p.postcode, p.city || p.town || p.village, p.country].filter(Boolean).join(', ');
  } catch(_){ return ''; }
}

/* ---------- strona ---------- */
function viewRouteMap(){
  if (!mtOn() && dbState!=='live') return `<div class="pl pl-loading"><div class="pl-load">Wczytywanie planera…</div></div>`;
  if (!mtOn()) return `<div class="bar"><h2>Planer tras</h2></div><div class="panel empty"><p>${P().manage ? 'Planer tras wymaga jednorazowego uruchomienia migracji <b>059–062</b> w Supabase.' : 'Planer tras widzi kierownik floty.'}</p></div>`;
  if (!mtActive || !mtPlan(mtActive) || mtPlan(mtActive).doneAt) mtActive = (mtRoutes()[0] || {}).id || null;
  setTimeout(mtMount, 0);
  const nC = (S.clients || []).length, nR = mtRoutes().length;
  return `<div class="pl">
    <div class="pl-map"><div id="mt-slot"></div></div>
    <div class="pl-top">
      <button type="button" class="pl-back" data-pl-back title="Wróć do aplikacji">${ic('back')}<span>Emage FLEET</span></button>
      <div class="pl-search">${ic('search')}<input id="pl-q" type="search" autocomplete="off" placeholder="Szukaj adresu, miejscowości albo klienta" value="${esc(plQ)}" aria-label="Szukaj na mapie"><div class="pl-res" id="pl-res" data-morph-keep hidden></div></div>
    </div>
    <aside class="pl-panel ${plPanel ? '' : 'shut'} ${plMode!=='mapa' ? 'wide' : ''}" id="mt-panel">
      <button type="button" class="pl-fold" data-pl-fold aria-label="${plPanel ? 'Zwiń panel' : 'Rozwiń panel'}" title="${plPanel ? 'Zwiń panel' : 'Rozwiń panel'}"><span class="pl-handle"></span>${ic('chev')}</button>
      <div class="pl-body">
        <div class="seg pl-modes">${[['mapa', 'Mapa'], ['koszty', 'Koszty'], ...(P().manage ? [['kalk', 'Kalkulator']] : [])].map(([k, l]) => `<button type="button" class="${plMode===k ? 'on' : ''}" data-pl-mode="${k}">${l}</button>`).join('')}</div>
        ${plMode==='kalk' && P().manage ? plKalkMode() : plMode==='koszty' ? plCostsMode() : `<div class="seg mt-tabs"><button type="button" class="${mtTab==='routes' ? 'on' : ''}" data-mt-tab="routes">Trasy · ${nR}</button><button type="button" class="${mtTab==='clients' ? 'on' : ''}" data-mt-tab="clients">Klienci · ${nC}</button></div>
        ${mtTab==='routes' ? mtRoutesPanel() : mtClientsPanel()}`}
      </div>
    </aside>
    <div class="pl-tools">
      <button type="button" class="pl-tb" data-pl-base title="${plBase==='sat' ? 'Pokaż mapę' : 'Pokaż zdjęcia satelitarne'}">${plBase==='sat' ? 'Mapa' : 'Satelita'}</button>
      <button type="button" class="pl-tb" data-pl-me title="Moja lokalizacja" aria-label="Moja lokalizacja">${ic('pin')}</button>
      <button type="button" class="pl-tb" data-mt-fit title="Pokaż wszystkie punkty" aria-label="Pokaż wszystkie punkty">${ic('expand')}</button>
    </div>
    <div id="mt-notice" class="mt-notice pl-notice" role="status" data-morph-keep hidden></div>
  </div>`;
}
/* wyszukiwarka na mapie: najpierw klienci z kartoteki (od razu), potem adresy (po chwili albo Enter) */
let plTimer = null, plSeq = 0;
function plShowRes(html){ const box = document.getElementById('pl-res'); if (!box) return; box.innerHTML = html; box.hidden = !html; }
function plLocal(q){
  const t = q.trim().toLocaleLowerCase('pl'); if (t.length < 2) return [];
  return (S.clients || []).filter(c => (c.name + ' ' + (c.address || '')).toLocaleLowerCase('pl').includes(t)).slice(0, 5);
}
function plRender(q, addr, busy){
  const cs = plLocal(q);
  const h = cs.map(c => `<button type="button" class="pl-ri" data-pl-client="${esc(c.id)}">${ic('user')}<span><b>${esc(c.name)}</b><span class="sub">${esc(c.address || 'klient')}${mtHasXY(c) ? '' : ' · bez punktu'}</span></span></button>`).join('')
    + (addr || []).map(r => `<button type="button" class="pl-ri" data-pl-addr="${r.lat},${r.lng}" data-pl-label="${esc(r.label)}">${ic('pin')}<span>${esc(r.label)}</span></button>`).join('')
    + (busy ? '<div class="pl-rm muted small">Szukam adresu…</div>' : (!cs.length && addr && !addr.length ? '<div class="pl-rm muted small">Nie znaleziono. Sprawdź pisownię albo kliknij miejsce na mapie.</div>' : ''));
  plShowRes(h);
}
async function plSearch(q){
  const my = ++plSeq;
  if (q.trim().length < 3){ plRender(q); return; }
  plRender(q, null, true);
  const {res} = await mtGeocode(q.trim());
  if (my===plSeq) plRender(q, res.slice(0, 5));
}
document.addEventListener('input', e => {
  if (e.target.id!=='pl-q') return;
  plQ = e.target.value; clearTimeout(plTimer); plSeq++;
  plRender(plQ);
  if (plQ.trim().length >= 4) plTimer = setTimeout(() => plSearch(plQ), 700);
});
document.addEventListener('keydown', e => {
  if (e.target.id==='pl-q' && e.key==='Enter'){ e.preventDefault(); clearTimeout(plTimer); plSearch(plQ); }
  if (e.target.id==='pl-q' && e.key==='Escape'){ plShowRes(''); e.target.blur(); }
});
document.addEventListener('click', e => {
  if (!e.target.closest('.pl-search')) plShowRes('');
  const t = e.target.closest('[data-pl-client],[data-pl-addr],[data-pl-back],[data-pl-fold],[data-pl-base],[data-pl-me]'); if (!t) return;
  const d = t.dataset;
  if (d.plClient){ const c = mtClient(d.plClient); plShowRes(''); if (!c) return;
    if (mtHasXY(c) && mtMap){ mtMap.setView([Number(c.lat), Number(c.lng)], 16); mtNotice(c.name + (c.address ? ' · ' + c.address : '')); } else mtClientForm(c); return; }
  if (d.plAddr){ const [lat, lng] = d.plAddr.split(',').map(Number); plShowRes(''); if (!mtMap) return;
    mtMap.setView([lat, lng], 17); if (plTmp) plTmp.remove();
    plTmp = L.circleMarker([lat, lng], {radius: 9, color: '#c0263d', weight: 3, fillColor: '#fff', fillOpacity: 1}).addTo(mtMap);
    setTimeout(() => mtMapMenu({lat, lng}, d.plLabel), 50); return; }
  if ('plBack' in d){ location.hash = plPrev && plPrev!=='mapa-tras' ? plPrev : 'pulpit'; return; }
  if ('plFold' in d){ plPanel = !plPanel; render(); setTimeout(() => mtMap && mtMap.invalidateSize(), 260); return; }
  if ('plBase' in d){ if (!mtMap || !mtBases) return; mtMap.removeLayer(mtBases[plBase]); plBase = plBase==='sat' ? 'map' : 'sat'; mtBases[plBase].addTo(mtMap); try { localStorage.setItem('ef-pl-base', plBase); } catch(_){} render(); return; }
  if ('plMe' in d){
    if (!navigator.geolocation){ mtNotice('Ta przeglądarka nie udostępnia lokalizacji.'); return; }
    mtNotice('Sprawdzam lokalizację…');
    navigator.geolocation.getCurrentPosition(pos => { const ll = [pos.coords.latitude, pos.coords.longitude];
      if (plMe) plMe.remove(); plMe = L.circleMarker(ll, {radius: 8, color: '#fff', weight: 3, fillColor: '#2260d5', fillOpacity: 1}).addTo(mtMap);
      mtMap.setView(ll, 14); mtNotice(''); }, () => mtNotice('Brak zgody na lokalizację albo nie udało się jej ustalić.'), {timeout: 10000}); }
});

function mtRoutesPanel(){
  const R = mtRoutes(), sel = mtPlan(mtActive);
  const head = `<div class="mt-row"><h4>Zaplanowane trasy</h4><button type="button" class="small primary" data-mt-new-plan>${ic('plus')}Nowa trasa</button></div>`;
  if (!R.length && !mtAllRoutes().length) return head + `<p class="muted">Nie ma jeszcze zaplanowanych tras. Kliknij „Nowa trasa”, nazwij ją, a potem dodawaj przystanki z listy klientów albo klikając w mapę.</p>`;
  const card = r => { const rt = mtLinked(r);
    return `<div class="mt-card ${r.id===mtActive ? 'sel' : ''}"><input type="checkbox" data-mt-show="${esc(r.id)}" aria-label="Pokaż ${esc(r.name)} na mapie" ${mtHidden.has(r.id) ? '' : 'checked'}>
      <span class="mt-dot" style="background:${esc(mtColor(r))}"></span><button type="button" class="mt-plain" data-mt-sel="${esc(r.id)}"><b>${esc(r.name)}</b>${rt ? ` <span class="pill info">${esc(rt.code)}</span>` : (S.transportOrders || []).some(o => o.planId===r.id) ? ' <span class="pill">zlecenie</span>' : ' <span class="pill off">szkic</span>'}<span class="sub" data-mt-metric="${esc(r.id)}">${mtMetric(r)}</span></button>${rt ? '' : `<button type="button" class="small ghost mt-end" data-mt-done="${esc(r.id)}" title="Zakończ trasę jednorazową – zniknie z mapy i trafi do „Zakończonych”">Zakończ</button>`}</div>`; };
  const fixed = R.filter(r => mtLinked(r)), once = R.filter(r => !mtLinked(r)), done = mtAllRoutes().filter(r => r.doneAt);
  const fold = (key, open, title, n, body) => `<div class="mt-grp"><button type="button" class="mt-grp-h" data-mt-fold="${key}" aria-expanded="${open}">${open ? '▾' : '▸'} ${title} <span class="muted">(${n})</span></button>${open ? body : ''}</div>`;
  const list = (fixed.length ? `<div class="mt-grp"><div class="mt-grp-h static">Trasy stałe <span class="muted">(${fixed.length})</span></div>${fixed.map(card).join('')}</div>` : '')
    + (once.length ? fold('one', !mtFoldOne, 'Trasy jednorazowe – ze zleceń i szkice', once.length, once.map(card).join('')) : '')
    + (done.length ? fold('done', !mtFoldDone, 'Zakończone', done.length, done.map(r => `<div class="mt-card done"><span class="mt-dot" style="background:${esc(mtColor(r))}"></span><span class="mt-plain"><b>${esc(r.name)}</b><span class="sub">zakończona ${esc(fdate(String(r.doneAt).slice(0, 10)))}</span></span><span class="mt-done-acts"><button type="button" class="small ghost" data-mt-undone="${esc(r.id)}">Przywróć</button><button type="button" class="small ghost danger" data-mt-plan-edit="${esc(r.id)}">Usuń…</button></span></div>`).join('')) : '');
  if (!sel) return head + list;
  const st = mtStops(sel), cs = (S.clients || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'pl')), rt = mtLinked(sel);
  const opt = v => `<option value="">— nie ustawiony —</option>${cs.map(c => `<option value="${esc(c.id)}" ${c.id===v ? 'selected' : ''}>${esc(c.name)}${c.address ? ' · ' + esc(c.address) : ''}</option>`).join('')}`;
  if (mtSub==='koszty') mtSub = 'trasa';
  if (mtSub!=='trasa') return head + list + `<section class="mt-detail"><div class="mt-row"><b>${esc(sel.name)}</b><button type="button" class="small" data-mt-plan-edit="${esc(sel.id)}">Ustawienia</button></div>
    <div class="seg mt-sub">${[['trasa', 'Trasa'], ['czas', 'Czas i godziny']].map(([k, l]) => `<button type="button" class="${mtSub===k ? 'on' : ''}" data-mt-sub="${k}">${l}</button>`).join('')}</div>
    ${mtTimePanel(sel)}</section>`;
  return head + list + `<section class="mt-detail"><div class="mt-row"><b>${esc(sel.name)}</b><span><input type="color" class="mt-color" data-mt-color="${esc(sel.id)}" value="${esc(mtColor(sel))}" aria-label="Kolor trasy na mapie"> <button type="button" class="small" data-mt-plan-edit="${esc(sel.id)}">Ustawienia</button></span></div>
    <div class="seg mt-sub">${[['trasa', 'Trasa'], ['czas', 'Czas i godziny']].map(([k, l]) => `<button type="button" class="${mtSub===k ? 'on' : ''}" data-mt-sub="${k}">${l}</button>`).join('')}</div>
    <div class="mt-assign">${rt ? `Przypisana do trasy <b>${esc(rt.code)} ${esc(rt.name)}</b>. Przystanki z planu widzi kierowca tej trasy.` : 'Szkic – nieprzypisany do trasy. <button type="button" class="link" data-mt-plan-edit="' + esc(sel.id) + '">Przypisz albo utwórz trasę</button>'}</div>
    <label class="mt-lbl">Start<select data-mt-start="${esc(sel.id)}">${opt(sel.startClientId)}</select></label>
    <label class="mt-lbl">Koniec<select data-mt-end="${esc(sel.id)}">${opt(sel.endClientId)}</select></label>
    <div class="mt-row"><h4>Przystanki</h4><span class="muted small">${st.some(s => s.off) ? `${st.filter(s => !s.off).length} z ${st.length} aktywnych · <button type="button" class="link" data-mt-all-on="${esc(sel.id)}">zaznacz wszystkie</button>` : st.length}</span></div>
    ${(() => { let n = 0; return st.map((s, i) => { const c = mtClient(s.clientId), ok = mtHasXY(c), num = s.off ? '–' : ++n;
      return `<div class="mt-stop ${s.off ? 'off' : ''}" draggable="true" data-mt-drag="${esc(s.id)}" title="Złap i przeciągnij, żeby zmienić kolejność"><span class="mt-grip" aria-hidden="true">⋮⋮</span><input type="checkbox" class="mt-on" data-mt-on="${esc(s.id)}" ${s.off ? '' : 'checked'} title="${s.off ? 'Klient nieaktywny – zaznacz, żeby wrócił na trasę' : 'Odznacz, gdy klient chwilowo nie zamawia'}" aria-label="Klient aktywny na trasie"><span class="mt-n">${num}</span><span class="mt-lab"><b>${esc(c ? c.name : '?')}</b>${s.off ? '<span class="sub">nieaktywny – pominięty na trasie</span>' : ''}${!ok ? `<span class="sub warn-t">bez punktu na mapie – <button type="button" class="link" data-mt-edit-client="${esc(s.clientId)}">ustaw</button></span>` : ''}</span>
        <button type="button" class="small ghost icon" data-mt-up="${esc(s.id)}" aria-label="W górę" ${i ? '' : 'disabled'}>↑</button><button type="button" class="small ghost icon" data-mt-down="${esc(s.id)}" aria-label="W dół" ${i < st.length - 1 ? '' : 'disabled'}>↓</button><button type="button" class="small ghost icon" data-mt-del="${esc(s.id)}" aria-label="Usuń przystanek">✕</button></div>`; }).join(''); })() || '<p class="muted small">Dodaj przystanek z listy, kliknij klienta na mapie albo kliknij w puste miejsce mapy.</p>'}
    <div class="mt-add"><select id="mt-add-sel" aria-label="Klient do dodania"><option value="">Dodaj przystanek…</option>${cs.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select><button type="button" class="small" data-mt-add>${ic('plus')}Dodaj</button></div>
    <p class="muted small">Kliknij w mapę, żeby dodać klienta albo przystanek w tym miejscu. Pinezkę klienta złap i przeciągnij, żeby poprawić miejsce. Złap linię wybranej trasy i przeciągnij, żeby poprowadzić ją inną drogą${mtVia(sel).length ? ` (punkty przejazdowe: ${mtVia(sel).length} – <button type="button" class="link" data-mt-via-clear="${esc(sel.id)}">usuń wszystkie</button>)` : ''}.${rt ? ' Godzinę, telefon i uwagi przystanku zmienisz w Trasy → Przystanki.' : ''}</p>
    <div class="mt-row"><button type="button" class="small" data-mt-retry="${esc(sel.id)}">Przelicz przejazd</button><button type="button" class="small ghost" data-mt-plan-copy="${esc(sel.id)}">Kopiuj</button>${typeof trOn==='function' && trOn() ? `<button type="button" class="small primary" data-tr-plan="${esc(sel.id)}">${ic('pin')}Śledzenie dla klientów</button>` : ''}${rt ? `<button type="button" class="small ghost" data-stops="${esc(rt.id)}">Przystanki – szczegóły</button>` : ''}</div></section>`;
}
/* ustawienia planu: nazwa, kolor, przypisanie do trasy (istniejąca / nowa / szkic), usuń */
function mtPlanForm(r = {}){
  const free = S.routes.filter(x => x.active!==false && !(S.routePlans || []).some(p => p.routeId===x.id && p.id!==r.id)).sort((a, b) => String(a.code).localeCompare(String(b.code), 'pl'));
  const mode = r.routeId ? 'route' : 'none';
  editing = {col: 'mt-plan', id: r.id || null, base: {}, special: () => mtSavePlanForm(r), mtPlanR: r};
  $('#dlg-title').textContent = r.id ? 'Ustawienia trasy' : 'Nowa trasa na mapie';
  $('#dlg-body').innerHTML = `<div class="field full"><label for="mt-p-name">Nazwa *</label><input id="mt-p-name" maxlength="80" value="${esc(r.name || '')}" placeholder="np. Czechy – poniedziałek"></div>
    <div class="field"><label for="mt-p-color">Kolor na mapie</label><input id="mt-p-color" type="color" value="${esc(r.color || MT_COLORS[(S.routePlans || []).length % MT_COLORS.length])}"></div>
    <div class="field full"><span class="label">Przypisanie</span>
      <div class="seg mt-mode">${[['none', 'Szkic (bez trasy)'], ['route', 'Istniejąca trasa'], ['new', 'Nowa trasa']].map(([k, l]) => `<button type="button" class="${mode===k ? 'on' : ''}" data-mt-mode="${k}">${l}</button>`).join('')}</div>
      <input type="hidden" id="mt-p-mode" value="${mode}"></div>
    <div class="field full mt-m mt-m-route" ${mode==='route' ? '' : 'hidden'}><label for="mt-p-route">Trasa z zakładki Trasy</label><select id="mt-p-route"><option value="">— wybierz —</option>${free.map(x => `<option value="${esc(x.id)}" ${x.id===r.routeId ? 'selected' : ''}>${esc(x.code)} ${esc(x.name)}${mtRStops(x.id).length ? ` (ma ${mtRStops(x.id).length} przyst.)` : ''}</option>`).join('')}</select></div>
    <div class="field mt-m mt-m-new" hidden><label for="mt-p-code">Kod nowej trasy *</label><input id="mt-p-code" maxlength="20" placeholder="np. 260K"></div>
    <div class="field mt-m mt-m-new" hidden><label for="mt-p-km">Km do faktury</label><input id="mt-p-km" type="number" min="0" step="1" inputmode="numeric"></div>
    <div class="field full"><span class="muted small">Po przypisaniu przystanki z mapy stają się przystankami tej trasy – kierowca z tą trasą w grafiku zobaczy je w telefonie z nawigacją. Nowa trasa pojawi się też w zakładce Trasy i w grafiku. Usunięcie planu nie usuwa trasy ani grafiku.</span></div>
    <div class="warnline" id="dlg-warn" hidden></div>`;
  $('#dlg-save').textContent = r.id ? 'Zapisz' : 'Utwórz';
  $('#dlg-del').hidden = !r.id;
  $('#scrim').hidden = false;
  setTimeout(() => $('#mt-p-name')?.focus(), 30);
}
async function mtSavePlanForm(r){
  const w = $('#dlg-warn'), warn = t => { w.textContent = t; w.hidden = false; };
  const name = $('#mt-p-name').value.trim(), color = $('#mt-p-color').value, mode = $('#mt-p-mode').value;
  if (!name){ $('#mt-p-name').focus(); return warn('Wpisz nazwę trasy.'); }
  let routeId = null;
  if (mode==='route'){ routeId = $('#mt-p-route').value || null; if (!routeId) return warn('Wybierz trasę z listy albo zmień na „Szkic”.'); }
  if (mode==='new'){
    const code = $('#mt-p-code').value.trim(); if (!code){ $('#mt-p-code').focus(); return warn('Wpisz kod nowej trasy, np. 260K.'); }
    if (S.routes.some(x => String(x.code).trim().toUpperCase()===code.toUpperCase())) return warn(`Trasa o kodzie ${code} już jest – wybierz „Istniejąca trasa”.`);
  }
  // przypięcie do trasy, która ma już przystanki spoza planu – potwierdź zastąpienie
  if (routeId && routeId!==r.routeId){
    const ex = mtRStops(routeId), mine = new Set(mtStops(r).map(s => s.clientId));
    const other = ex.filter(x => !x.clientId || !mine.has(x.clientId));
    if (other.length && editing.mtConfirm!==routeId){ editing.mtConfirm = routeId; return warn(`Trasa ${byId('routes', routeId).code} ma już ${ex.length} ${isPlural(ex.length, 'przystanek', 'przystanki', 'przystanków')} (np. ${other.slice(0, 3).map(x => x.client).join(', ')}). Zostaną zastąpione przystankami z tego planu. Kliknij „Zapisz” jeszcze raz, żeby potwierdzić.`); }
  }
  const btn = $('#dlg-save'); btn.disabled = true;
  try {
    if (mode==='new'){
      const ref = db.collection('routes').doc(), km = $('#mt-p-km').value;
      await ref.set({code: $('#mt-p-code').value.trim(), name, km: km==='' ? null : Number(km), active: true, loading: false, tacho: false});
      routeId = ref.id;
    }
    const patch = {name, color, routeId};
    if (r.id) await mtSavePlan(r, patch);
    else { const ref = db.collection('routePlans').doc(); await ref.set({...patch, stops: [], via: []}); mtActive = ref.id; mtTab = 'routes'; }
    closeForm(); toast(r.id ? 'Zapisano trasę' : 'Utworzono trasę – dodaj przystanki');
    render();
  } catch(err){ handleWriteErr(err); }
  finally { btn.disabled = false; }
}
async function mtDelPlan(r){
  if (editing.mtDelArmed!==r.id){ editing.mtDelArmed = r.id; const w = $('#dlg-warn'); w.textContent = `Usunąć plan „${r.name}” z mapy?${mtLinked(r) ? ` Trasa ${mtLinked(r).code}, jej przystanki i grafik zostaną bez zmian.` : ''} Kliknij „Usuń” jeszcze raz.`; w.hidden = false; return; }
  try { await db.collection('routePlans').doc(r.id).delete(); mtCalc.delete(r.id); if (mtActive===r.id) mtActive = null; closeForm(); toast('Usunięto plan trasy'); render(); } catch(err){ handleWriteErr(err); }
}
document.addEventListener('click', e => {
  if (!editing || editing.col!=='mt-plan') return;
  if (e.target.closest('#dlg-del') && editing.mtPlanR && editing.mtPlanR.id){ e.preventDefault(); e.stopImmediatePropagation(); mtDelPlan(editing.mtPlanR); return; }
  const m = e.target.closest('[data-mt-mode]'); if (!m) return;
  $('#mt-p-mode').value = m.dataset.mtMode;
  document.querySelectorAll('[data-mt-mode]').forEach(b => b.classList.toggle('on', b===m));
  document.querySelectorAll('.mt-m').forEach(x => { x.hidden = !x.classList.contains('mt-m-' + m.dataset.mtMode); });
  $('#dlg-warn').hidden = true; editing.mtConfirm = null;
}, true);
function mtClientsPanel(){
  const q = mtFilter.trim().toLocaleLowerCase('pl');
  const xs = (S.clients || []).filter(c => (c.name + ' ' + (c.address || '')).toLocaleLowerCase('pl').includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  return `<div class="mt-row"><input type="search" id="mt-filter" placeholder="Szukaj nazwy lub adresu" value="${esc(mtFilter)}" aria-label="Szukaj klientów"><button type="button" class="small primary" data-mt-new-client>${ic('plus')}Klient</button></div>
    ${xs.map(c => `<div class="mt-card"><button type="button" class="mt-plain" data-mt-locate="${esc(c.id)}"><b>${esc(c.name)}</b><span class="sub">${esc(c.address || '')}${mtHasXY(c) ? '' : ' · <span class="warn-t">bez punktu na mapie</span>'}</span></button><button type="button" class="small ghost" data-mt-edit-client="${esc(c.id)}">Edytuj</button></div>`).join('')
      || `<p class="muted">${(S.clients || []).length ? 'Brak pasujących klientów.' : 'Dodaj pierwszego klienta albo magazyn – potem ustawisz go jako start, koniec albo przystanek trasy.'}</p>`}`;
}

/* ---------- klient: formularz (okno aplikacji) ---------- */
function mtClientForm(c = {}, linkStop, addTo){
  editing = {col: 'mt-client', id: c.id || null, base: {}, special: () => mtSaveClient(c, linkStop, addTo)};
  $('#dlg-title').textContent = c.id ? 'Edytuj klienta' : 'Dodaj klienta';
  $('#dlg-body').innerHTML = `<div class="field full"><label for="mt-c-name">Nazwa *</label><input id="mt-c-name" maxlength="100" value="${esc(c.name || '')}" required></div>
    <div class="field full"><label for="mt-c-addr">Adres</label><input id="mt-c-addr" maxlength="200" value="${esc(c.address || '')}" placeholder="ulica, numer, miasto"></div>
    <div class="field full mt-row"><button type="button" class="small" data-mt-lookup>Szukaj adresu</button><button type="button" class="small" data-mt-pick>Wskaż na mapie</button></div>
    <div class="field full mt-results" id="mt-results" aria-live="polite"></div>
    <div class="field"><label for="mt-c-lat">Szerokość</label><input id="mt-c-lat" type="number" step="any" min="-90" max="90" value="${esc(c.lat ?? '')}"></div>
    <div class="field"><label for="mt-c-lng">Długość</label><input id="mt-c-lng" type="number" step="any" min="-180" max="180" value="${esc(c.lng ?? '')}"></div>
    <div class="field"><label for="mt-c-phone">Telefon</label><input id="mt-c-phone" type="tel" value="${esc(c.phone || '')}"></div>
    <div class="field"><label for="mt-c-note">Uwagi</label><input id="mt-c-note" value="${esc(c.note || '')}" placeholder="np. rampa od tyłu"></div>
    <div class="field full"><span class="muted small">Adres szuka wyszukiwarka Photon (OpenStreetMap). Wybranie wyniku albo kliknięcie na mapie ustawia współrzędne.</span></div>
    <div class="warnline" id="dlg-warn" hidden></div>`;
  $('#dlg-save').textContent = 'Zapisz klienta';
  $('#dlg-del').hidden = !c.id;
  $('#scrim').hidden = false;
  editing.mtDel = c.id ? () => mtDelClient(c) : null;
  editing.mtDraft = c; editing.mtLink = linkStop; editing.mtAddTo = addTo;
  if (addTo && mtPlan(addTo)) $('#dlg-title').textContent = `Nowy przystanek · ${mtPlan(addTo).name}`;
  setTimeout(() => $('#mt-c-name')?.focus(), 30);
}
const mtFormData = () => ({name: $('#mt-c-name').value.trim(), address: $('#mt-c-addr').value.trim(), lat: $('#mt-c-lat').value, lng: $('#mt-c-lng').value, phone: $('#mt-c-phone').value.trim(), note: $('#mt-c-note').value.trim()});
async function mtSaveClient(c, linkStop, addTo){
  const d = mtFormData(), w = $('#dlg-warn'), warn = t => { w.textContent = t; w.hidden = false; };
  if (!d.name){ $('#mt-c-name').focus(); return warn('Wpisz nazwę klienta.'); }
  const lat = d.lat==='' ? null : Number(d.lat), lng = d.lng==='' ? null : Number(d.lng);
  if ((lat==null) !== (lng==null) || (lat!=null && (!(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)))) return warn('Uzupełnij obie współrzędne albo wybierz adres z wyszukiwarki.');
  const btn = $('#dlg-save'); btn.disabled = true;
  try {
    const ref = c.id ? db.collection('clients').doc(c.id) : db.collection('clients').doc();
    await ref.set({name: d.name, address: d.address || null, lat, lng, phone: d.phone || null, note: d.note || null});
    if (addTo && mtPlan(addTo)){ const r = mtPlan(addTo); await mtSavePlan(r, {stops: [...mtStops(r), {id: newId(), clientId: ref.id}]}); }
    else if (c.id) for (const r of mtRoutes().filter(r => r.routeId && mtStops(r).some(s => s.clientId===c.id))) await mtSyncRoute(mtPlan(r.id));   // nowa nazwa/adres → przystanki trasy
    closeForm(); toast(c.id ? 'Zapisano klienta' : 'Dodano klienta');
    if (mtMap && lat!=null) mtMap.setView([lat, lng], Math.max(mtMap.getZoom(), 13));
    render();
  } catch(err){ handleWriteErr(err); }
  finally { btn.disabled = false; }
}
async function mtDelClient(c){
  const used = mtAllRoutes().filter(r => r.startClientId===c.id || r.endClientId===c.id || mtStops(r).some(s => s.clientId===c.id));
  if (!mtDelClient.armed || mtDelClient.armed!==c.id){ mtDelClient.armed = c.id; const w = $('#dlg-warn'); w.textContent = used.length ? `Klient jest na trasach: ${used.map(r => r.name).join(', ')} – zniknie z nich. Kliknij „Usuń” jeszcze raz.` : 'Kliknij „Usuń” jeszcze raz, żeby usunąć klienta.'; w.hidden = false; return; }
  mtDelClient.armed = null;
  try {
    for (const r of used){ const patch = {stops: mtStops(r).filter(s => s.clientId!==c.id)}; patch.via = mtVia(r).filter(v => v.after==='start' || patch.stops.some(s => s.id===v.after)); await mtSavePlan(r, patch); }
    await db.collection('clients').doc(c.id).delete(); closeForm(); toast('Usunięto klienta'); render(); } catch(err){ handleWriteErr(err); }
}
document.addEventListener('click', e => {
  if (!editing || editing.col!=='mt-client') return;
  if (e.target.closest('#dlg-del') && editing.mtDel){ e.preventDefault(); e.stopImmediatePropagation(); editing.mtDel(); return; }
  if (e.target.closest('[data-mt-pick]')){
    if (!mtMap){ toast('Mapa jeszcze się wczytuje'); return; }
    const fd = mtFormData();
    mtPicking = {...editing.mtDraft, ...fd, id: editing.mtDraft.id, _link: editing.mtLink, _addTo: editing.mtAddTo}; closeForm();
    mtNotice('Kliknij na mapie miejsce wjazdu lub rozładunku. Esc – anuluj.');
    // pokaż od razu okolicę: wpisane współrzędne albo znaleziony adres
    if (fd.lat!=='' && fd.lng!==''){ mtMap.setView([Number(fd.lat), Number(fd.lng)], 17); return; }
    if (fd.address.length >= 3){ mtNotice('Szukam adresu na mapie…');
      mtGeocode(fd.address).then(({res, approx}) => { if (!mtPicking) return;
        if (res.length){ mtMap.setView([res[0].lat, res[0].lng], approx ? 15 : 17); mtNotice(`${approx ? 'Okolica adresu' : 'Adres'}: ${res[0].label}. Kliknij dokładne miejsce wjazdu lub rozładunku. Esc – anuluj.`); }
        else mtNotice('Nie znalazłem adresu – przybliż mapę i kliknij miejsce ręcznie. Esc – anuluj.'); }); }
    return;
  }
  if (e.target.closest('[data-mt-lookup]')) mtLookup();
  const ch = e.target.closest('[data-mt-res]');
  if (ch){ const [lng, lat] = ch.dataset.mtRes.split(','); $('#mt-c-addr').value = ch.textContent; $('#mt-c-lat').value = lat; $('#mt-c-lng').value = lng; $('#mt-results').textContent = 'Adres wybrany.'; }
}, true);
/* Wyszukiwanie adresu: Photon, a gdy nic nie znajdzie albo nie odpowiada – Nominatim (OpenStreetMap).
   Najpierw pełny adres, potem bez „ul./al.” i kodu pocztowego, potem sama ulica z miejscowością – wynik przybliżony. */
const mtClean = q => q.replace(/\b(ul|al|os|pl|aleja|ulica|osiedle)\.?\s+/gi, '').replace(/\b\d{2}-\d{3}\b/g, '').replace(/\s*,\s*,/g, ',').replace(/\s{2,}/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '');
const mtNoNum = q => q.replace(/\s\d+[a-zA-Z]?(\/\d+)?(?=\s*,|\s*$)/g, '').replace(/\s{2,}/g, ' ').trim();
async function mtPhoton(q){
  const x = await fetch('https://photon.komoot.io/api/?limit=5&q=' + encodeURIComponent(q), {signal: AbortSignal.timeout(8000)});
  if (!x.ok) throw Error('photon');
  return ((await x.json()).features || []).filter(f => f.geometry && f.geometry.type==='Point').map(({properties: p, geometry: g}) => ({
    lat: g.coordinates[1], lng: g.coordinates[0],
    label: [p.street ? [p.street, p.housenumber].filter(Boolean).join(' ') : p.name, p.postcode, p.city || p.town || p.village, p.country].filter(Boolean).join(', ')})).filter(r => r.label);
}
async function mtNominatim(q){
  const x = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&accept-language=pl&q=' + encodeURIComponent(q), {signal: AbortSignal.timeout(8000)});
  if (!x.ok) throw Error('nominatim');
  return (await x.json()).map(f => { const a = f.address || {};
    return {lat: Number(f.lat), lng: Number(f.lon), label: [a.road ? [a.road, a.house_number].filter(Boolean).join(' ') : f.name, a.postcode, a.city || a.town || a.village || a.municipality, a.country].filter(Boolean).join(', ') || f.display_name}; });
}
async function mtGeocode(q){
  const vs = [...new Set([q, mtClean(q), mtNoNum(mtClean(q))])].filter(v => v.length >= 3);
  for (let i = 0; i < vs.length; i++){
    let res = [];
    try { res = await mtPhoton(vs[i]); } catch(_){}
    if (!res.length) try { res = await mtNominatim(vs[i]); } catch(_){}
    if (res.length) return {res, approx: i===vs.length - 1 && i > 0 && vs[i]!==mtClean(q)};
  }
  return {res: [], approx: false};
}
async function mtLookup(){
  const q = $('#mt-c-addr').value.trim(), out = $('#mt-results');
  if (q.length < 3){ out.textContent = 'Wpisz ulicę z numerem i miejscowość, np. Żmigrodzka 251, Wrocław.'; return; }
  out.textContent = 'Wyszukiwanie…';
  const {res, approx} = await mtGeocode(q);
  if (!res.length){ out.innerHTML = 'Nie znaleziono tego adresu. Sprawdź pisownię albo kliknij „Wskaż na mapie” i zaznacz miejsce ręcznie.'; return; }
  out.innerHTML = (approx ? '<span class="muted small">Nie ma dokładnie tego numeru – to najbliższe wyniki. Po zapisie złap pinezkę na mapie i przeciągnij ją w dokładne miejsce.</span>' : '')
    + res.map(r => `<button type="button" class="small mt-res" data-mt-res="${r.lng},${r.lat}">${esc(r.label)}</button>`).join('');
  if (res.length===1 && !approx) out.querySelector('[data-mt-res]').click();   // jeden pewny wynik – od razu ustaw współrzędne
}
document.addEventListener('keydown', e => { if (e.key==='Enter' && e.target.id==='mt-c-addr'){ e.preventDefault(); mtLookup(); } });

/* ---------- akcje na stronie ---------- */
async function mtWrite(fn){ try { await fn(); render(); } catch(err){ handleWriteErr(err); } }
async function mtAddStop(cid){
  const r = mtPlan(mtActive), c = mtClient(cid); if (!r || !c) return;
  await mtWrite(() => mtSavePlan(r, {stops: [...mtStops(r), {id: newId(), clientId: c.id}]}));
  mtHidden.delete(r.id); mtSaveHidden(); mtTab = 'routes';
  if (mtMap) mtMap.closePopup();
  toast(`Dodano przystanek do „${r.name}”`);
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-mt-sub],[data-mt-new-plan],[data-mt-plan-edit],[data-mt-plan-copy],[data-mt-via-clear],[data-mt-here],[data-mt-move-pin],[data-mt-via-del],[data-mt-tab],[data-mt-sel],[data-mt-fit],[data-mt-new-client],[data-mt-edit-client],[data-mt-locate],[data-mt-add],[data-mt-add-stop],[data-mt-up],[data-mt-down],[data-mt-del],[data-mt-retry],[data-mt-fix]');
  if (!t || t.closest('#dialog')) return;
  const d = t.dataset;
  if (d.mtSub){ mtSub = d.mtSub; render(); return; }
  if ('mtNewPlan' in d){ mtPlanForm(); return; }
  if (d.mtPlanEdit){ const r = mtPlan(d.mtPlanEdit); if (r) mtPlanForm(r); return; }
  if (d.mtPlanCopy){ const r = mtPlan(d.mtPlanCopy); if (!r) return; const ref = db.collection('routePlans').doc();
    mtWrite(() => ref.set({name: r.name + ' – kopia', color: r.color || null, startClientId: r.startClientId || null, endClientId: r.endClientId || null, stops: mtStops(r), via: mtVia(r), routeId: null})).then(() => { mtActive = ref.id; render(); toast('Skopiowano – kopia jest szkicem bez przypisania'); }); return; }
  if (d.mtHere){ const [lat, lng] = d.mtHere.split(','); if (mtMap) mtMap.closePopup();
    mtClientForm({lat, lng}, null, d.mtHereRoute || null);
    mtReverse(lat, lng).then(a => { const el = $('#mt-c-addr'); if (el && !el.value && a) el.value = a; }); return; }
  if (d.mtMovePin){ mtMovePin = d.mtMovePin; if (mtMap) mtMap.closePopup(); mtDraw(); mtNotice('Przeciągnij pinezkę w dokładne miejsce. Esc – anuluj.'); return; }
  if (d.mtViaDel){ const [rid, vi] = d.mtViaDel.split('|'), r = mtPlan(rid); if (!r) return; if (mtMap) mtMap.closePopup(); mtSaveVia(r, mtVia(r).filter((_, i) => i!==Number(vi))); return; }
  if (d.mtTab){ mtTab = d.mtTab; render(); return; }
  if (d.mtSel){ mtActive = d.mtSel; render(); const pts = mtPoints(mtPlan(mtActive) || {}); if (mtMap && pts.length) mtMap.fitBounds(pts.map(p => [p.lat, p.lng]), {padding: [40, 40], maxZoom: 14}); return; }
  if ('mtFit' in d){ mtFit(); return; }
  if ('mtNewClient' in d){ mtClientForm(); return; }
  if (d.mtEditClient){ const c = mtClient(d.mtEditClient); if (c){ if (mtMap) mtMap.closePopup(); mtClientForm(c); } return; }
  if (d.mtLocate){ const c = mtClient(d.mtLocate); if (!c) return; if (mtHasXY(c) && mtMap){ mtMap.setView([Number(c.lat), Number(c.lng)], 15); mtNotice(c.name + (c.address ? ' · ' + c.address : '')); } else mtClientForm(c); return; }
  if ('mtAdd' in d){ const v = $('#mt-add-sel') && $('#mt-add-sel').value; if (!v){ $('#mt-add-sel').focus(); return; } mtAddStop(v); return; }
  if (d.mtAddStop){ mtAddStop(d.mtAddStop); return; }
  if (d.mtViaClear){ const r = mtPlan(d.mtViaClear); if (r) mtSaveVia(r, []); return; }
  if (d.mtRetry){ mtCalc.delete(d.mtRetry); render(); return; }
  const id = d.mtUp || d.mtDown || d.mtDel; if (!id) return;
  const r = mtPlan(mtActive); if (!r) return;
  const list = mtStops(r).slice(), i = list.findIndex(x => x.id===id); if (i < 0) return;
  if (d.mtDel) return mtWrite(() => mtSavePlan(r, {stops: list.filter(x => x.id!==id), via: mtVia(r).filter(v => v.after!==id)}));
  const j = d.mtUp ? i - 1 : i + 1; if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  mtWrite(() => mtSavePlan(r, {stops: list}));
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.mtCalc){ const r = mtPlan(mtActive); if (!r) return; const calc = {...(r.calc || {})}, k = t.dataset.mtCalc;
    const v = t.type==='number' || t.inputMode==='decimal' ? rtNum(t.value) : t.value;
    const was = calc.cur==='EUR' ? 'EUR' : 'PLN';
    if (v==null || v==='') delete calc[k]; else calc[k] = v;
    // zmiana waluty: wpisane kwoty przeliczamy po kursie, żeby 2500 zł nie stało się 2500 €
    if (k==='cur' && v!==was){ const R = mtEur(calc).rate;
      ['price', 'tolls', 'other', 'revRate', 'fee2', 'feeOther'].forEach(f => { if (calc[f]!=null && calc[f]!=='' && !isNaN(Number(calc[f]))) calc[f] = Math.round(Number(calc[f]) * (v==='EUR' ? 1 / R : R) * 100) / 100; }); }
    return mtWrite(() => mtSavePlan(r, {calc})); }
  if (t.dataset.mtShow){ if (t.checked) mtHidden.delete(t.dataset.mtShow); else mtHidden.add(t.dataset.mtShow); mtSaveHidden(); mtDraw(); return; }
  const r = mtPlan(t.dataset.mtStart || t.dataset.mtEnd || t.dataset.mtColor); if (!r) return;
  if (t.dataset.mtStart) return mtWrite(() => mtSavePlan(r, {startClientId: t.value || null}));
  if (t.dataset.mtEnd) return mtWrite(() => mtSavePlan(r, {endClientId: t.value || null}));
  if (t.dataset.mtColor) return mtWrite(() => mtSavePlan(r, {color: t.value}));
});
document.addEventListener('input', e => {
  if (e.target.id!=='mt-filter') return;
  mtFilter = e.target.value;
  const pos = e.target.selectionStart; render();
  const f = $('#mt-filter'); if (f){ f.focus(); try { f.setSelectionRange(pos, pos); } catch(_){} }
});
document.addEventListener('keydown', e => {
  if (e.key==='Escape' && mtPicking){ const d = mtPicking; mtPicking = null; mtNotice(''); mtDraw(); mtClientForm(d, d._link, d._addTo); }
  if (e.key==='Escape' && mtMovePin){ mtMovePin = null; mtNotice(''); mtDraw(); }
});

/* ---------- ceny paliwa z internetu (przez pośrednika /api/fuel na naszym serwerze) ----------
   ORLEN: hurtowa cena Ekodiesla, zł/m³ netto (z akcyzą, bez VAT) → zł/l.
   Niemcy: tygodniowy biuletyn cen paliw Komisji Europejskiej, diesel na stacjach z podatkami, €/1000 l → netto €/l (÷ 1,19 VAT). */
const FUEL_SRC = {orlen: 'ORLEN – cena hurtowa Ekodiesla', de: 'Niemcy – diesel na stacjach (Komisja Europejska, co tydzień)'};
const mtFuel = {orlen: {}, de: {}};
function mtFuelLoad(k){
  const f = mtFuel[k]; if (f.st) return;
  try { const c = JSON.parse(localStorage.getItem('ef-fuel-' + k) || 'null'); if (c && c.rows && c.rows.length && Date.now() - c.at < 6 * 3600e3){ Object.assign(f, {st: 'ok', rows: c.rows, at: c.at}); return; } } catch(_){}
  f.st = 'load';
  const xl = n => new Date(Math.round((n - 25569) * 864e5)).toISOString().slice(0, 10);
  const get = k==='orlen'
    ? fetch('/api/fuel/orlen').then(r => r.json()).then(j => { if (!j.rows || !j.rows.length) throw new Error(j.error || 'brak notowań'); return j.rows.map(r => ({d: r.d, v: r.v / 1000})); })
    : fetch('/api/fuel/eu').then(r => { if (!r.ok) throw new Error('serwer ' + r.status); return r.arrayBuffer(); }).then(async b => {
        const X = await loadXLSX(), name = 'Prices with taxes', wb = X.read(b, {type: 'array', sheets: [name]});
        const a = X.utils.sheet_to_json(wb.Sheets[name], {header: 1}), col = (a[0] || []).indexOf('DE_price_with_tax_diesel');
        if (col < 0) throw new Error('zmienił się układ pliku');
        return a.filter(r => typeof r[0]==='number' && Number(r[col]) > 0).map(r => ({d: xl(r[0]), v: Number(r[col]) / 1000 / 1.19})).sort((x, y) => y.d.localeCompare(x.d)).slice(0, 12);
      });
  get.then(rows => { Object.assign(f, {st: 'ok', rows, at: Date.now()}); try { localStorage.setItem('ef-fuel-' + k, JSON.stringify({rows, at: f.at})); } catch(_){} })
    .catch(e => { f.st = 'err'; f.err = String(e && e.message || e); })
    .finally(() => { if (typeof tab!=='undefined' && tab==='mapa-tras') render(); });
}
/* średnia z ostatnich n dni (Niemcy – notowania co tydzień, więc bierzemy tygodnie, które zaczęły się w tym okresie; gdy żadnego – ostatnie) */
function mtFuelAvg(k, n){
  const f = mtFuel[k]; mtFuelLoad(k); if (f.st!=='ok') return {st: f.st, err: f.err};
  const from = new Date(Date.now() - (n - 1) * 864e5).toISOString().slice(0, 10);
  let rows = f.rows.filter(r => r.d >= from); if (!rows.length) rows = f.rows.slice(0, 1);
  return {st: 'ok', avg: rows.reduce((a, r) => a + r.v, 0) / rows.length, n: rows.length, from: rows[rows.length - 1].d, to: rows[0].d};
}
/* km przejazdu w Niemczech – z linii trasy (OSRM) i uproszczonej granicy Niemiec (dokładność kilka km) */
const DE_POLY = [[9.922,54.983],[9.94,54.597],[10.95,54.364],[10.939,54.009],[11.956,54.196],[12.518,54.47],[13.647,54.076],[14.12,53.757],[14.353,53.248],[14.075,52.981],[14.438,52.625],[14.685,52.09],[14.607,51.745],[15.017,51.107],[14.571,51.002],[14.307,51.117],[14.056,50.927],[13.338,50.733],[12.967,50.484],[12.24,50.266],[12.415,49.969],[12.521,49.547],[13.031,49.307],[13.596,48.877],[13.243,48.416],[12.884,48.289],[13.026,47.638],[12.933,47.468],[12.621,47.672],[12.141,47.703],[11.426,47.524],[10.545,47.566],[10.402,47.302],[9.896,47.58],[9.594,47.525],[8.523,47.831],[8.317,47.614],[7.467,47.621],[7.594,48.333],[8.099,49.018],[6.658,49.202],[6.186,49.464],[6.243,49.902],[6.043,50.128],[6.157,50.804],[5.989,51.852],[6.589,51.852],[6.843,52.228],[7.092,53.144],[6.905,53.482],[7.1,53.694],[7.936,53.748],[8.122,53.528],[8.801,54.021],[8.572,54.396],[8.526,54.963],[9.282,54.831],[9.922,54.983]];
function mtInDe(lng, lat){
  if (lng < 5.8 || lng > 15.1 || lat < 47.2 || lat > 55.1) return false;
  let ins = false; for (let i = 0, j = DE_POLY.length - 1; i < DE_POLY.length; j = i++){ const [xi, yi] = DE_POLY[i], [xj, yj] = DE_POLY[j];
    if ((yi > lat)!==(yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) ins = !ins; }
  return ins;
}
function mtDeShare(road){
  if (!road || road.status!=='ready' || !road.data.geometry) return 0;
  if (road.deShare!=null) return road.deShare;
  const c = road.data.geometry.coordinates || [], rad = Math.PI / 180; let all = 0, de = 0;
  for (let i = 1; i < c.length; i++){ const [x1, y1] = c[i - 1], [x2, y2] = c[i];
    const d = Math.hypot((x2 - x1) * Math.cos((y1 + y2) / 2 * rad), y2 - y1); all += d; if (mtInDe((x1 + x2) / 2, (y1 + y2) / 2)) de += d; }
  return road.deShare = all ? de / all : 0;
}
/* kurs euro: wpisany w planie albo średni NBP z dziś (do czasu pobrania – ostatni znany, a na start 4,25) */
function mtEur(c){
  if (Number(c.eurRate) > 0) return {rate: Number(c.eurRate), own: true};
  const r = typeof ctRate==='function' ? ctRate('EUR', today()) : null;
  return r ? {rate: r.rate, date: r.date, approx: r.approx} : {rate: 4.25, wait: true};
}

/* ---------- koszty i zysk kursu ---------- */
/* domyślne wartości z danych systemu – każde pole można nadpisać (zapis w planie: calc) */
function mtCalcData(r){
  const c = r.calc || {}, rt = mtLinked(r), rc = rt ? (rtCfg().routes[rt.id] || {}) : {};
  const road = mtRoad(r), kmMap = road.status==='ready' ? road.data.distance / 1000 : null, hDrive = road.status==='ready' ? road.data.duration / 3600 : null;
  const mk = today() + '|' + S.costs.length + '|' + (S.fuelCardRows || []).length + '|' + (S.gpsOdometer || []).length;
  if (mtCalcData.kk!==mk){ mtCalcData.kk = mk; try { mtCalcData.kc = rtKmCost(today().slice(0, 7)); } catch(_){ mtCalcData.kc = null; } }
  const kc = mtCalcData.kc;
  let clsRate = {}; try { if (mtCalcData.k!==S.costs.length + '|' + S.bookings.length){ mtCalcData.k = S.costs.length + '|' + S.bookings.length; mtCalcData.cr = rkData().clsRate; } clsRate = mtCalcData.cr || {}; } catch(_){}
  const cls = c.cls || 'pow25';
  // waluta planu: w EUR wpisujesz paliwo (ręcznie), opłaty, stawkę i dopłaty; kierowca i auto zawsze w zł
  const cur = c.cur==='EUR' ? 'EUR' : 'PLN', fx = cur==='EUR' ? mtEur(c) : {rate: 1}, R = fx.rate;
  const def = {
    lp100: clsRate[cls] ?? (kc ? kc.lp100 : 11), price: kc ? kc.price : 5.3, otherKm: kc ? kc.otherKm : 0,
    km: kmMap, invKm: rt && Number(rt.km) > 0 ? Number(rt.km) : kmMap, revMode: rc.mode==='km' ? 'km' : 'kurs', revRate: Number(rc.rate) || null,
    drvMode: 'kurs', drvRate: Number(rc.driver) ? Math.round(Number(rc.driver) / plCfg().drvMult) : null, drivers: 1, tolls: Number(rc.cost) || null, extraKm: Number(rc.extraKm) || 0,
    trips: rt ? rtGrafikTrips(rt.id, prevMonth(today().slice(0, 7))) : null, stopMin: 30, dep: '06:00'
  };
  if (cur==='EUR'){ ['revRate', 'tolls'].forEach(k => { if (def[k]!=null) def[k] = Math.round(def[k] / R * 100) / 100; }); def.price = def.price!=null ? Math.round(def.price / R * 100) / 100 : null; }
  // cena paliwa: z kart (domyślnie), ORLEN / Niemcy (średnia z n dni) albo wpisana ręcznie (w walucie planu)
  const priceSrc = c.priceSrc==='orlen' || c.priceSrc==='karty' || c.priceSrc==='reczna' ? c.priceSrc : c.priceSrc==='de' ? 'karty' : (c.price!=null && c.price!=='' ? 'reczna' : 'karty');
  const priceDays = [7, 14, 21, 31].includes(Number(c.priceDays)) ? Number(c.priceDays) : 7;
  let fuelAvg = null, price, priceCur;
  if (priceSrc==='reczna'){ price = Number(c.price) || 0; priceCur = cur; }
  else if (FUEL_SRC[priceSrc]){ fuelAvg = mtFuelAvg(priceSrc, priceDays); priceCur = priceSrc==='de' ? 'EUR' : 'PLN';
    price = fuelAvg.st==='ok' ? fuelAvg.avg : null; if (price==null){ price = kc ? kc.price : 5.3; priceCur = 'PLN'; } }
  else { price = kc ? kc.price : 5.3; priceCur = 'PLN'; }
  Object.assign(def, {cur, priceSrc, priceDays: String(priceDays)});
  const pricePln = price * (priceCur==='EUR' ? (cur==='EUR' ? R : mtEur({}).rate) : 1);
  const v = k => c[k]!=null && c[k]!=='' ? c[k] : def[k];
  const km = Number(v('km')) || 0, extraKm = Number(v('extraKm')) || 0, kmAll = km + extraKm;
  const t = mtTimes(r, v('dep'), Number(v('stopMin')) || 0);
  const hours = t ? t.total / 60 : hDrive;
  // paliwo: litry na cały kurs, z czego część tankowana w Niemczech (domyślnie litry na km przejechane w Niemczech)
  const lp = Number(v('lp100')) || 0, litres = kmAll * lp / 100, deKm = km * mtDeShare(road);
  def.deL = Math.round(deKm * lp / 100);
  const deL = Math.min(litres, Math.max(0, Number(v('deL')) || 0)), plL = litres - deL;
  const deSrc = c.deSrc==='reczna' ? 'reczna' : 'de', eurR = cur==='EUR' ? R : mtEur(c).rate;
  let deAvg = null, dePrice = null;
  if (deL > 0){ if (deSrc==='reczna') dePrice = Number(c.dePrice) || 0; else { deAvg = mtFuelAvg('de', priceDays); dePrice = deAvg.st==='ok' ? deAvg.avg : null; } }
  const fuelPl = plL * pricePln, fuelDe = deL > 0 ? (dePrice!=null ? deL * dePrice * eurR : deL * pricePln) : 0;
  const fuel = fuelPl + fuelDe;
  const toPln = n => (Number(n) || 0) * R;
  const car = kmAll * (Number(v('otherKm')) || 0);
  const drvRate = Number(v('drvRate')) || 0, drivers = Number(v('drivers')) || 1, mode = v('drvMode');
  const days = hours ? Math.max(1, Math.ceil((hours - 2) / 24)) : 1;
  const mult = plCfg().drvMult, drvNet = drivers * (mode==='godz' ? drvRate * (hours || 0) : mode==='dzien' ? drvRate * days : drvRate), drv = drvNet * mult;
  const tolls = toPln(v('tolls')), other = toPln(v('other'));
  const cost = fuel + car + drv + tolls + other;
  const revBase = v('revRate') ? toPln(v('revMode')==='km' ? (Number(v('invKm')) || km || 0) * Number(v('revRate')) : Number(v('revRate'))) : null;
  // dopłaty kontrahenta: za drugiego kierowcę (tylko przy obsadzie 2) i inne
  const fee2 = drivers===2 ? toPln(c.fee2) : 0, feeOther = toPln(c.feeOther);
  const rev = revBase!=null || fee2 || feeOther ? (revBase || 0) + fee2 + feeOther : null;
  const drv2Cost = drivers===2 ? drv / 2 : 0;
  const profit = rev!=null ? rev - cost : null, trips = Number(v('trips')) || 0;
  // wycena: cena z marży (od ceny) albo z zysku na kurs
  const qMargin = c.qProfit!=null && c.qProfit!=='' ? null : (c.margin!=null && c.margin!=='' ? Number(c.margin) : plCfg().margin);
  const qPrice = cost > 0 ? (qMargin==null ? cost + Number(c.qProfit) : (qMargin < 100 ? cost / (1 - qMargin / 100) : null)) : null;
  const invKm = Number(v('invKm')) || km || 0;
  return {c, def, v, rt, kc, cur, fx, R, litres, deKm, deL, plL, deSrc, deAvg, dePrice, eurR, fuelPl, fuelDe, priceSrc, priceDays, fuelAvg, price, priceCur, pricePln, km, kmAll, hours, fuel, car, drv, drvNet, mult, revBase, fee2, feeOther, drv2Cost, drivers, tolls, other, cost, rev, profit, trips, invKm, qMargin, qPrice,
    qPerKm: qPrice!=null && invKm ? qPrice / invKm : null, perKm: kmAll ? cost / kmAll : null, margin: rev ? profit / rev : null};
}
function mtCostPanel(r){
  const x = mtCalcData(r), nf = n => n==null ? '—' : new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 2}).format(n);
  const inp = (k, label, unit, ph, step = 'any') => { const own = x.c[k]!=null && x.c[k]!==''; const d = x.def[k];
    return `<label class="mt-f"><span>${label}${own ? ' <button type="button" class="link" data-mt-calc-reset="' + k + '">domyślne</button>' : ''}</span><span class="mt-fi"><input type="text" inputmode="decimal" data-mt-calc="${k}" value="${own ? esc(rtShow(x.c[k])) : ''}" placeholder="${d==null || d==='' ? ph || '' : esc(nf(d))}"><em>${unit}</em></span></label>`; };
  const sel = (k, label, opts) => `<label class="mt-f"><span>${label}</span><select data-mt-calc="${k}">${opts.map(([val, l]) => `<option value="${val}" ${String(x.v(k))===val ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
  const M = x.cur==='EUR' ? '€' : 'zł', d2 = n => new Intl.NumberFormat('pl-PL', {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(n);
  const dm = s => s ? s.slice(8, 10) + '.' + s.slice(5, 7) : '';
  const fa = x.fuelAvg, srcName = FUEL_SRC[x.priceSrc];
  const avgTxt = (a, unit, note, k, fb) => a.st==='ok'
    ? `<p class="mt-fuel small"><b>${d2(a.avg)} ${unit}/l netto</b> – średnia z ${a.n} ${isPlural(a.n, 'notowania', 'notowań', 'notowań')} (${dm(a.from)}${a.from!==a.to ? '–' + dm(a.to) : ''})${unit==='€' ? ` ≈ ${d2(a.avg * x.eurR)} zł/l` : ''}. ${note}</p>`
    : a.st==='err' ? `<p class="mt-fuel small bad">Nie udało się pobrać cen (${esc(a.err || '')}) – ${fb}. <button type="button" class="link" data-mt-fuel-retry="${k}">Spróbuj ponownie</button></p>`
    : `<p class="mt-fuel small muted">Pobieram ceny… do tego czasu ${fb}.</p>`;
  const fuelInfo = srcName ? avgTxt(fa, 'zł', 'Hurt bez VAT – na stacji zwykle trochę drożej.', 'orlen', 'liczę z kart paliwowych') : '';
  const deInfo = x.deAvg ? avgTxt(x.deAvg, '€', 'Cena ze stacji bez 19% VAT.', 'de', 'liczę po polskiej cenie') : '';
  const fx = x.fx || {}, fx2 = mtEur(x.c);
  const fuelLbl = x.priceSrc==='reczna' ? 'wpisana ręcznie' : x.priceSrc==='orlen' ? 'ORLEN hurt' : 'z kart paliwowych';
  return `<div class="pl-sum" id="mt-sum">${mtCostSummary(x)}</div>
    <div class="pl-basic">
    ${inp('km', 'Km kursu', 'km', 'wpisz')}
    ${inp('lp100', 'Spalanie', 'l/100', '')}
    <div class="mt-cr pl-fuelp"><span>Cena paliwa netto <span class="muted small" title="Źródło zmienisz w „Więcej ustawień”">(${fuelLbl})</span></span><b>${x.pricePln!=null ? d2(x.pricePln) + ' zł/l' : '—'}</b></div>
    ${inp('drvRate', 'Kierowca na rękę', x.v('drvMode')==='godz' ? 'zł/h' : x.v('drvMode')==='dzien' ? 'zł/dzień' : 'zł/kurs', 'wpisz')}
    ${inp('tolls', 'Opłaty drogowe i winiety', M + '/kurs', '0')}
    ${inp('revRate', 'Stawka', x.v('revMode')==='km' ? M + '/km' : M + '/kurs', 'wpisz')}
    </div>
    <details class="pl-more" ${plMoreOpen ? 'open' : ''} data-pl-sec="more"><summary>Więcej ustawień</summary>
    <p class="muted small">Szare liczby to wartości z danych systemu – wpisz własne, żeby je zastąpić.</p>
    <h5 class="mt-h">Waluta</h5>
    ${sel('cur', 'Wycena w', [['PLN', 'złotych (zł)'], ['EUR', 'euro (€)']])}
    ${x.cur==='EUR' ? `<label class="mt-f"><span>Kurs euro${fx.own ? ' <button type="button" class="link" data-mt-calc-reset="eurRate">kurs NBP</button>' : ''}</span><span class="mt-fi"><input type="text" inputmode="decimal" data-mt-calc="eurRate" value="${fx.own ? esc(rtShow(x.c.eurRate)) : ''}" placeholder="${esc(d2(fx.rate))}"><em>zł/€</em></span></label>
    <p class="muted small">${fx.own ? 'Kurs wpisany ręcznie.' : fx.wait ? 'Pobieram kurs NBP…' : `Średni kurs NBP${fx.date ? ' z ' + esc(fx.date) : ''}.`} W euro wpisujesz paliwo (ręcznie), opłaty, stawkę i dopłaty – kierowca i koszty auta zostają w złotych.</p>` : ''}
    <h5 class="mt-h">Auto i paliwo</h5>
    ${sel('cls', 'Klasa auta', WCLS.map(([k, l]) => [k, l]))}
    ${inp('extraKm', 'Dodatkowe km (np. dojazd do domu)', 'km', '0')}
    <div class="mt-cr mt-lit"><span>Paliwa na cały kurs</span><b id="mt-lit">${nf(Math.round(x.litres))} l</b></div>
    ${inp('deL', 'Z tego tankowane w Niemczech', 'l', '0')}
    ${x.deKm >= 1 ? `<p class="muted small mt-hint">Ok. ${nf(Math.round(x.deKm))} km trasy wypada w Niemczech – stąd domyślne ${nf(x.def.deL)} l. Jeśli kierowca tankuje do pełna w Polsce, wpisz mniej (albo 0).</p>` : ''}
    <h5 class="mt-h">Cena paliwa – Polska${x.deL > 0 ? ` <span class="muted small">(${nf(Math.round(x.plL))} l)</span>` : ''}</h5>
    ${sel('priceSrc', 'Cena netto', [['karty', 'z naszych kart paliwowych'], ['orlen', 'ORLEN – hurtowa (Ekodiesel)'], ['reczna', 'wpiszę ręcznie']])}
    ${srcName || x.deL > 0 && x.deSrc==='de' ? sel('priceDays', 'Średnia z ostatnich', [['7', '7 dni'], ['14', '14 dni'], ['21', '21 dni'], ['31', '31 dni']]) : ''}${fuelInfo}
    ${x.priceSrc==='reczna' ? `<label class="mt-f"><span>Cena litra</span><span class="mt-fi"><input type="text" inputmode="decimal" data-mt-calc="price" value="${x.c.price!=null && x.c.price!=='' ? esc(rtShow(x.c.price)) : ''}" placeholder="${x.def.price!=null ? esc(nf(x.def.price)) : 'wpisz'}"><em>${M}/l</em></span></label>` : ''}
    ${x.deL > 0 ? `<h5 class="mt-h">Cena paliwa – Niemcy <span class="muted small">(${nf(Math.round(x.deL))} l)</span></h5>
    ${sel('deSrc', 'Cena netto', [['de', 'średnia ze stacji (Komisja Europejska)'], ['reczna', 'wpiszę ręcznie']])}
    ${x.deSrc==='reczna' ? `<label class="mt-f"><span>Cena litra w Niemczech</span><span class="mt-fi"><input type="text" inputmode="decimal" data-mt-calc="dePrice" value="${x.c.dePrice!=null && x.c.dePrice!=='' ? esc(rtShow(x.c.dePrice)) : ''}" placeholder="wpisz"><em>€/l</em></span></label>` : deInfo}
    ${x.cur!=='EUR' ? `<p class="muted small">Kurs euro: ${esc(d2(x.eurR))} zł/€ (${fx2.own ? 'wpisany' : 'średni NBP'}).</p>` : ''}` : ''}
    <h5 class="mt-h">Auto – pozostałe koszty</h5>
    ${inp('otherKm', 'Pozostałe koszty auta (leasing, OC, serwis)', 'zł/km', '')}
    <h5 class="mt-h">Kierowca i opłaty</h5>
    ${sel('drvMode', 'Kierowcy płacę', [['kurs', 'za kurs'], ['dzien', 'za dzień'], ['godz', 'za godzinę']])}
    <label class="mt-f"><span>Przelicznik kosztów pracodawcy <span class="muted small">(dla wszystkich tras)</span></span><span class="mt-fi"><input type="text" inputmode="decimal" data-pl-cfg="drvMult" value="${esc(rtShow(plCfg().drvMult))}"><em>×</em></span></label>${sel('drivers', 'Obsada', [['1', '1 kierowca'], ['2', '2 kierowców']])}
    ${inp('other', 'Inne koszty kursu', M + '/kurs', '0')}
    <h5 class="mt-h">Przychód</h5>
    ${sel('revMode', 'Fakturuję', [['km', 'za km'], ['kurs', 'za kurs']])}
    ${x.v('revMode')==='km' ? inp('invKm', 'Km do faktury', 'km', '') : ''}
    <label class="mt-f ${x.drivers===2 ? '' : 'dis'}"><span>Dopłata kontrahenta za 2. kierowcę${x.drivers===2 ? '' : ' <span class="muted small">(przy obsadzie 2 kierowców)</span>'}</span><span class="mt-fi"><input type="text" inputmode="decimal" data-mt-calc="fee2" value="${x.c.fee2!=null ? esc(rtShow(x.c.fee2)) : ''}" placeholder="0" ${x.drivers===2 ? '' : 'disabled'}><em>${M}/kurs</em></span></label>
    ${inp('feeOther', 'Inne dopłaty kontrahenta (załadunek, postój…)', M + '/kurs', '0')}
    ${inp('trips', 'Kursów w miesiącu', 'kursów', x.rt ? 'z grafiku' : 'wpisz')}
    </details>
    <details class="pl-more" ${plBreakOpen ? 'open' : ''} data-pl-sec="break"><summary>Rozbicie kosztu</summary><div class="mt-calc" id="mt-calc-res">${mtCostResults(x)}</div></details>`;
}
/* wynik kursu na górze: 4 liczby + pasek podziału kosztu */
let plMoreOpen = false, plBreakOpen = false, plCmpOpen = false;
function mtCostSummary(x){
  const big = (l, n, cls = '') => `<div class="pl-k ${cls}"><span>${l}</span><b>${n==null || isNaN(n) ? '—' : zl(Math.round(n))}</b></div>`;
  const parts = [['Paliwo', x.fuel, 'f'], ['Auto', x.car, 'a'], ['Kierowca', x.drv, 'd'], ['Opłaty', (x.tolls || 0) + (x.other || 0), 'o']].filter(p => p[1] > 0);
  const tot = parts.reduce((a, p) => a + p[1], 0);
  return `<div class="pl-kpis">${big('Koszt kursu', x.cost)}${big('Przychód', x.rev)}${big('Zysk', x.profit, x.profit==null ? '' : x.profit >= 0 ? 'ok' : 'bad')}<div class="pl-k ${x.profit==null ? '' : x.profit >= 0 ? 'ok' : 'bad'}"><span>Marża</span><b>${x.margin!=null && x.profit!=null ? Math.round(x.margin * 100) + '%' : '—'}</b></div></div>
    ${tot > 0 ? `<div class="pl-bar">${parts.map(p => `<i class="pl-${p[2]}" style="flex:${p[1]}" title="${p[0]}: ${zl(Math.round(p[1]))}"></i>`).join('')}</div>
    <div class="pl-leg">${parts.map(p => `<span><i class="pl-${p[2]}"></i>${p[0]} ${zl(Math.round(p[1]))}</span>`).join('')}</div>` : ''}
    ${x.profit==null ? '<p class="muted small">Wpisz stawkę, żeby zobaczyć zysk.</p>' : ''}`;
}
document.addEventListener('toggle', e => { const d = e.target; if (!d.dataset || !d.dataset.plSec) return; const o = d.open;
  if (d.dataset.plSec==='more') plMoreOpen = o; else if (d.dataset.plSec==='break') plBreakOpen = o; else if (d.dataset.plSec==='cmp') plCmpOpen = o; }, true);
function mtCostResults(x){
  const nf = n => n==null ? '—' : new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 2}).format(n);
  const eu = n => x.cur==='EUR' && n!=null && x.R ? ` <span class="muted small">${new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 0}).format(Math.round(n / x.R))} €</span>` : '';
  const row = (l, n, cls = '') => `<div class="mt-cr ${cls}"><span>${l}</span><b>${n==null ? '—' : zl(Math.round(n))}${eu(n)}</b></div>`;
  return `
      ${x.deL > 0 ? row(`Paliwo – Polska (${nf(Math.round(x.plL))} l)`, x.fuelPl) + row(`Paliwo – Niemcy (${nf(Math.round(x.deL))} l)`, x.fuelDe) : row(`Paliwo (${nf(x.kmAll)} km, ${nf(Math.round(x.litres))} l)`, x.fuel)}${row('Auto – pozostałe koszty', x.car)}${row(`Kierowca – na rękę${x.hours ? ` (${nf(Math.round(x.hours * 10) / 10)} h)` : ''}`, x.drvNet, 'sub')}${row(`Kierowca – koszt łączny (× ${nf(x.mult)})`, x.drv)}${row('Opłaty i inne', x.tolls + x.other)}
      ${row('Koszt kursu', x.cost, 'sum')}<div class="mt-cr"><span>Koszt na km</span><b>${x.perKm!=null ? nf(Math.round(x.perKm * 100) / 100) + ' zł' + (x.cur==='EUR' && x.R ? ` <span class="muted small">${nf(Math.round(x.perKm / x.R * 100) / 100)} €</span>` : '') : '—'}</b></div>
      ${x.fee2 || x.feeOther ? `${row(x.v('revMode')==='km' ? 'Stawka za km × km do faktury' : 'Stawka za kurs', x.revBase, 'sub')}${x.fee2 ? row('Dopłata za 2. kierowcę', x.fee2, 'sub') : ''}${x.feeOther ? row('Inne dopłaty', x.feeOther, 'sub') : ''}` : ''}
      ${row(x.fee2 || x.feeOther ? 'Przychód łącznie' : 'Przychód z kursu', x.rev)}
      ${x.drivers===2 ? `<div class="mt-cr ${x.fee2 >= x.drv2Cost ? 'ok' : 'bad'}"><span>2. kierowca: koszt ${zl(Math.round(x.drv2Cost))}, dopłata ${zl(Math.round(x.fee2))}</span><b>${x.fee2 >= x.drv2Cost ? 'pokrywa' : 'brakuje ' + zl(Math.round(x.drv2Cost - x.fee2))}</b></div>` : ''}
      ${x.profit!=null ? `${row('Zysk z kursu', x.profit, x.profit >= 0 ? 'ok' : 'bad')}<div class="mt-cr"><span>Marża</span><b>${Math.round(x.margin * 100)}%</b></div>` : '<p class="muted small">Wpisz stawkę w „Przychód”, żeby zobaczyć zysk.</p>'}
      ${x.trips && x.profit!=null ? row(`Zysk w miesiącu (${x.trips} ${isPlural(x.trips, 'kurs', 'kursy', 'kursów')})`, x.profit * x.trips, x.profit >= 0 ? 'ok sum' : 'bad sum') : ''}`;
}

/* ---------- czas kursu i godziny przyjazdu ---------- */
/* odcinki z OSRM (między kolejnymi punktami), postój na przystanku, przerwa 45 min po 4,5 h jazdy */
function mtTimes(r, dep, stopMin){
  const road = mtRoad(r); if (road.status!=='ready' || !road.data.legs) return null;
  const pts = mtPoints(r), legs = road.data.legs;
  const [hh, mm] = String(dep || '06:00').split(':').map(Number);
  let t = (hh || 0) * 60 + (mm || 0), drive = 0, sinceBreak = 0, breaks = 0;
  const out = [{p: pts[0], at: t, km: 0}];
  let km = 0;
  legs.forEach((lg, i) => {
    let d = lg.duration / 60;
    while (sinceBreak + d > 270){ const part = 270 - sinceBreak; t += part; d -= part; drive += part; t += 45; breaks++; sinceBreak = 0; }
    t += d; drive += d; sinceBreak += d; km += lg.distance / 1000;
    const p = pts[i + 1]; if (!p) return;
    if (!p.via){ out.push({p, at: t, km}); if (p.lab!=='K') t += stopMin; }
  });
  return {rows: out, total: t - ((hh || 0) * 60 + (mm || 0)), drive, breaks, end: t};
}
function mtTimePanel(r){
  const x = mtCalcData(r), t = mtTimes(r, x.v('dep'), Number(x.v('stopMin')) || 0);
  const hm = m => { const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = Math.round(m % 60); return `${String(h).padStart(2, '0')}:${String(mi===60 ? 0 : mi).padStart(2, '0')}${d ? ` <span class="muted small">+${d} d</span>` : ''}`; };
  const dur = m => `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`;
  const own = k => x.c[k]!=null && x.c[k]!=='';
  return `<label class="mt-f"><span>Wyjazd</span><span class="mt-fi"><input type="time" data-mt-calc="dep" value="${esc(x.v('dep'))}"><em></em></span></label>
    <label class="mt-f"><span>Postój na przystanku${own('stopMin') ? ' <button type="button" class="link" data-mt-calc-reset="stopMin">domyślne</button>' : ''}</span><span class="mt-fi"><input type="text" inputmode="decimal" data-mt-calc="stopMin" value="${own('stopMin') ? esc(x.c.stopMin) : ''}" placeholder="30"><em>min</em></span></label>
    <div id="mt-time-res">${mtTimeResults(r, x)}</div>`;
}
function mtTimeResults(r, x){
  const t = mtTimes(r, x.v('dep'), Number(x.v('stopMin')) || 0);
  const hm = m => { const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = Math.round(m % 60); return `${String(h).padStart(2, '0')}:${String(mi===60 ? 0 : mi).padStart(2, '0')}${d ? ` <span class="muted small">+${d} d</span>` : ''}`; };
  const dur = m => `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`;
  return `${!t ? '<p class="muted small">Ustaw start, koniec albo przystanki – godziny policzę, gdy będzie wyznaczony przejazd.</p>' : `
    <div class="mt-times">${t.rows.map(o => `<div class="mt-tr"><span class="mt-n">${esc(o.p.lab)}</span><span class="mt-lab"><b>${esc(o.p.c ? o.p.c.name : '')}</b><span class="sub">${new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 0}).format(o.km)} km</span></span><b>${hm(o.at)}</b></div>`).join('')}</div>
    <div class="mt-calc"><div class="mt-cr"><span>Jazda</span><b>${dur(t.drive)}</b></div><div class="mt-cr"><span>Przerwy (45 min po 4,5 h)</span><b>${t.breaks}</b></div><div class="mt-cr sum"><span>Cały kurs</span><b>${dur(t.total)}</b></div><div class="mt-cr"><span>Powrót / koniec</span><b>${hm(t.end)}</b></div></div>
    <p class="muted small">Czas jazdy jak dla auta osobowego z mapy (OSRM) – bus zwykle jedzie wolniej, licz zapas.</p>`}`;
}
document.addEventListener('click', e => {
  const f = e.target.closest('[data-mt-fuel-retry]'); if (f){ const k = f.dataset.mtFuelRetry; mtFuel[k] = {}; mtFuelLoad(k); render(); return; }
  const b = e.target.closest('[data-mt-calc-reset]'); if (!b) return;
  const r = mtPlan(mtActive); if (!r) return; const calc = {...(r.calc || {})}; delete calc[b.dataset.mtCalcReset];
  mtWrite(() => mtSavePlan(r, {calc}));
});

/* wynik od razu przy wpisywaniu – zapis dopiero po wyjściu z pola (change) */
document.addEventListener('input', e => {
  const t = e.target; if (!t.dataset || !t.dataset.mtCalc) return;
  const r = mtPlan(mtActive); if (!r) return;
  const calc = {...(r.calc || {})}, k = t.dataset.mtCalc;
  const v = t.type==='time' || t.tagName==='SELECT' ? t.value : rtNum(t.value);
  if (v==null || v==='' || (typeof v==='number' && isNaN(v))) delete calc[k]; else calc[k] = v;
  if (t.tagName==='SELECT') return;
  const tmp = {...r, calc}, x = mtCalcData(tmp);
  const c = document.getElementById('mt-calc-res'); if (c) c.innerHTML = mtCostResults(x);
  const sm = document.getElementById('mt-sum'); if (sm) sm.innerHTML = mtCostSummary(x);
  const li = document.getElementById('mt-lit'); if (li) li.textContent = new Intl.NumberFormat('pl-PL').format(Math.round(x.litres)) + ' l';
  const tr = document.getElementById('mt-time-res'); if (tr) tr.innerHTML = mtTimeResults(tmp, x);
  const qr = document.getElementById('pl-quote-res'); if (qr) qr.innerHTML = plQuoteResults(x);
});

/* kolejność przystanków: złap wiersz myszką i upuść w nowym miejscu (strzałki zostają – np. na telefonie) */
let mtDragId = null;
document.addEventListener('dragstart', e => { const row = e.target.closest && e.target.closest('[data-mt-drag]'); if (!row) return;
  mtDragId = row.dataset.mtDrag; row.classList.add('dragging'); try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', mtDragId); } catch(_){} });
document.addEventListener('dragover', e => { if (!mtDragId) return; const row = e.target.closest && e.target.closest('[data-mt-drag]'); if (!row) return;
  e.preventDefault(); const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
  document.querySelectorAll('.mt-stop.drop-before, .mt-stop.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after'));
  if (row.dataset.mtDrag!==mtDragId) row.classList.add(after ? 'drop-after' : 'drop-before'); });
document.addEventListener('drop', e => { if (!mtDragId) return; const row = e.target.closest && e.target.closest('[data-mt-drag]'); if (!row) return;
  e.preventDefault(); const r = mtPlan(mtActive); const from = mtDragId; mtDragId = null;
  const after = row.classList.contains('drop-after'), to = row.dataset.mtDrag;
  document.querySelectorAll('.mt-stop').forEach(x => x.classList.remove('drop-before', 'drop-after', 'dragging'));
  if (!r || from===to) return;
  const list = mtStops(r).slice(), item = list.find(x => x.id===from); if (!item) return;
  const rest = list.filter(x => x.id!==from); let j = rest.findIndex(x => x.id===to); if (j < 0) return; if (after) j++;
  rest.splice(j, 0, item);
  if (rest.map(x => x.id).join()===list.map(x => x.id).join()) return;
  mtWrite(() => mtSavePlan(r, {stops: rest})); });
document.addEventListener('dragend', () => { mtDragId = null; document.querySelectorAll('.mt-stop').forEach(x => x.classList.remove('drop-before', 'drop-after', 'dragging')); });

/* ---------- tryby planera: Koszty i Wycena ---------- */
const plFmt = n => n==null || isNaN(n) ? '—' : new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 2}).format(n);
const QSTAT = [['szkic', 'Szkic', 'off'], ['wyslana', 'Wysłana', 'info'], ['przyjeta', 'Przyjęta', 'ok'], ['odrzucona', 'Odrzucona', 'bad']];
function plPicker(newBtn){
  const R = mtRoutes(), sel = mtPlan(mtActive);
  return `<div class="mt-row"><label class="mt-lbl pl-pick">Trasa<select data-pl-pick>${R.map(r => `<option value="${esc(r.id)}" ${sel && r.id===sel.id ? 'selected' : ''}>${esc(r.name)}${mtLinked(r) ? ' · ' + esc(mtLinked(r).code) : ''}</option>`).join('') || '<option value="">— brak tras —</option>'}</select></label>
    ${newBtn || ''}</div>`;
}
function plCostsMode(){
  const R = mtRoutes(), sel = mtPlan(mtActive);
  if (!R.length) return `<p class="muted">Nie ma jeszcze tras. Zaplanuj trasę w trybie „Mapa” albo dodaj wycenę bez mapy w trybie „Wycena”.</p>`;
  const rows = R.map(r => ({r, x: mtCalcData(r)}));
  return plPicker() + (sel ? mtCostPanel(sel) + `<div class="mt-row"><span class="muted small">${mtLinked(sel) ? `Przypisana do trasy <b>${esc(mtLinked(sel).code)}</b>.` : 'Nieprzypisana do trasy.'}</span><button type="button" class="small primary" data-pl-assign ${mtCalcData(sel).cost ? '' : 'disabled'}>Przypisz do trasy…</button></div>
` : '') + `
    <details class="pl-more" ${plCmpOpen ? 'open' : ''} data-pl-sec="cmp"><summary>Porównanie tras</summary>
    <p class="muted small">Zaznacz trasy, z których ma się policzyć średnia stawka.</p>
    <div class="tablewrap"><table class="pl-cmp"><thead><tr><th><input type="checkbox" data-pl-all aria-label="Zaznacz wszystkie" ${R.length && R.every(r => plSel.has(r.id)) ? 'checked' : ''}></th><th>Trasa</th><th class="r">Km</th><th class="r">Koszt kursu</th><th class="r">zł/km</th><th class="r">Przychód</th><th class="r">Marża</th></tr></thead><tbody>
    ${rows.map(({r, x}) => `<tr class="click ${r.id===mtActive ? 'sel' : ''}" data-pl-row="${esc(r.id)}"><td><input type="checkbox" data-pl-sel="${esc(r.id)}" aria-label="Licz do stawki ogólnej" ${plSel.has(r.id) ? 'checked' : ''}></td><td><b>${esc(r.name)}</b>${mtLinked(r) ? ` <span class="pill info">${esc(mtLinked(r).code)}</span>` : ''}</td><td class="r num">${plFmt(Math.round(x.kmAll))}</td><td class="r num">${x.cost ? zl(Math.round(x.cost)) : '—'}</td><td class="r num">${x.perKm!=null ? plFmt(Math.round(x.perKm * 100) / 100) : '—'}</td><td class="r num">${x.rev!=null ? zl(Math.round(x.rev)) : '—'}</td><td class="r">${x.margin!=null ? `<span class="pill ${x.margin < 0 ? 'bad' : x.margin < 0.1 ? 'warn' : 'ok'}">${Math.round(x.margin * 100)}%</span>` : '—'}</td></tr>`).join('')}</tbody></table></div>
    ${plAvgHtml(rows.filter(({r}) => plSel.has(r.id)))}</details>`;
}
function plQuoteMode(){
  const sel = mtPlan(mtActive), nb = `<button type="button" class="small primary" data-pl-new-quote>${ic('plus')}Wycena bez mapy</button>`;
  if (!sel) return plPicker(nb) + `<p class="muted">Wybierz trasę albo dodaj wycenę bez mapy – wpiszesz same km.</p>`;
  const x = mtCalcData(sel), c = sel.calc || {}, st = QSTAT.find(q => q[0]===(c.qStatus || 'szkic')) || QSTAT[0];
  const own = k => c[k]!=null && c[k]!=='';
  const inp = (k, label, unit, ph) => `<label class="mt-f"><span>${label}${own(k) ? ' <button type="button" class="link" data-mt-calc-reset="' + k + '">domyślne</button>' : ''}</span><span class="mt-fi"><input type="text" inputmode="decimal" data-mt-calc="${k}" value="${own(k) ? esc(rtShow(c[k])) : ''}" placeholder="${esc(ph)}"><em>${unit}</em></span></label>`;
  return plPicker(nb) + `
    <div class="mt-assign">${x.rt ? `Przypisana do trasy <b>${esc(x.rt.code)} ${esc(x.rt.name)}</b>.` : 'Nieprzypisana do trasy.'} Koszty liczą się jak w trybie „Koszty” – tam zmienisz paliwo, kierowcę i opłaty.</div>
    <label class="mt-f"><span>Klient</span><span class="mt-fi wide"><input type="text" data-mt-calc="qClient" value="${esc(c.qClient || '')}" placeholder="np. firma, dla której liczysz"><em></em></span></label>
    <label class="mt-f"><span>Status</span><select data-mt-calc="qStatus">${QSTAT.map(([k, l]) => `<option value="${k}" ${k===st[0] ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="mt-f"><span>Data wyceny</span><span class="mt-fi"><input type="date" data-mt-calc="qDate" value="${esc(c.qDate || today())}"><em></em></span></label>
    ${!mtPoints(sel).length || own('km') ? inp('km', 'Km kursu', 'km', x.def.km ? plFmt(Math.round(x.def.km)) : 'wpisz') : ''}
    ${inp('invKm', 'Km do faktury', 'km', x.invKm ? plFmt(Math.round(x.invKm)) : 'jak km kursu')}
    ${inp('trips', 'Kursów w miesiącu', 'kursów', x.def.trips ? String(x.def.trips) : 'wpisz')}
    <h5 class="mt-h">Ile wziąć za kurs (netto)</h5>
    ${inp('margin', 'Marża', '%', String(plCfg().margin))}
    ${inp('qProfit', 'albo zysk na kurs', 'zł', 'zamiast marży')}
    <div class="mt-calc" id="pl-quote-res">${plQuoteResults(x)}</div>
    <div class="mt-row"><button type="button" class="small" data-pl-set-rate ${x.qPrice ? '' : 'disabled'}>Ustaw jako stawkę</button><button type="button" class="small primary" data-pl-assign ${x.cost ? '' : 'disabled'}>Przypisz do trasy…</button></div>
    <p class="muted small">„Ustaw jako stawkę” wpisuje cenę z wyceny jako przychód tej trasy w planerze. „Przypisz do trasy” przenosi km do faktury, stawkę, koszt kierowcy i opłaty do trasy z zakładki Trasy (np. 167K Drezno) – rentowność trasy liczy się wtedy z tych danych.</p>`;
}
function plQuoteResults(x){
  const row = (l, n, cls = '') => `<div class="mt-cr ${cls}"><span>${l}</span><b>${n==null || isNaN(n) ? '—' : zl(Math.round(n))}</b></div>`;
  if (!x.cost) return '<p class="muted small">Wpisz km kursu albo ustaw punkty trasy na mapie – wtedy policzę koszt i cenę.</p>';
  return `${row('Koszt kursu = cena minimalna', x.cost)}
    ${row(`Cena za kurs${x.qMargin!=null ? ` (marża ${plFmt(x.qMargin)}%)` : ''}`, x.qPrice, 'sum ok')}
    <div class="mt-cr"><span>Cena za km${x.invKm ? ` (${plFmt(Math.round(x.invKm))} km do faktury)` : ''}</span><b>${x.qPerKm!=null ? plFmt(Math.round(x.qPerKm * 100) / 100) + ' zł' : '—'}</b></div>
    ${row('Zysk na kursie', x.qPrice!=null ? x.qPrice - x.cost : null)}
    ${x.trips ? row(`Przychód w miesiącu (${x.trips} ${isPlural(x.trips, 'kurs', 'kursy', 'kursów')})`, x.qPrice!=null ? x.qPrice * x.trips : null) + row('Zysk w miesiącu', x.qPrice!=null ? (x.qPrice - x.cost) * x.trips : null) : ''}
    ${x.rev!=null ? `<div class="mt-cr"><span>Obecna stawka</span><b>${zl(Math.round(x.rev))} · marża ${Math.round(x.margin * 100)}%</b></div>` : ''}`;
}
/* przypisanie wyliczeń do trasy z zakładki Trasy – z podglądem „było / będzie” */
function plAssignForm(r){
  const x = mtCalcData(r), price = x.rev;
  const free = S.routes.filter(t => t.active!==false && !(S.routePlans || []).some(p => p.routeId===t.id && p.id!==r.id)).sort((a, b) => String(a.code).localeCompare(String(b.code), 'pl', {numeric: true}));
  editing = {col: 'pl-assign', id: r.id, base: {}, special: () => plAssignSave(r)};
  $('#dlg-title').textContent = 'Przypisz wyliczenia do trasy';
  $('#dlg-body').innerHTML = `<div class="field full"><label for="pl-a-route">Trasa</label><select id="pl-a-route"><option value="">— wybierz —</option>${free.map(t => `<option value="${esc(t.id)}" ${t.id===r.routeId ? 'selected' : ''}>${esc(t.code)} ${esc(t.name)}</option>`).join('')}</select></div>
    <div class="field full"><span class="label">Co trafi do trasy</span>${price==null ? '<span class="muted small">Bez stawki – wpisz ją w „Przychód”, jeśli chcesz ją przenieść.</span>' : ''}<label class="check small"><input type="radio" name="pl-a-mode" value="kurs" checked> Stawka za kurs: <b>${price!=null ? zl(Math.round(price)) : '—'}</b></label>
      <label class="check small"><input type="radio" name="pl-a-mode" value="km"> Stawka za km: <b>${price!=null && x.invKm ? plFmt(Math.round(price / x.invKm * 100) / 100) + ' zł' : '—'}</b> (${plFmt(Math.round(x.invKm))} km do faktury)</label>
      ${mtStops(r).length ? `<label class="check small"><input type="checkbox" id="pl-a-stops" checked> Przenieś też przystanki z mapy (${mtStops(r).length}) – kierowca zobaczy je w telefonie</label>` : ''}</div>
    <div class="field full" id="pl-a-diff"></div><div class="warnline" id="dlg-warn" hidden></div>`;
  $('#dlg-save').textContent = 'Przypisz'; $('#dlg-del').hidden = true; $('#scrim').hidden = false;
  editing.plX = x; editing.plPrice = price; plAssignDiff();
}
function plAssignVals(){
  const x = editing.plX, mode = (document.querySelector('[name="pl-a-mode"]:checked') || {}).value || 'kurs';
  const rate = editing.plPrice==null ? null : mode==='km' ? (x.invKm ? Math.round(editing.plPrice / x.invKm * 100) / 100 : null) : Math.round(editing.plPrice);
  return {km: x.invKm ? Math.round(x.invKm) : null, mode, rate, driver: Math.round(x.drv), cost: Math.round(x.tolls + x.other), extraKm: Number(x.v('extraKm')) || 0};
}
function plAssignDiff(){
  const rid = $('#pl-a-route') && $('#pl-a-route').value, box = $('#pl-a-diff'); if (!box) return;
  if (!rid){ box.innerHTML = '<span class="muted small">Wybierz trasę, żeby zobaczyć, co się zmieni.</span>'; return; }
  const t = byId('routes', rid), rc = rtCfg().routes[rid] || {}, n = plAssignVals();
  const mm = m => m==='km' ? 'zł/km' : 'zł/kurs';
  const line = (l, a, b) => `<tr${String(a)!==String(b) ? ' class="chg"' : ''}><td>${l}</td><td class="r">${a ?? '—'}</td><td class="r"><b>${b ?? '—'}</b></td></tr>`;
  box.innerHTML = `<table class="pl-diff"><thead><tr><th></th><th class="r">Było</th><th class="r">Będzie</th></tr></thead><tbody>
    ${line('Km do faktury', t.km ? plFmt(t.km) : null, n.km!=null ? plFmt(n.km) : null)}
    ${line('Stawka', rc.rate ? plFmt(rc.rate) + ' ' + mm(rc.mode) : null, n.rate!=null ? plFmt(n.rate) + ' ' + mm(n.mode) : null)}
    ${line('Koszt kierowcy na kurs (łącznie)', rc.driver ? plFmt(rc.driver) + ' zł' : null, plFmt(n.driver) + ' zł')}
    ${line('Opłaty i inne na kurs', rc.cost ? plFmt(rc.cost) + ' zł' : null, plFmt(n.cost) + ' zł')}
    ${line('Dodatkowe km na kurs', rc.extraKm ? plFmt(rc.extraKm) : null, n.extraKm ? plFmt(n.extraKm) : null)}</tbody></table>`;
}
document.addEventListener('change', e => { if (editing && editing.col==='pl-assign' && (e.target.id==='pl-a-route' || e.target.name==='pl-a-mode')) plAssignDiff(); });
async function plAssignSave(r){
  const rid = $('#pl-a-route').value, w = $('#dlg-warn');
  if (!rid){ w.textContent = 'Wybierz trasę.'; w.hidden = false; return; }
  const n = plAssignVals(), cfg = rtCfg(), stops = $('#pl-a-stops') ? $('#pl-a-stops').checked : false;
  const btn = $('#dlg-save'); btn.disabled = true;
  try {
    if (n.km) await db.collection('routes').doc(rid).update({km: n.km});
    const routes = {...cfg.routes, [rid]: {...(cfg.routes[rid] || {}), mode: n.mode, ...(n.rate!=null ? {rate: n.rate} : {}), driver: n.driver, cost: n.cost, extraKm: n.extraKm}};
    await db.collection('settings').doc('route_fin').set({routes, months: cfg.months});
    // plan przypięty do trasy (przystanki – tylko gdy zaznaczone)
    await db.collection('routePlans').doc(r.id).update({routeId: rid});
    if (stops) await mtSyncRoute({...r, routeId: rid});
    closeForm(); toast(`Przypisano wyliczenia do trasy ${byId('routes', rid).code}`); render();
  } catch(err){ handleWriteErr(err); }
  finally { btn.disabled = false; }
}
/* nowa wycena bez mapy */
function plNewQuote(){
  editing = {col: 'pl-newq', id: null, base: {}, special: plNewQuoteSave};
  $('#dlg-title').textContent = 'Nowa wycena (bez mapy)';
  $('#dlg-body').innerHTML = `<div class="field full"><label for="pl-q-name">Nazwa *</label><input id="pl-q-name" maxlength="80" placeholder="np. Wrocław – Praga dla firmy X"></div>
    <div class="field"><label for="pl-q-km">Km kursu *</label><input id="pl-q-km" type="text" inputmode="decimal" placeholder="np. 640"></div>
    <div class="field"><label for="pl-q-client">Klient</label><input id="pl-q-client" maxlength="100"></div>
    <div class="field full"><span class="muted small">Pozostałe dane (kierowca, opłaty, liczba kursów, marża) wpiszesz w wycenie. Punkty na mapie możesz dodać później w trybie „Mapa”.</span></div><div class="warnline" id="dlg-warn" hidden></div>`;
  $('#dlg-save').textContent = 'Utwórz'; $('#dlg-del').hidden = true; $('#scrim').hidden = false;
  setTimeout(() => $('#pl-q-name')?.focus(), 30);
}
async function plNewQuoteSave(){
  const name = $('#pl-q-name').value.trim(), km = rtNum($('#pl-q-km').value), w = $('#dlg-warn');
  if (!name){ w.textContent = 'Wpisz nazwę.'; w.hidden = false; return; }
  if (!(km > 0)){ w.textContent = 'Wpisz km kursu.'; w.hidden = false; return; }
  const ref = db.collection('routePlans').doc();
  try { const cc = {km, qClient: $('#pl-q-client').value.trim() || undefined, qStatus: 'szkic', qDate: today()};
    await ref.set({name, color: MT_COLORS[(S.routePlans || []).length % MT_COLORS.length], stops: [], via: [], routeId: null, calc: cc});
    if (optOn('planCalc')) await db.collection('planCalc').doc(ref.id).set({calc: cc});
    mtActive = ref.id; plMode = 'koszty'; closeForm(); toast('Utworzono wycenę'); render(); } catch(err){ handleWriteErr(err); }
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-pl-mode],[data-pl-row],[data-pl-new-quote],[data-pl-set-rate],[data-pl-assign]'); if (!t) return;
  const d = t.dataset;
  if (d.plMode){ plMode = d.plMode; render(); setTimeout(() => mtMap && mtMap.invalidateSize(), 260); return; }
  if (d.plRow){ mtActive = d.plRow; render(); return; }
  if ('plNewQuote' in d){ plNewQuote(); return; }
  const r = mtPlan(mtActive); if (!r) return;
  if ('plSetRate' in d){ const x = mtCalcData(r); if (x.qPrice==null) return; mtWrite(() => mtSavePlan(r, {calc: {...(r.calc || {}), revMode: 'kurs', revRate: Math.round(x.qPrice)}})).then(() => toast('Ustawiono stawkę ' + zl(Math.round(x.qPrice)) + ' za kurs')); return; }
  if ('plAssign' in d){ plAssignForm(r); return; }
});
document.addEventListener('change', e => {
  if (e.target.dataset && 'plPick' in e.target.dataset){ mtActive = e.target.value; render(); return; }
  if (e.target.dataset && e.target.dataset.plCfg){ const k = e.target.dataset.plCfg, n = rtNum(e.target.value); const cur = plCfg();
    if (n==null || isNaN(n) || n <= 0){ toast('Wpisz liczbę większą od zera, np. 1,6'); e.target.value = rtShow(cur[k]); return; }
    mtWrite(() => db.collection('settings').doc('planner').set({...cur, [k]: n})).then(() => toast('Zapisano przelicznik ' + rtShow(n))); }
});

/* stawka ogólna z zaznaczonych tras: „na zero” (koszty) i „tyle ile wychodzi” (obecne stawki) – na km do faktury i na kurs */
function plAvgHtml(sel){
  if (!sel.length) return '<p class="muted small">Zaznacz co najmniej jedną trasę w tabeli.</p>';
  const w = ({x}) => plWeigh ? (x.trips || 0) : 1;
  const useW = plWeigh && sel.every(o => o.x.trips > 0);
  const wt = o => useW ? w(o) : 1;
  const sum = f => sel.reduce((a, o) => a + f(o) * wt(o), 0);
  const km = sum(o => o.x.invKm || o.x.kmAll || 0), trips = sum(() => 1);
  const cost = sum(o => o.x.cost || 0), withRev = sel.filter(o => o.x.rev!=null);
  const revAll = withRev.length===sel.length ? sum(o => o.x.rev || 0) : null;
  const f2 = n => n==null || !isFinite(n) ? '—' : new Intl.NumberFormat('pl-PL', {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(n) + ' zł';
  const zl0 = n => n==null || !isFinite(n) ? '—' : zl(Math.round(n));
  return `<div class="mt-calc pl-avg">
    <div class="mt-cr"><span><b>Stawka ogólna – ${sel.length} ${isPlural(sel.length, 'trasa', 'trasy', 'tras')}</b></span><label class="check small"><input type="checkbox" data-pl-weigh ${plWeigh ? 'checked' : ''}> ważona liczbą kursów w miesiącu</label></div>
    ${plWeigh && !useW ? '<p class="muted small" style="margin:0">Nie każda zaznaczona trasa ma liczbę kursów w miesiącu – liczę zwykłą średnią (każda trasa tak samo).</p>' : ''}
    <div class="pl-avg-g"><span></span><b>Na zero</b><b>Tyle ile wychodzi</b>
      <span>za km (do faktury)</span><span class="num">${f2(km ? cost / km : null)}</span><span class="num">${f2(revAll!=null && km ? revAll / km : null)}</span>
      <span>za kurs</span><span class="num">${zl0(trips ? cost / trips : null)}</span><span class="num">${zl0(revAll!=null && trips ? revAll / trips : null)}</span>
      ${revAll!=null ? `<span>marża</span><span class="num">0%</span><span class="num">${revAll ? Math.round((revAll - cost) / revAll * 100) + '%' : '—'}</span>` : ''}</div>
    ${revAll==null ? `<p class="muted small" style="margin:0">„Tyle ile wychodzi” policzę, gdy każda zaznaczona trasa ma wpisaną stawkę (brakuje: ${sel.filter(o => o.x.rev==null).map(o => esc(o.r.name)).join(', ')}).</p>` : ''}
    <p class="muted small" style="margin:0">„Na zero” = stawka, przy której przychód pokrywa wszystkie koszty (paliwo, auto, kierowca łącznie, opłaty). „Tyle ile wychodzi” = średnia z obecnych stawek i dopłat.</p></div>`;
}
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset && t.dataset.plSel){ if (t.checked) plSel.add(t.dataset.plSel); else plSel.delete(t.dataset.plSel); try { localStorage.setItem('ef-pl-sel', JSON.stringify([...plSel])); } catch(_){} render(); return; }
  if (t.dataset && 'plAll' in t.dataset){ mtRoutes().forEach(r => t.checked ? plSel.add(r.id) : plSel.delete(r.id)); try { localStorage.setItem('ef-pl-sel', JSON.stringify([...plSel])); } catch(_){} render(); return; }
  if (t.dataset && 'plWeigh' in t.dataset){ plWeigh = t.checked; try { localStorage.setItem('ef-pl-weigh', plWeigh ? '1' : '0'); } catch(_){} render(); }
});
document.addEventListener('click', e => { if (e.target.closest('[data-pl-sel],[data-pl-all]')) e.stopPropagation(); }, true);

/* ptaszek: klient aktywny / chwilowo nie zamawia (tylko planowanie – nie usuwa przystanku) */
document.addEventListener('change', e => {
  const id = e.target.dataset && e.target.dataset.mtOn; if (!id) return;
  const r = mtPlan(mtActive); if (!r) return;
  const stops = mtStops(r).map(s => s.id===id ? (e.target.checked ? (({off, ...x}) => x)(s) : {...s, off: true}) : s);
  mtWrite(() => mtSavePlan(r, {stops})).then(() => toast(e.target.checked ? 'Klient wrócił na trasę' : 'Klient pominięty – trasa przeliczona'));
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-mt-all-on]'); if (!b) return;
  const r = mtPlan(b.dataset.mtAllOn); if (!r) return;
  mtWrite(() => mtSavePlan(r, {stops: mtStops(r).map(({off, ...x}) => x)})).then(() => toast('Wszyscy klienci aktywni'));
});


/* ---------- Kalkulator stawki (tylko kierownik floty) ----------
   Skąd → (przez) → dokąd, km po drogach z serwera tras, opcjonalnie pusty powrót do miejsca startu.
   Koszty jak w zakładce „Koszty” (spalanie klasy z rankingu, cena paliwa z kart, koszt auta na km, kierowca z przelicznikiem),
   bez opłat drogowych. Wynik: cena za kurs i za km przy wybranej marży albo kwocie zysku. Ustawienia pamięta przeglądarka. */
let plK = null, plKSeq = 0;
function plKState(){
  if (!plK){ try { plK = JSON.parse(localStorage.getItem('pl-kalk') || 'null'); } catch(_){}
    plK = Object.assign({pts: [null, null, null], back: true, cls: 'pow25', res: {}, road: null}, plK || {}); plK.res = {}; }
  return plK;
}
function plKSave(){ try { const {res, busy, ...keep} = plK; localStorage.setItem('pl-kalk', JSON.stringify(keep)); } catch(_){} }
function plKDrvDef(){
  const m = plCfg().drvMult, v = Object.values((typeof rtCfg==='function' ? rtCfg().routes : {}) || {}).map(r => Number(r.driver)).filter(n => n > 0);
  return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length / m / 10) * 10 : 350;
}
function plKKey(k){ const P = k.pts.filter(Boolean); return P.length >= 2 ? P.map(p => p.lng.toFixed(5) + ',' + p.lat.toFixed(5)).join(';') + (k.back ? ';' + P[0].lng.toFixed(5) + ',' + P[0].lat.toFixed(5) : '') : ''; }
async function plKRoute(){
  const k = plKState(), key = plKKey(k); if (!key || (k.road && k.road.key===key) || k.busy===key) return;
  k.busy = key; render();
  let d = null;
  for (let i = 0; i < 4 && !d; i++){
    try { const x = await fetch(MT_OSRM[i % MT_OSRM.length] + key + '?overview=false', {signal: AbortSignal.timeout(20000)}); if (x.ok){ const j = await x.json(); if (j.code==='Ok' && j.routes && j.routes[0]) d = j.routes[0]; } } catch(_){}
    if (!d && i < 3) await new Promise(r => setTimeout(r, [1500, 4000, 8000][i]));
  }
  k.busy = null;
  if (d){ const legs = d.legs || [], nOut = k.pts.filter(Boolean).length - 1, sum = (a, f) => a.reduce((t, l) => t + l[f], 0);
    const out = legs.slice(0, nOut), back = legs.slice(nOut);
    k.road = {key, kmOut: sum(out, 'distance') / 1000, kmBack: sum(back, 'distance') / 1000, hOut: sum(out, 'duration') / 3600, hBack: sum(back, 'duration') / 3600}; }
  else k.road = {key, err: true};
  plKSave(); render();
}
function plKCalc(){
  const k = plKState(), road = k.road && k.road.key===plKKey(k) && !k.road.err ? k.road : null;
  const kmOut = k.km!=null && k.km!=='' ? Number(k.km) : road ? road.kmOut : null;
  const kmBack = k.back ? (k.kmBack!=null && k.kmBack!=='' ? Number(k.kmBack) : road ? road.kmBack : (kmOut || 0)) : 0;
  const calc = {km: kmOut || 0, extraKm: kmBack || 0, cls: k.cls, drvMode: 'kurs', drvRate: k.drv!=null && k.drv!=='' ? Number(k.drv) : plKDrvDef(), tolls: 0, other: 0};
  if (k.lp100!=null && k.lp100!=='') calc.lp100 = Number(k.lp100);
  if (k.price!=null && k.price!==''){ calc.priceSrc = 'reczna'; calc.price = Number(k.price); }
  if (k.otherKm!=null && k.otherKm!=='') calc.otherKm = Number(k.otherKm);
  if (k.profit!=null && k.profit!=='') calc.qProfit = Number(k.profit); else if (k.margin!=null && k.margin!=='') calc.margin = Number(k.margin);
  const x = mtCalcData({id: '__kalk', name: 'Kalkulator', stops: [], via: [], calc});
  const hDrive = road ? road.hOut + (k.back ? road.hBack : 0) : (kmOut ? (kmOut + kmBack) / 75 : 0);
  const breaks = Math.floor(hDrive / 4.5), hTot = hDrive + breaks * 0.75;
  return {k, road, kmOut, kmBack, x, hDrive, hTot, two: hDrive > 9};
}
function plKalkMode(){
  const {k, road, kmOut, kmBack, x, hDrive, hTot, two} = plKCalc();
  setTimeout(plKRoute, 0);
  const nf = n => new Intl.NumberFormat('pl-PL', {maximumFractionDigits: 0}).format(Math.round(n));
  const d2 = n => new Intl.NumberFormat('pl-PL', {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(n);
  const pt = (i, label, opt) => { const p = k.pts[i], r = k.res[i];
    return `<div class="plk-pt"><label class="mt-lbl">${label}${opt ? ' <span class="muted small">(opcjonalnie)</span>' : ''}</label>
      ${p ? `<div class="plk-sel"><span>${esc(p.label)}</span><button type="button" class="link" data-plk-clear="${i}">zmień</button></div>`
        : `<input type="search" autocomplete="off" data-plk-q="${i}" placeholder="adres lub miejscowość, np. Berlin" value="${esc(k['q' + i] || '')}">
        ${r && r.busy ? '<p class="muted small">Szukam…</p>' : r && r.list ? (r.list.length ? `<div class="plk-res">${r.list.map((o, j) => `<button type="button" data-plk-pick="${i}:${j}">${esc(o.label)}</button>`).join('')}</div>` : '<p class="muted small">Nic nie znaleziono – wpisz inaczej, np. samą miejscowość.</p>') : ''}`}</div>`; };
  const big = (l, v, cls = '') => `<div class="pl-k ${cls}"><span>${l}</span><b>${v}</b></div>`;
  const ok = x.cost > 0 && kmOut > 0;
  const roadTxt = k.busy ? 'Liczę km po drogach…' : k.road && k.road.err && k.road.key===plKKey(k) ? 'Serwer tras nie odpowiada – wpisz km ręcznie.' : '';
  return `<div class="plk">
    ${pt(0, 'Skąd')}${pt(1, 'Przez', true)}${pt(2, 'Dokąd')}
    <label class="check small"><input type="checkbox" data-plk="back" ${k.back ? 'checked' : ''}> Pusty powrót do miejsca startu</label>
    <label class="mt-f"><span>Km kursu${road && (k.km==null || k.km==='') ? ' <span class="muted small">(po drogach)</span>' : ''}</span><span class="mt-fi"><input type="text" inputmode="decimal" data-plk="km" value="${k.km!=null && k.km!=='' ? esc(String(k.km)) : ''}" placeholder="${road ? nf(road.kmOut) : 'wpisz'}"><em>km</em></span></label>
    ${k.back ? `<label class="mt-f"><span>Km powrotu</span><span class="mt-fi"><input type="text" inputmode="decimal" data-plk="kmBack" value="${k.kmBack!=null && k.kmBack!=='' ? esc(String(k.kmBack)) : ''}" placeholder="${road ? nf(road.kmBack) : kmOut ? nf(kmOut) : 'wpisz'}"><em>km</em></span></label>` : ''}
    ${roadTxt ? `<p class="muted small">${roadTxt}</p>` : ''}
    <label class="mt-f"><span>Auto</span><select data-plk="cls">${WCLS.map(([c, l]) => `<option value="${c}" ${k.cls===c ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="mt-f"><span>Marża</span><span class="mt-fi"><input type="text" inputmode="decimal" data-plk="margin" value="${k.margin!=null && k.margin!=='' ? esc(String(k.margin)) : ''}" placeholder="${plCfg().margin}" ${k.profit ? 'disabled' : ''}><em>%</em></span></label>
    <label class="mt-f"><span>albo zysk na kursie</span><span class="mt-fi"><input type="text" inputmode="decimal" data-plk="profit" value="${k.profit!=null && k.profit!=='' ? esc(String(k.profit)) : ''}" placeholder="zamiast marży"><em>zł</em></span></label>
    <div class="pl-sum">${ok ? `<div class="pl-kpis">${big('Cena za kurs (netto)', zl(Math.round(x.qPrice)), 'ok')}${big('Cena za km', d2(x.qPrice / (kmOut + kmBack)) + ' zł')}${big('Koszt kursu', zl(Math.round(x.cost)))}${big('Zysk', zl(Math.round(x.qPrice - x.cost)), x.qPrice - x.cost >= 0 ? 'ok' : 'bad')}</div>
      <p class="muted small plk-info">${nf(kmOut + kmBack)} km${kmBack ? ` (w tym powrót ${nf(kmBack)} km)` : ''} · jazda ok. ${d2(hDrive).replace(/,00$/, '')} h, z przerwami ok. ${d2(hTot).replace(/,00$/, '')} h · ${two ? '<b>ponad 9 h jazdy – 2 kierowców albo nocleg</b>' : '1 kierowca'}</p>
      <p class="muted small">Cena za km liczona od wszystkich km${kmBack ? ' (z powrotem)' : ''}. Bez opłat drogowych.</p>`
      : '<p class="muted">Wybierz skąd i dokąd (albo wpisz km), a policzę cenę.</p>'}</div>
    <details class="pl-more" ${k.more ? 'open' : ''} data-plk-more><summary>Więcej</summary>
      <label class="mt-f"><span>Spalanie</span><span class="mt-fi"><input type="text" inputmode="decimal" data-plk="lp100" value="${k.lp100 ?? ''}" placeholder="${d2(x.v('lp100'))}"><em>l/100</em></span></label>
      <label class="mt-f"><span>Cena paliwa netto</span><span class="mt-fi"><input type="text" inputmode="decimal" data-plk="price" value="${k.price ?? ''}" placeholder="${x.pricePln!=null ? d2(x.pricePln) : ''}"><em>zł/l</em></span></label>
      <label class="mt-f"><span>Kierowca na rękę za kurs</span><span class="mt-fi"><input type="text" inputmode="decimal" data-plk="drv" value="${k.drv ?? ''}" placeholder="${plKDrvDef()}"><em>zł</em></span></label>
      <label class="mt-f"><span>Koszty auta (leasing, OC, serwis)</span><span class="mt-fi"><input type="text" inputmode="decimal" data-plk="otherKm" value="${k.otherKm ?? ''}" placeholder="${d2(x.v('otherKm'))}"><em>zł/km</em></span></label>
      ${ok ? `<div class="mt-calc">${[['Paliwo', x.fuel], ['Auto', x.car], [`Kierowca (× ${String(x.mult).replace('.', ',')})`, x.drv]].map(([l, n]) => `<div class="mt-cr"><span>${l}</span><b>${zl(Math.round(n))}</b></div>`).join('')}</div>` : ''}
    </details>
    <div class="mt-row"><button type="button" class="small" data-plk-reset>Wyczyść</button><button type="button" class="small primary" data-plk-copy ${ok ? '' : 'disabled'}>Kopiuj wycenę</button></div>
  </div>`;
}
let plKT = null;
document.addEventListener('input', e => {
  const t = e.target; if (!t.dataset) return;
  if (t.dataset.plkQ!=null){ const k = plKState(), i = Number(t.dataset.plkQ); k['q' + i] = t.value; clearTimeout(plKT);
    if (t.value.trim().length < 3){ delete k.res[i]; return; }
    plKT = setTimeout(async () => { k.res[i] = {busy: true}; const sel = t.selectionStart; render(); const inp = document.querySelector(`[data-plk-q="${i}"]`); if (inp){ inp.focus(); try { inp.setSelectionRange(sel, sel); } catch(_){} }
      let list = []; try { list = (await mtGeocode(t.value.trim())).res.slice(0, 5); } catch(_){}
      k.res[i] = {list}; render(); const inp2 = document.querySelector(`[data-plk-q="${i}"]`); if (inp2){ inp2.focus(); const n = inp2.value.length; try { inp2.setSelectionRange(n, n); } catch(_){} } }, 600);
    return; }
});
document.addEventListener('change', e => {
  const t = e.target; if (!t.dataset || t.dataset.plk==null) return;
  const k = plKState(), f = t.dataset.plk;
  k[f] = t.type==='checkbox' ? t.checked : t.tagName==='SELECT' ? t.value : (t.value.trim()==='' ? '' : (rtNum(t.value) ?? ''));
  if (f==='profit' && k.profit!=='' ) k.margin = '';
  plKSave(); render(); if (f==='back') plKRoute();
});
document.addEventListener('toggle', e => { if (e.target.dataset && 'plkMore' in e.target.dataset) plKState().more = e.target.open; }, true);
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-plk-pick],[data-plk-clear],[data-plk-reset],[data-plk-copy]'); if (!b) return;
  const k = plKState(), d = b.dataset;
  if (d.plkPick){ const [i, j] = d.plkPick.split(':').map(Number), o = k.res[i] && k.res[i].list && k.res[i].list[j]; if (!o) return;
    k.pts[i] = {label: o.label, lat: o.lat, lng: o.lng}; delete k.res[i]; k['q' + i] = ''; k.km = ''; k.kmBack = ''; plKSave(); render(); plKRoute(); return; }
  if (d.plkClear!=null){ k.pts[Number(d.plkClear)] = null; k.km = ''; k.kmBack = ''; plKSave(); render(); return; }
  if (d.plkReset!=null){ plK = {pts: [null, null, null], back: true, cls: k.cls, res: {}, road: null}; plKSave(); render(); return; }
  if (d.plkCopy!=null){ const {kmOut, kmBack, x} = plKCalc(); if (!x.qPrice) return;
    const P = k.pts.filter(Boolean).map(p => p.label.split(',')[0] + (p.label.split(',').length > 2 ? ', ' + p.label.split(',').slice(-2, -1)[0].trim() : ''));
    const txt = `Wycena transportu${P.length >= 2 ? ': ' + P.join(' → ') : ''}\n${new Intl.NumberFormat('pl-PL').format(Math.round(kmOut + kmBack))} km${kmBack ? ' (z powrotem)' : ''}, bus ${k.cls==='do25' ? 'do 2,5 t' : 'do 3,5 t'}\nCena: ${zl(Math.round(x.qPrice))} netto (${new Intl.NumberFormat('pl-PL', {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(x.qPrice / (kmOut + kmBack))} zł/km)`;
    try { await navigator.clipboard.writeText(txt); toast('Skopiowano wycenę'); } catch(_){ toast('Nie udało się skopiować – zaznacz tekst ręcznie'); }
    return; }
});
