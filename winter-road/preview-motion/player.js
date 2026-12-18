// The export path and the interactive preview share one time-based renderer.
window.winterReady=(async function(){
  'use strict';
  const get=id=>document.getElementById(id);
  const film=get('film'), source=get('library'), notice=get('notice');
  const exporting=new URLSearchParams(location.search).has('render');
  if(exporting)document.body.classList.add('exporting');
  const image=new Image();
  image.src=source.textContent.trim();
  await image.decode();
  if(image.naturalWidth!==3840 || image.naturalHeight!==2160)throw Error('4K 原画尺寸不符');
  source.remove();
  const draw=window.createWindPreview(image);
  film.dataset.rig=draw.rig;
  const ctx=film.getContext('2d',{alpha:false});
  const shots={
    wide:[0,0,3840],
    closeup:[1536,230,2304],
    face:[2144,216,1392]
  };
  window.renderWinter=function(t,w,h,focus=false){
    const shot=focus==='face'?shots.face:focus?shots.closeup:shots.wide;
    const [x,y,width]=shot, height=width*9/16;
    if(film.width!==w || film.height!==h){
      film.width=w;
      film.height=h;
    }
    const scale=Math.max(w/width,h/height);
    ctx.save();
    ctx.imageSmoothingQuality='high';
    ctx.setTransform(scale,0,0,scale,(w-width*scale)/2-x*scale,(h-height*scale)/2-y*scale);
    try {draw(ctx,((t%16)+16)%16);}
    finally {ctx.restore();}
    return film;
  };
  notice.textContent='';
  if(exporting)return true;

  const panel=document.querySelector('nav'), play=get('play'), seek=get('position'), stamp=get('stamp');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let playing=!reduced.matches, tick=0, last=0, due=0, timer=0, t=0, view='wide';
  let width=0;
  function wake(){
    clearTimeout(timer);
    panel.classList.remove('rest');
    document.body.classList.remove('idle');
    if(playing)timer=setTimeout(()=>{
      panel.classList.add('rest');
      document.body.classList.add('idle');
    },2600);
  }
  function paint(){
    window.renderWinter(t,width,width*9/16,view==='face'?'face':view==='closeup');
    seek.value=t;
    const label='00:'+String(Math.floor(t)).padStart(2,'0')+' / 00:16';
    if(stamp.textContent!==label)stamp.textContent=label;
  }
  function resize(){
    width=Math.max(320,Math.min(3840,Math.round(film.clientWidth*(devicePixelRatio||1)/16)*16));
    paint();
  }
  function advance(now){
    if(document.hidden||!playing)return;
    if(now>=due-.65){
      t=(t+(last?(now-last)/1000:0))%16;
      last=now;
      const interval=1000/30;
      due=(due&&now-due<interval?due:now)+interval;
      paint();
    }
    tick=requestAnimationFrame(advance);
  }
  function sync(){
    cancelAnimationFrame(tick);
    last=due=0;
    get('symbol').setAttribute('d',playing?'M6 4H10V20H6ZM14 4H18V20H14Z':'M6 4L20 12L6 20Z');
    play.setAttribute('aria-label',playing?'暂停':'播放');
    play.title=playing?'暂停':'播放';
    wake();
    if(!document.hidden&&playing)tick=requestAnimationFrame(advance);
  }
  function toggle(){playing=!playing;sync();}
  function full(){
    return document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
  }
  for(const name of Object.keys(shots)){
    get(name).onclick=()=>{
      view=name;
      for(const id of Object.keys(shots))get(id).setAttribute('aria-pressed',String(view===id));
      paint();
      wake();
    };
  }
  seek.oninput=()=>{t=Number(seek.value);last=due=0;paint();wake();};
  play.onclick=film.onclick=toggle;
  get('full').onclick=full;
  document.addEventListener('fullscreenchange',()=>{
    const label=document.fullscreenElement?'退出全屏':'全屏';
    get('full').setAttribute('aria-label',label);
    get('full').title=label;
    resize();
    wake();
  });
  document.addEventListener('visibilitychange',sync);
  reduced.addEventListener('change',()=>{if(reduced.matches){playing=false;sync();}});
  document.addEventListener('pointermove',wake,{passive:true});
  document.addEventListener('pointerdown',wake,{passive:true});
  panel.addEventListener('pointerup',e=>e.target.closest('button,input')?.blur());
  document.addEventListener('keydown',e=>{
    if(e.code==='Tab')wake();
    if(e.target===document.body&&e.code==='Space'){e.preventDefault();if(!e.repeat)toggle();}
  });
  window.addEventListener('resize',resize);
  resize();
  sync();
  return true;
})().catch(error=>{
  document.getElementById('notice').textContent='冬日微风预览加载失败，请用新版浏览器重新打开。';
  throw error;
});
