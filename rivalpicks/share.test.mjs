import assert from 'node:assert/strict'
import {test} from 'node:test'
import http from 'node:http'
import {once} from 'node:events'
import {gateway,checkRoute,describeError} from './share.mjs'

test('public health probe checks the right gateway without sharing cookies or passwords',async t=>{
  const access={host:'test.trycloudflare.com',probe:'challenge',key:'private'}
  const server=gateway(1,access).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const request=async(url,opts={})=>{
    const req=http.get({hostname:'127.0.0.1',port:server.address().port,path:new URL(url).pathname,
      headers:{host:access.host,'x-forwarded-proto':'https'},signal:opts.signal})
    const [res]=await once(req,'response')
    let body=''
    for await(const chunk of res)body+=chunk
    assert.equal(res.headers['set-cookie'],undefined)
    assert.equal(body.includes(access.key),false)
    return new Response(body,{status:res.statusCode})
  }
  assert.equal(await checkRoute(access,request),'')
  assert.equal((await request('https://test.trycloudflare.com/')).status,403)
  assert.equal((await request('https://test.trycloudflare.com/check/wrong')).status,403)
  assert.match(await checkRoute(access,async()=>new Response('unrelated page')),/different page/)
  assert.match(await checkRoute(access,async()=>new Response('',{status:502})),/502/)
  assert.match(await checkRoute(access,async()=>{throw new Error('fetch',{cause:{code:'ENOTFOUND'}})}),/ENOTFOUND/)
})

test('launcher distinguishes registration, network and DNS failures',()=>{
  assert.match(describeError('Unauthorized: Tunnel not found'),/rejected/)
  assert.match(describeError('connectex: forbidden by its access permissions'),/permission/)
  assert.match(describeError('lookup test: no such host'),/DNS/)
})
