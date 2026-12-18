// Bake the geometry in tracing.bin once, at the painting's native resolution.
// Both files are raw DEFLATE streams of tightly packed, top-down RGBA8 pixels.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {deflateRawSync} from 'node:zlib';

const local = name => new URL(name, import.meta.url);
const src = readFileSync(local('tracing.bin'));
const left = 760, scale = 2, width = (1920-left)*scale, height = 1080*scale;
const n = width*height;
const ink = Buffer.alloc(n*4);    // Premultiplied color and coverage of all three pen passes.
const field = Buffer.alloc(n*4);  // Arrival / 2.25 s, moving nib, silhouette, grid coverage.
const clamp = x => Math.max(0,Math.min(1,x));
const pixel = (x,y) => [(x-left)*scale, y*scale];
let offset = 0;
function int() { const v=src.readUInt32LE(offset); offset+=4; return v; }
function real() { const v=src.readFloatLE(offset); offset+=4; return v; }
function path() {
  const count=int();
  assert(count>1 && count<5000);
  return Array.from({length:count},()=>pixel(real(),real()));
}
assert.equal(int(),1);
const silhouette=path();
const strokes=Array.from({length:int()},()=>({
  kind:int(), start:real(), duration:real(), points:path()
}));
assert.equal(offset,src.length);

// Integrate horizontal coverage exactly at eight subpixel heights. The
// even-odd crossing rule matches the closed WPF StreamGeometry.
function holdout(points) {
  const row = new Float32Array(width);
  const xs = [], samples=8;
  for(let y=0;y<height;y++) {
    row.fill(0);
    for(let j=0;j<samples;j++) {
      const sy=y+(j+.5)/samples;
      xs.length=0;
      let a=points.at(-1);
      for(const b of points) {
        if((a[1]>sy)!==(b[1]>sy))
          xs.push(a[0]+(sy-a[1])*(b[0]-a[0])/(b[1]-a[1]));
        a=b;
      }
      xs.sort((a,b)=>a-b);
      assert.equal(xs.length%2,0);
      for(let i=0;i<xs.length;i+=2) {
        const start=Math.max(0,xs[i]), end=Math.min(width,xs[i+1]);
        for(let x=Math.floor(start);x<end;x++)
          row[x]+=Math.min(x+1,end)-Math.max(x,start);
      }
    }
    for(let x=0;x<width;x++) field[(y*width+x)*4+2]=Math.round(255*row[x]/samples);
  }
}

// A union of capsules has round caps and joins. Keep only each pixel's
// closest projection per path, so adjacent segments never darken a join.
const squared = new Float32Array(n).fill(Infinity);
const position = new Float32Array(n);
const touched = new Uint32Array(n);
let count=0;
function raster(points,pad) {
  count=0;
  let total=0;
  for(let i=1;i<points.length;i++) {
    const [ax,ay]=points[i-1], [bx,by]=points[i];
    const dx=bx-ax,dy=by-ay,len2=dx*dx+dy*dy;
    if(!len2) continue;
    const len=Math.sqrt(len2), inv=1/len2;
    const x0=Math.max(0,Math.floor(Math.min(ax,bx)-pad));
    const y0=Math.max(0,Math.floor(Math.min(ay,by)-pad));
    const x1=Math.min(width,Math.ceil(Math.max(ax,bx)+pad));
    const y1=Math.min(height,Math.ceil(Math.max(ay,by)+pad));
    for(let y=y0;y<y1;y++) {
      const py=y+.5-ay;
      for(let x=x0,p=y*width+x0;x<x1;x++,p++) {
        const px=x+.5-ax, f=clamp((px*dx+py*dy)*inv);
        const ex=px-dx*f, ey=py-dy*f, d2=ex*ex+ey*ey;
        if(d2>pad*pad || d2>=squared[p]) continue;
        if(squared[p]===Infinity) touched[count++]=p;
        squared[p]=d2;
        position[p]=total+len*f;
      }
    }
    total+=len;
  }
  return total;
}

