import {nba,nextDate,centralDay,syncLive,lockLive} from './nba.js';
import {create,join,play,view,requireRule} from './game.js';

// Keep each room in one row. Concurrent writes retry against the winning revision.
export async function api(request,db,feed=nba,clock=Date.now){
  const reply=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
  if(request.method!=='POST' || request.headers.get('content-type')!=='application/json') return reply({error:'Expected a JSON request.'},400);
  try{
    const {action,key,name,host,code,team,day,date}=await request.json();
    requireRule(typeof key==='string' && /^[a-f0-9]{64}$/.test(key),'Invalid browser session.');
    if(action==='calendar')return reply(await feed.calendar());
    if(action==='scores'){
      const {days}=await feed.calendar();
      requireRule(typeof date==='string'&&Object.hasOwn(days,date),'No games on this date.');
      return reply(await feed.board(date));
    }
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
    const id=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
    if(['live','create','demo'].includes(action)){
      const demo=action==='demo';
      const room=create(demo?'Windy City League':name,host,id,demo);
      let board;
      if(action==='live'){
        room.live=true;
        const {days}=await feed.calendar();
        room.date=nextDate(centralDay(clock()),'',days);
        board=await syncLive(room,feed.board,clock,days);
      }
      const invite=Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x%32]).join('');
      await db.prepare('INSERT INTO leagues(code,state) VALUES(?,?)').bind(invite,JSON.stringify(room)).run();
      return reply({...view(room,id,invite),board});
    }
    requireRule(typeof code==='string' && /^[A-Z2-9]{8}$/.test(code),'Check your 8-character league code.');
    for(let tries=0;tries<5;tries++){
      const row=await db.prepare('SELECT revision,state FROM leagues WHERE code=?').bind(code).first();
      requireRule(row,'No league found. Check your code.');
      const room=JSON.parse(row.state);
      let board;
      if(room.live){
        if(action!=='join')requireRule(room.players.some(p=>p.key===id),'Join with a code first.');
        const {days}=await feed.calendar();
        board=await syncLive(room,feed.board,clock,days);
        if(action==='join'){
          requireRule(board?.games.length && board.games.every(g=>g.tip>clock()&&g.state==='scheduled'),'Joining closes at the first tipoff.');
          join(room,host,id);
        }else if(action==='pick')lockLive(room,id,day,date,team,board,clock());
        else requireRule(action==='read','Live results come from NBA.com only.');
        if(action==='read' && JSON.stringify(room)===row.state)return reply({...view(room,id,code),board});
      }else{
        if(action==='read')return reply(view(room,id,code));
        if(action==='join')join(room,host,id);
        else play(room,id,action,day,team);
      }
      const result=await db.prepare('UPDATE leagues SET state=?,revision=revision+1 WHERE code=? AND revision=?')
        .bind(JSON.stringify(room),code,row.revision).run();
      if(result.meta.changes===1) return reply({...view(room,id,code),board});
    }
    return reply({error:'The league is busy. Try again.'},409);
  }catch(e){
    if(e instanceof RangeError) return reply({error:e.message},400);
    return reply({error:'Could not process this request. Try again.'},500);
  }
}
