// Bundle the same zero-dependency application as a single Worker module.
import {readFileSync,mkdirSync,writeFileSync,copyFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
const assets={};
for(const file of ['index.html','style.css','app.js','teams.js','ball.svg']){
  const type={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml'}[file.split('.')[1]];
  assets[file==='index.html'?'/':'/'+file]=[type,read('public/'+file)];
}
const code=['public/teams.js','game.js','season.js','nba.js','api.js'].map(f=>read(f).replace(/^import .*;$/gm,'')).join('\n');
mkdirSync('dist/server',{recursive:true});
mkdirSync('dist/.openai',{recursive:true});
copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
writeFileSync('dist/server/index.js',code+'\nconst assets='+JSON.stringify(assets)+';\n'+`
export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(path==='/api') return api(request,env.DB);
    if(!Object.hasOwn(assets,path)) return new Response('Missing',{status:404});
    const [mime,body]=assets[path];
    return new Response(body,{headers:{'content-type':mime+'; charset=utf-8','cache-control':'no-cache'}});
  }
};`);
