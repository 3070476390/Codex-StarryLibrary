import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {inBrowser} from '../browser.mjs';

const out = name => new URL('../../theme/'+name,import.meta.url);
const codes = {};
const lum = color => color.slice(1).match(/../g).reduce((sum,h,i) => {
  const x = Number.parseInt(h,16)/255;
  return sum + [0.2126,0.7152,0.0722][i]*(x<=0.04045?x/12.92:((x+.055)/1.055)**2.4);
},0);
const contrast = (a,b) => (Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
for (const variant of ['dark','light']) {
  const file = variant === 'dark' ? '星夜-深色.txt' : '月白-浅色.txt';
  const txt = codes[variant] = readFileSync(out(file),'utf8');
  assert.match(txt,/^codex-theme-v1:\{[^\r\n]+\}$/);
  const cfg = JSON.parse(txt.slice('codex-theme-v1:'.length));
  assert.equal(cfg.variant,variant);
  assert.equal(cfg.codeThemeId,'catppuccin');
  const t = cfg.theme;
  assert.equal(t.accentSource,'custom');
  assert.equal(t.opaqueWindows,true);
  assert.ok(Number.isInteger(t.contrast) && t.contrast>=0 && t.contrast<=100);
  assert.deepEqual(t.fonts,{code:'JetBrains Mono',ui:'Microsoft YaHei UI'});
  assert.deepEqual(Object.keys(t.semanticColors).sort(),['diffAdded','diffRemoved','skill']);
  for (const x of [t.surface,t.ink,t.accent,...Object.values(t.semanticColors)]) assert.match(x,/^#[a-f0-9]{6}$/i);
  for (const x of [t.ink,t.accent,...Object.values(t.semanticColors)]) assert.ok(contrast(t.surface,x) >= 4.5);
  console.log(file,'text/background',contrast(t.surface,t.ink).toFixed(2));
}
await inBrowser(async ({send,evaluate,delay}) => {
  // Test with a private in-page clipboard stub. Never overwrite the user's clipboard.
  await send('Page.addScriptToEvaluateOnNewDocument',{source:
    "Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.mockCopy=s}}});"});
  const page = out('星夜藏书阁-主题预览.html').href;
  const resize = (width,height) => send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await resize(1440,980);
  await send('Page.navigate',{url:page});
  for(let i=0;i<100;i++) {
    if(await evaluate("document.readyState==='complete' && !!document.querySelector('textarea')?.value")) break;
    await delay(80);
  }
  assert.equal(await evaluate('document.querySelector("img").naturalWidth'),3840);
  await evaluate("document.fonts.ready.then(()=>true)");
  const click = selector => evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
  const preview = async mode => {
    await click('[data-variant='+mode+']');
    await delay(150);
    assert.equal(await evaluate("document.querySelector('#raw').value"),codes[mode]);
    assert.equal(await evaluate("document.querySelector('.desktop').scrollHeight<=document.querySelector('.desktop').clientHeight+1"),true);
    const photo=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    writeFileSync(out(mode==='dark'?'星夜-预览.png':'月白-预览.png'),Buffer.from(photo.data,'base64'));
    await click('#copyTheme');
    assert.equal(await evaluate('window.mockCopy'), codes[mode]);
    await click('#guide');
    assert.equal(await evaluate('document.querySelector("dialog").open'),true);
    await click('#copyRaw');
    assert.equal(await evaluate('window.mockCopy'), codes[mode]);
    await click('#close');
  };
  await preview('dark');
  await preview('light');
  await click('#fonts');
  await evaluate("document.querySelector('#color-ink').value='#382750';document.querySelector('#color-ink').dispatchEvent(new Event('input'))");
  await click('#copyTheme');
  const changed=JSON.parse((await evaluate('window.mockCopy')).split('v1:')[1]);
  assert.equal(changed.theme.ink,'#382750');
  assert.equal(changed.theme.fonts.ui,null);
  await click('[data-variant=dark]');
  assert.equal(await evaluate("document.querySelector('#raw').value"),codes.dark);
  await click('[data-variant=light]');
  assert.equal(await evaluate("document.querySelector('#color-ink').value"),'#382750');
  await click('#reset');
  assert.equal(await evaluate("document.querySelector('#raw').value"),codes.light);
  for (const [w,h] of [[1686,1136],[1366,768],[1120,845],[945,900],[768,1024],[430,920],[360,760],[320,640]]) {
    await resize(w,h);
    await delay(60);
    const status = await evaluate("({screen:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('.workspace,.desktop,pre,.content,.color,.bar,.controls,header,.tablist')].filter(el=>el.scrollWidth>el.clientWidth+2||el.scrollHeight>el.clientHeight+2).map(e=>e.className+' '+(e.scrollWidth-e.clientWidth)+'/'+(e.scrollHeight-e.clientHeight))})");
    console.log(w,JSON.stringify(status));
    assert.ok(status.screen<=w+1);
    assert.equal(status.overflow.length,0);
  }
  await evaluate("navigator.clipboard.writeText=async()=>{throw Error('blocked')};document.execCommand=()=>false");
  await click('#copyTheme');
  assert.equal(await evaluate("document.querySelector('dialog').open && document.querySelector('#raw').selectionEnd===document.querySelector('#raw').value.length"),true);
  console.log('Both variants, copy, reset, sizing, font toggle and manual fallback passed.');
});
