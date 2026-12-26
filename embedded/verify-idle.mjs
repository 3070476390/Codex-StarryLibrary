// Native-size test of the production worker in a local, offline fixture.
// Wall-clock rates count draw submissions, not total GPU usage or power.
import assert from 'node:assert/strict';
import {inBrowser} from '../source/browser.mjs';

const baseline=process.argv.includes('--baseline');
function instrument(){
  const samples=window.winterPulses=[];
  window.Worker=class extends Worker{
    constructor(...args){
      super(...args);
      this.addEventListener('message',({data})=>{
        if(data.type==='pulse')samples.push({...data,at:performance.now()});
      });
    }
  };
}
await inBrowser(async ({send,evaluate,delay})=>{
  const run=(fn,...args)=>evaluate('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  async function wait(test,timeout=6000){
    const start=Date.now();
    do{
      if(await evaluate(test))return;
      await delay(70);
    }while(Date.now()-start<timeout);
    throw Error('Timeout: '+test+' '+JSON.stringify(await evaluate('winterPulses?.slice(-2)')));
  }
  await send('Emulation.setDeviceMetricsOverride',{width:3840,height:2160,deviceScaleFactor:1,mobile:false});
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+instrument.toString()+')()'});
  await send('Page.navigate',{url:new URL('../内嵌壁纸预览.html',import.meta.url).href});
  await send('Page.bringToFront');
  await wait('window.winterPulses?.length>=2',12000);
  await run(()=>{
    for(const n of document.querySelectorAll('body>header,body>footer'))n.style.display='none';
    window.layers=[document.querySelector('canvas[data-winter-road]'),document.querySelector('canvas[data-winter-wind]')];
  });
  await wait('layers[0].width===3840 && layers[0].height===2160 && layers.every(c=>c.dataset.renderer==="worker")');
  const mark=()=>evaluate('performance.now()');
  const move=x=>send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y:260});
  const results={};
  async function rate(label,start,end,target){
    const pulses=await run((a,b)=>winterPulses.filter(p=>p.at>=a && p.at<=b),start,end);
    assert.ok(pulses.length>=3,label+' too few frames');
    const first=pulses[0],last=pulses.at(-1);
    const fps=(last.frames-first.frames)*1000/(last.totalTime-first.totalTime);
    results[label]=+fps.toFixed(1);
    assert.ok(pulses.every(p=>p.fps===target),label+' target '+pulses.map(p=>p.fps));
    assert.ok(fps>target*.62 && fps<target+2,label+' measured '+fps);
  }
  await move(125);
  const active=await mark();
  await delay(2700);
  await rate('foreground',active+.1,await mark(),30);
  await run(()=>{
    const el=document.createElement('aside');
    el.setAttribute('data-app-shell-focus-area','right-panel');
    el.style.cssText='position:fixed;inset:90px 0 0 auto;width:42%;display:block;z-index:50;padding:0;background:none';
    el.innerHTML=`<div role="tabpanel" data-app-shell-tab-panel-controller="files" style="height:100%">
      <header class="@container/file-header" style="height:70px">notes.txt</header>
      <div style="height:100%;display:flex">
        <div data-pierre-editor-surface style="width:68%;white-space:pre;overflow:auto"></div>
        <div data-workspace-file-tree style="width:32%">Project</div>
      </div></div>`;
    const pane=el.querySelector('[data-pierre-editor-surface]');
    pane.textContent='sample draw call\n'.repeat(120);
    document.querySelector('#root [data-app-shell-workspace-row]').append(el);
    if(getComputedStyle(pane).backdropFilter!=='blur(20px)')throw Error('Missing frosted file pane');
  });
  await move(157);
  const start=await mark();
  await delay(14600);
  await rate('filePanelActive',start+400,start+14200,30);
  await delay(3700);
  await rate('filePanelIdle',start+15600,await mark(),baseline?30:20);
  if(!baseline){
    const firstIdle=await run(t=>winterPulses.find(p=>p.at>=t&&p.idle)?.at,start);
    assert.ok(firstIdle-start>=14900 && firstIdle-start<16200,'Idle transition '+(firstIdle-start));
    results.idleDetectedMs=Math.round(firstIdle-start);
  }
  const wake=await mark();
  await move(201);
  await wait('winterPulses.at(-1).at>'+wake+' && winterPulses.at(-1).fps===30',1700);
  await delay(2100);
  await rate('afterMouse',wake+140,await mark(),30);
  assert.ok(await evaluate('layers.every(c=>c.isConnected && c.dataset.playing==="true")'));
  assert.equal(await evaluate('document.querySelectorAll("canvas[data-winter-road]").length'),1);
  if(process.argv.includes('--inputs') && !baseline){
    const actions=[
      ['keyboard',()=>send('Input.dispatchKeyEvent',{type:'keyDown',key:'Shift',code:'ShiftLeft',windowsVirtualKeyCode:16})],
      ['wheel',()=>send('Input.dispatchMouseEvent',{type:'mouseWheel',x:2730,y:500,deltaX:0,deltaY:64})]
    ];
    for(const [label,act] of actions){
      await wait('winterPulses.at(-1)?.idle===true && winterPulses.at(-1).fps===20',18000);
      const at=await mark();
      await act();
      if(label==='keyboard')await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Shift',code:'ShiftLeft',windowsVirtualKeyCode:16});
      await wait('winterPulses.at(-1).at>'+at+' && !winterPulses.at(-1).idle && winterPulses.at(-1).fps===30',1800);
      results[label+'Restored']=true;
    }
  }
  const pulses=await evaluate('winterPulses.slice(2)');
  for(let i=1;i<pulses.length;i++){
    const a=pulses[i-1],b=pulses[i];
    const elapsed=(b.totalTime-a.totalTime)/1000;
    assert.ok(Math.abs((b.time-a.time+16)%16-elapsed)<.22,'Scene jumped at a rate change');
  }
  console.log('Native 4K worker, file pane, continuous 16s motion and mouse wake passed.',results);
});
