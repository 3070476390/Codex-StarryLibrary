import {watch,existsSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';

const launcher=fileURLToPath(new URL('../Codex-StarryLibrary.exe',import.meta.url));
const filename='ChatGPT.lnk';

// The first notification may arrive long after the splash closes. Watch only
// the top-level Programs folder, without polling or keeping the host alive.
export function watchStartMenu(client,folder,note,run=checkLink,debounce=650) {
  if (!folder || !isAbsolute(folder))return;
  const path=join(folder,filename);
  let watcher,timer,closed=false,busy=false,dirty=false;
  function close(){
    closed=true;
    clearTimeout(timer);
    watcher?.close();
  }
  function schedule(){
    if(closed)return;
    clearTimeout(timer);
    timer=setTimeout(async()=>{
      if(busy){dirty=true;return;}
      if(!existsSync(path))return;
      busy=true;
      try{
        const result=await run();
        if(result===0)note('Duplicate ChatGPT notification link hidden');
        else if(result===2&&!closed)scheduleRetry();
      }catch{note('Start menu check unavailable');}
      finally{busy=false;if(dirty){dirty=false;schedule();}}
    },debounce);
    timer.unref();
  }
  let retry=true;
  function scheduleRetry(){
    if(!retry)return;
    retry=false;
    schedule();
  }
  try{
    watcher=watch(folder,{persistent:false},(event,name)=>{
      if(name?.toLowerCase()!==filename.toLowerCase())return;
      if(event==='rename')retry=true;
      schedule();
    });
    watcher.on('error',()=>{note('Start menu watcher unavailable');close();});
  }catch{note('Start menu watcher unavailable');}
  client.once('exit',close);
  if(existsSync(path))schedule();
  return close;
}

function checkLink(){
  return new Promise(resolve=>{
    execFile(launcher,['--sync-start-menu'],{windowsHide:true,timeout:10000},
      error=>resolve(!error?0:error.code===1?1:2));
  });
}
