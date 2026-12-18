// node winter-road/preview-motion/verify-wing.mjs [--baseline path/to/old/rig.js]
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inBrowser} from '../../source/browser.mjs';

const args=process.argv.slice(2);
assert.ok(!args.length || (args.length===2 && args[0]==='--baseline'),
  'Usage: node verify-wing.mjs [--baseline path/to/old/rig.js]');
const art=new URL('../雪落长街-3840x2160.png',import.meta.url);
const source=name=>readFileSync(new URL(name,import.meta.url),'utf8');
// Keep the production spring solver, clock and strand anchors. Sample the
// two drawing passes separately so a passing wisp can't hide a moving rib.
const motion=source('motion.js');
const hook='const lights=[';
assert.ok(motion.includes(hook),'Unable to expose poseAt in motion.js');
const poses=motion.replace(hook,'return {draw:rigs,poseAt:t=>poseAt(loop(t)),drawStrands};\n  '+hook);

// Native illustration coordinates, [left, top, width, height].
const regions={
  leftTip:[1750,1310,80,180],
  leftSpur:[1740,1655,28,168],
  leftRidge:[2210,800,110,150],
  leftMembrane:[1950,1150,190,210],
  rightRidge:[3480,710,100,150],
  rightMembrane:[3690,1050,130,150],
  rightLower:[3755,1350,82,162],
  curl:[1980,1450,130,220],
};

function measure(rig,poses,regions){
  const image=document.images[0];
  const api={createWinterEyes(){},createSnowfall(){},createSnowJewels(){},createFrostBreath(){}};
  new Function('window',poses+'\n'+rig)(api);
  const {draw,poseAt,drawStrands}=api.createWindPreview(image);
  const frame=document.createElement('canvas');
  frame.width=image.naturalWidth;
  frame.height=image.naturalHeight;
  const ctx=frame.getContext('2d',{willReadFrequently:true});
  if(!draw)throw Error('WebGL2 unavailable');
  const read=rect=>ctx.getImageData(...rect).data;
  const peak=(a,b)=>{
    let value=0;
    for(let i=0;i<a.length;i++)value=Math.max(value,Math.abs(a[i]-b[i]));
    return value;
  };
  try{
    draw(ctx,poseAt(0));
    const whole=[0,0,frame.width,frame.height];
    const initial=read(whole);
    const boxes=Object.entries(regions).map(([name,rect])=>({name,rect,base:read(rect)}));
    const result=Object.fromEntries(boxes.map(({name})=>[name,0]));
    for(let t=1;t<=16;t++){
      draw(ctx,poseAt(t));
      if(!draw.ready())throw Error('WebGL2 context lost');
      for(const {name,rect,base} of boxes)
        result[name]=Math.max(result[name],peak(base,read(rect)));
    }
    result.loop=peak(initial,read(whole));
    for(const [id,rect] of [['leftWisp',[1920,1140,256,290]],['rightWisp',[3530,1010,212,258]]]){
      function opacity(t){
        ctx.clearRect(...rect);
        drawStrands(ctx,poseAt(t));
        return read(rect).filter((v,i)=>i%4===3);
      }
      result[id]=peak(opacity(0),opacity(3.25));
    }
    return result;
  }finally{draw.dispose();}
}

await inBrowser(async({send,evaluate,delay})=>{
  await send('Page.navigate',{url:art.href});
  for(let i=0;i<150;i++){
    if(await evaluate('document.images[0]?.complete').catch(()=>false))break;
    await delay(80);
  }
  assert.deepEqual(await evaluate('[document.images[0]?.naturalWidth,document.images[0]?.naturalHeight]'),
    [3840,2160],'Original winter art did not load');
  async function sample(label,rig){
    const params=[rig,poses,regions].map(value=>JSON.stringify(value)).join(',');
    const result=await evaluate('('+measure+')('+params+')');
    console.log(label,'peak channel differences from t=0, seconds 1–16',result);
    return result;
  }
  if(args.length)await sample('baseline',readFileSync(args[1],'utf8'));
  const result=await sample('current',source('rig.js'));
  for(const name of Object.keys(regions)){
    if(name==='curl')assert.ok(result.curl>20,'Hair must still move');
    else assert.equal(result[name],0,name+' should remain fixed');
  }
  assert.ok(result.leftWisp>30 && result.rightWisp>30,'Wisps on both sides must still move');
  assert.equal(result.loop,0,'First and last 4K frames must match');
});
