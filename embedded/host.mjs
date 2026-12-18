import {writeFileSync,readFileSync,existsSync,appendFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {installed,startClient,transport,pages,waitForPage,waitForHandoff} from './client.mjs';
import {openSurface,prepareArtwork} from './surface.mjs';

if(process.argv[2]==='--preflight'){
  try{
    installed();
    for (const f of ['layer.js','layer.css','winter-art.js','../winter-road/雪落长街-3840x2160.png'])
      if(!existsSync(new URL(f,import.meta.url)))throw Error('missing');
    process.exit(0);
  }catch{process.exit(11);}
}
const lab=process.argv[2]==='--lab';
if(!lab && process.argv[2]!=='--embedded')process.exit(2);
const dir=join(process.env.LOCALAPPDATA,'StarryLibrary');
mkdirSync(dir,{recursive:true});
const log=join(dir,lab?'embedded-lab.log':'embedded.log');
const settings=join(dir,'embedded.txt');
writeFileSync(log,'');
function note(text) {
  try{appendFileSync(log,new Date().toISOString()+' '+text+'\n');}catch{}
}
function preferences() {
  let text='glow 35';
  try{if(existsSync(settings))text=readFileSync(settings,'utf8').trim()}catch{}
  const m=/^(off|glow|still) (\d{1,2})$/.exec(text);
  return {enabled:!m||m[1]!=='off',motion:!m||m[1]==='glow',level:m?Math.min(60,Math.max(5,Number(m[2]))):35};
}
function errorCode(error){
  return /^(?:art-invalid|surface-error|art-transfer|protocol-[\w.]+|pipe-closed|timeout-[\w.]+|target|platform|launch)$/.test(error?.message)
    ? error.message:'unavailable';
}
const sleep=ms=>delay(ms,undefined,{ref:false});
let child;
async function run() {
  note('Checking registered package');
  child=startClient(lab,(pid,profile)=>{
    note('Started PID '+pid+(profile?' isolated '+profile.split('\\').at(-1):''));
    if(process.stdout.writable)process.stdout.write(String(pid)+'\n');
  });
  child.once('exit',code=>note('Child exited '+code));
  const pipe=transport(child);
  // Give a new profile time to finish first-run initialization. No UI
  // request is required during its first paint or splash animation.
  let prepared=null,handoffAt=null;
  if(lab) await sleep(12500);
  else {
    // Disk I/O and encoding can overlap Codex startup. Keep the existing
    // handshake: no request to the client before the launcher releases it.
    const handoff=waitForHandoff(process.stdin);
    if(preferences().enabled){
      try{prepared=prepareArtwork();note('Prepared 4K wallpaper');}
      catch(err){note('Wallpaper preload skipped: '+errorCode(err));}
    }
    note('Splash handoff: '+await handoff);
    handoffAt=performance.now();
  }
  const offered=await waitForPage(pipe);
  if(!offered.length){note('No supported app page');return;}
  note('Local app page ready');
  let surface,tries=0,failures=0,prev='';
  while(!pipe.closed && child.exitCode===null) {
    try {
      if(!surface) {
        const targets=tries===0?offered:await pages(pipe);
        for(const id of targets.slice(0,6)) {
          const candidate=await openSurface(pipe,id);
          if(!candidate)continue;
          if(await candidate.available()){surface=candidate;break;}
          await candidate.leave();
        }
        if(!surface) {
          if(++tries===6){
            prepared=null;
            note('Waiting for the main workspace. Sign-in and dialog pages stay unchanged.');
          }
          if(tries>65){note('No supported workspace. Left app unchanged.');return;}
          // A route can still be mounting when the splash opens. Recheck
          // promptly during the wave, then back off for sign-in pages.
          await sleep(tries<=5?120:tries<10?1600:4000);
          continue;
        }
        note('Verified workspace structure');prev='';tries=0;
      }
      const opts=preferences(),key=JSON.stringify(opts);
      if(key!==prev||(opts.enabled&&!await surface.healthy())) {
        const art=prepared;
        prepared=null;
        let motion=opts.motion;
        const progress=stage=>{
          if(stage==='still'){motion=false;note('Animation unavailable, retained 4K still');}
          else {
            const elapsed=handoffAt===null?'':' after '+Math.round(performance.now()-handoffAt)+'ms from splash handoff';
            note((stage==='frame'?'4K frame ready':'4K mounted, frame callbacks throttled')+elapsed);
          }
        };
        if(!await surface.apply(opts,art,progress)) {
          if(!await surface.available()){await sleep(2500);continue;}
          throw Error('surface-error');
        }
        handoffAt=null;
        note(opts.enabled?'Embedded '+(motion?'glow ':'still ')+opts.level+'%':'Removed wallpaper');
        prev=key;
      }
      failures=0;
      await sleep(1750);
    }catch(err){
      if(pipe.closed)break;
      note('Surface unavailable: '+errorCode(err));
      if(surface){await surface.clear().catch(()=>{});await surface.leave();surface=null;}
      if(++failures>=3){note('Stopped decoration after three failures');return;}
      await sleep(2800);
    }
  }
}
run().catch(err=>{
  note('Host: '+errorCode(err));
  if(!child)process.exitCode=3;
});
