// Validate a local listener before starting another worker or offering a restart.
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {createInterface} from 'node:readline/promises'

const port=Number(process.env.PORT)||4188
const root='http://127.0.0.1:'+port
const request=path=>fetch(root+path,{redirect:'error',signal:AbortSignal.timeout(4500)})
async function listening(){
 try{await request('/');return true}
 catch(e){if(e.cause?.code==='ECONNREFUSED')return false;throw e}
}
function stopOldServer(){
 // Recheck the port owner and exact RivalPicks launcher arguments after confirmation.
 const script=String.raw`
 $ErrorActionPreference='Stop'
 $listener=@(Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort ${port} -State Listen)
 if($listener.Count -ne 1){exit 2}
 $ownerId=$listener[0].OwningProcess
 $proc=Get-Process -Id $ownerId
 $null=$proc.Handle
 $node=Get-CimInstance Win32_Process -Filter "ProcessId=$ownerId"
 if($node.Name -ne 'node.exe' -or $node.CommandLine -notmatch '^(?:"?[^"]*\\)?node(?:\.exe)?"?\s+--env-file-if-exists=\.env\s+server\.js\s*$'){exit 3}
 $proc.Kill()
 if(!$proc.WaitForExit(5000)){exit 4}
 `
 return spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true}).status===0
}
async function check(){
 if(process.env.HOST && process.env.HOST!=='127.0.0.1')return 0
 if(!await listening())return 0
 const js=readFileSync(new URL('./public/app.js',import.meta.url))
 const sameApp=async()=>js.equals(Buffer.from(await (await request('/app.js')).arrayBuffer()))
 if(!await sameApp())throw Error('Different application')
 const state=await (await request('/api/state')).json()
 if(!state.nba?.games||!state.games)throw Error('Unexpected server')
 if(state.nbaTeams?.length===30){
  console.log('RivalPicks is already running. Open '+root+' and press Ctrl+F5.')
  if(!state.showLogos)console.log('Logo display is turned off in your settings.')
  return 10
 }
 console.log('The old RivalPicks server is still running. It cannot load NBA logos.')
 const prompt=createInterface({input:process.stdin,output:process.stdout})
 let answer
 try{answer=await prompt.question('Restart only that RivalPicks server now? (Y/N) ')}
 finally{prompt.close()}
 if(!/^y(es)?$/i.test(answer.trim()))return 10
 if(!await sameApp()||!stopOldServer())throw Error('Could not verify the old process')
 // Allow run_live.py to retire its worker before starting the new pair.
 await delay(2500)
 if(await listening())throw Error('Port still busy')
 return 0
}
try{process.exitCode=await check()}
catch{
 console.error('Cannot safely restart the program on port '+port+'. Close the original RivalPicks server window, then reopen start.cmd.')
 process.exitCode=1
}
