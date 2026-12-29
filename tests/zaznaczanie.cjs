// zaznaczenie tekstu w klikalnym wierszu nie otwiera i nie zamyka okien; zwykłe kliknięcie działa; GPS i liczby po polsku
const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright'),dir='public/';
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true}),errs=[];
try{for(const w of [1280,375]){const cx=await b.newContext({serviceWorkers:'block',viewport:{width:w,height:812},permissions:['clipboard-read','clipboard-write']}),p=await cx.newPage();
p.on('pageerror',e=>{if(!/reading 'update'/.test(e.message))errs.push(e.message)});
await p.route('**/*',r=>{let u=new URL(r.request().url()),f=dir+u.pathname.slice(1);return u.hostname==='fixture.invalid'&&fs.existsSync(f)?r.fulfill({path:f}):r.abort()});
await p.addInitScript(()=>window.supabase={createClient:()=>({from:()=>({upsert:async()=>({}),select:()=>({eq:()=>({maybeSingle:async()=>({data:null})})})}),rpc:async()=>({}),auth:{onAuthStateChange(){},getSession:async()=>({data:{}})},storage:{from(){}}})});
await p.goto('https://fixture.invalid/index.html');
await p.evaluate(()=>{Object.keys(OPT).forEach(k=>OPT[k]=true);COLS.forEach(c=>got[c]=true);me={id:'1',full_name:'Demo',status:'active',role:'floty'};dbState='live';notifSeen='2020';
S.vehicles.push({id:'v',plate:'WZ 376HP',model:'Ducato',status:'aktywny'});
S.events.push({id:'e',kind:'upust',vehicleId:'v',alert:true,at:new Date().toISOString(),title:'Możliwy upust paliwa: WZ 376HP (−5,4 l)',body:'Postój 29.12 05:54–06:27 · 48% → 43% · GPS 50.36932, 15.60918'},
{id:'f',kind:'zdanie',vehicleId:'v',at:new Date(Date.now()-1e6).toISOString(),title:'Andrzej zdał(a) WZ 376HP',body:'84,496 km · bak niepełny'});
document.querySelector('#app').hidden=false;document.querySelector('#auth').hidden=true;openNotif();});
await p.waitForTimeout(700);
const open=()=>p.evaluate(()=>!document.querySelector('#scrim').hidden);
const sub=p.locator('.nt-row .sub').first(),bx=await sub.boundingBox();
await p.mouse.move(bx.x+30,bx.y+8);await p.mouse.down();await p.mouse.move(bx.x+190,bx.y+8,{steps:6});await p.mouse.up();
assert.ok((await p.evaluate(()=>String(getSelection()))).length>5);assert.equal(await open(),true,'okno zamknięte po zaznaczeniu');
if(process.env.SHOT)for(const t of ['light','dark']){await p.evaluate(t=>{document.documentElement.dataset.theme=t;getSelection().removeAllRanges()},t);await p.waitForTimeout(700);await p.screenshot({path:`${process.env.SHOT}/n${w}-${t}.png`});}
assert.equal(await p.locator('.nt-gps a').getAttribute('href'),'https://www.google.com/maps?q=50.36932,15.60918');
await p.click('[data-gps-copy]');assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),'50.36932, 15.60918');assert.equal(await open(),true);
const n=await p.evaluate(()=>['84,496 km','30.0 l · 1,224.40 CZK (≈ 221.37 zł) · licznik 183,550','15,9 l/100 km – powyżej progu 13,5','29.12, 00:21','GPS 50.36932, 15.60918','1,234,567 km'].map(plNum));
assert.deepEqual(n,['84\u00a0496 km','30,0 l · 1\u00a0224,40 CZK (≈ 221,37 zł) · licznik 183\u00a0550','15,9 l/100 km – powyżej progu 13,5','29.12, 00:21','GPS 50.36932, 15.60918','1\u00a0234\u00a0567 km']);
// okno powiadomień mieści się w ekranie (pasek filtrów przewija się osobno; górny pasek strony zależy od czcionki serwera)
assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('.nt-list,.nt-row,.nt-gps,.nt-gps *')].filter(e=>{const r=e.getBoundingClientRect();return r.right>innerWidth+1||r.left<-1}).map(e=>e.className)),[]);
// ogólna zasada: wiersz tabeli i lista rozwijana; przyciski bez zmian
const g=await p.evaluate(()=>{closeForm();const v=document.querySelector('#view');v.innerHTML='<table><tr id="tr"><td>Tekst wiersza do zaznaczenia myszą</td></tr></table><details id="dt"><summary>Rozwijany nagłówek do zaznaczenia</summary>x</details>';window.hits=0;v.addEventListener('click',()=>hits++);return true});
for(const s of ['#tr td','#dt summary']){const q=await p.locator(s).boundingBox();await p.evaluate(()=>{hits=0;getSelection().removeAllRanges()});
await p.mouse.move(q.x+25,q.y+q.height/2);await p.mouse.down();await p.mouse.move(q.x+130,q.y+q.height/2,{steps:6});await p.mouse.up();assert.equal(await p.evaluate(()=>hits),0,s);
await p.mouse.click(q.x+40,q.y+q.height/2);assert.equal(await p.evaluate(()=>hits),1,s+' zwykłe kliknięcie');}
assert.equal(await p.evaluate(()=>document.querySelector('#dt').open),true);
await p.evaluate(()=>openNotif());await p.waitForTimeout(500);await p.locator('.nt-row b').nth(1).click();assert.equal(await open(),false,'kliknięcie ma otworzyć kartę auta');
await cx.close();}
assert.deepEqual(errs,[]);console.log('OK: zaznaczanie tekstu, GPS, zapis liczb')}finally{await b.close()}
})().catch(e=>{console.error(e);process.exit(1)});
