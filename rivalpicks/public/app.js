const $=q=>document.querySelector(q),root=$('#app'),modal=$('dialog')
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const icons={
 arrow:'M4 12h16m-7-7 7 7-7 7',chev:'m9 5 7 7-7 7',bolt:'M14 2 3 14h8l-1 8 11-13h-8z',cup:'M6 3h12v6a6 6 0 0 1-12 0zM6 5H2q0 7 5 7m11-7h4q0 7-5 7M12 15v5m-5 1h10',
 flame:'M12 22c-10 0-11-10-6-15q0 4 3 4-1-6 5-10 0 5 5 9c4 5 0 12-7 12zM9 20q-2-3 3-7 5 4 3 7',
 crown:'m2 6 5 5 5-8 5 8 5-5-3 12H5zM6 21h12',clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
 users:'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 21v-2q0-5 8-5t8 5v2M17 4q6 4 0 8m2 3q3 1 3 6',
 play:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M10 8l6 4-6 4z',
 ball:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M5 5l14 14M5 19 19 5M2 10q10 0 10-8m0 20q0-10 10-10',
 bell:'M4 17h16l-2-4V9a6 6 0 1 0-12 0v4zM10 20q2 3 4 0',wallet:'M20 8H4V5l14-3v6M4 8v12h17V8m-1 5h-6v3h6',
 plus:'M12 4v16M4 12h16',close:'m6 6 12 12m0-12L6 18',ticket:'M3 5h18v5a2 2 0 1 0 0 4v5H3v-5a2 2 0 0 0 0-4zM15 6v3m0 3v1m0 3v2',
 live:'M2 12h5l3-8 4 16 3-8h5',star:'m12 2 3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z'
}
const I=(k,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${icons[k]}"/></svg>`
const btn=(action,label,cls='')=>`<button type="button" data-do="${esc(action)}" class="${cls}">${label}</button>`
const link=(to,label,cls='')=>`<a class="${cls}" href="#${esc(to)}">${label}</a>`
const empty=s=>`<div class="empty">${s}</div>`
const money=n=>'$'+(n/100).toFixed(2),coin=n=>Number((n/100).toFixed(2)),sign=n=>(n>0?'+':'')+n
const time=(n,opt={hour:'numeric',minute:'2-digit'})=>new Date(n).toLocaleString('en-US',{timeZone:'America/Chicago',...opt})
const dateLabel=d=>time(d+'T12:00Z',{month:'short',day:'numeric',weekday:'short'})
const pct=(a,b)=>b?(100*a/b).toFixed(1)+'%':'—'
const american=p=>p>=2?'+'+Math.round(100*(p-1)):String(-Math.round(100/(p-1)))
const odds=p=>american(p)+' / '+p.toFixed(2)
const heading=(title,right='')=>`<div class="between heading"><h2>${title}</h2>${right}</div>`
const choices=(items,active,action)=>`<div class="tabs">${items.map(v=>btn(action+':'+v,esc(v),active===v?'on':'')).join('')}</div>`
const sizes=()=>[4,5,6,7,8].map(i=>'<option value="'+i+'">'+i+' players</option>').join('')
const stamp=(n)=>`<span class="timer" data-time="${n}"></span>`
const avatars=['⚡','🔥','🏀','🏆','🏈','⚾','🏒','👑']
const avatar=p=>`<span class="avatar a${p.avatar}">${avatars[p.avatar]}</span>`
const person=p=>p?link('profile/'+(p.u||p.id),avatar(p)+esc(p.name),'person'):''
let data,page,arg,date='',selected='',league='All sports',filter='Open',size='All',period='All time',sort='Games won',historyFilter='All',myFilter='All',slip=[],amount='10',mode='Straight',market='All markets',offset=0,afterLogin='',toastTimer,serial=0,submitting=false
let calendar=null, month='', teamFilter='', seasonView=false, needsSeason=true
const ctRecord=(g,k)=>g[k+'_wins']==null||g[k+'_losses']==null?'':g[k+'_wins']+'–'+g[k+'_losses']
const nbaPhase=g=>({regular:'Regular season',playin:'Play-In',playoff:'Playoffs'})[g.season_type]
function gameTime(g){
 if(g.hold)return g.hold
 if(g.status==='scheduled')return Date.parse(g.tipoff_utc)>data.now?time(g.tipoff_utc)+' CT':'Awaiting update'
 if(g.status==='final')return 'Final'+(g.period>4?' / OT':'')
 if(data.now-Date.parse(g.last_synced_at)>90000)return 'Last reported'
 if(/halftime/i.test(g.detail))return 'Half'
 const clock=/^PT(\d+)M(\d+)(?:\.\d+)?S$/.exec(g.game_clock)
 const quarter=g.period>4?'OT'+(g.period-4):'Q'+g.period
 return quarter+' '+(clock?Number(clock[1])+':'+clock[2].padStart(2,'0'):g.game_clock||'')
}
// IDs come from nba_games. Older tickets and pre-migration events retain their original names.
const failedCrests=new Map()
document.addEventListener('error',event=>{
 const image=event.target
 if(!image.matches?.('.crest img'))return
 failedCrests.set(image.getAttribute('src'),Date.now()+60000)
 image.remove()
},true)
function club(id,alias){
 const teams=data.nbaTeams||[]
 return teams.find(t=>t.id===String(id))||teams.find(t=>t.code===alias||t.name===alias||t.aliases.includes(alias))
}
function crest(team,size='sm',fallback=''){
 const code=team?.code||fallback
 const initials=code&&!data.showLogos?esc(code):I('ball',15)
 const show=team&&data.showLogos&&!(failedCrests.get(team.logo)>Date.now())
 return '<span class="crest '+size+'" aria-hidden="true"><span>'+initials+'</span>'+
   (show?'<img alt="" width="48" height="48" decoding="async" loading="lazy" src="'+esc(team.logo)+'">':'')+'</span>'
}
function eventClub(e,i){
 return club(e.teamIds?.[i],e.codes?.[i]||e.teams[i])
}
function matchup(text,ids){
 const names=String(text).split(' at ')
 if(names.length!==2)return esc(text)
 const pair=names.map((name,i)=>club(ids?.[i],name))
 if(!pair.some(Boolean))return esc(text)
 return names.map((name,i)=>crest(pair[i],'xs')+esc(name)).join(' at ')
}
function chatText(text){
 const lower=text.toLowerCase()
 const mentioned=(data.nbaTeams||[]).map(t=>({t,pos:Math.max(...[t.name,...t.aliases].map(n=>lower.indexOf(n.toLowerCase())))}))
   .filter(x=>x.pos>=0).sort((a,b)=>a.pos-b.pos).slice(0,4)
 return mentioned.map(x=>crest(x.t,'xs')).join('')+esc(text)
}
function matchRows(e){
 return e.teams.map((name,i)=>{
   const team=e.league==='NBA'?eventClub(e,i):null
   const badge=e.league==='NBA'?crest(team,'lg',e.codes?.[i]):
    '<span class="badge t'+((name.charCodeAt(1)||0)%6)+'">'+esc(e.codes?.[i]||name.slice(0,3).toUpperCase())+'</span>'
   const label=e.league==='NBA'?'<span class="side-name"><small>'+(i?'Home':'Away')+'</small>'+esc(name)+'</span>':esc(name)
   return '<div class="row">'+badge+label+(e.score?'<strong>'+esc(e.score[i])+'</strong>':'')+'</div>'
 }).join('<em>at</em>')
}
function marketTeam(e,m){
 if(e.league!=='NBA')return ''
 const i=m.kind==='team_totals'?m.subject:['h2h','spreads'].includes(m.kind)?m.side:null
 return i===0||i===1?crest(eventClub(e,i),'xs',e.codes?.[i]):''
}
function nbaAccent(e){
 if(e.league!=='NBA')return ''
 const a=eventClub(e,0),b=eventClub(e,1)
 return '--away:'+(a?.primary||'#263140')+';--home:'+(b?.primary||'#263140')
}
function scoreTeam(g,k,compact=false){
 const code=g[k+'_tricode']
 return '<span class="score-team" title="'+(k==='home'?'Home':'Away')+'">'+crest(club(g[k+'_id'],code),compact?'sm':'md',code)+'<b>'+esc(compact?code:g[k+'_team'])+'</b>'+
  (compact?'':'<small>'+esc(ctRecord(g,k))+'</small>')+'<strong>'+esc(g[k+'_score'])+'</strong></span>'
}
function ticker(){
 if((page==='sports'&&current()?.type==='practice')||(page==='room'&&getRoom(arg)?.type==='practice'))return ''
 const rows=data.nba.games
 if(!rows.length)return ''
 return '<section aria-label="NBA scoreboard" class="ticker"><div class="wrap"><div class="ticker-brand">'+I('ball',23)+'<b>NBA</b><small>'+(data.nba.date===data.day?'Today':dateLabel(data.nba.date))+'</small></div><div class="score-strip">'+
 rows.map(g=>btn('box:'+g.game_id,'<span class="when">'+esc(gameTime(g))+'</span>'+scoreTeam(g,'away',true)+scoreTeam(g,'home',true),'score-tile '+g.status)).join('')+
 '</div></div></section>'
}
function calendarPage(){
 if(!calendar)return empty('Loading the NBA calendar…')
 const days=Object.keys(calendar)
 if(!days.length)return empty('No remaining NBA games synced. Run the NBA schedule seeder to load the calendar.')
 const months=[...new Set(days.map(d=>d.slice(0,7)))]
 if(!months.includes(month))month=months[0]
 const names=new Map()
 for(const g of Object.values(calendar).flat())for(const k of ['home','away'])names.set(g[k+'_tricode'],g[k+'_team'])
 const choicesByMonth=months.map(m=>btn('month:'+m,time(m+'-01T12:00Z',{month:'short',year:'numeric'}),month===m?'on':'')).join('')
 const clubs=[...names].sort((a,b)=>a[1].localeCompare(b[1])).map(([code,name])=>'<option value="'+esc(code)+'" '+(teamFilter===code?'selected':'')+'>'+esc(name)+'</option>').join('')
 const body=days.filter(d=>d.startsWith(month)).map(d=>{
   const rows=calendar[d].filter(g=>!teamFilter||[g.away_tricode,g.home_tricode].includes(teamFilter))
   if(!rows.length)return ''
   return '<section class="day-group"><div class="between"><h3>'+dateLabel(d)+'</h3>'+btn('slate:'+d,'View slate '+I('arrow',15),'bare more')+'</div><div class="fixtures">'+rows.map(g=>
     btn('box:'+g.game_id,scoreTeam(g,'away')+scoreTeam(g,'home')+'<span class="tip">'+esc(gameTime(g))+'<small>'+esc(nbaPhase(g))+'</small></span>','fixture '+g.status)).join('')+'</div></section>'
 }).join('')
 return '<section class="calendar"><div class="between"><h3>NBA · 2026–27</h3><select id="club" aria-label="Team"><option value="">All teams</option>'+clubs+'</select></div><div class="tabs">'+choicesByMonth+'</div><small>Central Time · Postseason matchups appear when published.</small>'+(body||empty('No games for this team in this month.'))+'</section>'
}
async function gameBox(id,update=false){
 const res=await fetch('/api/nba/games/'+id)
 const g=await res.json()
 if(!res.ok)throw Error(g.error)
 if(update&&(!modal.open||modal.dataset.box!==id))return
 const box=g.box_score
 const stats=box?['awayTeam','homeTeam'].map(side=>{
   const roster=box[side]?.players||[]
   if(!roster.length)return ''
   const rows=roster.filter(p=>['1',1,true].includes(p.played)).map(p=>tr([
     esc(p.name||p.familyName),...['points','reboundsTotal','assists'].map(k=>esc(p.statistics?.[k]??'—'))
   ]))
   return '<h3>'+crest(club(box[side].teamId,box[side].teamTricode||g[side==='awayTeam'?'away_tricode':'home_tricode']),'md')+esc(box[side].teamName)+'</h3>'+table(['Player','PTS','REB','AST'],rows)
 }).join(''):''
 const body='<div class="fixture detail">'+scoreTeam(g,'away')+scoreTeam(g,'home')+'<span class="tip">'+esc(gameTime(g))+'</span></div>'+
 '<p>'+esc(g.arena||'Venue pending')+' · '+dateLabel(g.game_date_ct)+' · '+time(g.tipoff_utc)+' CT</p>'+
 (stats||empty('Player stats appear when the NBA posts a box score.'))+
 '<small>NBA.com · '+esc(nbaPhase(g))+' · Synced '+dateLabel(dayOfSync(g.last_synced_at))+' '+time(g.last_synced_at)+' CT</small>'
 if(update){
   const y=modal.scrollTop
   modal.querySelector('.box-body').innerHTML=body
   modal.scrollTop=y
 }else{
   popup('NBA Game Center','<div class="box-body">'+body+'</div>')
   modal.dataset.box=id
 }
}
const dayOfSync=stamp=>new Date(stamp).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})

