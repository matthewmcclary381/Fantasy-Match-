import {create,join,play,view,requireRule} from './game.js';

// Keep each room in one row. Concurrent writes retry against the winning revision.
export async function api(request,db){
  const reply=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
  if(request.method!=='POST' || request.headers.get('content-type')!=='application/json') return reply({error:'Expected a JSON request.'},400);
  try{
    const {action,key,name,host,code,team,day}=await request.json();
    requireRule(typeof key==='string' && /^[a-f0-9]{64}$/.test(key),'Invalid browser session.');
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
    const id=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
    if(action==='create'||action==='demo'){
      const demo=action==='demo';
      const room=create(demo?'Windy City League':name,host,id,demo);
      const invite=Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x%32]).join('');
      await db.prepare('INSERT INTO leagues(code,state) VALUES(?,?)').bind(invite,JSON.stringify(room)).run();
      return reply(view(room,id,invite));
    }
    requireRule(typeof code==='string' && /^[A-Z2-9]{8}$/.test(code),'Check your 8-character league code.');
    for(let tries=0;tries<5;tries++){
      const row=await db.prepare('SELECT revision,state FROM leagues WHERE code=?').bind(code).first();
      requireRule(row,'No league found. Check your code.');
      const room=JSON.parse(row.state);
      if(action==='read') return reply(view(room,id,code));
      if(action==='join') join(room,host,id);
      else play(room,id,action,day,team);
      const result=await db.prepare('UPDATE leagues SET state=?,revision=revision+1 WHERE code=? AND revision=?')
        .bind(JSON.stringify(room),code,row.revision).run();
      if(result.meta.changes===1) return reply(view(room,id,code));
    }
    return reply({error:'The league is busy. Try again.'},409);
  }catch(e){
    if(e instanceof RangeError) return reply({error:e.message},400);
    return reply({error:'Could not process this request. Try again.'},500);
  }
}
