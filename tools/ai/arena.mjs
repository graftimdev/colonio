// AI against AI over many seeds.  node tools/ai/arena.mjs --seats old:hard,old:hard --seeds 50 [--mode conquest] [--per 20] [--turns 250] [--json file]
// Seats rotate from seed to seed, so no AI always gets the first seat.
import fs from 'node:fs';
import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {loadEngine} from './engine.mjs';
import {playMatch} from './stats.mjs';
if(!isMainThread){
  const E=loadEngine();
  parentPort.on('message',o=>{if(!o)process.exit(0);try{parentPort.postMessage(playMatch(E,o));}catch(e){parentPort.postMessage({error:e.stack,seed:o.seed});}});
  parentPort.postMessage('ready');
}else{
  const A=Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map(s=>{const [k,...v]=s.trim().split(/\s+/);return [k,v.join(' ')||true];}));
  const base=String(A.seats||'old:hard,old:hard').split(',').map(s=>{const [ai,diff]=s.split(':');return {ai,diff:diff||'hard'};});
  const N=+(A.seeds||40),from=+(A.from||1),jobs=[];
  for(let i=0;i<N;i++){const r=i%base.length;jobs.push({seed:from+i,seats:base.map((_,k)=>base[(k+r)%base.length]),mode:A.mode||'warfare',per:+(A.per||20),maxTurns:+(A.turns||250)});}
  const out=[],nW=Math.min(+(A.workers||Math.max(1,os.cpus().length-2)),jobs.length);let done=0;
  await Promise.all(Array.from({length:nW},()=>new Promise(res=>{const w=new Worker(fileURLToPath(import.meta.url),{workerData:{}});
    w.on('error',e=>{console.error(e);res();});w.on('exit',res);
    w.on('message',m=>{if(m!=='ready'){done++;if(m.error){if((globalThis.errs=(globalThis.errs||0)+1)<=2)console.error('seed',m.seed,m.error.split('\n').slice(0,4).join('\n'));}else out.push(m);}w.postMessage(jobs.shift()||null);});})));
  out.sort((a,b)=>a.seed-b.seed);
  if(A.json)fs.writeFileSync(A.json,JSON.stringify(out));
  const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:NaN,f=(x,d=1)=>Number.isFinite(x)?x.toFixed(d):'-';
  console.log(`${out.length} matches, ${A.mode||'warfare'}, ${base.length} players, ${A.per||20} tiles each. Finished: ${out.filter(m=>m.winner!=null).length}. Turns: ${f(avg(out.map(m=>m.turns)))} (finished ones ${f(avg(out.filter(m=>m.winner!=null).map(m=>m.turns)))})`);
  for(const key of new Set(base.map(s=>s.ai+':'+s.diff))){
    const X=out.flatMap(m=>m.S.filter(s=>s.ai+':'+s.diff===key).map(s=>({...s,m,won:m.winner===s.seat})));const sum=k=>X.reduce((a,s)=>a+s[k],0);
    const built={};X.forEach(s=>{for(const c in s.built)built[c]=(built[c]||0)+s.built[c];});const tb=Object.values(built).reduce((a,b)=>a+b,0);
    const st={};X.forEach(s=>{for(const c in s.stations)st[c]=(st[c]||0)+s.stations[c];});
    console.log(`\n== ${key} (${X.length} seats)  wins ${X.filter(s=>s.won).length} = ${f(100*X.filter(s=>s.won).length/X.length,0)}%`);
    console.log('  land at turn    '+[5,10,15,20,30,40,60,80,120].map(t=>`${t}: ${f(avg(X.map(s=>s.land[t]).filter(v=>v!=null)))}`).join('  '));
    console.log('  cut off tiles   '+[10,20,40,60,80].map(t=>`${t}: ${f(avg(X.map(s=>s.cut[t]).filter(v=>v!=null)))}`).join('  '));
    console.log('  workers         '+[5,10,20,40,60].map(t=>`${t}: ${f(avg(X.map(s=>s.workers[t]).filter(v=>v!=null)))}`).join('  '));
    console.log(`  per match: enemy cores destroyed ${f(sum('kills')/X.length,2)}, fallen cores claimed ${f(sum('cores')/X.length,2)}, most starium held ${f(sum('goldMined')/X.length)}, techs ${f(sum('techs')/X.length)}`);
    console.log(`  attacks ${f(sum('attacks')/X.length)} a match: won ${f(100*sum('attWon')/sum('attacks'),0)}%, traded even or better ${f(100*sum('attEven')/sum('attacks'),0)}%, lost ${f(100*sum('attLost')/sum('attacks'),0)}%; drones per attack ${f(sum('attSize')/sum('attacks'))}, types ${f(sum('attTypes')/sum('attacks'))}; destroyed/lost value ${f(sum('killVal')/sum('lostVal'),2)}; hopeless attacks ${f(100*sum('doomed')/sum('attacks'),0)}%; workers lost ${f(sum('wLost')/X.length)} a match`);
    const kd={};X.forEach(s=>{for(const k in s.kinds){const o=kd[k]=kd[k]||{n:0,lost:0,k:0,l:0};for(const q in o)o[q]+=s.kinds[k][q];}});
    console.log('  attacks on      '+Object.entries(kd).sort((a,b)=>b[1].n-a[1].n).map(([k,o])=>`${k}: ${f(o.n/X.length)}, ${f(100*o.lost/o.n,0)}% lost, destroyed/lost ${f(o.k/o.l,2)}`).join(' | '));
    console.log(`  biggest army ${f(avg(X.map(s=>s.armyMax)))}, biggest group on one tile ${f(avg(X.map(s=>s.stackMax)))}, distinct types built ${f(avg(X.map(s=>Object.values(s.built).filter(v=>v>=2).length)))} (2+ of each)`);
    console.log('  built           '+Object.entries(built).sort((a,b)=>b[1]-a[1]).map(([c,k])=>`${c} ${f(100*k/tb,0)}%`).join(', ')+`  (${f(tb/X.length)} a match)`);
    console.log('  stations at end '+Object.entries(st).sort((a,b)=>b[1]-a[1]).map(([c,k])=>`${c} ${f(k/X.length)}`).join(', '));
    console.log(`  thinking time   ${f(avg(X.map(s=>s.aiMs/s.m.turns)),2)} ms a turn, worst ${f(Math.max(...X.map(s=>s.aiMax)),0)} ms`);
  }
}
