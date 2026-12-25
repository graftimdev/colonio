// Two "screens" play the same match: different seat, language and sound of refused orders. After every turn both must hold the same state.
// Some seats start as people and leave part-way (as when a player quits an online match), so the AI takes them over mid-match.
import {loadEngine} from './engine.mjs';
const A=loadEngine(),B=loadEngine({screen:true}),n=+(process.argv[2]||12),turns=+(process.argv[3]||70);let bad=0;
const full=G=>JSON.stringify([G.nodes,G.players.map(p=>[p.id,p.alive,p.res,p.energy,p.gold,p.aiM,[...p.techs].sort()]),G.workers,G.fleets]);
for(let seed=1;seed<=n;seed++){const seats=Array.from({length:4},(_,i)=>({ai:'new',diff:['hard','normal','easy'][(seed+(i>>1))%3]}));
  const start=(E,me)=>{E.UID=seed*1000;E.setSeats(seats);E.setMe(me);E.setLang(me?'ru':'en');E.newGame({bots:3,per:20,timer:0,mode:seed%2?'warfare':'conquest',diff:'hard',seed});E.UID=5000;E.G.players.forEach((p,i)=>{p.ai=i>1;p.human=i<2;});E.setMe(me);};
  start(A,0);start(B,1);let t=0;
  for(;t<turns&&!A.G.over;t++){if(t===10)for(const E of [A,B])E.G.players[1].ai=true;if(t===18)for(const E of [A,B])E.G.players[0].ai=true;
    A.resolve();B.resolve();if(A.stateHash()!==B.stateHash()||full(A.G)!==full(B.G)){bad++;console.log('seed',seed,'differs after turn',t+1);break;}}
  if(seed===1)console.log('state size',full(A.G).length);}
console.log(bad?bad+' of '+n+' matches differ':n+' matches identical on both screens');process.exit(bad?1:0);
