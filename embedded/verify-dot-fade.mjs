import assert from 'node:assert/strict';
import {inBrowser} from '../source/browser.mjs';

// Simulate both embedded Dot layouts with local markup and native dark fills.
const fixture=new URL('../内嵌壁纸预览.html',import.meta.url).href;
await inBrowser(async({send,evaluate,delay})=>{
  const run=(fn,...args)=>evaluate('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  const media=more=>send('Emulation.setEmulatedMedia',{features:[
    {name:'prefers-reduced-motion',value:'no-preference'},
    {name:'prefers-contrast',value:more?'more':'no-preference'}
  ]});
  const settle=()=>run(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  await send('Emulation.setDeviceMetricsOverride',{width:1500,height:940,deviceScaleFactor:1,mobile:false});
  await media(false);
  await send('Page.navigate',{url:fixture});
  await send('Page.bringToFront');
  for(let i=0;i<100 && !await evaluate('!!document.querySelector("[data-winter-wind][data-playing=true]")');i++)await delay(60);
  assert.ok(await evaluate('!!document.querySelector("[data-winter-wind][data-playing=true]")'),'Missing preview');
  await run(()=>{
    const style=document.createElement('style');
    style.textContent=`
      .messaging-root,.workspace,.thread-pane{position:relative;flex:1;display:flex;min-width:0;min-height:0;background:#181818}
      .thread-pane{flex-direction:column;--messaging-header-inset:112px}
      .conversation-viewport{position:relative;min-height:0;flex:1}
      .messages-scroll{position:absolute;inset:0;overflow-y:auto;padding-top:var(--messaging-header-inset)}
      .message-list{height:2400px;background:repeating-linear-gradient(#eee 0 4px,transparent 4px 40px)}
      .pointer-events-none{pointer-events:none}
      .text-surface.h-36{height:144px;position:absolute;inset:0 0 auto;z-index:20;color:#181818;
        background-image:linear-gradient(to bottom,currentColor,transparent)}
      .conversation-footer{position:absolute;inset:auto 0 0;z-index:2}
      .composer-wrap{border-bottom:12px solid #181818}
      [data-dot-composer]{position:relative;padding-block:12px}
      .transcriptBackdrop-abc{position:absolute;inset:50% 0 0;pointer-events:none}
      .combined-abc{position:absolute;inset:-32px 0 0;background-image:linear-gradient(to top,#181818 50%,transparent)}
      #dot-avatar,#dot-input{background:#322846;display:block;z-index:22}
      #dot-avatar{position:absolute;top:6px;left:48%;height:48px}
      #dot-input{position:relative;height:40px;width:60%;margin:auto}
      #other-thread{position:absolute;left:-9999px}
    `;
    document.head.append(style);
    const other=document.createElement('div');
    other.id='other-thread';
    other.innerHTML='<div class="messages-scroll" data-role="messages-scroll"></div><div class="composer-wrap"></div>';
    document.querySelector('main[data-app-shell-main-surface]').append(other);
  });

  async function mount(portal){
    await run(portal=>{
      document.getElementById('dot-top')?.remove();
      const pane=document.querySelector('[data-app-shell-main-pane]');
      const tag=portal?'div':'main';
      pane.innerHTML=`<div class="messaging-root messaging-embedded">
        ${portal?'':'<div class="workspace">'}<${tag} class="thread-pane flex-1">
          <button id="dot-avatar">弦霜</button>
          <div class="conversation-viewport">
            <div class="messages-scroll peer/transcript" data-role="messages-scroll"><div class="message-list"></div></div>
          </div>
          <div class="conversation-footer"><div class="composer-wrap">
            <div data-dot-composer="true" data-codex-composer-root="">
              <div class="pointer-events-none absolute inset-x-0 top-1/2 bottom-0 transcriptBackdrop-abc">
                <div id="dot-bottom" aria-hidden="true" class="background-abc combined-abc pointer-events-none absolute z-0 inset-x-0 bottom-0 from-surface via-surface"></div>
              </div>
              <input id="dot-input" aria-label="试写">
            </div>
          </div></div>
        </${tag}>${portal?'':'</div>'}</div>`;
      const top=document.createElement('div');
      top.id='dot-top';
      top.setAttribute('aria-hidden','true');
      top.className='pointer-events-none left-[anchor(left)] z-20 h-36 w-[anchor-size(width)] bg-[image:var(--app-shell-content-fade,linear-gradient(to_bottom,currentColor,transparent))] text-surface';
      (portal?document.body:pane.querySelector('.thread-pane')).append(top);
      pane.querySelector('.messages-scroll').scrollTop=800;
    },portal);
    await settle();
  }
  const inspect=()=>run(()=>{
    const node=sel=>document.querySelector(sel);
    const style=sel=>getComputedStyle(node(sel));
    const visibleFill=sel=>{
      const s=style(sel);
      if(s.display==='none'||s.visibility==='hidden'||+s.opacity===0)return false;
      const colors=(s.backgroundImage+' '+s.backgroundColor).match(/rgba?\([^)]*\)/g) || [];
      return colors.some(color=>!color.endsWith(', 0)') || color.startsWith('rgb('));
    };
    const hit=sel=>{
      const item=node(sel), r=item.getBoundingClientRect(), s=getComputedStyle(item);
      return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===item &&
        s.visibility==='visible' && +s.opacity===1 && s.maskImage==='none' && s.backgroundColor==='rgb(50, 40, 70)';
    };
    const wrap=style('.thread-pane .composer-wrap');
    return {
      painted:['#dot-top','#dot-bottom'].map(visibleFill),
      border:wrap.borderBottomColor, width:wrap.borderBottomWidth,
      mask:['.thread-pane .messages-scroll','.thread-pane .message-list'].map(sel=>style(sel).maskImage).join(' '),
      controls:['#dot-avatar','#dot-input'].map(hit),
      position:node('.thread-pane .messages-scroll').scrollTop,
      other:[style('#other-thread .composer-wrap').borderBottomColor,style('#other-thread .messages-scroll').maskImage]
    };
  });
  async function check(active){
    await settle();
    const state=await inspect();
    assert.deepEqual(state.painted,[!active,!active],'Top and bottom paint');
    assert.equal(state.width,'12px','Composer inset changed');
    assert.equal(state.border,active?'rgba(0, 0, 0, 0)':'rgb(24, 24, 24)');
    assert.equal(state.mask.includes('linear-gradient'),active,'Expected a transcript-only fade');
    assert.deepEqual(state.controls,[true,true],'Avatar or composer obscured');
    assert.equal(state.position,800,'Scroll position lost');
    assert.deepEqual(state.other,['rgb(24, 24, 24)','none'],'Unrelated thread changed');
  }
  // Compare the same strip with white and black test content. The difference
  // measures transcript opacity independently of the street beneath it.
  async function sampleFade(){
    const box=await run(()=>{
      const rect=document.querySelector('.thread-pane .messages-scroll').getBoundingClientRect();
      return {x:Math.round(rect.left)+54,y:Math.round(rect.top),width:4,height:Math.floor(rect.height),scale:1};
    });
    const sample=async color=>{
      await run(c=>document.querySelector('.message-list').style.background=c,color);
      await settle();
      const {data}=await send('Page.captureScreenshot',{format:'png',clip:box,captureBeyondViewport:false});
      return run(async src=>{
        const img=new Image();
        img.src='data:image/png;base64,'+src;
        await img.decode();
        const ctx=document.createElement('canvas').getContext('2d');
        ctx.canvas.height=img.height;
        ctx.drawImage(img,0,0);
        const h=img.height;
        return [4,76,116,h-100,h-80,h-22].map(y=>ctx.getImageData(1,y,1,1).data[0]);
      },data);
    };
    const white=await sample('#fff'),black=await sample('#000');
    const alpha=white.map((v,i)=>v-black[i]);
    assert.ok(alpha[0]<12 && alpha[1]>35 && alpha[1]<155 && alpha[2]>245 &&
      alpha[3]>245 && alpha[4]>35 && alpha[4]<155 && alpha[5]<12,'Transcript alpha '+alpha);
    await run(()=>document.querySelector('.message-list').style.removeProperty('background'));
    console.log('Transcript opacity, top to bottom (0–255):',alpha.join(' '));
  }
  for(const portal of [false,true]){
    await mount(portal);
    await check(true);
    await sampleFade();
    await run(()=>document.querySelector('#dot-input').focus({preventScroll:true}));
    await send('Input.insertText',{text:'雪落长街'});
    assert.equal(await evaluate('document.querySelector("#dot-input").value'),'雪落长街');
    const size=()=>run(()=>getComputedStyle(document.querySelector('.thread-pane .messages-scroll')).getPropertyValue('--starry-dot-footer'));
    assert.equal(await size(),'76px');
    const before=(await inspect()).mask;
    await run(()=>document.querySelector('#dot-input').style.height='108px');
    await check(true);
    assert.equal(await size(),'144px');
    assert.notEqual((await inspect()).mask,before,'Fade did not follow the growing composer');
  }
  await media(true);
  await check(false);
  await media(false);
  await check(true);
  await run(()=>window.starryPreview({enabled:false}));
  await check(false);
  assert.equal(await evaluate("document.querySelector('.thread-pane').style.getPropertyValue('--starry-dot-footer')"),'');
  console.log('Dot header/portal, transcript fade, composer, controls, isolation and restoration passed.');
});
