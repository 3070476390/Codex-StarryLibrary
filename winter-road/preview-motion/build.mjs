// Assemble the winter motion study without updating the installed wallpaper.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {Script} from 'node:vm';

const local = name => new URL(name, import.meta.url);
const read = name => readFileSync(local(name), 'utf8');
const picture = readFileSync(local('../雪落长街-3840x2160.png'));
assert.deepEqual([picture.readUInt32BE(16),picture.readUInt32BE(20)],[3840,2160]);
const js = [
  '../eyes-4k.js','../snow.js','mist.js','jewels.js','rig.js','motion.js','player.js'
].map(read).join('\n;\n');
new Script(js, {filename:'winter-wind.js'});

const controls = `<div class="views" role="group" aria-label="取景">
    <button id="wide" aria-pressed="true">全景</button>
    <button id="closeup" aria-pressed="false">人物</button>
    <button id="face" aria-pressed="false">脸部</button>
  </div>`;
const styles = `
html,body{background:#0e1020}
#film{touch-action:manipulation}
nav{width:min(806px,94vw);bottom:max(env(safe-area-inset-bottom),clamp(14px,4vh,56px))}
nav.rest:not(:focus-within):not(:hover){opacity:0}
.label svg{color:#c6c9ff}
.label small{color:#bcb6dc;letter-spacing:.19em}
#play{background:#d2cbff}
input{accent-color:#c4bcfc}
.views button[aria-pressed=true]{background:#8273bf69}
body.idle #film{cursor:none}
body.exporting nav,body.exporting #notice{display:none}
@media(max-width:390px){nav{flex-wrap:wrap;justify-content:center}.seek{flex-basis:72%}}
@media(prefers-reduced-motion:reduce){nav{transition:none}}
`;
let template = read('template.html')
  .replace('<title>月下夜读 · 星夜藏书阁</title>', '<title>雪落长街 · 冬日微风</title>')
  .replace('月光下，银发龙裔在藏书阁翻阅一本星图典籍','银发龙裔抱书浅笑，风吹动发丝与围巾，白雾在飘雪中散开')
  .replace('星夜藏书阁　·　月下夜读','雪落长街　·　冬日微风')
  .replace('<b>月下夜读</b><small>星夜藏书阁</small>','<b>雪落长街</b><small>冬日微风 · 4K</small>')
  .replace(/<div class="views">.*?<\/div>/,()=>controls)
  .replace('</style>',()=>styles+'</style>')
  .replace(/<script id="(?:skeleton|silhouette|shading)"[^\n]+\n/g,'');
assert.ok(template.includes('id="face"') && !/夜读|翻阅|__POSE__|__OUTLINE__|__PAINT__/.test(template));
assert.ok(template.includes('__SCENE__') && template.includes('__PAINTING__'));
template = template.replace('__SCENE__',()=>js.replace(/<\/script/gi,'<\\/script'))
  .replace('__PAINTING__',()=>picture.toString('base64'));
writeFileSync(local('../../雪落长街-冬日微风.html'),template);