function gridCurve(ax,ay,bx,by,cx,cy,dx,dy) {
  const points=[];
  for(let i=0;i<=128;i++) {
    const t=i/128, r=1-t;
    const a=r*r*r,b=3*r*r*t,c=3*r*t*t,d=t*t*t;
    points.push(pixel(a*ax+b*bx+c*cx+d*dx,a*ay+b*by+c*cy+d*dy));
  }
  const radius=1.10*scale/2;
  raster(points,radius+.5);
  for(let i=0;i<count;i++) {
    const p=touched[i], a=p*4+3;
    field[a]=Math.max(field[a],Math.round(255*clamp(radius+.5-Math.sqrt(squared[p]))));
    squared[p]=Infinity;
  }
}
holdout(silhouette);
for(let i=0;i<29;i++) {
  const x=760+i*44,dx=71*Math.sin(i*.19);
  gridCurve(x,0,x-165+dx,365,x+114,650,x+dx,1090);
}
for(let y=-10;y<=1150;y+=42)
  gridCurve(790,y,1120,y-84,1450,y+76,1940,y-78);

// Invert StrokeReveal.Trace's arclength easing. At 8192 steps the
// interpolation error is far below the 8-bit time channel's precision.
const steps=8192, inverse=new Float64Array(steps+1);
for(let i=1;i<=steps;i++) {
  let a=0,b=1;
  for(let j=0;j<23;j++) {
    const f=(a+b)/2;
    if(f*(.62+.38*f*(3-2*f))<i/steps) a=f; else b=f;
  }
  inverse[i]=(a+b)/2;
}
const priority = new Float32Array(n);
const group = new Float32Array(n).fill(Infinity);
for(let k=2;k>=0;k--) {
  // Pen width in 1920-space equals its radius in the 2x atlas.
  const halo=[8,5.8,4.1][k], bloom=[4.2,2.8,2][k], core=[1.87,1.36,1.04][k];
  const power=[1,.85,.68][k];
  const aHalo=Math.floor(28*power)/255, aBloom=Math.floor(58*power)/255, aInk=Math.floor(235*power)/255;
  for(const stroke of strokes) {
    if(stroke.kind!==k) continue;
    const points=stroke.points;
    const nib=(k===0?2.45:1.64)*5.8*scale;
    const length=raster(points,nib+1);
    const glowing=k<2 || length>78*scale;
    assert(length>0 && stroke.start+stroke.duration<=2.25001);
    for(let i=0;i<count;i++) {
      const p=touched[i], dist=Math.sqrt(squared[p]);
      squared[p]=Infinity;
      if(dist<group[p] && dist<halo+.5) group[p]=dist;
      if(!glowing && dist>halo+2) continue;
      const f=inverse[Math.min(steps,Math.round(position[p]/length*steps))];
      const size=Math.min(1,f*9,(1-f)*8);
      const light=glowing && size>0 ? clamp(1-dist/(nib*size))*Math.sqrt(size) : 0;
      // At crossings prefer the earliest core over later cores, then the
      // nearest visible fringe over a glow. An extra guard band keeps time
      // defined for linear sampling along the outside edge of the halo.
      const rank=dist<=core+.15 ? 5 :
                 dist<=halo+.5 ? 2+(halo+.5-dist)/halo :
                 light>0 ? 1+light : dist<=halo+2 ? .5 : .25;
      const time=Math.round(255*(stroke.start+stroke.duration*f)/2.25);
      if(rank<priority[p] || (rank===priority[p] && field[p*4]<=time)) continue;
      priority[p]=rank;
      field[p*4]=time;
      field[p*4+1]=Math.round(255*light);
    }
  }

  // Collapse the three source-over draws of each pen group to one premultiplied sample.
  for(let p=0;p<n;p++) {
    const dist=group[p];
    if(dist===Infinity) continue;
    group[p]=Infinity;
    const c=aInk*clamp(core+.5-dist);
    const b=aBloom*clamp(bloom+.5-dist)*(1-c);
    const a=aHalo*clamp(halo+.5-dist)*(1-c-b);
    const remain=1-c-b-a, j=p*4;
    ink[j]=Math.round(ink[j]*remain+64*a+77*b+153*c);
    ink[j+1]=Math.round(ink[j+1]*remain+161*a+173*b+229*c);
    ink[j+2]=ink[j+3]=Math.round(ink[j+3]*remain+255*(1-remain));
  }
}

for(const [file,pixels] of [['ink.deflate',ink],['field.deflate',field]]) {
  const compressed=deflateRawSync(pixels);
  writeFileSync(local(file),compressed);
  console.log(file,width,height,'RGBA8',compressed.length,'bytes');
}
