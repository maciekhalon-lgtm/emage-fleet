/* Emage FLEET — magazyn części do busów (migracja 084).
   Kierownik floty: dodaje części (próg zamówienia, pasuje do modeli aut), przyjmuje dostawy, robi korekty, wydaje na auto.
   Mechanik: przy „Wykonane/Naprawione” zaznacza użyte części – ze stanu schodzą po potwierdzeniu kierownika (trigger w bazie).
   Stan ≤ próg zamówienia → „Do zamówienia” (pulpit, dzwonek, telefon). */
'use strict';
const partsOn = () => optOn('parts');
const partsCanSee = () => !!(P().manage || P().service || P().mechanic);
let partsQ = '', partOpen = '';

const vModel = v => [v && v.make, v && v.model].filter(Boolean).join(' ').trim();
const partVids = p => (p.vehicleIds || []).filter(id => byId('vehicles', id));
const partFits = (p, v) => partVids(p).length ? partVids(p).includes(v && v.id) : (!p.models || !p.models.length || p.models.some(m => vModel(v).toLowerCase().includes(String(m).toLowerCase())));
const partHasFit = p => partVids(p).length > 0 || (p.models && p.models.length > 0);
function partFitTxt(p){
  const ps = partVids(p).map(id => byId('vehicles', id).plate).sort();
  if (ps.length) return ps.length > 4 ? `${ps.slice(0, 4).join(', ')} +${ps.length - 4}` : ps.join(', ');
  return p.models && p.models.length ? p.models.join(', ') : '';
}
const partLow = p => p.active!==false && Number(p.minQty) > 0 && Number(p.stock) <= Number(p.minQty);
const partsLow = () => S.parts.filter(partLow).sort((a, b) => (a.stock - a.minQty) - (b.stock - b.minQty));
const qtyTxt = (n, unit) => `${String(Math.round(Number(n || 0) * 100) / 100).replace('.', ',')} ${unit || 'szt'}`;
const partState = p => Number(p.stock) <= 0 ? ['bad', 'brak'] : partLow(p) ? ['warn', 'do zamówienia'] : ['ok', 'jest'];
const allModels = () => [...new Set(S.vehicles.filter(v => v.status!=='wycofany').map(vModel).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pl'));

/* ---------- widok: Serwis → Magazyn części ---------- */
function viewParts(){
  if (!partsCanSee()) return '';
  if (!partsOn()) return `<div class="bar"><h2>Magazyn części</h2></div>${loadingOr('parts', `<div class="panel empty"><p>Magazyn części wymaga uruchomienia migracji 084 w bazie.</p></div>`)}`;
  const q = partsQ.trim().toLowerCase(), man = !!P().manage;
  const list = S.parts.filter(p => p.active!==false).filter(p => !q || [p.name, p.code, p.supplier, ...(p.models || []), ...partVids(p).map(id => byId('vehicles', id).plate)].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (partLow(b) - partLow(a)) || a.name.localeCompare(b.name, 'pl'));
  const low = partsLow();
  const head = `<div class="bar"><h2>Magazyn części</h2><div class="tools">${man ? `<button class="ghost" data-part-xlsx>${ic('download')}Excel</button>
      <button class="ghost" data-part-new>${ic('plus')}Nowa część</button><button class="primary" data-part-move="dostawa">Przyjmij dostawę</button>` : ''}</div></div>
    ${low.length ? `<div class="panel mech-panel"><div class="sec-head"><h3>Do zamówienia</h3><span class="count bad">${low.length}</span>${man ? '<button type="button" class="small ghost" data-part-order>Kopiuj listę zamówienia</button>' : ''}</div>
      ${low.map(p => `<div class="mini"><span><b>${esc(p.name)}</b>${p.code ? ` <span class="muted small">${esc(p.code)}</span>` : ''}<span class="sub">zostało ${qtyTxt(p.stock, p.unit)} · próg ${qtyTxt(p.minQty, p.unit)}${p.supplier ? ' · ' + esc(p.supplier) : ''}</span></span>
        ${man ? `<button type="button" class="small primary" data-part-move="dostawa" data-part="${esc(p.id)}">Przyjmij dostawę</button>` : ''}</div>`).join('')}</div>` : ''}
    <div class="wb-filters"><input type="search" data-part-q placeholder="Szukaj części, numeru, dostawcy, modelu auta…" value="${esc(partsQ)}" aria-label="Szukaj części"></div>`;
  if (!S.parts.length) return head + `<div class="panel empty"><p>${man ? 'Dodaj pierwszą część: „Nowa część” – np. filtr oleju, z progiem zamówienia i modelami aut, do których pasuje.' : 'Kierownik floty nie dodał jeszcze części do magazynu.'}</p></div>`;
  const rows = list.map(p => { const [tone, lab] = partState(p), mv = partOpen===p.id ? S.partMoves.filter(m => m.partId===p.id).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)).slice(0, 15) : [];
    return `<tr class="${partOpen===p.id ? 'zw-on' : ''}"><td data-l="Część"><button type="button" class="linkish" data-part-open="${esc(p.id)}"><b>${esc(p.name)}</b></button>${p.code ? `<span class="sub">${esc(p.code)}</span>` : ''}</td>
      <td class="num" data-l="Stan"><b>${qtyTxt(p.stock, p.unit)}</b></td><td class="num" data-l="Próg">${Number(p.minQty) > 0 ? qtyTxt(p.minQty, p.unit) : '—'}</td>
      <td data-l="Status"><span class="pill ${tone}">${lab}</span></td><td data-l="Pasuje do">${partHasFit(p) ? `<span title="${esc(partVids(p).map(id => byId('vehicles', id).plate).sort().join(', '))}">${esc(partFitTxt(p))}</span>` : '<span class="muted">wszystkie auta</span>'}</td>
      <td data-l="Dostawca">${esc(p.supplier || '')}</td>
      <td class="r">${man ? `<button type="button" class="small ghost" data-part-move="zuzycie" data-part="${esc(p.id)}">Wydaj na auto</button><button type="button" class="small ghost" data-part-move="korekta" data-part="${esc(p.id)}">Korekta</button><button type="button" class="small ghost" data-part-edit="${esc(p.id)}">Edytuj</button>` : ''}</td></tr>
      ${partOpen===p.id ? `<tr class="part-hist"><td colspan="7">${mv.length ? mv.map(m => `<div class="mini"><span class="num">${fdate(m.date)}</span><span class="pill ${m.kind==='dostawa' ? 'ok' : m.kind==='zuzycie' ? 'info' : ''}">${m.kind==='dostawa' ? 'Dostawa' : m.kind==='zuzycie' ? 'Zużycie' : 'Korekta'}</span>
        <b class="num">${m.kind==='zuzycie' ? '−' : m.qty > 0 ? '+' : ''}${qtyTxt(m.qty, p.unit)}</b><span class="sub">${m.vehicleId ? esc((byId('vehicles', m.vehicleId) || {}).plate || '') + ' · ' : ''}${esc(m.note || '')}${m.mechReportId ? ' · zgłoszenie mechanika' : ''}</span>
        ${man && !m.mechReportId ? `<button type="button" class="small ghost" data-part-mdel="${esc(m.id)}" title="Usuń wpis (stan się cofnie)">${ic('x')}</button>` : ''}</div>`).join('') : '<p class="muted small">Brak ruchów tej części.</p>'}</td></tr>` : ''}`; }).join('');
  return head + `<div class="panel tablewrap"><table class="stack parts-tbl"><thead><tr><th>Część</th><th class="num">Stan</th><th class="num">Próg zamówienia</th><th>Status</th><th>Pasuje do</th><th>Dostawca</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="muted">Brak części dla tego wyszukiwania.</td></tr>'}</tbody></table></div>
    <p class="muted small">Kliknij nazwę części, żeby zobaczyć historię (dostawy, zużycie na auta). Części użyte przez mechanika schodzą ze stanu, gdy kierownik floty potwierdzi jego zgłoszenie.</p>`;
}

