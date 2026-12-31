import http from 'node:http'
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'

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
    // Separate from the invite. This endpoint never sets a cookie or exposes game data.
    if(req.method==='GET' && access.probe && req.url==='/check/'+access.probe){
      res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'text/plain','Referrer-Policy':'no-referrer'})
      return res.end('RivalPicks ready '+access.probe)
    }
    const entry=req.method==='GET' && url.pathname==='/' && url.searchParams.get('pass')===key
    const cookies=(req.headers.cookie||'').split(/;\s*/)
    if(entry)res.once('finish',()=>{if(res.statusCode===200)access.onVisit?.()})
    if(!entry&&!cookies.includes('__Host-rpAccess='+key))return deny(403,'Ask your friend for the full RivalPicks link.')
    if(req.method==='POST'){
      if(req.url!=='/api'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')
        return deny(403,'Invalid request')
    }else if(req.method!=='GET'||!['/','/logo.svg','/hero.webp','/app.js','/style.css','/api/state','/api/nba/today','/api/nba/upcoming'].includes(url.pathname)&&!/^\/nba-logos\/\d{10}\.svg$/.test(url.pathname)&&!/^\/api\/nba\/games\/\d+$/.test(url.pathname))
      return deny(404,'Unknown route')
    const headers={host,cookie:cookies.find(c=>/^rp=[a-f0-9]+$/.test(c))||''}
    if(req.method==='POST')Object.assign(headers,{origin,'content-type':'application/json'})
    const upstream=http.request({hostname:'127.0.0.1',port,method:req.method,
      path:url.pathname+(url.pathname==='/'?'':url.search),headers,timeout:20000},response=>{
      const out={...response.headers}
      if(!url.pathname.startsWith('/nba-logos/'))out['cache-control']='private, no-store'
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

export async function checkRoute(access,request=fetch){
  try{
    const r=await request('https://'+access.host+'/check/'+access.probe,{
      redirect:'manual',signal:AbortSignal.timeout(6000),cache:'no-store'
    })
    if(r.status!==200){
      await r.body?.cancel()
      return 'Public check returned HTTP '+r.status
    }
    if(await r.text()!=='RivalPicks ready '+access.probe)return 'Public check received a different page'
    return ''
  }catch(e){
    return 'Public check failed: '+(e.cause?.code||e.name)
  }
}

export function describeError(line){
  if(/Tunnel not found|Unauthorized/i.test(line))return 'Cloudflare rejected the temporary tunnel registration'
  if(/forbidden by its access permissions|EACCES/i.test(line))return 'Network permission denied by Windows or this environment'
  if(/no such host|lookup .*:|getaddrinfo/i.test(line))return 'Cloudflare DNS lookup failed'
  if(/certificate|x509/i.test(line))return 'Cloudflare certificate check failed'
  if(/failed to request quick Tunnel/i.test(line))return 'Could not request a temporary address from Cloudflare'
  if(/failed to dial|timeout: no recent network activity|i\/o timeout/i.test(line))return 'Network connection to Cloudflare timed out'
  if(/ERR .*connect|failed to serve tunnel/i.test(line))return 'Cloudflare connection interrupted'
  return ''
}

if(import.meta.main){
  const port=4188
  const html=await fetch('http://127.0.0.1:'+port+'/',{redirect:'error',signal:AbortSignal.timeout(4000)}).then(r=>r.text()).catch(()=>'')
  if(!html.includes('<title>RivalPicks')){
    console.error('Open start.cmd first, then run share-iphone.cmd again.')
    process.exit(1)
  }
  const access={}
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
  const modes=[[],['--edge-ip-version','4','--protocol','http2'],['--edge-ip-version','4']]
  for(const [i,flags] of modes.entries()){
    if(stopping)break
    console.log('Starting Cloudflare (attempt '+(i+1)+'/3)...')
    Object.assign(access,{host:'',key:randomBytes(24).toString('hex'),probe:randomBytes(16).toString('hex')})
    child=spawn(process.platform==='win32'?'cloudflared.exe':'cloudflared',['tunnel',...flags,'--url','http://127.0.0.1:'+proxy.address().port],{windowsHide:true})
    let log='',registered=false,ended=false,verified=false,printed=false,visited=false
    let last='',reason='Cloudflare did not supply a temporary address'
    const report=msg=>{if(last!==msg){last=msg;console.log(msg)}}
    function read(chunk){
      const line=String(chunk)
      log=(log+line).slice(-8000)
      const match=log.match(/https:\/\/([a-z0-9-]+\.trycloudflare\.com)\b/i)
      if(match&&!access.host){
        access.host=match[1]
        reason='Address assigned but Cloudflare did not confirm registration'
        report('Address assigned. Waiting for registration...')
      }
      if(/Registered tunnel connection/i.test(line)){
        registered=true
        report('Tunnel registered. Checking HTTPS access...')
      }
      const error=describeError(line)
      if(error){
        reason=error
        report(error)
        if(/Tunnel not found|Unauthorized|failed to serve tunnel/i.test(line))registered=false
      }
    }
    child.stdout.on('data',read)
    child.stderr.on('data',read)
    child.on('error',err=>{reason='Cannot run cloudflared: '+err.code})
    const closed=new Promise(resolve=>child.once('close',()=>{ended=true;resolve()}))
    const start=Date.now()
    access.onVisit=()=>{
      if(!ended&&!visited){
        visited=true
        console.log('RivalPicks served the page through your private link. Keep both windows open.')
      }
    }
    while(!ended&&!stopping&&!visited&&!verified){
      if(access.host){
        const result=await checkRoute(access)
        if(ended||stopping||visited)break
        if(!result)verified=true
        else if(registered){
          reason=result
          report(result)
        }
        // A PC resolver or local network may block a working tunnel.
        // Keep the last registered address alive for a test from a different network.
        const phoneTest=i===modes.length-1&&registered&&Date.now()-start>=15000
        if(!printed&&(verified||phoneTest)){
          printed=true
          const link='https://'+access.host+'/?pass='+access.key
          console.log(verified?'\nConnected! Share this entire link with trusted friends:':
            '\nPhone test only. The PC could not verify this link. Turn Wi-Fi off on your iPhone and open the entire link in Safari. Only share after RivalPicks loads.')
          console.log('\n'+link+'\n\nClose this window to revoke access. Keep the link out of screenshots.')
          if(verified)spawn('rundll32.exe',['url.dll,FileProtocolHandler',link]).on('error',()=>{})
        }else if(verified)console.log('Connected! Public check passed.')
      }
      if(verified||visited)break
      if(!printed&&Date.now()-start>35000){child.kill();break}
      await Promise.race([closed,delay(printed?10000:2000)])
    }
    await closed
    if(printed||stopping||visited||verified)break
    console.warn('Attempt stopped: '+reason)
    if(i<modes.length-1)await delay(2000)
    else console.error('No tunnel available. Check the connection message above.')
  }
  stop()
  console.log('Sharing stopped.')
}
