/* Emage FLEET — praca bez zasięgu: kolejka wpisów kierowcy (tankowanie, zdanie auta) i dane z ostatniej synchronizacji */
'use strict';
const OFF_DB = 'ef-offline', OFF_STORE = 'q', OFF_FAIL = 'ef-offline-fail', SNAP = 'ef-snap';
let pendingErrors=[], offlineCount = 0, offlineBusy = false;

function offDb(){
  return new Promise((res, rej) => {
    const r = indexedDB.open(OFF_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(OFF_STORE, {keyPath:'id', autoIncrement:true});
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function offTx(mode, fn){
  const d = await offDb();
  return new Promise((res, rej) => { const tx = d.transaction(OFF_STORE, mode); const out = fn(tx.objectStore(OFF_STORE)); tx.oncomplete = () => res(out && out.result); tx.onabort = tx.onerror = () => rej(tx.error); });
}
const offAll = () => offTx('readonly', s => s.getAll());
const offDel = id => offTx('readwrite', s => s.delete(id));
async function refreshOfflineCount(){ try { const rows=(await offAll()).filter(x=>x.user===myId);pendingErrors=rows.filter(x=>x.failed);offlineCount=rows.length-pendingErrors.length; } catch(_){ offlineCount = 0; pendingErrors=[]; } }

/* Pliki zdjęć z pola formularza (Blob da się zapisać w IndexedDB) */
function filesOf(prefix){ const el = $('#' + prefix + '-photos'); return el && el.files ? [...el.files].slice(0, MAX_PHOTOS) : []; }
const isNetErr = err => !navigator.onLine || /fetch|network|load failed|timeout|offline/i.test(String((err && (err.message || err.code)) || err));

async function queueOffline(kind, payload, files){
  if (viewAs) throw {code:'invalid_argument', message: VIEWAS_MSG};
  try { await offTx('readwrite', s => s.add({kind, operation:payload.operation||newId(), payload, files: files || [], at: new Date().toISOString(), user: myId})); }
  catch(_){ toast('Nie zapisano wpisu. Sprawdź wolne miejsce w telefonie i spróbuj ponownie.'); return false; }
  await refreshOfflineCount(); render(); return true;
}

const failList = () => { try { return JSON.parse(localStorage.getItem(OFF_FAIL) || '[]'); } catch(_){ return []; } };
function addFail(msg){ try { const l = failList(); l.push({at: new Date().toISOString(), msg}); localStorage.setItem(OFF_FAIL, JSON.stringify(l.slice(-10))); } catch(_){} }

/* Wysyłka kolejki po odzyskaniu sieci */
async function offlineInsert(col,id,data){
  const table=TABLES[col];
  const {error}=await sb.from(table).insert(toDb(col,{...data,id}));
  if(!error)return;
  if(error.code==='23505'){
    const check=await sb.from(table).select('id').eq('id',id).maybeSingle();
    if(check.data?.id===id)return;
  }
  throw dbErr(error);
}
document.addEventListener('click',async e=>{
  const item=e.target.closest('[data-off-retry]');
  if(!item||viewAs||offlineBusy)return;
  const row=pendingErrors.find(x=>x.user===myId && x.id===Number(item.dataset.offRetry));
  if(!row)return;
  try{
    await offTx('readwrite',s=>s.put({...row,failed:null}));
    await refreshOfflineCount();render();if(navigator.onLine)await processQueue();
  }catch(err){toast('Nie udało się ponowić. Wpis pozostaje w telefonie.');}
});
async function processQueue(){
  if (offlineBusy || viewAs || !navigator.onLine || !db || !myId) return;
  offlineBusy = true;
  let sent = 0;
  try {
    for (const it of await offAll()){
      if(it.user!==myId || it.failed)continue;
      if(!it.operation){it.operation=newId();await offTx('readwrite',s=>s.put(it));}
      try {
        const photos = [];
        for (const f of it.files || []){ const up = await assetsNS.upload(f, {type: f.type}); photos.push(up.id); }
        if (it.kind==='cost'){
          await offlineInsert('costs',it.operation,{...it.payload.data, photos: [...(it.payload.data.photos || []), ...photos]});
        } else if (it.kind==='return'){
          const p = it.payload;
          await db.collection('bookings').doc(p.bookingId).update({returned: {...p.rec, photos}});
          if (p.issue) await offlineInsert('issues',it.operation,{vehicleId: p.vehicleId, status:'nowe', date: p.rec.at, km: p.rec.km, ...p.issue, photos});
        }
        await offDel(it.id); sent++;
      } catch(err){
        if (isNetErr(err)) break;                     // nadal brak sieci – spróbujemy później
        it.failed=String(err?.message||'Błąd zapisu').slice(0,200);
        await offTx('readwrite',s=>s.put(it));
      }
    }
  } finally { offlineBusy = false; }
  await refreshOfflineCount();
  if (sent){ toast(`Wysłano zapisane bez zasięgu: ${sent}`); ['costs','bookings','vehicles','issues'].forEach(c => refresh(c)); }
  else render();
}
window.addEventListener('online', () => { processQueue(); if (dbState==='offline' && sessionUser) startSession(sessionUser, true); });
window.addEventListener('offline', () => render());

/* Komunikat na ekranie kierowcy */
function offlineNote(){
  const fails = failList();
  const retry=pendingErrors.filter(x=>x.user===myId).map(x=>'<div class="notice err"><span>Do poprawy · '+(x.kind==='cost'?'Tankowanie':'Zdanie auta')+' · '+esc(x.at.slice(0,10))+' · '+esc(x.failed)+'</span><button type="button" class="small" data-off-retry="'+x.id+'">Ponów</button></div>').join('');
  return retry+(offlineCount ? `<div class="notice"><span>${navigator.onLine ? 'Wysyłanie' : 'Brak zasięgu'} – <b>${offlineCount}</b> ${isPlural(offlineCount,'wpis czeka','wpisy czekają','wpisów czeka')} na wysłanie. Zapiszą się same, gdy telefon złapie sieć.</span>${navigator.onLine ? '<button class="small" data-action="sync-now">Wyślij teraz</button>' : ''}</div>` : '')
    + (!offlineCount && !navigator.onLine ? `<div class="notice"><span>Brak zasięgu. Tankowanie i zdanie auta możesz zapisać – wyślą się same po odzyskaniu sieci.</span></div>` : '')
    + (fails.length ? `<div class="notice err"><span>Nie udało się zapisać wpisów zrobionych bez zasięgu: ${fails.map(f => esc(f.msg)).join('; ')}. Dodaj je ponownie.</span><button class="small" data-action="clear-fails">Zamknij</button></div>` : '');
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-action="sync-now"],[data-action="clear-fails"]'); if (!t) return;
  if (t.dataset.action==='sync-now') processQueue();
  else { try { localStorage.removeItem(OFF_FAIL); } catch(_){} render(); }
});

/* Dane z ostatniej synchronizacji (kierowca) – aplikacja otworzy się bez zasięgu */
const SNAP_COLS = ['vehicles','drivers','bookings','routes','routeStops','settings','costs','blockOverrides','deadlines','issues'];
function saveSnapshot(){
  if (!me || !P().mycar) return;
  try { localStorage.setItem(SNAP, JSON.stringify({uid: myId, at: new Date().toISOString(), me, names, S: Object.fromEntries(SNAP_COLS.map(c => [c, S[c]]))})); } catch(_){}
}
function loadSnapshot(uid){
  try { const s = JSON.parse(localStorage.getItem(SNAP) || 'null'); return s && s.uid===uid ? s : null; } catch(_){ return null; }
}
refreshOfflineCount();
