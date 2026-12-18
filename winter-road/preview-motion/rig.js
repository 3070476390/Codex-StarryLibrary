// Camera space in native illustration pixels. The material groups have their own
// constraints: locked face, book, clavicles, free hair and the pinned knit panel.
window.makeStreetRig=function(image,surface=null){
  const canvas=surface || document.createElement('canvas');
  const gl=canvas.getContext('webgl2',{alpha:false,depth:false,stencil:false,antialias:false,
    premultipliedAlpha:false,powerPreference:'low-power',preserveDrawingBuffer:true});
  if(!gl)return null;
  function shader(type,src) {
    const s=gl.createShader(type);
    gl.shaderSource(s,'#version 300 es\nprecision highp float;\n'+src);
    gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
    return s;
  }
  const vsrc=`
  layout(location=0) in vec2 bindPoint;
  // face, torso, hands and book, mobility outside the wing silhouettes
  layout(location=1) in vec4 joints;
  // outer curls, right curls, scarf, secondary locks
  layout(location=2) in vec4 fabric;
  uniform vec4 viewBox, head;
  uniform vec4 clock;
  uniform vec3 flow[30];
  out vec2 uv;
  out float shade;
  vec3 link(int start,float u) {
    float f=clamp(u,0.,1.)*9.;
    int i=min(8,int(f));
    return mix(flow[start+i],flow[start+i+1],f-float(i));
  }
  vec2 rotatePlane(vec2 a,float theta){
    float c=cos(theta),s=sin(theta);
    return vec2(a.x*c-a.y*s,a.x*s+a.y*c);
  }
  void main(){
    vec2 p=bindPoint;
    float x=p.x, y=p.y;
    vec2 pos=p;
    float b=head.z, arm=head.w, a=clock.x;
    shade=0.;
    if(x>=1360. && joints.w>0.){
      float face=joints.x, chest=joints.y, book=joints.z;
      float shoulder=1.-smoothstep(1150.,1580.,y);
      float hairL=fabric.x, hairR=fabric.y, cloth=fabric.z;
      float f=clamp((y-860.)/1250.,0.,1.);
      float lateral=clamp((x-2950.)/720.,-1.,1.);
      float depth=195.*sqrt(max(0.,1.-lateral*lateral));
      vec3 rib=vec3(x-2940.,y-2010.,depth);
      vec3 r=rib;
      // Sternum lift coupled to a small forward rotation at the lower ribs.
      r.yz=rotatePlane(r.yz,-b*.010);
      r.y-=b*(11.6+2.8*shoulder);
      r.x+=lateral*b*5.6+clock.y*2.8;
      r.z+=b*9.;
      vec3 delta=(r-rib)*chest;
      // The heavy volume stays rigid. Both gloved hands share its support.
      vec2 bookRest=p-vec2(2917.,1438.);
      vec2 hold=rotatePlane(bookRest,.0022*arm)-bookRest+vec2(1.65*clock.y,-6.5*arm);
      delta=mix(delta,vec3(hold,0),book);
      float spread=(x-3400.)/225.;
      if(cloth>.001){
        // The scarf is pinned below the brooch. Its tassels lag behind the
        // woven part; the side closest to the wrist is constrained by the cuff.
        float s=clamp((y-1210.+.10*(x-3340.))/613.,0.,1.);
        vec3 fabricPos=link(20,s);
        float wave=sin(a*5.-s*3.1+spread*.86)+.34*sin(a*8.-s*4.6);
        float twist=(.050*wave+.015*clock.z)*s*s;
        float u=x-(3296.+s*137.);
        vec2 turned=rotatePlane(vec2(u,6.*cos(u*.023)),twist);
        float fr=smoothstep(1510.,1745.,y+.15*(x-3450.));
        float flutter=sin(a*7.-s*3.9+u*.019)+.45*cos(a*11.+u*.029-s*2.);
        fabricPos+=vec3(turned.x-u+fr*3.2*flutter,
            turned.y-6.*cos(u*.023)+fr*2.9*flutter,twist*u*2.);
        delta+=cloth*fabricPos;
        shade+=cloth*(.041*wave*s+.02*flutter*fr+.018*sin(u*.045+wave)*s);
      }
      // Two simulated hair guides and counter-moving secondary curls.
      float hair=max(hairL,hairR);
      if(hair>.001){
        float s=clamp((y-670.)/1510.+(2420.-x)*.00013,0.,1.);
        float t=clamp((y-618.)/1370.+(x-3310.)*.00024,0.,1.);
        float along=hairL>.01?s:t;
        vec3 strand=hairL*link(0,s)+hairR*link(10,t);
        float phase=3.*a-5.7*along+.0028*x;
        float sweep=sin(phase)+.34*cos(6.*a+.0061*x-7.1*along);
        float curl=cos(phase-.75)+.3*sin(9.*a-4.9*along);
        strand+=vec3(9.*curl,11.*sweep,9.*curl)*hair*smoothstep(.04,.61,along);
        strand+=fabric.w*vec3(8.*cos(phase-.5),-10.*cos(phase),16.*sin(phase));
        delta+=strand;
        shade+=.025*hair*curl+.012*fabric.w*sweep;
      }
      vec2 persp=(p-vec2(2940.,1180.))*(delta.z/(5780.-depth-delta.z));
      // Pin both the projected position and the moving highlights. Applying
      // this after all influences also blocks the secondary curls and torso.
      pos+=joints.w*mix(delta.xy+persp,head.xy,face);
      shade*=(1.-face)*joints.w;
      // Vertices on the outside of the photographed area stay on the frame.
      pos.y=mix(y,pos.y,smoothstep(0.,28.,y)*smoothstep(0.,61.,2160.-y));
      pos.x=mix(x,pos.x,smoothstep(0.,90.,3840.-x));
    }
    uv=p/vec2(3840.,2160.);
    vec2 projected=(pos-viewBox.xy)/viewBox.zw;
    gl_Position=vec4(2.*projected.x-1.,1.-2.*projected.y,0.,1.);
  }`;
  const fsrc=`
  in vec2 uv;
  in float shade;
  uniform sampler2D art;
  out vec4 color;
  void main(){
    vec3 rgb=texture(art,uv).rgb;
    color=vec4(rgb+shade*(.28+.68*rgb),1.);
  }`;
  const program=gl.createProgram();
  gl.attachShader(program,shader(gl.VERTEX_SHADER,vsrc));
  gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fsrc));
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const tex=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);

  // Bind the 3D surface once. Feathering the weights across seams keeps
  // individual curls continuous where they disappear behind the shoulders.
  const m=document.createElement('canvas');
  m.width=961;m.height=541;
  const mc=m.getContext('2d',{willReadFrequently:true});
  mc.scale(.25,.25);
  function mask(d,r) {
    mc.clearRect(0,0,3844,2164);
    const path=new Path2D(d);
    mc.lineJoin='round';mc.fillStyle='#fff';mc.strokeStyle='#fff';
    for(let i=0;i<14;i++) {
      mc.lineWidth=(14-i)*r/7;
      mc.globalAlpha=Math.min(1,.013+.052*i);
      mc.stroke(path);
    }
    mc.globalAlpha=1;
    mc.fill(path);
    const px=mc.getImageData(0,0,m.width,m.height).data;
    return k=>px[k*4+3]/255;
  }
  const head=mask('M2382 630L2378 410 2445 245 2522 24 2645 106 2790 141 2971 107 3020 17 3128 6 3181 210 3268 353 3308 491 3317 578 3231 685 3230 842 3144 853 3020 869 2970 902 2830 854 2708 885 2570 808 2480 772 2486 703 2492 624Z',82);
  const torso=mask('M2144 2160L2214 1885 2286 1658 2192 1553 2285 1376 2440 1144 2550 1057 2670 970 2784 936 2996 943 3228 968 3454 1099 3558 1270 3724 1552 3713 1720 3820 1991 3832 2160Z',112);
  const book=mask('M2634 1284L3068 1207 3112 1464Q3212 1453 3205 1567L3206 1719 3138 1771 3060 1932 2844 1961 2759 1816 2634 1722 2638 1541 2661 1500Z',87);
  const hairL=mask('M2473 734L2533 759 2686 950 2564 1040 2415 1140 2304 1260 2190 1432 2130 1554 2156 1713 2071 1909 1998 2160 1482 2160 1529 2014 1705 1874 1685 1650 1750 1558 1918 1498 1992 1337 2111 1250 2220 1224 2288 1097 2300 979 2415 930 2409 828Z',107);
  const hairR=mask('M3275 614L3396 774 3466 937 3558 1098 3600 1232 3726 1368 3840 1498 3840 1928 3785 1845 3720 1574 3574 1259 3487 1145 3378 991 3223 921Z',91);
  const scarf=mask('M3209 1249L3348 1192 3401 1198 3467 1273 3549 1444 3605 1630 3654 1814 3501 1864 3418 1819 3332 1797 3226 1734 3244 1610 3244 1399Z',58);
  const locks=mask('M1740 2081Q1674 1904 2003 1848Q2176 1817 1986 1661Q1936 1520 2091 1387Q1991 1542 2056 1620Q2284 1824 2053 1901Q1760 1963 1835 2076Z M1955 1382Q2030 1232 2286 1361Q2025 1296 1955 1382Z M3280 706Q3393 973 3580 1063Q3344 981 3280 706Z',56);
  // The wings and crossing curls share one painting. Trace the snow caps,
  // membranes and both narrow tips in the original 3840 x 2160 coordinates.
  // Bake a one-sided falloff once. Even the four corners of a 10 px mesh
  // cell crossing a contour must be still, including mask quantization.
  function wingMobility(){
    const wings=new Path2D(
      'M2368 767 Q2362 721 2242 757 C2092 798 1925 986 1865 1131 '+
      'C1792 1245 1734 1441 1758 1511 Q1762 1417 1819 1327 '+
      'C1798 1414 1768 1515 1750 1693 Q1742 1762 1758 1841 '+
      'Q1756 1736 1776 1686 Q1810 1596 1864 1580 L1882 1520 '+
      'Q1937 1483 2006 1450 L2132 1434 L2229 1340 L2312 1190 '+
      'L2368 1028 Q2283 944 2272 847 Q2275 772 2368 767 Z '+
      'M3370 667 Q3371 616 3460 647 C3610 673 3740 788 3858 896 '+
      'L3858 1582 L3780 1562 L3729 1532 L3650 1401 L3581 1288 '+
      'L3523 1173 L3471 1035 L3422 948 Q3493 860 3490 763 '+
      'Q3459 677 3370 667 Z');
    mc.fillStyle='#fff';
    mc.fillRect(0,0,3844,2164);
    mc.lineJoin='round';
    for(let i=32;i>=0;i--){
      const u=i/32, shade=Math.round(255*u*u*(3-2*u));
      mc.strokeStyle='rgb('+shade+' '+shade+' '+shade+')';
      mc.lineWidth=2*(20+i*4);
      mc.stroke(wings);
    }
    mc.fillStyle='#000';
    mc.fill(wings);
    const data=mc.getImageData(0,0,m.width,m.height).data;
    return k=>data[4*k]/255;
  }
  const mobility=wingMobility();
  const xgrid=[0,1240];
  for(let x=1360;x<=3840;x+=10)xgrid.push(x);
  const stride=xgrid.length, verts=[],tri=[];
  const smooth=u=>(u=Math.min(1,Math.max(0,u)),u*u*(3-2*u));
  for(let y=0;y<=2160;y+=10)for(let i=0;i<stride;i++){
    const x=xgrid[i],k=Math.round(y/4)*961+Math.round(x/4);
    const keepHand=smooth((x-3203)/77);
    const fringe=1-smooth((y-1717)/70)*(1-smooth((x-3250)/110));
    const pin=1-smooth((y-1980)/180);
    verts.push(x,y,head(k),torso(k)*pin,book(k),mobility(k),
      hairL(k)*(1-torso(k)*.86),hairR(k)*(1-torso(k)*.86),scarf(k)*keepHand*fringe,locks(k));
    if(y&&i){
      const n=verts.length/10-1;
      tri.push(n-stride-1,n-stride,n,n-stride-1,n,n-1);
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(verts),gl.STATIC_DRAW);
  for(const [id,n,offset] of [[0,2,0],[1,4,8],[2,4,24]]){
    gl.enableVertexAttribArray(id);gl.vertexAttribPointer(id,n,gl.FLOAT,false,40,offset);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(tri),gl.STATIC_DRAW);
  const location=name=>gl.getUniformLocation(program,name);
  const frame=location('viewBox'), drive=location('head'), time=location('clock'), guides=location('flow[0]');
  let checked=false;
  const draw=function(c,pose){
    if(gl.isContextLost())throw Error('Winter renderer lost its WebGL context');
    const m=c.getTransform(),full=c.canvas.width,h=c.canvas.height;
    // No vertices left of x=1360 move. Let the embedded compositor retain
    // the original street and draw the character directly into its own layer.
    const left=surface?Math.max(0,Math.min(full-1,Math.floor(m.e+m.a*1240))):0;
    const w=full-left;
    if(surface && (canvas.width!==w || canvas.height!==h || surface.fullWidth!==full)){
      surface.fullWidth=full;
      surface.style.width=(100*w/full)+'%';
    }
    if(!checked || canvas.width!==w||canvas.height!==h){
      canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h);
      checked=false;
    }
    gl.uniform4f(frame,(left-m.e)/m.a,-m.f/m.d,w/m.a,h/m.d);
    gl.uniform4f(drive,pose.headX,pose.headY,pose.chest,pose.arms);
    gl.uniform4f(time,pose.a,pose.rock,pose.wind,0);
    gl.uniform3fv(guides,pose.guides);
    gl.drawElements(gl.TRIANGLES,tri.length,gl.UNSIGNED_SHORT,0);
    if(!checked){
      if(gl.getError()!==gl.NO_ERROR)throw Error('Winter surface unavailable');
      checked=true;
    }
    if(!surface){c.save();c.resetTransform();c.drawImage(canvas,0,0);c.restore();}
  };
  // Foreground wisps use the same anchoring as the mesh only at the root.
  draw.rootMobility=(x,y)=>mobility(Math.round(y/4)*m.width+Math.round(x/4));
  draw.ready=()=>checked&&!gl.isContextLost();
  draw.dispose=()=>{
    checked=false;
    if(!gl.isContextLost())gl.getExtension('WEBGL_lose_context')?.loseContext();
    canvas.width=canvas.height=1;
  };
  return draw;
};
