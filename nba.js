import {teams} from './public/teams.js';
import {season} from './season.js';
import {requireRule} from './game.js';

const chicago=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'});
function centralDay(ms){return chicago.format(new Date(ms))}
function nextDate(start,after='',catalog=season){
  return Object.keys(catalog).sort().find(d=>d>=start && d>after && d>='2026-12-29')||null;
}
function officialGame(raw,expected,day){
  const a=raw.awayTeam?.teamTricode,b=raw.homeTeam?.teamTricode;
  const id=raw.gameId;
  if(typeof id!=='string'||!/^00226\d{5}$/.test(id)||!Object.hasOwn(teams,a)||!Object.hasOwn(teams,b)||a===b)return null;
  if(expected&&(id!==expected.id||a!==expected.a||b!==expected.b))return null;
  const stamp=raw.gameDateTimeUTC||raw.gameTimeUTC;
  const tip=stamp?Date.parse(stamp):expected?.tip;
  if(!Number.isFinite(tip)||(day&&centralDay(tip)!==day))return null;
  const label=String(raw.gameStatusText||'').trim();
  const status=Number(raw.gameStatus);
  const scores=[raw.awayTeam.score,raw.homeTeam.score];
  const valid=scores.every(v=>/^\d{1,3}$/.test(String(v)));
  const score=valid?scores.map(Number):null;
  const done=status===3&&/^Final\b/i.test(label)&&valid&&score[0]!==score[1]&&Math.min(...score)>0;
  const state=/postpon|cancel|^ppd/i.test(label)?'void':done?'final':status===2?'live':
    status===1&&!/delay|suspend|tbd/i.test(label)?'scheduled':'pending';
  const period=Number(raw.period);
  const clock=/^PT(\d+)M(\d+)(?:\.\d+)?S$/.exec(raw.gameClock||'');
  const detail=/half/i.test(label)?'Halftime':period>0&&clock?
    (period>4?'OT'+(period-4):'Q'+period)+' · '+Number(clock[1])+':'+clock[2].padStart(2,'0'):label;
  return {id,a,b,tip,state,score:done||state==='live'?score:null,
    detail:state==='live'?detail:'',winner:done?(score[0]>score[1]?a:b):null};
}
function indexSeason(payload){
  const result={},ids=new Set();
  for(const group of payload.leagueSchedule.gameDates){
    for(const raw of group.games){
      const game=officialGame(raw);
      if(!game||ids.has(game.id))continue;
      ids.add(game.id);
      (result[centralDay(game.tip)]??=[]).push(game);
    }
  }
  if(ids.size!==1230)throw Error('Incomplete regular season');
  for(const games of Object.values(result))games.sort((x,y)=>x.tip-y.tip);
  return result;
}
const baseline=Object.fromEntries(Object.entries(season).map(([date,rows])=>[date,
  rows.map(([utc,a,b,id])=>({id,tip:Date.parse(utc),a,b,state:'scheduled',score:null,winner:null}))]));
