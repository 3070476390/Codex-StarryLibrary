// Test only the standalone animation. No connection to the desktop app.
import {inBrowser} from '../../source/browser.mjs';
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
const target=new URL('../../雪落长街-冬日微风.html',import.meta.url);
const local=new URL('proof/',import.meta.url);
mkdirSync(local,{recursive:true});
await inBrowser(async({send,evaluate,delay})=>{
  async function open(page){
    await send('Page.navigate',{url:page.href});
    await send('Page.bringToFront');
    for(let i=0;i<150;i++){
      await delay(85);
      if(await evaluate('location.href==='+JSON.stringify(page.href)+' && !!window.winterReady').catch(()=>false)){
        assert.equal(await evaluate('window.winterReady'),true);return;
      }
    }
    throw Error('Preview did not load');
  }
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:810,deviceScaleFactor:1,mobile:false});
  await open(new URL('?render=1',target));
  const rig=await evaluate('document.getElementById("film").dataset.rig');
  console.log('Rig',rig);
  async function proof(time,view,name,w=1536){
    const jpg=await evaluate('window.renderWinter('+[time,w,w*9/16,JSON.stringify(view)].join(',')+').toDataURL("image/jpeg",.965)');
    const bytes=Buffer.from(jpg.split(',')[1],'base64');
    writeFileSync(new URL(name+'.jpg',local),bytes);
    return bytes;
  }
  const start=await proof(0,false,'open');
  const end=await proof(16,false,'end');
  console.log('Full-view JPEG repeat:',start.equals(end));
  await proof(1.5,false,'inhale');
  await proof(1.83,'face','blink',1392);
  await proof(2.74,'face','fog',1392);
  await proof(3.25,true,'portrait');
  await proof(7.17,false,'gust');
  await proof(3.05,false,'exhale');
  if(process.argv.includes('--sample'))return;
  const result=await evaluate(`(()=>{
    const plate=document.createElement('canvas');plate.width=3840;plate.height=2160;
    const c=plate.getContext('2d',{willReadFrequently:true});
    const zones=[[2620,485,505,230],[2850,742,124,60],[1890,1200,263,764],[3410,1555,240,309],[3158,713,53,123],[2480,784,386,226],[2732,1294,240,218],[495,370,615,780]];
    let first;
    const grab=t=>{
      c.drawImage(window.renderWinter(t,3840,2160,false),0,0);
      if(t===0)first=c.getImageData(0,0,3840,2160).data;
      if(t===16){
        const end=c.getImageData(0,0,3840,2160).data;
        let changes=0,peak=0;
        for(let i=0;i<end.length;i++)if(first[i]!==end[i]){
          changes++;peak=Math.max(peak,Math.abs(first[i]-end[i]));
        }
        if(changes)throw Error('4K loop difference '+changes+' / maximum channel deviation '+peak);
      }
      return zones.map(box=>c.getImageData(...box).data);
    };
    const base=grab(0);
    return [1.45,1.824,2.85,6.2,13.6,16].map(t=>{
      const data=grab(t);
      return [t,...data.map((b,i)=>{
        let diff=0;
        for(let k=0;k<b.length;k+=4)diff+=Math.abs(b[k+1]-base[i][k+1]);
        return Math.round(1000*diff*4/b.length)/1000;
      })];
    });
  })()`);
  console.log('Luma changes [t, eyes, smile, curls, tassels, ear, fog, book, street]',JSON.stringify(result));
  assert.ok(result.at(-1).slice(1).every(x=>x===0));
  assert.ok(result[1][1]>4 && result[0][3]>3 && result[0][4]>2 && result[0][5]>2 && result[2][6]>2 && result[0][7]>2 && result[0][8]>.01);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await open(target);
  await delay(500);
  await evaluate("document.getElementById('play').click()");
  const paused=await evaluate("document.getElementById('position').value");
  for (const name of ['closeup','face','wide']){
    await evaluate('document.getElementById('+JSON.stringify(name)+').click()');await delay(100);
    assert.equal(await evaluate('document.getElementById('+JSON.stringify(name)+').ariaPressed'),'true');
  }
  assert.equal(await evaluate("document.getElementById('position').value"),paused);
  await evaluate("let s=document.getElementById('position');s.value=2.77;s.dispatchEvent(new Event('input'))");
  await evaluate("document.getElementById('play').click()");await delay(450);
  assert.ok(await evaluate("Number(document.getElementById('position').value)>2.8"));
  assert.equal(rig,'3d');console.log('4K motion, controls, seek and playback verified.');
});
