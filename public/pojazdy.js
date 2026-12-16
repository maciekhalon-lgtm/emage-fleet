/* Emage FLEET — pojazdy: lista pojazdów */
'use strict';
function viewVehicles(){
  const head = `<div class="bar ${actsOpen ? 'acts-open' : ''}"><h2>Pojazdy</h2><div class="tools"><input class="search" id="search" type="search" placeholder="Szukaj: rejestracja, marka…" value="${esc(q)}" aria-label="Szukaj pojazdu"><button class="acts-toggle" data-action="acts-toggle" aria-expanded="${actsOpen}">${ic("cog")}Więcej</button><span class="acts-sec">${P().manage || P().reports ? `<button data-action="veh-xlsx" title="Lista floty do Excela">${ic('chart')}Eksport</button>` : ''}${canWrite && P().vehicles==='rw' && typeof openQuickEdit==='function' ? `<button data-action="quick-edit" title="Zbiornik, rozmiar opon, rocznik, VIN, OC – wszystkie auta w jednej tabeli do edycji">${ic('cog')}Edytuj tabelą</button>` : ''}${canCreate('vehicles') && typeof fillMissing==='function' && fillMissing().length ? `<button data-action="fill-data" title="Rocznik, VIN, OC, umowy, gaśnice, opony – wszystkie auta w jednej tabeli">${ic('clip')}Uzupełnij dane (${fillMissing().length})</button>` : ''}${canCreate('vehicles')?'<button data-action="open-import">Import z Excela</button>':''}</span>${canCreate('vehicles')?'<button class="primary" data-new="vehicles">+ Dodaj pojazd</button>':''}</div></div>`;
  if (!S.vehicles.length) return head + loadingOr('vehicles', emptyBlock('Brak pojazdów w ewidencji','Dodaj pierwszy pojazd – numer rejestracyjny, markę i przebieg. Potem przypiszesz kierowców, terminy przeglądów i koszty.','<button class="primary" data-new="vehicles">+ Dodaj pojazd</button>', (canCreate('vehicles')?'<button data-action="open-import">Importuj z Excela</button>':''), 'vehicles'));
  const ql = q.toLowerCase();
  const urgentDl = v => { const nd = nextDeadline(v.id); return nd && ['bad','warn'].includes(dlState(nd).cls); };
  const theftIds = P().manage && typeof theftVehicles==='function' ? new Set(theftVehicles().map(x => x.v.id)) : new Set();
  const spBy = {}; if (P().manage && typeof fcSuspicious==='function'){ const ch = fcCheckedIds(); fcSuspicious().forEach(x => { if (!ch.has(x.row.id) && x.lvl==='bad') spBy[x.row.vehicleId] = (spBy[x.row.vehicleId] || 0) + 1; }); }
  const fuelAlarm = v => theftIds.has(v.id) || spBy[v.id] > 0;
  const F = {
    all:  ['Wszystkie', v => v.status!=='wycofany'],
    out:  ['W trasie', v => vehicleState(v).cls==='info' || vehicleState(v).txt.startsWith('Zdawanie')],   // jak „Flota teraz” na pulpicie: przejęte, łącznie ze zdaniem czekającym na potwierdzenie
    plan: ['Przydzielone', v => vehicleState(v).cls==='plan'],
    free: ['Wolne', v => vehicleState(v).cls==='ok'],
    att:  ['Wymaga uwagi', v => v.status!=='wycofany' && (['bad','warn'].includes(vehicleState(v).cls) || urgentDl(v) || fuelAlarm(v))],
    off:  ['Wycofane', v => v.status==='wycofany'],
  };
  if (!F[vehFilter]) vehFilter = 'all';
  const base = S.vehicles.filter(v => !ql || [v.plate,v.make,v.model,v.vin,respNames(v)].join(' ').toLowerCase().includes(ql));
  const chips = `<div class="pb-quick" style="margin-top:4px">${Object.entries(F).filter(([k, [, fn]]) => (k!=='off' && k!=='plan') || base.some(fn)).map(([k, [l, fn]]) => { const n = base.filter(fn).length;
    return `<button class="small ${vehFilter===k ? 'primary' : ''}" data-vf="${k}">${l} <span class="count ${k==='att' && n ? 'bad' : ''}">${n}</span></button>`; }).join('')}</div>`;
  const list = vehSorted(base.filter(F[vehFilter][1]));
  const rows = list.map(v => {
    const st = vehicleState(v); const nd = nextDeadline(v.id); const ds = nd && dlState(nd); const sk = svcKm(v.id), m30 = typeof odoRange==='function' ? odoRange(v.id, addDays(today(), -29), today()) : null;
    return `<tr class="click" data-card="${esc(v.id)}" tabindex="0" title="Otwórz kartę pojazdu">
      <td>${plate(v.plate)}<span class="sub">${esc(v.make)} ${esc(v.model)}</span></td>
      <td class="vt-st"><span class="pill ${st.cls}">${esc(st.txt)}</span>${typeof brkButton==='function' ? ' ' + brkButton(v) : ''}${theftIds.has(v.id) ? ' <span class="pill bad">podejrzane spalanie</span>' : ''}${spBy[v.id] ? ` <span class="pill bad">${spBy[v.id]} ${isPlural(spBy[v.id],'niemożliwe tankowanie','niemożliwe tankowania','niemożliwych tankowań')}</span>` : ''}</td>
      <td class="vt-dl">${nd?`<span class="pill ${ds.cls}">${esc(nd.type)}</span><span class="sub num">${esc(ds.txt)}</span>`:'<span class="muted">brak terminów</span>'}</td>
      <td class="r vt-c">${sk && sk.km ? `<b class="num">${km(sk.km)}</b><span class="sub">${sk.gps ? 'GPS' : 'z wpisów'}${m30 && m30.km > 0 ? ` · ${new Intl.NumberFormat('pl-PL').format(Math.round(m30.km))} km / 30 dni` : ''}</span>` : '<span class="muted">—</span>'}</td>
    </tr>`; }).join('');
  return head + chips + vehSortBar() + `<div class="panel tablewrap veh-tbl"><table><thead><tr>${vehTh('plate', 'Auto')}${vehTh('status', 'Status')}${vehTh('dl', 'Najbliższy termin')}${vehTh('km', 'Przebieg', 'r')}</tr></thead><tbody>${rows || `<tr><td colspan="4" class="muted">Brak pojazdów${q ? ` pasujących do „${esc(q)}”` : ' w tym filtrze'}.</td></tr>`}</tbody></table></div>`;
}
let vehFilter = 'all';
/* sortowanie listy pojazdów (zapamiętane w przeglądarce): klik w nagłówek kolumny albo wybór z listy; drugi klik odwraca kolejność */
const VEH_SORTS = {plate: 'Rejestracja', status: 'Status', dl: 'Najbliższy termin', km: 'Przebieg', km30: 'Km w ostatnich 30 dniach'};
let vehSort = (() => { try { const v = JSON.parse(localStorage.getItem('veh-sort') || 'null'); if (v && VEH_SORTS[v.k]) return v; } catch(_){} return {k: 'plate', dir: 1}; })();
function vehSetSort(k, dir){ vehSort = {k, dir: dir ?? (vehSort.k===k ? -vehSort.dir : (k==='km' || k==='km30' ? -1 : 1))}; try { localStorage.setItem('veh-sort', JSON.stringify(vehSort)); } catch(_){} render(); }
function vehSortVal(v, k){
  if (k==='plate') return String(v.plate || '');
  if (k==='status') return vehicleState(v).txt || '';
  if (k==='dl'){ const nd = nextDeadline(v.id); return nd ? String(nd.date || '9999-12-31') : '9999-12-31'; }
  if (k==='km'){ const sk = svcKm(v.id); return sk && sk.km ? Number(sk.km) : Number(v.km) || 0; }
  if (k==='km30'){ const m = typeof odoRange==='function' ? odoRange(v.id, addDays(today(), -29), today()) : null; return m && m.km > 0 ? m.km : 0; }
  return '';
}
function vehSorted(list){
  const {k, dir} = vehSort, cache = new Map(list.map(v => [v.id, vehSortVal(v, k)]));
  return list.slice().sort((a, b) => { const x = cache.get(a.id), y = cache.get(b.id);
    const c = typeof x==='number' && typeof y==='number' ? x - y : String(x).localeCompare(String(y), 'pl', {numeric: true});
    return (c || String(a.plate).localeCompare(String(b.plate))) * (c ? dir : 1); });
}
const vehTh = (k, label, cls) => `<th class="${cls || ''}"><button type="button" class="th-sort ${vehSort.k===k ? 'on' : ''}" data-vsort="${k}" title="Sortuj: ${esc(VEH_SORTS[k])}">${label}${vehSort.k===k ? (vehSort.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
function vehSortBar(){
  const dirTxt = k => k==='plate' || k==='status' ? ['A → Z', 'Z → A'] : k==='dl' ? ['najbliższe najpierw', 'najdalsze najpierw'] : ['od najmniejszego', 'od największego'];
  return `<div class="veh-sortbar"><label>Sortuj<select data-vsort-sel>${Object.entries(VEH_SORTS).map(([k, l]) => [1, -1].map(d => `<option value="${k}:${d}" ${vehSort.k===k && vehSort.dir===d ? 'selected' : ''}>${l} – ${dirTxt(k)[d > 0 ? 0 : 1]}</option>`).join('')).join('')}</select></label></div>`;
}
document.addEventListener('click', e => { const t = e.target.closest('[data-vsort]'); if (t) vehSetSort(t.dataset.vsort); });
document.addEventListener('change', e => { const t = e.target; if (t.dataset && 'vsortSel' in t.dataset){ const [k, d] = t.value.split(':'); vehSetSort(k, Number(d)); } });
document.addEventListener('click', e => { const t = e.target.closest('[data-vf]'); if (!t) return; vehFilter = t.dataset.vf; render(); });

/* Lista floty do Excela (np. dla ubezpieczyciela lub księgowości): dane auta, polisa, najbliższe terminy, przebieg, kto jeździ */
async function vehiclesXlsx(){
  let X; try { X = await loadXLSX(); } catch(_){ return toast('Nie udało się wczytać modułu Excel – sprawdź połączenie'); }
  const dl = (vid, type) => { const d = S.deadlines.filter(x => x.vehicleId===vid && x.type===type).sort((a, b) => String(a.date||'9999').localeCompare(String(b.date||'9999')))[0]; return d ? (d.date ? fdate(d.date) : d.kmDue ? km(d.kmDue) : '') : ''; };
  const rows = S.vehicles.slice().sort((a, b) => String(a.plate).localeCompare(b.plate)).map(v => {
    const b = S.bookings.find(x => x.vehicleId===v.id && holds(x));
    return {'Rejestracja': v.plate, 'Marka': v.make || '', 'Model': v.model || '', 'Rok': v.year || '', 'VIN': v.vin || '', 'Paliwo': v.fuel || '', 'Przebieg (km)': v.km || '',
      'Status': vehicleState(v).txt, 'Ubezpieczyciel': v.insurer || '', 'Nr polisy': v.policyNo || '', 'Polisa do': v.policyUntil ? fdate(v.policyUntil) : '',
      'Przegląd techniczny': dl(v.id, 'Przegląd techniczny'), 'OC': dl(v.id, 'Ubezpieczenie OC'), 'Serwis olejowy': dl(v.id, 'Serwis olejowy'),
      'Odpowiedzialni': respOf(v).map(dName).join(', '), 'Teraz jedzie': b ? crewName(b) : ''};
  });
  const wb = X.utils.book_new(), ws = X.utils.json_to_sheet(rows);
  ws['!cols'] = Object.keys(rows[0] || {}).map(k => ({wch: Math.max(10, k.length + 2)}));
  X.utils.book_append_sheet(wb, ws, 'Flota');
  await saveFile(`Emage-FLEET-flota-${today()}.xlsx`, new Uint8Array(X.write(wb, {type:'array', bookType:'xlsx'})));
}
document.addEventListener('click', e => { if (e.target.closest('[data-action="veh-xlsx"]')){ e.preventDefault(); vehiclesXlsx(); } });
