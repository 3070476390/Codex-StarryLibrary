import {readFileSync} from 'node:fs';

// Read the installed bundle on each mount. "source" is the decoded plate's
// object URL in the isolated world, or the embedded image in offline preview.
export function renderer() {
  const read = file=>readFileSync(new URL(file, import.meta.url),'utf8').trim();
  return '('+read('layer.js')+')('+read('winter-art.js')+','+JSON.stringify(read('layer.css'))+',source)';
}
