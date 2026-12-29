import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {api} from './api.js';
import {slate} from './public/teams.js';
import {create,join,play,view} from './game.js';

test('Each simulated day features twelve distinct teams',()=>{
  for(let i=1;i<=365;i++)assert.equal(new Set(slate(i).flat()).size,12);
});
test('Demo opens in progress and can finish even after the host loses',()=>{
  const l=create('Friends','Test','a',true);
  assert.equal(l.day,3);
  assert.equal(l.players.filter(p=>!p.out).length,8);
  play(l,'a','pick',3,'NYK');
  play(l,'a','advance',3,null,()=>0.2);
  assert.equal(l.players[0].out,3);
  let n=0;
  play(l,'a','advance',4,null,()=>++n===1?0.01:n<=7?0.1:0.25);
  assert.equal(l.champion,l.players[1].name);
});
test('All losses reinstate the round, block late joins and reject stale picks',()=>{
  const l=create('Friends','Test','a');join(l,'Guest','b');
  for(const id of ['a','b'])play(l,id,'pick',1,slate(1)[0][1]);
  play(l,'a','advance',1,null,()=>0.1);
  assert.equal(l.history[0].reset,true);
  assert.equal(l.day,2);
  assert.ok(l.players.every(p=>!p.out&&!p.pick));
  assert.throws(()=>join(l,'Late','c'));
  assert.throws(()=>play(l,'a','pick',1,slate(2)[0][1]));
  assert.throws(()=>view(l,'c','test'));
});
test('Private league API persists simultaneous picks, hides picks and awards one champion',async()=>{
  const file=new DatabaseSync(':memory:');
  file.exec(readFileSync('drizzle/0000_leagues.sql','utf8'));
  const db={prepare(sql){
    const stmt=file.prepare(sql);
    return {bind(...args){return {first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})}}};
  }};
  let code;
  async function send(action,id,extra={},success=true){
    const req=new Request('https://example.org/api',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({action,key:id.repeat(64),code,day:1,...extra})});
    const res=await api(req,db);
    const data=await res.json();
    assert.equal(res.ok,success,JSON.stringify(data));
    return data;
  }
  code=(await send('create','a',{name:'Friends',host:'Sam'})).code;
  await send('join','b',{host:'Lee'});
  await send('join','c',{host:'Lee'},false);
  await send('read','c',{},false);
  await send('advance','a',{},false);
  await send('pick','a',{team:'BAD'},false);
  const [team,other]=slate(1)[0];
  await Promise.all([send('pick','a',{team}),send('pick','b',{team:other})]);
  const state=await send('read','b');
  assert.equal(state.players[0].pick,null);
  assert.equal(state.players[0].locked,true);
  assert.ok(!('key' in state.players[1]));
  await send('pick','a',{team:other},false);
  await send('advance','b',{},false);
  const final=await send('advance','a');
  assert.ok(['Sam','Lee'].includes(final.champion));
  assert.equal((await send('read','b')).champion,final.champion);
  assert.equal(final.history[0].picks.length,2);
  await send('advance','a',{},false);
  file.close();
});
