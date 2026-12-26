import assert from 'node:assert/strict';
import { inBrowser } from '../source/browser.mjs';

const page = new URL('../内嵌壁纸预览.html', import.meta.url).href;

// The winter rig submits one indexed WebGL draw per frame. Timestamp the
// submission in its own realm, even if delivery to the page is delayed.
function observeDraws(report) {
  const gl = WebGL2RenderingContext.prototype;
  // Deliberately slow eight draws AFTER the hover benchmark. The worker and
  // the fallback share this clock; a healthy run should recover on its own.
  let slow=0;
  if(typeof document==='undefined')self.addEventListener('message',event=>{
    if(event.data?.testLoad){event.stopImmediatePropagation();slow=8;}
  });
  const draw = gl.drawElements;
  gl.drawElements = function (...args) {
    const result = draw.apply(this, args);
    if(slow>0){
      slow--;
      const start=performance.now();
      while(performance.now()-start<23){ /* controlled workload in test realm */ }
    }
    report(performance.timeOrigin + performance.now());
    return result;
  };
}

function instrument(renderer, observe) {
  const frames = [], pulses = [];
  window.hoverTest = {frames, pulses};
  if (renderer === 'main') {
    window.Worker = undefined;
    observe(at => frames.push(at));
    return;
  }
  // Only the local fixture creates script blobs. Preserve their contents,
  // lifetime and CSP checks. Keep test messages away from the app listener.
  const create = URL.createObjectURL.bind(URL);
  URL.createObjectURL = blob => {
    if (blob.type === 'text/javascript') {
      const probe = `"use strict";(${observe})(at => postMessage({hoverDraw:at}));\n`;
      blob = new Blob([probe, blob], {type:blob.type});
    }
    return create(blob);
  };
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      hoverTest.load=()=>this.postMessage({testLoad:true});
      this.addEventListener('message', event => {
        const data = event.data;
        if (Number.isFinite(data?.hoverDraw)) {
          event.stopImmediatePropagation();
          frames.push(data.hoverDraw);
        } else if (data?.type === 'pulse') {
          pulses.push({frames:data.frames, time:data.totalTime, maxGap:data.maxGap, fps:data.fps});
        }
      });
    }
  };
}

// Use the same Radix portal shape as verify-routes. Recreate it on each
// pointer entry so both the material and DOM churn are exercised.
function fixture() {
  const layers = ['road', 'wind'].map(key => document.querySelector('canvas[data-winter-' + key + ']'));
  const sample = document.createElement('canvas');
  sample.width = 192;
  sample.height = 108;
  const ctx = sample.getContext('2d', {willReadFrequently:true});
  hoverTest.sample = () => layers.map((canvas, index) => {
    if (!canvas.isConnected || canvas.dataset.playing !== 'true') throw Error('Wallpaper paused or remounted');
    const {width:w, height:h} = canvas;
    ctx.clearRect(0, 0, 192, 108);
    // The upper-left crop excludes the animated portrait and street lamps.
    const crop = index ? [0, 0, w, h] : [w*.22, h*.05, w*.30, h*.24];
    ctx.drawImage(canvas, ...crop, 0, 0, 192, 108);
    const bytes = ctx.getImageData(0, 0, 192, 108).data;
    let hash = 2166136261, visible = 0;
    for (let i = 0; i < bytes.length; i += 4) {
      if (bytes[i+3] > 4) visible++;
      hash = Math.imul(hash ^ bytes[i + (index ? 1 : 3)], 16777619);
    }
    return visible > (index ? 512 : 5) ? hash : null;
  });
  return [...document.querySelectorAll('.thread:not(.current)')].map(row => {
    const rect = row.getBoundingClientRect();
    row.addEventListener('mouseenter', () => {
      const portal = document.createElement('aside');
      portal.setAttribute('data-radix-popper-content-wrapper', '');
      portal.style.cssText = `position:fixed;left:${rect.right+16}px;top:${rect.top}px;z-index:1000`;
      portal.innerHTML = `<div id="thread-preview" role="dialog" aria-label="Sample"
          class="Popover-test text-sm break-words" style="width:340px;padding:20px;border-radius:16px">
        <div role="presentation"><div class="flex flex-col gap-2 text-start">
          <div class="w-75 max-w-full"><strong></strong><p></p></div>
        </div></div></div>`;
      portal.querySelector('strong').textContent = row.textContent;
      portal.querySelector('p').textContent = document.querySelector('.chat p').textContent.repeat(3);
      document.body.append(portal);
      row.addEventListener('mouseleave', () => portal.remove(), {once:true});
    });
    return {x:rect.left + rect.width/2, y:rect.top + rect.height/2};
  });
}

function blockPage(ms) {
  const start = performance.now();
  while (performance.now() - start < ms) { /* simulate one busy renderer task */ }
  return [performance.timeOrigin + start, performance.timeOrigin + performance.now()];
}

