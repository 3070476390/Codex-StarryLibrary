import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {renderer} from './renderer.mjs';
const master=new URL('../winter-road/雪落长街-3840x2160.png',import.meta.url);
const guard="location.protocol==='app:' && location.hostname==='-' && window===top";
const shell='#root [data-app-shell-frame="true"] > [data-app-shell-workspace-row="true"][data-app-shell-workspace="true"]';
const supported=String.raw`(()=>{
  return Array.from(document.querySelectorAll('${shell}')).some(row=>
    !row.closest('[hidden],[data-app-shell-active-page="false"]') &&
    row.querySelector('main[data-app-shell-main-surface="default"], .messaging-root.messaging-embedded, [data-settings-panel], main.flex.h-full.w-full.flex-col.overflow-y-auto:is(.bg-surface,.bg-surface-card)') &&
    row.querySelector(':scope > [data-app-shell-surface-backing="true"][aria-hidden="true"],:scope > [data-app-shell-page-surface], [data-app-shell-main-pane="true"]'));
})()`;

// Prepare the original pixels in the host while the splash is playing. This
// does not contact the client, open a page or start a second renderer.
export function prepareArtwork(){
  const bytes=readFileSync(master);
  if(bytes.length<24 || bytes.length>32*1024*1024 ||
     bytes.readUInt32BE(0)!==0x89504e47 || bytes.readUInt32BE(16)!==3840 ||
     bytes.readUInt32BE(20)!==2160)throw Error('art-invalid');
  const chunks=[],size=768*1024;
  for(let i=0;i<bytes.length;i+=size)chunks.push(bytes.subarray(i,i+size).toString('base64'));
  return chunks;
}

