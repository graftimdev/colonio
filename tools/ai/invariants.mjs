// Plays AI matches and checks after every turn that the match still makes sense (no impossible numbers, places or stacks).
import {loadEngine,startMatch} from './engine.mjs';
const E=loadEngine(),n=+(process.argv[2]||24),turns=+(process.argv[3]||110),found={};let checked=0;
const DRONE_KEYS=new Set(Object.keys(E.DR));
const bad=(k,...x)=>{const f=found[k]=found[k]||{n:0,ex:x.join(' ')};f.n++;};
for(let seed=1;seed<=n;seed++){const players=2+seed%5,ai=process.argv[4]||'new';
  startMatch(E,{seed:seed+7000,mode:seed%2?'warfare':'conquest',per:10+seed%21,seats:Array.from({length:players},(_,i)=>({ai,diff:['hard','normal','easy'][(seed+i)%3]}))});
  for(let t=0;t<turns&&!E.G.over;t++){
    try{E.resolve();}catch(e){bad('crash in resolve',ai,'seed',seed,'turn',t,e.stack.split('\n').slice(0,3).join(' '));break;}
    checked++;const G=E.G,w=`(${ai} seed ${seed} turn ${G.turn})`,ids=new Set(),alive=new Set(G.players.filter(p=>p.alive).map(p=>p.id));
    for(const p of G.players){for(const r of E.RES)if(!Number.isFinite(p.res[r])||p.res[r]<-1e-6)bad('resource below zero or broken',w,p.name,r,p.res[r]);
      if(!Number.isFinite(p.energy)||p.energy<-1e-6)bad('energy below zero',w,p.name,p.energy);
      if(p.alive&&E.resTotal(p)>E.resCap(p.id)+1e-6)bad('more stored than fits',w,p.name,E.resTotal(p),E.resCap(p.id));
      if(p.alive&&G.nodes[p.core].owner!==p.id)bad('alive without core',w,p.name);}
    for(const u of [...G.workers,...G.fleets]){if(ids.has(u.id))bad('same id twice',w,u.id);ids.add(u.id);
      if(!alive.has(u.owner))bad('unit of a dead player',w,u.cls||'worker');if(!G.nodes[u.node])bad('unit nowhere',w);
      let c=u.node;for(const x of u.path){if(!G.nodes[c].nbr.includes(x)){bad('path jumps',w,u.cls||'worker',u.owner);break;}c=x;}}
    const at={};for(const f of G.fleets){if(!DRONE_KEYS.has(f.cls))bad('unknown drone',w,f.cls);
      if(f.count<1||f.hps&&f.hps.length!==f.count||f.en.length!==f.count||f.ups&&f.ups.length!==f.count)bad('squadron lists do not match',w,f.cls,f.count,f.hps?.length,f.en.length,f.ups?.length);
      if((f.hps||[]).some(h=>!(h>0)||h>E.DR[f.cls].hp+5))bad('strange drone health',w,f.cls,f.hps);if(f.en.some(e=>e<-1e-6||!Number.isFinite(e)))bad('strange battery',w,f.cls,f.en);
      if(!G.nodes[f.node])continue;const k=f.owner+'|'+f.node+'|'+f.cls;at[k]=(at[k]||0)+f.count;}
    for(const k in at){const [o,,c]=k.split('|');if(at[k]>E.evalIn('capFor')(+o,c))bad('over the drone cap',w,k,at[k]);}
    const by={};for(const f of G.fleets)if(!f.settled)(by[f.node]=by[f.node]||[]).push(f);
    for(const id in by){const l=by[id].filter(f=>f.cls!=='spy'&&E.DR[f.cls].dmg>0);if(l.some(a=>l.some(b=>E.evalIn('isFoe')(a.owner,b.owner))))bad('enemies left on one tile after the battle',w,G.nodes[id].type,l.map(f=>f.owner+f.cls+f.count));}
    for(const nd of G.nodes){if(nd.owner!=null&&!alive.has(nd.owner))bad('land of a dead player',w,nd.type);if(!Number.isFinite(nd.coreHp??0))bad('core health',w);
      if(nd.stations.filter(s=>!E.ST[s.type].noSlot).length>4)bad('too many stations',w,nd.stations.map(s=>s.type));
      for(const s of nd.stations)if(!['build','done','destroyed'].includes(s.state)||!Number.isFinite(s.hp??0))bad('station state',w,s.type,s.state,s.hp);}
    for(const g of G.gifts||[])if(!G.nodes[g.node]||G.turn-g.t>=6)bad('stale gift',w);
  }}
console.log(checked,'turns checked');for(const k in found)console.log(' ',k,'x'+found[k].n,'e.g.',found[k].ex.slice(0,300));if(!Object.keys(found).length)console.log('  nothing wrong');
