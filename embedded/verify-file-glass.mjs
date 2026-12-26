import assert from 'node:assert/strict';
import {inBrowser} from '../source/browser.mjs';

// Mirror the local text-file tab, including both custom elements. The test
// uses only the bundled preview and synthetic text, never personal files.
await inBrowser(async ({send,evaluate,delay})=>{
  const run=(fn,...args)=>evaluate('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  async function waitTone(tone){
    for(let i=0;i<100;i++){
      if(await run(t=>document.querySelector('#root')?.dataset.starryTone===t,tone))return;
      await delay(60);
    }
    assert.fail('Missing tone '+tone);
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1480,height:900,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:new URL('../内嵌壁纸预览.html',import.meta.url).href});
  await send('Page.bringToFront');
  await waitTone('dark');
  await run(()=>{
    const css=document.createElement('style');
    css.textContent=`
      #probe{position:fixed;inset:120px 8px auto auto;width:720px;height:600px;display:block;
        z-index:10;padding:0;--color-surface:#191919;--color-background-viewer-control:#303030}
      #probe .panel{background:var(--app-shell-panel-background,var(--color-surface))}
      #probe header{position:relative;display:flex;background:transparent;height:48px;align-items:center;gap:12px;padding:8px}
      #probe .controlSurface-sample{background:linear-gradient(var(--color-background-viewer-control),var(--color-background-viewer-control));backdrop-filter:blur(24px)}
      #probe .row{display:flex;align-items:stretch;height:540px;gap:0}
      #probe #sheet{width:490px;overflow:auto}
      #probe #tree{width:230px}
      #probe #picker,#probe #filter{background:#191919;padding:6px}
      #probe #filter input{width:145px}
      #probe button{color:inherit;border-radius:24px;padding:6px 12px}
      #probe diffs-container,#probe file-tree-container{display:block}
    `;
    document.head.append(css);
    const root=document.createElement('aside');
    root.id='probe';root.setAttribute('data-app-shell-focus-area','right-panel');
    root.innerHTML=`
      <div id="frame" class="panel absolute top-0 bottom-0 bg-[var(--app-shell-panel-background,var(--color-surface))]">
        <div id="back" class="panel relative flex min-h-0 min-w-0 flex-1 bg-[var(--app-shell-panel-background,var(--color-surface))]">
          <div id="tab" role="tabpanel" data-app-shell-tab-panel-controller="files">
            <header id="bar" class="group @container/file-header w-full" data-testid="viewer-header">
              <button id="path" class="controlSurface-sample">notes.txt</button>
              <button id="open" class="button-sample controlSurface-sample">打开</button>
            </header>
            <div data-app-shell-pane-content-viewport>
              <div class="row">
                <div data-pierre-editor-surface id="sheet"><diffs-container></diffs-container></div>
                <div data-workspace-file-tree id="tree">
                  <div class="flex shrink-0 border-b"><button id="picker" data-tab-preview-pin-exempt class="w-full">项目</button></div>
                  <div role="search"><div class="min-w-0 flex-1">
                    <div id="filter" class="no-drag flex items-center rounded-full border border-primary-outline"><input id="workspace-directory-tree-search"></div>
                  </div></div>
                  <file-tree-container></file-tree-container>
                </div>
              </div>
            </div>
          </div>
          <div id="inactive" inert aria-hidden="true" role="tabpanel" data-app-shell-tab-panel-controller="other">
            <div data-pierre-editor-surface id="other"></div>
          </div>
        </div>
      </div>`;
    document.querySelector('#root [data-app-shell-workspace-row]').append(root);
    const editor=root.querySelector('diffs-container').attachShadow({mode:'open'});
    editor.innerHTML=`<style>
      [data-file]{background-color:var(--color-surface)!important;color:#eee}
      [data-line]{color:#bdadff;line-height:24px}
      [data-editor-active-line]{background-color:#45347c}
      [data-line-type=change-addition]{background-color:#23482e}
    </style><pre data-file><span data-line>sample.txt</span>
<span data-editor-active-line>caret</span>
<span data-line-type="change-addition">+ added</span></pre>`;
    editor.querySelector('pre').append('\n1   sample text'.repeat(44));
    const tree=root.querySelector('file-tree-container').attachShadow({mode:'open'});
    tree.innerHTML=`<style>
      :host{--trees-bg-override:var(--color-surface);--trees-bg:var(--trees-bg-override)}
      div{background-color:var(--trees-bg)}
      [data-selected]{background-color:#543575}
      [data-sticky]{background-color:var(--color-surface)}
    </style><div data-sticky>src</div><div>one.txt</div><div data-selected>two.txt</div>`;
    root.querySelector('#open').addEventListener('click',e=>e.target.dataset.ok='yes');
  });
  const paint=id=>run(id=>{
    const cs=getComputedStyle(document.getElementById(id));return [cs.backgroundColor,cs.backdropFilter];
  },id);
  const shadow=()=>run(()=>{
    const edit=document.querySelector('#probe diffs-container').shadowRoot;
    const tree=document.querySelector('#probe file-tree-container').shadowRoot;
    const bg=(node,sel)=>getComputedStyle(node.querySelector(sel)).backgroundColor;
    return [bg(edit,'pre'),bg(tree,'div:not([data-sticky])'),bg(tree,'[data-sticky]'),
      getComputedStyle(edit.querySelector('[data-line]')).color,bg(edit,'[data-editor-active-line]'),
      bg(edit,'[data-line-type]'),bg(tree,'[data-selected]')];
  });
  const clear='rgba(0, 0, 0, 0)',solid='rgb(25, 25, 25)';
  const sheet=['rgba(23, 19, 43, 0.75)','blur(20px)'];
  for(const id of ['frame','back','other'])assert.deepEqual(await paint(id),[clear,'none'],id);
  assert.deepEqual(await paint('sheet'),sheet);
  assert.deepEqual(await paint('bar'),['rgba(35, 27, 62, 0.55)','blur(16px)']);
  assert.deepEqual(await paint('tree'),['rgba(35, 27, 62, 0.6)','blur(16px)']);
  for(const id of ['filter','picker'])assert.deepEqual(await paint(id),['rgba(48, 39, 83, 0.45)','blur(12px)'],id);
  for(const id of ['path','open']){
    assert.match(await run(s=>getComputedStyle(document.getElementById(s)).backgroundImage,id),/48, 39, 83, 0.45/);
    assert.equal((await paint(id))[1],'blur(12px)');
  }
  assert.deepEqual(await shadow(),[clear,clear,'rgba(35, 27, 62, 0.92)','rgb(189, 173, 255)',
    'rgb(69, 52, 124)','rgb(35, 72, 46)','rgb(84, 53, 117)']);
  assert.equal(await run(()=>{
    const button=document.getElementById('open'),r=button.getBoundingClientRect();
    document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.click();
    return button.dataset.ok;
  }),'yes');
  assert.equal(await run(()=>{
    const root=document.querySelector('#probe diffs-container').shadowRoot;
    const range=document.createRange(),selection=document.getSelection();
    range.selectNodeContents(root.querySelector('[data-line]'));
    selection.removeAllRanges();selection.addRange(range);
    return selection.toString();
  }),'sample.txt');
  assert.ok(await run(()=>{const pane=document.getElementById('sheet');pane.scrollTop=100;return pane.scrollTop>0;}));
  await run(()=>document.querySelector('#filter input').focus());
  await send('Input.insertText',{text:'notes'});
  assert.equal(await run(()=>document.querySelector('#filter input').value),'notes');
  await run(()=>document.getElementById('tree').remove());
  assert.deepEqual(await paint('sheet'),sheet,'Editor when tree closed');
  await run(()=>{document.getElementById('tab').inert=true;});
  assert.deepEqual(await paint('back'),[solid,'none'],'Hidden text tab must not expose another tab');
  await run(()=>{document.getElementById('tab').inert=false;document.getElementById('sheet').removeAttribute('data-pierre-editor-surface');});
  assert.deepEqual(await paint('back'),[solid,'none'],'Unrelated viewer');
  await run(()=>document.getElementById('sheet').setAttribute('data-pierre-editor-surface','true'));
  for(const tone of ['light','plain']){
    if(tone==='light')await run(()=>document.querySelector('[data-theme=light]').click());
    else{
      await run(()=>document.querySelector('[data-theme=dark]').click());
      await waitTone('dark');
      await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-contrast',value:'more'}]});
    }
    await waitTone(tone);
    assert.deepEqual(await paint('back'),[solid,'none'],tone);
    assert.equal(await run(()=>getComputedStyle(document.querySelector('#probe diffs-container').shadowRoot.querySelector('pre')).backgroundColor),solid);
  }
  console.log('File glass passed: double panel, viewer toolbar, editor and tree shadow DOM, focus, selection, scrolling, click, tabs and accessibility.');
});