const previous=new Map(),moves=new Map()
const games=()=>data.games
const my=()=>data.me?.id
const getRoom=id=>games().find(g=>g.id===id)
const current=()=>getRoom(selected)
const me=()=>data.me
const active=()=>games().filter(g=>g.mine&&g.status==='active')
function show(s){
  clearTimeout(toastTimer);$('#toast').hidden=false;$('#toast').textContent=s
  toastTimer=setTimeout(()=>$('#toast').hidden=true,4000)
}
function clocks(){
  for(const el of document.querySelectorAll('[data-time]')){
    const seconds=Math.max(0,Math.ceil((Number(el.dataset.time)-Date.now()-offset)/1000))
    el.textContent=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(v=>String(v).padStart(2,'0')).join(':')
  }
}
async function refresh(auto=false){
  const n=++serial
  const qs=new URLSearchParams({date,game:page==='room'?arg:page==='sports'?selected:''})
  const response=await fetch('/api/state?'+qs)
  const next=await response.json()
  if(n!==serial)return
  if(next.error){date='';throw Error(next.error)}
  if(seasonView&&(needsSeason||!calendar||data?.day!==next.day)){
    const result=await (await fetch('/api/nba/upcoming?from='+next.day)).json()
    if(n!==serial)return
    if(result.error)throw Error(result.error)
    calendar=result.dates
    needsSeason=false
  }
  offset=next.now-Date.now()
  if(auto&&data&&/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)&&!modal.open){
    // Don't rebind button indexes to unseen prices while the player types.
    data.nba=next.nba;data.now=next.now;data.games=next.games
    if($('.ticker')){
      const x=$('.score-strip').scrollLeft
      $('.ticker').outerHTML=ticker()
      if($('.score-strip'))$('.score-strip').scrollLeft=x
    }
    if($('.chat')&&next.chat&&next.chat.at(-1)?.id!==data.chat?.at(-1)?.id){
      data.chat=next.chat
      const panel=$('.chat')
      const temp=document.createElement('div')
      temp.innerHTML=gameChat(page==='sports'?current():getRoom(arg))
      if(temp.querySelector('.chat'))panel.innerHTML=temp.querySelector('.chat').innerHTML
      panel.scrollTop=panel.scrollHeight
    }
    if(page==='room'&&$('.scroll')){
      const temp=document.createElement('div')
      temp.innerHTML=room()
      if(temp.querySelector('.scroll'))$('.scroll').innerHTML=temp.querySelector('.scroll').innerHTML
    }
    if(page==='sports'&&$('#game'))$('#game').innerHTML=new DOMParser().parseFromString(ticket(),'text/html').querySelector('#game').innerHTML
    return
  }
  data=next
  if(page==='sports'&&selected&&!current()){selected='';slip=[]}
  if(auto&&modal.open&&modal.dataset.box)await gameBox(modal.dataset.box,true)
  render()
}
function route(){
  seasonView=false
  ;[page,arg]=location.hash.slice(1).split('/')
  page=page||'home'
  if(page!=='sports'){date='';league='All sports';market='All markets';slip=[]}
  if(page==='sports'){selected=arg||'';date='';slip=[];league='All sports';market='All markets'}
  modal.close()
  window.scrollTo(0,0)
  refresh().catch(e=>show(e.message))
}
function nav(){
  const links=[['home','Home'],['games','Games'],['sports','Sports'],['bets','My Bets'],['mine','My Games'],['leaders','Leaderboard']]
  return `<header><div class="wrap nav">${link('home','<img src="/logo.svg" alt="">Rival<span>Picks</span>','brand')}
    <nav>${btn("sendlink","Share","sendlink")}${links.map(([to,l])=>link(to,l,page===to?'active':'')).join('')}</nav>
    <div class="actions">${my()?link('wallet',I('wallet')+money(me().balance),'wallet')+btn('notes',I('bell')+(data.notes.some(n=>!n.seen)?'<i></i>':''),'notice')+link('profile',avatar(me()),'user'):btn('login','Log in','bare')+btn('register','Sign up','primary')}</div></div></header>`
}
function gameChat(g){
 return g.mine?'<div class="box"><h3>Game chat</h3><div class="chat">'+(data.chat.map(c=>'<p><b class="'+(c.u.startsWith('bot')?'automated':'')+'">'+esc(g.players.find(p=>p.u===c.u)?.name)+'</b> '+chatText(c.body)+'</p>').join('')||'<p>Start the conversation.</p>')+'</div><form class="inline" id="chat"><input aria-label="Message" placeholder="Message rivals" maxlength="350" required name="body"><button>Send</button></form></div>':''
}
function exhibitionCard(g){
 const people=g.players.filter(p=>!p.u.startsWith('bot')).length
 const enter=g.mine?link('sports/'+g.id,'Make picks','button primary'):g.players.length<g.cap?btn('exhibition:'+g.id,'Play free','primary'):link('room/'+g.id,'Full','button')
 return '<article class="game scrimmage"><div class="between"><div>'+link('room/'+g.id,esc(g.name),'title')+
   '<small>5 bots · '+people+'/3 people · '+(g.status==='active'?'Closes in '+stamp(g.close):dateLabel(g.date))+'</small></div>'+
   (g.status==='active'?enter:link('room/'+g.id,'Results','button'))+'</div>'+
   '<div class="between"><div class="seats">'+g.players.map(avatar).join('')+'</div>'+
   link('room/'+g.id,g.mine?'Standings & chat':'Standings','more')+'</div></article>'
}
function playToday(){
 const list=games().filter(g=>g.type==='exhibition'&&g.date===data.day&&g.status==='active')
 if(!list.length)return ''
 const matches=data.slate.filter(e=>!e.practice&&e.markets.length)
 const markets=new Set(matches.flatMap(e=>e.markets.map(m=>types[m.kind])))
 return '<section class="today-games">'+heading('Play today',link('sports','Today’s markets '+I('arrow'),'more'))+
   '<p>Free exhibitions · 100 coins · Real matchups against bots and friends. No prizes or career stats.</p>'+
   '<div class="daily-rooms">'+list.map(exhibitionCard).join('')+'</div>'+
   '<small>'+(matches.length?matches.length+' matchups open · '+[...markets].join(' · '):'No verified lines open right now. Follow the scores or join the chat.')+'</small></section>'
}
function card(g){
  if(g.type==='exhibition')return exhibitionCard(g)
  const n=g.players.length,open=g.status==='open',can=open&&!g.mine&&n<g.cap
  const look=g.type==='practice'?3:g.cap===4?0:g.cap===6?1:g.cap===8?2:3
  return `<article class="game c${look}"><div class="between"><div class="row"><div class="symbol">${I(['bolt','flame','crown','cup'][look],25)}</div>
  <div>${link('room/'+g.id,esc(g.name),'title')}<small>${g.type==='practice'?'Practice • simulated':g.type==='private'?'Private Game':'Public Game'} · ${dateLabel(g.date)}</small></div></div>
  <span class="pill ${open||g.status==='active'?'green':''}">${open&&n===g.cap?'Full':g.status}</span></div>
  <div class="stats"><div>Entry<strong>${g.type==='practice'?'Free':'$10'}</strong></div><div>${open?'Max pot':'Prize pool'}<strong class="lime">$${(open?g.cap:n)*10}</strong></div><div>Players<strong>${n}<em> / ${g.cap}</em></strong></div></div>
  <div class="seats">${Array.from({length:g.cap},(_,i)=>g.players[i]?avatar(g.players[i]):'<span class="seat">+</span>').join('')}<small>Pot now · $${10*n}</small></div>
  <div class="between foot">${open||g.status==='active'?'<span>'+I('clock',15)+(open?'Starts in ':'Closes in ')+stamp(open?g.start:g.close)+'</span>':'<span>'+esc(g.mine?.prize?'Won '+money(g.mine.prize):dateLabel(g.date))+'</span>'}
  ${can?btn('join:'+g.id,'Join Game','outline'):link('room/'+g.id,g.mine?'My Game':'View Game','button')}</div></article>`
}
const cards=arr=>arr.length?'<div class="grid">'+arr.map(card).join('')+'</div>':empty('No Games in this view yet.')
function home(){
  const available=games().filter(g=>g.type==='public'&&g.status==='open'&&g.players.length<g.cap)
  const featured=[4,6,8].map(cap=>available.find(g=>g.cap===cap)).filter(Boolean)
  return `<section class="hero"><div class="eyebrow"><b>///</b> Daily sports competitions</div>
  <h1>Your picks.<br>Your rivals. <span>Your pot.</span></h1>
  <p>Start with 100 coins. Outpick your friends and win the pot.</p>
  <div class="row">${btn('quick',I('bolt')+'Quick Join','primary big')}${btn('how',I('play')+'How it works','glass big')}</div></section>
  ${playToday()}
  ${heading('Featured Games',link('games','View all games '+I('arrow'),'more'))}
  ${cards(featured)}
  <div class="split home"><section>${heading('Today’s Sports',link('sports','All sports '+I('arrow'),'more'))}${events(true)}</section>
  <section>${heading('Top Players',link('leaders','Rankings '+I('chev'),'more'))}${ranking(true)}
  <div class="box"><h3>Ready to practice?</h3><p>Try a full Game against three bots with fictional matchups.</p>${btn('practice','Play practice Game','outline')}</div></section></div>`
}
function rooms(mine){
  if(mine&&!my())return gated()
  const f=mine?myFilter:filter
  const arr=games().filter(g=>(mine?g.mine:g.type==='public'||g.type==='private')&&(f==='All'||(f==='Live'?['active','awaiting'].includes(g.status):g.status===f.toLowerCase()))&&(mine||size==='All'||g.cap===+size))
  return heading(mine?'My Games':'Games','<div class="row">'+btn('code','Enter code')+btn('create',I('plus')+'Private Game','primary')+'</div>')+
    (mine?'':playToday())+'<p>Daily competitions start at midnight CT. Entry is $10 in demo cash. Four players are needed to start.</p>'+
    '<div class="between tools">'+choices(mine?['All','Open','Live','Completed','Cancelled']:['Open','Live','Completed'],f,mine?'myFilter':'filter')+
    (mine?btn('practice','Practice'):('<select id="size" aria-label="Game size"><option value="All">All sizes</option>'+sizes()+'</select>'+btn('quick',I('bolt')+'Quick Join','primary')))+'</div>'+cards(arr)
}
function gated(){
 return '<div class="box gated"><h2>Join RivalPicks</h2><p>Create a free account to get $100 in demo cash and play with friends.</p>'+btn('register','Sign up','primary')+btn('login','Log in','bare')+'</div>'
}

