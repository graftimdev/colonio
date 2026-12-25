// Follow one match as text.  node tools/ai/watch.mjs new:hard,old:hard [seed] [turns] [every] [mode]
import {loadEngine} from './engine.mjs';import {playMatch} from './stats.mjs';
const [seats,seed=1,turns=60,every=5,mode='warfare']=process.argv.slice(2);const E=loadEngine();
const r=playMatch(E,{seed:+seed,mode,per:20,maxTurns:+turns,seats:seats.split(',').map(s=>{const [ai,diff]=s.split(':');return {ai,diff:diff||'hard'};}),onTurn(E,S){const G=E.G;if(G.turn%every&&G.turn>4)return;
  console.log(`-- turn ${G.turn}`);for(const p of G.players){if(!p.alive){console.log(`  ${p.id} dead`);continue;}
    const ws=G.workers.filter(w=>w.owner===p.id),t={};ws.forEach(w=>{const k=w.path.length?'>'+(w.then?w.then.task:'go'):w.task==='mine'?'mine '+(G.nodes[w.node].res||'gold'):w.task;t[k]=(t[k]||0)+1;});
    const own=G.nodes.filter(n=>n.owner===p.id),st={};own.forEach(n=>n.stations.forEach(s=>{const k=s.type+(s.state==='done'?'':'('+s.state+')');st[k]=(st[k]||0)+1;}));const j=o=>Object.entries(o).map(([k,v])=>k+' '+v).join(', ');
    const fl={};G.fleets.filter(f=>f.owner===p.id).forEach(f=>{(fl[f.node]=fl[f.node]||[]).push(f.cls.slice(0,5)+f.count);});
    console.log(`  ${p.id} ${S[p.id].ai} land ${own.length} (${own.filter(n=>!G.conn[p.id].has(n.id)).length} cut, ${own.filter(n=>n.center).length} centre) | res ${E.RES.map(r=>p.res[r]).join('/')} en ${p.energy} net ${E.energyProd(p.id)-E.energyUse(p.id)} gold ${p.gold} | W ${ws.length}: ${j(t)}\n      ${j(st)} | tech ${p.techs.size}: ${[...p.techs].join(' ')}\n      ${p.aiM?'tactic '+p.aiM.tac+' target '+p.aiM.tgt+' ':''}core@${p.core} hp ${G.nodes[p.core].coreHp} | ${Object.entries(fl).map(([k,v])=>k+':'+v.join('+')).join('  ')}`);}}});
console.log('winner',r.winner,'turn',r.turns);