/* ---------- formularze kierownika ---------- */
async function writeStock(move, createPart=null){
  const {error}=await sb.rpc('fleet_stock_095',{m:move,initial_part:createPart});
  if(error) throw dbErr(error);
  await Promise.all(['parts','partMoves'].map(refresh));
}
function openPartForm(id){
  const nid=newId(), moveId=newId();
  const p = id ? byId('parts', id) : null;
  const vs = S.vehicles.filter(v => v.status!=='wycofany'), sel = new Set(p ? (partVids(p).length ? partVids(p) : vs.filter(v => partHasFit(p) && partFits(p, v)).map(v => v.id)) : []);
  const groups = [...new Set(vs.map(v => vModel(v) || 'Inne'))].sort((a, b) => a.localeCompare(b, 'pl')).map(m => [m, vs.filter(v => (vModel(v) || 'Inne')===m).sort((a, b) => a.plate.localeCompare(b.plate))]);
  editing = {col: 'part', base: {}, special: async () => {
    const w = $('#dlg-warn'), name = $('#pt-name').value.trim();
    if (!name){ w.textContent = 'Podaj nazwę części.'; w.hidden = false; return; }
    const data = {name, substituteGroup:$('#pt-group').value.trim()||null, code: $('#pt-code').value.trim() || null, unit: $('#pt-unit').value, minQty: Number($('#pt-min').value || 0),
      vehicleIds: [...document.querySelectorAll('[data-pt-veh]:checked')].map(c => c.value), models: [], supplier: $('#pt-sup').value.trim() || null,
      price: $('#pt-price').value ? Number($('#pt-price').value) : null, note: $('#pt-note').value.trim() || null};
    const btn = $('#dlg-save'); btn.disabled = true;
    try {
      if (p) await db.collection('parts').doc(p.id).update(data);
      else {
        const qty=Number($('#pt-stock').value||0);
        if(!Number.isFinite(qty)||qty<0){ w.hidden=false; w.textContent='Sprawdź stan początkowy.'; return; }
        await writeStock({id:moveId, partId:nid, date:today(), kind:'dostawa', qty, note:'stan początkowy'},toDb('parts',{...data,id:nid}));
      }
      closeForm(); toast(p ? 'Zapisano część' : 'Dodano część do magazynu');
    } catch(err){ handleWriteErr(err); } finally { btn.disabled = false; }
  }};
  $('#dlg-title').textContent = p ? 'Edytuj część' : 'Nowa część';
  $('#dlg-body').innerHTML = `<div class="field full"><label for="pt-name">Nazwa *</label><input id="pt-name" value="${esc(p ? p.name : '')}" placeholder="np. Filtr oleju"></div>
    <div class="field"><label for="pt-group">Potwierdzona grupa zamienników</label><input id="pt-group" maxlength="64" value="${esc(p?.substituteGroup||'')}" placeholder="Puste = bez zamienników"></div>
    <div class="field"><label for="pt-code">Numer katalogowy</label><input id="pt-code" value="${esc(p ? p.code || '' : '')}" placeholder="np. OC 1196"></div>
    <div class="field"><label for="pt-unit">Jednostka</label><select id="pt-unit">${['szt', 'l', 'kpl', 'op'].map(u => `<option ${(p ? p.unit : 'szt')===u ? 'selected' : ''}>${u}</option>`).join('')}</select></div>
    ${p ? '' : `<div class="field"><label for="pt-stock">Stan teraz</label><input id="pt-stock" type="number" inputmode="decimal" min="0" step="any" placeholder="0"></div>`}
    <div class="field"><label for="pt-min">Próg zamówienia</label><input id="pt-min" type="number" inputmode="decimal" min="0" step="any" value="${p ? p.minQty : ''}" placeholder="np. 3"></div>
    <div class="field"><label for="pt-sup">Dostawca</label><input id="pt-sup" value="${esc(p ? p.supplier || '' : '')}"></div>
    <div class="field"><label for="pt-price">Cena za ${esc(p ? p.unit : 'szt')} (zł)</label><input id="pt-price" type="number" inputmode="decimal" min="0" step="0.01" value="${p && p.price != null ? p.price : ''}"></div>
    <div class="field full"><span class="label">Pasuje do aut (nic nie zaznaczone = do wszystkich)</span>
      ${groups.map(([m, list]) => `<div class="pt-group"><div class="pt-ghead"><b>${esc(m)}</b><button type="button" class="small ghost" data-pt-all="${esc(m)}">zaznacz wszystkie</button></div>
        <div class="pt-models">${list.map(v => `<label class="chk"><input type="checkbox" data-pt-veh data-pt-m="${esc(m)}" value="${esc(v.id)}" ${sel.has(v.id) ? 'checked' : ''}> ${esc(v.plate)}</label>`).join('')}</div></div>`).join('')}</div>
    <div class="field full"><label for="pt-note">Notatka</label><input id="pt-note" value="${esc(p ? p.note || '' : '')}"></div>
    <p class="muted small field full">Gdy stan spadnie do progu zamówienia, dostaniesz powiadomienie „Zamów: …” i część pojawi się w „Do zamówienia”.</p>
    ${p ? `<div class="field full"><button type="button" class="small ghost danger" data-part-off="${esc(p.id)}">Usuń część z magazynu</button></div>` : ''}
    <div class="warnline" id="dlg-warn" hidden></div>`;
  $('#dlg-save').textContent = p ? 'Zapisz' : 'Dodaj część'; $('#dlg-del').hidden = true; $('#scrim').hidden = false;
}
function openPartMove(kind, partId){
  const operation=newId();
  const parts = S.parts.filter(p => p.active!==false).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const vs = S.vehicles.filter(v => v.status!=='wycofany').sort((a, b) => a.plate.localeCompare(b.plate));
  editing = {col: 'part-move', base: {}, special: async () => {
    const w = $('#dlg-warn'), warn = t => { w.textContent = t; w.hidden = false; };
    const pid = $('#pm-part').value, p = byId('parts', pid), date = $('#pm-date').value, raw = Number(String($('#pm-qty').value).replace(',', '.'));
    if(!$('#pm-qty').value.trim() || !Number.isFinite(raw)) return warn('Wpisz ilość lub faktyczny stan.');
    if (!p) return warn('Wybierz część.'); if (!date) return warn('Podaj datę.');
    let qty = raw;
    if (kind==='korekta'){ qty = Math.round((raw - Number(p.stock)) * 100) / 100; if (!isFinite(raw) || raw < 0) return warn('Wpisz faktyczny stan.'); if (!qty) return warn('Stan się zgadza – nie ma czego korygować.'); }
    else if (!(raw > 0)) return warn('Wpisz ilość.');
    const next=kind==='korekta'?raw:Number(p.stock)+(kind==='zuzycie'?-raw:raw);
    const signature=JSON.stringify([pid,raw,p.stock,$('#pm-veh')?.value]);
    if ((kind==='korekta'||next<0) && w.dataset.over!==signature){
      w.dataset.over=signature;
      return warn(partLabel(p)+' • '+qtyTxt(p.stock,p.unit)+' → '+qtyTxt(next,p.unit)+'. '+(next<0?'Ujemny stan. ':'')+'Kliknij ponownie, aby potwierdzić.');
    }
    const btn = $('#dlg-save'); btn.disabled = true;
    try {
      const pr = $('#pm-price') && $('#pm-price').value ? Number($('#pm-price').value) : null;
      if(pr!=null && (!Number.isFinite(pr)||pr<0)) return warn('Sprawdź cenę.');
      await writeStock({id:operation,partId:pid,date,kind,qty,expected:Number(p.stock),vehicleId:kind==='zuzycie'?($('#pm-veh').value||null):null,price:pr,note:$('#pm-note').value.trim()||null});
      closeForm(); toast(kind==='dostawa' ? 'Przyjęto dostawę na stan' : kind==='zuzycie' ? 'Wydano część na auto' : 'Zapisano korektę stanu');
    } catch(err){ handleWriteErr(err); } finally { btn.disabled = false; }
  }};
  const p0 = partId ? byId('parts', partId) : null;
  $('#dlg-title').textContent = kind==='dostawa' ? 'Przyjmij dostawę' : kind==='zuzycie' ? 'Wydaj część na auto' : 'Korekta stanu części';
  $('#dlg-body').innerHTML = `<div class="field full"><label for="pm-part">Część *</label><select id="pm-part"><option value="">— wybierz —</option>${parts.map(p => `<option value="${esc(p.id)}" ${p0 && p0.id===p.id ? 'selected' : ''}>${esc(p.name)}${p.code ? ' · ' + esc(p.code) : ''} (stan ${qtyTxt(p.stock, p.unit)})</option>`).join('')}</select></div>
    <div class="field"><label for="pm-date">Data *</label><input id="pm-date" type="date" value="${today()}"></div>
    <div class="field"><label for="pm-qty">${kind==='korekta' ? 'Faktyczny stan *' : 'Ilość *'}</label><input id="pm-qty" type="number" inputmode="decimal" min="0" step="any" value="${kind==='korekta' && p0 ? p0.stock : ''}"></div>
    ${kind==='zuzycie' ? `<div class="field"><label for="pm-veh">Auto</label><select id="pm-veh"><option value="">—</option>${vs.map(v => `<option value="${esc(v.id)}">${esc(v.plate)} · ${esc(vModel(v))}</option>`).join('')}</select></div>` : ''}
    ${kind==='dostawa' ? `<div class="field"><label for="pm-price">Cena za sztukę (zł)</label><input id="pm-price" type="number" inputmode="decimal" min="0" step="0.01" value="${p0 && p0.price != null ? p0.price : ''}"></div>` : ''}
    <div class="field full"><label for="pm-note">Notatka</label><input id="pm-note" placeholder="${kind==='dostawa' ? 'np. nr faktury, dostawca' : ''}"></div>
    <div class="warnline" id="dlg-warn" hidden></div>`;
  const reset=()=>{ const w=$('#dlg-warn');delete w.dataset.over;w.hidden=true; };
  $('#pm-part').onchange=()=>{ reset();$('#pm-qty').value='';const p=byId('parts',$('#pm-part').value); if($('#pm-price')) $('#pm-price').value=p?.price??''; };
  $('#pm-qty').oninput=reset;
  $('#dlg-save').textContent = kind==='dostawa' ? 'Przyjmij' : kind==='zuzycie' ? 'Wydaj' : 'Zapisz korektę'; $('#dlg-del').hidden = true; $('#scrim').hidden = false;
}

