import assert from 'node:assert/strict';
import {inBrowser} from '../source/browser.mjs';

// All route changes and input below are confined to the local preview.
const fixture=new URL('../内嵌壁纸预览.html',import.meta.url).href;
await inBrowser(async({send,evaluate,delay})=>{
  const run=(fn,...args)=>evaluate('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  async function waitFor(fn,message,...args){
    for(let i=0;i<90;i++){
      if(await run(fn,...args))return;
      await delay(60);
    }
    assert.fail(message);
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1500,height:940,deviceScaleFactor:1,mobile:false});
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await send('Page.navigate',{url:fixture});
  await send('Page.bringToFront');
  await waitFor(()=>document.querySelector('canvas[data-winter-wind][data-playing=true]') &&
    getComputedStyle(document.querySelector('[data-starry-art]')).opacity==='0.5','Winter preview did not start');
  await run(()=>{
    const root=document.querySelector('#root');
    const style=document.createElement('style');
    style.textContent=`
      .bg-surface,.bg-surface-card,.settings-dialog,.settings-dialog-sidebar,
      .messaging-root,.thread-pane,.message-bubble,.settings-dialog-content,
      [class~="electron:bg-surface"] {background:var(--color-surface)}
      .settings-dialog-backdrop {position:fixed;inset:0;background:#0003;z-index:9}
      .settings-dialog {position:fixed;inset:22% 20%;display:flex;z-index:10}
      .settings-dialog-sidebar {width:27%}
      .test-control,[role=dialog].test-other {background-color:rgb(47,39,67)}
      .test-page {width:100%;padding:40px}
      .test-page input,.test-page button {display:block;width:220px;height:44px}
    `;
    document.head.append(style);
    const stage=root.querySelector('[data-starry-art]');
    const routeTest=window.routeTest={root,stage,original:root.querySelector('[data-app-shell-frame]'),
      snow:stage.querySelector('canvas[data-winter-road]'),wind:stage.querySelector('canvas[data-winter-wind]')};
    // Sample WebGL and snow independently. A moving overlay alone should not
    // mask an accidentally frozen portrait during a navigation.
    const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    ctx.canvas.width=128;ctx.canvas.height=80;
    routeTest.sample=(canvas,wind)=>{
      ctx.clearRect(0,0,128,80);
      if(wind)ctx.drawImage(canvas,0,0,128,80);
      else ctx.drawImage(canvas,canvas.width*.22,canvas.height*.05,canvas.width*.30,canvas.height*.24,0,0,128,80);
      const pixels=ctx.getImageData(0,0,128,80).data;
      let hash=0;
      for(let i=wind?1:3;i<pixels.length;i+=4)hash=Math.imul(hash,31)+pixels[i]|0;
      return hash;
    };
    routeTest.controls=node=>{
      node.classList.add('test-page');
      node.innerHTML='<input class="test-control" aria-label="试写"><button class="test-control">确认</button>';
      node.querySelector('button').onclick=()=>node.dataset.clicked='yes';
    };
    routeTest.portal=()=>{
      const host=document.createElement('div');
      host.id='test-portal';
      host.innerHTML=`<div class="settings-dialog-backdrop"></div>
        <div class="settings-dialog" role="dialog" aria-modal="true">
          <aside class="settings-dialog-sidebar"></aside>
          <div data-settings-panel="true" class="bg-surface"><div class="settings-dialog-content" id="test-modal-content"></div></div>
        </div>`;
      routeTest.controls(host.querySelector('#test-modal-content'));
      document.body.append(host);
    };
  });
  const alpha=selector=>run(sel=>{
    const ctx=document.createElement('canvas').getContext('2d');
    const style=getComputedStyle(document.querySelector(sel));
    ctx.fillStyle=style.backgroundColor;
    ctx.fillRect(0,0,1,1);
    return style.backgroundImage==='none'?ctx.getImageData(0,0,1,1).data[3]:255;
  },selector);
  async function checkRoute(name,...surfaces){
    await run(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    for(const selector of surfaces)assert.ok(await alpha(selector)<255,name+' still opaque at '+selector);
    const hash=()=>run(()=>{
      const {snow,wind,stage,root,sample}=window.routeTest;
      if(stage.parentElement!==root || document.querySelectorAll('[data-starry-art]').length!==1 ||
         getComputedStyle(stage).opacity!=='0.5' || getComputedStyle(stage).visibility!=='visible' ||
         stage.querySelectorAll('canvas').length!==2 ||
         ![snow,wind].every(c=>stage.contains(c) && c.dataset.playing==='true' &&
           c.clientWidth>0 && c.clientHeight>0 && getComputedStyle(c).pointerEvents==='none'))return null;
      return [sample(snow,false),sample(wind,true)];
    });
    const initial=await hash();
    assert.ok(initial,name+' replaced or hid a wallpaper layer');
    for(let n=0;n<30;n++){
      await delay(90);
      const next=await hash();
      assert.ok(next,name+' lost a wallpaper layer');
      if(next.every((v,i)=>v!==initial[i]))return;
    }
    assert.fail(name+' froze the snowfall or character');
  }
  async function interact(selector){
    for(const tag of ['input','button']){
      const target=selector+' '+tag;
      assert.equal(await alpha(target),255,'Control background was lost at '+target);
      const point=await run(sel=>{
        const node=document.querySelector(sel);
        const {left,top,width,height}=node.getBoundingClientRect();
        const x=left+width/2,y=top+height/2;
        return document.elementFromPoint(x,y)===node?{x,y}:null;
      },target);
      assert.ok(point,'Blocked control at '+target);
      for(const type of ['mousePressed','mouseReleased']){
        await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
      }
      if(tag==='input'){
        await send('Input.insertText',{text:'切换试写'});
        assert.equal(await run(sel=>document.querySelector(sel).value,target),'切换试写');
      } else assert.equal(await run(sel=>document.querySelector(sel).dataset.clicked,selector),'yes');
    }
  }
  await checkRoute('conversation','main');
  await run(()=>{
    const {root,original,controls}=window.routeTest;
    const retained=document.createElement('div');
    retained.dataset.appShellActivePage='false';
    retained.hidden=true;
    original.before(retained);
    retained.append(original);
    const active=document.createElement('div');
    active.dataset.appShellActivePage='true';
    active.style.display='contents';
    active.id='test-active';
    active.innerHTML=`<div data-app-shell-frame="true" data-app-shell-page-surface="true">
      <div data-app-shell-workspace-row="true" data-app-shell-workspace="true">
        <div data-app-shell-surface-backing="true" aria-hidden="true"></div>
        <aside class="app-shell-left-panel"></aside><main data-app-shell-main-surface="default">
          <div data-app-shell-main-pane="true">
            <main id="test-dot" class="flex h-full w-full flex-col overflow-y-auto bg-surface text-default">
              <div id="test-dot-input" data-dot-composer="true"></div>
              <div role="dialog" class="test-other">普通弹窗</div>
            </main>
          </div>
        </main>
      </div>
    </div>`;
    controls(active.querySelector('[data-dot-composer]'));
    root.append(active);
  });
  const frame='#test-active [data-app-shell-frame]';
  const pane='#test-active main[data-app-shell-main-surface]';
  await checkRoute('Dot',frame,pane,'#test-dot');
  await interact('#test-dot-input');
  assert.equal(await alpha('.test-other'),255);
  await run(()=>document.getElementById('test-dot').classList.replace('bg-surface','bg-surface-card'));
  await checkRoute('Dot card',frame,pane,'#test-dot');
  for(const workspace of [true,false]){
    await run(wrapped=>{
      const root=document.createElement('div');
      root.id='test-dot';
      root.className='messaging-root messaging-embedded';
      root.innerHTML=wrapped?'<div class="workspace"><main class="thread-pane"></main></div>':
        '<div class="thread-pane flex-1"></div>';
      root.querySelector('.thread-pane').innerHTML='<div class="message-bubble">消息</div><div data-dot-composer="true"></div>';
      document.getElementById('test-dot').replaceWith(root);
      window.routeTest.controls(root.querySelector('[data-dot-composer]'));
    },workspace);
    await checkRoute(workspace?'Dot workspace':'Dot embedded thread',frame,pane,'.messaging-root','.thread-pane');
    for(const sel of ['.messaging-root','.thread-pane'])assert.equal(await alpha(sel),0,sel+' should be clear');
    assert.equal(await alpha('.message-bubble'),255,'Dot bubbles must keep their native background');
    await interact('#test-dot [data-dot-composer]');
  }
  await run(()=>{
    const panel=document.createElement('div');
    panel.id='test-settings';
    panel.dataset.settingsPanel='true';
    panel.className='relative isolate flex h-full min-h-0 min-w-0 flex-col overflow-visible bg-surface';
    panel.innerHTML='<div id="settings-content" class="flex h-full min-h-0 flex-col electron:bg-surface"></div>';
    window.routeTest.controls(panel.firstElementChild);
    document.getElementById('test-dot').replaceWith(panel);
  });
  await checkRoute('full-page settings',frame,pane,'#test-settings','#settings-content');
  await interact('#settings-content');
  await run(()=>{
    const {original}=window.routeTest;
    document.getElementById('test-active').remove();
    original.parentElement.replaceWith(original);
  });
  await checkRoute('return to conversation','main');
  // The search input is transparent even before customization. The opaque
  // layer to test is the sticky directory header's pseudo-element.
  await run(()=>{
    const page=document.createElement('div');
    page.id='plugin-check';
    page.innerHTML=`
      <style>
        #plugin-check {position:fixed;inset:20% 15%;overflow:auto;z-index:10}
        #plugin-check [data-sticky] {position:sticky;top:0;z-index:30;padding:22px}
        #plugin-check [data-sticky]::before {content:"";position:absolute;inset:0;pointer-events:none;z-index:-1;background:#191919;border-radius:12px 12px 0 0}
        #plugin-check .border-primary-outline {display:inline-flex;border:1px solid #444;border-radius:22px;padding:6px 14px}
        #plugin-check input {background:transparent;border:0}
      </style>
      <div data-sticky="true" data-expand-search="true"><div class="border-primary-outline">
        <input id="plugins-store-page-search" type="text" placeholder="搜索插件">
      </div><button>技能</button></div>
      <div style="height:1200px"></div><div data-sticky="true" id="other-sticky"><input></div>`;
    document.querySelector('main').append(page);
    const header=page.querySelector('[data-sticky]');
    page.onscroll=()=>header.dataset.scrolled=String(page.scrollTop>0);
    header.querySelector('button').onclick=()=>header.querySelector('input').id='plugins-page-search';
  });
  const headerStyle=(selector='#plugin-check [data-sticky]')=>run(sel=>{
    const bg=getComputedStyle(document.querySelector(sel),'::before');
    return [bg.backgroundColor,bg.backdropFilter,bg.borderTopLeftRadius];
  },selector);
  const native=['rgb(25, 25, 25)','none','12px'];
  const glass=['rgba(35, 27, 62, 0.32)','blur(12px)','12px'];
  assert.deepEqual(await headerStyle(),glass);
  assert.deepEqual(await headerStyle('#other-sticky'),native);
  await run(()=>document.querySelector('#plugins-store-page-search').focus());
  await send('Input.insertText',{text:'工具'});
  assert.equal(await run(()=>document.querySelector('#plugins-store-page-search').value),'工具');
  assert.equal(await run(()=>getComputedStyle(document.querySelector('#plugin-check .border-primary-outline')).borderColor),'rgb(197, 164, 255)');
  const top=await run(()=>document.querySelector('#plugin-check [data-sticky]').getBoundingClientRect().top);
  await run(()=>{document.querySelector('#plugin-check').scrollTop=240});
  await waitFor(()=>document.querySelector('#plugin-check [data-scrolled=true]'),'Header did not scroll');
  assert.deepEqual(await headerStyle(),['rgba(35, 27, 62, 0.68)','blur(16px)','12px']);
  assert.equal(await run(()=>document.querySelector('#plugin-check [data-sticky]').getBoundingClientRect().top),top);
  await run(()=>{
    const button=document.querySelector('#plugin-check button');
    const rect=button.getBoundingClientRect();
    document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2).click();
    document.querySelector('#plugin-check').scrollTop=0;
  });
  await waitFor(()=>document.querySelector('#plugin-check [data-scrolled=false] #plugins-page-search'),'Skills tab blocked');
  assert.deepEqual(await headerStyle(),glass);
  await run(()=>document.querySelector('[data-theme=light]').click());
  await waitFor(()=>document.querySelector('#root').dataset.starryTone==='light','Light mode');
  assert.deepEqual(await headerStyle(),native);
  await run(()=>{document.querySelector('#plugin-check').remove();document.querySelector('[data-theme=dark]').click()});
  console.log('Plugin and skills header, scrolling, input focus, unrelated headers and light theme passed.');
  await run(()=>window.routeTest.portal());
  const portal=['.settings-dialog','.settings-dialog-sidebar','.settings-dialog-backdrop',
    '.settings-dialog-content','.settings-dialog [data-settings-panel]'];
  await checkRoute('settings portal',...portal);
  const dark=await alpha('.settings-dialog');
  assert.ok(dark>55 && dark<185,'Expected translucent settings surface');
  await run(()=>document.querySelector('[data-theme=light]').click());
  await checkRoute('light settings portal',...portal);
  assert.notEqual(await alpha('.settings-dialog'),dark,'Settings should adapt to the light theme');
  await run(()=>document.querySelector('[data-theme=dark]').click());
  await interact('#test-modal-content');
  await run(()=>document.getElementById('test-portal').remove());
  await checkRoute('close settings','main');
  // Radix mounts the switcher outside #root. The summary panel can also
  // dock, in which case it must retain its original surface.
  await run(()=>{
    const host=document.createElement('div');
    host.id='glass-test';
    host.innerHTML=`
      <style>
        #glass-test > div {background:rgb(45,45,47);width:240px;padding:12px;border-radius:16px}
        #glass-test button {color:white}
        #mode-test,#output-test {position:fixed;top:125px;z-index:9}
        #mode-test {left:16px} #output-test {right:16px}
        #other-menu,#docked-test {position:absolute;right:200vw}
      </style>
      <div id="mode-test" role="menu" data-compact="true"><div><button role="menuitem">
        <span><span class="truncate font-openai-sans leading-4">Codex</span>
        <span class="truncate text-codex-description leading-4">构建、调试和发布</span></span>
      </button></div></div>
      <div id="output-test" class="group/summary-panel rounded-2xl bg-surface-elevated-secondary"
        data-summary-panel-variant="summary" data-summary-panel-density="default"><button>输出内容</button></div>
      <div id="other-menu" role="menu" data-compact="true"><button role="menuitem">普通菜单</button></div>
      <div id="docked-test" data-summary-panel-variant="summary"></div>`;
    document.body.append(host);
  });
  async function checkGlass(enabled){
    for(const sel of ['#mode-test','#output-test','#other-menu','#docked-test']){
      const target=sel==='#mode-test'||sel==='#output-test';
      const glass=enabled&&target;
      const style=await run(sel=>{
        const node=document.querySelector(sel),s=getComputedStyle(node);
        const button=node.querySelector('button'),r=button?.getBoundingClientRect();
        return [s.backgroundColor,s.backdropFilter,s.outlineStyle,s.opacity,
          r&&button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))];
      },sel);
      assert.deepEqual(style.slice(0,4),glass?['rgba(35, 27, 62, 0.7)','blur(16px)','solid','1']:
        ['rgb(45, 45, 47)','none','none','1'],sel);
      if(target)assert.ok(style[4],'Blocked control at '+sel);
    }
  }
  await checkGlass(true);
  await run(()=>document.querySelector('[data-theme=light]').click());
  await waitFor(()=>document.querySelector('#root').dataset.starryTone==='light','Light theme did not load');
  await checkGlass(false);
  await run(()=>document.querySelector('[data-theme=dark]').click());
  await waitFor(()=>document.querySelector('#root').dataset.starryTone==='dark','Dark theme did not load');
  await checkGlass(true);
  console.log('Switcher and summary glass, input hit tests, light mode and unrelated surfaces passed.');
  await run(()=>window.routeTest.portal());
  await checkRoute('reopen settings',...portal);
  await run(()=>window.starryPreview({enabled:false}));
  assert.equal(await run(()=>document.querySelectorAll('[data-starry-art],[data-starry-frame],[data-starry-surface],canvas[data-winter-road],canvas[data-winter-wind]').length),0);
  for(const selector of ['main','.settings-dialog','.settings-dialog-sidebar'])assert.equal(await alpha(selector),255,selector+' not restored');
  await run(()=>document.getElementById('test-portal').remove());
  await checkGlass(false);
  console.log('Conversation, retained Dot layouts, full-page and portal settings, continuous wind and snow, input and cleanup passed.');
});
