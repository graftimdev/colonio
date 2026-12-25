// Plays one match and collects the numbers behind each complaint about the AI.
import {startMatch} from './engine.mjs';
const cost=(E,c,k)=>c==='leviathan'?100*k:Object.values(E.DR[c].cost).reduce((a,b)=>a+b,0)*k;
export function playMatch(E,opts){
  const {seats,maxTurns=250,onTurn}=opts,np=seats.length;
  const S=seats.map((s,i)=>({seat:i,...s,kinds:{},doomed:0,wLost:0,land:{},cut:{},workers:{},built:{},attacks:0,attWon:0,attLost:0,attEven:0,lostVal:0,killVal:0,defWon:0,defLost:0,cores:0,kills:0,gold:0,goldMined:0,attSize:0,attTypes:0,techs:0,diedAt:null,aiMs:0,aiMax:0,armyMax:0,stackMax:0,stations:{}}));
  const lastHit={};
  const rec={
    ai(pid,ms){S[pid].aiMs+=ms;S[pid].aiMax=Math.max(S[pid].aiMax,ms);},
    built(pid,c){S[pid].built[c]=(S[pid].built[c]||0)+1;},
    core(pid){S[pid].cores++;},
    fall(pid,c){S[pid].diedAt=E.G.turn;if(lastHit[pid]!=null)S[lastHit[pid]].kills++;},
    fight(n,sides,before,winner){
      const G=E.G,lost={};
      for(const b of before){const sd=sides.get(b.pid);let v=0;for(const [f,c] of b.f){const k=(f.hp<=0?c:c-f.count)-(f.saved||0);if(k>0)v+=cost(E,f.cls,k);}
        for(const t of b.t)if(t.hp<=0)v+=Object.values(E.ST[t.type].cost).reduce((a,x)=>a+x,0);
        if(sd.core&&sd.core.coreHp<=0)v+=150;lost[b.pid]=v;}
      for(const b of before){
        const enemy=before.filter(o=>o.pid!==b.pid).reduce((a,o)=>a+lost[o.pid],0);
        S[b.pid].lostVal+=lost[b.pid];S[b.pid].killVal+=enemy;
        const att=b.f.some(([f])=>f.trail&&f.trail.length>1)&&!(n&&n.owner===b.pid)&&b.f.some(([f])=>E.DR[f.cls].dmg>0);
        const won=winner.some(s=>s.pid===b.pid)&&winner.length===1,coreDown=n&&n.type==='core'&&n.coreHp<=0;
        if(coreDown&&n.coreOf!==b.pid)lastHit[n.coreOf]=b.pid;
        if(att){S[b.pid].attacks++;S[b.pid].attSize+=b.f.reduce((a,[,c])=>a+c,0);S[b.pid].attTypes+=new Set(b.f.map(([f])=>f.cls)).size;
          // a good attack wins the tile or destroys at least as much as it costs
          if(won||(coreDown&&n.coreOf!==b.pid))S[b.pid].attWon++;else if(enemy>=lost[b.pid])S[b.pid].attEven++;else{S[b.pid].attLost++;
            // hopeless: everything that beat it was already standing there when the order was given
            if(!before.some(o=>o.pid!==b.pid&&o.f.some(([f])=>f.trail&&f.trail.length>1)))S[b.pid].doomed++;}
          const kind=!n?'mid-flight':n.type==='core'?'core':b.f.length&&before.some(o=>o.pid!==b.pid&&o.t.length)?'turrets':before.some(o=>o.pid!==b.pid&&o.f.some(([f])=>f.trail&&f.trail.length>1))?'moving drones':'standing drones';
          const K=S[b.pid].kinds[kind]=S[b.pid].kinds[kind]||{n:0,lost:0,k:0,l:0};K.n++;K.k+=enemy;K.l+=lost[b.pid];if(!won&&!coreDown&&enemy<lost[b.pid])K.lost++;}
        else if(n&&n.owner===b.pid){if(won)S[b.pid].defWon++;else S[b.pid].defLost++;}
      }
    }
  };
  const G=startMatch(E,{...opts,rec});
  const marks=[5,10,15,20,30,40,60,80,120];let winner=null,t0=performance.now();
  while(E.G.turn<=maxTurns){
    const w0=E.G.workers.map(w=>[w.id,w.owner]);E.resolve();const g=E.G;{const now=new Set(g.workers.map(w=>w.id));for(const [id,o] of w0)if(!now.has(id)&&g.players[o].alive)S[o].wLost++;}
    if(onTurn)onTurn(E,S);
    for(const s of S){const p=g.players[s.seat];s.goldMined=Math.max(s.goldMined,p.gold);
      const army=g.fleets.filter(f=>f.owner===s.seat&&E.DR[f.cls].dmg>0);s.armyMax=Math.max(s.armyMax,army.reduce((a,f)=>a+f.count,0));
      const by={};for(const f of army)by[f.node]=(by[f.node]||0)+f.count;s.stackMax=Math.max(s.stackMax,0,...Object.values(by));
      if(marks.includes(g.turn)&&p.alive){const own=g.nodes.filter(n=>n.owner===s.seat);s.land[g.turn]=own.length;s.cut[g.turn]=own.filter(n=>!g.conn[s.seat].has(n.id)).length;s.workers[g.turn]=g.workers.filter(w=>w.owner===s.seat).length;}
      if(p.alive)s.techs=p.techs.size;}
    const al=g.players.filter(p=>p.alive);
    if(g.mode==='conquest'){const r=al.filter(p=>p.gold>=100).sort((a,b)=>b.gold-a.gold)[0];if(r){winner=r.id;break;}}
    if(al.length<=1){winner=al[0]?al[0].id:-1;break;}
  }
  // starium left over plus what went into leviathans
  S.forEach(s=>{s.gold=E.G.players[s.seat].gold;s.levis=s.levis||0;for(const n of E.G.nodes)if(n.owner===s.seat)for(const x of n.stations)s.stations[x.type]=(s.stations[x.type]||0)+1;});
  return {seed:opts.seed,winner,turns:E.G.turn-1,ms:performance.now()-t0,mode:E.G.mode,S,end:E.stateHash(),nodes:E.G.nodes.length};
}
