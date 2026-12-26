import {writeFileSync,readFileSync,existsSync,appendFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {installed,startClient,transport,pages,waitForPage,waitForHandoff} from './client.mjs';
import {openSurface,prepareArtwork} from './surface.mjs';
import {watchStartMenu} from './start-menu.mjs';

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
  // Only a saved glow selection overrides the reduced-motion preference.
  let text='';
  try{if(existsSync(settings))text=readFileSync(settings,'utf8').trim()}catch{}
  const m=/^(off|glow|still) (\d{1,2})$/.exec(text);
  return {enabled:!m||m[1]!=='off',motion:!m||m[1]==='glow',explicitMotion:m?.[1]==='glow',level:m?Math.min(60,Math.max(5,Number(m[2]))):35};
}
function errorCode(error){
  return /^(?:art-invalid|surface-error|mount-error|frame-not-visible|art-transfer|protocol-[\w.]+|pipe-closed|timeout-[\w.]+|target|package-alias|platform|launch)$/.test(error?.message)
    ? error.message:'unavailable';
}
const sleep=ms=>delay(ms,undefined,{ref:false});
// The launcher reads one PID and at most one plate reply. A skipped or
// timed-out splash may have already closed its pipe. Keep rendering anyway.
let replied=lab;
process.stdout.on('error',()=>{replied=true;});
function reply(visible){
  if(replied)return;
  replied=true;
  if(process.stdout.writable)process.stdout.write(visible?'plate-ready\n':'plate-skip\n');
}
let child;
async function run() {
  note('Checking registered package and main app execution alias');
  const programs=process.env.STARRY_PROGRAMS;
  delete process.env.STARRY_PROGRAMS;
  child=startClient(lab,(pid,profile)=>{
    note('Launch route: package App execution alias');
    note('Started PID '+pid+(profile?' isolated '+profile.split('\\').at(-1):''));
    if(process.stdout.writable)process.stdout.write(String(pid)+'\n');
  });
  child.once('exit',code=>note('Child exited '+code));
  const pipe=transport(child);
  if(!lab)watchStartMenu(child,programs,note);
  // Give a new profile time to finish first-run initialization. No UI
  // request is required during its first paint or splash animation.
  let prepared=null,handoffAt=null;
  const starting=()=>handoffAt!==null && performance.now()-handoffAt<2500;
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
    if(!preferences().enabled)reply(false);
  }
  const offered=await waitForPage(pipe);
  if(!offered.length){note('No supported app page');return;}
  note('Local app page ready');
  let surface,tries=0,failures=0,prev='',confirmMotion=false,checks=0;
  let gpuRetries=0,retryAt=0,blockedKey=null;
  while(!pipe.closed && child.exitCode===null) {
    try {
      if(blockedKey!==null) {
        if(JSON.stringify(preferences())===blockedKey){await sleep(1750);continue;}
        blockedKey=null;
        note('Wallpaper setting changed. Retrying decoration.');
      }
      if(!surface) {
        const targets=tries===0?offered:await pages(pipe);
        for(const id of targets.slice(0,6)) {
          const candidate=await openSurface(pipe,id);
          if(!candidate)continue;
          if(await candidate.available()){surface=candidate;break;}
          await candidate.leave();
        }
        if(!surface) {
          if(++tries===13){
            prepared=null;
            note('Waiting for the main workspace. Sign-in and dialog pages stay unchanged.');
          }
          if(tries>65){note('No supported workspace. Left app unchanged.');return;}
          // A route can still be mounting when the splash opens. Recheck
          // promptly during the wave, then back off for sign-in pages.
          await sleep(tries<=12?120:tries<17?1600:4000);
          continue;
        }
        note('Verified workspace structure');prev='';tries=0;
      }
      const opts=preferences(),key=JSON.stringify(opts);
      if(key!==prev){gpuRetries=0;retryAt=0;}
      if(key!==prev||(retryAt && Date.now()>=retryAt)||(opts.enabled&&!await surface.healthy())) {
        const art=prepared;
        prepared=null;
        let motion=opts.motion;
        const progress=stage=>{
          if(stage==='still'){motion=false;note('Animation unavailable, retained 4K still');}
          else if(stage==='skip'||stage==='deferred'){
            reply(false);
            note(stage==='skip'?'Wallpaper hidden by accessibility settings':'4K layer retained while workspace is hidden');
          }else {
            reply(stage==='frame');
            const elapsed=handoffAt===null?'':' after '+Math.round(performance.now()-handoffAt)+'ms from splash handoff';
            note((stage==='frame'?'4K frame ready':'4K mounted, frame callbacks throttled')+elapsed);
          }
        };
        if(!await surface.apply(opts,art,progress)) {
          if(!await surface.available()){
            await surface.leave();surface=null;tries=1;
            await sleep(starting()?120:2500);continue;
          }
          throw Error('surface-error');
        }
        if(!opts.enabled)reply(false);
        handoffAt=null;
        note(opts.enabled?'Embedded '+(motion?'glow ':'still ')+opts.level+'%':'Removed wallpaper');
        if(opts.enabled)note('Workspace backing: '+await surface.backingState().catch(()=>'unavailable'));
        prev=key;
        confirmMotion=opts.enabled && motion;
        checks=0;
        // An unavailable context during startup is sometimes transient. Keep
        // the decoded still visible and make at most two delayed attempts.
        retryAt=0;
        if(opts.enabled && opts.motion && !motion && gpuRetries<2){
          retryAt=Date.now()+[5000,20000][gpuRetries++];
          note('Scheduled graphics retry '+gpuRetries+'/2');
        }else if(motion)gpuRetries=0;
      }else if(confirmMotion){
        if(await surface.playing()){
          note('Wallpaper verified: winter animation frames advancing');
          const independent=await surface.independent().catch(()=>null);
          if(independent!==null)note('Winter renderer: '+(independent?'dedicated worker':'main thread fallback'));
          confirmMotion=false;
        }else if(++checks===2){
          note('Wallpaper waiting for motion: '+await surface.pauseReason());
        }
      }
      failures=0;
      await sleep(1750);
    }catch(err){
      if(pipe.closed)break;
      note('Surface unavailable: '+errorCode(err));
      if(surface){await surface.clear().catch(()=>{});await surface.leave();surface=null;}
      if(starting() && (err.message==='frame-not-visible'||err.message==='mount-error') && failures<2){
        await sleep(100*++failures);
        continue;
      }
      if(++failures>=3){
        reply(false);
        note('Decoration paused after three failures. Change wallpaper mode to retry.');
        blockedKey=JSON.stringify(preferences());
        failures=0;
      }
      await sleep(2800);
    }
  }
}
run().catch(err=>{
  note('Host: '+errorCode(err));
  if(!child)process.exitCode=3;
}).finally(()=>{if(child)reply(false);});
