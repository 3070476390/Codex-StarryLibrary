// Only the Windows shell icon is a pre-rendered UI asset.
// Build.ps1 embeds the untouched painting and WPF draws the UI at runtime.
import { writeFileSync } from 'node:fs';
import { inBrowser } from '../source/browser.mjs';
const here = name => new URL(name, import.meta.url);
const readPNG = data => Buffer.from(data.split(',')[1],'base64');
const sizes = [16,24,32,48,64,128,256];
await inBrowser(async ({evaluate}) => {
  const icons=[];
  for (const size of sizes){
    const data = await evaluate('('+function(size) {
      const tile = document.createElement('canvas');
      tile.width = tile.height = size;
      const g=tile.getContext('2d');
      g.scale(size/128,size/128);
      const gradient=g.createLinearGradient(0,0,103,128);
      gradient.addColorStop(0,'#7152ab');gradient.addColorStop(1,'#120f36');
      g.fillStyle=gradient;
      g.beginPath(); g.roundRect(2,2,124,124,30); g.fill();
      g.strokeStyle='#b6a0ee';g.lineWidth=2;g.stroke();
      g.translate(64,64);
      g.lineWidth=3;g.strokeStyle='#d4bdfd';g.beginPath();g.arc(0,0,34,0,2*Math.PI);g.stroke();
      g.fillStyle='#fffaff';
      g.fill(new Path2D('M0 -55 Q5 -6 47 0 Q5 6 0 55 Q-5 6 -47 0 Q-5 -6 0 -55Z'));
      g.fillStyle='#8652cd';g.fill(new Path2D('M0 -19 L10 0 L0 19 L-10 0Z'));
      return tile.toDataURL();
    }.toString()+')('+size+')');
    icons.push(readPNG(data));
  }
  const header=Buffer.alloc(6+16*icons.length);
  header.writeUInt16LE(1,2); header.writeUInt16LE(icons.length,4);
  let at=header.length;
  icons.forEach((icon,i)=>{
    const p=6+i*16;
    header[p]=header[p+1]=sizes[i]%256;
    header.writeUInt16LE(1,p+4); header.writeUInt16LE(32,p+6);
    header.writeUInt32LE(icon.length,p+8);header.writeUInt32LE(at,p+12);
    at+=icon.length;
  });
  writeFileSync(here('Stars.ico'),Buffer.concat([header,...icons]));
});
