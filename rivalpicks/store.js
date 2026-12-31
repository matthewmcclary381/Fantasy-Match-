import {runExhibitions} from './bots.js'
import {migrateNBA,consumeNBA,validateNBA} from './nba.js'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, randomInt } from 'node:crypto'
import { check, uid, day, shift, midnight, product, money, practice, grade, settle } from './rules.js'

export function open(path='rival.sqlite'){
  if(/^postgres(ql)?:/.test(path))throw Error('RivalPicks Node requires a SQLite file path. Use PostgreSQL only with the standalone NBA importer.')
  const db=new DatabaseSync(path)
  const all=(sql,...args)=>db.prepare(sql).all(...args)
  const one=(sql,...args)=>db.prepare(sql).get(...args)
  const run=(sql,...args)=>db.prepare(sql).run(...args)
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,hash TEXT,avatar INTEGER);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,u TEXT REFERENCES users,expires INTEGER);
    CREATE TABLE IF NOT EXISTS games(id TEXT PRIMARY KEY,name TEXT,cap INTEGER,date TEXT,type TEXT,code TEXT UNIQUE,status TEXT,owner TEXT);
    CREATE TABLE IF NOT EXISTS entries(g TEXT REFERENCES games,u TEXT REFERENCES users,coins INTEGER CHECK(coins>=0),prize INTEGER DEFAULT 0,PRIMARY KEY(g,u));
    CREATE TABLE IF NOT EXISTS wallet(id INTEGER PRIMARY KEY,u TEXT REFERENCES users,g TEXT,reason TEXT,cents INTEGER,at INTEGER, UNIQUE(u,g,reason));
    CREATE TABLE IF NOT EXISTS bets(id TEXT PRIMARY KEY,g TEXT,u TEXT,stake INTEGER,legs TEXT,status TEXT,paid INTEGER,at INTEGER,FOREIGN KEY(g,u) REFERENCES entries);
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,at INTEGER,ref TEXT,action TEXT,detail TEXT);
    CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,date TEXT,data TEXT);
    CREATE TABLE IF NOT EXISTS friends(a TEXT,b TEXT,status TEXT,PRIMARY KEY(a,b));
    CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY,g TEXT,u TEXT,body TEXT,at INTEGER);
    CREATE TABLE IF NOT EXISTS bot_activity(g TEXT REFERENCES games,ref TEXT,PRIMARY KEY(g,ref));
    CREATE INDEX IF NOT EXISTS chat_game ON chat(g,id);
    CREATE INDEX IF NOT EXISTS tickets_game ON bets(g,u);
    CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY,u TEXT,body TEXT,g TEXT,at INTEGER,seen INTEGER DEFAULT 0);
    CREATE INDEX IF NOT EXISTS eventdate ON events(date);
    CREATE INDEX IF NOT EXISTS external ON events(json_extract(data,'$.external'));
    CREATE INDEX IF NOT EXISTS pending ON bets(status);
    CREATE INDEX IF NOT EXISTS gamesday ON games(date,status);
    CREATE INDEX IF NOT EXISTS mybets ON bets(u);
  `)
  migrateNBA(db)
  function tx(fn){
    db.exec('BEGIN IMMEDIATE')
    try{const out=fn();db.exec('COMMIT');return out}
    catch(e){db.exec('ROLLBACK');throw e}
  }
  const audit=(t,ref,action,data)=>run('INSERT INTO audit VALUES(NULL,?,?,?,?)',t,ref,action,JSON.stringify(data))
  const event=id=>JSON.parse(one('SELECT data FROM events WHERE id=?',id)?.data||'null')
  const put=e=>run('INSERT OR REPLACE INTO events VALUES(?,?,?)',e.id,day(e.start),JSON.stringify(e))
  const events=d=>{
    const rows=all('SELECT data FROM events WHERE date=?',d).map(x=>JSON.parse(x.data))
    // Only use the legacy calendar as a labeled, read-only fallback before seeding.
    const imported=one('SELECT 1 FROM nba_games WHERE game_date_ct<=? LIMIT 1',d)
    return rows.filter(e=>e.league!=='NBA'||e.nba||!imported).map(e=>
      e.league==='NBA'&&!e.nba?{...e,markets:[]}:e)
  }
  const balance=u=>one('SELECT coalesce(sum(cents),0) n FROM wallet WHERE u=?',u).n
  const cash=(u,g,reason,cents,t)=>run('INSERT INTO wallet VALUES(NULL,?,?,?,?,?)',u,g,reason,cents,t)
  const game=id=>one('SELECT * FROM games WHERE id=?',id)
  const member=(g,u)=>one('SELECT * FROM entries WHERE g=? AND u=?',g,u)
  const note=(u,body,g,t)=>run('INSERT INTO notes VALUES(NULL,?,?,?,?,0)',u,body,g,t)
  const peers=u=>all("SELECT CASE WHEN a=? THEN b ELSE a END id FROM friends WHERE (a=? OR b=?) AND status='friends'",u,u,u).map(r=>r.id)
  function create(name,cap,date,type,owner=null){
    check(Number.isInteger(cap)&&cap>=4&&cap<=8,'Choose 4 to 8 players')
    check(typeof name==='string'&&name.trim().length>=3&&name.length<=40,'Use 3–40 characters for the Game name')
    const id=uid()
    run('INSERT INTO games VALUES(?,?,?,?,?,?,?,?)',id,name.trim(),cap,date,type,type==='private'?randomBytes(6).toString('hex').toUpperCase():null,['practice','exhibition'].includes(type)?'active':'open',owner)
    return game(id)
  }
  function join(g,user,t,code){
    check(g&&g.status==='open'&&t<midnight(g.date),'This Game is closed')
    check(g.type==='public'||g.code===code,'Invalid invitation code')
    check(!member(g.id,user.id),'Already joined')
    check(one('SELECT count(*) n FROM entries WHERE g=?',g.id).n<g.cap,'Game is full')
    check(balance(user.id)>=1000,'Insufficient demo cash')
    cash(user.id,g.id,'Entry',-1000,t)
    run('INSERT INTO entries(g,u,coins) VALUES(?,?,10000)',g.id,user.id)
    audit(t,g.id,'joined',user.id)
    for(const friend of peers(user.id)){
      if(g.type==='public'||g.owner===user.id||member(g.id,friend))
        note(friend,user.name+(g.owner===user.id?' created ':' joined ')+g.name,g.id,t)
      else note(friend,user.name+' joined a private Game',null,t)
    }
    return g.id
  }
  function place(g,user,t,{stake,id,legs}){
    const entry=g&&member(g.id,user.id)
    check(entry&&g.status==='active'&&day(t)===g.date,'Choose an active Game')
    check(typeof id==='string'&&/^[a-f0-9-]{16,50}$/.test(id)&&!one('SELECT 1 FROM bets WHERE id=?',id),'Duplicate or invalid ticket')
    check(Number.isFinite(stake)&&stake>=0.01&&stake<=entry.coins/100&&money(stake)===stake,'Check stake and available coins')
    check(Array.isArray(legs)&&legs.length>=1&&legs.length<=8&&new Set(legs.map(l=>l.event)).size===legs.length,'Select 1–8 different events')
    consumeNBA({one,all,run,put,event})
    const locked=legs.map(l=>{
      const e=event(l.event)
      check(e&&day(e.start)===g.date&&e.status==='upcoming'&&e.start>t&&(!e.lock||e.lock>t)&&
        (e.practice?e.practice===g.id:g.type!=='practice'&&e.checked>t-900000),'Event locked or ineligible')
      const pick=e.markets.find(m=>m.key===l.key)
      check(pick&&pick.price===l.price&&(e.practice||pick.expires>t),'Line changed or expired. Reselect your pick.')
      if(e.league==='NBA')validateNBA(one,e,pick,t)
      return {...pick,teamIds:e.nba?e.teamIds:undefined,game_id:e.league==='NBA'?e.external:undefined,accepted_at:t,event:e.id,date:g.date,match:e.teams.join(' at '),source:e.source,result:'pending'}
    })
    check(Number.isSafeInteger(Math.round(stake*100)*Math.ceil(product(locked))+entry.coins)&&stake*product(locked)<=1e10,'Return too large')
    run('INSERT INTO bets VALUES(?,?,?,?,?,?,?,?)',id,g.id,user.id,Math.round(stake*100),JSON.stringify(locked),'pending',0,t)
    run('UPDATE entries SET coins=coins-? WHERE g=? AND u=?',Math.round(stake*100),g.id,user.id)
    audit(t,id,'locked',{stake,locked})
  }
  function tick(t){
    const today=day(t),tomorrow=shift(today,1)
    for(let cap=4;cap<=8;cap++){
      if(!one("SELECT id FROM games WHERE date=? AND type='public' AND cap=? AND (SELECT count(*) FROM entries WHERE g=games.id)<cap",tomorrow,cap))
        create(['Fast Break','The Clubhouse','Prime Time','Overtime','All-Star Arena'][cap-4],cap,tomorrow,'public')
    }
    for(const g of all("SELECT * FROM games WHERE status='open' AND date<=?",today)){
      const entries=all('SELECT * FROM entries WHERE g=?',g.id)
      const status=entries.length>=4?'active':'cancelled'
      if(status==='cancelled')for(const e of entries)cash(e.u,g.id,'Refund',1000,t)
      run('UPDATE games SET status=? WHERE id=?',status,g.id)
      audit(t,g.id,status,entries.length)
    }
    run("UPDATE games SET status='awaiting' WHERE date<? AND status='active'",today)
    for(const b of all("SELECT * FROM bets WHERE status='pending'")){
      const legs=JSON.parse(b.legs)
      for(const l of legs){
        if(l.result!=='pending')continue
        const e=event(l.event)
        l.result=grade(l,e)
        if(l.result!=='pending')audit(t,b.id,'graded',{event:l.event,result:l.result,source:e.source,score:e.score,status:e.status,player:l.kind==='player_points'?e.players:null})
      }
      const result=settle(b.stake/100,legs)
      if(!result){
        if(JSON.stringify(legs)!==b.legs)run('UPDATE bets SET legs=? WHERE id=?',JSON.stringify(legs),b.id)
        continue
      }
      const paid=Math.round(result.paid*100)
      run('UPDATE bets SET legs=?,status=?,paid=? WHERE id=?',JSON.stringify(legs),result.status,paid,b.id)
      run('UPDATE entries SET coins=coins+? WHERE g=? AND u=?',paid,b.g,b.u)
      audit(t,b.id,'settled',result)
    }
    for(const g of all("SELECT * FROM games WHERE status='awaiting' AND NOT EXISTS(SELECT 1 FROM bets WHERE g=games.id AND status='pending')")){
      const entries=all('SELECT * FROM entries WHERE g=? ORDER BY coins DESC,u',g.id)
      const winners=entries.filter(e=>e.coins===entries[0].coins)
      winners.forEach((e,i)=>{
        const pot=g.type==='exhibition'?0:entries.length*1000
        const prize=Math.floor(pot/winners.length)+Number(i<pot%winners.length)
        run('UPDATE entries SET prize=? WHERE u=? AND g=?',prize,e.u,g.id)
        if(!['practice','exhibition'].includes(g.type))cash(e.u,g.id,'Winnings',prize,t)
      })
      run("UPDATE games SET status='completed' WHERE id=?",g.id)
      audit(t,g.id,'completed',winners.map(e=>e.u))
    }
  }
  function action(user,a,t){
    check(user,'Log in first')
    const u=user.id,today=day(t),tomorrow=shift(today,1)
    const code=String(a.code||'').trim().toUpperCase()
    const g=code?one('SELECT * FROM games WHERE code=?',code):game(String(a.game||''))
    const body=String(a.body||'').trim()
    switch(a.action){
      case 'rematch':{
        check(g&&!['practice','exhibition'].includes(g.type)&&g.status==='completed'&&member(g.id,u),'Choose a completed daily Game')
        const room=create(g.name.slice(0,30)+' • Rematch',g.cap,tomorrow,'private',u)
        join(room,user,t,room.code)
        for(const p of all('SELECT u FROM entries WHERE g=? AND u<>?',g.id,u)){
          note(p.u,user.name+' invited you to '+room.name+' • Invite code '+room.code,room.id,t)
        }
        return room.id
      }
      case 'exhibition':{
        check(g?.type==='exhibition'&&g.status==='active'&&g.date===today,'Choose a current exhibition')
        if(member(g.id,u))return g.id
        check(one('SELECT count(*) n FROM entries WHERE g=?',g.id).n<g.cap,'Game is full')
        run('INSERT INTO entries(g,u,coins) VALUES(?,?,10000)',g.id,u)
        audit(t,g.id,'joined',u)
        return g.id
      }
      case 'join':return join(g,user,t,code)
      case 'quick':{
        const target=one("SELECT games.*,count(entries.u) AS n FROM games LEFT JOIN entries ON entries.g=games.id WHERE date=? AND type='public' AND cap=? AND NOT EXISTS(SELECT 1 FROM entries WHERE g=games.id AND u=?) GROUP BY games.id HAVING count(entries.u)<cap ORDER BY n DESC,random() LIMIT 1",tomorrow,a.cap,u)
        return join(target||create('Daily Rivals',a.cap,tomorrow,'public'),user,t)
      }
      case 'create':{
        const room=create(a.name,a.cap,tomorrow,'private',u)
        return join(room,user,t,room.code)
      }
      case 'practice':{
        const current=one("SELECT id FROM games WHERE owner=? AND type='practice' AND status='active'",u)
        if(current)return current.id
        const room=create('Practice Arena',4,today,'practice',u)
        for(const e of practice(room.id,t))put(e)
        run('INSERT INTO entries(g,u,coins) VALUES(?,?,10000)',room.id,u)
        for(let i=0;i<3;i++){
          const bot='bot'+i
          run('INSERT OR IGNORE INTO users VALUES(?,?,NULL,?)',bot,['Nova Bot','Ace Bot','Rio Bot'][i],i+1)
          run('INSERT INTO entries(g,u,coins) VALUES(?,?,10000)',room.id,bot)
          place(room,{id:bot},t,{id:uid(),stake:10+i*5,legs:[{event:room.id+'-'+i,key:'h2h1',price:1.55}]})
        }
        return room.id
      }
      case 'finish':
        check(g?.type==='practice'&&g.owner===u&&g.status==='active')
        finishPractice(g.id)
        return g.id
      case 'bet':place(g,user,t,a);return g.id
      case 'chat':
        check(g&&member(g.id,u)&&body.length>0&&body.length<=350,'Chat is for Game members')
        run('INSERT INTO chat VALUES(NULL,?,?,?,?)',g.id,u,body,t);break
      case 'avatar':check(Number.isInteger(a.avatar)&&a.avatar>=0&&a.avatar<8)
        run('UPDATE users SET avatar=? WHERE id=?',a.avatar,u);break
      case 'friend':{
        const other=one('SELECT * FROM users WHERE name=? AND hash IS NOT NULL',body)
        check(other&&other.id!==u,'Player not found')
        const reverse=one('SELECT * FROM friends WHERE a=? AND b=?',other.id,u)
        check(!one('SELECT 1 FROM friends WHERE a=? AND b=?',u,other.id)&&reverse?.status!=='friends','Already added')
        if(reverse)run("UPDATE friends SET status='friends' WHERE a=? AND b=?",other.id,u)
        else run("INSERT INTO friends VALUES(?,?,'pending')",u,other.id)
        note(other.id,user.name+(reverse?' accepted your request':' sent a friend request'),null,t);break
      }
      case 'invite':
        check(g?.owner===u&&g.type==='private'&&g.status==='open'&&peers(u).includes(a.to),'Choose a friend')
        note(a.to,user.name+' invited you to '+g.name+' • Invite code '+g.code,g.id,t);break
      case 'seen':run('UPDATE notes SET seen=1 WHERE u=?',u);break
      default:check(false)
    }
  }
  function finishPractice(id){
    for(let i=0;i<4;i++){
      const e=event(id+'-'+i)
      if(!e)continue
      const a=[110,23,3,4][i],r=()=>randomInt(Math.max(0,a-7),a+7)
      const score=[r(),r()]
      if(score[0]===score[1])score[1]++
      put({...e,status:'final',score,players:[{name:'Alex Lane',points:randomInt(12,36),played:true}],boxFinal:true})
    }
    run("UPDATE games SET status='awaiting' WHERE id=?",id)
  }
  function advance(t){
    consumeNBA({one,all,run,put,event})
    for(const g of all("SELECT id FROM games WHERE type='practice' AND status='active' AND date<?",day(t)))finishPractice(g.id)
    tick(t)
    runExhibitions({one,all,run,create,events,event,place},t)
  }
  return {db,one,all,run,tx,advance,action,put,events,event,cash,balance,game,member}
}
