import {get} from 'node:https'
import {getCACertificates} from 'node:tls'

// Franchise IDs are the same text keys the NBA worker stores in nba_games.
const rows=[
 ['1610612738','BOS','Boston Celtics','Atlantic','007A33','BA9653'],
 ['1610612751','BKN','Brooklyn Nets','Atlantic','000000','FFFFFF'],
 ['1610612752','NYK','New York Knicks','Atlantic','006BB6','F58426'],
 ['1610612755','PHI','Philadelphia 76ers','Atlantic','006BB6','ED174C'],
 ['1610612761','TOR','Toronto Raptors','Atlantic','CE1141','000000'],
 ['1610612741','CHI','Chicago Bulls','Central','CE1141','000000'],
 ['1610612739','CLE','Cleveland Cavaliers','Central','860038','FDBB30'],
 ['1610612765','DET','Detroit Pistons','Central','C8102E','1D42BA'],
 ['1610612754','IND','Indiana Pacers','Central','002D62','FDBB30'],
 ['1610612749','MIL','Milwaukee Bucks','Central','00471B','EEE1C6'],
 ['1610612737','ATL','Atlanta Hawks','Southeast','E03A3E','C1D32F'],
 ['1610612766','CHA','Charlotte Hornets','Southeast','1D1160','00788C'],
 ['1610612748','MIA','Miami Heat','Southeast','98002E','F9A01B'],
 ['1610612753','ORL','Orlando Magic','Southeast','0077C0','C4CED4'],
 ['1610612764','WAS','Washington Wizards','Southeast','002B5C','E31837'],
 ['1610612743','DEN','Denver Nuggets','Northwest','0E2240','FEC524'],
 ['1610612750','MIN','Minnesota Timberwolves','Northwest','0C2340','236192'],
 ['1610612760','OKC','Oklahoma City Thunder','Northwest','007AC1','EF3B24'],
 ['1610612757','POR','Portland Trail Blazers','Northwest','E03A3E','000000'],
 ['1610612762','UTA','Utah Jazz','Northwest','4E2583','71A4C3'],
 ['1610612744','GSW','Golden State Warriors','Pacific','1D428A','FFC72C'],
 ['1610612746','LAC','Los Angeles Clippers','Pacific','1D428A','C8102E'],
 ['1610612747','LAL','Los Angeles Lakers','Pacific','552583','FDB927'],
 ['1610612756','PHX','Phoenix Suns','Pacific','1D1160','E56020'],
 ['1610612758','SAC','Sacramento Kings','Pacific','5A2D81','63727A'],
 ['1610612742','DAL','Dallas Mavericks','Southwest','00538C','002B5E'],
 ['1610612745','HOU','Houston Rockets','Southwest','CE1141','000000'],
 ['1610612763','MEM','Memphis Grizzlies','Southwest','5D76A9','12173F'],
 ['1610612740','NOP','New Orleans Pelicans','Southwest','0C2340','C8102E'],
 ['1610612759','SAS','San Antonio Spurs','Southwest','C4CED4','000000']
]
export const teams=rows.map(([id,code,name,division,primary,secondary])=>({
 id,code,name,division,primary:'#'+primary,secondary:'#'+secondary,
 conference:['Atlantic','Central','Southeast'].includes(division)?'Eastern':'Western',
 aliases:code==='LAC'?['LA Clippers']:[],
 logo:'/nba-logos/'+id+'.svg'
}))
const byPath=new Map(teams.map(team=>[team.logo,team]))
export function canDisplay(req,mode=process.env.NBA_LOGOS||'local'){
 if(mode==='licensed')return true
 return mode==='local'&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
   && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host||'')
}
let ca
function download(id){
 ca??=[...getCACertificates('default'),...getCACertificates('system')]
 return new Promise((resolve,reject)=>{
  const url='https://cdn.nba.com/logos/nba/'+id+'/primary/L/logo.svg'
  get(url,{ca,signal:AbortSignal.timeout(10000)},res=>{
   let svg=''
   res.setEncoding('utf8')
   res.on('error',reject)
   res.on('data',s=>{
    svg+=s
    if(svg.length>500000)res.destroy(Error('Oversize logo'))
   })
   res.on('end',()=>{
    if(res.statusCode!==200||!/<svg\b/i.test(svg)||!/<\/svg>\s*$/i.test(svg)||
       /<(script|foreignObject|iframe|image|!ENTITY)\b|\son\w+=/i.test(svg))return reject(Error('Invalid logo'))
    resolve(svg)
   })
  }).on('error',reject)
 })
}
// One bounded in-memory entry per franchise, including concurrent and failed requests.
export function logoCache(fetchLogo=download){
 const cache=new Map()
 return async function serveLogo(req,res,path){
  const team=byPath.get(path)
  if(!team||!canDisplay(req)){res.writeHead(404);res.end();return}
  let item=cache.get(team.id)
  if(!item||item.until<=Date.now()){
   item={until:Date.now()+86400000,value:fetchLogo(team.id).catch(()=>{
    item.until=Date.now()+60000
    return null
   })}
   cache.set(team.id,item)
  }
  const svg=await item.value
  if(!svg){res.writeHead(503,{'Retry-After':'60'});res.end();return}
  res.writeHead(200,{'Content-Type':'image/svg+xml; charset=utf-8','Cache-Control':'private, max-age=86400',
   'Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
   'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'})
  res.end(svg)
 }
}
