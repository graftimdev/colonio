// Is the AI's battle estimate (aiSim) the same as the real battle? Random battles through both.  node tools/ai/simcheck.mjs [battles]
import fs from 'node:fs';import {loadEngine,startMatch} from './engine.mjs';
const extra=process.argv[3]?fs.readFileSync(process.argv[3],'utf8'):'';const E=loadEngine();if(extra)E.evalIn('globalThis.__x=(()=>{'+extra+';return {aiSide,aiSim};})()');
const X=extra?globalThis.__x:E.evalIn('({aiSide,aiSim})');const N=+(process.argv[2]||4000);
let seed=7;const R=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;},I=n=>Math.floor(R()*n);
startMatch(E,{seed:5,seats:[{ai:'none'},{ai:'none'}]});const G=E.G,core=G.players[1].core;
const CL=['interceptor','bomber','frigate','siege','catapult','boomerang','repair','tank','stomper'];
let same=0,coreSame=0,coreN=0,dv=0,tot=0,bad=[];const w0=G.workers;
for(let k=0;k<N;k++){
  G.fleets=[];G.workers=[];const n=k%2?G.nodes[core]:G.nodes.find(x=>x.type==='res');n.stations=[];n.owner=1;G.players[1].alive=true;if(k%2){n.type='core';n.coreHp=40;}
  G.conn[1]=new Set([core,n.id]);G.players[1].energy=30;
  const add=(o,m)=>{for(let i=0;i<m;i++){const c=CL[I(CL.length)];if(G.fleets.some(f=>f.owner===o&&f.cls===c))continue;const f=E.newFleet(o,c,1+I(8),n.id,R()<.2);f.hps=f.hps.map(h=>R()<.3?Math.max(.5,Math.round(h*R()*2)/2):h);f.hp=f.hps.reduce((a,b)=>a+b,0);f.trail=o===0?[n.nbr[0],n.id]:[n.id];G.fleets.push(f);}};
  add(0,1+I(4));add(1,I(4));const nt=I(4);for(let i=0;i<nt;i++)n.stations.push(E.newStation(n,['turret','turret','chain','xray','barrier'][I(5)],{state:'done',work:0,hp:[5,5,4,1,0][0]}));
  for(const s of n.stations){s.hp=E.ST[s.type].hp||0;s.pw=true;}
  const A=G.fleets.filter(f=>f.owner===0),B=G.fleets.filter(f=>f.owner===1);if(!B.length&&!n.stations.some(s=>s.type!=='barrier')&&!(k%2))continue;
  const s=X.aiSim(X.aiSide(A),X.aiSide(B,n));const val=(o)=>G.fleets.filter(f=>f.owner===o).reduce((a,f)=>a+f.count,0);
  const b0=val(0),c0=k%2===1;E.fight(n,[...G.fleets],'');tot++;
  const wa=G.fleets.some(f=>f.owner===0),wb=G.fleets.some(f=>f.owner===1)||E.liveTurrets(n).length>0||(c0&&n.type==='core'&&n.coreHp>0);
  const ok=s.win===(wa&&!wb)&&s.lose===(wb&&!wa);same+=ok;dv+=Math.abs(val(0)-s.leftA)/b0;if(c0){coreN++;coreSame+=s.coreDead===(n.type!=='core');}
  if(!ok&&bad.length<4)bad.push(JSON.stringify({s,real:[wa,wb,val(0)],A:A.map(f=>f.cls+f.count),B:B.map(f=>f.cls+f.count),st:n.stations.map(x=>x.type)}));
  if(n.type!=='core'&&c0){n.type='core';n.coreOf=1;}
}
console.log(`${tot} battles: same winner ${(100*same/tot).toFixed(1)}%, same core result ${(100*coreSame/coreN).toFixed(1)}%, survivors off by ${(100*dv/tot).toFixed(1)}% of the attacker`);bad.forEach(b=>console.log(b));
