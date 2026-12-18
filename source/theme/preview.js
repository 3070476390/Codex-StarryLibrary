'use strict';
const $ = id => document.getElementById(id);
const working = structuredClone(originals);
let mode = 'dark', statusTimer;
const fields = {
  surface:'背景', ink:'正文', accent:'强调', skill:'技能', diffAdded:'新增', diffRemoved:'删除'
};
const rgb = hex => hex.slice(1).match(/../g).map(h => parseInt(h,16));
function mix(a,b,t) {
  const other = rgb(b);
  return '#' + rgb(a).map((n,i) => Math.round(n+(other[i]-n)*t).toString(16).padStart(2,'0')).join('');
}
function luminance(hex) {
  return rgb(hex).reduce((sum,n,i) => {
    const v = n/255;
    return sum + [0.2126,0.7152,0.0722][i] * (v <= 0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4);
  }, 0);
}
function setValue(name, hex) {
  const theme = working[mode].theme;
  const target = Object.hasOwn(theme.semanticColors,name) ? theme.semanticColors : theme;
  target[name] = hex.toUpperCase();
  paint();
}
for (const [key, label] of Object.entries(fields)) {
  const el = document.createElement('label');
  el.className = 'color';
  el.title = '调整' + label + '颜色';
  el.innerHTML = '<i></i><span>' + label + '<code></code></span><input type="color" aria-label="' + label + '颜色" id="color-' + key + '">';
  el.querySelector('input').oninput = e => setValue(key,e.target.value);
  $('swatches').appendChild(el);
}
function paint() {
  clearTimeout(statusTimer);
  const dark = mode === 'dark';
  const config = working[mode];
  const theme = config.theme;
  const {surface,ink,accent,contrast:c,fonts,semanticColors} = theme;
  const colors = {surface,ink,accent,...semanticColors};
  const base = dark ? 60 : 45;
  const d = c/100 + (c-base)/60 * .7;
  const q = c <= base ? d : base/100 + 2*(d-base/100);
  const root = document.documentElement;
  root.dataset.mode = mode;
  const values = {
    ...colors,
    side: dark ? mix(surface,'#000000',.16+(c-60)*.0015) : mix(surface,ink,.04+(c-45)*.0012),
    secondary: 'rgba('+rgb(ink).join(',')+',.65)',
    rule: 'rgba('+rgb(ink).join(',')+','+(.06+.04*q)+')',
    editor: dark ? mix(surface,ink,.07) : mix(surface,'#ffffff',.12),
    composer: dark ? mix(surface,ink,.08+.08*q) : mix(surface,'#ffffff',.16+.12*q),
    bubble: dark ? mix(surface,ink,.06+.05*q) : mix(surface,ink,.052),
    selection:'color-mix(in srgb,'+accent+' 15%,transparent)',
    ui: (fonts.ui ? '"Microsoft YaHei UI",' : '')+'"Segoe UI",system-ui,sans-serif',
    code: (fonts.code ? '"JetBrains Mono",' : '')+'Consolas,monospace',
    source:dark?'#cdd6f4':'#4c4f69', kw:dark?'#cba6f7':'#8839ef',
    fn:dark?'#89b4fa':'#1e66f5', str:dark?'#a6e3a1':'#40a02b'
  };
  for (const [key,v] of Object.entries(values)) root.style.setProperty('--'+key,v);
  for (const [key,v] of Object.entries(colors)) {
    const input = $('color-'+key);
    if (input.value.toUpperCase() !== v) input.value = v;
    input.parentElement.style.setProperty('--paint',v);
    input.parentElement.querySelector('code').textContent = v;
  }
  const a = luminance(surface), b = luminance(ink);
  const ratio = (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  $('contrast').classList.toggle('warning',ratio<4.5);
  $('contrast').textContent = (ratio<4.5 ? '正文对比度偏低 ' : '正文对比度 ') + ratio.toFixed(1) + ' ∶ 1';
  $('name').textContent = dark ? '星夜' : '月白';
  $('english').textContent = dark ? 'NOCTURNE' : 'MOONLIGHT';
  $('copyTheme').querySelector('span').textContent = dark ? '复制深色主题' : '复制浅色主题';
  $('copyTheme').querySelector('use').setAttribute('href','#copy');
  $('slot').textContent = dark ? '深色主题' : '浅色主题';
  $('raw').value = 'codex-theme-v1:' + JSON.stringify(config);
  $('copyState').textContent = '';
  $('tint').textContent = "'" + accent + "'";
  $('fonts').checked = !!fonts.ui;
  $('fontList').textContent = fonts.ui ? fonts.ui + '  /  ' + fonts.code : 'Codex 默认字体';
  document.querySelectorAll('[data-variant]').forEach(btn => btn.setAttribute('aria-pressed',String(btn.dataset.variant === mode)));
}
function guide() {
  if (!$('instructions').open) $('instructions').showModal();
}
async function copyCode() {
  const value = $('raw').value;
  let copied = false;
  try {
    await navigator.clipboard.writeText(value);
    copied = true;
  } catch {
    guide();
    $('raw').focus();
    $('raw').select();
    try { copied = document.execCommand('copy'); } catch {}
  }
  if ($('raw').value !== value) return;
  if (!copied) {
    $('copyState').textContent = '浏览器限制了剪贴板，请按 Ctrl + C 复制选中的导入码。';
    return;
  }
  $('copyState').textContent = '已复制，可粘贴到 Codex 的' + $('slot').textContent + '中。';
  $('copyTheme').querySelector('span').textContent = '已复制';
  $('copyTheme').querySelector('use').setAttribute('href','#check');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    $('copyTheme').querySelector('span').textContent = '复制' + $('slot').textContent;
    $('copyTheme').querySelector('use').setAttribute('href','#copy');
  }, 2400);
}
document.querySelectorAll('[data-variant]').forEach(btn => {
  btn.onclick = () => { mode = btn.dataset.variant; paint(); };
});
$('reset').onclick = () => { working[mode] = structuredClone(originals[mode]); paint(); };
$('fonts').onchange = () => {
  working[mode].theme.fonts = $('fonts').checked ? {...originals[mode].theme.fonts} : {code:null,ui:null};
  paint();
};
$('copyTheme').onclick = $('copyRaw').onclick = copyCode;
$('guide').onclick = () => { $('copyState').textContent = ''; guide(); };
$('close').onclick = () => $('instructions').close();
$('raw').onclick = () => $('raw').select();
paint();
