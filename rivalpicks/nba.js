import {readFileSync} from 'node:fs'
import {day, check} from './rules.js'

const columns = `game_id,home_id,away_id,game_date_ct,tipoff_utc,tipoff_ct,home_team,away_team,home_tricode,
  away_tricode,home_score,away_score,home_wins,home_losses,away_wins,away_losses,period,
  game_clock,status,season_type,arena,detail,hold,last_synced_at,box_synced_at`
const migrations=['001_nba.sql','002_sqlite.sql'].map(name=>
  readFileSync(new URL('./migrations/'+name,import.meta.url),'utf8'))

export function migrateNBA(db){
  for(const sql of migrations)db.exec(sql)
  db.exec(`
    CREATE TABLE IF NOT EXISTS nba_revision(id INTEGER PRIMARY KEY CHECK(id=1), rev INTEGER NOT NULL);
    INSERT OR IGNORE INTO nba_revision VALUES(1,0);
    CREATE TRIGGER IF NOT EXISTS rp_balance AFTER UPDATE ON entries
      BEGIN UPDATE nba_revision SET rev=rev+1; END;
    CREATE TRIGGER IF NOT EXISTS rp_join AFTER INSERT ON entries
      BEGIN UPDATE nba_revision SET rev=rev+1; END;
    CREATE TRIGGER IF NOT EXISTS rp_status AFTER UPDATE OF status ON games
      BEGIN UPDATE nba_revision SET rev=rev+1; END;
  `)
}

function markets(r,snapshot){
  if(!snapshot||r.status!=='scheduled'||r.hold)return []
  const updated=Date.parse(snapshot.captured_at)
  const list=[]
  for(const [side,suffix] of ['away','home'].entries()){
    const team=r[suffix+'_team']
    function add(kind,line,price,label){
      if(!Number.isFinite(price)||price<=1||!Number.isFinite(line))return
      list.push({kind,line,price,label,side,book:snapshot.book,updated,expires:updated+90000,
        key:['nba',snapshot.book,kind,line,side].join('|'),snapshot_id:snapshot.id})
    }
    add('h2h',0,snapshot['moneyline_'+suffix],team)
    const spread=snapshot['spread_'+suffix]
    add('spreads',spread,snapshot['spread_'+suffix+'_price'],team+' '+(spread>0?'+':'')+spread)
    add('totals',snapshot.total,side?snapshot.under_price:snapshot.over_price,(side?'Under ':'Over ')+snapshot.total)
  }
  return list
}

// Convert committed worker rows to the existing event format. Stable event aliases
// keep tickets placed before migration and reschedules attached to the same game.
export function consumeNBA({one,all,run,put,event}){
  const changed=all('SELECT g.* FROM nba_changes c JOIN nba_games g USING(game_id)')
  for(const r of changed){
    const codes=[r.away_tricode,r.home_tricode]
    const fallback='nba-'+r.game_date_ct+'-'+codes.join('-')
    const previous=one("SELECT id FROM events WHERE json_extract(data,'$.external')=?",r.game_id)
    let old=event(previous?.id||fallback)
    if(old?.external&&old.external!==r.game_id)old=null
    const id=old?.id||'nba-id-'+r.game_id
    const start=Date.parse(r.tipoff_utc)
    const snapshot=r.odds_at&&one('SELECT * FROM nba_odds_snapshots WHERE game_id=? AND captured_at=?',r.game_id,r.odds_at)
    const offers=markets(r,snapshot)
    const others=(old?.markets||[]).filter(m=>m.provider==='odds-api'&&!offers.some(o=>o.kind===m.kind))
    const box=JSON.parse(r.box_score||'null')
    const players=box?['awayTeam','homeTeam'].flatMap(side=>(box[side]?.players||[]).map(p=>({
      name:p.name||[p.firstName,p.familyName].join(' '),played:[true,1,'1'].includes(p.played),
      points:p.statistics?.points
    }))):[]
    put({id,external:r.game_id,league:'NBA',teamIds:[r.away_id,r.home_id],teams:[r.away_team,r.home_team],codes,start,
      source:'NBA.com',nba:true,checked:Date.parse(r.last_synced_at),boxFinal:!!r.box_final,players,
      score:r.status==='scheduled'?null:[r.away_score,r.home_score],period:r.period,clock:r.game_clock,
      status:r.hold||(r.status==='scheduled'?'upcoming':r.status),
      markets:r.hold||r.status!=='scheduled'?[]:[...offers,...others],
      lock:others.length?Math.min(start,old.lock||start):start})
  }
  if(changed.length){
    run('DELETE FROM nba_changes')
    run('UPDATE nba_revision SET rev=rev+1')
  }
}

