// Does the AI peek? Its orders are worked out twice from the same moment: once as it is, once after everything it can't see was scrambled
// (unseen drones and workers gone, unseen land without owner or stations, rivals' stores, techs, plans, orders and hangars changed). The orders must be the same.
import {loadEngine,startMatch} from './engine.mjs';
const E=loadEngine(),n=+(process.argv[2]||10);let tried=0,bad=0;
E.evalIn('globalThis.__log=[];{const real=applyCmd;applyCmd=(pid,c)=>{const r=real(pid,c);globalThis.__log.push(JSON.stringify(c)+!!r);return r;};}');
const save=()=>({g:structuredClone(E.G),uid:E.UID,rng:E.RNG}),load=s=>{E.G=structuredClone(s.g);E.UID=s.uid;E.evalIn('RNG='+s.rng);};
for(let seed=1;seed<=n;seed++){startMatch(E,{seed,mode:seed%2?'warfare':'conquest',seats:Array.from({length:4},()=>({ai:'new',diff:'hard'}))});
  for(let t=0;t<90&&!E.G.over;t++){
    if(t%6===5){const s=save();for(let pid=0;pid<4;pid++){if(!E.G.players[pid].alive)continue;tried++;
      const run=()=>{globalThis.__log=[];E.evalIn('aiTurn')(E.G.players[pid]);return globalThis.__log;};
      load(s);const a=run();load(s);const G=E.G,V=E.vis(pid);
      G.fleets=G.fleets.filter(f=>f.owner===pid||V.has(f.node)&&f.cls!=='spy');G.workers=G.workers.filter(w=>w.owner===pid||V.has(w.node));
      for(const f of G.fleets)if(f.owner!==pid)f.path=[];for(const w of G.workers)if(w.owner!==pid){w.path=[];w.then=null;}
      for(const x of G.nodes){if(!V.has(x.id)&&x.owner!==pid){if(x.type!=='core')x.owner=null;x.stations=[];x.coreHp=1;}
        else if(x.owner!==pid&&x.owner!=null)for(const st of x.stations){st.queue=[];for(const c in st.hangar)st.hangar[c]=[];}}
      for(const q of G.players)if(q.id!==pid){q.res={iron:0,copper:0,silicon:0,xeno:0};q.techs=new Set();q.aiM=null;q.energy=0;q.explored=new Set();}
      const b=run();const i=a.findIndex((x,k)=>x!==b[k]);if(i>=0||a.length!==b.length){bad++;if(bad<5)console.log('seed',seed,'turn',E.G.turn,'player',pid,'order',i,a[i],'|',b[i]);}
      }load(s);}
    E.resolve();}}
console.log(`${tried} turns compared, ${bad} with different orders`);process.exit(bad?1:0);
