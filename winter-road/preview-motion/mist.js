// Cold, humid air condenses a short distance away from the face. Trace each
// column back to its emission time so seeking and loop playback are identical.
window.createFrostBreath = function () {
  'use strict';
  const peakOpacity = .52;
  const width = 228, height = 144, unit = 3;
  const veil = document.createElement('canvas');
  veil.width = width;
  veil.height = height;
  const brush = veil.getContext('2d');
  const pixels = brush.createImageData(width, height), rgba = pixels.data;
  const smooth = (a,b,x) => {
    const u = Math.min(1, Math.max(0, (x-a)/(b-a)));
    return u*u*(3-2*u);
  };

  // A wrapping, continuous density field. The two sampling scales below
  // travel at slightly different speeds as the puff mixes with ambient air.
  let seed = 0xb693ee05;
  const noise = new Float32Array(256*256);
  for (let n=8, gain=.76; n<=128; n*=2, gain*=.55) {
    const knots = new Float32Array(n*n);
    for (let i=0; i<knots.length; i++) {
      seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
      knots[i] = seed/2147483648 - 1;
    }
    for (let y=0; y<256; y++) {
      const v=y*n/256, iy=v|0, sy=smooth(0,1,v-iy);
      const b=iy*n, c=((iy+1)%n)*n;
      for (let x=0; x<256; x++) {
        const u=x*n/256, ix=u|0, j=(ix+1)%n, sx=smooth(0,1,u-ix);
        const a=knots[b+ix]*(1-sx)+knots[b+j]*sx;
        const d=knots[c+ix]*(1-sx)+knots[c+j]*sx;
        noise[y*256+x] += gain*(a+(d-a)*sy);
      }
    }
  }
  function field(u,v) {
    const x=Math.floor(u), y=Math.floor(v), dx=u-x, dy=v-y;
    const lo=(y&255)*256, hi=((y+1)&255)*256, left=x&255, right=(x+1)&255;
    const a=noise[lo+left]*(1-dx)+noise[lo+right]*dx;
    const b=noise[hi+left]*(1-dx)+noise[hi+right]*dx;
    return a+(b-a)*dy;
  }

  const exhale = [
    // length, strength, drift, vertical eddy phase
    [1.41,.97,279,.4], [1.54,1.05,289,2.2],
    [1.32,.88,268,4.6], [1.48,1.00,284,5.3]
  ];
  return function draw(ctx,t,pose) {
    const clock=((t-1.55)%16+16)%16;
    const cycle=Math.floor(clock/4), dt=clock-cycle*4;
    if (dt<=0 || dt>=3.64) return;
    const [duration,strength,speed,phase]=exhale[cycle];
    const wind=pose.wind;
    const alpha=peakOpacity*strength*smooth(0,.21,dt)*(1-smooth(3.0,3.64,dt));
    const velocity=speed*.91+wind*15;
    const top=612, centerRow=(799-top)/unit;
    rgba.fill(0);
    for(let i=0;i<width;i++) {
      const d=(i+.5)*unit, age=d/velocity, emitted=dt-age;
      const diffusion=.055+age*.19;
      const feed=smooth(-diffusion,.24+diffusion,emitted) *
        (1-smooth(.52*duration-.25*diffusion,duration+.45*diffusion,emitted));
      const condensed=smooth(.012,.19,age)*(.42+.58*smooth(.08,.57,age));
      const fade=(1-smooth(.74,2.17,age))*(1-smooth(483,672,d));
      const density=alpha*feed*condensed*fade;
      if(density<.001) continue;
      // Initially down and away from the lips; the warm end lifts as it cools.
      const wave=phase+emitted*3.7;
      const rise=94*(1-Math.exp(-3.05*age)) - 27*age*age;
      const arc=rise + Math.min(1,age)*(10*Math.sin(wave)+4*Math.sin(2*wave+dt));
      const center=centerRow+arc/unit;
      const radius=(13+age*32+21*smooth(.06,.64,age))/unit;
      const x1=(d-speed*dt*.72)*.31 + cycle*64;
      const x2=(d-speed*dt*.63)*.62 - phase*19;
      const low=Math.max(0,Math.floor(center-radius*3.6));
      const high=Math.min(height,Math.ceil(center+radius*3.6));
      for(let j=low;j<high;j++) {
        const y=j+.5-center;
        const a=field(x1,y*1.35+dt*12+phase*27);
        const b=field(x2+a*7,y*2.72+dt*20+phase*13);
        const z=y/radius + a*.46 + b*.2;
        const vapor=1-.185*z*z+.34*a+.24*b;
        if(vapor<=0)continue;
        // Leave the eyes, lips, and the first few centimetres of air clear.
        const edge=smooth(0,24,j)*smooth(0,17,height-1-j);
        const safety=smooth(744,825,top+j*unit)+smooth(220,380,d);
        const opacity=density*edge*Math.min(1,safety)*vapor*vapor;
        const index=((j+1)*width-i-1)*4;
        rgba[index]=246;
        rgba[index+1]=251;
        rgba[index+2]=255;
        rgba[index+3]=255*Math.min(.65,opacity);
      }
    }
    brush.putImageData(pixels,0,0);
    ctx.save();
    ctx.imageSmoothingEnabled=true;
    ctx.drawImage(veil,2904+pose.headX-width*unit,top+pose.headY,width*unit,height*unit);
    ctx.restore();
  };
};
