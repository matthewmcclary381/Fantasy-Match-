import {teams,logoCache,canDisplay} from './nba-teams.js'
import {nbaToday,nbaRoutes} from './nba.js'
import http from 'node:http'
import {readFileSync} from 'node:fs'
import {randomBytes,scrypt,timingSafeEqual,createHash} from 'node:crypto'
import {promisify} from 'node:util'
import {pathToFileURL} from 'node:url'
import {open} from './store.js'
import {day,shift,midnight,check,uid} from './rules.js'
import {connect,leagues} from './feeds.js'
const derive=promisify(scrypt)
const digest=token=>createHash('sha256').update(token).digest('hex')
const fields='users.id,users.name,users.avatar'
export function view(s,feed,u,date,room,t){
  const {all,one}=s,today=day(t)
  const users=all('SELECT id,name,avatar FROM users WHERE hash IS NOT NULL')
  const entries=all(`SELECT e.g,e.u,e.coins,e.prize,users.name,users.avatar,
    coalesce(sum(CASE WHEN status='pending' THEN stake ELSE 0 END),0) committed,
    coalesce(sum(CASE WHEN status!='pending' THEN stake ELSE 0 END),0) risk,
    count(CASE WHEN status='won' THEN 1 END) wins,count(CASE WHEN status='lost' THEN 1 END) losses
    FROM entries e JOIN users ON users.id=e.u LEFT JOIN bets b ON b.u=e.u AND b.g=e.g GROUP BY e.g,e.u`)
  const games=all(`SELECT * FROM games WHERE type='public' OR (type='exhibition' AND date=?) OR id IN(SELECT g FROM entries WHERE u=?) ORDER BY date DESC,cap`,today,u).map(g=>{
    const players=entries.filter(e=>e.g===g.id).sort((a,b)=>b.coins-a.coins||b.committed-a.committed)
    return {...g,players,start:midnight(g.date),close:midnight(shift(g.date,1)),mine:players.find(p=>p.u===u)}
  })
  const history=all(`SELECT games.date,games.type,entries.g,entries.u,entries.prize,entries.coins
    FROM entries JOIN games ON games.id=entries.g WHERE games.status='completed' AND games.type NOT IN ('practice','exhibition')`).map(h=>{
    const {wins,losses,risk}=entries.find(e=>e.u===h.u&&e.g===h.g)
    return {...h,wins,losses,risk}
  })
  const detail=games.find(g=>g.id===room)
  const slate=s.events(date).filter(e=>e.practice?detail?.id===e.practice:detail?.type!=='practice').map(e=>{
    const active=e.status==='upcoming'&&e.start>t&&(!e.lock||e.lock>t)
    return {...e,status:!active&&e.status==='upcoming'?'unconfirmed':e.status,markets:active?e.markets.filter(m=>e.practice||m.expires>t&&e.checked>t-(e.nba?90000:900000)):[]}
  }).sort((a,b)=>a.start-b.start)
  const nba=nbaToday(s,t,detail?.status==='awaiting'?detail.date:today)
  const fresh=nba.games.some(row=>Date.parse(row.last_synced_at)>t-90000)
  const betting=!!s.one(`SELECT 1 FROM nba_games WHERE game_date_ct=? AND status='scheduled'
    AND hold IS NULL AND julianday(tipoff_utc)>julianday(?) AND julianday(odds_at)>julianday(?)
    AND julianday(last_synced_at)>julianday(?) LIMIT 1`,today,new Date(t).toISOString(),
    new Date(t-90000).toISOString(),new Date(t-90000).toISOString())
  const me=users.find(p=>p.id===u)
  return {now:t,day:today,tomorrow:shift(today,1),date,games,users,history,leagues,slate,nba,
    feed:{nba:fresh?'Connected':nba.games.length?'Last sync':'No games synced',odds:betting?'NBA.com':feed.health.odds,other:leagues.filter(l=>feed.health[l]==='Connected')},
    me:me&&{...me,balance:s.balance(u)},...(me?{
      chat:detail?.mine?all('SELECT * FROM chat WHERE g=? ORDER BY id DESC LIMIT 100',room).reverse():[],
      wallet:all('SELECT * FROM wallet WHERE u=? ORDER BY id DESC',u),
      bets:all('SELECT * FROM bets WHERE u=? ORDER BY at DESC',u).map(b=>({...b,legs:JSON.parse(b.legs)})),
      friends:all('SELECT * FROM friends WHERE a=? OR b=?',u,u),notes:all('SELECT * FROM notes WHERE u=? ORDER BY id DESC LIMIT 80',u)
    }:{})}
}
export function app(s,feed,clock=Date.now){
  const {one,run,tx}=s
  const session=(req,t)=>one('SELECT '+fields+' FROM users JOIN sessions ON sessions.u=users.id WHERE token=? AND expires>?',digest(req.headers.cookie?.match(/(?:^|; *)rp=([a-f0-9]+)/)?.[1]||''),t)
  const attempts=new Map()
  const files={'/':'index.html','/style.css':'style.css','/app.js':'app.js','/hero.webp':'hero.webp','/logo.svg':'logo.svg'}
  const types={html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript; charset=utf-8',webp:'image/webp',svg:'image/svg+xml'}
  const nba=nbaRoutes(s,clock),serveLogo=logoCache()
  const server=http.createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
    res.setHeader('Cache-Control','no-store')
    try{
      const url=new URL(req.url,'http://localhost')
      if(req.method==='GET'&&url.pathname.startsWith('/nba-logos/'))return await serveLogo(req,res,url.pathname)
      if(Object.hasOwn(files,url.pathname)){
        const name=files[url.pathname]
        res.setHeader('Content-Type',types[name.split('.')[1]])
        if(name.endsWith('webp'))res.setHeader('Cache-Control','public, max-age=86400')
        return res.end(readFileSync(new URL('./public/'+name,import.meta.url)))
      }
      res.setHeader('Content-Type','application/json')
      const send=obj=>res.end(JSON.stringify(obj))
      if(req.method==='GET'&&url.pathname.startsWith('/api/nba/'))return nba.handle(url,res,send)
      if(url.pathname==='/api/state'&&req.method==='GET'){
        const t=clock(),user=session(req,t),date=url.searchParams.get('date')||day(t)
        check(/^\d{4}-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&Math.abs(Date.parse(date)-t)<370*86400000,'Select a date within one year')
        feed.requestDate(date)
        tx(()=>s.advance(t))
        return send({...view(s,feed,user?.id||'',date,url.searchParams.get('game'),t),nbaTeams:teams,showLogos:canDisplay(req)})
      }
      check(url.pathname==='/api'&&req.method==='POST'&&req.headers['content-type']==='application/json'&&(!req.headers.origin||new URL(req.headers.origin).host===req.headers.host))
      let buf=''
      req.setEncoding('utf8')
      for await(const c of req){buf+=c;check(buf.length<12000)}
      const a=JSON.parse(buf),t=clock(),user=session(req,t)
      const auth=['login','register'].includes(a.action)
      const key=req.socket.remoteAddress+(auth?'auth':'post')
      const count=attempts.get(key)
      if(!count||count.until<t)attempts.set(key,{until:t+60000,n:1})
      else check(++count.n<=(auth?30:150),'Slow down and try again in a minute')
      const cookie=(token,seconds)=>res.setHeader('Set-Cookie','rp='+token+'; Path=/; Max-Age='+seconds+'; HttpOnly; SameSite=Lax'+(process.env.COOKIE_SECURE==='1'?'; Secure':''))
      if(auth){
        const name=String(a.name||'').trim()
        check(/^[A-Za-z0-9_]{3,20}$/.test(name),'Use 3–20 letters, numbers or underscores')
        check(typeof a.password==='string'&&a.password.length>=8&&a.password.length<=128,'Use 8–128 characters for your password')
        const found=one('SELECT * FROM users WHERE name=?',name)
        const salt=found?.hash?.split('.')[0]||uid()
        const hash=await derive(a.password,salt,64)
        const token=randomBytes(32).toString('hex')
        tx(()=>{
          let id=found?.id
          if(a.action==='register'){
            check(!one('SELECT 1 FROM users WHERE name=?',name),'Username taken')
            id=uid()
            run('INSERT INTO users VALUES(?,?,?,?)',id,name,salt+'.'+hash.toString('hex'),0)
            s.cash(id,'','Demo credit',10000,t)
          }else check(found?.hash&&timingSafeEqual(hash,Buffer.from(found.hash.split('.')[1],'hex')),'Incorrect login')
          run('DELETE FROM sessions WHERE expires<?',t)
          run('INSERT INTO sessions VALUES(?,?,?)',digest(token),id,t+604800000)
        })
        cookie(token,604800)
        return send({ok:true})
      }
      if(a.action==='logout'){
        run('DELETE FROM sessions WHERE token=?',digest(req.headers.cookie?.match(/(?:^|; *)rp=([a-f0-9]+)/)?.[1]||''))
        cookie('',0);return send({ok:true})
      }
      const id=tx(()=>{
        s.advance(clock())
        const id=s.action(user,a,clock())
        s.advance(clock())
        return id
      })
      return send({ok:true,id})
    }catch(e){
      res.statusCode=e.status||((e instanceof SyntaxError||e instanceof TypeError)?400:500)
      if(res.statusCode===500)console.error(e.message)
      res.end(JSON.stringify({error:e.status?e.message:'Request failed'}))
    }
  })
  server.on('close',nba.close)
  return server
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const store=open(process.env.DATABASE),feed=connect(store)
  const port=Number(process.env.PORT)||4188,host=process.env.HOST||'127.0.0.1'
  app(store,feed).listen(port,host,async()=>{
    const root='http://'+host+':'+port
    console.log('RivalPicks '+root)
    if(host!=='127.0.0.1'||process.env.NBA_LOGOS==='off')return
    const queue=teams.slice(),failed=[]
    async function checkTeam(){
      while(queue.length){
        const team=queue.shift()
        try{
          const r=await fetch(root+team.logo,{signal:AbortSignal.timeout(13000),redirect:'error'})
          if(!r.ok||!(await r.text()).includes('<svg'))failed.push(team.code)
        }catch{failed.push(team.code)}
      }
    }
    await Promise.all(Array.from({length:4},checkTeam))
    console.log('NBA logos ready: '+(teams.length-failed.length)+'/'+teams.length)
    if(failed.length)console.warn('Temporarily unavailable: '+failed.join(', ')+'. Retry the page in a minute.')
  })
  const sync=()=>feed.refresh().catch(()=>console.warn('Feed refresh incomplete'))
  sync()
  setInterval(sync,30000)
  setInterval(()=>store.tx(()=>store.advance(Date.now())),5000)
}
