import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {api} from './api.js';

const sqlite=new DatabaseSync(process.env.DATABASE || 'game.sqlite');
sqlite.exec(readFileSync('drizzle/0000_leagues.sql','utf8'));
const db={prepare(sql){
  const stmt=sqlite.prepare(sql);
  return {bind(...args){return {first:()=>stmt.get(...args), run:()=>({meta:stmt.run(...args)})}}};
}};
const types={'/':'text/html','/app.js':'text/javascript','/teams.js':'text/javascript','/style.css':'text/css','/ball.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
  try {
    const path=new URL(req.url,'http://localhost').pathname;
    if(path==='/api' && req.method==='POST'){
      let body='';
      req.setEncoding('utf8');
      for await(const chunk of req){
        body+=chunk;
        if(body.length>4096) return res.writeHead(413).end();
      }
      const result=await api(new Request('http://localhost/api',{method:'POST',headers:req.headers,body}),db);
      return res.writeHead(result.status,Object.fromEntries(result.headers)).end(await result.text());
    }
    if(!Object.hasOwn(types,path)) return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':types[path]+'; charset=utf-8','Cache-Control':'no-cache'});
    res.end(readFileSync('public'+(path==='/'?'/index.html':path)));
  }catch{
    res.writeHead(400).end();
  }
});
const port=Number(process.env.PORT || 4182);
server.listen(port,process.env.HOST || '127.0.0.1',()=>console.log('Local: http://127.0.0.1:'+port));
