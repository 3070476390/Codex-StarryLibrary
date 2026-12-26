import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { inBrowser } from '../source/browser.mjs';

// Render only the local fixture in a fresh, offline, headless browser.
const local = file => new URL('../' + file, import.meta.url);
const stage = '#root[data-starry-surface="library"] > [data-starry-art="v1"]';
const page = local('内嵌壁纸预览.html').href;
await inBrowser(async ({send, evaluate, delay}) => {
  const size = async (width, height) => {
    await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
    await delay(130);
  };
  const click = sel => evaluate('document.querySelector(' + JSON.stringify(sel) + ').click()');
  const wait = async condition => {
    for (let i=0; i<100; i++) {
      if (await evaluate(condition)) return;
      await delay(55);
    }
    const detail = await evaluate('document.querySelector("#info")?.textContent');
    throw new Error(condition + ' — ' + detail);
  };
  const styles = sel => evaluate('(()=>{const s=getComputedStyle(document.querySelector(' + JSON.stringify(sel) +
    '));return {bg:s.backgroundColor,opacity:s.opacity,pointer:s.pointerEvents,z:s.zIndex,blur:s.backdropFilter}})()');
  const hasPaint = (sel, pseudo=null) => evaluate('(()=>{const s=getComputedStyle(document.querySelector('+
    JSON.stringify(sel)+'),'+JSON.stringify(pseudo)+');return s.backgroundImage!=="none" || s.backgroundColor!=="rgba(0, 0, 0, 0)"})()');
  const layers = [['[data-app-shell-frame]'],['[data-app-shell-fade]'],['[data-thread-composer-backdrop]'],
    ['[data-thread-scroll-footer]','::before'],['[data-thread-scroll-footer]','::after']];
  // Chromium serializes color-mix as color(srgb ...), but a literal tint
  // can be rgba(...). Resolve both to the same four channels in the fixture.
  const tint = sel => evaluate(`(()=>{
    const c=document.createElement('canvas').getContext('2d');
    c.fillStyle=getComputedStyle(document.querySelector(${JSON.stringify(sel)})).backgroundColor;
    c.fillRect(0,0,1,1);
    return [...c.getImageData(0,0,1,1).data];
  })()`);
  const portrait = stage+' img[data-winter-portrait="smile-4k"]';
  const loaded = `(()=>{const img=document.querySelector('${portrait}');
    return img?.complete && img.naturalWidth===3840 && img.naturalHeight===2160})()`;
  const snowfall = stage+' canvas[data-winter-road="snow"]';
  const character = stage+' canvas[data-winter-wind="3d"][data-breath-amplitude="0.75"]';
  const filmCount = 'document.querySelectorAll("canvas[data-winter-road]").length';
  const windCount = 'document.querySelectorAll("canvas[data-winter-wind]").length';
  const playing = 'document.querySelector('+JSON.stringify(snowfall)+')?.dataset.playing';
  // Sample the transparent overlay above the street, excluding the lamps
  // and the portrait. Only moving flakes should change its alpha values.
  function layerHash(selector, wind) {
    const film=document.querySelector(selector);
    if(!film || !film.width || !film.height || !film.clientWidth || !film.clientHeight ||
       getComputedStyle(film).visibility==='hidden' || +getComputedStyle(film).opacity===0) return null;
    const sample=document.createElement('canvas');
    sample.width=160; sample.height=96;
    const ctx=sample.getContext('2d',{willReadFrequently:true});
    if(wind)ctx.drawImage(film,0,0,sample.width,sample.height);
    else ctx.drawImage(film,film.width*.22,film.height*.05,film.width*.30,film.height*.24,0,0,sample.width,sample.height);
    const rgba=ctx.getImageData(0,0,sample.width,sample.height).data;
    let hash=2166136261, painted=0, clear=0;
    if(wind){
      // Check actual color changes on the isolated WebGL layer, independent
      // of the snow overlay. Blank or uniform buffers must not pass.
      let low=255,high=0;
      for(let i=0;i<rgba.length;i+=4){
        if(rgba[i+3]<100)continue;
        painted++;
        low=Math.min(low,rgba[i+1]);high=Math.max(high,rgba[i+1]);
        hash=Math.imul(hash^rgba[i+1],16777619);
      }
      return painted>512 && high-low>32 ? hash : null;
    }
    for(let i=3;i<rgba.length;i+=4){
      if(rgba[i]>4)painted++;
      if(rgba[i]===0)clear++;
      hash=Math.imul(hash^rgba[i],16777619);
    }
    return painted>5 && clear>sample.width*sample.height/2 ? hash : null;
  }
  const snow='('+layerHash.toString()+')('+JSON.stringify(snowfall)+',false)';
  const wind='('+layerHash.toString()+')('+JSON.stringify(character)+',true)';
  const checkSnow = async moving => {
    await wait(loaded);
    await wait(filmCount+'===1 && '+playing+'==="'+moving+'" && '+snow+'!==null');
    await wait(windCount+'===1 && '+wind+'!==null');
    assert.equal((await styles(snowfall)).pointer,'none');
    assert.equal((await styles(character)).pointer,'none');
    if(moving){
      for(const layer of [snow,wind]){
        const start=await evaluate(layer);
        assert.notEqual(start,null);
        await wait('((value)=>value!==null && value!=='+start+')('+layer+')');
      }
    } else {
      await delay(150);
      const frozen=await evaluate(snow);
      const still=await evaluate(wind);
      assert.notEqual(frozen,null,'A blurred window should retain its last frame');
      assert.notEqual(still,null,'A blurred window should retain the character');
      await delay(280);
      assert.equal(await evaluate(snow),frozen,'Snowfall continued while paused');
      assert.equal(await evaluate(wind),still,'The character moved while paused');
    }
  };
  const capture = async (mode, title) => {
    await click('[data-theme=' + mode + ']');
    await wait('document.documentElement.classList.contains("' + mode + '")');
    await delay(550);
    await wait(`getComputedStyle(document.querySelector('${stage}')).opacity==="0.5"`);
    assert.equal(await evaluate('document.querySelector("#opacity").value'), '50');
    assert.equal((await styles(stage)).pointer, 'none');
    assert.ok(Number((await styles(stage)).z) < 0);
    for (const selector of ['[data-app-shell-frame]', '[data-app-shell-workspace-row]',
      '[data-app-shell-surface-backing]', 'main', '.sidebar-navigation', '.titlebar[data-app-shell-main-titlebar]']) {
      assert.equal((await styles(selector)).bg, 'rgba(0, 0, 0, 0)', mode+' '+selector);
    }
    const [,green,blue,alpha] = await tint('.app-shell-left-panel');
    assert.ok(blue>green && Math.abs(alpha / 255 - .18)<.01, mode+' sidebar tint');
    assert.equal((await styles('.titlebar')).blur, 'none');
    for (const part of layers) assert.equal(await hasPaint(...part),false,mode+' '+part);
    assert.equal((await styles('.composer')).blur, 'blur(12px)');
    const glass = await tint('.composer');
    assert.ok(glass[3]>0 && glass[3]<255, mode+' translucent composer');
    assert.equal((await styles('.file')).opacity, '1');
    assert.equal((await styles('.chat')).opacity, '1');
    assert.equal(await evaluate('document.querySelectorAll("[data-starry-art]").length'), 1);
    assert.equal(await evaluate('document.querySelectorAll("[data-starry-surface]").length'), 1);
    const data = await send('Page.captureScreenshot', {format:'png',captureBeyondViewport:false});
    const bytes = Buffer.from(data.data, 'base64');
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1500,940]);
    writeFileSync(local('预览/界面效果/内嵌壁纸-' + title + '.png'), bytes);
    console.log(mode, bytes.length, 'bytes, 1500 × 940');
  };
  const verifySize = async (width, height) => {
    await size(width, height);
    const state = await evaluate(`(()=>{
      const wall=document.querySelector('${stage}').getBoundingClientRect();
      const host=document.getElementById('root').getBoundingClientRect();
      const t=document.querySelector('textarea');
      t.scrollIntoView({block:'nearest',behavior:'instant'});
      const input=t.getBoundingClientRect();
      const hit=[.05,.5,.95].every(x=>document.elementFromPoint(input.x+input.width*x,input.y+input.height/2)===t);
      const image=document.querySelector('${portrait}').getBoundingClientRect();
      return {hit, aligned:['x','y','width','height'].every(k=>Math.abs(wall[k]-host[k])<1),
        overflow:document.documentElement.scrollWidth-innerWidth,
        ratio:image.width/image.height, bars:document.querySelector('pre').scrollWidth-document.querySelector('pre').clientWidth};
    })()`);
    assert.ok(state.hit && state.aligned && state.overflow<=1 && Math.abs(state.ratio-16/9)<.003 && state.bars<=1,
      width + 'px ' + JSON.stringify(state));
    console.log(width + ' × ' + height, 'layout and input hit-tests passed');
  };
  await size(1500,940);
  await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await send('Page.navigate',{url:page});
  await send('Page.bringToFront');
  await wait(loaded);
  await evaluate('document.fonts.ready.then(()=>true)');
  await checkSnow(true);
  await capture('dark','星夜');
  await capture('light','月白');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-contrast',value:'more'}]});
  await wait('document.getElementById("root").getAttribute("data-starry-tone")==="plain"');
  assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-starry-art]")).visibility'),'hidden');
  assert.ok(await hasPaint('[data-app-shell-frame]'));
  assert.equal((await styles('.composer')).blur,'none');
  await wait(filmCount+'===0');
  await wait(windCount+'===0');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await checkSnow(true);
  assert.equal(await hasPaint('[data-app-shell-frame]'),false);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await wait(filmCount+'===0');
  await click('[data-mode=glow]');
  await checkSnow(true);
  assert.ok(await evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"));
  await click('[data-mode=still]');
  await wait(filmCount+'===0');
  await wait(windCount+'===0');
  assert.ok(await evaluate(loaded),'Static mode must retain the winter portrait');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('${portrait}')).visibility`),'visible');
  await click('[data-mode=glow]');
  await checkSnow(true);
  // Dispatching blur alone leaves the headless document focused. Model both
  // signals while a media change triggers a real focus-state reconciliation.
  await evaluate('document.hasFocus=()=>false; window.dispatchEvent(new Event("blur"))');
  try {
    await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
    await checkSnow(false);
  } finally {
    await evaluate('delete document.hasFocus; window.dispatchEvent(new Event("focus"))');
  }
  await checkSnow(true);
  for (const pct of [5,60,35,50]) {
    await evaluate('document.querySelector("#opacity").value='+pct+';document.querySelector("#opacity").dispatchEvent(new Event("input"))');
    await wait('getComputedStyle(document.querySelector("[data-starry-art]")).opacity==="' + (pct/100) + '"');
  }
  await evaluate('document.querySelector("textarea").focus()');
  await send('Input.insertText',{text:'本地试写'});
  assert.equal(await evaluate('document.querySelector("textarea").value'),'本地试写');
  await click('#clear');
  assert.equal(await evaluate('document.querySelector("textarea").value'),'');
  for (const [w,h] of [[1686,1136],[1366,768],[1920,760],[960,950],[768,1024],[430,930],[360,820],[320,720]]) {
    await verifySize(w,h);
  }
  // The preview toolbar and footer are outside the actual Codex workspace.
  // Remove their height for this test so that the stage itself is exactly UHD.
  await evaluate(`(()=>{
    const style=document.createElement('style');
    style.id='winter-test-uhd';
    style.textContent='body > header, body > footer {display:none}';
    document.head.appendChild(style);
  })()`);
  try {
    await verifySize(3840,2160);
    await wait(`(()=>{const c=document.querySelector('${snowfall}');return c?.width===3840 && c.height===2160})()`);
    const dimensions=await evaluate(`(()=>{
      const wall=document.querySelector('${stage}');
      const img=document.querySelector('${portrait}');
      const c=document.querySelector('${snowfall}');
      return [[wall.clientWidth,wall.clientHeight],[img.clientWidth,img.clientHeight],
        [c.clientWidth,c.clientHeight],[c.width,c.height]];
    })()`);
    assert.deepEqual(dimensions,Array(4).fill([3840,2160]),'Expected 1:1 UHD portrait and animation layer');
    await checkSnow(true);
    assert.ok(await evaluate(`(()=>{
      const image=document.querySelector('${portrait}').getBoundingClientRect();
      const actor=document.querySelector('${character}').getBoundingClientRect();
      return actor.left>image.left+image.width*.20 && actor.left<=image.left+2755 &&
        actor.right>image.left+2997 && actor.top<image.top+566 && actor.bottom>image.top+1437;
    })()`),'The character canvas should cover the eyes and book but leave the left street unobstructed');
    console.log('4K still, right-side winter wind and 1:1 transparent moving snow overlay passed.');
  } finally {
    await evaluate('document.getElementById("winter-test-uhd").remove()');
  }
  await size(1500,940);
  await click('[data-theme=dark]');
  for (let cycle=0;cycle<2;cycle++) {
    if (cycle) {
      await click('[data-mode=glow]');
      await checkSnow(true);
    }
    await click('[data-mode=off]');
    await wait('!document.querySelector("[data-starry-art],[data-starry-surface]")');
    await delay(120);
    assert.equal(await evaluate(filmCount),0);
    assert.equal(await evaluate(windCount),0);
    assert.equal(await evaluate('document.querySelectorAll("img[data-winter-portrait]").length'),0);
    assert.equal(await evaluate('document.getAnimations().length'),0);
    assert.equal(await evaluate('document.querySelectorAll("style").length'),1);
    assert.equal((await styles('main')).bg,'rgb(19, 17, 40)');
    for (const part of layers) assert.equal(await hasPaint(...part),true,'Restored '+part);
    assert.equal(await evaluate("!!document.querySelector('[data-starry-tone],[data-starry-anchor],[data-starry-frame]')"),false);
    assert.notEqual((await styles('.sidebar-navigation')).bg,'rgba(0, 0, 0, 0)');
    assert.equal((await styles('.composer')).blur,'none');
    assert.equal(await evaluate('document.querySelector("#opacity").disabled'),true);
  }
  console.log('Snowfall, winter wind at 75% breath, still, focus, intensity, typing, removal and reattachment passed.');
});
