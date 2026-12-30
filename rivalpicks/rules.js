import { randomBytes } from 'node:crypto'
export const uid=()=>randomBytes(12).toString('hex')
export function check(condition,message='Invalid request'){
  if(!condition) throw Object.assign(new Error(message),{status:400})
}
const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'})
export const day=t=>fmt.format(t)
export const shift=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10)
export function midnight(d){
  const five=Date.parse(d+'T05:00:00Z')
  return day(five)===d?five:five+3600000
}
export const money=n=>Math.round((n+Number.EPSILON)*100)/100
export const product=legs=>legs.reduce((a,b)=>a*b.price,1)
const verdict=n=>n===0?'pushed':n>0?'won':'lost'
export function grade(leg,event){
  if(!event)return 'pending'
  if(['postponed','cancelled'].includes(event.status)||day(event.start)!==leg.date)return 'voided'
  if(event.status!=='final'||!event.score||!event.score.every(Number.isInteger))return 'pending'
  const [a,b]=event.score
  const {kind,side,line,subject}=leg
  if(kind==='h2h')return side===2?(a===b?'won':'lost'):a===b&&leg.three?'lost':verdict(side===0?a-b:b-a)
  if(kind==='spreads')return verdict((side===0?a-b:b-a)+line)
  let value=a+b
  if(kind==='team_totals')value=event.score[subject]
  if(kind==='player_points'){
    if(!event.boxFinal)return 'pending'
    const matches=event.players.filter(p=>normalize(p.name)===normalize(subject))
    if(matches.length!==1)return 'pending'
    if(!matches[0].played)return 'voided'
    value=matches[0].points
  }
  return Number.isFinite(value)?verdict((value-line)*(side===0?1:-1)):'pending'
}
export const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'')
export function settle(stake,legs){
  if(legs.some(l=>l.result==='pending'))return null
  if(legs.some(l=>l.result==='lost'))return {status:'lost',paid:0}
  const wins=legs.filter(l=>l.result==='won')
  return {status:wins.length?'won':legs.some(l=>l.result==='pushed')?'pushed':'voided',paid:money(stake*product(wins))}
}
export function practice(id,now){
  const start=Math.min(now+3600000,midnight(shift(day(now),1))-1)
  return [['Basketball','Seattle Orbit','Austin Sparks',222,4],['Football','Dallas Kings','Denver Rush',46,3],['Hockey','Detroit Frost','Boston Tide',6,1],['Baseball','Miami Heatwave','Chicago Soxers',8,1]].map(([league,a,b,total,line],i)=>{
    const markets=[]
    for(let side=0;side<=1;side++){
      const team=side?b:a
      const add=(kind,label,price,line=0,subject=null)=>markets.push({kind,side,price,line,label,subject,key:kind+side})
      add('h2h',team,side?1.55:2.5)
      add('spreads',team+(side?' −':' +')+line,1.91,side?-line:line)
      add('totals',(side?'Under ':'Over ')+total,1.91,total)
      add('team_totals',a+(side?' under ':' over ')+total/2,1.92,total/2,0)
      if(!i)add('player_points','Alex Lane '+(side?'under':'over')+' 22.5',1.95,22.5,'Alex Lane')
    }
    return {id:id+'-'+i,league,teams:[a,b],start,status:'upcoming',source:'Practice • fictional',practice:id,markets}
  })
}
