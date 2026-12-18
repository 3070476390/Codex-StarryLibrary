// Flatten the pen curves once. Both renderers then use the same arc lengths,
// pen speeds and arrival times, independent of frame rate and window size.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const local=name=>new URL(name,import.meta.url);
const gap=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const mid=(a,b)=>[(a[0]+b[0])*.5,(a[1]+b[1])*.5];
function flatten(str) {
  const tokens=str.trim().split(/[\s,]+/);
  let i=0;
  const num=()=>{const v=Number(tokens[i++]);assert(Number.isFinite(v),str);return v;};
  const point=()=>[num(),num()];
  assert.equal(tokens[i++],'M',str);
  const points=[point()];
  function append(p){if(gap(points.at(-1),p)>.015) points.push(p);}
  function cubic(a,b,c,d,depth=0) {
    const ab=mid(a,b),bc=mid(b,c),cd=mid(c,d);
    const abc=mid(ab,bc),bcd=mid(bc,cd),center=mid(abc,bcd);
    const flat=Math.max(gap(b,[(2*a[0]+d[0])/3,(2*a[1]+d[1])/3]),
                        gap(c,[(a[0]+2*d[0])/3,(a[1]+2*d[1])/3]));
    if(depth>12 || flat<.26) {append(d);return;}
    cubic(a,ab,abc,center,depth+1);
    cubic(center,bcd,cd,d,depth+1);
  }
  let op;
  while(i<tokens.length) {
    if(/^[A-Z]$/.test(tokens[i])) op=tokens[i++];
    const p=points.at(-1);
    if(op==='C') cubic(p,point(),point(),point());
    else if(op==='Q') {
      const c=point(),e=point(),arm=v=>[(v[0]+2*c[0])/3,(v[1]+2*c[1])/3];
      cubic(p,arm(p),arm(e),e);
    } else if(op==='L') append(point());
    else if(op==='Z') {append(points[0]);assert.equal(i,tokens.length,str);}
    else throw Error('Unsupported curve: '+str);
  }
  assert(points.length>1 && points.length<5000,str);
  return points;
}
let seed=832913;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const strokes=[];
for(const [part,offset] of [['head',0],['wings',.16],['book',.25]]) {
  const lines=readFileSync(local(part+'.paths'),'utf8').trim().split(/\r?\n/).filter(x=>x.trim());
  for(const raw of lines) {
    const row=raw.trim();
    const kind=Number(row[0]);
    assert([0,1,2].includes(kind),row);
    const p=flatten(row.slice(1));
    const len=p.slice(1).reduce((total,q,i)=>total+gap(q,p[i]),0);
    const freq=kind===0?.64:kind===1?.83:.66;
    const start=[.09,.43,1.02][kind]+offset+random()*freq;
    const duration=Math.min(2.25-start,Math.min([1.01,.81,.53][kind],
        [.36,.23,.14][kind]+len/(480+random()*240)));
    strokes.push({kind,start,duration,p});
  }
  console.log(part,lines.length);
}
strokes.sort((a,b)=>a.start-b.start);
const payload=[];
function add(n){const b=Buffer.alloc(4);b.writeFloatLE(n);payload.push(b);}
function integer(n){const b=Buffer.alloc(4);b.writeUInt32LE(n);payload.push(b);}
function curve(p){
  integer(p.length);
  for (const [x,y] of p) {assert(x>=0 && x<=1960 && y>=0 && y<=1120);add(x);add(y);}
}
integer(1);
curve(flatten(readFileSync(local('figure.path'),'utf8')));
integer(strokes.length);
for(const {kind,start,duration,p} of strokes){
  integer(kind);add(start);add(duration);curve(p);
}
writeFileSync(local('tracing.bin'),Buffer.concat(payload));
console.log('Timed strokes',strokes.length,'points',strokes.reduce((n,s)=>n+s.p.length,0));
