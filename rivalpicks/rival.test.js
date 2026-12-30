import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {open} from './store.js'
import {app,view} from './server.js'
import {connect,nbaRow,prices,scoreboard} from './feeds.js'
import {uid,day,midnight,grade,settle,shift} from './rules.js'
const start=midnight('2026-12-30'),end=midnight('2026-12-31')
function setup(){
 const s=open(':memory:')
 const users=Array.from({length:9},(_,i)=>({id:uid(),name:'test'+i}))
 for(const p of users){
   s.run('INSERT INTO users VALUES(?,?,?,?)',p.id,p.name,'test',0)
   s.cash(p.id,'','Demo credit',10000,start)
 }
 const act=(i,a,t=start)=>s.tx(()=>{s.advance(t);const r=s.action(users[i],a,t);s.advance(t);return r})
 s.advance(start)
 const id=s.one('SELECT id FROM games WHERE cap=4').id
 return {s,users,act,id}
}
test('Chicago calendar handles spring and autumn',()=>{
 for(const [d,h] of [['2026-03-08',23],['2026-11-01',25],['2026-12-30',24]]){
   assert.equal(midnight(shift(d,1))-midnight(d),h*3600000)
   assert.equal(day(midnight(d)),d)
   assert.equal(day(midnight(d)-1),shift(d,-1))
 }
})
test('public matching, seat limits, late joins, wallet, separate Games and cancellation refund',()=>{
 const {s,id,users,act}=setup()
 for(let i=0;i<4;i++)assert.equal(act(i,{action:'quick',cap:4}),id)
 const u=users[0].id
 assert.throws(()=>act(5,{action:'join',game:id}),/full/)
 const other=act(0,{action:'quick',cap:5})
 assert.equal(s.balance(u),8000)
 assert.throws(()=>act(0,{action:'join',game:other}),/Already/)
 s.advance(end)
 assert.equal(s.game(id).status,'active')
 assert.equal(s.game(other).status,'cancelled')
 assert.equal(s.balance(u),9000)
 assert.equal(s.member(id,u).coins,10000)
 assert.throws(()=>act(6,{action:'join',game:id},end),/closed/)
})
test('private codes, chat, requests and invitations respect membership',()=>{
 const {s,act,users}=setup()
 act(0,{action:'friend',body:'test1'})
 act(1,{action:'friend',body:'test0'})
 const id=act(0,{action:'create',name:'Rivals',cap:8})
 const {code}=s.game(id)
 assert.throws(()=>act(1,{action:'join',game:id}),/invitation/)
 assert.throws(()=>act(1,{action:'chat',game:id,body:'hi'}))
 const state=i=>view(s,{health:{}},users[i].id,day(start),id,start)
 assert(!JSON.stringify(state(2)).includes(code))
 assert(!JSON.stringify(state(1)).includes(code))
 act(0,{action:'invite',game:id,to:users[1].id})
 assert(state(1).notes.some(n=>n.body.includes(code)))
 act(1,{action:'join',code})
 act(1,{action:'chat',game:id,body:'Hey!'})
 assert.equal(state(0).chat[0].body,'Hey!')
 assert.deepEqual(state(2).chat,[])
})
test('take +150, reject duplicates and overdrafts, settle once after midnight to 130 coins',()=>{
 const {s,id,users,act}=setup()
 for(let i=0;i<4;i++)act(i,{action:'join',game:id})
 const event={id:'one',teams:['A','B'],start:end+3600000,checked:end,status:'upcoming',source:'test',markets:[{key:'a',kind:'h2h',side:0,price:2.5,expires:end+10000}]}
 s.put(event)
 const bet={action:'bet',game:id,id:uid(),stake:20,legs:[{event:event.id,key:'a',price:2.5}]}
 const u=users[0].id
 assert.throws(()=>act(0,bet,start),/active/)
 assert.throws(()=>act(0,{...bet,legs:[{...bet.legs[0],price:10}]},end),/changed/)
 act(0,bet,end)
 assert.throws(()=>act(0,bet,end),/Duplicate/)
 assert.throws(()=>act(0,{...bet,id:uid(),stake:81},end),/stake/)
 assert.throws(()=>act(0,{...bet,id:uid()},end+11000),/expired/)
 assert.equal(s.member(id,u).coins,8000)
 event.markets[0].price=1.1
 s.put(event)
 s.advance(end+86400000)
 assert.equal(s.game(id).status,'awaiting')
 s.put({...event,score:[101,100],status:'final'})
 s.advance(end+86400001);s.advance(end+86400002)
 assert.equal(s.member(id,u).coins,13000)
 assert.equal(s.balance(u),13000)
 assert.equal(s.game(id).status,'completed')
 assert.equal(s.one("select count(*) n from audit where action='settled'").n,1)
})
test('three-way tied winners split all 4000 cents including remainder',()=>{
 const {s,act,id}=setup()
 for(let i=0;i<4;i++)act(i,{action:'join',game:id})
 s.advance(end)
 s.run('UPDATE entries SET coins=9000 WHERE rowid=1')
 s.advance(end+86400000)
 assert.deepEqual(s.all('SELECT prize FROM entries WHERE g=? ORDER BY prize',id).map(e=>e.prize),[0,1333,1333,1334])
 const rematch=act(0,{action:'rematch',game:id},end+86400000)
 assert.equal(s.game(rematch).type,'private')
 assert.equal(s.one('SELECT count(*) n FROM notes WHERE g=?',rematch).n,3)
})
test('feed import joins only fresh prices to verified matchups and keeps secrets out of responses',async()=>{
 const s=open(':memory:'),now=Date.now(),stamp=new Date(now+7200000).toISOString()
 const raw={gameId:'0099999999',gameDateTimeUTC:stamp,gameStatus:1,gameStatusText:'Scheduled',awayTeam:{teamTricode:'CHI'},homeTeam:{teamTricode:'BOS'}}
 const read=async url=>{
   if(url.includes('scheduleLeague'))return {leagueSchedule:{gameDates:[{games:[raw]}]}}
   if(url.includes('todaysScoreboard'))return {scoreboard:{games:[]}}
   if(url.includes('api.the-odds-api.com')){
     assert(url.includes('privateKey'))
     const row={away_team:'Chicago Bulls',home_team:'Boston Celtics',commence_time:stamp,bookmakers:[{key:'book',title:'Book',last_update:new Date(now).toISOString(),markets:[{key:'h2h',outcomes:[{name:'Chicago Bulls',price:2.3}]}]}]}
     return [row,{...row,away_team:'Incorrect team'}]
   }
   return {events:[]}
 }
 const f=connect(s,read,{ODDS_API_KEY:'privateKey'})
 await f.refresh()
 const state=view(s,f,'',day(Date.parse(stamp)),'',now)
 const e=state.slate.find(e=>e.external===raw.gameId)
 assert.equal(e.markets.length,1)
 assert.equal(e.markets[0].price,2.3)
 assert(!JSON.stringify(state).includes('privateKey'))
 assert.equal(view(s,f,'',day(Date.parse(stamp)),'',now+700000).slate.find(e=>e.id===s.event(e.id).id&&e.external===raw.gameId).markets.length,0)
})
test('market grading, cancelled legs, draw and DNP, pending stats and parlay repricing',()=>{
 const e={start,status:'final',score:[100,104]}
 const g=(kind,side,line,extra={})=>grade({date:day(start),kind,side,line,...extra},e)
 assert.equal(g('spreads',0,4),'pushed')
 assert.equal(g('totals',1,203),'lost')
 assert.equal(g('team_totals',0,99,{subject:0}),'won')
 assert.equal(g('player_points',1,10,{subject:'Joe'}),'pending')
 Object.assign(e,{players:[{name:'Joe',played:false}],boxFinal:true})
 assert.equal(g('player_points',1,10,{subject:'Joe'}),'voided')
 e.score=[1,1]
 assert.equal(g('h2h',2),'won')
 assert.equal(g('h2h',1,0,{three:true}),'lost')
 assert.equal(g('h2h',0),'pushed')
 for(const state of ['postponed','cancelled']){e.status=state;assert.equal(g('totals',1,10),'voided')}
 const slip=(...results)=>settle(20,results.map(result=>({result,price:2})))
 assert.equal(slip('pending','lost'),null)
 assert.equal(slip('won','pushed','voided','won').paid,80)
 assert.equal(slip('voided').paid,20)
 assert.equal(slip('pushed').status,'pushed')
 assert.equal(slip('won','lost').paid,0)
})
test('NBA and ESPN final status validation and stale price filtering',()=>{
 const raw={gameId:'0022600001',gameTimeUTC:new Date(start).toISOString(),gameStatus:3,gameStatusText:'Final/OT',awayTeam:{teamTricode:'CHI',score:110},homeTeam:{teamTricode:'BOS',score:112}}
 const e=nbaRow(raw)
 assert.equal(e.status,'final')
 assert.notEqual(nbaRow({...raw,gameStatusText:'Delayed'}).status,'final')
 assert.notEqual(nbaRow({...raw,homeTeam:{teamTricode:'BOS',score:110}}).status,'final')
 const row={bookmakers:[{key:'test',last_update:new Date(start).toISOString(),markets:[{key:'h2h',outcomes:[{name:'Chicago Bulls',price:2.5}]}]}]}
 assert.equal(prices(e,row,start)[0].side,0)
 assert.deepEqual(prices(e,row,start+660000),[])
 const base={id:'12',date:new Date(start).toISOString(),status:{type:{state:'post',completed:true}},competitions:[{competitors:['away','home'].map((homeAway,i)=>({homeAway,team:{displayName:homeAway},score:String(i)}))}]}
 assert.equal(scoreboard('NHL',base).status,'final')
 base.status.type.completed=false
 assert.notEqual(scoreboard('NHL',base).status,'final')
})
test('end-to-end HTTP signup, auth, practice, bet, finish, history, logout and login',async t=>{
 const s=open(':memory:'),f=connect(s,async()=>{throw Error('offline')},{})
 const srv=app(s,f,()=>start+1000).listen(0,'127.0.0.1')
 await once(srv,'listening')
 t.after(()=>{srv.close();s.db.close()})
 const base='http://127.0.0.1:'+srv.address().port
 let cookie=''
 async function request(url,body){
   const r=await fetch(base+url,{headers:{'content-type':'application/json',cookie},...(body?{method:'POST',body:JSON.stringify(body)}:{})})
   if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
   const data=await r.json()
   assert.equal(r.status,200,JSON.stringify(data).slice(0,100))
   return data
 }
 const post=a=>request('/api',a)
 const creds={name:'Rookie',password:'testing123'}
 for(const file of ['/','/app.js','/style.css','/hero.webp','/logo.svg'])assert.equal((await fetch(base+file)).status,200)
 await post({action:'register',...creds})
 const state=await request('/api/state')
 assert.equal(state.me.balance,10000)
 assert.equal(state.slate.length,6)
 assert(state.slate.every(e=>!e.score&&!e.markets.length))
 const {id}=await post({action:'practice'})
 const room=()=>request('/api/state?game='+id)
 const arena=await room()
 assert.equal(arena.slate.length,4)
 await post({action:'bet',game:id,stake:20,id:uid(),legs:arena.slate.slice(0,2).map(e=>({event:e.id,key:'h2h0',price:2.5}))})
 assert.equal((await room()).bets[0].status,'pending')
 await post({action:'finish',game:id})
 const outcome=await room()
 assert.equal(outcome.games.find(g=>g.id===id).status,'completed')
 assert.equal(outcome.me.balance,10000)
 assert.equal(outcome.history.length,0)
 await post({action:'logout'})
 assert(!(await room()).me)
 await post({action:'login',...creds})
 assert.equal((await room()).bets.length,1)
})
