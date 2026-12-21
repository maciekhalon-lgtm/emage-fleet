const errors=[];const assert=require('node:assert/strict');
const fs=require('fs'),{chromium}=require('playwright'),dir='public/';
(async()=>{let b=await chromium.launch({channel:'chrome',headless:true}),p=await b.newPage({serviceWorkers:'block'});try{
await p.route('**/*',r=>{let u=new URL(r.request().url()),f=dir+u.pathname.slice(1);return u.hostname==='fixture.invalid'&&fs.existsSync(f)?r.fulfill({path:f}):r.abort()})
p.on('pageerror',e=>errors.push(e.message))
await p.addInitScript(()=>window.supabase={createClient:()=>({from(){},rpc(){},auth:{onAuthStateChange(){},getSession:async()=>({data:{}})},storage:{from(){}}})});await p.goto('https://fixture.invalid/index.html')
await p.evaluate(()=>{Object.keys(OPT).forEach(k=>OPT[k]=true);OPT.parts=true;me={id:'1',full_name:'Demo',status:'active',role:'floty',driver_id:'d'};S.drivers.push({id:'d',name:'Demo'});S.vehicles.push({id:'v',make:'Ford',model:'Transit',plate:'TEST 001',status:'aktywny'}); S.parts.push({id:'p',name:'Filtr oleju silnikowego',number:'ABC-234',stock:1,minQty:3,unit:'szt',active:true});document.querySelector('#app').hidden=false;document.querySelector('#auth').hidden=true;})
const result=await p.evaluate(async()=>{
  myId='test';db={};let moves=[];refresh=async()=>{};sb.rpc=async(name,args)=>{moves.push(args.m);return {error:null}};
  let a=S.parts[0];a.stock=8;a.vehicleIds=['v'];a.substituteGroup='grupa';
  S.parts.push({...a,id:'b',vehicleIds:['z'],stock:2});
  S.vehicles.push({id:'z',plate:'TEST B'});
  const check=(v,m)=>{if(!v)throw Error(m)};
  check(!partSubs(a,'v').length,'wrong vehicle');S.parts[1].vehicleIds=['v'];
  check(partSubs(a,'v').length===1,'same group');
  const sel=id=>{document.querySelector('#pm-part').value=id;document.querySelector('#pm-part').dispatchEvent(new Event('change',{bubbles:true}))};
  const qty=v=>{document.querySelector('#pm-qty').value=v;document.querySelector('#pm-qty').dispatchEvent(new Event('input',{bubbles:true}))};
  const send=()=>editing.special();
  openPartMove('korekta','p');qty('');await send();check(!moves.length,'blank');
  qty('0');await send();check(!moves.length,'confirm');await send();check(moves.pop().qty===-8,'zero');
  openPartMove('korekta','p');sel('b');await send();check(!moves.length,'switch');closeForm();
  openPartMove('zuzycie','p');qty(10);await send();sel('b');qty(10);await send();check(!moves.length,'warning');closeForm();
  openPartMove('dostawa','p');qty(5);document.querySelector('#pm-price').value=12;await send();check(moves.length===1&&moves[0].price===12,'delivery');
  check(normFuel('PHEV')==='Hybryda'&&normFuel('MHEV')==='Hybryda'&&normFuel('HEV')==='Hybryda'&&normFuel('BEV')==='Elektryczny','fuel');check(impKm('186.200,5')===186201,'km');
  let rows=[{Rejestracja:'TEST123',Paliwo:'PHEV'}];
  loadXLSX=async()=>({read:()=>({SheetNames:['s'],Sheets:{s:{}}}),utils:{sheet_to_json:()=>rows}});
  openImport();let picker=document.querySelector('#imp-file');const input=new DataTransfer();input.items.add(new File(['test'],'test.csv'));picker.files=input.files;
  await readImportFile({target:picker});check(importRows.length===1,'valid import');
  rows=[];await readImportFile({target:picker});check(!importRows.length&&document.querySelector('#dlg-save').disabled,'empty import');closeForm();
  check(!document.querySelector('#dlg-save').disabled,'form reset');
  const before=attentionItems(false).length;
  a.minQty=10;check(attentionItems(false).length===before+1,'dashboard count');
  let tx=offTx;offTx=async()=>{throw Error('quota')};check(await queueOffline('cost',{data:{}},[])===false,'offline failure');offTx=tx;
  const original=offlineInsert;
  check(await queueOffline('cost',{data:{amount:11}},[])===true,'queue saved');
  const op=(await offAll())[0].operation;
  offlineInsert=async()=>{throw Error('rejected')};
  await processQueue();check(pendingErrors.length===1 && (await offAll())[0].operation===op,'failed retained');
  const retry=(await offAll())[0];await offTx('readwrite',q=>q.put({...retry,failed:null}));
  let seen;offlineInsert=async(col,id)=>{seen=id};
  await processQueue();check(seen===op && !(await offAll()).length,'retry');offlineInsert=original;
  mechDecide=async()=>{throw Error('save')};check((await renewAfterSave({svc:false,mechReport:'x'})).includes('nie potwierdzono'),'decision');
  return 'OK: magazyn, zamienniki, import, paliwo, km, offline, decyzja';
})
console.log(result);assert.deepEqual(errors,[])
}finally{await b.close()}})()
