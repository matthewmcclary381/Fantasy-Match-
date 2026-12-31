import test from 'node:test'
import assert from 'node:assert/strict'
import {teams,canDisplay,logoCache} from './nba-teams.js'

const local={socket:{remoteAddress:'127.0.0.1'},headers:{host:'127.0.0.1:4188'}}
const shared={...local,headers:{host:'example.trycloudflare.com'}}
test('franchise IDs match NBA static metadata, 5 clubs per division',()=>{
 const expected='ATL BOS CLE NOP CHI DAL DEN GSW HOU LAC LAL MIA MIL MIN BKN NYK ORL IND PHI PHX POR SAC SAS OKC TOR UTA MEM WAS DET CHA'.split(' ')
 assert.equal(teams.length,30)
 const divisions=new Map()
 for(const [i,code] of expected.entries()){
  const id=String(1610612737+i)
  const team=teams.find(t=>t.id===id)
  assert.equal(team.code,code)
  assert.equal(team.logo,'/nba-logos/'+id+'.svg')
  for(const color of [team.primary,team.secondary])assert.match(color,/^#[0-9A-F]{6}$/)
  divisions.set(team.division,(divisions.get(team.division)||0)+1)
 }
 assert.deepEqual([...divisions.values()],[5,5,5,5,5,5])
 assert.equal(teams.filter(t=>t.conference==='Eastern').length,15)
 assert.ok(teams.find(t=>t.code==='LAC').aliases.includes('LA Clippers'))
})
test('local preview does not authorize public hosts or LAN clients',()=>{
 assert.equal(canDisplay(local,'local'),true)
 assert.equal(canDisplay(shared,'local'),false)
 assert.equal(canDisplay({...local,socket:{remoteAddress:'192.168.0.10'}},'local'),false)
 assert.equal(canDisplay(local,'off'),false)
 assert.equal(canDisplay(shared,'licensed'),true)
})
test('only registered logos load, concurrent requests share a download, and failures are cached',async t=>{
 const old=process.env.NBA_LOGOS
 t.after(()=>{if(old===undefined)delete process.env.NBA_LOGOS;else process.env.NBA_LOGOS=old})
 process.env.NBA_LOGOS='local'
 let calls=0
 const serve=logoCache(async id=>{
  calls++
  if(id===teams[1].id)throw Error('offline')
  return '<svg></svg>'
 })
 const query=async (path,req=local)=>{
  const res={writeHead(status,headers){this.status=status;this.headers=headers},end(body){this.body=body}}
  await serve(req,res,path)
  return res
 }
 assert.equal((await query('/nba-logos/9999999999.svg')).status,404)
 assert.equal((await query(teams[0].logo,shared)).status,404)
 assert.equal(calls,0)
 const good=await Promise.all([query(teams[0].logo),query(teams[0].logo)])
 assert.equal(good[0].headers['Content-Security-Policy'].includes('sandbox'),true)
 assert.equal(good[1].status,200)
 assert.equal(calls,1)
 for(let i=0;i<2;i++)assert.equal((await query(teams[1].logo)).status,503)
 assert.equal(calls,2)
})
