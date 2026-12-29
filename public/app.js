import {teams,slate,times} from './teams.js';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const paths={
  picks:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  standings:'<path d="M6 3h12v6a6 6 0 0 1-12 0zM6 5H2v2q0 5 5 5m11-7h4v2q0 5-5 5M12 15v5m-5 1h10"/>',
  history:'<path d="M3 5v5h5M3 10a9 9 0 1 1 2 8M12 7v5l3 2"/>',
  help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4.5 2.6Q12 12.5 12 14m0 3v.1"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  close:'<path d="M6 6l12 12M6 18 18 6"/>',
  lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  schedule:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M8 15h3"/>',
  day:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  people:'<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a7 6 0 0 1 14 0v1M16 5a3 3 0 0 1 0 6m2 3q4 1 4 6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check:'<path d="m5 12 5 5 9-10"/>',
  ball:'<circle cx="12" cy="12" r="10"/><g transform="rotate(-35 12 12)"><path d="M2 12h20M12 2v20M6 4q7 8 0 16M18 4q-7 8 0 16"/></g>',
  plus:'<path d="M5 12h14M12 5v14"/>'
};
const icon=(id,size=18)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${paths[id]}</svg>`;
function jersey(id) {
  const [,,,color,accent,number]=teams[id];
  const dark=['LAL','IND','MEM'].includes(id);
  const text=dark?'#1c2341':'#fff';
  const trim=dark?accent:accent==='#13151e'?'white':accent;
  return `<svg viewBox="0 0 92 96" aria-hidden="true" class="jersey">
    <path fill="${color}" d="M12 7 33 1Q46 10 59 1L80 7Q74 30 87 37L82 91Q46 98 10 91L5 37Q18 30 12 7Z"/>
    <path fill="#000" opacity=".25" d="M32 2Q46 9 60 2Q46 34 32 2"/>
    <path fill="none" stroke="${trim}" stroke-width="3.4" d="M32 2Q46 33 60 2M14 7Q20 29 6 38M78 7Q72 29 86 38M10 42 14 90M82 42 78 90"/>
    <path fill="#fff" opacity=".12" d="M19 7 28 4 23 90H16ZM40 21 50 21 70 91H61Z"/>
    <path fill="#000" opacity=".13" d="M20 43 26 92 17 92ZM72 20 77 91 63 93ZM36 74 39 93H30Z"/>
    <g text-anchor="middle" font-family="Impact,Arial,sans-serif" font-weight="900">
      <text x="46" y="39" fill="${text}" font-size="14" letter-spacing="1">${id}</text>
      <text x="46" y="72" stroke="${trim}" stroke-width="1.6" paint-order="stroke" fill="${text}" font-size="34">${number}</text>
    </g>
    <path stroke="#fff" opacity=".65" stroke-width="2" d="M61 85h9"/>
  </svg>`;
}
const colors=[['#ffdfcd','#9d340c'],['#dce6ff','#344fab'],['#e8ddff','#6743a3'],['#d4f3ec','#13665e'],['#ffedbb','#854a10']];
function avatar(p,i){
  const [bg,fg]=colors[i%colors.length];
  return `<span class="avatar" style="background:${bg};color:${fg}">${esc(p.name.split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase())}</span>`;
}
let league,selected='',tab='picks',busy=false,timer;
const modal=$('modal');
const saved=JSON.parse(localStorage.getItem('fm.rooms')||'{}');
const key=localStorage.getItem('fm.key')||Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
localStorage.setItem('fm.key',key);
const mine=()=>league.players[league.me];
const alive=()=>league.players.filter(p=>!p.out);
const ready=()=>alive().length>1 && alive().every(p=>p.pick||p.locked||(league.demo&&p!==mine()));
const tabs={picks:'Daily picks',schedule:'Schedule',standings:'Standings',history:'Pick history'};
$('help').innerHTML=icon('help',23);
function toast(message){
  clearTimeout(timer);
  $('message').textContent=message;
  timer=setTimeout(()=>$('message').textContent='',3200);
}
async function request(action,fields={}){
  const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,action,code:league?.code,day:league?.day,date:league?.date,...fields})});
  if(!res.headers.get('content-type')?.includes('application/json')) throw Error('Unable to reach the league. Reload to try again.');
  const data=await res.json();
  if(!res.ok) throw Error(data.error);
  return data;
}
async function change(action,fields={}){
  if(busy)return;
  busy=true;
  try{
    const data=await request(action,fields);
    league=data;
    selected='';
    saved[data.code]=data.name;
    localStorage.setItem('fm.rooms',JSON.stringify(saved));
    localStorage.setItem('fm.last',data.code);
    if(fields.host) localStorage.setItem('fm.name',fields.host.trim());
    modal.close();
    tab='picks';
    render();
    window.scrollTo(0,0);
    if(action==='advance')results();
    if(action==='create'||(action==='live'&&fields.invite&&league.board?.games.every(g=>g.tip>Date.now())))invite();
    if(action==='live')localStorage.setItem('fm.nbaOpened','yes');
    if(action==='pick')toast('Your pick is locked in.');
  }catch(e){
    if(modal.open)$('error').textContent=e.message;
    else if(league)toast(e.message);
    else $('main').innerHTML=`<div class="panel stack"><p>${esc(e.message)}</p><button class="btn" data-do="demo">Open a new demo</button><button class="smallbtn" data-do="join">Join a league</button></div>`;
  }finally{busy=false}
}
let calendar,shownDate='',filterTeam='',viewBoard,calendarBusy=false;
const chicago={timeZone:'America/Chicago'};
const ct=(ms,seconds=false)=>new Date(ms).toLocaleTimeString('en-US',{...chicago,hour:'numeric',minute:'2-digit',...(seconds?{second:'2-digit'}:{})});
const dateLabel=date=>new Date(date+'T17:00Z').toLocaleDateString('en-US',{...chicago,weekday:'short',month:'short',day:'numeric'});
const calendarToday=()=>new Intl.DateTimeFormat('sv-SE',chicago).format(new Date());
function nbaLink(g,date){
  const url=g.id?'https://www.nba.com/game/'+g.id:'https://www.nba.com/games?date='+date;
  return `<a class="link" href="${url}" target="_blank" rel="noopener noreferrer">${g.id?'NBA.com game':'NBA.com schedule'}</a>`;
}
function feedNote(board){
  if(!board)return '';
  if(board.incomplete)return 'An NBA result is missing. Results are on hold.';
  if(board.source==='schedule'&&board.games.some(g=>g.score))return 'NBA.com box scores · Scoreboard unavailable. Checking for updates.';
  if(board.source==='schedule')return 'Showing the imported schedule. NBA.com is unavailable. No live results until it reconnects.';
  if(board.source==='stale')return 'Live feed interrupted. Showing the last NBA.com update. Retrying automatically.';
  return `NBA.com · Checked ${ct(board.checked,true)} CT`;
}
function statusText(g){
  if(g.state==='live')return 'Live · '+esc(g.detail||'In progress');
  if(g.state==='final')return 'Final';
  if(g.state==='void')return 'Postponed or canceled';
  if(g.state==='pending'||g.tip<=Date.now())return 'Awaiting NBA update';
  return ct(g.tip)+' CT';
}
function daily(){
  const board=league.board;
  if(!board)return '<section class="panel">The regular season is over. View the schedule for past games.</section>';
  const {games,date}=board;
  return `<div class="between title"><h2>${dateLabel(date)}</h2><button class="link" data-do="schedule">Full schedule</button></div>
    <p class="feed ${board.source==='nba'?'':'paused'}">${games.length} games · ${feedNote(board)}</p>
    <div class="grid">${games.map(g=>{
      const closed=g.state!=='scheduled'||g.tip<=Date.now();
      const badge=(i)=>g.score?.[i]!=null?`<strong class="points">${g.score[i]}</strong>`:i?'Home':'Away';
      return `<div class="game"><div class="time ${g.state==='live'?'win':''}">${icon('clock',15)} ${statusText(g)}</div>
      <div class="match">${drawTeam(g.a,closed,badge(0))}<span class="vs">AT</span>${drawTeam(g.b,closed,badge(1))}</div>
      ${nbaLink(g,date)}</div>`;
    }).join('')}</div>`;
}
function livePick(p,id){
  const game=league.board?.games.find(g=>[g.a,g.b].includes(id));
  const canPick=league.board?.games.some(g=>g.state==='scheduled'&&g.tip>Date.now());
  const heading=p.out?'Eliminated':id?teams[id][0]+' '+teams[id][1]:canPick?'Choose a winner':'Picks closed';
  const note=p.out?'Follow the league standings.':p.pick?'Locked · '+(game?statusText(game):'Waiting for results'):
    id?'Confirm before tipoff.':canPick?'Each game closes at its listed tipoff.':league.date?'Waiting for NBA finals.':'Regular season complete.';
  return `<section class="panel" id="pick"><h3 class="row">${icon('picks',22)} Your pick</h3>
    <div class="slot center ${id?'chosen':''}">${id?jersey(id):icon('ball',32)}<strong>${heading}</strong><p>${note}</p></div>
    ${p.out||p.pick||!canPick?'<button class="smallbtn" data-do="standings">Standings</button>':
      `<button class="btn" data-do="lock" ${!game||game.tip<=Date.now()||game.state!=='scheduled'?'disabled':''}>${icon('lock')} Lock pick</button>`}</section>`;
}
async function loadCalendar(){
  if(calendarBusy||tab!=='schedule')return;
  calendarBusy=true;
  const requested=shownDate;
  try{
    if(!calendar||Date.now()-calendar.loaded>300000){
      calendar=await request('calendar');
      calendar.loaded=Date.now();
    }
    if(!shownDate)shownDate=league.date||Object.keys(calendar.days).sort().find(d=>d>=calendarToday())||'2027-04-11';
    const date=shownDate;
    const data=calendar.days[date]?await request('scores',{date}):null;
    if(tab==='schedule'&&date===shownDate){
      viewBoard=data;
      const el=$('schedule-content');
      if(el)el.innerHTML=scheduleContent();
      else render();
    }
  }catch{
    if(tab==='schedule')toast('Schedule unavailable. Trying again shortly.');
  }finally{
    calendarBusy=false;
    if(requested&&requested!==shownDate)loadCalendar();
  }
}
function scheduleContent(){
  const matches=g=>!filterTeam||[g.a,g.b].includes(filterTeam);
  const all=Object.keys(calendar.days).sort().filter(d=>calendar.days[d].some(matches));
  const before=all.filter(d=>d<shownDate).at(-1),after=all.find(d=>d>shownDate);
  const selected=viewBoard?.date===shownDate?viewBoard:null;
  const games=(selected?.games||calendar.days[shownDate]||[]).filter(matches);
  return `<div class="between date-nav"><button data-do="date" data-id="${before||''}" ${before?'':'disabled'}>Previous</button>
    <strong>${dateLabel(shownDate)}</strong><button data-do="date" data-id="${after||''}" ${after?'':'disabled'}>Next</button></div>
    <p class="feed">${selected?feedNote(selected):calendar.days[shownDate]?'Checking NBA.com…':'No games scheduled.'}</p>
    ${games.map(g=>`<div class="fixture"><div><b>${teams[g.a][1]} at ${teams[g.b][1]}</b>
      <div class="muted">${statusText(g)} ${g.score?' · '+g.score.join(' – '):''}</div></div>${nbaLink(g,shownDate)}</div>`).join('')||'<p class="hint">No matchups for this filter. Try another date.</p>'}
    ${league.live&&league.date===shownDate?'<button class="btn" data-do="picks">Go to daily picks</button>':''}
    ${filterTeam?`<details><summary>${teams[filterTeam][1]} · ${all.length} games</summary>${all.map(d=>{
      const g=calendar.days[d].find(matches);
      return `<button class="fixture" data-do="date" data-id="${d}">${dateLabel(d)} <span>${g.a} at ${g.b}</span></button>`;
    }).join('')}</details>`:''}`;
}
function schedulePage(){
  if(!calendar||!shownDate)return '<section class="panel">Loading the NBA schedule…</section>';
  const options=Object.keys(teams).sort((a,b)=>teams[a][0].localeCompare(teams[b][0]));
  return `<section class="panel list"><h2>2026–27 NBA schedule</h2><div class="filters">
    <label>Game date<input type="date" id="date" min="2026-10-20" max="2027-04-11" value="${shownDate}"></label>
    <label>Team<select id="team"><option value="">All 30 teams</option>${options.map(c=>`<option value="${c}" ${filterTeam===c?'selected':''}>${teams[c][0]} ${teams[c][1]}</option>`).join('')}</select></label></div>
    <div id="schedule-content">${scheduleContent()}</div></section>`;
}
function showDay(date){
  if(!date||date<'2026-10-20'||date>'2027-04-11')return;
  shownDate=date;viewBoard=null;render();loadCalendar();
}
document.addEventListener('change',e=>{
  if(e.target.id==='date')showDay(e.target.value);
  if(e.target.id==='team'){
    filterTeam=e.target.value;
    const dates=Object.keys(calendar.days).sort().filter(d=>calendar.days[d].some(g=>[g.a,g.b].includes(filterTeam)));
    showDay(dates.find(d=>d>=shownDate)||dates.at(-1)||shownDate);
  }
});

function drawTeam(id,closed=false,label){
  const [city,name,record]=teams[id];
  const chosen=(mine().pick||selected)===id;
  return `<button class="team${chosen?' selected':''}" data-do="select" data-id="${id}" aria-pressed="${chosen}" ${closed||mine().pick||mine().out?'disabled':''}>
    ${chosen?`<span class="tick">${icon('check',15)}</span>`:''}${jersey(id)}
    <span class="city">${city}</span><b>${name}</b><small>${label??record}</small></button>`;
}
function games(){
  if(league.live)return daily();
  return `<div class="between title"><div class="row"><h2>Today’s matchups</h2><span class="count">6 games</span></div><span class="side-label">All times ET</span></div>
  <div class="grid">${slate(league.day).map(([a,b],i)=>`<div class="game">
    <div class="time">${icon('clock',15)} ${times[i]}</div>
    <div class="match">${drawTeam(a)}<span class="vs">VS</span>${drawTeam(b)}</div></div>`).join('')}</div>`;
}
function pick(){
  const p=mine(),id=p.pick||selected,host=league.me===0;
  if(league.live)return livePick(p,id);
  const heading=p.out?'Eliminated on day '+p.out:id?teams[id][0]+' '+teams[id][1]:'No pick yet';
  const sub=p.out?'Follow the remaining players.':p.pick?'Locked for day '+league.day:id?'Selected for day '+league.day:'Select a team from today’s games.';
  let action=`<button class="btn" data-do="lock" ${id?'':'disabled'}>${icon('lock')} Lock pick</button>`;
  if(p.pick||p.out){
    if(host&&ready())action='<button class="btn" data-do="advance">Simulate day '+league.day+'</button>';
    else if(host&&league.players.length===1)action='<button class="btn" data-do="invite">Invite friends</button>';
    else action=`<button class="smallbtn" data-do="standings">${ready()?'Waiting for host':alive().filter(a=>a.locked).length+' of '+alive().length+' picks in'}</button>`;
  }
  return `<section class="panel" id="pick"><h3 class="row"><span class="accent">${icon('picks',22)}</span>Your pick</h3>
  <div class="slot center ${id?'chosen':''}">${id?jersey(id):`<span class="empty">${icon('ball',38)}</span>`}<strong>${esc(heading)}</strong><p>${sub}</p></div>${action}</section>`;
}
function standings(short=false){
  const list=league.players.map((p,i)=>({...p,i})).sort((a,b)=>Number(!!a.out)-Number(!!b.out)||b.out-a.out||b.wins-a.wins);
  return `<section class="panel"><div class="between"><h3 class="row"><span class="accent">${icon('standings',21)}</span>Standings</h3>
    ${short?'<button class="link" data-do="standings">View all</button>':`<span class="muted">${alive().length} still in</span>`}</div>
    <div class="players">${list.slice(0,short?5:24).map(p=>`<div class="player">
      ${avatar(p,p.i)}<span class="name">${esc(p.name)} ${league.me===p.i?'<span class="you">You</span>':''}</span>
      ${short?'':`<span class="muted">${p.wins} W</span>`}
      <span class="status ${p.out?'out':''}">${p.out?'Out · D'+p.out:league.champion?'Champion':short?'Active':p.locked?'Locked':'Picking'}</span></div>`).join('')}</div></section>`;
}
function history(){
  return `<div class="stack"><h2>Pick history</h2>${league.history.map((r,i)=>{
    const my=r.picks.find(p=>p.name===mine().name);
    return `<details class="panel" ${i===0?'open':''}><summary>${r.date?dateLabel(r.date):"Day "+r.day} &nbsp; · &nbsp; ${my?(my.team?teams[my.team][1]:'No pick')+' — '+(my.won?'Win':my.voided?'Void':r.reset?'Reinstated':'Loss'):'Spectating'}</summary>
      ${r.reset?'<p>Everyone missed. All players in this round advanced.</p>':''}
      ${r.games.map(g=>`<div class="between score"><span class="${g.a===g.winner?'win':''}">${teams[g.a][1]}</span><b>${g.score?g.score.join(' – '):'Void'}${r.date?'<br>'+nbaLink(g,r.date):''}</b><span class="${g.b===g.winner?'win':''}">${teams[g.b][1]}</span></div>`).join('')}
      <p><strong>League picks</strong></p>
      ${r.picks.map(p=>`<div class="between score"><span>${esc(p.name)}</span><span class="${p.won?'win':'muted'}">${p.team?teams[p.team][1]:'No pick'} · ${p.voided?'Void':p.won?'W':'L'}</span></div>`).join('')}</details>`;
  }).join('')||'<section class="panel">Results will appear here after the first day.</section>'}</div>`;
}
function render(){
  const l=league,p=mine();
  $('tabs').innerHTML=Object.entries(tabs).map(([id,label])=>`<button data-do="${id}" ${tab===id?'aria-current="page" class="on"':''}>${icon(id,19)}${label}</button>`).join('');
  $('user').innerHTML=avatar(p,l.me)+icon('down',16);
  const manage=`<section class="panel list"><h3>My leagues</h3>
    ${!l.demo&&l.day===1&&(!l.live||l.board?.games.every(g=>g.tip>Date.now()))?'<button class="btn" data-do="invite">Invite friends</button>':''}
    <button class="smallbtn" data-do="create">${icon('plus')} Create league</button><button class="smallbtn" data-do="join">Join with code</button>
    <button class="link" data-do="profile">Switch leagues</button></section>`;
  const end=`<section class="panel center stack">${icon('standings',48)}<h2>${esc(l.champion)} wins!</h2><p>Last player standing after ${l.day} days.</p><button class="btn" data-do="history">See final results</button><button class="smallbtn" data-do="${l.demo?'demo':'create'}">${l.demo?'Play a new demo':'Create a new league'}</button></section>`;
  $('main').innerHTML=`<section class="hero"><div class="tag">${icon('ball',18)} NBA Knockout <span>${l.live?'NBA · 2026–27':l.demo?'Demo league':'Practice league'}</span></div>
    <button class="league" data-do="profile" aria-label="Switch leagues, current league ${esc(l.name)}"><h1>${esc(l.name)}</h1>${icon('down',21)}</button>
    <div class="meta"><span>${icon('day')} Day ${l.day}</span><span>${icon('people',20)} ${alive().length} of ${l.players.length} remaining</span>
    <span class="${p.out?'':'active'}">${p.out?'Eliminated':l.champion?'Champion':'You’re in'}</span></div></section>
    <div class="layout"><div>${tab==='schedule'?schedulePage():tab==='history'?history():tab==='standings'?standings():l.champion?end:games()}</div>
    <aside>${tab==='picks'&&!l.champion?pick():''}${tab==='picks'?standings(true):''}${manage}</aside></div>`;
}
function show(title,body){
  modal.innerHTML=`<div class="between"><h2 id="dialog-title">${esc(title)}</h2><button data-do="close" aria-label="Close">${icon('close',24)}</button></div>
  <div class="list">${body}<div id="error" class="error" role="alert"></div></div>`;
  if(!modal.open)modal.showModal();
}
function invite(){
  show('Invite friends',`<p>Friends with access to this site can join <strong>${esc(league.name)}</strong> ${league.live?'before the first tipoff.':'before you simulate day 1.'}</p>
    <strong class="center code">${league.code}</strong><button class="btn" data-do="copy">Copy invitation link</button>
    <p class="muted">Or choose “Join with code” and enter this code. Use a separate browser or device per player.</p>`);
}
function form(action,code=''){
  const create=action==='create';
  show(create?'Create an NBA league':'Join a league',`<form class="list" id="${action}">
    <label>Your display name<input required name="host" maxlength="22" value="${esc(localStorage.getItem('fm.name')||'')}" placeholder="Display name"></label>
    ${create?'<label>League name<input required name="name" maxlength="36" placeholder="Friday Night Hoops"></label>':`<label>League code<input required name="code" maxlength="8" minlength="8" placeholder="8-character code" value="${esc(code)}"></label>`}
    <p class="muted">${create?'Invite friends before tipoff. Picks close at each game’s start. Missed picks count as losses.':'League membership is tied to this browser.'}</p>
    <button class="btn" type="submit">${create?'Create league':'Join league'}</button></form>`);
}
function results(){
  const r=league.history[0],p=r.picks.find(p=>p.name===mine().name);
  const title=league.champion?league.champion+' wins!':r.reset?'Everyone gets another shot':p?p.won?'You survived!':p.voided?'Your game was voided':'You’re out':'Day '+r.day+' results';
  const game=p&&r.games.find(g=>[g.a,g.b].includes(p.team));
  show(title,`<div class="center stack">${game?.score?jersey(p.team)+`<strong>${game.a} ${game.score[0]} – ${game.score[1]} ${game.b}</strong>`:icon('standings',40)}
    <p>${r.reset?'Nobody picked a winner. All players from today move on.':`${alive().length} of ${league.players.length} players remain after day ${r.day}.`}</p></div>
    <button class="btn" data-do="close">${league.champion?'See champion':'Continue to day '+league.day}</button><button class="link" data-do="history">See all picks and scores</button>`);
}
function profile(){
  show('My leagues',`<p>Playing as <strong>${esc(mine().name)}</strong> in ${esc(league.name)}.</p>
    <button class="btn" data-do="create">Create league</button><button class="smallbtn" data-do="join">Join with code</button>
    ${Object.entries(saved).reverse().map(([code,name])=>`<button class="choice ${code===league.code?'current':''}" data-do="open" data-id="${code}">${icon('ball')}${esc(name)}${code===league.code?icon('check'):''}</button>`).join('')}
    <button class="link" data-do="demo">Start a new demo</button><p class="muted">Your seat is saved in this browser. Keep your site data to stay signed in.</p>`);
}
const rules=`<ol><li>Pick one NBA team to win each day. You can reuse teams.</li><li>Lock your pick to make it final. Other players’ picks stay hidden until results.</li>
  <li>NBA leagues use NBA.com scores. Pick before your game starts. Missing a pick counts as a loss. A postponed game protects your spot.</li>
  <li>A loss knocks you out. If everyone loses, all players from that round move on.</li><li>The last remaining player wins.</li></ol>
  <p class="muted">NBA results update after all games finish. Times are Central. Demo and practice leagues use simulated results.</p><button class="btn" data-do="close">Got it</button>`;
document.addEventListener('submit',event=>{
  event.preventDefault();
  const fields=Object.fromEntries(new FormData(event.target));
  if(fields.code) fields.code=fields.code.trim().toUpperCase();
  if(event.target.id==='create')return change('live',{...fields,invite:true});
  change(event.target.id,fields);
});
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-do]');
  if(!button||busy)return;
  const {do:action,id}=button.dataset;
  if(action==='close')return modal.close();
  if(action==='rules')return show('How to play',rules);
  if(action==='demo')return change('demo',{host:localStorage.getItem('fm.name')||'Alex Morgan'});
  if(action==='create'||action==='join')return form(action);
  if(!league)return;
  if(action==='date')return showDay(id);
  if(Object.hasOwn(tabs,action)){
    tab=action;modal.close();render();if(tab==='schedule')loadCalendar();window.scrollTo(0,0);return;
  }
  if(action==='select'){
    selected=selected===id?'':id;
    render();
    document.querySelector('[data-id="'+id+'"]')?.focus({preventScroll:true});
  }
  if(action==='lock')show('Lock your pick?',`<div class="center">${jersey(selected)}<strong>${teams[selected][0]} ${teams[selected][1]}</strong></div><p>You can’t change your pick once it’s locked for day ${league.day}.</p><button class="btn" data-do="confirm">${icon('lock')} Confirm pick</button><button class="link" data-do="close">Keep choosing</button>`);
  if(action==='confirm')change('pick',{team:selected});
  if(action==='advance')change('advance');
  if(action==='profile')profile();
  if(action==='open')change('read',{code:id});
  if(action==='invite')invite();
  if(action==='copy'){
    try{
      await navigator.clipboard.writeText(location.origin+'/?join='+league.code);
      button.textContent='Link copied';
    }catch{$('error').textContent='Copy the league code above to share it.'}
  }
});
async function refresh(){
  if(!league||league.demo||league.champion||busy||modal.open||document.hidden||refresh.pending)return;
  refresh.pending=true;
  const before=league;
  try{
    const data=await request('read');
    if(league!==before||busy||modal.open||JSON.stringify(data)===JSON.stringify(before))return;
    const advanced=data.history.length!==before.history.length;
    league=data;
    if(advanced||mine().pick||data.date!==before.date)selected='';
    if(tab==='schedule'&&!advanced)return;
    render();
    if(advanced)results();
  }catch{toast('Unable to refresh. Retrying…')}finally{refresh.pending=false}
}
const last=localStorage.getItem('fm.last');
const joinCode=new URLSearchParams(location.search).get('join');
if(joinCode)window.history.replaceState(null,'','/');
if(joinCode&&saved[joinCode])await change('read',{code:joinCode});
else {
  if(last)await change('read',{code:last});
  if(!last||(!joinCode&&league?.demo&&!localStorage.getItem('fm.nbaOpened'))){
    await change('live',{name:'NBA Knockout',host:localStorage.getItem('fm.name')||'Alex Morgan'});

  }
  if(joinCode)form('join',joinCode);
}
setInterval(refresh,5000);
setInterval(()=>{if(!document.hidden&&tab==='schedule')loadCalendar()},30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){refresh();loadCalendar()}});
