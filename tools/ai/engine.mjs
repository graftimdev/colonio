// Loads the real game rules and AI out of client/index.html and runs them in Node, without a screen.
// Everything between the constants and the drawing code is used as it is; only the page, sound and menus are stubbed.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
export const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
export const OLD_REF='78abf0d'; // the last commit with the old AI (0.2.4)
const between=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);if(i<0||j<0)throw new Error('marker not found: '+(i<0?a:b));return s.slice(i,j);};
export const currentHtml=()=>fs.readFileSync(path.join(ROOT,'client/index.html'),'utf8').replace(/\r\n/g,'\n');
export const oldHtml=()=>execFileSync('git',['show',OLD_REF+':client/index.html'],{cwd:ROOT,maxBuffer:1<<26}).toString('utf8').replace(/\r\n/g,'\n');
const aiBlock=h=>between(h,'/* ---------- computer opponents ---------- */','/* ---------- player orders ---------- */');
const swap=(s,a,b)=>{if(!s.includes(a))throw new Error('patch point not found: '+a.slice(0,60));return s.replace(a,()=>b);};

export function loadEngine({html=currentHtml(),old=oldHtml(),ref=process.env.AI_REF?fs.readFileSync(process.env.AI_REF,'utf8').replace(/\r\n/g,'\n'):null,tune=process.env.AI_TUNE,screen=false}={}){
  let src=between(html,'const R=120,SQ3',"const cv=$('#map')");
  // each seat can have its own AI and difficulty
  src=swap(src,'.forEach(aiTurn);',".forEach(p=>{const t0=__now(),s=SEATS[p.id]||{ai:'new',diff:'hard'},d=G.diff;G.diff=s.diff;(s.ai==='old'?__oldAi:s.ai==='ref'?__refAi:s.ai==='none'?()=>{}:s.ai==='beginner'?beginnerTurn:aiTurn)(p);G.diff=d;REC.ai(p.id,__now()-t0);});");
  src=swap(src,'st.hangar[c].push(newDrone(c));st.last=c;','st.hangar[c].push(newDrone(c));st.last=c;REC.built(pid,c);');
  src=swap(src,'  G.fleets=G.fleets.filter(f=>f.hp>0);\n  if(deadW.size)','  REC.fight(n,sides,before,winner,fleets,deadW);\n  G.fleets=G.fleets.filter(f=>f.hp>0);\n  if(deadW.size)');
  src=swap(src,"n.type='captured';n.owner=w.owner;","n.type='captured';n.owner=w.owner;REC.core(w.owner,n);");
  src=swap(src,"const pid=c.coreOf,p=P(pid);if(!p.alive)return;p.alive=false;","const pid=c.coreOf,p=P(pid);if(!p.alive)return;p.alive=false;REC.fall(pid,c);");
  const stub=`
    const __p=new Proxy(function(){},{get:(t,k)=>k===Symbol.toPrimitive?()=>'':k==='length'?0:k===Symbol.iterator?function*(){}:__p,set:()=>true,apply:()=>__p,construct:()=>__p});
    const document=__p,window=__p,location={search:'',protocol:'file:',href:''},navigator={language:'en'},localStorage={getItem:()=>null,setItem(){}},Audio=__p,matchMedia=()=>__p,setTimeout=()=>0,setInterval=()=>0,requestAnimationFrame=()=>0,addEventListener=()=>{};
    const $=()=>__p,Net={send(){}},Acc={state:'out'},TUT=null,cam={x:0,y:0,z:1};
    const planTurnFx=()=>{},captureGhost=()=>{},refresh=()=>{},resize=()=>{},centerOn=()=>{},closeOverlay=()=>{},closeModal=()=>{},endGame=()=>{},renderPopup=()=>{},esc=s=>s;
    let SEATS=[];const __now=()=>performance.now();
    let REC={ai(){},built(){},fight(){},core(){},fall(){}};
  `;
  const oldAi=fs.readFileSync(path.join(ROOT,'tools/ai/beginner.js'),'utf8')+`const __oldAi=(()=>{${aiBlock(old)}\nreturn aiTurn;})();`
    +`const __refAi=${ref?`(()=>{${aiBlock(ref)}\nreturn aiTurn;})()`:'null'};`
    +(tune?`{const t=${tune};for(const k in t)Object.assign(AI_DIFF[k],t[k]);}`:''); // AI_REF: another index.html to play against; AI_TUNE: {hard:{...}} settings to try
  const out=`
    ${screen?'':'REPLAY=true;'}
    return {get G(){return G;},set G(g){G=g;},get RNG(){return RNG;},get UID(){return UID;},set UID(v){UID=v;},seedRng,rnd,newGame,resolve,stateHash,applyCmd,fight,newFleet,newStation,vis,
      setRec(r){REC=Object.assign({ai(){},built(){},fight(){},core(){},fall(){}},r);},setSeats(s){SEATS=s;},setMe(v){ME=v;},
      setLang(l){settings.lang=l;},ST,DR,TECHS,TECH,RES,liveTurrets,has,P,energyProd,energyUse,resTotal,resCap,workerTotal,evalIn:c=>eval(c)};`;
  return new Function('performance','console',stub+src+oldAi+out)(performance,console);
}

// seats: [{ai:'old'|'new'|'beginner'|'none', diff:'easy'|'normal'|'hard'}]
export function startMatch(E,{seed=1,seats,mode='warfare',per=20,rec}){
  E.setSeats(seats);E.setRec(rec||{});
  E.newGame({bots:seats.length-1,per,timer:0,mode,diff:'hard',seed});
  E.G.players.forEach(p=>{p.ai=true;p.human=false;});
  return E.G;
}
