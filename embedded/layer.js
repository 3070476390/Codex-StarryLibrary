((paint, css, source) => {
  'use strict';
  // Operate on the app shell only. Never inspect thread contents or replace
  // a React-owned node. There is one decorative child, not a covering window.
  const rowSelector = '#root [data-app-shell-frame="true"] > [data-app-shell-workspace-row="true"][data-app-shell-workspace="true"]';
  const mainSelector = 'main[data-app-shell-main-surface="default"], .messaging-root.messaging-embedded, [data-settings-panel], main.flex.h-full.w-full.flex-col.overflow-y-auto:is(.bg-surface,.bg-surface-card)';
  const marker = 'data-starry-surface';
  const media = matchMedia('(prefers-color-scheme: dark)');
  const opaque = matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active), (prefers-contrast: more)');
  const sheet = document.createElement('style');
  sheet.textContent = css;
  const img = new Image();
  img.decoding = 'async';
  const stage = document.createElement('div');
  stage.setAttribute('aria-hidden','true');
  stage.setAttribute('data-starry-art','v1');
  stage.inert = true;
  stage.style.opacity = '0';
  let root, effect, options = {motion:true,level:35}, gone = false;
  const tree = new MutationObserver(repair), color = new MutationObserver(theme);
  // Dot positions its footer over the transcript. Track just that box so a
  // multiline draft can grow without obscuring the last visible message.
  const dotFooters = new Map();
  const footerSize = new ResizeObserver(entries => {
    for (const entry of entries) {
      const pane = dotFooters.get(entry.target);
      const height = entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height;
      if (pane && height > 0) pane.style.setProperty('--starry-dot-footer',height+'px');
    }
  });
  function refreshFooters() {
    const next = new Set(root.querySelectorAll(
      '.messaging-root.messaging-embedded:not([data-floating],[role="dialog"] *,[data-app-shell-floating-left-panel] *) .thread-pane > .conversation-footer'));
    for (const [footer,pane] of dotFooters) {
      if (next.has(footer) && footer.parentElement===pane) continue;
      footerSize.unobserve(footer);
      pane.style.removeProperty('--starry-dot-footer');
      dotFooters.delete(footer);
    }
    for (const footer of next) {
      if (dotFooters.has(footer)) continue;
      dotFooters.set(footer,footer.parentElement);
      footerSize.observe(footer,{box:'border-box'});
    }
  }
  // No scroll or keystroke handlers. Only reconcile when a page adds or
  // removes a footer, including a whole cached conversation branch.
  const routes = new MutationObserver(changes => {
    if (!root || gone) return;
    for (const change of changes) {
      for (const nodes of [change.addedNodes,change.removedNodes]) for (const node of nodes) {
        if (node.nodeType===1 && (node.classList.contains('conversation-footer') ||
            node.getElementsByClassName('conversation-footer').length)) {
          refreshFooters();
          return;
        }
      }
    }
  });
  function dark() {
    const root = document.documentElement;
    if (root.classList.contains('dark')) return true;
    if (root.classList.contains('light')) return false;
    const scheme = getComputedStyle(root).colorScheme;
    return scheme === 'dark' || (scheme !== 'light' && media.matches);
  }
  function theme() {
    if (!root || gone) return;
    options.dark = dark();
    root.setAttribute('data-starry-tone',opaque.matches ? 'plain' : options.dark ? 'dark' : 'light');
    effect?.update({...options,motion:options.motion && !opaque.matches});
    stage.style.opacity = String(options.level/100);
  }
  function unbind() {
    routes.disconnect();
    footerSize.disconnect();
    for (const pane of dotFooters.values()) pane.style.removeProperty('--starry-dot-footer');
    dotFooters.clear();
    if (effect) effect.dispose();
    effect = null;
    img.remove();
    stage.remove();
    if (root?.getAttribute(marker)==='library') {
      root.removeAttribute(marker);
      root.removeAttribute('data-starry-tone');
      root.removeAttribute('data-starry-anchor');
    }
    root = null;
    sheet.remove();
  }
  function validRow() {
    // A retained conversation and the incoming page may coexist. Verify a
    // workspace once, without tying the animation's lifetime to that page.
    for (const node of document.querySelectorAll(rowSelector)) {
      if (node.closest('[hidden],[data-app-shell-active-page="false"]')) continue;
      if (!node.querySelector(':scope > [data-app-shell-surface-backing="true"][aria-hidden="true"],:scope > [data-app-shell-page-surface], [data-app-shell-main-pane="true"]')) continue;
      if (node.querySelector(mainSelector)) return node;
    }
    return null;
  }
  function repair() {
    if (gone || !root?.isConnected) return;
    // Keep the same GPU context, snow clock and image through React swaps.
    if (!sheet.isConnected) document.head.appendChild(sheet);
    if (stage.parentElement!==root) root.appendChild(stage);
  }
  function mount() {
    if (gone) return false;
    if (effect) { repair(); return root.isConnected; }
    const row = validRow();
    if (!row) return false;
    root = row.closest('#root');
    if (root.hasAttribute(marker)) { root=null; return false; }
    const frame = row.parentElement;
    const main = row.querySelector(mainSelector);
    try {
      document.head.appendChild(sheet);
      // Keep the title bar and both panes on the same image. Do not replace
      // React's frame, move controls, or change a positioned root's geometry.
      if (getComputedStyle(root).position==='static') root.setAttribute('data-starry-anchor','');
      root.setAttribute(marker,'library');
      root.appendChild(stage);
      theme();
      const style = getComputedStyle(stage);
      if (style.position!=='absolute'||style.pointerEvents!=='none'||Number(style.zIndex)>=0) throw Error('unsupported-css');
      // Fail closed if the client has changed how it paints the main surface.
      // Check only the shell's computed styles, never the content of a thread.
      const backing = row.querySelector(':scope > [data-app-shell-surface-backing="true"][aria-hidden="true"]');
      if (!opaque.matches) for (const part of [frame,row,main,backing]) {
        if (!part) continue;
        const bg=getComputedStyle(part);
        if (bg.backgroundColor!=='rgba(0, 0, 0, 0)' || bg.backgroundImage!=='none') throw Error('opaque-surface');
      }
      effect = paint(stage, img, {...options,motion:options.motion && !opaque.matches});
      tree.observe(root,{childList:true});
      tree.observe(document.head,{childList:true});
      refreshFooters();
      routes.observe(root,{childList:true,subtree:true});
      return true;
    } catch (err) {
      unbind();
      throw err;
    }
  }
  function update(next) {
    if (gone) return false;
    options.level=Math.min(60,Math.max(5,Number(next.level)||35));
    options.motion=next.motion!==false;
    // A running pre-update app host sends only motion and level on reload.
    const legacyApp=next.explicitMotion===undefined && location.protocol==='app:';
    options.explicitMotion=next.motion===true && (next.explicitMotion===true || legacyApp);
    const result=mount();
    theme();
    return result;
  }
  function dispose() {
    if (gone) return;
    gone=true;
    tree.disconnect();
    color.disconnect();
    media.removeEventListener('change',theme);
    opaque.removeEventListener('change',theme);
    window.removeEventListener('pagehide',dispose);
    unbind();
    img.removeAttribute('src');
  }
  async function start(initial) {
    if (!validRow()) return false;
    img.src=source;
    try {
      await img.decode();
      if (gone) return false;
      if (img.naturalWidth!==3840 || img.naturalHeight!==2160 || gone) return false;
      color.observe(document.documentElement,{attributes:true,attributeFilter:['class','style','data-theme']});
      media.addEventListener('change',theme);
      opaque.addEventListener('change',theme);
      window.addEventListener('pagehide',dispose);
      return update(initial);
    } finally {
      if (!effect) dispose();
    }
  }
  const status=()=>!gone && !!effect && root?.isConnected && stage.parentElement===root &&
      sheet.isConnected && img.complete && !!img.naturalWidth &&
      img.dataset.winterPortrait==='smile-4k' &&
      stage.contains(img) && effect.ready();
  const playing=()=>!gone && effect?.playing?.()===true;
  const paused=reason=>reason==='accessibility'?opaque.matches:effect?.paused?.(reason)===true;
  // A retained/transitioning page can report stale pseudo styles at mount.
  // Inspect only visible decorations after painting. Never tear down a
  // healthy canvas over an unavailable or transitioning decorative layer.
  function backingClear() {
    if (!root || gone || opaque.matches) return null;
    let seen=false;
    for (const node of root.querySelectorAll(
      '[data-app-shell-workspace-row="true"] [data-app-shell-surface-backing="true"][aria-hidden="true"]')) {
      if (node.closest('[hidden],[data-app-shell-active-page="false"],[role="dialog"],[data-floating],[data-app-shell-floating-left-panel]') ||
          !node.getClientRects().length) continue;
      seen=true;
      const base=getComputedStyle(node),fill=getComputedStyle(node,'::before');
      const clear=s=>s.backgroundColor==='rgba(0, 0, 0, 0)' && s.backgroundImage==='none';
      if (!clear(base) || (fill.content!=='none' && fill.content!=='normal' && fill.display!=='none' && !clear(fill))) return false;
    }
    return seen ? true : null;
  }
  return {start, update, dispose, status, playing, paused, backingClear,
    settled:()=>effect?.settled?.()};
})
