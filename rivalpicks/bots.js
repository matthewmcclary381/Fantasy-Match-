import {day,uid} from './rules.js'

const names=['Nova','Ace','Rio','Scout','Blitz','Echo','Atlas','Jet','Luna','Dash']
const rooms=['Fast Break Club','Courtside Crew']
const sizes=[10,15,8,12,5]
const prompts=[
  'Moneyline or spread today? I’m looking at both.',
  'Who’s got a two-leg parlay?',
  'I’m watching the underdogs. Who’s your pick?',
  'How many coins are you keeping for the late games?',
  'Anyone else going for a straight pick first?'
]

// Runs under the same SQLite write lock as game advancement. Each action is
// recorded once, including across restarts or simultaneous browser refreshes.
export function runExhibitions(s,t){
  const {one,all,run,create,events,place}=s
  const date=day(t)
  const existing=all("SELECT * FROM games WHERE type='exhibition' AND date=? ORDER BY name",date)
  let board
  for(const [number,name] of rooms.entries()){
    const room=existing.find(r=>r.name===name)||create(name,8,date,'exhibition')
    if(room.status!=='active')continue
    const g=room.id
    if(!existing.some(r=>r.id===g)){
      for(let i=number*5;i<number*5+5;i++){
        run('INSERT OR IGNORE INTO users VALUES(?,?,NULL,?)','bot'+i,names[i]+' Bot',i%7+1)
        run('INSERT INTO entries(g,u,coins) VALUES(?,?,10000)',g,'bot'+i)
      }
    }
    const last=one("SELECT at FROM chat WHERE g=? AND u GLOB 'bot*' ORDER BY id DESC LIMIT 1",g)
    if(last&&last.at>t-10000)continue
    const said=id=>one('SELECT 1 FROM bot_activity WHERE g=? AND ref=?',g,id)
    function say(u,ref,body){
      run('INSERT INTO bot_activity VALUES(?,?)',g,ref)
      run('INSERT INTO chat VALUES(NULL,?,?,?,?)',g,u,body,t)
    }
    const human=one("SELECT id,u,at FROM chat WHERE g=? AND u NOT GLOB 'bot*' ORDER BY id DESC LIMIT 1",g)
    const bets=all("SELECT * FROM bets WHERE g=? AND u GLOB 'bot*' ORDER BY at,id",g)
    const next='bot'+(number*5+(human?.id||0)%5)
    if(human&&t-human.at>=4000&&t-human.at<120000&&!said('reply'+human.id)){
      const bet=bets.find(b=>b.u===next)
      const pick=bet&&JSON.parse(bet.legs)[0]
      say(next,'reply'+human.id,bet?.status==='pending'?
        'My ticket has '+pick.label+' for '+pick.match+'. What are you taking?':prompts[human.id%5])
      continue
    }
    const newcomer=one("SELECT u FROM entries WHERE g=? AND u NOT GLOB 'bot*' ORDER BY rowid DESC LIMIT 1",g)
    if(newcomer&&!said('welcome'+newcomer.u)){
      const member=one('SELECT name FROM users WHERE id=?',newcomer.u)
      say('bot'+(number*5+2),'welcome'+newcomer.u,'Welcome, '+member.name+'! '+prompts[(number+bets.length)%5])
      continue
    }
    const settled=bets.find(b=>b.status!=='pending'&&!said('result'+b.id))
    if(settled){
      say(settled.u,'result'+settled.id,JSON.parse(settled.legs).map(l=>l.label).join(' + ')+
        ' settled '+settled.status+'. Return: '+settled.paid/100+' coins.')
      continue
    }
    if(newcomer&&(!last||last.at<=t-90000)){
      let posted=false
      for(const ticket of bets.filter(b=>b.status==='pending')){
        const live=JSON.parse(ticket.legs).find(l=>l.result==='pending'&&s.event(l.event)?.status==='live')
        if(!live)continue
        const game=s.event(live.event)
        const ref='live:'+game.id+':'+game.period
        if(!game.nba||!game.period||!game.score?.every(Number.isInteger)||said(ref)||!(game.checked>t-90000))continue
        say(ticket.u,ref,'Watching '+live.label+' · '+game.teams[0]+' '+game.score[0]+', '+game.teams[1]+' '+game.score[1]+' (period '+game.period+').')
        posted=true
        break
      }
      if(posted)continue
    }
    board??=events(date).filter(e=>!e.practice&&e.status==='upcoming'&&e.start>t&&(!e.lock||e.lock>t)&&
      e.checked>t-(e.nba?90000:900000)).map(e=>({...e,markets:e.markets.filter(m=>m.expires>t)}))
      .filter(e=>e.markets.length).sort((a,b)=>Number(!!b.nba)-Number(!!a.nba)||a.start-b.start)
    const round=Math.floor(bets.length/5)
    if(round>=3||round>0&&t-bets.at(-1).at<120000)continue
    const i=number*5+bets.length%5,u='bot'+i
    const used=new Set(bets.filter(b=>b.u===u).flatMap(b=>JSON.parse(b.legs).map(l=>l.event)))
    const choices=board.filter(e=>!used.has(e.id))
    if(!choices.length){
      if(!bets.length&&!said('waiting'))say(u,'waiting','Waiting for verified lines. You can still follow today’s scores here.')
      continue
    }
    const stake=sizes[i%5]
    const legs=Array.from({length:i%5===4&&choices.length>1?2:1},(_,j)=>{
      const event=choices[(i+j+round)%choices.length]
      const pool=event.markets.filter(m=>m.kind===['h2h','spreads','totals'][i%3])
      const offers=pool.length?pool:event.markets
      const pick=offers[(i+round+j)%offers.length]
      return {event:event.id,key:pick.key,price:pick.price,label:pick.label}
    })
    const id=uid()
    try{place(room,{id:u},t,{id,stake,legs})}
    catch(err){
      // A stale feed or locked selection must never block a human transaction.
      if(err.status===400)continue
      throw err
    }
    const label=legs.map(l=>l.label).join(' + ')
    say(u,'pick'+id,[
      'I put '+stake+' coins on '+label+'. Who’s with me?',
      'Taking '+label+' for '+stake+' coins.',
      'Locked in '+label+'. Risking '+stake+' coins.',
      stake+' coins on '+label+'. Anyone on the other side?',
      (legs.length>1?'My parlay: ':'My pick: ')+label+' · '+stake+' coins.'
    ][i%5])
  }
}
