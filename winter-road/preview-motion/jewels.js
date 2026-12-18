// Native-resolution cutouts. Each hanging ornament has a fixed stud, a
// suspended link and a second, slightly delayed joint for the crystal.
window.createSnowJewels = function(image) {
  const pieces = [
    {
      // Star earring on the viewer's right.
      bounds:[3145,707,78,136], pivot:[3182,720], joint:[3183,743],
      link:'M3174 720 Q3179 721 3181 719 L3185 719 Q3191 721 3190 730 L3187 731 L3184 743 L3181 743 L3178 731 L3172 733 L3170 720Z',
      stone:'M3181 741 L3184 741 Q3191 763 3205.5 772 L3199 774 L3201 787 L3199 788 L3197 779 Q3189 791 3186 805 L3187 816 L3182 817 L3181 804 Q3178 794 3171 787 L3171 791 L3169 791 L3168 784 L3159 770 Q3168 769 3172 768 Q3180 756 3181 741Z M3184 821 L3188 827 L3180 829Z',
      light:[3187,771,10], swing:.154, phase:.32, dark:true
    },
    {
      // Shorter earring partly concealed by the crossing lock of hair.
      bounds:[2712,812,55,73], pivot:[2739,826], joint:[2740,841],
      link:'M2739 825 L2743 825 L2746 831 L2745 841 L2737 841 L2734 833Z',
      stone:'M2739 839 L2742 839 L2747 846 L2746 852 L2748 855 L2746 870 L2743 872 Q2740 862 2733 857 L2732 851Z',
      light:[2740,849,5], swing:.139, phase:1.14, dark:true, lock:true
    },
    {
      // Open silver link above the left amethyst. Preserve its centre hole.
      bounds:[2392,438,76,166], pivot:[2429,451], joint:[2429,504],
      link:'M2426 451 Q2414 454 2417 474 Q2418 481 2425 484 L2425 494 L2420 498 L2420 505 L2437 505 L2436 497 L2431 495 L2431 484 Q2443 478 2441 467 Q2440 456 2431 451Z M2421 468 Q2423 455 2430 457 Q2435 458 2436 469 Q2432 466 2427 470 L2424 474Z',
      stone:'M2427 502 L2432 503 Q2436 520 2450 546 Q2441 566 2430 592 Q2423 571 2408 547 Q2422 533 2427 502Z',
      light:[2431,546,8], swing:.055, phase:2.1, sky:true
    },
    {
      bounds:[3166,396,73,145], pivot:[3197,412], joint:[3201,441],
      link:'M3194 411 Q3194 422 3196 426 Q3188 430 3191 438 L3196 442 L3203 442 L3206 433 L3203 427 L3201 425 L3201 410Z',
      stone:'M3199 439 L3204 438 Q3206 454 3222 482 Q3212 502 3205 529 Q3193 500 3182 482 Q3194 454 3199 439Z',
      light:[3202,479,8], swing:.062, phase:2.78
    }
  ];

  function surface(w,h) {
    const c=document.createElement('canvas');
    c.width=w; c.height=h;
    return c.getContext('2d',{willReadFrequently:true});
  }
  // Reconstruct the tiny areas of sky, shadow and braid that are revealed
  // as the pendants swing. Sample only the supplied illustration, once.
  function prepare(p) {
    const [x,y,w,h]=p.bounds;
    const source=surface(w,h), mask=surface(w,h);
    source.drawImage(image,x,y,w,h,0,0,w,h);
    mask.translate(-x,-y);
    mask.lineWidth=5;
    mask.lineJoin='round';
    for(const name of ['link','stone']) {
      const path=new Path2D(p[name]), sprite=surface(w,h);
      mask.fill(path);
      mask.stroke(path);
      sprite.translate(-x,-y);
      sprite.clip(path,'evenodd');
      sprite.drawImage(source.canvas,x,y);
      p[name]=sprite.canvas;
    }
    const rgba=source.getImageData(0,0,w,h).data;
    const coverage=mask.getImageData(0,0,w,h).data;
    const backing=surface(w,h);
    const map=backing.createImageData(w,h);
    const rays=Array.from({length:16},(_,i)=>{
      const angle=i*Math.PI/8;
      return [Math.cos(angle),Math.sin(angle)];
    });
    for(let j=0;j<h;j++)for(let i=0;i<w;i++) {
      const k=(j*w+i)*4;
      if(!coverage[k+3])continue;
      let weight=0,r=0,g=0,b=0;
      for(const [dx,dy] of rays){
        for(let d=1;d<58;d++){
          const sx=Math.round(i+dx*d),sy=Math.round(j+dy*d);
          if(sx<0||sy<0||sx>=w||sy>=h)break;
          const index=(sy*w+sx)*4;
          if(coverage[index+3])continue;
          // Isolated foreground hair highlights cannot tint the hair behind.
          if((p.dark && rgba[index+1]>117) || (p.sky && rgba[index+1]>182))continue;
          const a=(p.dark?1+1.8*dy*dy:1)/(5+d*d);
          r+=rgba[index]*a; g+=rgba[index+1]*a; b+=rgba[index+2]*a;
          weight+=a; break;
        }
      }
      if(!weight)continue;
      map.data[k]=r/weight; map.data[k+1]=g/weight; map.data[k+2]=b/weight;
      map.data[k+3]=coverage[k+3];
    }
    backing.putImageData(map,0,0);
    backing.translate(-x,-y);
    if(p.sky){
      backing.globalCompositeOperation='source-atop';
      backing.strokeStyle='#fffaffcc';backing.lineWidth=1.8;
      backing.stroke(new Path2D('M2412 526 Q2423 520 2438 506 M2422 605 Q2424 583 2430 571'));
    }
    p.back=backing.canvas;
  }
  for(const p of pieces)prepare(p);

  // Linear damped pendulum response to three repeating wind harmonics.
  // Using the steady state avoids a discontinuity at the 16-second seam.
  function response(a,phase,frequency) {
    function harmonic(n,offset) {
      const q=n/frequency, k=1-q*q, loss=.85*q;
      return Math.sin(n*a+offset-Math.atan2(loss,k))/Math.hypot(k,loss);
    }
    return .66*harmonic(7,phase)+.27*harmonic(4,-phase*.47)+.19*harmonic(11,phase*1.67);
  }
  function pivot(c,[x,y],angle){
    c.translate(x,y);c.rotate(angle);c.translate(-x,-y);
  }
  function shimmer(c,[x,y,r],alpha) {
    c.save();
    c.globalAlpha*=alpha;
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,'#ffffff'); g.addColorStop(.32,'#ffedff99');g.addColorStop(1,'#d9adff00');
    c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r);
    c.translate(x,y);c.scale(r*.75,r*1.24);
    c.fillStyle='#fff7ffd4';
    c.fill(new Path2D('M0 -1 Q.05 -.06 1 0 Q.05 .06 0 1 Q-.05 .06 -1 0 Q-.05 -.06 0 -1'));
    c.restore();
  }
  return function draw(c,t,pose) {
    const a=2*Math.PI*((t%16+16)%16)/16;
    c.save();
    c.translate(pose.headX,pose.headY);
    for(const p of pieces){
      const [x,y]=p.bounds;
      const wind=.32*pose.wind;
      const ang=p.swing*(wind+response(a,p.phase,10.2+p.phase*.45));
      const lag=p.swing*(wind+response(a,p.phase-.20,8.8+p.phase*.36));
      c.drawImage(p.back,x,y);
      c.save();
      pivot(c,p.pivot,ang);
      c.drawImage(p.link,x,y);
      pivot(c,p.joint,lag-ang);
      c.drawImage(p.stone,x,y);
      shimmer(c,p.light,.09+.72*Math.pow(.5+.5*Math.sin(a*5+p.phase*2.8),11));
      c.restore();
      if(p.lock){
        c.lineWidth=2.8;c.strokeStyle='#f4ecffed';
        c.stroke(new Path2D('M2728 853 Q2742 862 2759 867'));
      }
    }
    c.restore();
  };
};
