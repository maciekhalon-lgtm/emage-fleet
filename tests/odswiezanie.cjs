// powrót do aplikacji, zasięg i push odświeżają dane; push mechanika otwiera Pulpit
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),{chromium}=require('playwright'),dir='public/';
(async()=>{
const h={},msgs=[],shown=[];let win=null;
const cl={url:'https://a.test/#karty',postMessage:m=>msgs.push(m),focus:()=>'focus'};
const self={addEventListener:(k,f)=>h[k]=f,skipWaiting(){},registration:{scope:'https://a.test/',showNotification:async(t,o)=>shown.push([t,o])},clients:{matchAll:async()=>win?[win]:[],openWindow:async u=>{msgs.push(u)},claim(){}}};
vm.runInNewContext(fs.readFileSync(dir+'sw.js','utf8'),{self,URL,caches:{},location:{origin:'https://a.test'},Promise});
const fire=async(k,e)=>{let p;h[k]({...e,waitUntil:x=>p=x});await p};
win=cl;await fire('push',{data:{json:()=>({title:'T',tag:'mech-1',url:'./'})}});
assert.equal(msgs.pop().emage,'push');assert.equal(shown[0][1].data.url,'./#pulpit');
await fire('notificationclick',{notification:{close(){},data:shown[0][1].data}});assert.equal(msgs.pop().hash,'#pulpit');
win=null;await fire('notificationclick',{notification:{close(){},data:shown[0][1].data}});assert.equal(msgs.pop(),'https://a.test/#pulpit');
await fire('push',{data:{json:()=>({title:'T',tag:'x'})}});assert.equal(shown[1][1].data.url,'./');
const b=await chromium.launch({channel:'chrome',headless:true}),errs=[];
try{for(const w of [375,1280]){const p=await b.newPage({serviceWorkers:'block',viewport:{width:w,height:812}});p.on('pageerror',e=>{if(!/reading 'update'/.test(e.message))errs.push(e.message)}); // service worker jest w teście wyłączony

await p.route('**/*',r=>{let u=new URL(r.request().url()),f=dir+u.pathname.slice(1);return u.hostname==='fixture.invalid'&&fs.existsSync(f)?r.fulfill({path:f}):r.abort()});
await p.addInitScript(()=>window.supabase={createClient:()=>({from(){},rpc:async()=>({}),auth:{onAuthStateChange(){},getSession:async()=>({data:{}})},storage:{from(){}}})});
await p.goto('https://fixture.invalid/index.html');
const r=await p.evaluate(async()=>{Object.keys(OPT).forEach(k=>OPT[k]=true);got.vehicles=true;me={id:'1',full_name:'Demo',status:'active',role:'floty'};dbState='live';
const seen=[];refresh=async c=>{seen.push(c)};const n=()=>seen.splice(0).length;const wait=()=>new Promise(r=>setTimeout(r,20));
let hid=false;Object.defineProperty(document,'hidden',{get:()=>hid});const vis=v=>{hid=!v;document.dispatchEvent(new Event('visibilitychange'))};
const o=[];vis(false);vis(true);await wait();o.push(n());            // krótkie przełączenie – nic
vis(false);hiddenAt=Date.now()-60000;vis(true);await wait();o.push(seen.includes('mechReports'));n();
refreshTimes.set('odoGps',Date.now());catchAt=0;vis(false);hiddenAt=1;vis(true);await wait();o.push(seen.includes('odoGps'));n();
window.dispatchEvent(new Event('online'));await wait();o.push(n()>0);
dbState='offline';window.dispatchEvent(new Event('online'));await wait();o.push(n());
S.vehicles.push({id:'v',plate:'DZG 90903',status:'aktywny'});S.parts.push({id:'p',name:'FILTR OLEJU IVECO 2.3',number:'2995811',stock:5,active:true});
S.mechReports.push({id:'m',kind:'termin',vehicleId:'v',title:'Serwis olejowy',doneDate:'2026-12-28',km:536955,note:'Olej+filtr oleju',status:'czeka',createdAt:'2026-12-28T07:34:40Z',parts:[{partId:'p',qty:1}]});
document.querySelector('#app').hidden=false;document.querySelector('#auth').hidden=true;document.querySelector('#view').innerHTML=viewDashboard();
const row=document.querySelector('.mech-row'),k=[...row.children].map(e=>e.getBoundingClientRect());
return {o,h:row.offsetHeight,over:k.some((a,i)=>k.some((c,j)=>j>i&&a.left<c.right-1&&c.left<a.right-1&&a.top<c.bottom-1&&c.top<a.bottom-1)),sw:document.documentElement.scrollWidth}});
assert.deepEqual(r.o,[0,true,false,true,0]);assert.equal(r.over,false);assert.ok(r.h<230,'wysokość '+r.h);assert.ok(r.sw<=w);
if(process.env.SHOT)for(const t of ['light','dark']){await p.evaluate(t=>document.documentElement.dataset.theme=t,t);await p.waitForTimeout(900);await p.screenshot({path:`${process.env.SHOT}/${w}-${t}.png`});}
await p.close();}
assert.deepEqual(errs,[]);console.log('OK: odświeżanie po powrocie, push mechanika, panel na telefonie')}finally{await b.close()}
})().catch(e=>{console.error(e);process.exit(1)});
