// Try settings of the AI against another version, 1 v 1, all variants through one queue of worker threads.
// node tools/ai/tune.mjs --ref other/index.html --seeds 60 [--turns 120] [--mode conquest] name={hard:{eco:8}} name2={}
import fs from 'node:fs';import {Worker,isMainThread,parentPort} from 'node:worker_threads';import {fileURLToPath} from 'node:url';
import {loadEngine} from './engine.mjs';import {playMatch} from './stats.mjs';
if(!isMainThread){const cache={};parentPort.on('message',o=>{if(!o)process.exit(0);
    try{const E=cache[o.v]=cache[o.v]||loadEngine({ref:fs.readFileSync(o.ref,'utf8').replace(/\r\n/g,'\n'),tune:o.tune});const r=playMatch(E,o);
      parentPort.postMessage({v:o.v,seed:o.seed,win:r.winner==null?null:r.S[r.winner]?.ai,turns:r.turns,S:r.S.map(s=>({ai:s.ai,l:s.lostVal,k:s.killVal,land:s.land[40]}))});}
    catch(e){parentPort.postMessage({v:o.v,error:e.stack.split('\n').slice(0,3).join('\n')});}});parentPort.postMessage(null);}
else{const a=process.argv.slice(2),o={seeds:60,turns:120,mode:'warfare',from:1,diff:'hard'},vs=[];for(let i=0;i<a.length;i++)if(a[i].startsWith('--'))o[a[i].slice(2)]=a[++i];else{const k=a[i].indexOf('=');vs.push([a[i].slice(0,k),a[i].slice(k+1)]);}
  const jobs=[];for(let s=0;s<+o.seeds;s++)for(const [v,tune] of vs){const seats=[{ai:'new',diff:o.diff},{ai:'ref',diff:o.diff}];jobs.push({v,tune,ref:o.ref,seed:+o.from+s,per:20,mode:o.mode,maxTurns:+o.turns,seats:s%2?seats.reverse():seats});}
  const R={},errs=[];await Promise.all(Array.from({length:14},()=>new Promise(res=>{const w=new Worker(fileURLToPath(import.meta.url));w.on('exit',res);w.on('message',m=>{if(m&&m.error)errs.push(m.error);else if(m)(R[m.v]=R[m.v]||[]).push(m);w.postMessage(jobs.shift()||null);});})));
  if(errs.length)console.log(errs.length,'errors',errs[0]);
  for(const [v] of vs){const r=R[v]||[],w=r.filter(x=>x.win==='new').length,l=r.filter(x=>x.win==='ref').length,s=k=>r.reduce((q,x)=>q+x.S.filter(z=>z.ai==='new').reduce((c,z)=>c+(z[k]||0),0),0);
    console.log(`${v.padEnd(14)} ${w} : ${l}  = ${(100*w/Math.max(1,w+l)).toFixed(0)}% of decided (±${(50/Math.sqrt(Math.max(1,w+l))).toFixed(0)}), open ${r.length-w-l}, turns ${(r.reduce((q,x)=>q+x.turns,0)/r.length).toFixed(0)}, destroyed/lost ${(s('k')/s('l')).toFixed(2)}, land@40 ${(s('land')/r.filter(x=>x.S.some(z=>z.ai==='new'&&z.land!=null)).length).toFixed(1)}`);}}