/* ---------- mechanik: użyte części w zgłoszeniu „Wykonane / Naprawione” ---------- */
// Zamiennik wymaga zatwierdzonej grupy oraz zgodności obu numerów z autem.
const partSubs = (p,vid) => {
  const v=byId('vehicles',vid);
  if(!v || !p.substituteGroup || !partHasFit(p) || !partFits(p,v)) return [];
  return S.parts.filter(x=>x.active!==false && x.id!==p.id && x.unit===p.unit && x.substituteGroup===p.substituteGroup && partHasFit(x) && partFits(x,v));
};
const partLabel = p => `${p.name}${p.code ? ' (' + p.code + ')' : ''}`;
function partsPicker(vid, pre){
  if (!partsOn() || !S.parts.length) return '';
  const v = byId('vehicles', vid) || {}, act = S.parts.filter(p => p.active!==false);
  const ord = (a, b) => a.name.localeCompare(b.name, 'pl') || (Number(b.stock) - Number(a.stock));
  const fit = act.filter(p => partHasFit(p) && partFits(p, v)).sort(ord), other = act.filter(p => !fit.includes(p)).sort(ord);
  const row = p => { const subs = partSubs(p,vid), none = Number(p.stock) <= 0;
    return `<label class="pt-use${subs.length ? ' pt-sub' : ''}"><span>${esc(p.name)}${p.code ? ` <b class="pt-code">${esc(p.code)}</b>` : ''}${subs.length ? ' <span class="pill info">zamiennik</span>' : ''}<span class="sub">${none ? '<span class="pill bad">brak na stanie</span>' : 'na stanie ' + qtyTxt(p.stock, p.unit)}</span></span>
    <input type="number" inputmode="decimal" min="0" step="any" placeholder="0" data-pt-use="${esc(p.id)}" value="${pre && pre[p.id] ? pre[p.id] : ''}" aria-label="Ile użyto: ${esc(partLabel(p))}"></label>`; };
  const hasSubs = act.some(p => partSubs(p,vid).length);
  return `<div class="field full"><span class="label">Użyte części z magazynu</span>
    ${fit.length ? `<p class="muted small">Pasują do ${esc(vModel(v) || 'tego auta')}:</p>${fit.map(row).join('')}` : ''}
    ${other.length ? `<details ${fit.length ? '' : 'open'}><summary class="small">${fit.length ? 'Inne części' : 'Części z magazynu'} (${other.length})</summary>${other.map(row).join('')}</details>` : ''}
    <p class="muted small">Wpisz ilość przy tym, co wymieniłeś${hasSubs ? ' – przy zamiennikach wybierz numer, który faktycznie założyłeś' : ''}. Ze stanu zejdzie po potwierdzeniu przez kierownika floty.</p></div>`;
}
function partsReadUsed(){
  return [...document.querySelectorAll('[data-pt-use]')].map(i => ({partId: i.dataset.ptUse, qty: Number(String(i.value).replace(',', '.'))})).filter(x => x.qty > 0);
}
/* więcej niż na stanie → ostrzeżenie (z podpowiedzią zamiennika); drugi klik wysyła mimo to */
function partsUsedCheck(used, w, vid){
  const bad = used.map(x => ({x, p: byId('parts', x.partId)})).filter(o => o.p && o.x.qty > Number(o.p.stock));
  if (!bad.length) return true;
  const sig = bad.map(o => o.x.partId + ':' + o.x.qty).join(',');
  if (w.dataset.ptOver===sig) return true;
  w.dataset.ptOver = sig;
  w.textContent = bad.map(o => { const subs = partSubs(o.p,vid).filter(s => Number(s.stock) > 0);
    return `${partLabel(o.p)}: na stanie ${qtyTxt(o.p.stock, o.p.unit)}${subs.length ? ` – na stanie jest zamiennik ${subs.map(s => `${s.code || s.name} (${qtyTxt(s.stock, s.unit)})`).join(', ')}` : ''}.`; }).join(' ') + ' Sprawdź numer. Kliknij jeszcze raz, żeby wysłać mimo to.';
  w.hidden = false; return false;
}
const partsUsedTxt = list => (list || []).map(x => { const p = byId('parts', x.partId); return p ? `${partLabel(p)} × ${String(x.qty).replace('.', ',')}${x.qty > Number(p.stock) ? ' – na stanie ' + qtyTxt(p.stock, p.unit) : ''}` : ''; }).filter(Boolean).join(', ');
/* kierownik przy potwierdzaniu: zamiana numeru na zamiennik */
function partsSwapSel(r){
  if (!partsOn() || !Array.isArray(r.parts)) return '';
  return r.parts.map((x, i) => { const p = byId('parts', x.partId); if (!p) return ''; const subs = partSubs(p,r.vehicleId); if (!subs.length) return '';
    return `<label class="pt-swap small">${esc(p.name)} – założony numer: <select data-mech-part="${esc(r.id)}" data-idx="${i}" aria-label="Który numer założono: ${esc(p.name)}">${[p, ...subs].map(o => `<option value="${esc(o.id)}" ${o.id===p.id ? 'selected' : ''}>${esc(o.code || o.name)} · stan ${qtyTxt(o.stock, o.unit)}</option>`).join('')}</select></label>`; }).join('');
}
document.addEventListener('change', async e => {
  const s = e.target.closest('[data-mech-part]'); if (!s) return;
  const r = byId('mechReports', s.dataset.mechPart); if (!r || !Array.isArray(r.parts)) return;
  const before=byId('parts',r.parts[Number(s.dataset.idx)]?.partId);
  if(!before || !partSubs(before,r.vehicleId).some(p=>p.id===s.value)){render();return toast('Sprawdź zgodność części.');}
  const parts = r.parts.map((x, i) => i===Number(s.dataset.idx) ? {...x, partId: s.value} : x);
  try { await db.collection('mechReports').doc(r.id).update({parts}); r.parts = parts; render(); toast('Zmieniono numer części w zgłoszeniu'); } catch(err){ handleWriteErr(err); }
});

