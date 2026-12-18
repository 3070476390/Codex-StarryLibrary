// Rebuild from the same 4K painting the launcher embeds. No network access.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';

const app = new URL('../../', import.meta.url);
const out = new URL('theme/', app);
const source = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const save = (name, value) => writeFileSync(new URL(name, out), value);
const variants = {};
mkdirSync(out, { recursive: true });

function palette(variant, surface, ink, accent, skill, diffAdded, diffRemoved, contrast) {
  const cfg = {
    codeThemeId: 'catppuccin',
    theme: {
      accent, accentSource: 'custom', contrast,
      fonts: {code: 'JetBrains Mono', ui: 'Microsoft YaHei UI'},
      ink, opaqueWindows: true,
      semanticColors: {diffAdded, diffRemoved, skill},
      surface
    },
    variant
  };
  variants[variant] = cfg;
  save(variant === 'dark' ? '星夜-深色.txt' : '月白-浅色.txt', 'codex-theme-v1:' + JSON.stringify(cfg));
}

palette('dark',  '#131128','#F2ECFF','#C7A5FF','#EFD2A1','#80DBB9','#FFA6B8',60);
palette('light', '#F8F6FD','#2E2342','#7043A7','#925315','#137050','#B4365B',48);

const art = readFileSync(new URL('assets/StarryLibrary-3840x2160.png', app));
assert.equal(art.readUInt32BE(16), 3840);
assert.equal(art.readUInt32BE(20), 2160);
// Embed the untouched painting so the preview can be moved on its own.
const html = source('preview.html')
  .replace('/* THEME_DATA */', () => JSON.stringify(variants))
  .replace('/* PREVIEW_JS */', () => source('preview.js'))
  .replace('@@COVER_PNG@@', () => art.toString('base64'));
save('星夜藏书阁-主题预览.html', html);
save('使用说明.txt', source('guide.txt').replace(/\r?\n/g, '\r\n'));
console.log('Built two Codex desktop themes and a portable preview.');
