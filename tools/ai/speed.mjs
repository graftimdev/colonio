// How long one whole turn takes with six computer players: old AI against new. node tools/ai/speed.mjs [turns] [tiles per player]
import {loadEngine,startMatch} from './engine.mjs';
const turns=+(process.argv[2]||100),per=+(process.argv[3]||20);
for(const ai of ['old','new']){const E=loadEngine(),turn=[],think=[];
  for(let seed=1;seed<=5;seed++){let t=0;startMatch(E,{seed,per,seats:Array.from({length:6},()=>({ai,diff:'hard'})),rec:{ai(pid,ms){t+=ms;}}});
    for(let i=0;i<turns&&!E.G.over;i++){t=0;const a=performance.now();E.resolve();if(seed>1){turn.push(performance.now()-a);think.push(t);}}} // the first match warms the engine up
  const q=(a,p)=>a.sort((x,y)=>x-y)[Math.floor((a.length-1)*p)].toFixed(1);
  console.log(ai,`6 players, ${per} tiles: whole turn typical ${q(turn,.5)} ms, slow (1 in 20) ${q(turn,.95)} ms, worst ${q(turn,1)} ms; of it thinking ${q(think,.5)} / ${q(think,.95)} / ${q(think,1)} ms`);}
