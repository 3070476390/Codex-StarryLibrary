import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {inBrowser,testDirectory} from '../source/browser.mjs';

// Exercise only the local sample. All five surfaces load the production sheet.
const fixture=new URL('../预览/界面效果/星夜毛玻璃.html',import.meta.url);
await inBrowser(async({send,evaluate,delay})=>{
  const run=(fn,...args)=>evaluate('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const view=async name=>run(n=>document.querySelector('[data-view="'+n+'"]').click(),name);
  const capture=async name=>{
    if(!process.argv.includes('--capture'))return;
    const {data}=await send('Page.captureScreenshot',{format:'png'});
    writeFileSync(new URL(name+'.png',testDirectory('毛玻璃')),Buffer.from(data,'base64'));
  };
  const read=(selector,...keys)=>run((sel,props)=>{
    const style=getComputedStyle(document.querySelector(sel));
    return props.map(key=>style[key]);
  },selector,keys);
  const check=async(sel,color,blur)=>assert.deepEqual(
    await read(sel,'backgroundColor','backdropFilter','opacity','filter'),[color,blur,'1','none'],sel);
  const point=async(selector,click=false)=>{
    const pos=await run(sel=>{
      const node=document.querySelector(sel);
      const {left,top,width,height}=node.getBoundingClientRect();
      const x=left+width/2,y=top+height/2;
      return node.contains(document.elementFromPoint(x,y))?{x,y}:null;
    },selector);
    assert.ok(pos,'Blocked target '+selector);
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...pos});
    if(click) for(const type of ['mousePressed','mouseReleased'])
      await send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...pos});
  };
  const plain=sel=>check(sel,'rgb(41, 41, 43)','none');
  const tile='.grid > div', second=tile+':nth-child(2)', pill='[data-quick-chat-glass-group]';
  const menu=sel=>check(sel,'rgba(35, 27, 62, 0.7)','blur(16px)');
  const memory=()=>check('#memory','rgba(29, 23, 53, 0.82)','blur(20px)');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:fixture.href});
  await send('Page.bringToFront');
  for(let n=0;n<80;n++){
    if(await run(()=>document.readyState==='complete' && !!document.querySelector('#pets')))break;
    await delay(60);
  }
  await run(async()=>{const img=new Image();img.src='../../winter-road/雪落长街-3840x2160.png';await img.decode()});
  await check(tile,'rgba(38, 31, 65, 0.6)','blur(14px)');
  await check(pill,'rgba(35, 27, 62, 0.75)','blur(16px)');
  for(const part of ['composer','voice-controls','mascot-badge'])
    await check('[data-avatar-overlay-native-surface-id="'+part+'"]','rgba(0, 0, 0, 0)','none');
  assert.deepEqual(await read(tile+' .glyph','opacity','filter'),['1','none']);
  await point(second+' button',true);
  assert.deepEqual(await read(second,'borderColor','backgroundColor'),['rgb(197, 164, 255)','rgba(65, 46, 103, 0.68)']);
  assert.notEqual((await read(tile,'borderColor'))[0],'rgb(197, 164, 255)');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
  await capture('伙伴');
  await view('menus');
  await menu('#account');
  await menu('#help');
  await capture('菜单');
  await point('#helpTrigger',true);
  assert.ok(await evaluate('document.getElementById("help").hidden'));
  await point('#helpTrigger',true);
  await point('#help button');
  assert.deepEqual(await read('#help button','backgroundColor'),['rgba(169, 133, 255, 0.18)']);
  await run(()=>{
    const m=document.getElementById('account');
    m.style.removeProperty('width');
    m.classList.add('w-57');
    const test=document.createElement('aside');
    test.hidden=true;
    test.innerHTML='<div id="other" data-radix-menu-content role="menu" aria-labelledby="another"></div>'+
      '<div role="dialog" id="confirm"></div><div id="live" data-quick-chat-glass-group="true"></div>'+
      '<fieldset><div class="grid"><div id="generic" class="bg-surface min-h-56 rounded-2xl"><button aria-pressed="true"></button></div></div></fieldset>';
    document.body.append(test);
  });
  await menu('#account');
  // Test each panel width without the rail class or inline sidebar width.
  for(const width of ['w-[var(--dropdown-overlay-width)]','w-[var(--dropdown-overlay-panel-width)]']){
    await run(cls=>{document.getElementById('account').className=cls;},width);
    await menu('#account');
  }
  for(const sel of ['#other','#confirm','#live','#generic'])await plain(sel);
  await view('memory');
  await plain('#account');
  await plain('#help');
  await memory();
  await capture('摘要');
  await point('#memory input',true);
  await send('Input.insertText',{text:'雪'});
  assert.equal(await evaluate('document.querySelector("#memory input").value'),'雪');
  await run(()=>document.querySelector('[data-memory-section-id]').remove());
  await memory();
  for(const tone of ['light','plain',null]){
    await run(t=>{
      const root=document.querySelector('#root');
      if(t)root.dataset.starryTone=t;
      else root.removeAttribute('data-starry-surface');
      document.querySelector('#profile').setAttribute('aria-expanded','true');
    },tone);
    for(const sel of ['#account','#help','#memory',pill,tile])await plain(sel);
  }
  console.log('PASS: five glass surfaces, nested materials, hover/selection, keyboard input, closed menus, unrelated surfaces, light/opaque/off.');
});
