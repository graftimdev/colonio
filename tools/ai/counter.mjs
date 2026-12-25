// Counter-building: show the AI different enemies (all in plain sight) and list the tactic it answers with, over many seeds.
import {loadEngine,startMatch,currentHtml} from './engine.mjs';
// --why prints how each tactic scored in the first match of every scene
const WHY=process.argv.includes('--why'),html=currentHtml().replace('      if(s>bs){bs=s;best=k;}','      if(globalThis.WHY)console.log("   ",k,JSON.stringify(x),"open",[a.win,a.lossA,a.lossB].join(),"fort",[b.coreDead,b.lossA,b.broken.toFixed(2)].join(),"score",s.toFixed(2));if(s>bs){bs=s;best=k;}');
const E=loadEngine({html}),SC={
  'nothing special (4 mixed)':{f:{bomber:2,interceptor:2}},
  '12 bombers':{f:{bomber:12}}, '12 interceptors':{f:{interceptor:12}}, '10 frigates':{f:{frigate:10}}, '8 siege':{f:{siege:8}}, '8 catapults':{f:{catapult:8}}, '10 boomerangs':{f:{boomerang:10}},
  '4 turrets on the core':{f:{bomber:2},t:['turret','turret','turret','turret']}, '3 turrets + barrier':{f:{bomber:2},t:['turret','turret','turret','barrier']}, '3 chain turrets':{f:{bomber:2},t:['chain','chain','chain']},
  'undefended miners':{f:{bomber:2},w:6}, '8 frigates + 4 engineers':{f:{frigate:8,repair:4}},
};
const seeds=+(process.argv[2]||24),diff=process.argv[3]||'hard';
for(const [name,sc] of Object.entries(SC)){const c={},d={};
  for(let s=1;s<=seeds;s++){startMatch(E,{seed:s,seats:[{ai:'new',diff},{ai:'none'}]});const G=E.G,p=G.players[0],q=G.players[1],core=G.nodes[q.core];
    G.turn=30;G.nodes.forEach(n=>p.explored.add(n.id));for(const t of ['barrack','trade','xtrade','utility','turret','fleet10','generator'])p.techs.add(t);
    p.res={iron:30,copper:30,silicon:25,xeno:12};const own=G.nodes[p.core];own.stations.push(E.newStation(own,'kazarm',{state:'done',work:0}));
    for(const k of ['bomber','interceptor','frigate'])G.fleets.push(E.newFleet(0,k,3,p.core));
    for(const k in sc.f)for(let left=sc.f[k];left>0;left-=6)G.fleets.push(E.newFleet(1,k,Math.min(6,left),core.nbr[left%core.nbr.length]));
    for(const t of sc.t||[])core.stations.push(E.newStation(core,t,{state:'done',work:0,hp:E.ST[t].hp||0,pw:true}));
    if(sc.w)G.workers.filter(w=>w.owner===1).forEach((w,i)=>{const n=G.nodes.filter(n=>n.res)[i];n.owner=1;w.node=n.id;w.task='mine';});
    G.conn=G.players.map(x=>new Set(G.nodes.filter(n=>n.owner===x.id).map(n=>n.id)));
    globalThis.WHY=WHY&&s===1;E.evalIn('aiTurn')(p);c[p.aiM.tac]=(c[p.aiM.tac]||0)+1;for(const st of own.stations)for(const x of st.queue)d[x]=(d[x]||0)+1;}
  const show=o=>Object.entries(o).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k} ${Math.round(100*v/seeds)}%`).join(', ');
  console.log(name.padEnd(28),show(c).padEnd(62),'| next drone:',show(d));}
