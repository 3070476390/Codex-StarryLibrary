import assert from 'node:assert/strict';
import {inBrowser} from '../source/browser.mjs';

// Reproduce the native paint layers in the offline preview. No navigation
// in a signed-in window or inspection of the user's page contents.
await inBrowser(async ({send,evaluate,delay}) => {
  const run=(fn,...args)=>evaluate('('+fn.toString()+')(...'+JSON.stringify(args)+')');
  async function waitTone(tone) {
    for(let i=0;i<100;i++) {
      if(await run(t=>document.querySelector('#root')?.dataset.starryTone===t,tone)) return;
      await delay(60);
    }
    assert.fail('Missing theme '+tone);
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:new URL('../内嵌壁纸预览.html',import.meta.url).href});
  await send('Page.bringToFront');
  await waitTone('dark');
  await run(()=>{
    const css=document.createElement('style');
    css.textContent=`
      .sample {position:absolute;left:20px;top:20px;width:520px;max-height:420px;overflow:auto}
      .sample [id], .sample [data-sticky]::before {background-color:#191919}
      .sample [data-sticky] {position:sticky;top:0;z-index:3}
      .sample [data-sticky]::before {content:"";position:absolute;inset:0;z-index:-1;pointer-events:none}
      .sample [class~="after:from-surface"]::after {content:"";background-image:linear-gradient(#191919,transparent)}
      .sample .border-primary-outline {border:1px solid gray}
      .sample input {height:32px;width:180px}
    `;
    document.head.append(css);
    const page=document.createElement('div'),portal=document.createElement('div');
    page.className=portal.className='sample';
    page.innerHTML=`
      <div id="projects" class="flex h-full min-h-0 flex-col bg-surface text-default">
        <header data-sticky="true" class="shell-sample">
          <label class="border-primary-outline"><input id="projects-index-search" type="text"></label>
        </header><div style="height:760px"></div>
      </div>
      <header data-sticky="true" class="flex shell-another"></header>
      <header data-sticky="true" data-scroll-collapse="true"></header>
      <header data-sticky="false" class="shell-disabled"></header>
      <header data-diffs-header data-sticky="true" class="shell-diff"></header>
      <div id="profile" class="flex h-full min-h-0 flex-col electron:bg-surface">
        <div data-profile-scroll><div id="profileHeading" class="sticky top-0 z-30 bg-surface"></div></div>
      </div>
      <div id="legacyHeading" class="sticky z-30 bg-surface after:from-surface after:to-transparent"></div>
      <div id="newTab" class="bg-surface" data-new-tab-scroll-root></div>
      <div id="query" class="sticky top-0 bg-surface @container/query-header"></div>
      <aside id="fileTree" class="sticky top-0 bg-surface"><input id="pull-request-code-file-search"></aside>
      <div data-app-shell-titlebar><div id="dotHead"><div data-dot-activity-header-surface></div></div></div>
      <div id="dotActivity" class="dot-activity-surface"></div>
      <div data-content-search-bar="true"><div id="find" class="grid bg-surface-secondary"></div></div>
      <aside id="drawer" data-app-shell-floating-left-panel="true" class="bg-surface"></aside>
      <aside id="plugins" data-plugin-contextual-sidebar class="bg-surface"></aside>
      <aside id="otherAside" class="sticky top-0 bg-surface"></aside>
      <div id="code" class="bg-surface"><pre>sample</pre></div>
      <div id="terminal" class="bg-surface xterm"></div>
      <div id="filePreview" class="flex h-full min-h-0 flex-col bg-surface text-default"><img alt=""></div>`;
    portal.style.left='600px';
    portal.innerHTML=`
      <div class="unified-search-dialog"><div id="search" class="unified-search-surface" data-instant-menu></div></div>
      <div class="command-menu-dialog"><div id="palette" cmdk-root></div>
        <div id="standalone" data-cmdk-root data-command-menu-variant="standalone"></div></div>
      <div role="dialog" id="navigation" class="sidebar-navigation bg-surface-elevated-secondary"></div>
      <div role="dialog" id="plugin-contextual-sidebar" class="bg-surface"><nav data-plugin-contextual-navigation></nav></div>
      <div role="menu" id="application" data-radix-menubar-content class="bg-codex-application-menu"></div>
      <div role="menu" id="submenu" class="bg-codex-application-menu"></div>
      <div role="menu" id="menu" data-radix-menu-content class="bg-surface-elevated-secondary/90"></div>
      <div id="model" class="ModelPickerDropdownContent-test"><div data-model-picker-view></div></div>
      <div data-settings-panel><label id="filter" class="h-page-search bg-page-search border-primary-outline">
        <input type="text" id="settings-search"></label></div>
      <div role="dialog" id="links" class="w-[680px] max-h-[min(92vh,800px)]">
        <div class="scroll-py-2 overflow-auto rounded-xl"><table class="border-collapse">
          <thead id="linksHeader" class="sticky top-0 bg-surface text-codex-description"><tr><th>Title</th></tr></thead>
        </table></div></div>
      <div class="@container/permissions"><table data-page-size="10">
        <thead id="tableHead" class="bg-surface"><tr><th id="pinned" class="sticky">Name</th><th id="cell">Title</th></tr></thead>
        <tbody><tr><td id="value">Value</td></tr></tbody></table></div>
      <form novalidate class="flex flex-col gap-4"><div id="save" class="sticky bottom-0 min-h-21 border-t bg-surface">
        <button type="submit">Save</button></div></form>
      <div id="otherDialog" role="dialog" class="bg-surface"><input type="password" id="password"></div>`;
    document.querySelector('#root').append(page);
    document.body.append(portal);
    const header=page.querySelector('header');
    page.onscroll=()=>header.dataset.scrolled=String(page.scrollTop>0);
  });
  const read=(sel,pseudo=null)=>run((s,p)=>{
    const style=getComputedStyle(document.querySelector(s),p);
    return [style.backgroundColor,style.backdropFilter];
  },sel,pseudo);
  const native=['rgb(25, 25, 25)','none'];
  const shared=['rgba(35, 27, 62, 0.32)','blur(12px)'];
  for(const selector of ['.shell-sample','.shell-another','[data-scroll-collapse]'])
    assert.deepEqual(await read(selector,'::before'),shared,selector);
  for(const selector of ['.shell-disabled','.shell-diff'])
    assert.deepEqual(await read(selector,'::before'),native,selector);
  for(const id of ['projects','profile','newTab','cell'])
    assert.deepEqual(await read('#'+id),['rgba(0, 0, 0, 0)','none'],id);
  const groups=[
    ['35, 27, 62, 0.68',16,'profileHeading legacyHeading fileTree query'],
    ['35, 27, 62, 0.7',16,'dotHead dotActivity drawer navigation plugins plugin-contextual-sidebar find application submenu menu model'],
    ['35, 27, 62, 0.86',0,'pinned'],
    ['29, 23, 53, 0.78',18,'palette search'],
    ['29, 23, 53, 0.82',20,'links'],
    ['35, 27, 62, 0.75',16,'linksHeader tableHead save'],
    ['35, 27, 62, 0.36',0,'filter']
  ];
  for(const [color,blur,ids] of groups)
    for(const id of ids.split(' '))
      assert.deepEqual(await read('#'+id),['rgba('+color+')',blur?'blur('+blur+'px)':'none'],id);
  assert.match(await run(()=>getComputedStyle(document.querySelector('#legacyHeading'),'::after').backgroundImage),/rgba\(35, 27, 62, 0.4\)/);
  for(const id of ['otherAside','code','terminal','filePreview','standalone','otherDialog','password','value'])
    assert.deepEqual(await read('#'+id),native,id);
  await run(()=>document.querySelector('#projects-index-search').focus());
  await send('Input.insertText',{text:'项目'});
  assert.deepEqual(await run(()=>[document.activeElement.value,getComputedStyle(document.activeElement.parentElement).borderColor]),['项目','rgb(197, 164, 255)']);
  const top=()=>run(()=>document.querySelector('.shell-sample').getBoundingClientRect().top);
  const initial=await top();
  await run(()=>document.querySelector('#projects').parentElement.scrollTop=150);
  for(let i=0;i<50 && !(await run(()=>document.querySelector('.shell-sample').dataset.scrolled==='true'));i++) await delay(40);
  assert.equal(await top(),initial);
  assert.deepEqual(await read('.shell-sample','::before'),['rgba(35, 27, 62, 0.68)','blur(16px)']);
  for(const tone of ['light','plain']) {
    if(tone==='light') await run(()=>document.querySelector('[data-theme=light]').click());
    else {
      await run(()=>document.querySelector('[data-theme=dark]').click());
      await waitTone('dark');
      await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-contrast',value:'more'}]});
    }
    await waitTone(tone);
    for(const id of ['projects','application','drawer','palette','search','tableHead','filter','cell'])
      assert.deepEqual(await read('#'+id),native,tone+' '+id);
    assert.deepEqual(await read('.shell-sample','::before'),native);
  }
  console.log('Workspace glass passed: sticky headings, search input, activity, drawers, menus, settings, native controls and theme fallback.');
});
