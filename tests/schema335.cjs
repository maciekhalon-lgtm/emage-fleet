const fs=require('fs'),{PGlite}=require('@electric-sql/pglite'),{pgcrypto}=require('@electric-sql/pglite/contrib/pgcrypto')
const base='supabase/',sql=f=>fs.readFileSync(base+f,'utf8').replace(/\r/g,'')
;(async()=>{let db=new PGlite({extensions:{pgcrypto}}),at='init'
try{
let sh=sql('tests/uruchom.sh')
let init=sql('tests/00_stub_supabase.sql')+'\ncreate publication supabase_realtime;\n'+sql('tests/01_stub_http.sql')+'\n'+sh.split('\n').filter(l=>!l.includes("insert into settings") && /^  echo "(create|insert)/.test(l)).map(l=>l.trim().slice(6,-1).replaceAll('\\$','$')).join('\n')
await db.exec(init)
for(let f of fs.readdirSync(base+'migrations').filter(f=>/^0.*sql$/.test(f)).sort()){
at=f;await db.exec(sql('migrations/'+f).replace(/^create extension if not exists http .*$/mg,''))
}
console.log('schema OK');at='test';await db.exec(fs.readFileSync('tests/095.sql','utf8'));console.log('done')
}catch(e){console.log(at,e.message,e.detail,e.where,e.position,e.query?.slice(Math.max(0,+e.position-90),+e.position+80));process.exitCode=1}finally{await db.close()}})()
