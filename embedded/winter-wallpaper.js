((stage, image, options) => {
  'use strict';
  const doc=stage.ownerDocument, view=doc.defaultView;
  const reduced=view.matchMedia('(prefers-reduced-motion: reduce)');
  const kit={};
  ((window)=>{
    /* WINTER_MODULES */
  })(kit);
  const scene=doc.createElement('div');
  scene.setAttribute('aria-hidden','true');
  scene.style.cssText='position:absolute;inset:0;overflow:hidden;contain:strict;pointer-events:none';
  // Keep the street behind the conversation muted and the face unobscured.
  const tint=doc.createElement('div');
  tint.style.cssText='position:absolute;inset:0;pointer-events:none';
  const plate=doc.createElement('div');
  plate.style.cssText='position:absolute;inset:0;overflow:hidden;pointer-events:none';
  image.alt='';
  image.draggable=false;
  image.dataset.winterPortrait='smile-4k';
  image.style.cssText='position:absolute;display:block;max-width:none;max-height:none;margin:0;padding:0;border:none;pointer-events:none';
  plate.append(image);
  scene.append(plate,tint);
  stage.append(scene);
  let settings=options, disposed=false, suspended=false, running=false;
  let film=null, figure=null, ctx=null, draw=null, box=null, t=0, raf=0, last=0, due=0;
  let interval=1000/30, slow=0, painted=false;
  const dynamic=()=>settings.motion && !reduced.matches;
  function release(){
    if(!film)return;
    draw?.dispose();
    figure?.remove();
    film.remove();
    film.width=film.height=1;
    figure=film=ctx=draw=null;
    painted=false;
  }
  function render(){
    if(!film){
      film=doc.createElement('canvas');
      film.dataset.winterRoad='snow';
      film.style.cssText='position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
      // Keep the composited character and the transparent snow synchronized
      // with one clock and one transform. Neither canvas accepts input.
      ctx=film.getContext('2d',{alpha:true});
      if(!ctx)throw Error('winter-canvas');
      figure=doc.createElement('canvas');
      figure.style.cssText='position:absolute;top:0;right:0;height:100%;max-width:none;display:block;pointer-events:none';
      draw=kit.createWindPreview(image,figure);
      if(draw.rig!=='3d')throw Error('winter-webgl');
      figure.dataset.winterWind=draw.rig;
      figure.dataset.breathAmplitude=String(draw.breathAmplitude);
      plate.append(figure,film);
    }
    const {w,h,x,y,scale,pw,ph}=box;
    if(film.width!==pw||film.height!==ph){
      film.width=pw;
      film.height=ph;
    }
    ctx.resetTransform();
    ctx.clearRect(0,0,pw,ph);
    ctx.setTransform(scale*pw/w,0,0,scale*ph/h,x*pw/w,y*ph/h);
    draw(ctx,t);
    painted=true;
  }
  function tick(now){
    if(!running||disposed)return;
    if(now>=due-.7){
      const start=view.performance.now();
      if(last)t=(t+Math.min(.14,(now-last)/1000))%16;
      last=now;
      try {render();} catch {
        // Signal the host to remount a lost GPU surface. The underlying
        // painting stays in place until the replacement is ready.
        running=false;
        release();
        return;
      }
      slow=view.performance.now()-start>20?slow+1:Math.max(0,slow-1);
      if(slow>=5){interval=1000/20;slow=0;}
      due=(due&&now-due<interval?due:now)+interval;
    }
    raf=view.requestAnimationFrame(tick);
  }
  function playback(redraw=false){
    if(disposed)return;
    const enabled=dynamic();
    const play=enabled && !suspended && !doc.hidden && doc.hasFocus() &&
      stage.isConnected && !!box && stage.clientWidth>0 && stage.clientHeight>0;
    if(!enabled)release();
    else if(box&&(!film||redraw))render();
    if(film)film.dataset.playing=figure.dataset.playing=String(play);
    if(play===running)return;
    running=play;
    if(raf)view.cancelAnimationFrame(raf);
    last=due=raf=0;
    if(running)raf=view.requestAnimationFrame(tick);
  }
  function layout(){
    if(disposed)return;
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!w||!h){playback();return;}
    // Keep the full height of the book and horns. Blend the street into a
    // winter-blue wash under the sidebar rather than stretching the painting.
    const scale=h/image.naturalHeight;
    const anchor=Math.max(.54,Math.min(.873,1-368*scale/w));
    const x=Math.max(w-image.naturalWidth*scale,w*anchor-2882*scale),y=0;
    scene.style.background=settings.dark
      ?'linear-gradient(145deg,#384370,#202443 57%,#373655)'
      :'linear-gradient(145deg,#bdc9f4,#8c90c2 57%,#b4addd)';
    plate.style.maskImage=x>0
      ?'linear-gradient(90deg,transparent '+x+'px,black '+(x+Math.min(w*.14,413*scale))+'px)'
      :'none';
    Object.assign(image.style,{left:x+'px',top:y+'px',width:image.naturalWidth*scale+'px',height:h+'px'});
    tint.style.background=settings.dark
      ?'linear-gradient(90deg,#10102a75,#15102c94 34%,#15102c8c 55%,transparent 76%)'
      :'linear-gradient(90deg,#f8f5ffa0,#f8f5ffb8 34%,#f7f2ff99 55%,transparent 76%)';
    const d=Math.min(view.devicePixelRatio||1,Math.sqrt(3840*2160/(w*h)));
    const pw=Math.max(1,Math.round(w*d)),ph=Math.max(1,Math.round(h*d));
    const changed=!box||box.w!==w||box.h!==h||box.pw!==pw||box.ph!==ph;
    box={w,h,x,y,scale,pw,ph};
    playback(changed);
  }
  const suspend=()=>{suspended=true;playback();};
  const resume=()=>{suspended=false;layout();};
  const sync=()=>playback();
  const events=[[view,'blur',suspend],[view,'focus',resume],[view,'pagehide',suspend],[view,'resize',layout],
    [view,'pageshow',resume],[doc,'visibilitychange',sync],[reduced,'change',sync]];
  const observer=new view.ResizeObserver(layout);
  function dispose(){
    if(disposed)return;
    disposed=true;
    running=false;
    if(raf)view.cancelAnimationFrame(raf);
    observer.disconnect();
    for(const [target,event,fn] of events)target.removeEventListener(event,fn);
    release();
    scene.remove();
  }
  try {
    layout();
    observer.observe(stage);
    for(const [target,event,fn] of events)target.addEventListener(event,fn);
  } catch(e) {dispose();throw e;}
  return {
    ready:()=>!disposed && scene.isConnected && (!dynamic() ||
      (painted && film?.isConnected && figure?.isConnected && draw?.ready() && film.width>0)),
    update(next){settings=next;layout();},
    dispose
  };
})