const types={h2h:'Moneyline',spreads:'Spread',totals:'Total',team_totals:'Team totals',player_points:'Player points'}
function events(short=false){
  const arr=data.slate.filter(e=>league==='All sports'||e.league===league).sort((a,b)=>Number(b.status==='live')-Number(a.status==='live'))
  const practice=page==='sports'&&current()?.type==='practice'
  const tabs=short?['All sports',...new Set(data.slate.map(e=>e.league))].slice(0,6):['All sports',...(practice?[...new Set(data.slate.map(e=>e.league))]:data.leagues)]
  const status=practice?'Fictional events • simulated prices and scores':(data.feed.nba==='Connected'?'NBA.com connected':data.nba.games.length?'NBA scores may be delayed':'No NBA games synced for today')+' · '+data.feed.other.length+' other feeds connected · '+(data.feed.odds==='No key'?'No current prices':'Odds feed '+data.feed.odds)
  return (short?'':choices(tabs,league,'league'))+'<div class="box board">'+(short?choices(tabs,league,'league'):'')+
    '<div class="caption">'+esc(status)+'</div>'+
    (arr.length?arr.slice(0,short?6:arr.length).map(e=>{
      const detail=e.nba&&data.nba.games.find(g=>g.game_id===e.external)
      const label=detail?gameTime(detail):e.status==='upcoming'?(practice?'Practice':time(e.start)+' CT'):e.status
      const buttons=e.markets.map((m,i)=>({...m,index:i})).filter(m=>market==='All markets'||types[m.kind]===market)
      const enabled=current()?.mine&&current()?.status==='active'&&current().date===data.date
      const stats=e.players?.filter(p=>p.played).sort((a,b)=>b.points-a.points).map(p=>esc(p.name)+' · '+p.points+' pts').join('<br>')
      const fresh=e.checked&&data.now-e.checked<150000
      return `<div class="event${e.league==='NBA'?' nba-event':''}" style="${nbaAccent(e)}"><div class="between"><div class="row"><b class="league">${esc(e.league)}</b><span class="status ${e.status==='live'&&fresh?'lime':''}">${esc(e.status==='live'&&!fresh?'Last reported':label)}</span></div><small>${esc(e.source)}${e.checked?' · '+time(e.checked)+' CT':''}</small></div>
      <div class="match">${matchRows(e)}${e.nba?btn('box:'+e.external,'Details '+I('chev',15),'bare more'):short?link('sports',I('chev'),'more'):''}</div>
      ${!short&&stats?'<details><summary>Player stats</summary><p>'+stats+'</p></details>':''}
      ${short?'':buttons.length?'<div class="prices">'+buttons.map(m=>btn('pick:'+data.slate.indexOf(e)+','+m.index,'<small>'+types[m.kind]+' · '+esc(m.book||'Practice')+'</small><span class="market-name">'+marketTeam(e,m)+esc(m.label)+'</span><b>'+odds(m.price)+'</b>',slip.some(l=>l.event===e.id&&l.key===m.key)?'chosen':'')).join('')+'</div>'+(!enabled?'<small>Choose an active Game for this date to play.</small>':''):e.status==='upcoming'?'<small>No verified prices available for this market.</small>':''}</div>`
    }).join(''):empty('No verified events loaded for this selection.'))+'</div>'
}
function ticket(){
  const g=current(),price=slip.reduce((s,l)=>s*l.price,1)
  const risk=Number(amount)||0
  return `<aside class="box slip"><h3>${I('ticket',21)} Bet slip <em>${slip.length}</em></h3>
    <select aria-label="Select active Game" id="game"><option value="">Select active Game</option>${active().map(r=>'<option value="'+r.id+'" '+(g?.id===r.id?'selected':'')+'>'+esc(r.name)+' · '+coin(r.mine.coins)+' coins</option>').join('')}</select>
    ${choices(['Straight','Parlay'],mode,'mode')}
    ${slip.map((l,i)=>'<div class="leg"><div class="between"><b>'+esc(l.label)+'</b>'+btn('remove:'+i,I('close'),'bare')+'</div><small>'+matchup(l.match,l.teamIds)+'</small><small>'+types[l.kind]+' · '+odds(l.price)+'</small></div>').join('')||empty('Select odds to add a pick.')}
    <form id="bet"><label>Coins to risk<input type="number" step="0.01" min="0.01" max="${g?.mine?coin(g.mine.coins):0}" name="stake" value="${esc(amount)}" required></label>
    <div class="between">Odds <b>${slip.length?odds(price):'—'}</b></div>
    <div class="between">Profit <b id="profit">${(risk*(price-1)).toFixed(2)}</b></div>
    <div class="between">Total return <b class="lime" id="total">${slip.length?(risk*price).toFixed(2):'0.00'}</b></div>
    <button class="primary" ${!g?.mine||!slip.length||mode==='Parlay'&&slip.length<2?'disabled':''}>Confirm virtual bet</button></form>
    ${g?.type==='exhibition'?link('room/'+g.id,'Standings & chat','more'):g?.type==='practice'?btn('finish:'+g.id,'Simulate results')+link('room/'+g.id,'View practice standings','more'):btn('practice','Try a practice Game','outline')}
    </aside>`
}
function sports(){
 const practice=current()?.type==='practice'
 return heading(practice?'Practice Arena':'Sports',practice?link('sports','Exit practice','more'):btn('practice','Practice mode'))+
   (practice?'<p class="lime">Practice only · All matchups and results are fictional. No wallet changes.</p>':'<div class="between tools">'+choices(['Today','Tomorrow','Rest of Season'],seasonView?'Rest of Season':data.date===data.day?'Today':data.date===data.tomorrow?'Tomorrow':'','date')+'<input aria-label="Schedule date" type="date" id="date" value="'+data.date+'"><small>Central Time</small></div>')+
   (!practice&&!seasonView&&data.date===data.day&&!current()?playToday():'')+
   (current()?.type==='exhibition'?'<div class="between tools"><strong>'+esc(current().name)+' · Free exhibition</strong>'+link('room/'+current().id,'Live standings','more')+'</div>':'')+
   (seasonView?calendarPage():'<div class="split"><section>'+choices(['All markets',...Object.values(types)],market,'market')+events()+'</section>'+(current()?.type==='exhibition'?'<div class="pick-panel">'+ticket()+gameChat(current())+'</div>':ticket())+'</div>')
}
function bets(){
 if(!my())return gated()
 const list=data.bets.filter(b=>historyFilter==='All'||(historyFilter==='Parlays'?b.legs.length>1:historyFilter==='Straight'?b.legs.length===1:historyFilter==='Completed'?b.status!=='pending':b.status===historyFilter.toLowerCase()))
 return heading('My Bets')+choices(['All','Pending','Completed','Straight','Parlays','Won','Lost','Pushed','Voided'],historyFilter,'historyFilter')+(list.map(b=>{
   const price=b.legs.reduce((s,l)=>s*l.price,1)
   return '<div class="box">'+heading((b.legs.length>1?b.legs.length+'-leg parlay':'Straight')+' · '+esc(b.status),link('room/'+b.g,esc(getRoom(b.g)?.name),'more'))+'<small>'+time(b.at,{dateStyle:'medium',timeStyle:'short'})+' CT</small>'+b.legs.map(l=>'<p>'+matchup(l.match,l.teamIds)+' · '+types[l.kind]+' · '+esc(l.label)+' · '+odds(l.price)+' · '+esc(l.result)+'</p>').join('')+'<b>'+coin(b.stake)+' coins at '+odds(price)+' · Potential '+(b.stake*price/100).toFixed(2)+(b.status!=='pending'?' · Returned '+coin(b.paid):'')+'</b></div>'
 }).join('')||empty('No tickets here yet. '+link('sports','See sports','more')))
}
const table=(headers,rows)=>'<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>'
const tr=(cells,mine)=>'<tr class="'+(mine?'highlight':'')+'">'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>'
function room(){
 const g=getRoom(arg)
 if(!g)return empty('Game unavailable. '+btn('code','Enter invitation code'))
 const open=g.status==='open',live=g.status==='active'
 const chat=gameChat(g)
 const ranks=g.players.map((p,i)=>{
    const net=p.coins+p.committed-10000,rank=g.players.findIndex(q=>q.coins===p.coins)+1
    const key=g.id+p.u,last=previous.get(key)
    if(last&&last!==rank)moves.set(key,{dir:rank<last?'↑':'↓',at:Date.now()})
    previous.set(key,rank)
    const move=moves.get(key)
    return tr([rank+(move?.at>Date.now()-15000?' '+move.dir:''),p.u.startsWith('bot')?avatar(p)+esc(p.name):person(p),coin(p.coins),coin(p.committed),sign(coin(net)),pct(p.wins,p.wins+p.losses),p.wins,p.losses,pct(net,p.risk),money(p.prize)],p.u===my())
 })
 return heading(esc(g.name),g.mine&&live?link('sports/'+g.id,'Make picks','button primary'):g.type==='exhibition'&&live&&!g.mine&&g.players.length<g.cap?btn('exhibition:'+g.id,'Play free','primary'):open&&!g.mine?btn('join:'+g.id,'Join Game','primary'):btn('share','Share result'))+
  '<p>'+esc(g.type)+' · '+dateLabel(g.date)+' · '+g.status+' · '+g.players.length+'/'+g.cap+' players · '+(g.type==='exhibition'?'Free · 5 automated rivals · No prizes or career stats':'$'+g.players.length*10+' simulated pool ')+(open||live?' · '+(open?'Starts in ':'Closes in ')+stamp(open?g.start:g.close):g.status==='awaiting'?' · Waiting for confirmed results':'')+'</p>'+
  (g.type==='practice'?'<p class="lime">Fictional practice • No wallet payout</p>':'')+
  (g.code&&open?'<div class="box row">Invite code <b>'+g.code+'</b>'+btn('share','Share invite')+(g.owner===my()?friends().map(f=>btn('invite:'+f.id,'Invite '+esc(f.name))).join(''):'')+'</div>':'')+
  table(['Rank','Player','Coins','Pending','P/L','Win %','W','L','ROI','Prize'],ranks)+chat+
  (g.mine&&g.status==='completed'?(g.type==='practice'?btn('practice','Practice again'):btn('rematch:'+g.id,'Create a rematch')):'')
}
function stats(id,h=data.history){
 const list=h.filter(x=>x.u===id)
 const sum=k=>list.reduce((a,r)=>a+r[k],0)
 const wins=sum('wins'),losses=sum('losses'),risk=sum('risk'),net=sum('coins')-10000*list.length
 return {played:list.length,won:list.filter(r=>r.prize).length,winnings:sum('prize'),wins,losses,net,risk,roi:risk?net/risk:-Infinity,rate:wins+losses?wins/(wins+losses):-Infinity}
}
function ranking(short=false){
 const since=n=>new Date(Date.parse(data.day)-n*86400000).toISOString().slice(0,10)
 const from=short?'':({'Daily':since(1),'Weekly':since(7),'Monthly':since(30)})[period]||''
 const history=data.history.filter(r=>r.date>=from)
 const metric=short?'won':{'Games won':'won','ROI':'roi','Win %':'rate'}[sort]
 const list=data.users.map(p=>({...p,...stats(p.id,history)})).filter(p=>p.played&&Number.isFinite(p[metric])).sort((a,b)=>b[metric]-a[metric]||b.winnings-a.winnings)
 if(!list.length)return empty('Rankings appear when the first daily Game finishes.')
 return table(short?['#','Player','Wins']:['#','Player','Games','Wins','ROI','Pick win %','Winnings'],list.slice(0,short?5:undefined).map((p,i)=>tr(short?[i+1,person(p),p.won]:[i+1,person(p),p.played,p.won,pct(p.net,p.risk),pct(p.wins,p.wins+p.losses),money(p.winnings)],p.id===my())))
}
function leaders(){
 return heading('Leaderboard')+'<div class="between tools">'+choices(['Daily','Weekly','Monthly','All time'],period,'period')+choices(['Games won','ROI','Win %'],sort,'sort')+'</div><p>Completed Games only · '+({'Daily':'Yesterday','Weekly':'Last 7 days','Monthly':'Last 30 days','All time':'All dates'})[period]+' · Central Time</p>'+ranking()
}
function friends(){
 return data.users.filter(p=>data.friends.some(f=>f.status==='friends'&&(f.a===p.id||f.b===p.id))&&p.id!==my())
}
function profile(){
 const p=arg?data.users.find(x=>x.id===arg):me()
 if(!p)return gated()
 const own=p.id===my(),s=stats(p.id),mine=stats(my())
 const both=data.history.filter(h=>h.u===my()).map(h=>{const other=data.history.find(o=>o.g===h.g&&o.u===p.id);return other?Math.sign(h.coins-other.coins):null}).filter(x=>x!==null)
 const row=(u,r)=>tr([person(u),r.played,r.won,pct(r.wins,r.wins+r.losses),pct(r.net,r.risk),money(r.winnings)],u.id===my())
 return heading(avatar(p)+esc(p.name),own?btn('logout','Log out'):btn('friend:'+p.name,'Add friend'))+
  table(['Player','Games','Wins','Pick win %','ROI','Winnings'],[row(p,s),...(!own&&my()?[row(me(),mine)]:[])])+
  '<p>Achievements · '+([s.played&&'Debut',s.won&&'Champion',s.wins>=10&&'10 winning tickets',s.net>0&&'In the green'].filter(Boolean).join(' · ')||'Complete a daily Game to earn a badge.')+'</p>'+
  (!own&&my()?'<div class="box"><h3>Your head-to-head record</h3>'+both.filter(v=>v===1).length+' wins · '+both.filter(v=>v===-1).length+' losses · '+both.filter(v=>v===0).length+' ties</div>':'')+
  (own?'<div class="split"><div class="box"><h3>Account settings</h3><p>Choose your profile picture</p><div class="row">'+avatars.map((a,i)=>btn('avatar:'+i,a,i===p.avatar?'chosen':'')).join('')+'</div><p>'+link('wallet','Open wallet','more')+'</p></div><div class="box"><h3>Friends</h3><form id="friend" class="inline"><input required placeholder="Username" name="body"><button>Add</button></form>'+data.friends.filter(f=>f.b===my()&&f.status==='pending').map(f=>{const name=data.users.find(u=>u.id===f.a).name;return btn('friend:'+name,'Accept '+name)}).join('')+'<div class="row">'+friends().map(person).join('')+'</div></div></div>':'')+
  heading('Game history')+cards(games().filter(g=>g.players.some(r=>r.u===p.id)&&g.status==='completed'))
}
function wallet(){
 if(!my())return gated()
 return heading('Demo wallet')+'<div class="box"><h2 class="lime">'+money(me().balance)+'</h2><p>Simulated cash only. No deposits, withdrawals or coin purchases.</p></div>'+heading('Transactions')+table(['Time CT','Type','Game','Amount'],data.wallet.map(w=>tr([time(w.at,{dateStyle:'medium',timeStyle:'short'}),w.reason,esc(getRoom(w.g)?.name||'—'),money(w.cents)])))
}
function render(){
 const pages={home,games:()=>rooms(false),mine:()=>rooms(true),room,sports,bets,leaders,profile,wallet,invite:()=>gated()}
 const scrolls=[...document.querySelectorAll('.score-strip,.tabs,.scroll,nav')].map(n=>n.scrollLeft)
 root.innerHTML=nav()+ticker()+'<main class="wrap">'+(Object.hasOwn(pages,page)?pages[page]:home)()+'</main><footer class="wrap">RivalPicks · Simulated competition only. No real money or cash prizes. All times Central.</footer>'
 if($('#size'))$('#size').value=size
 document.querySelectorAll('.score-strip,.tabs,.scroll,nav').forEach((n,i)=>n.scrollLeft=scrolls[i]||0)
 if($('.chat'))$('.chat').scrollTop=$('.chat').scrollHeight
 clocks()
 if(page==='invite'&&!modal.open&&/^[a-fA-F0-9]{12}$/.test(arg))handle('code:'+arg)
}