async function verify(renderer) {
  return inBrowser(async ({send, evaluate, delay}) => {
    async function wait(condition) {
      for (let n = 0; n < 120; n++) {
        const value = await evaluate(condition);
        if (value) return value;
        await delay(65);
      }
      const state = await evaluate(`({
        status:document.querySelector('#info')?.textContent,
        renderers:[...document.querySelectorAll('canvas')].map(c=>c.dataset.renderer),
        draws:window.hoverTest?.frames.length, pulses:window.hoverTest?.pulses.length
      })`);
      throw Error(renderer + ' timed out waiting for ' + condition + ' ' + JSON.stringify(state));
    }
    const move = point => send('Input.dispatchMouseEvent', {type:'mouseMoved', ...point});
    const uhd=process.argv.includes('--uhd');
    await send('Emulation.setDeviceMetricsOverride', {width:uhd?3840:1500, height:uhd?2160:940, deviceScaleFactor:1, mobile:false});
    await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion', value:'no-preference'}]});
    await send('Page.addScriptToEvaluateOnNewDocument', {source:`(${instrument})('${renderer}', ${observeDraws})`});
    await send('Page.navigate', {url:page});
    await send('Page.bringToFront');
    await wait(`window.hoverTest?.frames.length >= 5 && ['road','wind'].every(key => {
      const list=document.querySelectorAll('canvas[data-winter-'+key+']');
      return list.length===1 && list[0].dataset.renderer==='${renderer}' && list[0].dataset.playing==='true';
    })`);
    if(uhd){
      await evaluate("for(const n of document.querySelectorAll('body>header,body>footer'))n.style.display='none'");
      await wait("(()=>{const c=document.querySelector('canvas[data-winter-road]');return c.width===3840 && c.height===2160 && c.clientWidth===3840 && c.clientHeight===2160})()");
      console.log('Native 3840 x 2160 backing and layout verified.');
    }
    const rows = await evaluate(`(${fixture})()`);
    assert.ok(rows.length >= 2, 'Missing sidebar fixtures');
    const cycles = 4;
    const begin = await evaluate('hoverTest.frames.at(-1)');
    let block;
    for (let n = 0; n < cycles; n++) {
      await move(rows[n % rows.length]);
      await wait(`(() => {
        const panel = document.querySelector('#thread-preview');
        return panel?.offsetHeight > 100 && getComputedStyle(panel).backdropFilter !== 'none';
      })()`);
      const before = await wait('((s)=>s.every(Number.isFinite) && s)(hoverTest.sample())');
      await delay(270);
      await wait(`hoverTest.sample().every((v,i)=>Number.isFinite(v) && v!==${JSON.stringify(before)}[i])`);
      if (n === cycles-1) {
        block = await evaluate(`(${blockPage})(350)`);
        await wait(`hoverTest.frames.at(-1) > ${block[1]} + 35`);
      }
      await move({x:30, y:25});
      await wait('!document.querySelector("#thread-preview")');
      await delay(95);
    }
    const {frames, pulses} = await evaluate('({frames:hoverTest.frames, pulses:hoverTest.pulses})');
    const [start, end] = block;
    const during = frames.filter(t => t > start + 1 && t < end - 1);
    const normal = frames.filter(t => t >= begin && t < start);
    const around = [frames.findLast(t => t <= start), ...during, frames.find(t => t >= end)];
    assert.ok(normal.length > 2 && around.every(Number.isFinite), 'Missing draws around the stall');
    const gaps = around.slice(1).map((t,i) => t - around[i]);
    const result = {renderer, cycles, targetFps:30,
      hoverFps:+(1000 * (normal.length-1) / (normal.at(-1)-normal[0])).toFixed(1),
      blockedMs:Math.round(end-start), drawsWhileBlocked:during.length,
      longestBlockedGapMs:Math.round(Math.max(...gaps))};
    console.log(result);
    if (renderer === 'worker') {
      assert.ok(during.length >= 2, 'Worker stopped drawing while the page was busy');
      assert.ok(pulses.length >= 2 && pulses.at(-1).frames > pulses[0].frames &&
        pulses.at(-1).time > pulses[0].time && Number.isFinite(pulses.at(-1).maxGap),
        'Missing advancing worker pulses ' + JSON.stringify(pulses));
      await evaluate('hoverTest.load()');
      await wait('hoverTest.pulses.at(-1)?.fps===20');
      await wait('hoverTest.pulses.at(-1)?.fps===30');
      console.log('Recovered 30 fps target after a controlled slowdown to 20 fps.');
    } else {
      assert.equal(during.length, 0, 'Main-thread control drew inside a synchronous task');
    }
    return result;
  });
}

const worker = await verify('worker');
const main = await verify('main');
assert.ok(worker.longestBlockedGapMs < main.longestBlockedGapMs, 'Worker did not reduce the stall');
