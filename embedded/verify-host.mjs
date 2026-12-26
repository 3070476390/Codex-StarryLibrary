// Exercises the exact renderer/transport with a non-personal, offline test page.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {PassThrough} from 'node:stream';
import {transport,waitForPage,waitForHandoff} from './client.mjs';
import {openSurface,prepareArtwork} from './surface.mjs';
const project=new URL('../',import.meta.url);
const winter=readFileSync(new URL('../winter-road/雪落长街-3840x2160.png',import.meta.url));
assert.deepEqual([winter.readUInt32BE(16),winter.readUInt32BE(20)],[3840,2160]);
const winterDigest=createHash('sha256').update(winter).digest('hex');
const input=new PassThrough();
const signal=waitForHandoff(input,1500);
input.write('\uFEFF');
assert.equal(await Promise.race([signal,wait(20,'waiting')]),'waiting','BOM must not release wallpaper');
input.write('rea');
assert.equal(await Promise.race([signal,wait(20,'waiting')]),'waiting','Partial handoff');
input.end('dy\r\n');
assert.equal(await signal,'ready');
const skipped=new PassThrough();
const closed=waitForHandoff(skipped,1500);
skipped.end();
assert.equal(await closed,'launcher closed');
assert.equal(await waitForHandoff(new PassThrough(),20),'timeout');
console.log('Splash handoff, split command, early close and timeout passed.');
const fixture=new URL('内嵌壁纸预览.html',project).href;
const root=mkdtempSync(join(tmpdir(),'StarrySurfaceTest-'));
const exe=[process.env.ProgramFiles+'/Google/Chrome/Application/chrome.exe',process.env['ProgramFiles(x86)']+'/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const child=spawn(exe,[
  '--headless=new','--remote-debugging-pipe','--user-data-dir='+root,
  '--disable-sync','--no-first-run','--no-default-browser-check','--disable-extensions',
  '--disable-component-update','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
  '--window-size=1500,940',fixture
],{windowsHide:true,stdio:['ignore','ignore','ignore','pipe','pipe']});
const pipe=transport(child);
try {
  const [id]=await waitForPage(pipe,12000,t=>t.type==='page' && t.url===fixture);
  assert.ok(id);
  const {sessionId}=await pipe.send('Target.attachToTarget',{targetId:id,flatten:true});
  await pipe.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]},sessionId);
  await pipe.send('Page.bringToFront',{},sessionId);
  async function evaluate(expression){
    const res=await pipe.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId);
    assert.ok(!res.exceptionDetails,res.exceptionDetails?.exception?.description);return res.result?.value;
  }
  // Verify the offline fixture's original PNG bytes, then compare samples of
  // its decoded pixels with the isolated host's image even after blob revocation.
  const portrait=`(()=>{
    const images=document.querySelectorAll('[data-starry-art] img[data-winter-portrait]');
    const image=images[0];
    return images.length===1 && image.dataset.winterPortrait==='smile-4k' &&
      image.complete && image.naturalWidth===3840 && image.naturalHeight===2160 &&
      image.clientWidth>0 && image.clientHeight>0 && getComputedStyle(image).visibility==='visible';
  })()`;
  for(let i=0;i<100 && !await evaluate(portrait);i++)await wait(100);
  assert.ok(await evaluate(portrait),'Offline fixture must load the 4K winter portrait');
  async function fingerprint(checkSource){
    const img=document.querySelector('[data-starry-art] img[data-winter-portrait="smile-4k"]');
    const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
      byte=>byte.toString(16).padStart(2,'0')).join('');
    let png;
    if(checkSource){
      const prefix='data:image/png;base64,';
      if(!img.src.startsWith(prefix))throw Error('Expected a bundled PNG');
      const data=img.src.slice(prefix.length);
      png=await digest(Uint8Array.fromBase64?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),c=>c.charCodeAt(0)));
    }
    const sample=document.createElement('canvas');
    sample.width=128;
    sample.height=120;
    const ctx=sample.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingEnabled=false;
    ctx.drawImage(img,0,0,128,72);
    // Native-resolution patches around both eyes, the smile and the book.
    for(const [i,[x,y]] of [[2755,654],[2997,566],[2936,780],[2918,1437]].entries())
      ctx.drawImage(img,x-16,y-24,32,48,i*32,72,32,48);
    return {png,pixels:await digest(ctx.getImageData(0,0,128,120).data)};
  }
  const sample=check=>evaluate('('+fingerprint.toString()+')('+check+')');
  const reference=await sample(true);
  assert.equal(reference.png,winterDigest,'Bundled preview differs from the current 4K winter PNG');
  await evaluate("window.starryPreview({enabled:false})");
  assert.ok(!await evaluate("!!document.querySelector('[data-starry-art]')"));
  // Give shell layers opaque paint in this offline fixture, so merely
  // transparent-by-default markup cannot satisfy the integration check.
  await evaluate(`(()=>{
    const style=document.createElement('style');
    style.textContent='#root :is([data-app-shell-frame],[data-app-shell-workspace-row],.titlebar,.sidebar-navigation) {background-color: rgb(62, 45, 86)}';
    document.head.appendChild(style);
  })()`);
  const backgrounds=`['[data-app-shell-frame]','[data-app-shell-workspace-row]','.titlebar','.sidebar-navigation']
    .map(sel=>getComputedStyle(document.querySelector(sel)).backgroundColor)`;
  const original=await evaluate(backgrounds);
  assert.deepEqual(original,Array(4).fill('rgb(62, 45, 86)'));
  const fullRoot=`(()=>{
    const root=document.getElementById('root');
    const art=document.querySelector('#root[data-starry-surface="library"] > [data-starry-art="v1"]');
    if(!art || document.querySelectorAll('[data-starry-surface]').length!==1)return false;
    const box=root.getBoundingClientRect(), layer=art.getBoundingClientRect();
    return ['x','y','width','height'].every(k=>Math.abs(box[k]-layer[k])<1);
  })()`;
  assert.equal(await openSurface(pipe,id),null,'Production refuses a file URL');
  const prepared=prepareArtwork();
  {
    assert.equal(createHash('sha256').update(Buffer.concat(prepared.map(s=>Buffer.from(s,'base64'))))
      .digest('hex'),winterDigest,'Preload must use the original 4K PNG');
    await evaluate(`(()=>{
      window.firstPlate=null;
      function watch(){
        const stage=document.querySelector('[data-starry-art]');
        const image=stage?.querySelector('img[data-winter-portrait]');
        if(!image || !image.complete || image.clientWidth<1 || +getComputedStyle(stage).opacity<.34){
          requestAnimationFrame(watch);return;
        }
        window.firstPlate={image,static:!stage.querySelector('canvas')};
      }
      requestAnimationFrame(watch);
    })()`);
  }
  // Exercise a cold start with the current client's page wrapper. Its fill
  // is invisible to tests that only inspect the backing element itself.
  await evaluate(`(()=>{
    const row=document.querySelector('[data-app-shell-workspace-row]');
    const wrap=document.createElement('div');
    wrap.className='contents';
    wrap.style.display='contents';
    wrap.dataset.appShellPageSurface='true';
    const backing=row.querySelector('[data-app-shell-surface-backing]');
    row.append(wrap);
    wrap.append(backing,row.querySelector('main'));
    const css=document.createElement('style');
    css.textContent='[data-app-shell-surface-backing]::before{content:"";position:absolute;inset:0;background:#18191b}';
    document.head.append(css);
  })()`);
  const backingFill="getComputedStyle(document.querySelector('[data-app-shell-surface-backing]'),'::before').backgroundColor";
  assert.equal(await evaluate(backingFill),'rgb(24, 25, 27)');
  const before=performance.now(),events=[];
  const progress=step=>events.push({step,ms:Math.round(performance.now()-before)});
  const view=await openSurface(pipe,id,fixture);
  assert.ok(await view.available());
  assert.ok(await view.apply({enabled:true,motion:true,level:35},prepared,progress));
  assert.equal(await evaluate(backingFill),'rgba(0, 0, 0, 0)','Page backing must be transparent on first mount');
  if(view.backingState){
    assert.equal(await view.backingState(),'clear');
    await evaluate(`(()=>{
      const style=document.createElement('style');
      style.id='test-opaque-layer';
      style.textContent='#root#root#root [data-app-shell-surface-backing]::before{content:""!important;background:#18191b!important}';
      document.head.append(style);
    })()`);
    assert.equal(await view.backingState(),'covered');
    assert.ok(await view.healthy(),'A transitional fill must not destroy the wallpaper');
    await evaluate("document.getElementById('test-opaque-layer').remove()");
    assert.equal(await view.backingState(),'clear');
  }
  {
    const total=Math.round(performance.now()-before);
    assert.deepEqual(events.map(e=>e.step),['frame']);
    assert.ok(await evaluate("window.firstPlate?.static && firstPlate.image===document.querySelector('[data-winter-portrait]')"),
      'A visible original frame must precede WebGL and survive the switch');
    console.log('First 4K frame check '+events[0].ms+' ms; motion ready '+total+' ms. Ripple budget 1120 ms.');
    await evaluate('delete window.firstPlate');
  }
  assert.ok(await view.healthy());
  const count="document.querySelectorAll('[data-starry-art]').length";
  const films="document.querySelectorAll('canvas[data-winter-road]').length";
  const windCount="document.querySelectorAll('canvas[data-winter-wind]').length";
  // Read the isolated fixture's character layer directly. The separate snow
  // overlay should never be able to satisfy a check for moving clothes.
  async function windSample(){
    const art=document.querySelector('[data-starry-art]');
    const img=art?.querySelector('img[data-winter-portrait]');
    const layer=art?.querySelector('canvas[data-winter-wind="3d"][data-breath-amplitude="0.75"]');
    const snow=art?.querySelector('canvas[data-winter-road="snow"]');
    if(!img || !layer || !snow || !(img.compareDocumentPosition(layer)&Node.DOCUMENT_POSITION_FOLLOWING) ||
        !(layer.compareDocumentPosition(snow)&Node.DOCUMENT_POSITION_FOLLOWING))return null;
    const style=getComputedStyle(layer);
    if(style.visibility!=='visible' || style.pointerEvents!=='none' || +style.opacity<=0 ||
        layer.width<100 || layer.height<100 || layer.clientWidth<100 || layer.clientHeight<100)return null;
    const c=document.createElement('canvas');
    c.width=128; c.height=96;
    const ctx=c.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(layer,0,0,c.width,c.height);
    const pixels=ctx.getImageData(0,0,c.width,c.height).data;
    let hi=0,lo=255,painted=0;
    for(let i=0;i<pixels.length;i+=4){
      if(pixels[i+3]<100)continue;
      painted++;
      hi=Math.max(hi,pixels[i+1]);lo=Math.min(lo,pixels[i+1]);
    }
    if(painted<512 || hi-lo<32)return null;
    // Transferred canvases expose their rendered pixels but no DOM context.
    if(layer.dataset.renderer!=='worker' && !layer.getContext('webgl2'))return null;
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))).join('.');
  }
  const wind='('+windSample.toString()+')()';
  const checkMovie=async()=>{
    const shown=`(()=>{
      const c=document.querySelector('[data-starry-art] canvas[data-winter-road="snow"][data-playing="true"]');
      return c && c.width>100 && c.height>100 && c.clientWidth>0 && c.clientHeight>0 &&
        getComputedStyle(c).visibility==='visible' && getComputedStyle(c).pointerEvents==='none' && +getComputedStyle(c).opacity>0;
    })()`;
    for(let i=0;i<60 && !await evaluate(shown);i++)await wait(75);
    assert.ok(await evaluate(shown),'No live snowfall surface in the isolated fixture');
    assert.ok(await evaluate(portrait),'Missing winter portrait');
    assert.equal((await sample(false)).pixels,reference.pixels,'Wrong 4K image in the live winter layer');
    assert.equal(await evaluate(films),1,'Expected exactly one snowfall surface');
    let first;
    for(let i=0;i<60 && !first;i++){
      first=await evaluate(wind);
      if(!first)await wait(75);
    }
    assert.equal(await evaluate(windCount),1,'Expected one animated character');
    assert.ok(first,'Missing or blank character layer at 75% breath amplitude');
    let next=first;
    for(let i=0;i<25 && next===first;i++){await wait(75);next=await evaluate(wind);}
    assert.ok(next && next!==first,'Only the snow is moving');
    assert.equal(await evaluate("document.querySelectorAll('canvas[data-night-reading]').length"),0);
  };
  await checkMovie();
  if(view.independent){
    assert.equal(await view.independent(),true,'Isolated wallpaper did not start the dedicated worker');
    console.log('Dedicated winter worker confirmed in the isolated host.');
  }
  // Reproduce a blur during startup followed by a missed window focus event.
  // The browser is still in front, so document.hasFocus() already reports true.
  await evaluate("window.dispatchEvent(new Event('blur'))");
  const activeSnow='document.querySelector("canvas[data-winter-road]")?.dataset.playing';
  assert.equal(await evaluate(activeSnow),'false');
  assert.ok(await evaluate('document.hasFocus() && !document.hidden'));
  await wait(120);
  assert.ok(await view.healthy());
  assert.equal(await evaluate(activeSnow),'true','Lost focus event left the first frame frozen');
  await checkMovie();
  console.log('Missing focus event recovered without remounting the wallpaper.');
  assert.equal(await evaluate(count),1);
  assert.ok(await evaluate(fullRoot));
  assert.deepEqual(await evaluate(backgrounds),Array(4).fill('rgba(0, 0, 0, 0)'));
  assert.equal(await evaluate("getComputedStyle(document.querySelector('main')).backgroundColor"),'rgba(0, 0, 0, 0)');
  const firstSize=await evaluate("(()=>{const img=document.querySelector('[data-starry-art] img');return [img.naturalWidth,img.naturalHeight]})()");
  assert.deepEqual(firstSize,[3840,2160]);
  assert.ok(await view.apply({enabled:true,motion:false,level:20}));
  await wait(580);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('[data-starry-art]')).opacity"),'0.2');
  assert.equal(await evaluate(count),1);
  assert.equal(await evaluate(films),0);
  assert.equal(await evaluate(windCount),0,'Static mode must remove the 3D canvas');
  assert.ok(await evaluate(portrait),'Static mode must keep the winter portrait');
  assert.equal((await sample(false)).pixels,reference.pixels,'Wrong 4K image in static mode');
  assert.ok(await view.apply({enabled:true,motion:true,level:50}));
  await checkMovie();
  // A route change can replace the workspace while leaving the root intact.
  // Also exercise removal of the decorative node itself as a separate case.
  await evaluate("window.originalWind=document.querySelector('canvas[data-winter-wind]');true");
  for(const change of [
    `(()=>{const row=document.querySelector('[data-app-shell-workspace-row]');row.replaceWith(row.cloneNode(true));})()`,
    "document.querySelector('[data-starry-art]').remove()"
  ]){
    await evaluate(change);
    for(let i=0;i<40;i++){
      await wait(50);
      if(await view.healthy() && await evaluate(fullRoot))break;
    }
    assert.ok(await view.healthy(),change);
    assert.ok(await evaluate(fullRoot),change);
    assert.equal(await evaluate(count),1);
    assert.ok(await evaluate("window.originalWind===document.querySelector('canvas[data-winter-wind]')"),'Lost the GPU canvas');
    await checkMovie();
    assert.deepEqual(await evaluate(backgrounds),Array(4).fill('rgba(0, 0, 0, 0)'));
  }
  await view.apply({enabled:false});
  assert.equal(await evaluate(count),0);
  assert.equal(await evaluate(films),0);
  assert.equal(await evaluate(windCount),0,'Disabling the wallpaper must remove the 3D canvas');
  assert.equal(await evaluate("!!document.querySelector('[data-starry-surface]')"),false);
  assert.deepEqual(await evaluate(backgrounds),original);
  assert.notEqual(await evaluate("getComputedStyle(document.querySelector('main')).backgroundColor"),'rgba(0, 0, 0, 0)');
  {
    // A cold shell can hold the decoded plate at zero opacity across many
    // paints. Release it in place and require a single upload and visible ack.
    await evaluate(`(()=>{
      const css=document.createElement('style');
      css.textContent='#root > [data-starry-art]{opacity:0!important;transition:none!important}';
      document.head.append(css);
      const observer=new MutationObserver(records=>{
        if(window.heldPlate){
          const p=window.heldPlate;
          if(records.some(r=>[...r.removedNodes].some(n=>n===p.stage || n===p.image)))p.detached=true;
          return;
        }
        const stage=document.querySelector('#root > [data-starry-art]');
        const image=stage?.querySelector('img[data-winter-portrait]');
        if(!image?.complete || image.naturalWidth!==3840 || image.naturalHeight!==2160)return;
        const p=window.heldPlate={stage,image,src:image.src,observer,css,
          hidden:+getComputedStyle(stage).opacity===0};
        setTimeout(()=>{
          css.sheet.cssRules[0].style.removeProperty('opacity');
          p.released=true;
        },450);
      });
      observer.observe(document.querySelector('#root'),{childList:true,subtree:true});
    })()`);
    let uploads=0;
    const probe=await openSurface({
      get closed(){return pipe.closed;},
      send(method,params,session){
        if(method==='Runtime.callFunctionOn' && typeof params.arguments?.[1]?.value==='string')uploads++;
        return pipe.send(method,params,session);
      }
    },id,fixture);
    const acks=[];
    assert.ok(await probe.apply({enabled:true,motion:true,level:50},prepared,step=>{
      if(step==='frame' || step==='throttled')acks.push(evaluate(`!!(window.heldPlate?.released &&
        heldPlate.hidden && +getComputedStyle(heldPlate.stage).opacity>0)`));
    }));
    assert.deepEqual(await Promise.all(acks),[true],'Expected one acknowledgement after the plate became visible');
    assert.equal(uploads,prepared.length,'A hidden plate must not trigger another 4K transfer');
    assert.ok(await evaluate(`(()=>{
      const p=window.heldPlate;
      p.observer.disconnect();p.css.remove();delete window.heldPlate;
      return !p.detached && p.stage===document.querySelector('[data-starry-art]') &&
        p.image===p.stage.querySelector('img[data-winter-portrait]') && p.image.src===p.src;
    })()`),'A hidden plate must reuse the same stage and decoded image');
    await checkMovie();
    await probe.apply({enabled:false});
    await probe.leave();
    console.log('Delayed visibility (450 ms), one 4K transfer, visible frame handoff and motion passed.');
    // Simulate a failed WebGL context only in this offline isolated world.
    const {frameTree:{frame}}=await pipe.send('Page.getFrameTree',{},sessionId);
    const {executionContextId:contextId}=await pipe.send('Page.createIsolatedWorld',
      {frameId:frame.id,worldName:'StarryLibrary.Visuals.v1'},sessionId);
    const isolated=async expression=>{
      const r=await pipe.send('Runtime.evaluate',{contextId,expression,returnByValue:true},sessionId);
      assert.ok(!r.exceptionDetails,r.exceptionDetails?.exception?.description);
    };
    // Fail after canvas transfer. Only fresh DOM canvases may handle fallback.
    await isolated(`globalThis.originalWorker=window.Worker;
      window.Worker=class {
        postMessage(){setTimeout(()=>this.onmessage?.({data:{type:'error'}}),35);}
        terminate(){}
      };true`);
    assert.ok(await view.apply({enabled:true,motion:true,level:50}));
    await checkMovie();
    assert.equal(await view.independent(),false);
    await view.apply({enabled:false});
    console.log('Asynchronous worker failure recovered on new main-thread canvases.');
    await isolated(`window.Worker=undefined;
      globalThis.originalContext=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,...rest){
        return type==='webgl2'?null:originalContext.call(this,type,...rest)
      };true`);
    const fallback=[];
    try {
      assert.ok(await view.apply({enabled:true,motion:true,level:50},prepared,e=>fallback.push(e)));
      assert.deepEqual(fallback,['frame','still']);
      assert.ok(await view.healthy());
      assert.ok(await evaluate(portrait));
      assert.equal(await evaluate(films),0);
      assert.equal(await evaluate(windCount),0);
    } finally {
      await isolated('HTMLCanvasElement.prototype.getContext=originalContext;delete globalThis.originalContext');
    }
    assert.ok(await view.apply({enabled:true,motion:true,level:50}));
    await checkMovie();
    // Suppress the next RAF in the local fixture. Exercise the independent
    // timer, the normal clock handoff and a genuinely unfocused window.
    await isolated(`globalThis.originalRAF=window.requestAnimationFrame;
      document.hasFocus=()=>false;
      window.dispatchEvent(new Event('blur'));
      window.requestAnimationFrame=cb=>{globalThis.savedFrame=cb;return 1;};true`);
    try {
      assert.ok(await view.healthy());
      assert.equal(await view.playing(),false);
      assert.equal(await evaluate(activeSnow),'false','A real blur must pause the clock');
      assert.equal(await view.pauseReason(),'blur');
      await isolated(`delete document.hasFocus;window.dispatchEvent(new Event('focus'));true`);
      await wait(1150);
      assert.equal(await view.playing(),true,'Visible stage stayed frozen when RAF was unavailable');
      await checkMovie();
      await isolated(`window.requestAnimationFrame=originalRAF;originalRAF(savedFrame);true`);
      await wait(180);
      assert.equal(await view.playing(),true);
      await checkMovie();
    }finally{
      await isolated(`window.requestAnimationFrame=originalRAF;
        delete document.hasFocus;
        window.Worker=originalWorker;delete globalThis.originalWorker;
        delete globalThis.originalRAF;delete globalThis.savedFrame;true`);
    }
    await pipe.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]},sessionId);
    for(let i=0;i<24 && await evaluate(films);i++)await wait(75);
    assert.equal(await evaluate(films),0,'Respect the system reduced-motion setting');
    assert.equal(await view.pauseReason(),'reduced-motion');
    assert.equal(await view.playing(),false);
    assert.ok(await view.healthy());
    // A saved animation selection applies only to this wallpaper.
    assert.ok(await view.apply({enabled:true,motion:true,explicitMotion:true,level:50}));
    await checkMovie();
    assert.equal(await view.playing(),true);
    assert.equal(await evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"),true);
    assert.notEqual(await view.pauseReason(),'reduced-motion');
    assert.ok(await view.apply({enabled:true,motion:false,level:50}));
    assert.equal(await evaluate(films),0,'Still must stop the animation');
    assert.ok(await view.apply({enabled:true,motion:true,explicitMotion:false,level:50}));
    assert.equal(await evaluate(films),0,'Automatic mode follows reduced motion again');
    assert.equal(await view.pauseReason(),'reduced-motion');
    await pipe.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]},sessionId);
    await checkMovie();
    console.log('Animation timer, foreground recovery, and reduced-motion preference passed.');
    await view.apply({enabled:false});
    console.log('Failed WebGL initialization kept the original 4K image. Motion recovery passed.');
    // The current host must also recognize Dot/settings on cold start, with
    // no default main and a cached shell that must not qualify on its own.
    await evaluate(`(()=>{
      const frame=document.querySelector('[data-app-shell-frame]');
      const copy=frame.cloneNode(true);
      frame.dataset.appShellActivePage='false';
      frame.hidden=true;
      copy.id='routed-frame';
      window.routedFrame=copy;
    })()`);
    assert.equal(await view.available(),false);
    await evaluate("document.querySelector('#root').append(window.routedFrame)");
    for(const markup of ['<div class="messaging-root messaging-embedded"><main class="thread-pane"></main></div>',
      '<div data-settings-panel="true"><div class="flex h-full flex-col electron:bg-surface"></div></div>']){
      await evaluate(`(()=>{
        const shell=window.routedFrame;
        const pane=document.createElement('div');
        pane.dataset.appShellMainPane='true';
        pane.innerHTML=${JSON.stringify(markup)};
        shell.querySelector('main[data-app-shell-main-surface], [data-app-shell-main-pane]').replaceWith(pane);
      })()`);
      assert.ok(await view.available(),markup);
      assert.ok(await view.apply({enabled:true,motion:true,level:50}),markup);
      await checkMovie();
      assert.ok(await view.healthy());
      await view.apply({enabled:false});
      assert.equal(await evaluate(count),0);
    }
    console.log('Cold activation on Dot and settings with a retained hidden workspace passed.');
  }
  await view.leave();
  console.log('Native winter host',
    'Private child pipe, origin restriction, isolated world, 4K PNG digest and portrait samples, snowfall, winter wind at 75% breath, mount, update, remount and cleanup passed.');
} finally {
  if(!pipe.closed) await pipe.send('Browser.close').catch(()=>{});
}
