// A stand-in for a person in their first matches, used only by the test tools to check that Easy can be beaten.
// It wastes turns, builds one barrack late, picks drones at random and sends everything at the enemy core once it has a dozen.
const beginnerTurn=p=>{const keep=REPLAY;REPLAY=true;try{
  const pid=p.id,cmd=c=>applyCmd(pid,c),core=G.nodes[p.core],conn=G.conn[pid],ws=G.workers.filter(w=>w.owner===pid),slow=()=>rnd()<.4;
  const own=G.nodes.filter(n=>n.owner===pid),has1=t=>own.some(n=>n.stations.some(s=>s.type===t));
  if(ws.length<7&&!slow())cmd({t:'hire'});
  const at=ws.filter(w=>w.node===p.core&&!w.path.length&&w.task==='idle');
  const site=core.stations.find(s=>s.state==='build'),want=!has(pid,'barrack')?null:!has1('kazarm')?'kazarm':has(pid,'turret')&&!has1('turret')&&G.turn>20?'turret':has(pid,'generator')&&!has1('generator')?'generator':null;
  if(!site&&want&&!slow())cmd({t:'build',n:p.core,type:want});
  const st=core.stations.find(s=>s.state==='build');
  if(st&&!ws.some(w=>w.ref===st.uid)){const w=at.shift();if(w)cmd({t:'task',w:w.id,task:'build',ref:st.uid});else{const x=ws.find(w=>w.task==='mine'||w.task==='idle');if(x&&!x.path.length)cmd({t:'wmove',w:x.id,to:p.core});}}
  const t=['barrack','generator','turret','trade','drills'].find(t=>techOpen(p,TECH[t]));
  if(t&&!ws.some(w=>w.task==='research')&&G.turn>2){const w=at.shift();if(w)cmd({t:'research',w:w.id,tech:t});else if(!ws.some(w=>w.path.length&&w.path.at(-1)===p.core)){const x=ws.find(w=>w.task==='mine'&&!w.path.length);if(x)cmd({t:'wmove',w:x.id,to:p.core});}}
  for(const w of ws.filter(w=>w.task==='idle'&&!w.path.length&&(w.node!==p.core||at.includes(w)))){if(slow())continue;
    if(w.node!==p.core&&G.nodes[w.node].owner===pid&&G.nodes[w.node].res&&rnd()<.7&&!ws.some(x=>x!==w&&x.node===w.node&&x.task==='mine')){cmd({t:'task',w:w.id,task:'mine'});continue;}
    const l=[...vis(pid)].map(id=>G.nodes[id]).filter(n=>n.planet==null&&n.type!=='core'&&!ws.some(x=>x!==w&&(x.path.at(-1)??x.node)===n.id)&&(n.owner===pid?n.res:n.owner==null&&n.nbr.some(x=>conn.has(x)))).sort((a,b)=>(b.res?2:0)-hexDist(b,core)-(a.res?2:0)+hexDist(a,core)||a.id-b.id);
    const n=l[Math.floor(rnd()*Math.min(3,l.length))];if(n)cmd({t:'wgo',w:w.id,to:n.id,task:n.owner===pid?'mine':'claim'});}
  for(const n of own)for(const s of n.stations)if(s.type==='kazarm'&&s.state==='done'){
    if(!s.queue.length&&!slow()){const l=['bomber','interceptor','frigate'];cmd({t:'queue',s:s.uid,c:l[Math.floor(rnd()*3)]});}
    for(const c of CLS)if(s.hangar[c]&&s.hangar[c].length)cmd({t:'launch',s:s.uid,c,i:-1});}
  const fs=G.fleets.filter(f=>f.owner===pid);for(const f of fs)for(const g of G.fleets.filter(x=>x.owner===pid&&x.id!==f.id&&x.cls===f.cls&&x.node===f.node))if(G.fleets.includes(f))cmd({t:'merge',src:g.id,tgt:f.id});
  const home=G.fleets.filter(f=>f.owner===pid&&f.node===p.core&&!f.path.length),foe=G.players.filter(q=>q.alive&&isFoe(pid,q.id)).sort((a,b)=>hexDist(G.nodes[a.core],core)-hexDist(G.nodes[b.core],core))[0];
  if(foe&&home.reduce((a,f)=>a+f.count,0)>=12&&G.turn>25){G.nodes.forEach(n=>{if(hexDist(n,core)<=hexDist(G.nodes[foe.core],core))p.explored.add(n.id);});for(const f of home)cmd({t:'fmove',f:f.id,to:foe.core});}
}finally{REPLAY=keep;}};