async function partsOrderCopy(){
  const groups = new Map();
  for(const p of partsLow()){
    const name=p.supplier?.trim()||'Bez dostawcy';
    if(!groups.has(name)) groups.set(name,[]);
    const shortage=Math.max(0,Number(p.minQty)-Number(p.stock));
    groups.get(name).push(partLabel(p)+' · stan '+qtyTxt(p.stock,p.unit)+' · próg '+qtyTxt(p.minQty,p.unit)+' · '+(shortage?'do progu '+qtyTxt(shortage,p.unit):'osiągnięty próg, ustal ilość'));
  }
  const t=[...groups].sort(([a],[b])=>a.localeCompare(b,'pl')).map(([name,items])=>name+'\n'+items.join('\n')).join('\n\n');

  try { await navigator.clipboard.writeText('Do zamówienia:\n' + t); toast('Skopiowano listę do zamówienia'); } catch(_){ toast('Nie udało się skopiować'); }
}
function partsExcel(){
  const n = v => ({v, s: 9});
  const rows = [['Część', 'Nr katalogowy', 'Stan', 'Jedn.', 'Próg zamówienia', 'Status', 'Pasuje do', 'Dostawca', 'Cena', 'Wartość szacunkowa (zł)'].map(v => ({v, s: 3})),
    ...S.parts.filter(p => p.active!==false).sort((a, b) => a.name.localeCompare(b.name, 'pl')).map(p => [n(p.name), n(p.code || ''), n(Number(p.stock)), n(p.unit), n(Number(p.minQty)), n(partState(p)[1]), n(partVids(p).map(id => byId('vehicles', id).plate).sort().join(', ') || (p.models || []).join(', ')), n(p.supplier || ''), n(p.price != null ? Number(p.price) : ''), n(p.price!=null && p.stock>=0 ? Math.round(Number(p.stock)*Number(p.price)*100)/100 : '')])];
  const blob = xlsxMini({sheets: [{name: 'Magazyn', cols: [30, 16, 8, 6, 14, 14, 30, 20, 10, 25], rows}]}), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `Magazyn części ${today()}.xlsx`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

document.addEventListener('click', async e => {
  const o = e.target.closest('[data-part-open]'); if (o){ e.preventDefault(); partOpen = partOpen===o.dataset.partOpen ? '' : o.dataset.partOpen; render(); return; }
  if (e.target.closest('[data-part-new]')){ e.preventDefault(); openPartForm(); return; }
  const ed = e.target.closest('[data-part-edit]'); if (ed){ e.preventDefault(); openPartForm(ed.dataset.partEdit); return; }
  const mv = e.target.closest('[data-part-move]'); if (mv){ e.preventDefault(); openPartMove(mv.dataset.partMove, mv.dataset.part); return; }
  const ga = e.target.closest('[data-pt-all]');
  if (ga){ e.preventDefault(); const cbs = [...document.querySelectorAll('[data-pt-veh]')].filter(c => c.dataset.ptM===ga.dataset.ptAll); const on = !cbs.every(c => c.checked); cbs.forEach(c => { c.checked = on; }); return; }
  if (e.target.closest('[data-part-order]')){ e.preventDefault(); partsOrderCopy(); return; }
  if (e.target.closest('[data-part-xlsx]')){ e.preventDefault(); partsExcel(); return; }
  const off = e.target.closest('[data-part-off]');
  if (off){ e.preventDefault(); if (off.dataset.armed!=='1'){ off.dataset.armed = '1'; off.textContent = 'Na pewno? Kliknij jeszcze raz'; return; }
    try { await db.collection('parts').doc(off.dataset.partOff).update({active: false}); closeForm(); toast('Usunięto część z magazynu'); } catch(err){ handleWriteErr(err); } return; }
  const md = e.target.closest('[data-part-mdel]');
  if (md){ e.preventDefault(); if (md.dataset.armed!=='1'){ md.dataset.armed = '1'; md.classList.add('danger'); toast('Kliknij jeszcze raz, żeby usunąć wpis – stan się cofnie'); return; }
    try { await db.collection('partMoves').doc(md.dataset.partMdel).delete(); await refresh('parts'); toast('Usunięto wpis'); } catch(err){ handleWriteErr(err); } }
});
document.addEventListener('input', e => { const s = e.target.closest('[data-part-q]'); if (!s) return; partsQ = s.value; clearTimeout(window.__ptq); window.__ptq = setTimeout(() => { render(); const i = $('[data-part-q]'); if (i){ i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); });

/* pulpit kierownika: części do zamówienia */
function partsDash(){
  if (!P().manage || !partsOn()) return '';
  const low = partsLow(); if (!low.length) return '';
  return `<div class="panel mech-panel"><div class="sec-head"><h3>Części do zamówienia</h3><span class="count bad">${low.length}</span><a class="small" href="#magazyn">Magazyn części</a></div>
    ${low.slice(0, 6).map(p => `<div class="mini"><span><b>${esc(p.name)}</b><span class="sub">zostało ${qtyTxt(p.stock, p.unit)} · próg ${qtyTxt(p.minQty, p.unit)}${p.supplier ? ' · ' + esc(p.supplier) : ''}</span></span></div>`).join('')}</div>`;
}