// No window discovery outside the child. This module only knows how to
// decorate a verified app shell. The test harness substitutes its own local fixture.
export async function openSurface(pipe,id,fixture=null) {
  if (fixture && fixture!==new URL('../内嵌壁纸预览.html',import.meta.url).href) throw Error('unknown-fixture');
  const {sessionId}=await pipe.send('Target.attachToTarget',{targetId:id,flatten:true});
  const cmd=(method,args)=>pipe.send(method,args,sessionId);
  const leave=async()=>{if(!pipe.closed)await pipe.send('Target.detachFromTarget',{sessionId}).catch(()=>{});};
  try {
    const {frameTree:{frame}}=await cmd('Page.getFrameTree');
    if(fixture ? frame.url!==fixture : !frame.url.startsWith('app://-/')){await leave();return null;}
    const {executionContextId:contextId}=await cmd('Page.createIsolatedWorld',{
      frameId:frame.id,worldName:'StarryLibrary.Visuals.v1'
    });
    const scope=fixture?'location.href==='+JSON.stringify(fixture)+' && window===top':guard;
    // Only booleans return from the renderer. Never relay page data to a log.
    async function check(expr,error='surface-error') {
      const r=await cmd('Runtime.evaluate',{contextId,expression:'('+scope+') && ('+expr+')',
        awaitPromise:true,returnByValue:true,silent:true});
      if(r.exceptionDetails)throw Error(error);
      return r.result?.value===true;
    }
    const cleanup='globalThis.libraryArt?.dispose();delete globalThis.libraryArt;delete globalThis.pieces;if(globalThis.libraryURL){URL.revokeObjectURL(globalThis.libraryURL);delete globalThis.libraryURL;}';
    const clear=()=>check('(()=>{'+cleanup+'return true})()');
    // Send bytes as data, not as megabytes of source to compile. Keep at
    // most three chunks in flight. Indexing preserves order across replies.
    async function transfer(chunks){
      const receive=`function(index,data){
        if(!(${scope}) || !Array.isArray(globalThis.pieces))return false;
        pieces[index]=Uint8Array.fromBase64?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),c=>c.charCodeAt(0));
        return true;
      }`;
      for(let i=0;i<chunks.length;i+=3){
        const replies=await Promise.all(chunks.slice(i,i+3).map((data,j)=>
          cmd('Runtime.callFunctionOn',{executionContextId:contextId,functionDeclaration:receive,
            arguments:[{value:i+j},{value:data}],returnByValue:true,silent:true})));
        if(replies.some(r=>r.exceptionDetails || r.result?.value!==true))throw Error('art-transfer');
      }
    }
    async function apply(options,prepared=null,progress=()=>{}) {
      const settings=JSON.stringify({motion:options.motion,explicitMotion:options.explicitMotion===true,level:options.level});
      const still=JSON.stringify({motion:false,level:options.level});
      if(!options.enabled) return clear();
      async function update(){
        // If initial GPU setup fails, keep the same decoded image in place.
        // A transport error is handled by the normal reconnect path.
        // The plate is already visible. Let the async worker report its first
        // draw (or complete fallback) before confirming motion to the host.
        const ok=await check(`(async()=>{try{
          if(!libraryArt.update(${settings}))return false;
          await libraryArt.settled?.();
          return libraryArt.status();
        }catch{return false}})()`);
        if(ok)return true;
        if(!options.motion || !await check('libraryArt.update('+still+') && libraryArt.status()'))return false;
        progress('still');
        return true;
      }
      if(await check('globalThis.libraryArt?.status()===true'))return update();
      if(!await check(supported))return false;
      const chunks=prepared??prepareArtwork();
      try {
        if(!await check('(()=>{'+cleanup+'globalThis.pieces=[];return true})()'))return false;
        await transfer(chunks);
        const ok=await check('(async()=>{const source=globalThis.libraryURL=URL.createObjectURL(new Blob(pieces,{type:"image/png"}));delete globalThis.pieces;globalThis.libraryArt='+renderer()+';return await libraryArt.start('+still+');})()','mount-error');
        if(!ok){await clear();return false;}
        // Paint the final, correctly framed 4K plate before creating the
        // WebGL rig. A hidden/throttled window must not block this handoff.
        // The first layout can still have zero size or opacity. Recheck the
        // same decoded image, without clearing the layer or uploading it again.
        const visible=String.raw`(()=>{
          const stage=document.querySelector('[data-starry-surface="library"] > [data-starry-art="v1"]');
          if(!stage || !libraryArt.status())return false;
          const style=getComputedStyle(stage),image=stage.querySelector('img[data-winter-portrait="smile-4k"]');
          return stage.clientWidth>160 && stage.clientHeight>100 && style.pointerEvents==='none'
            && +style.zIndex<0 && style.visibility==='visible' && +style.opacity>=.98*Number(stage.style.opacity)
            && +style.opacity>0 && image?.complete && image.naturalWidth===3840 && image.naturalHeight===2160
            && image.clientWidth>0 && image.clientHeight>0 && libraryArt.backingClear?.()!==false;
        })()`;
        const deadline=performance.now()+1450;
        let missedPaints=0;
        for(;;){
          const painted=await check(`new Promise(resolve=>{
            const timer=setTimeout(()=>resolve(false),180);
            requestAnimationFrame(()=>requestAnimationFrame(()=>{
              clearTimeout(timer);
              resolve(true);
            }));
          })`);
          if(await check(visible)){
            // A busy compositor may miss the first callback pair even when
            // the DOM is ready. Allow two more chances before falling back.
            if(painted || ++missedPaints>=3 || performance.now()>=deadline){
              progress(painted?'frame':'throttled');
              break;
            }
          }
          if(await check("libraryArt.paused?.('accessibility')===true")){
            progress('skip');
            break;
          }
          // A replaced root needs a new mount. Don't spend the visibility
          // budget waiting on an old, disconnected workspace.
          if(!await check('libraryArt.status()'))throw Error('frame-not-visible');
          if(performance.now()>=deadline){
            // Preserve a valid plate under a slow or temporarily hidden shell.
            progress('deferred');
            break;
          }
          await delay(45);
        }
        if(options.motion && !await update()){
          await clear();return false;
        }
        return true;
      } catch(e) {
        await clear().catch(()=>{});
        throw e;
      }
    }
    return {apply,clear,leave,available:()=>check(supported),
      healthy:()=>check('globalThis.libraryArt?.status()===true'),
      playing:()=>check('globalThis.libraryArt?.playing?.()===true'),
      independent:()=>check('document.querySelector(\'body [data-starry-art="v1"] canvas[data-winter-wind="3d"]\')?.dataset.renderer==="worker"'),
      async backingState(){
        if(await check('globalThis.libraryArt?.backingClear?.()===true'))return 'clear';
        if(await check('globalThis.libraryArt?.backingClear?.()===false'))return 'covered';
        return 'not visible';
      },
      async pauseReason(){
        // Only query fixed flags in our isolated renderer. Do not inspect the page.
        for(const reason of ['hidden','accessibility','reduced-motion','blur']){
          if(await check("globalThis.libraryArt?.paused?.('"+reason+"')===true"))return reason;
        }
        return 'no-progress';
      }};
  }catch(err){await leave();throw err;}
}
