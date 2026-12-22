const vm = require('node:vm');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const fields = {'#ho-km':{value:'1600'},'#ho-fuel':{value:'0'},'#dlg-warn':{dataset:{}}};
const ctx = vm.createContext({document:{addEventListener(){},querySelector:k=>fields[k]},
  P:()=>({manage:true}), editing:{}, odoInputCheck:()=>null,
  window:{confirm:()=>false}, assert, console});
for (const name of ['rdzen','wydania','przebiegi','liczniki','statystyki','ranking','spalanie-prosto']){
  const filename = 'public/'+name+'.js';
  vm.runInContext(fs.readFileSync(filename,'utf8'),ctx,{filename});
}
vm.runInContext(`
const appFuel = ()=>S.costs;
const d='2026-12-31', t='2027-01-01', vid='A';
const booking=(driverId,a,z,start=d,end=t)=>({id:driverId,driverId,vehicleId:vid,
  pickup:{at:start,km:a,fuel:a===1000?100:0},returned:{at:end,km:z,fuel:0}});
const fuel=(odometer,liters,full,date=t)=>({category:'Paliwo',id:String(odometer),vehicleId:vid,odometer,liters,full,date});
S.vehicles=[{id:vid,plate:'TEST',model:'Ducato'}];
S.drivers=[{id:'one',name:'A'},{id:'two',name:'B'}];
const one=booking('one',1000,1300,d,d), two=booking('two',1300,1600,t,t);
S.bookings=[one,two];
S.costs=[fuel(1200,20,false,d),fuel(1600,46,true)];
const parts=()=>rkDrvParts(d,t);
assert.equal(consRange(vid,d,t).rate,11);
assert.equal(parts().length,0);
assert.ok(bkFuelRate(two).why);
assert.equal(fuelSegments(vid,d,t)[0].drivers.length,0);
assert.match(spChecks(d,t),/Niepełny bak/);
assert.equal(rkLegs(t,t).length,0);
S.gpsOdometer=[{vehicleId:vid,day:d,km:1300}];
assert.equal(rkLegs(d,d)[0].l,33);
assert.equal(rkLegs(t,t)[0].km,300);
assert.equal(rkDrvParts(t,t).length,0);
two.pickup.fuel=100; rkStamp++;
assert.equal(consRange(vid,d,t).l,66);
const solo=booking('one',1000,1600);
S.bookings=[solo]; rkStamp++;
assert.equal(parts()[0].drv,'one');
assert.equal(bkFuelRate(solo).rate,11);
assert.equal(driverStats(d,t)[0].vehicles[0].rate,11);
solo.coDriverId='two'; assert.equal(parts().length,0);
delete solo.coDriverId;
S.bookings.push(two); assert.equal(parts().length,0);
S.bookings=[solo]; solo.returned=null; assert.equal(parts().length,0);
S.bookings=[]; rkStamp++; assert.equal(parts().length,0);
S.bookings=[booking('one',1000,1600)]; rkStamp++;
S.costs[1].full=null; assert.equal(parts().length,0);
S.costs[1].full=true; S.costs[1].odometer=1100; rkStamp++;
assert.equal(parts().length,0);
assert.equal(rkVehLegs(vid).issues.length,1);
S.costs[1].odometer=1600; S.costs.push({...fuel(1500,50,false),note:'Karta: test'}); rkStamp++;
assert.equal(parts()[0].l,66);
S.odoGps=[{source:'tankowanie',refId:'1600',gpsKm:1590}]; rkStamp++;
assert.equal(parts()[0].km,590);
S.odoGps[0].gpsKm=1600; rkStamp++; assert.equal(parts()[0].km,600);
assert.equal(bkKm(booking('one',1600,1000)),null);
assert.match(spModel(S.vehicles[0],12.1),/wysokie/);
saveHandover({kind:'return',vehicleId:vid,minKm:1000}).then(()=>console.log('OK: paliwo, przebiegi, anulowanie niepełnego zwrotu'));
`,ctx);
