// This is the only launch target. Resolve the registered Windows Store app
// rather than accepting arbitrary executables, arguments or debugger URLs.
import {spawn,execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,existsSync,readlinkSync} from 'node:fs';
import {join,dirname,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {StringDecoder} from 'node:string_decoder';
import {setTimeout as wait} from 'node:timers/promises';

export function installed() {
  const script = String.raw`
    $ErrorActionPreference='Stop'
    Import-Module "$PSHOME\Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1"
    $a=Get-AppxPackage -Name OpenAI.Codex
    if($a.PackageFamilyName -ne 'OpenAI.Codex_2p2nqsd0c76g0'){throw 'Package'}
    $m=(Get-AppxPackageManifest -Package $a.PackageFullName).Package.Applications.Application
    $app=$m | Where-Object {$_.Id -eq 'App'}
    $rel=$app.Executable
    $aliasNode=$app.SelectSingleNode(".//*[local-name()='Extension' and @Category='windows.appExecutionAlias']//*[local-name()='ExecutionAlias' and @Alias='chatgpt-desktop.exe']")
    if(!$aliasNode){throw 'No main app execution alias'}
    if($rel -notmatch '^app[\\/](ChatGPT|Codex)\.exe$'){throw 'Entry point'}
    $path=(Resolve-Path -LiteralPath (Join-Path $a.InstallLocation $rel)).Path
    $sig=Get-AuthenticodeSignature -LiteralPath $path
    if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch '^CN="OpenAI OpCo, LLC",'){throw 'Publisher'}
    [Console]::OutputEncoding=[Text.Encoding]::UTF8
    [Console]::Write($path)
  `;
  if (process.platform!=='win32') throw Error('platform');
  const exe=execFileSync(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoLogo','-NonInteractive','-NoProfile','-Command',script],
    {windowsHide:true,stdio:['ignore','pipe','pipe'],timeout:12000,encoding:'utf8'}).replace(/^\uFEFF/,'').trim();
  if(!/\\OpenAI\.Codex_[^\\]+__2p2nqsd0c76g0\\app\\(?:ChatGPT|Codex)\.exe$/i.test(exe)||!existsSync(exe))throw Error('target');
  // Launch via the package-specific App execution alias. Direct CreateProcess
  // on the image drops the MSIX identity needed by Skydive. Never search PATH.
  const local=process.env.LOCALAPPDATA;
  if(!local || !isAbsolute(local))throw Error('package-alias');
  const alias=join(local,'Microsoft','WindowsApps','OpenAI.Codex_2p2nqsd0c76g0','chatgpt-desktop.exe');
  let target;
  try {target=readlinkSync(alias);} catch {throw Error('package-alias');}
  if(target.toLowerCase()!==exe.toLowerCase())throw Error('package-alias');
  return {exe,alias};
}

export function startClient(isolated, onLaunch) {
  const {exe,alias}=installed();
  const flags=['--remote-debugging-pipe'];
  const env={...process.env};
  let profile;
  if(isolated) {
    profile=mkdtempSync(join(tmpdir(),'StarryCodexLab-'));
    env.CODEX_HOME=join(profile,'home');
    env.CODEX_ELECTRON_USER_DATA_PATH=join(profile,'profile');
    mkdirSync(env.CODEX_HOME);
    mkdirSync(env.CODEX_ELECTRON_USER_DATA_PATH);
    flags.push('--user-data-dir='+env.CODEX_ELECTRON_USER_DATA_PATH,'--no-first-run','--no-default-browser-check','--disable-sync');
  }
  // Keep Electron's regular argv[0] and working directory. Only the isolated
  // trial above overrides the profile. Failure falls back to AppId in C#.
  const child=spawn(alias,flags,{argv0:exe,cwd:dirname(exe),env,stdio:['ignore','ignore','ignore','pipe','pipe']});
  child.on('error',()=>{});
  if(!child.pid)throw Error('launch');
  onLaunch(child.pid,profile);
  return child;
}

// Only the private stdio handles of this child are used. Keep them alive
// until the application exits, including when wallpaper rendering is off.
export function transport(child) {
  const input=child.stdio[3],output=child.stdio[4];
  let serial=0,ended=false,buffer='';
  const pending=new Map(), decoder=new StringDecoder('utf8');
  function end() {
    if(ended)return;
    ended=true;buffer='';
    for(const op of pending.values()){clearTimeout(op.timer);op.reject(Error('pipe-closed'))}
    pending.clear();
  }
  output.on('data',chunk=>{
    if(ended)return;
    buffer+=decoder.write(chunk);
    if(buffer.length>8*1024*1024){end();return;}
    for(let i;(i=buffer.indexOf('\0'))!==-1;){
      const data=buffer.slice(0,i);buffer=buffer.slice(i+1);
      if(!data)continue;
      let reply;
      try{reply=JSON.parse(data)}catch{end();return}
      const op=pending.get(reply.id);
      if(!op)continue;
      clearTimeout(op.timer);pending.delete(reply.id);
      if(reply.error)op.reject(Error('protocol-'+op.method));
      else op.resolve(reply.result);
    }
  });
  for(const s of [input,output]){s.on('error',end);s.on('close',end)}
  child.on('exit',end);
  function send(method,params={},sessionId) {
    if(ended)return Promise.reject(Error('pipe-closed'));
    const id=++serial;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(id);reject(Error('timeout-'+method))},
        method==='Target.getTargets'?30000:10000);
      pending.set(id,{method,resolve,reject,timer});
      input.write(JSON.stringify({id,method,params,sessionId})+'\0');
    });
  }
  return {send,get closed(){return ended}};
}

// .NET may flush a UTF-8 BOM when it creates the redirected writer.
// Only the explicit command releases the host, even across chunks.
export function waitForHandoff(stream,timeout=27000) {
  return new Promise(resolve=>{
    let input='';
    function done(reason){
      clearTimeout(timer);
      stream.off('end',onEnd).off('data',onData).pause();
      resolve(reason);
    }
    const onEnd=()=>done('launcher closed');
    const onData=chunk=>{
      input=(input+chunk).slice(-32);
      if(input.trim()==='ready')done('ready');
    };
    const timer=setTimeout(()=>done('timeout'),timeout);
    stream.setEncoding('utf8').once('end',onEnd).on('data',onData);
  });
}

export function appPage(t) {
  return t.type==='page' && t.url.startsWith('app://-/') && !t.url.startsWith('app://-/application-network');
}
export async function pages(pipe,screen=appPage) {
  const {targetInfos}=await pipe.send('Target.getTargets',{filter:[{type:'page'}]});
  return targetInfos.filter(screen).map(t=>t.targetId);
}
export async function waitForPage(pipe,timeout=25000,screen=appPage) {
  const end=Date.now()+timeout;
  do {
    const targets=await pages(pipe,screen);
    if(targets.length)return targets;
    await wait(350);
  }while(!pipe.closed&&Date.now()<end);
  return [];
}
