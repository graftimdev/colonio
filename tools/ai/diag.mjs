// What one AI's workers and economy are doing by phase, sampled right after it gave its orders.  node tools/ai/diag.mjs new:hard [seeds] [players]
import {loadEngine} from './engine.mjs';import {playMatch} from './stats.mjs';
const [seat='new:hard',seeds=16,np=2]=process.argv.slice(2),[ai,diff]=seat.split(':'),E=loadEngine();
const B=[[1,8],[9,16],[17,30],[31,60],[61,120]].map(([a,b])=>({a,b,n:0,t:{},x:{}}));
const add=(o,k,v=1)=>o[k]=(o[k]||0)+v;
const orig=E.setRec;E.setRec=r=>orig({...r,ai(pid,ms){r.ai(pid,ms);const G=E.G,b=B.find(b=>G.turn>=b.a&&G.turn<=b.b);if(!b)return;const p=G.players[pid];b.n++;
  for(const w of G.workers)if(w.owner===pid)add(b.t,w.path.length?'fly:'+(w.then?w.then.task:((p.aiM||{job:{}}).job[w.id]||{k:w.fled===G.turn?'flee':'-'}).k):w.task==='mine'?(G.nodes[w.node].center?'mine gold':'mine'):w.task);
  add(b.x,'land',G.nodes.filter(n=>n.owner===pid).length);add(b.x,'net',E.energyProd(pid)-E.energyUse(pid));for(const r of E.RES)add(b.x,r,p.res[r]);
  add(b.x,'army',G.fleets.filter(f=>f.owner===pid&&E.DR[f.cls].dmg>0).reduce((a,f)=>a+f.count,0));
  add(b.x,'barracks',G.nodes.filter(n=>n.owner===pid).reduce((a,n)=>a+n.stations.filter(s=>s.type==='kazarm'&&s.state==='done').length,0));
  add(b.x,'working barracks',G.nodes.filter(n=>n.owner===pid).reduce((a,n)=>a+n.stations.filter(s=>s.type==='kazarm'&&s.queue.length).length,0));}});
for(let s=1;s<=+seeds;s++)playMatch(E,{seed:s,mode:'warfare',per:20,maxTurns:120,seats:Array(+np).fill({ai,diff})});
for(const b of B)console.log(`turns ${b.a}-${b.b}: `+Object.entries(b.x).map(([k,v])=>k+' '+(v/b.n).toFixed(1)).join(', ')+'\n    workers: '+Object.entries(b.t).sort((a,c)=>c[1]-a[1]).map(([k,v])=>k+' '+(v/b.n).toFixed(2)).join(', '));
