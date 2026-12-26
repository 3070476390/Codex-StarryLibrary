// A repeatable sixteen-second winter cut. All positions use native art pixels.
window.createWindPreview=function(image,surface){
  'use strict';
  const {sin,cos,PI,hypot}=Math, tau=2*PI;
  const loop=t=>((t%16)+16)%16;
  const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);};
  function wind(a){
    return .49*sin(3*a+.43)+.27*sin(5*a-.85)+.16*sin(2*a+2.47)+.08*cos(9*a-.24);
  }
  const breathAmplitude=.75;
  function breath(t){
    const q=loop(t),u=q%4,k=Math.floor(q/4);
    const amount=[1,.93,1.04,.96][k];
    const inhaled=u<1.55?smooth(u/1.55):1-smooth((u-1.55)/2.17);
    return breathAmplitude*(amount*inhaled-.5);
  }
  // Solve the free ends beforehand. Each guide has ten links, one fixed root,
  // spring coupling, air drag and a fixed segment length in three dimensions.
  // A warm-up takes the transient out of the periodic wind response.
  const rate=120, period=16*rate, cache=new Float32Array(period*90);
  function bake(id,amplitude,length,lag,resonance,phase) {
    const x=new Float64Array(10),z=x.slice(),vx=x.slice(),vz=x.slice(),dt=1/rate;
    for(let i=-period*2;i<period;i++){
      const a=tau*i/period;
      let up=0;
      for(let j=1;j<=9;j++){
        const u=j/9, ang=a-phase-lag*u;
        const fx=-amplitude*(.15+wind(ang))*(.19*u+.81*Math.pow(u,1.41));
        const fz=amplitude*u*(.34*cos(3*ang+.54)+.28*sin(5*ang-.2)+.035);
        const f=resonance*(1.55-.67*u);
        // Local tension damps sharp changes of direction at neighbouring links.
        const left=(j-1)/j;
        vx[j]+=dt*(f*f*(fx-x[j]+.27*(x[j-1]-left*fx))-1.18*f*vx[j]);
        vz[j]+=dt*(f*f*(fz-z[j]+.27*(z[j-1]-left*fz))-1.38*f*vz[j]);
        x[j]+=vx[j]*dt; z[j]+=vz[j]*dt;
        const link=length/9, dx=x[j]-x[j-1],dz=z[j]-z[j-1];
        up+=Math.sqrt(Math.max(0,link*link-dx*dx-dz*dz))-link;
        if(i>=0){
          const k=i*90+id*30+3*j;
          cache[k]=x[j];cache[k+1]=up+.19*z[j]+u*u*1.1*sin(6*ang);cache[k+2]=z[j];
        }
      }
    }
  }
  bake(0,57,1450,.34,5.5,0);
  bake(1,33,1290,.31,6.35,-.075);
  bake(2,41,612,.20,4.6,.065);
  function poseAt(t){
    const a=t*tau/16, f=t*rate, i=Math.floor(f), j=(i+1)%period, q=f-i;
    const guides=new Float32Array(90);
    for(let k=0;k<90;k++)guides[k]=cache[i*90+k]*(1-q)+cache[j*90+k]*q;
    const rock=.72*sin(2*a-.4)+.28*sin(5*a+.4);
    return {a,wind:wind(a),guides,rock,chest:breath(t),arms:breath(t-.105),
      headX:2.9*rock-.7*wind(a),headY:-7.2*breath(t-.09)+.92*sin(2*a+.32)};
  }

  // Strand roots, control points, free ends, width and plane. A few wisps
  // cross the front of the knit and the rest catch the backlight at the wing.
  const strands=[
    [2513,471,2483,632,2270,709,2392,845,3.6,0],
    [2510,528,2460,717,2220,859,2417,930,2.5,0],
    [2566,764,2482,918,2382,1002,2194,955,4.1,0],
    [2521,774,2461,936,2318,1082,2094,1077,2.2,0],
    [2428,1054,2160,1039,2049,1197,2197,1374,4.4,0],
    [2359,1134,2213,1376,1865,1144,1844,1437,3.1,0],
    [2284,1250,2180,1373,1821,1366,1787,1637,3.4,0],
    [2122,1446,1850,1597,1700,1506,1597,1774,3.9,0],
    [2053,1575,1925,1689,1553,1484,1658,1874,2.8,0],
    [1872,1836,1704,1955,1468,1829,1460,2074,4.5,0],
    [2620,696,2642,813,2830,957,2647,1050,3.4,2],
    [2604,721,2709,877,2754,947,2538,1057,2.5,2],
    [3149,652,3096,849,3184,973,3000,1036,3.1,2],
    [3209,813,3186,928,3299,1021,3189,1119,2.4,2],
    [3284,684,3388,836,3653,886,3553,1113,3.7,1],
    [3330,781,3483,1043,3666,1011,3621,1263,3.4,1],
    [3386,929,3575,1148,3764,1107,3734,1344,2.6,1],
    [3586,1305,3793,1360,3797,1545,3829,1632,3.7,1],
    // Fine free ends in front of the membranes, drawn after the wing mesh.
    [2312,1128,2143,1154,2110,1314,2206,1397,2.6,0],
    [2184,1338,1988,1296,1864,1452,1963,1551,2.1,0],
    [1996,1558,1770,1506,1577,1762,1763,1846,2.8,0],
    [3332,797,3481,861,3567,974,3526,1089,2.5,1],
    [3480,1025,3576,1093,3722,1197,3667,1284,2.1,1],
    [3595,1293,3741,1284,3854,1424,3821,1556,2.6,1]
  ];
  // The cubic centerlines and tapers never change. Keep their native
  // double precision and reuse scratch space for one strand at a time.
  const segments=36;
  const curves=strands.map(([x,y,b,d,e,f,g,h,w,side],k)=>{
    const root=Math.max(0,Math.min(9,Math.round((y-670)/164)));
    const index=side===2?0:30*side+3*root;
    const phase=.51*k, strength=side===2?26:side===1?38:67;
    const samples=[];
    for(let i=0;i<=segments;i++){
      const u=i/segments,v=1-u;
      const X=x*v**3+3*b*v*v*u+3*e*v*u*u+g*u**3;
      const Y=y*v**3+3*d*v*v*u+3*f*v*u*u+h*u**3;
      const radius=w*.55*Math.pow(Math.max(0,sin(PI*u)),.59)*(1-.54*u);
      samples.push({u,v,x0:X-x,y0:Y-y,radius,force:u*strength});
    }
    return {x,y,g,h,side,root,index,phase,lag:.051*sin(phase),samples};
  });
  const xs=new Float64Array(segments+1),ys=xs.slice(),radii=xs.slice();
  const backX=xs.slice(),backY=xs.slice();
  function drawStrands(c,p){
    c.save();
    for(let k=0;k<curves.length;k++){
      const {x,y,g,h,side,root,index,phase,lag,samples}=curves[k];
      const dx=anchors[k]*(side===2||!root?p.headX:p.guides[index]);
      const dy=anchors[k]*(side===2||!root?p.headY:p.guides[index+1]);
      const stroke=new Path2D();
      for(let i=0;i<=segments;i++){
        const {u,v,x0,y0,radius,force}=samples[i];
        const flow=wind(p.a-.31*u+lag);
        const depth=33*u*sin(3*p.a-2.7*u+phase);
        const perspective=5100/(5100-depth);
        const ripple=sin(6*p.a-4.6*u+phase);
        const windOffset=force*(-.9*flow+.26*ripple);
        const lift=force*(.19*cos(5*p.a-3*u+phase)-.23*flow*flow);
        xs[i]=x+x0*perspective+windOffset+dx*v;
        ys[i]=y+y0*perspective+lift+dy*v;
        radii[i]=radius*(1+.16*ripple);
      }
      // Both edges use the same normal, traversed in opposite directions.
      for(let i=0;i<=segments;i++){
        const prev=Math.max(0,i-1),next=Math.min(i+1,segments);
        const vx=xs[next]-xs[prev],vy=ys[next]-ys[prev],m=hypot(vx,vy)||1;
        const nx=vy*radii[i]/m,ny=vx*radii[i]/m;
        stroke.lineTo(xs[i]+nx,ys[i]-ny);
        backX[i]=xs[i]-nx;backY[i]=ys[i]+ny;
      }
      for(let i=segments;i>=0;i--)stroke.lineTo(backX[i],backY[i]);
      stroke.closePath();
      const light=c.createLinearGradient(x,y,g,h);
      light.addColorStop(0,'#f0daff00');light.addColorStop(.32,side===0?'#fff5f4db':'#e9ddffbb');
      light.addColorStop(.72,side===0?'#ffefffc2':'#dcbcf9ac');light.addColorStop(1,'#f6ddff00');
      c.fillStyle=light;c.fill(stroke);
    }
    c.restore();
  }
  function glow(c,x,y,r,rgb,opacity){
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,'rgba('+rgb+','+opacity+')');
    g.addColorStop(.40,'rgba('+rgb+','+opacity*.49+')');
    g.addColorStop(1,'rgba('+rgb+',0)');
    c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r);
  }
  const blink=window.createWinterEyes(image), snow=window.createSnowfall();
  const jewelry=window.createSnowJewels(image),mist=window.createFrostBreath();
  const rigs=window.makeStreetRig(image,surface);
  const anchors=strands.map(([x,y])=>rigs?.rootMobility?.(x,y)??1);
  const lights=[[802,868,269],[1282,992,147],[1598,1097,90],[1723,1127,60]];
  function draw(c,t){
    t=loop(t);
    const p=poseAt(t);
    if(rigs)rigs(c,p);
    else {c.drawImage(image,0,0);p.headX=p.headY=0;}
    c.save();
    c.translate(p.headX,p.headY);
    blink(c,t);
    c.restore();
    jewelry(c,t,p);
    drawStrands(c,p);
    c.save();c.globalCompositeOperation='screen';
    for(const [i,[x,y,r]] of lights.entries())
      glow(c,x,y,r,'255,193,135',.09+.036*sin(3*p.a+i)+.013*cos(7*p.a+i));
    glow(c,2917+1.65*p.rock,1438-6.5*p.arms,89,'203,145,255',.10+.085*cos(2*p.a+.8));
    c.restore();
    mist(c,t,p);
    c.save();c.scale(3840/1672,2160/941);snow(c,t);c.restore();
  }
  draw.rig=rigs?'3d':'compatibility';
  draw.breathAmplitude=breathAmplitude;
  draw.ready=()=>rigs?.ready()===true;
  draw.dispose=()=>rigs?.dispose();
  return draw;
};
