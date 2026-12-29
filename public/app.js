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
const tabs={picks:'Daily picks',standings:'Standings',history:'Pick history'};
$('help').innerHTML=icon('help',23);
function toast(message){
  clearTimeout(timer);
  $('message').textContent=message;
  timer=setTimeout(()=>$('message').textContent='',3200);
}
async function request(action,fields={}){
  const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,action,code:league?.code,day:league?.day,...fields})});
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
    if(action==='create')invite();
    if(action==='pick')toast('Your pick is locked in.');
  }catch(e){
    if(modal.open)$('error').textContent=e.message;
    else if(league)toast(e.message);
    else $('main').innerHTML=`<div class="panel stack"><p>${esc(e.message)}</p><button class="btn" data-do="demo">Open a new demo</button><button class="smallbtn" data-do="join">Join a league</button></div>`;
  }finally{busy=false}
}
function drawTeam(id){
  const [city,name,record]=teams[id];
  const chosen=(mine().pick||selected)===id;
  return `<button class="team${chosen?' selected':''}" data-do="select" data-id="${id}" aria-pressed="${chosen}" ${mine().pick||mine().out?'disabled':''}>
    ${chosen?`<span class="tick">${icon('check',15)}</span>`:''}${jersey(id)}
    <span class="city">${city}</span><b>${name}</b><small>${record}</small></button>`;
}
function games(){
  return `<div class="between title"><div class="row"><h2>Today’s matchups</h2><span class="count">6 games</span></div><span class="side-label">All times ET</span></div>
  <div class="grid">${slate(league.day).map(([a,b],i)=>`<div class="game">
    <div class="time">${icon('clock',15)} ${times[i]}</div>
    <div class="match">${drawTeam(a)}<span class="vs">VS</span>${drawTeam(b)}</div></div>`).join('')}</div>`;
}
function pick(){
  const p=mine(),id=p.pick||selected,host=league.me===0;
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
    return `<details class="panel" ${i===0?'open':''}><summary>Day ${r.day} &nbsp; · &nbsp; ${my?teams[my.team][1]+' — '+(my.won?'Win':r.reset?'Reinstated':'Loss'):'Spectating'}</summary>
      ${r.reset?'<p>Everyone missed. All players in this round advanced.</p>':''}
      ${r.games.map(g=>`<div class="between score"><span class="${g.a===g.winner?'win':''}">${teams[g.a][1]}</span><b>${g.score.join(' – ')}</b><span class="${g.b===g.winner?'win':''}">${teams[g.b][1]}</span></div>`).join('')}
      <p><strong>League picks</strong></p>
      ${r.picks.map(p=>`<div class="between score"><span>${esc(p.name)}</span><span class="${p.won?'win':'muted'}">${teams[p.team][1]} · ${p.won?'W':'L'}</span></div>`).join('')}</details>`;
  }).join('')||'<section class="panel">Results will appear here after the first day.</section>'}</div>`;
}
function render(){
  const l=league,p=mine();
  $('tabs').innerHTML=Object.entries(tabs).map(([id,label])=>`<button data-do="${id}" ${tab===id?'aria-current="page" class="on"':''}>${icon(id,19)}${label}</button>`).join('');
  $('user').innerHTML=avatar(p,l.me)+icon('down',16);
  const manage=`<section class="panel list"><h3>My leagues</h3>
    ${!l.demo&&l.day===1?'<button class="btn" data-do="invite">Invite friends</button>':''}
    <button class="smallbtn" data-do="create">${icon('plus')} Create league</button><button class="smallbtn" data-do="join">Join with code</button>
    <button class="link" data-do="profile">Switch leagues</button></section>`;
  const end=`<section class="panel center stack">${icon('standings',48)}<h2>${esc(l.champion)} wins!</h2><p>Last player standing after ${l.day} days.</p><button class="btn" data-do="history">See final results</button><button class="smallbtn" data-do="${l.demo?'demo':'create'}">${l.demo?'Play a new demo':'Create a new league'}</button></section>`;
  $('main').innerHTML=`<section class="hero"><div class="tag">${icon('ball',18)} NBA Knockout <span>${l.demo?'Demo league':'Private league'}</span></div>
    <button class="league" data-do="profile" aria-label="Switch leagues, current league ${esc(l.name)}"><h1>${esc(l.name)}</h1>${icon('down',21)}</button>
    <div class="meta"><span>${icon('day')} Day ${l.day}</span><span>${icon('people',20)} ${alive().length} of ${l.players.length} remaining</span>
    <span class="${p.out?'':'active'}">${p.out?'Eliminated':l.champion?'Champion':'You’re in'}</span></div></section>
    <div class="layout"><div>${tab==='history'?history():tab==='standings'?standings():l.champion?end:games()}</div>
    <aside>${tab==='picks'&&!l.champion?pick():''}${tab==='picks'?standings(true):''}${manage}</aside></div>`;
}
function show(title,body){
  modal.innerHTML=`<div class="between"><h2 id="dialog-title">${esc(title)}</h2><button data-do="close" aria-label="Close">${icon('close',24)}</button></div>
  <div class="list">${body}<div id="error" class="error" role="alert"></div></div>`;
  if(!modal.open)modal.showModal();
}
function invite(){
  show('Invite friends',`<p>Friends with access to this site can join <strong>${esc(league.name)}</strong> before you simulate day 1.</p>
    <strong class="center code">${league.code}</strong><button class="btn" data-do="copy">Copy invitation link</button>
    <p class="muted">Or choose “Join with code” and enter this code. Use a separate browser or device per player.</p>`);
}
function form(action,code=''){
  const create=action==='create';
  show(create?'Create a league':'Join a league',`<form class="list" id="${action}">
    <label>Your display name<input required name="host" maxlength="22" value="${esc(localStorage.getItem('fm.name')||'')}" placeholder="Display name"></label>
    ${create?'<label>League name<input required name="name" maxlength="36" placeholder="Friday Night Hoops"></label>':`<label>League code<input required name="code" maxlength="8" minlength="8" placeholder="8-character code" value="${esc(code)}"></label>`}
    <p class="muted">${create?'Invite 1–23 friends. As host, simulate each day after all picks are locked.':'League membership is tied to this browser.'} Games are simulated.</p>
    <button class="btn" type="submit">${create?'Create league':'Join league'}</button></form>`);
}
function results(){
  const r=league.history[0],p=r.picks.find(p=>p.name===mine().name);
  const title=league.champion?league.champion+' wins!':r.reset?'Everyone gets another shot':p?p.won?'You survived!':'You’re out':'Day '+r.day+' results';
  const game=p&&r.games.find(g=>[g.a,g.b].includes(p.team));
  show(title,`<div class="center stack">${game?jersey(p.team)+`<strong>${game.a} ${game.score[0]} – ${game.score[1]} ${game.b}</strong>`:icon('standings',40)}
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
  <li>After all active players lock in, the host simulates the day. The demo fills the other seats with computer players.</li>
  <li>A loss knocks you out. If everyone loses, all players from that round move on.</li><li>The last remaining player wins.</li></ol>
  <p class="muted">Games, times, records and results are simulated. No live scores or real-world deadlines.</p><button class="btn" data-do="close">Got it</button>`;
document.addEventListener('submit',event=>{
  event.preventDefault();
  const fields=Object.fromEntries(new FormData(event.target));
  if(fields.code) fields.code=fields.code.trim().toUpperCase();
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
  if(Object.hasOwn(tabs,action)){
    tab=action;modal.close();render();window.scrollTo(0,0);return;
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
  if(!league||league.demo||league.champion||busy||modal.open||document.hidden)return;
  const before=league;
  try{
    const data=await request('read');
    if(league!==before||busy||modal.open||JSON.stringify(data)===JSON.stringify(before))return;
    const advanced=data.history.length!==before.history.length;
    league=data;
    if(advanced||mine().pick)selected='';
    render();
    if(advanced)results();
  }catch{toast('Unable to refresh. Retrying…')}
}
const last=localStorage.getItem('fm.last');
const joinCode=new URLSearchParams(location.search).get('join');
if(joinCode)window.history.replaceState(null,'','/');
if(joinCode&&saved[joinCode])await change('read',{code:joinCode});
else {
  if(last)await change('read',{code:last});
  else await change('demo',{host:'Alex Morgan'});
  if(joinCode)form('join',joinCode);
}
setInterval(refresh,5000);
