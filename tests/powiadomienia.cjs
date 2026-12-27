// różnica licznik − GPS w powiadomieniach o serwisie (funkcja odoOffsets z Edge Function)
const fs = require('node:fs'), assert = require('node:assert/strict'), {stripTypeScriptTypes} = require('node:module');
const src = fs.readFileSync('supabase/functions/powiadomienia/index.ts', 'utf8');
const a = src.indexOf('export function odoOffsets'), z = src.indexOf('\n}\n', a) + 3;
const odoOffsets = new Function(stripTypeScriptTypes('type Row = any;\n' + src.slice(a, z).replace('export ', '')) + '\nreturn odoOffsets;')();
const gps = [], costs = [], bookings = [];
for (let i = 0; i < 30; i++){ gps.push({source: 'tankowanie', ref_id: 'c' + i, vehicle_id: 'A', gps_km: 10000 + i * 700}); costs.push({id: 'c' + i, odometer: 10050 + i * 714}); }
costs[29].odometer += 1000;   // literówka
gps.push({source: 'zdanie', ref_id: 'b', vehicle_id: 'B', gps_km: 500}); bookings.push({id: 'b', pickup_km: 400, return_km: 600});
const off = odoOffsets(gps, costs, bookings);
assert.ok(Math.abs(off.get('A') - 414) <= 30);
assert.equal(off.has('B'), false);   // jeden wpis to za mało
console.log('OK: powiadomienia – licznik a GPS');
