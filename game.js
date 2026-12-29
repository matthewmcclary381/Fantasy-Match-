import {slate} from './public/teams.js';

export function requireRule(ok, message) {
  if (!ok) throw new RangeError(message);
}
function clean(input, limit) {
  requireRule(typeof input==='string' && input.trim().length>0 && input.trim().length<=limit, 'Enter a name up to '+limit+' characters.');
  return input.trim();
}
function player(name, key) {
  return {name:clean(name,22),key,pick:null,out:0,wins:0};
}
export function create(name, host, key, demo=false) {
  const league={name:clean(name,36),players:[player(host,key)],history:[],demo,day:1};
  if(demo) {
    for(const [i,n] of ['Jordan Lee','Alex Rivera','Sam Park','Maya Chen','Chris King','Taylor Reed','Jay Ellis','Ben Brooks','Cam White','Drew Jones','Kai Cruz'].entries()){
      league.players.push(player(n===host?n+' Jr.':n,'bot'+i));
    }
    for(let d=1;d<=2;d++){
      const games=slate(d);
      league.players.filter(p=>!p.out).forEach((p,i)=>p.pick=games[i%6][Number(i>=12-d*2)]);
      resolve(league,()=>0.25);
    }
  }
  return league;
}
export function join(l,name,key){
  if(l.players.some(p=>p.key===key)) return;
  requireRule(!l.demo && l.day===1 && !l.champion,'That league has already started.');
  requireRule(l.players.length<24,'This league is full.');
  const p=player(name,key);
  requireRule(!l.players.some(a=>a.name.toLowerCase()===p.name.toLowerCase()),'That name is taken. Choose another.');
  l.players.push(p);
}
export function play(l,key,action,day,team,random=Math.random){
  const me=l.players.find(p=>p.key===key);
  requireRule(me && l.day===day && !l.champion,'This round has changed. Refresh and try again.');
  const active=l.players.filter(p=>!p.out);
  if(action==='pick'){
    requireRule(!me.out && !me.pick,'Your pick is already locked or you are out.');
    requireRule(slate(day).flat().includes(team),'Choose a team playing today.');
    me.pick=team;
  }else{
    requireRule(action==='advance' && l.players[0]===me,'Only the host can advance a day.');
    requireRule(active.length>1,'Invite a friend to play first.');
    if(l.demo){
      const choices=slate(day).flat();
      active.filter(p=>p!==me).forEach(p=>p.pick=choices[Math.floor(random()*choices.length)]);
    }
    requireRule(active.every(p=>p.pick),'Waiting for all remaining players to pick.');
    resolve(l,random);
  }
}
function resolve(l,random){
  const games=slate(l.day).map(([a,b])=>{
    const low=91+Math.floor(random()*26),high=low+1+Math.floor(random()*15);
    const first=random()<0.5;
    return {a,b,score:first?[high,low]:[low,high],winner:first?a:b};
  });
  const active=l.players.filter(p=>!p.out);
  const picks=active.map(p=>({name:p.name,team:p.pick,won:games.some(g=>g.winner===p.pick)}));
  const reset=!picks.some(p=>p.won);
  active.forEach((p,i)=>{
    if(picks[i].won) p.wins++;
    else if(!reset) p.out=l.day;
    p.pick=null;
  });
  l.history.unshift({day:l.day,games,picks,reset});
  const left=active.filter(p=>!p.out);
  if(left.length===1) l.champion=left[0].name;
  else l.day++;
}
export function view(l,key,code){
  const me=l.players.findIndex(p=>p.key===key);
  requireRule(me>=0,'Join with the league code on this browser first.');
  return {...l,code,me,players:l.players.map(({name,pick,out,wins},i)=>({
    name,out,wins,locked:!!pick,pick:i===me?pick:null
  }))};
}