function popup(title,body){
 delete modal.dataset.box
 modal.innerHTML=heading(title,btn('close',I('close'),'bare'))+body
 if(!modal.open)modal.showModal()
}
async function post(a){
 const r=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(a)})
 const result=await r.json()
 if(!r.ok)throw Error(result.error)
 return result.id
}
function go(hash){if(location.hash==='#'+hash)route();else location.hash=hash}
async function sendShare(text){
 const isLink=text.startsWith(location.origin+'/')
 if(isLink&&['localhost','127.0.0.1','[::1]'].includes(location.hostname))
   return popup('Share RivalPicks','<p>Keep this window open. Double-click <b>share-iphone.cmd</b> in the RivalPicks folder. Use Share on the new HTTPS page.</p>')
 if(navigator.share){
   try{await navigator.share(isLink?{title:'RivalPicks',url:text}:{text});return}
   catch(err){if(err.name==='AbortError')return}
 }
 try{await navigator.clipboard.writeText(text);show('Copied to clipboard')}
 catch{popup('Share','<input readonly value="'+esc(text)+'">')}
}
async function handle(raw){
 const [action,v]=raw.split(':')
 if(action==='close'){afterLogin='';modal.close();if(page==='invite')go('games');return}
 if(action==='rematch')return popup('Play again','<form id="rematch"><input type="hidden" name="game" value="'+v+'"><p>Create a private Game for tomorrow and invite the previous players.</p><button class="primary">Confirm $10 demo entry</button></form>')
 if(action==='how')return popup('How it works','<h3>1. Join a Game</h3><p>Spend $10 of demo cash to join 4–8 players. Fewer than four at midnight CT? Everyone gets a refund.</p><h3>2. Make your picks</h3><p>Start with 100 coins. Pick one event or combine up to eight different events in a parlay. Picks lock before the event starts.</p><h3>3. Win the pot</h3><p>Entries close at midnight and play ends after 11:59 PM CT. Once all results are in, the top balance wins. Ties split the pot.</p>'+btn('practice','Try a practice Game','primary'))
 if(action==='login'||action==='register'){
   const reg=action==='register'
   return popup(reg?'Create account':'Welcome back','<form id="'+action+'"><label>Username<input autocomplete="username" name="name" pattern="[a-zA-Z0-9_]{3,20}" required></label><label>Password<input autocomplete="'+(reg?'new':'current')+'-password" type="password" name="password" minlength="8" maxlength="128" placeholder="At least 8 characters" required></label><small>'+(reg?'Includes $100 in demo cash. No real money.':'Use your RivalPicks account.')+'</small><button class="primary">'+(reg?'Sign up':'Log in')+'</button>'+btn(reg?'login':'register',reg?'Already registered? Log in':'Create account','bare')+'</form>')
 }
 if(!my()&&['quick','create','code','join','exhibition','practice','friend'].includes(action)){afterLogin=raw;return handle('register')}
 if(['create','quick','code','join'].includes(action)){
   const g=getRoom(v)
   return popup({create:'Create private Game',quick:'Quick Join',code:'Join by code',join:esc(g?.name)}[action],'<form id="'+action+'">'+
     (action==='create'?'<label>Game name<input required name="name" maxlength="40" minlength="3"></label>':'')+
     (action==='code'?'<label>Access code<input name="code" value="'+esc(v)+'" required></label>':action==='join'?'<input type="hidden" name="game" value="'+g.id+'">':'<label>Game size<select name="cap">'+sizes()+'</select></label>')+
     '<p>Starts '+dateLabel(data.tomorrow)+' at 12:00 AM CT. You’ll start with 100 coins. Entry comes from your '+money(me().balance)+' demo balance.</p>'+(data.feed.odds==='No key'?'<small>Picks open when verified prices are available. Practice is available now.</small>':'')+'<button class="primary">Confirm $10 demo entry</button></form>')
 }
 if(action==='sendlink')return sendShare(location.origin+'/'+location.search)
 if(action==='share'){
   const g=getRoom(arg)
   const text=g.code&&g.status==='open'?location.origin+'/'+location.search+'#invite/'+g.code:g.type==='public'?location.href:g.name+' · '+g.players.map(p=>p.name+' '+coin(p.coins)).join(', ')
   await sendShare(text)
   return
 }
 if(action==='notes'){
   popup('Notifications',data.notes.map(n=>{
     const code=n.body.match(/ • Invite code ([A-F0-9]{12})$/)?.[1]
     return '<p>'+esc(n.body)+(code&&!getRoom(n.g)?' '+btn('code:'+code,'Join'):'')+'</p>'
   }).join('')||empty('No notifications yet.'))
   await post({action:'seen'});return
 }
 if(action==='exhibition'){
   const id=await post({action,game:v})
   modal.close()
   return go('sports/'+id)
 }
 if(action==='practice'){modal.close();return go('sports/'+await post({action}))}
 if(action==='finish'){await post({action,game:v});slip=[];return go('room/'+v)}
 if(action==='logout'){await post({action});afterLogin='';selected='';slip=[];return go('home')}
 if(action==='avatar'||action==='friend'||action==='invite'){
   await post({action,avatar:+v,body:v,to:v,game:arg})
   show(action==='avatar'?'Picture updated':action==='invite'?'Invite sent':'Friends updated');return refresh()
 }
 if(action==='box')return gameBox(v)
 if(action==='month'){month=v;return render()}
 if(action==='slate'){seasonView=false;date=v;league='NBA';return refresh()}
 if(action==='date'){
   seasonView=v==='Rest of Season'
   needsSeason=true
   date=v==='Tomorrow'?data.tomorrow:''
   return refresh()
 }
 if(action==='pick'){
   const [i,j]=v.split(','),e=data.slate[i],m=e.markets[j]
   if(!current()?.mine||current().status!=='active'||current().date!==data.date)return show('Select an active Game for this date first.')
   const exists=slip.some(l=>l.event===e.id&&l.key===m.key)
   slip=slip.filter(l=>l.event!==e.id)
   if(!exists){
     if(mode==='Straight')slip=[]
     if(slip.length>=8)return show('Eight picks maximum.')
     slip.push({...m,event:e.id,teamIds:e.teamIds,match:e.teams.join(' at ')})
   }
 }
 if(action==='remove')slip.splice(+v,1)
 if(action==='mode'){mode=v;if(mode==='Straight')slip=slip.slice(0,1)}
 if(action==='market')market=v
 if(action==='league')league=v
 if(action==='period')period=v
 if(action==='sort')sort=v
 if(action==='filter')filter=v
 if(action==='myFilter')myFilter=v
 if(action==='historyFilter')historyFilter=v
 render()
}
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-do]')
 if(el)handle(el.dataset.do).catch(err=>show(err.message))
})
document.addEventListener('change',e=>{
 if(e.target.id==='size'){size=e.target.value;render()}
 if(e.target.id==='game')go('sports'+(e.target.value?'/'+e.target.value:''))
 if(e.target.id==='club'){teamFilter=e.target.value;render()}
 if(e.target.id==='date'){seasonView=false;date=e.target.value;refresh().catch(err=>show(err.message))}
})
document.addEventListener('input',e=>{
 if(e.target.name==='stake'){
   amount=e.target.value
   const p=slip.reduce((a,l)=>a*l.price,1)
   $('#profit').textContent=(amount*(p-1)).toFixed(2)
   $('#total').textContent=slip.length?(amount*p).toFixed(2):'0.00'
 }
})
document.addEventListener('submit',async e=>{
 e.preventDefault()
 if(submitting)return
 submitting=true
 const action=e.target.id,a={action,...Object.fromEntries(new FormData(e.target))}
 if(a.cap)a.cap=Number(a.cap)
 if(action==='chat')a.game=page==='sports'?selected:arg
 if(action==='bet')Object.assign(a,{id:crypto.randomUUID(),stake:Number(amount),game:selected,legs:slip.map(({event,key,price})=>({event,key,price}))})
 try{
   const id=await post(a)
   modal.close()
   if(['join','quick','create','code','rematch'].includes(action)){go('room/'+id);return}
   if(action==='bet'){slip=[];show('Bet accepted. Odds locked.')}
   if(action==='friend')show('Friends updated')
   if(['register','login'].includes(action)){
     const next=afterLogin;afterLogin=''
     if(page==='invite')history.replaceState(null,'','#games')
     if(page==='invite')page='games'
     await refresh()
     if(next)await handle(next)
     return
   }
   await refresh()
 }catch(err){
   if(modal.open){
     modal.querySelector('.error')?.remove()
     modal.insertAdjacentHTML('beforeend','<p class="error">'+esc(err.message)+'</p>')
   }else show(err.message)
 }finally{submitting=false}
})
window.addEventListener('hashchange',route)
if(window.EventSource&&!location.hostname.endsWith('.trycloudflare.com')){
 const stream=new EventSource('/api/nba/stream')
 stream.addEventListener('update',event=>{
   const slate=JSON.parse(event.data)
   if(data&&slate.date===data.nba.date){
     data.nba=slate
     if(calendar&&slate.games.length)calendar[slate.date]=slate.games
   }
   if(!calendar||!calendar[slate.date])needsSeason=true
   if(data&&!document.hidden&&!submitting)refresh(true).catch(()=>show('Scoreboard reconnecting…'))
 })
}
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden&&data)refresh(true).catch(()=>show('Reconnecting…'))
})
setInterval(clocks,1000)
setInterval(()=>{if(!document.hidden)refresh(true).catch(()=>show('Connection interrupted. Retrying…'))},5000)
route()
