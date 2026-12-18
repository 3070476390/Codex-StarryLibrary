// The 960 x 500 eyelid drawing and source crop share one native 4K rectangle.
// Each eye has separate open, closed and lower contours, inner to outer.
window.createWinterEyes = function (painting) {
  const blink = [
    [1.68, .115, .063, .196], [5.83, .126, .080, .235],
    [10.90, .114, .054, .189], [14.16, .108, .060, .205]
  ];
  const crop = [2595,459,551,287];
  const eyes = [
    {
      skin: [118,388,360,322,'#b7849f','#dba5ba','#e3b6cd','#e5c4d9'],
      patch: 'M103 399 Q133 323 170 310 Q252 252 315 268 Q364 289 372 354 Q367 373 322 391 Q218 469 154 416 Z',
      open:[354,353, 346,264, 193,317, 165,387],
      shut:[354,353, 290,371, 212,424, 165,381],
      lower:[354,353, 297,365, 220,445, 165,387],
      shadow:'M137 371 Q167 304 275 277 Q322 264 353 303 Q285 278 216 332 Q175 345 137 371',
      fold:'M165 327 C217 273 305 251 341 292 C304 264 225 277 165 327',
      hair:'M139 221 Q179 311 208 360 Q177 295 151 216 Z M229 201 Q249 295 286 340 Q252 274 240 195 Z',
      strands:'M147 223 Q182 305 203 348 M236 201 Q253 288 283 334',
      side:-1
    },{
      skin:[568,246,839,158,'#e5c8db','#e9c2d4','#e5b7cc','#c992b0'],
      patch:'M552 252 Q579 166 650 142 Q733 103 796 128 Q840 128 858 147 Q865 179 831 213 Q799 264 707 264 L611 274 Q570 279 552 252',
      open:[575,254, 614,159, 759,149, 816,183],
      shut:[575,254, 642,222, 763,263, 816,179],
      lower:[575,254, 658,260, 784,242, 816,183],
      shadow:'M560 233 Q592 167 686 136 Q768 105 835 153 Q766 141 697 169 Q596 195 560 233',
      fold:'M557 207 C618 123 733 102 793 132 C723 113 616 137 557 207',
      hair:'M617 40 Q649 136 695 188 Q662 137 627 36 Z M761 82 Q787 164 776 197 Q796 162 771 79 Z',
      strands:'M628 63 Q652 136 694 183 M770 95 Q788 166 778 193',
      side:1
    }
  ];
  const curve=(a,b,f)=>a.map((v,i)=>v+(b[i]-v)*f);
  const smooth=x=>x*x*(3-2*x);
  function closure(t) {
    for(const [start,down,hold,up] of blink) {
      const dt=t-start;
      if(dt<0)break;
      if(dt<down)return smooth(dt/down);
      if(dt<down+hold)return 1;
      if(dt<down+hold+up)return 1-smooth((dt-down-hold)/up);
    }
    return 0;
  }
  function point(p,t) {
    const s=1-t;
    return [0,1].map(k=>s*s*s*p[k]+3*s*s*t*p[2+k]+3*s*t*t*p[4+k]+t*t*t*p[6+k]);
  }
  function buffer() {
    const canvas=document.createElement('canvas');
    canvas.width=960; canvas.height=500;
    return canvas.getContext('2d');
  }
  // Paint a soft edge once so that the lid colour blends into the blush.
  function prepare(e) {
    const c=buffer(), mask=buffer();
    const [x,y,u,v,...colors]=e.skin;
    const skin=c.createLinearGradient(x,y,u,v);
    colors.forEach((color,i)=>skin.addColorStop(i/(colors.length-1),color));
    c.fillStyle=skin;
    c.fillRect(0,0,960,500);
    c.fillStyle='#ad507530';c.fill(new Path2D(e.shadow));
    c.fillStyle='#924660ae';c.fill(new Path2D(e.fold));
    mask.filter='blur(9px)';
    mask.fill(new Path2D(e.patch));
    c.globalCompositeOperation='destination-in';
    c.drawImage(mask.canvas,0,0);
    return c.canvas;
  }
  const lids=eyes.map(prepare);
  const layer=buffer();
  function eye(c,e,b,index) {
    const [x,y,u,v]=e.skin;
    const fill=(d,style)=>{c.fillStyle=style; c.fill(new Path2D(d));};
    const a=curve(e.open,e.shut,b), l=curve(e.lower,e.shut,b);
    const line='M'+a.slice(0,2)+' C'+a.slice(2);
    const rev=p=>[p[4],p[5],p[2],p[3],p[0],p[1]];
    c.save();
    c.drawImage(lids[index],0,0);
    // Re-expose the original irises inside the aperture; no scaling of pupils.
    if (b<.999) {
      c.save();
      c.clip(new Path2D(line+' C'+rev(l)+' Z'));
      c.drawImage(painting,...crop,0,0,960,500);
      c.restore();
      c.strokeStyle='#934361a0';c.lineWidth=3;
      c.stroke(new Path2D('M'+l.slice(0,2)+' C'+l.slice(2)));
    }
    const rim=a.slice();
    rim[3]-=12+6*(1-b);rim[5]-=19+9*(1-b);rim[7]-=9;
    const s=e.side;
    const wingX=a[6]+s*(s<0?80:82);
    const wingY=a[7]+(s<0?17:-41)+b*29;
    const tone=c.createLinearGradient(x,y,u,v);
    tone.addColorStop(0,s<0?'#522940':'#99556b');
    tone.addColorStop(.48,'#361b34');
    tone.addColorStop(1,s<0?'#99556b':'#522940');
    fill(line+' Q'+(a[6]+s*19)+' '+(a[7]+8)+' '+wingX+' '+wingY+
         ' Q'+(a[6]+s*24)+' '+(a[7]-5)+' '+rim[6]+' '+rim[7]+' C'+rev(rim),tone);
    // Individual tapered outer lashes swing with the upper lid.
    for(const [i,q] of [.96,.88,.77,.65,.53].entries()) {
      const [px,py]=point(a,q);
      const dx=s*(36-i*5), dy=(s<0?14:-6)+b*(14+i*3)-i*2;
      fill('M'+px+' '+(py-7)+' q'+(dx*.63)+' '+(dy*.75+5)+' '+dx+' '+dy+
           ' q'+(-dx*.52)+' '+(5-dy*.4)+' '+(-dx-s*9)+' '+(9-dy)+'Z','#51283fe6');
    }
    c.clip(new Path2D(e.patch));
    fill(e.hair,'#9c7194a6');
    c.lineWidth=3;c.strokeStyle='#f4e8faca';c.stroke(new Path2D(e.strands));
    c.restore();
  }
  return function drawBlink(c,t) {
    const b=closure(t);
    if(b<.001)return;
    layer.clearRect(0,0,960,500);
    for(const [i,e] of eyes.entries())eye(layer,e,b,i);
    c.save();
    c.globalAlpha*=smooth(Math.min(1,b*4));
    c.drawImage(layer.canvas,...crop);
    c.restore();
  };
};
