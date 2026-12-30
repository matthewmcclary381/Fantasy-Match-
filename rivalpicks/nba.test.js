import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {open} from './store.js'
import {app,view} from './server.js'
import {midnight,uid} from './rules.js'

const date='2026-12-30', t=midnight(date)+3600000
const iso=n=>new Date(n).toISOString()
const first='0022600998',second='0022600999'
const feed={health:{},requestDate(){}}

function fixture(ctx){
  const s=open(':memory:')
  ctx.after(()=>s.db.close())
  const people=Array.from({length:4},(_,i)=>({id:uid(),name:'Tester'+i}))
  for(const u of people){
    s.run('INSERT INTO users VALUES(?,?,?,0)',u.id,u.name,'hash')
    s.cash(u.id,'','Demo',10000,t-86400000)
  }
  s.advance(t-86400000)
  const id=s.one('SELECT id FROM games WHERE cap=4').id
  for(const u of people)s.action(u,{action:'join',game:id},t-86400000)
  function quote(gid,price,stamp=t){
    s.run('INSERT INTO nba_odds_snapshots(id,game_id,moneyline_home,moneyline_away,book,captured_at) VALUES(?,?,?,?,?,?)',
      uid(),gid,1.5,price,'Example',iso(stamp))
    s.run('UPDATE nba_games SET odds_at=?,last_synced_at=? WHERE game_id=?',iso(stamp),iso(stamp),gid)
  }
  for(const [i,gid] of [first,second].entries()){
    s.run(`INSERT INTO nba_games(game_id,game_date_ct,tipoff_utc,tipoff_ct,home_team,away_team,home_tricode,
     away_tricode,home_id,away_id,status,season_type,last_synced_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,'scheduled','regular',?)`,gid,date,iso(t+60000),date+'T01:01:00-06:00',
      'Home','Away',i?'LAL':'BOS',i?'GSW':'CHI','home'+i,'away'+i,iso(t))
    quote(gid,i?2:2.5)
  }
  s.tx(()=>s.advance(t))
  const user=people[0]
  const legs=s.events(date).map(e=>({event:e.id,key:e.markets[0].key,price:e.markets[0].price}))
  const place=(count=1,at=t)=>s.tx(()=>s.action(user,{action:'bet',id:uid(),game:id,stake:20,legs:legs.slice(0,count)},at))
  const final=gid=>s.run("UPDATE nba_games SET status='final',away_score=115,home_score=101 WHERE game_id=?",gid)
  return {s,quote,place,final,user,id,coins:()=>s.member(id,user.id).coins}
}

test('NBA straight and parlay use locked prices and retry atomically after failed payout',ctx=>{
  const {s,place,coins,final,quote,id}=fixture(ctx)
  place()
  place(2)
  assert.equal(coins(),6000)
  quote(first,1.4,t+1)
  assert.throws(()=>place(1,t+2),/changed/)
  const leg=JSON.parse(s.one('SELECT legs FROM bets WHERE g=?',id).legs)[0]
  assert.equal(leg.game_id,first)
  assert.equal(leg.price,2.5)
  assert.equal(s.one('SELECT moneyline_away FROM nba_odds_snapshots WHERE id=?',leg.snapshot_id).moneyline_away,2.5)
  final(first)
  s.db.exec("CREATE TRIGGER fail_credit BEFORE UPDATE OF coins ON entries BEGIN SELECT RAISE(ABORT,'interrupted'); END")
  assert.throws(()=>s.tx(()=>s.advance(t+120000)),/interrupted/)
  assert.equal(coins(),6000)
  assert(s.one('SELECT * FROM nba_changes WHERE game_id=?',first))
  assert.equal(s.all("SELECT * FROM bets WHERE status='pending' AND g=?",id).length,2)
  s.db.exec('DROP TRIGGER fail_credit')
  s.tx(()=>s.advance(t+120000))
  assert.equal(coins(),11000)
  assert.equal(s.all("SELECT * FROM bets WHERE status='pending' AND g=?",id).length,1)
  final(second)
  s.tx(()=>s.advance(t+150000))
  assert.equal(coins(),21000)
  assert.throws(()=>s.run('UPDATE nba_games SET away_score=5'),/immutable/)
  s.run('UPDATE nba_games SET period=4')
  s.tx(()=>s.advance(t+180000))
  assert.equal(coins(),21000)
  assert.equal(s.all("SELECT * FROM audit WHERE action='settled' AND ref IN (SELECT id FROM bets WHERE g=?)",id).length,2)
})
test('reject NBA picks at tipoff, earlier live status, cancelled, stale and final',ctx=>{
  const {s,place,coins,final}=fixture(ctx)
  assert.throws(()=>place(1,t+60000),/locked/)
  s.run("UPDATE nba_games SET status='live'")
  assert.throws(()=>place(),/locked/)
  s.run("UPDATE nba_games SET status='scheduled',hold='cancelled'")
  assert.throws(()=>place(),/locked/)
  s.run('UPDATE nba_games SET hold=NULL,last_synced_at=?',iso(t-120000))
  assert.throws(()=>place(),/stale/)
  final(first)
  assert.throws(()=>place(),/locked/)
  assert.equal(coins(),10000)
})
test('REST dates, details and SSE update after a queued final with no browser polling',async ctx=>{
  const {s,place,final,user,id}=fixture(ctx)
  place()
  const srv=app(s,feed,()=>t).listen(0,'127.0.0.1')
  await once(srv,'listening')
  const url='http://127.0.0.1:'+srv.address().port+'/api/nba/'
  const ctrl=new AbortController()
  const timeout=setTimeout(()=>ctrl.abort(),5000)
  try{
    const json=async path=>(await fetch(url+path)).json()
    assert.equal((await json('today')).games.length,2)
    assert.equal((await json('upcoming?from='+date)).dates[date].length,2)
    assert.equal((await fetch(url+'upcoming?from=2027-02-30')).status,400)
    assert.equal((await fetch(url+'games/0000000000')).status,404)
    s.run("UPDATE nba_games SET box_score=? WHERE game_id=?",JSON.stringify({period:4}),first)
    assert.equal((await json('games/'+first)).box_score.period,4)
    const stream=await fetch(url+'stream',{signal:ctrl.signal})
    assert.match(stream.headers.get('content-type'),/event-stream/)
    const reader=stream.body.pipeThrough(new TextDecoderStream()).getReader()
    assert.match((await reader.read()).value,/event: update/)
    final(first)
    assert.match((await reader.read()).value,/event: update/)
    const state=view(s,feed,user.id,date,id,t)
    assert.equal(state.games.find(g=>g.id===id).mine.coins,13000)
    assert.equal(state.bets[0].status,'won')
    assert.equal(state.nba.games.find(g=>g.game_id===first).status,'final')
  }finally{
    clearTimeout(timeout)
    ctrl.abort()
    srv.closeAllConnections()
    srv.close()
    await once(srv,'close')
  }
})
