// What does the person in seat 0 see happen without a visible reason? Compares the map as shown before and after every turn.
import {loadEngine,startMatch} from './engine.mjs';
const E=loadEngine({screen:true}),n=+(process.argv[2]||16),turns=+(process.argv[3]||80),found={};let T=0,caps=0,news=0;
const add=(k,x)=>{const f=found[k]=found[k]||{n:0,ex:[]};f.n++;if(f.ex.length<2)f.ex.push(x);};
for(let seed=1;seed<=n;seed++){startMatch(E,{seed:seed+9000,mode:'warfare',seats:Array.from({length:4},()=>({ai:'new',diff:process.argv[4]||'hard'}))});E.setMe(0);
  for(let t=0;t<turns&&!E.G.over&&E.G.players[0].alive;t++){let G=E.G;const V=E.vis(0),own=new Map(G.nodes.map(x=>[x.id,x.owner])),alive0=new Set(G.players.filter(p=>p.alive).map(p=>p.id));
    const F=new Map(G.fleets.map(f=>[f.id,{n:f.node,c:f.cls,k:f.count}])),W=new Map(G.workers.map(w=>[w.id,w.node])),gift=new Set((G.gifts||[]).map(g=>g.node));
    const hang=new Map(G.nodes.map(x=>[x.id,x.stations.some(s=>s.hangar&&Object.values(s.hangar).some(l=>l.length))]));
    E.resolve();G=E.G;T++;const V2=E.vis(0),w=`seed ${seed} turn ${G.turn}`;
    for(const x of G.nodes)if(V.has(x.id)&&V2.has(x.id)&&x.owner!==own.get(x.id)&&x.owner!=null&&x.owner!==0){caps++;
      const seen=[...W].some(([,nd])=>nd===x.id);const still=G.workers.some(q=>q.owner===x.owner&&q.node===x.id);
      if(!seen)add('tile captured, no worker stood there before',w+' tile '+x.id);else if(!still)add('tile captured, worker gone in the same turn',w+' tile '+x.id);}
    for(const f of G.fleets)if(f.owner!==0&&f.cls!=='spy'&&V2.has(f.node)&&!F.has(f.id)){news++;const st=(f.trail||[f.node])[0];
      const why=gift.has(st)||gift.has(f.node)?'from a supply drop':hang.get(st)?'launched from a hangar':'other';
      add('new squadron '+why+(V.has(st)?'':' (start tile unseen)')+(f.trail&&f.trail.length>1?', already flying':''),w+' '+f.cls+f.count);}
    for(const q of G.workers)if(q.owner!==0&&V2.has(q.node)&&!W.has(q.id))add('new worker '+(G.nodes[q.node].type==='core'?'at a core':'elsewhere'),w);
    for(const x of G.nodes)for(const s of x.stations)if(s.type==='levi'&&s.state!=='build')add('leviathan station '+s.state,w+' tile '+x.id);
  }}
console.log(T,'turns,',caps,'visible captures,',news,'new enemy squadrons seen');for(const k in found)console.log(' ',found[k].n,k,'e.g.',found[k].ex.join('; '));