// Executed while holding the same BEGIN IMMEDIATE lock as the coin debit.
export function validateNBA(one,e,pick,t){
  const r=one('SELECT * FROM nba_games WHERE game_id=?',e.external||'')
  check(r&&e.nba&&r.status==='scheduled'&&!r.hold&&Date.parse(r.tipoff_utc)>t&&
    r.away_tricode===e.codes[0]&&r.home_tricode===e.codes[1]&&
    r.game_date_ct===day(t)&&Date.parse(r.last_synced_at)>t-90000,'NBA event locked or feed stale')
  if(pick.provider!=='odds-api'){
    const snapshot=one('SELECT * FROM nba_odds_snapshots WHERE game_id=? AND captured_at=?',r.game_id,r.odds_at)
    check(markets(r,snapshot).some(m=>m.key===pick.key&&m.price===pick.price&&m.snapshot_id===pick.snapshot_id&&m.expires>t),
      'NBA quote changed. Reselect your pick.')
  }
}

export function nbaToday(s,t,date=day(t)){
  const games=s.all(`SELECT ${columns} FROM nba_games WHERE game_date_ct=? ORDER BY tipoff_utc,game_id`,date)
  return {date,games}
}

export function nbaRoutes(s,clock){
  const clients=new Set()
  const revision=()=>s.one('SELECT rev FROM nba_revision').rev
  let last=revision(),heartbeat=Date.now()
  function sync(){
    // Python commits the score and durable notification together. Projection,
    // grading, payouts and acknowledgement then share one rollback boundary.
    if(s.one('SELECT 1 FROM nba_changes LIMIT 1'))s.tx(()=>s.advance(clock()))
    const next=revision()
    const ping=Date.now()-heartbeat>=15000
    if(next===last&&!ping)return
    const data=next===last?': heartbeat\n\n':'event: update\ndata: '+JSON.stringify({
      revision:next, ...nbaToday(s,clock())
    })+'\n\n'
    last=next
    if(ping)heartbeat=Date.now()
    for(const res of clients)if(!res.write(data))res.destroy()
  }
  const timer=setInterval(()=>{
    try{sync()}catch(err){console.error('NBA changes pending retry:',err.message)}
  },350)
  timer.unref()
  function handle(url,res,send){
    const path=url.pathname
    const today=day(clock())
    if(path==='/api/nba/stream'){
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'})
      res.write('retry: 3000\nevent: update\ndata: '+JSON.stringify({revision:revision(),...nbaToday(s,clock())})+'\n\n')
      clients.add(res)
      res.on('close',()=>clients.delete(res))
      return
    }
    if(path==='/api/nba/today')return send(nbaToday(s,clock()))
    if(path==='/api/nba/upcoming'){
      const from=url.searchParams.get('from')??today
      check(/^\d{4}-\d{2}-\d{2}$/.test(from)&&Number.isFinite(Date.parse(from))&&
        new Date(from).toISOString().slice(0,10)===from,'Invalid CT date')
      const dates={}
      for(const g of s.all(`SELECT ${columns} FROM nba_games WHERE game_date_ct>=? AND game_date_ct<='2027-06-30'
          ORDER BY game_date_ct,tipoff_utc,game_id`,from)){
        ;(dates[g.game_date_ct]??=[]).push(g)
      }
      return send({from,dates})
    }
    const id=path.match(/^\/api\/nba\/games\/(\d{10})$/)?.[1]
    const r=id&&s.one('SELECT * FROM nba_games WHERE game_id=?',id)
    if(!r){res.statusCode=404;return send({error:'NBA game not found'})}
    return send({...r,box_score:JSON.parse(r.box_score||'null')})
  }
  return {handle,close(){clearInterval(timer);for(const res of clients)res.end()}}
}
