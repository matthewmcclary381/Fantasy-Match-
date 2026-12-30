import test from 'node:test'
import assert from 'node:assert/strict'
import {open} from './store.js'
import {view} from './server.js'
import {midnight,uid} from './rules.js'

const date='2026-12-30', now=midnight(date)+3600000
function setup(ctx){
  const s=open(':memory:')
  ctx.after(()=>s.db.close())
  const tick=t=>s.tx(()=>s.advance(t))
  const people=Array.from({length:4},(_,i)=>({id:uid(),name:'Human'+i}))
  for(const user of people){
    s.run('INSERT INTO users VALUES(?,?,?,0)',user.id,user.name,'test')
    s.cash(user.id,'','Demo',10000,now)
  }
  tick(now)
  const rooms=s.all("SELECT * FROM games WHERE type='exhibition'")
  const act=(user,action,t=now)=>s.tx(()=>s.action(user,{game:rooms[0].id,...action},t))
  const get=(p,t=now)=>view(s,{health:{}},p?.id||'',date,rooms[0].id,t)
  return {s,rooms,tick,people,act,get}
}
test('two same-day rooms, 10 bots, 3 human seats each, chat and no wallet impact',ctx=>{
  const {s,rooms,tick,people,act,get}=setup(ctx)
  const g=rooms[0].id
  assert.equal(rooms.length,2)
  assert.equal(s.one('SELECT count(*) n FROM users WHERE hash IS NULL').n,10)
  assert.equal(get().games.filter(g=>g.type==='exhibition'&&g.players.length===5).length,2)
  assert.equal(get().users.length,4)
  for(const p of people.slice(0,3)){
    assert.equal(act(p,{action:'exhibition'}),g)
    assert.equal(act(p,{action:'exhibition'}),g)
    assert.equal(s.member(g,p.id).coins,10000)
    assert.equal(s.balance(p.id),10000)
  }
  assert.throws(()=>act(people[3],{action:'exhibition'}),/full/)
  assert.throws(()=>act(people[3],{action:'chat',body:'hi'}))
  act(people[0],{action:'chat',body:'hi'})
  tick(now+11000)
  tick(now+11000)
  assert.equal(get(people[0]).chat.length,3)
  assert.match(get(people[0]).chat.at(-1).u,/^bot/)
  assert.deepEqual(get(people[3]).chat,[])
  assert.equal(s.all('SELECT * FROM bets').length,0)
  tick(now+86400000)
  assert.equal(s.game(g).status,'completed')
  assert.throws(()=>act(people[3],{action:'exhibition'},now+86400000))
  assert.deepEqual(get(people[0]).history,[])
  assert.equal(s.balance(people[0].id),10000)
})
test('bots stagger real tickets, including parlays, respect locks and settle exactly once',ctx=>{
  const {s,tick,act,people,rooms,get}=setup(ctx)
  const user=people[0]
  act(user,{action:'exhibition'})
  const events=['a','b'].map(id=>({id,league:'Test',source:'fixture',teams:['Away','Home'],
    start:now+90000,checked:now,status:'upcoming',markets:[{key:'away',kind:'h2h',side:0,
    label:'Away',price:2.5,expires:now+80000}]}))
  for(const e of events)s.put(e)
  for(let n=1;n<=6;n++){tick(now+n*10000);tick(now+n*10000)}
  const tickets=s.all('SELECT * FROM bets')
  assert.equal(new Set(tickets.map(b=>b.u)).size,10)
  assert.equal(tickets.filter(b=>JSON.parse(b.legs).length===2).length,2)
  const legs=[{event:'a',key:'away',price:2.5}]
  act(user,{action:'bet',id:uid(),legs,stake:20},now+65000)
  assert.equal(s.member(rooms[0].id,user.id).coins,8000)
  tick(now+300000)
  assert.equal(s.all('SELECT * FROM bets').length,11)
  assert.throws(()=>act(user,{action:'bet',id:uid(),legs,stake:5},now+300000),/locked/)
  for(const e of events)s.put({...e,status:'final',score:[95,90]})
  tick(now+400000);tick(now+410000)
  assert.equal(s.member(rooms[0].id,user.id).coins,13000)
  assert.equal(s.all("SELECT * FROM bets WHERE status='won'").length,11)
  assert.equal(s.all("SELECT * FROM audit WHERE action='settled'").length,11)
  assert.match(get(user).chat.at(-1).body,/settled won/)
  tick(now+86400000)
  assert.equal(s.all("SELECT * FROM wallet WHERE reason='Winnings'").length,0)
  assert.equal(get(user).history.length,0)
})
