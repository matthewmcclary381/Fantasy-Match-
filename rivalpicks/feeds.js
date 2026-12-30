import {season} from '../season.js'
import {teams} from '../public/teams.js'
import {day,shift,normalize} from './rules.js'

const routes={
 NFL:['football/nfl','americanfootball_nfl'],NBA:[null,'basketball_nba'],
 MLB:['baseball/mlb','baseball_mlb'],NHL:['hockey/nhl','icehockey_nhl'],
 NCAAF:['football/college-football','americanfootball_ncaaf'],
 NCAAB:['basketball/mens-college-basketball','basketball_ncaab'],
 'College baseball':['baseball/college-baseball','baseball_ncaa'],
 'Soccer • EPL':['soccer/eng.1','soccer_epl'],UFC:['mma/ufc'],Tennis:['tennis/atp'],Golf:['golf/pga'],
 WNBA:['basketball/wnba','basketball_wnba']
}
export const leagues=Object.keys(routes)
const nba='https://cdn.nba.com/static/json/'
const api='https://api.the-odds-api.com/v4/sports/'
const team=c=>teams[c]?.slice(0,2).join(' ')
const nbaId=(start,a,b)=>'nba-'+day(start)+'-'+a+'-'+b
const valid=n=>/^\d{1,3}$/.test(String(n))
const ended=['cancelled','final','postponed']
function status(label,live,final,score,ties=false){
  if(/postpon|^ppd/i.test(label))return 'postponed'
  if(/cancel|abandon/i.test(label))return 'cancelled'
  if(/suspend|delay|tbd/i.test(label))return 'delayed'
  if(final)return score.every(valid)&&(ties||score[0]!==score[1])?'final':'unconfirmed'
  return live?'live':'upcoming'
}
export function nbaRow(raw,old,box=false){
  const pair=[raw.awayTeam,raw.homeTeam],codes=pair.map(r=>r?.teamTricode)
  const start=Date.parse(raw.gameDateTimeUTC||raw.gameTimeUTC)||old?.start
  if(!codes.every(c=>team(c))||!start||!/^\d{10}$/.test(raw.gameId)||codes[0]===codes[1])return
  if(old&&(old.external&&old.external!==raw.gameId||String(old.codes)!==String(codes)))return
  const pts=pair.map(x=>x.score),label=(raw.gameStatusText||'').trim()
  let state=status(label,raw.gameStatus===2,raw.gameStatus===3&&/^final/i.test(label)&&Math.min(...pts)>0,pts)
  if(state==='upcoming'&&raw.gameStatus!==1)state='unconfirmed'
  const e={...old,id:old?.id||nbaId(start,...codes),external:raw.gameId,teams:codes.map(team),codes,start,league:'NBA',
    source:'NBA.com',status:state,score:['live','final'].includes(state)&&pts.every(valid)?pts.map(Number):null,checked:Date.now(),markets:old?.markets||[]}
  if(box&&pair.every(x=>Array.isArray(x.players)&&x.players.length)){
    e.players=pair.flatMap(x=>x.players.map(p=>({name:p.name||[p.firstName,p.familyName].join(' '),played:p.played==='1'||p.played===1||p.played===true,points:p.statistics?.points})))
    e.boxFinal=state==='final'
  }
  return e
}
export function scoreboard(league,raw){
  const c=raw.competitions?.[0],s=raw.status?.type||c?.status?.type
  const start=Date.parse(raw.date)
  if(!s||!start||!/^\d+$/.test(raw.id))return
  const pair=['away','home'].map(h=>c?.competitors?.find(x=>x.homeAway===h))
  const names=pair.map(x=>x?.team?.displayName),pts=pair.map(x=>x?.score)
  const scheduleOnly=['UFC','Tennis','Golf'].includes(league)
  if(!scheduleOnly&&!names.every(Boolean))return
  let state=status(s.name+' '+s.description,s.state==='in',s.state==='post'&&s.completed===true,pts,league==='NFL'||league.startsWith('Soccer'))
  if(state==='upcoming'&&s.state!=='pre')state='unconfirmed'
  return {id:'espn-'+league+'-'+raw.id,league,start,teams:scheduleOnly?[raw.name]:names,checked:Date.now(),source:'ESPN',
    status:scheduleOnly&&s.completed?'finished':state,score:!scheduleOnly&&['live','final'].includes(state)&&pts.every(valid)?pts.map(Number):null,markets:[]}
}
const canonical=name=>normalize(name).replace(/^losangelesclippers$/,'laclippers')
export function prices(e,row,t){
  const markets=[]
  for(const book of row.bookmakers||[]){
    for(const m of book.markets||[]){
      const updated=Date.parse(m.last_update||book.last_update)
      const kind=m.key
      if(!updated||updated>t+60000||updated<t-600000||!['h2h','totals','spreads','team_totals','player_points'].includes(kind))continue
      if(kind==='player_points'&&(e.league!=='NBA'||!e.external))continue
      const three=kind==='h2h'&&m.outcomes.some(o=>o.name==='Draw')
      if(e.league.startsWith('Soccer')&&(kind!=='h2h'||!three))continue
      const idx=name=>e.teams.findIndex(x=>canonical(x)===canonical(name||''))
      for(const o of m.outcomes){
        const teamSide=['h2h','spreads'].includes(kind)
        const side=teamSide?(o.name==='Draw'&&three?2:idx(o.name)):['Over','Under'].indexOf(o.name)
        const line=kind==='h2h'?0:o.point
        const subject=kind==='team_totals'?idx(o.description):kind==='player_points'?o.description:null
        if(side<0||subject===-1||kind==='player_points'&&!subject||!Number.isFinite(line)||!Number.isInteger(line*2)||!Number.isFinite(o.price)||o.price<=1)continue
        const label=[o.description,o.name,kind==='h2h'?'':kind==='spreads'&&line>0?'+'+line:line].filter(x=>x!=null).join(' ').trim()
        markets.push({kind,line,side,three,subject,label,price:o.price,book:book.title,updated,expires:Math.min(t+360000,updated+600000),
          key:[book.key,kind,side,line,subject,three].join('|')})
      }
    }
    if(markets.length)break
  }
  return markets
}
async function get(url){
  const r=await fetch(url,{signal:AbortSignal.timeout(8500),redirect:'error',headers:{Accept:'application/json'}})
  if(!r.ok)throw Error('Feed unavailable')
  return r.json()
}
export function connect(store,read=get,env=process.env){
  const {put,event,events,all,tx}=store
  const health={NBA:'Saved schedule',odds:env.ODDS_API_KEY?'Connecting':'No key'}
  tx(()=>{
    for(const rows of Object.values(season))for(const [stamp,a,b,external] of rows){
      const start=Date.parse(stamp),id=nbaId(start,a,b)
      if(!event(id))put({id,external,league:'NBA',teams:[team(a),team(b)],codes:[a,b],start,source:'Saved NBA schedule • Dec 28, 2026',status:'upcoming',markets:[]})
    }
  })
  const busy=new Set(),last=new Map()
  async function task(key,interval,fn){
    if(busy.has(key)||Date.now()-(last.get(key)||0)<interval)return
    busy.add(key);last.set(key,Date.now())
    try{await fn();health[key]='Connected'}catch{health[key]='Unavailable'}finally{busy.delete(key)}
  }
  function mergeNBA(raw,box=false){
    const row=nbaRow(raw)
    const candidate=row&&event(row.id)
    const old=candidate?.external===raw.gameId?candidate:eventByExternal(raw.gameId)||candidate
    const next=nbaRow(raw,old,box)
    if(next&&!(old&&ended.includes(old.status)&&!ended.includes(next.status)))put(next)
  }
  function eventByExternal(id){
    if(!id)return
    const row=store.one("SELECT data FROM events WHERE json_extract(data,'$.external')=?",id)
    if(row)return JSON.parse(row.data)
  }
  function schedule(league,from,to,interval,key){
    return task(key,interval,async()=>{
      const dates=[from,to].map(d=>d.replaceAll('-','')).join('-')
      const data=await read('https://site.api.espn.com/apis/site/v2/sports/'+routes[league][0]+'/scoreboard?dates='+dates+'&limit=1000'+(league.startsWith('NCAA')?'&groups=50':''))
      tx(()=>{
        for(const raw of data.events){
          const e=scoreboard(league,raw)
          if(!e)continue
          const old=event(e.id)
          if(old&&ended.includes(old.status)&&!ended.includes(e.status))continue
          if(old&&String(e.teams)!==String(old.teams))continue
          put({...e,markets:old?.markets||[]})
        }
      })
    })
  }
  async function lines(league){
    const sport=routes[league]?.[1]
    if(!sport||!env.ODDS_API_KEY)return
    const query='apiKey='+encodeURIComponent(env.ODDS_API_KEY)+'&regions=us&oddsFormat=decimal&markets='
    await task('odds-'+league,Math.max(60,Number(env.ODDS_SECONDS)||300)*1000,async()=>{
      const rows=await read(api+sport+'/odds/?'+query+(league.startsWith('Soccer')?'h2h':'h2h,spreads,totals'))
      const quoted=new Set()
      for(const r of rows){
        const start=Date.parse(r.commence_time)
        if(!start||start<=Date.now())continue
        const matches=events(day(start)).filter(e=>e.league===league&&e.status==='upcoming'&&e.checked>Date.now()-900000&&Math.abs(e.start-start)<1200000&&canonical(e.teams[0])===canonical(r.away_team)&&canonical(e.teams[1])===canonical(r.home_team))
        if(matches.length!==1)continue
        const e=matches[0]
        const markets=prices(e,r,Date.now())
        if(env.NBA_PROPS==='1'&&league==='NBA'&&day(start)===day(Date.now())&&/^[a-f0-9]+$/.test(r.id)){
          const extra=await read(api+sport+'/events/'+r.id+'/odds?'+query+'team_totals,player_points').catch(()=>null)
          if(extra?.id===r.id)markets.push(...prices(e,extra,Date.now()))
        }
        const current=event(e.id)
        if(current.status==='upcoming'){
          quoted.add(e.id)
          put({...current,markets,lock:Math.min(start,current.start)})
        }
      }
      for(const date of [day(Date.now()),shift(day(Date.now()),1)]){
        for(const e of events(date))if(e.league===league&&e.markets.length&&!quoted.has(e.id))put({...e,markets:[]})
      }
    })
    health.odds=health['odds-'+league]
  }
  const wanted=new Set()
  function requestDate(d){
    if(Math.abs(Date.parse(d)-Date.now())<370*86400000&&wanted.size<12)wanted.add(d)
  }
  async function refresh(){
    const date=day(Date.now()),pending=new Set()
    for(const b of all("SELECT legs FROM bets WHERE status='pending'"))for(const l of JSON.parse(b.legs))if(l.result==='pending')pending.add(l.event)
    const jobs=[task('NBA calendar',300000,async()=>{
      const data=await read(nba+'staticData/scheduleLeagueV2_1.json')
      tx(()=>{for(const d of data.leagueSchedule.gameDates)for(const raw of d.games)mergeNBA(raw)})
    }),task('NBA',30000,async()=>{
      const data=await read(nba+'liveData/scoreboard/todaysScoreboard_00.json')
      tx(()=>{for(const raw of data.scoreboard.games)mergeNBA(raw)})
    })]
    const days=new Set(wanted);wanted.clear()
    for(const league of leagues.filter(l=>routes[l][0])){
      jobs.push(schedule(league,shift(date,-1),shift(date,1),60000,league))
      jobs.push(schedule(league,shift(date,2),shift(date,8),3600000,'week-'+league))
      for(const d of days)if(d<shift(date,-1)||d>shift(date,8))jobs.push(schedule(league,d,shift(d,1),3600000,league+d))
    }
    const watch=new Set([...pending,...events(date).filter(e=>e.league==='NBA'&&e.start<Date.now()).map(e=>e.id)])
    for(const id of watch){
      const e=event(id)
      if(!e||e.practice||e.start>Date.now())continue
      if(e.league==='NBA'&&e.external&&!e.boxFinal)jobs.push(task('box-'+id,45000,async()=>{
        const data=await read(nba+'liveData/boxscore/boxscore_'+e.external+'.json')
        if(data.game.gameId===e.external)mergeNBA(data.game,true)
      }))
      else if(e.league!=='NBA'&&day(e.start)<shift(date,-1))requestDate(day(e.start))
    }
    await Promise.all(jobs)
    await Promise.all((env.ODDS_LEAGUES||'NBA').split(',').map(l=>lines(l.trim())))
    tx(()=>store.advance(Date.now()))
  }
  return {refresh,health,requestDate}
}
