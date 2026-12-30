import http from 'node:http'
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'

export function gateway(port,access) {
  return http.createServer((req,res)=>{
    const {host,key}=access
    const deny=(code,msg)=>res.writeHead(code,{'Cache-Control':'no-store'}).end(msg)
    if(!host || req.headers.host!==host || req.headers['x-forwarded-proto']!=='https')
      return deny(403,'Use the full HTTPS link from the host.')
    const origin='https://'+host
    let url
    try{url=new URL(req.url,origin)}catch{return deny(400,'Invalid URL')}
    if(url.origin!==origin || !req.url.startsWith('/') || req.url.startsWith('//'))
      return deny(400,'Invalid URL')
    const entry=req.method==='GET' && url.pathname==='/' && url.searchParams.get('pass')===key
    const cookies=(req.headers.cookie||'').split(/;\s*/)
    if(!entry&&!cookies.includes('__Host-rpAccess='+key))return deny(403,'Ask your friend for the full RivalPicks link.')
    if(req.method==='POST'){
      if(req.url!=='/api'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')
        return deny(403,'Invalid request')
    }else if(req.method!=='GET'||!['/','/logo.svg','/hero.webp','/app.js','/style.css','/api/state','/api/nba/today','/api/nba/upcoming'].includes(url.pathname)&&!/^\/api\/nba\/games\/\d+$/.test(url.pathname))
      return deny(404,'Unknown route')
    const headers={host,cookie:cookies.find(c=>/^rp=[a-f0-9]+$/.test(c))||''}
    if(req.method==='POST')Object.assign(headers,{origin,'content-type':'application/json'})
    const upstream=http.request({hostname:'127.0.0.1',port,method:req.method,
      path:url.pathname+(url.pathname==='/'?'':url.search),headers,timeout:20000},response=>{
      const out={...response.headers,'cache-control':'private, no-store'}
      if(entry)out['set-cookie']=['__Host-rpAccess='+key+'; Path=/; HttpOnly; Secure; SameSite=Lax']
      else if(out['set-cookie'])out['set-cookie']=out['set-cookie'].map(c=>/; Secure/i.test(c)?c:c+'; Secure')
      res.writeHead(response.statusCode,out)
      response.pipe(res)
    })
    upstream.on('timeout',()=>upstream.destroy())
    upstream.on('error',()=>{if(!res.headersSent)deny(502,'Open start.cmd on the host PC.');else res.destroy()})
    res.on('close',()=>upstream.destroy())
    req.pipe(upstream)
  })
}

if(import.meta.main){
  const port=4188
  const html=await fetch('http://127.0.0.1:'+port+'/',{redirect:'error',signal:AbortSignal.timeout(4000)}).then(r=>r.text()).catch(()=>'')
  if(!html.includes('<title>RivalPicks')){
    console.error('Open start.cmd first, then run share-iphone.cmd again.')
    process.exit(1)
  }
  const access={key:randomBytes(24).toString('hex')}
  const proxy=gateway(port,access).listen(0,'127.0.0.1')
  await once(proxy,'listening')
  let child,stopping=false
  function stop(){
    stopping=true
    child?.kill()
    proxy.close()
    proxy.closeAllConnections()
  }
  process.on('SIGINT',stop)
  process.on('exit',()=>child?.kill())
  for(let attempt=1;attempt<=3&&!stopping;attempt++){
    console.log('Connecting and checking your public address (attempt '+attempt+'/3)...')
    access.host=''
    const flags=attempt===1?[]:['--edge-ip-version','4']
    child=spawn('cloudflared.exe',['tunnel',...flags,'--url','http://127.0.0.1:'+proxy.address().port],{windowsHide:true})
    let log='',ready=false,checking=false,reason='Timed out waiting for Cloudflare.'
    function read(chunk){
      log=(log+chunk).slice(-5000)
      const match=log.match(/https:\/\/([a-z0-9-]+\.trycloudflare\.com)\b/i)
      if(match&&!access.host)access.host=match[1]
      if(/Tunnel not found/i.test(log))reason='Cloudflare did not recognize this temporary tunnel.'
      if(ready&&chunk.toString().includes('ERR'))console.warn('Connection interrupted. Cloudflare is reconnecting.')
    }
    child.stdout.on('data',read)
    child.stderr.on('data',read)
    child.on('error',err=>{reason=err.message})
    const closed=new Promise(resolve=>child.once('close',resolve))
    const timer=setTimeout(()=>child.kill(),45000)
    let ended=false
    const poll=setInterval(async()=>{
      if(checking||!access.host||ready||stopping)return
      checking=true
      try{
        // Verify the actual public route without sending the private pass.
        const r=await fetch('https://'+access.host+'/',{redirect:'error',signal:AbortSignal.timeout(4500)})
        if(r.status!==403||await r.text()!=='Ask your friend for the full RivalPicks link.'||ended||stopping)return
        ready=true
        clearTimeout(timer)
        clearInterval(poll)
        const link='https://'+access.host+'/?pass='+access.key
        console.log('\nConnected! Share this entire link with trusted friends:\n\n'+link+'\n\nClose this window to revoke access.')
        spawn('rundll32.exe',['url.dll,FileProtocolHandler',link]).on('error',()=>{})
      }catch{}finally{checking=false}
    },2000)
    await closed
    ended=true
    clearInterval(poll)
    clearTimeout(timer)
    if(ready||stopping)break
    console.warn(reason)
    if(attempt<3)await new Promise(resolve=>setTimeout(resolve,3000))
    else console.error('No link verified. Try share-iphone.cmd again later.')
  }
  stop()
  console.log('Sharing stopped.')
}
