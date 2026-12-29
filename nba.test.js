import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {api} from './api.js';
import {create,join} from './game.js';
import {season} from './season.js';
import {teams} from './public/teams.js';
import {centralDay,officialGame,feedClient,lockLive,syncLive,nextDate} from './nba.js';
const day='2026-12-29';
const tip=Date.parse('2026-12-30T00:00:00Z');
// Test fixtures only. Never loaded by the website.
function fixture(status=2,a=54,b=55){
  return {gameId:'0022600462',gameTimeUTC:new Date(tip).toISOString(),
    gameStatus:status,gameStatusText:['','7:00 pm ET','Q3','Final/OT'][status],
    period:3,gameClock:'PT08M09.00S',
    awayTeam:{teamTricode:'CHI',score:a},homeTeam:{teamTricode:'ATL',score:b}};
}
test('1,230 regular-season games, 82 per team, correct Central dates',()=>{
  const all=Object.values(season).flat();
  assert.equal(all.length,1230);
  for(const team of Object.keys(teams)){
    // Cup knockout games can shift the usual home/away split.
    assert.equal(all.filter(g=>g[1]===team||g[2]===team).length,82,team);
    const home=all.filter(g=>g[2]===team).length;
    assert.ok(home>=40 && home<=42,team);
  }
  for(const [date,games] of Object.entries(season)){
    assert.equal(new Set(games.flatMap(r=>r.slice(1,3))).size,games.length*2);
    games.forEach(([utc])=>assert.equal(centralDay(Date.parse(utc)),date));
  }
  assert.equal(season[day].length,9);
  assert.equal(nextDate('2026-12-28'),day);
  assert.equal(nextDate('2027-04-12'),null);
});
test('NBA clock, overtime and identity checks, rejecting invalid finals',()=>{
  assert.equal(officialGame(fixture()).detail,'Q3 · 8:09');
  assert.equal(officialGame({...fixture(),period:5}).detail,'OT1 · 8:09');
  assert.equal(officialGame(fixture(3,112,110)).winner,'CHI');
  assert.equal(officialGame(fixture(3,100,100)).winner,null);
  assert.equal(officialGame(fixture(3,0,100)).winner,null);
  assert.equal(officialGame(fixture(2,120,98)).winner,null);
  assert.equal(officialGame(fixture(),null,'2026-12-30'),null);
  assert.equal(officialGame(fixture(),{a:'CHI',b:'ATL',id:'0022600999'}),null);
});
test('Network loss cannot invent final scores, and NBA scoreboard recovers on retry',async()=>{
  let now=tip+1,calls=0;
  const feed=feedClient(async path=>{
    if(path.includes('todaysScoreboard')&&++calls>1){
      return {scoreboard:{gameDate:day,games:season[day].map(([utc,a,b,id])=>({
        ...fixture(),gameId:id,gameTimeUTC:utc,awayTeam:{teamTricode:a,score:56},homeTeam:{teamTricode:b,score:50}
      }))}};
    }
    throw Error('Offline');
  },()=>now);
  const first=await feed.board(day);
  assert.equal(first.source,'schedule');
  assert.ok(first.games.every(g=>!g.score&&!g.winner));
  await feed.board(day);
  assert.equal(calls,1);
  now+=31000;
  const board=await feed.board(day);
  assert.equal(board.source,'nba');
  assert.equal(board.games[0].state,'live');
  assert.deepEqual(board.games[0].score,[56,50]);
});
test('The official box score supplies a final after the daily scoreboard rolls over',async()=>{
  const feed=feedClient(async path=>{
    if(path==='liveData/boxscore/boxscore_0022600462.json')return {game:fixture(3,102,110)};
    throw Error('Missing');
  },()=>tip+86400000);
  const board=await feed.board(day);
  assert.equal(board.games[0].winner,'ATL');
  assert.ok(board.games.slice(1).every(g=>!g.winner));
});
test('Scoreboard gaps and delayed finals never eliminate a player',async()=>{
  const room={...create('League','Host','A'),date:day,live:true};
  join(room,'Visitor','B');
  const board={date:day,source:'nba',games:[officialGame(fixture(1))]};
  lockLive(room,'A',1,day,'CHI',board,tip-1);
  assert.throws(()=>lockLive(room,'B',1,day,'ATL',board,tip));
  lockLive(room,'B',1,day,'ATL',board,tip-1);
  for(const games of [[],[officialGame(fixture(2))],[officialGame(fixture(3,102,102))],
    [{state:'final',a:'LAL',b:'SAC',winner:'LAL'}]]){
    await syncLive(room,async()=>({...board,games}),()=>tip+1);
    assert.equal(room.history.length,0);
  }
  await syncLive(room,async()=>({...board,games:[officialGame(fixture(3,100,98))]}),()=>tip+1);
  assert.equal(room.champion,'Host');
  assert.equal(room.players[1].out,1);
});
test('Live API rejects simulation, locks before tipoff and settles exactly once from a final',async()=>{
  const sql=new DatabaseSync(':memory:');
  sql.exec(readFileSync('drizzle/0000_leagues.sql','utf8'));
  const db={prepare(query){
    const stmt=sql.prepare(query);
    return {bind(...args){return {first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})}}};
  }};
  let now=tip-60000,code,status=1;
  const feed={calendar:async()=>({days:season}),board:async date=>({date,source:'nba',games:[officialGame(fixture(status,111,99))]})};
  async function call(action,key,extra={},ok=true){
    const r=await api(new Request('https://example.test/api',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action,key:key.repeat(64),name:'Test',host:key,day:1,date:day,code,...extra})}),db,feed,()=>now);
    const data=await r.json();assert.equal(r.ok,ok,JSON.stringify(data));return data;
  }
  const league=await call('live','a');
  assert.equal(league.date,day);
  code=league.code;
  await call('join','b');
  await call('advance','a',{},false);
  await call('pick','a',{team:'CHI'});
  const b=await call('pick','b',{team:'ATL'});
  assert.equal(b.players[0].pick,null);
  now=tip+5000;status=2;
  await call('join','c',{},false);
  assert.equal((await call('read','a')).history.length,0);
  status=3;
  const results=await Promise.all([call('read','a'),call('read','b')]);
  for(const r of results){
    assert.equal(r.champion,'a');
    assert.equal(r.history.length,1);
    assert.equal(r.players[0].wins,1);
  }
  sql.close();
});