async function nbaJson(path){
  const res=await fetch('https://cdn.nba.com/static/json/'+path,{
    headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(6000)
  });
  if(!res.ok)throw Error('NBA response '+res.status);
  return res.json();
}
function feedClient(get=nbaJson,clock=Date.now){
  let catalog,until=0,lastGood,latest,liveUntil=0;
  const boxes=new Map();
  // Share pending requests across simultaneous league reads on this server.
  function calendar(){
    if(catalog&&clock()<until)return catalog;
    until=clock()+300000;
    catalog=get('staticData/scheduleLeagueV2_1.json').then(indexSeason).then(days=>{
      lastGood={days,source:'nba',checked:clock()};
      return lastGood;
    }).catch(()=>{
      until=clock()+60000;
      return lastGood?{...lastGood,source:'stale'}:{days:baseline,source:'schedule',checked:null};
    });
    return catalog;
  }
  function today(){
    if(!latest||clock()>=liveUntil){
      liveUntil=clock()+30000;
      latest=get('liveData/scoreboard/todaysScoreboard_00.json').then(x=>x.scoreboard).catch(()=>null);
    }
    return latest;
  }
  async function box(g,date){
    if(!g.id||g.tip>clock()||g.state==='void'||g.state==='final')return g;
    let entry=boxes.get(g.id);
    if(!entry||entry.until<=clock()){
      const promise=get('liveData/boxscore/boxscore_'+g.id+'.json')
        .then(x=>officialGame(x.game,g,date)).catch(()=>null);
      entry={until:clock()+60000,promise};
      boxes.set(g.id,entry);
    }
    return (await entry.promise)||g;
  }
  async function board(date){
    const {days,source,checked}=await calendar();
    const schedule=days[date]||[];
    if(!schedule.length||date>centralDay(clock()))return {date,games:schedule,source,checked};
    const live=await today();
    const rows=live?.gameDate===date&&Array.isArray(live.games)?live.games.map(r=>officialGame(r,null,date)).filter(Boolean):[];
    const fromToday=rows.length>0 && new Set(rows.flatMap(r=>[r.a,r.b])).size===2*rows.length && schedule.every(g=>rows.some(r=>r.a===g.a&&r.b===g.b&&(!g.id||r.id===g.id)));
    if(fromToday)return {date,games:rows.sort((a,b)=>a.tip-b.tip),source:'nba',checked:liveUntil-30000};
    // A scoreboard can roll over before the league is next opened. Look up games by id.
    const games=await Promise.all(schedule.map(g=>box(g,date)));
    const complete=games.every(g=>g.state==='final'||g.state==='void');
    const current=games.every(g=>g.state==='scheduled'&&g.tip>clock());
    return {date,games,source:complete?'nba':current||source==='schedule'?source:'stale',checked:complete?Math.max(checked||0,...games.map(g=>(boxes.get(g.id)?.until||60000)-60000))||null:checked};
  }
  return {calendar,board};
}
const nba=feedClient();
export function canSelect(game,now){
  return game.state==='scheduled' && game.tip>now;
}
export function lockLive(room,id,day,date,team,board,now){
  const p=room.players.find(p=>p.key===id);
  requireRule(p && !p.out && !p.pick && !room.champion && room.day===day && date===room.date && date===board?.date,'This pick is no longer available. Refresh the league.');
  const game=board.games.find(g=>g.a===team||g.b===team);
  requireRule(game && canSelect(game,now),'Choose a game that has not started.');
  p.pick=team;
  p.match=[game.a,game.b];
}

// Sync on league access, including the first request after the server has been offline.
export async function syncLive(room,load,clock,catalog=season){
  if(room.champion||!room.date)return null;
  const today=centralDay(clock());
  const any=room.players.some(p=>p.pick);
  if(!any&&room.date<today)room.date=nextDate(today,'',catalog);
  if(!room.date)return null;
  if(!any&&!catalog[room.date])room.date=nextDate(room.date,'',catalog);
  if(!room.date)return null;
  const board=await load(room.date);
  if(any&&room.players.some(p=>p.pick&&!board.games.some(g=>p.match?.[0]===g.a&&p.match?.[1]===g.b)))return {...board,incomplete:true};
  if(board.source!=='nba'||room.date>today||!board.games.length)return board;
  if(!board.games.every(g=>g.state==='final'||g.state==='void'))return board;
  const active=room.players.filter(p=>!p.out);
  if(any){
    const picks=[];
    for(const p of active){
      const game=board.games.find(g=>p.match?.[0]===g.a&&p.match?.[1]===g.b);
      // Never mark an omitted or rescheduled game as a loss.
      if(p.pick&&!game)return {...board,incomplete:true};
      picks.push({name:p.name,team:p.pick,won:!!p.pick&&game.winner===p.pick,voided:game?.state==='void'});
    }
    const reset=!picks.some(p=>p.won);
    active.forEach((p,i)=>{
      if(picks[i].won)p.wins++;
      else if(!reset&&!picks[i].voided)p.out=room.day;
      p.pick=null;
      delete p.match;
    });
    room.history.unshift({date:room.date,day:room.day,games:board.games,picks,reset});
    const left=active.filter(p=>!p.out);
    if(active.length>1&&left.length===1){room.champion=left[0].name;return null}
    room.day++;
  }
  room.date=nextDate(today,room.date,catalog);
  return room.date?load(room.date):null;
}

export {centralDay,nextDate,officialGame,indexSeason,feedClient,nba};
