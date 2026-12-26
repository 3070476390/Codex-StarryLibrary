((stage, image, options) => {
  'use strict';
  const doc=stage.ownerDocument, view=doc.defaultView;
  const reduced=view.matchMedia('(prefers-reduced-motion: reduce)');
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
  // A self-contained player used either in a dedicated worker or on the
  // page. Both paths run the same original draw functions, at native scale.
  function createPlayer(env,document,image,film,figure,report,fail) {
    'use strict';
    const window={};
    /* WINTER_MODULES */
    const ctx=film.getContext('2d',{alpha:true});
    if(!ctx)throw Error('winter-canvas');
    const draw=window.createWindPreview(image,figure);
    if(draw.rig!=='3d')throw Error('winter-webgl');
    const normal=1000/30, relaxed=1000/20, silence=750;
    let box,t=0,last=0,due=0,interval=normal,slow=0,fast=0,frames=0,heartbeat=0,maxGap=0;
    let running=false,raf=0,timer=0,callback=0,noRAF=typeof env.requestAnimationFrame!=='function';
    // Idle pacing is independent of the existing overload protection.
    let idle=false,wake=0;
    const cadence=()=>idle?relaxed:interval;
    const now=()=>env.performance.now();
    function signal(type,at) {
      report({type,frames,totalTime:at,maxGap,time:t,idle,fps:cadence()===normal?30:20,
        width:figure.style.width,breath:draw.breathAmplitude});
      heartbeat=at;maxGap=0;
    }
    function render(at,layout) {
      const {w,h,x,y,scale,pw,ph}=box;
      if(film.width!==pw)film.width=pw;
      if(film.height!==ph)film.height=ph;
      const start=now();
      if(last && at>last){
        maxGap=Math.max(maxGap,at-last);
        t=(t+Math.min(.14,(at-last)/1000))%16;
      }
      ctx.resetTransform();
      ctx.clearRect(0,0,pw,ph);
      ctx.setTransform(scale*pw/w,0,0,scale*ph/h,x*pw/w,y*ph/h);
      draw(ctx,t);
      if(!draw.ready())throw Error('winter-context');
      frames++;
      const cost=now()-start;
      // A resize or first shader compilation should not demote steady motion.
      if(!layout){
        if(interval===normal){
          slow=cost>20?slow+1:Math.max(0,slow-1);
          if(slow>=5){interval=relaxed;slow=fast=0;}
        }else{
          fast=cost<17?fast+1:0;
          if(fast>=30){interval=normal;slow=fast=0;}
        }
      }
      if(layout)signal('layout',at);
      else if(last && (frames===3 || at-heartbeat>=500))signal('pulse',at);
      last=at;
    }
    function step(at) {
      if(at<due-.7)return;
      render(at,false);
      const period=cadence();
      due=(due && at-due<period?due:at)+period;
    }
    function schedule() {
      if(noRAF)return;
      // On high-refresh displays, sleep through the early part of an idle
      // frame. Keep the final refresh synchronized with the compositor.
      const rest=idle?due-now()-20:0;
      if(rest>5){
        wake=env.setTimeout(()=>{wake=0;if(running)schedule();},rest);
        return;
      }
      try {raf=env.requestAnimationFrame(tick);}
      catch {noRAF=true;}
    }
    function tick(){
      raf=0;
      if(!running)return;
      callback=now();
      try {step(callback);schedule();} catch {stop();fail();}
    }
    // Only take over if Chromium stops delivering animation callbacks.
    function watch(){
      timer=0;
      if(!running)return;
      const at=now(),remaining=noRAF?0:silence-(at-callback);
      if(remaining<=0)try {step(at);} catch {stop();fail();return;}
      timer=env.setTimeout(watch,remaining>0?remaining:Math.max(4,due-now()));
    }
    function stop(){
      running=false;
      if(raf)env.cancelAnimationFrame(raf);
      if(timer)env.clearTimeout(timer);
      if(wake)env.clearTimeout(wake);
      raf=timer=wake=last=due=0;
    }
    function configure(next,play,quiet){
      if(idle!==quiet){
        idle=quiet;
        if(last)due=last+cadence();
        if(wake && !idle && play){
          env.clearTimeout(wake);
          wake=0;
          schedule();
        }
      }
      if(next){
        box=next;
        render(now(),true);
        if(!play)last=0;
      }
      if(play===running)return;
      if(!play){stop();return;}
      running=true;
      last=0;due=0;callback=now();
      schedule();
      timer=env.setTimeout(watch,noRAF?0:silence);
    }
    return {configure,ready:draw.ready,dispose(){stop();draw.dispose();}};
  }

  function winterWorker(create) {
    'use strict';
    let player;
    const failed=()=>self.postMessage({type:'error'});
    self.onmessage=({data})=>{
      try {
        if(data.type==='init'){
          // Temporary sprite surfaces use the same 2D canvas API. The rig
          // writes its cropped width here and the page applies it at resize.
          const sprites={createElement(tag){
            if(tag!=='canvas')throw Error('winter-sprite');
            return new OffscreenCanvas(1,1);
          }};
          data.figure.style={};
          player=create(self,sprites,data.image,data.film,data.figure,
            event=>self.postMessage(event),failed);
        }
        player.configure(data.box,data.play,data.idle);
      }catch{failed();}
    };
  }
  let settings=options,disposed=false,suspended=false,pageAway=false,box=null;
  let film=null,figure=null,player=null,worker=null,workerURL=null,initTimer=0;
  let running=false,painted=false,workerBlocked=false,failed=false;
  let progressAt=0,resumedAt=0,late=false,initializing=null,settle=null;
  const stallMs=2400,idleMs=15000;
  let idle=false,idleTimer=0,lastInput=0;
  // Input never crosses the worker boundary. Send only a rate change, not
  // a message or a new timer for every mouse move or key repeat.
  function sendState(size){
    if(player)player.configure(size,running,idle);
    else if(worker && film)worker.postMessage({type:'update',box:size,play:running,idle});
  }
  function checkIdle(){
    idleTimer=0;
    if(!running || disposed)return;
    const left=idleMs-(view.performance.now()-lastInput);
    if(left>0){idleTimer=view.setTimeout(checkIdle,Math.ceil(left));return;}
    idle=true;
    sendState(null);
  }
  function activity(){
    if(!running || disposed)return;
    lastInput=view.performance.now();
    if(idle){idle=false;sendState(null);}
    if(!idleTimer)idleTimer=view.setTimeout(checkIdle,idleMs);
  }
  function setRunning(play){
    running=play;
    if(play){activity();return;}
    if(idleTimer)view.clearTimeout(idleTimer);
    idleTimer=0;idle=false;
  }
  const motionReduced=()=>reduced.matches && !settings.explicitMotion;
  const dynamic=()=>settings.motion && !motionReduced();
  const visible=()=>!pageAway && !suspended && !doc.hidden && stage.isConnected &&
    !!box && stage.clientWidth>0 && stage.clientHeight>0;
  function endInit(){
    if(initTimer)view.clearTimeout(initTimer);
    if(workerURL)view.URL.revokeObjectURL(workerURL);
    initTimer=0;workerURL=null;
    settle?.();settle=initializing=null;
  }
  function release(){
    endInit();
    if(worker)worker.terminate();
    worker=null;
    if(player)player.dispose();
    player=null;
    figure?.remove();film?.remove();
    film=figure=null;
    setRunning(false);
    painted=late=false;
    progressAt=resumedAt=0;
  }
  function canvases(){
    film=doc.createElement('canvas');
    film.style.cssText='position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
    figure=doc.createElement('canvas');
    figure.style.cssText='position:absolute;top:0;right:0;height:100%;max-width:none;display:block;pointer-events:none';
  }
  function markPlaying(){
    if(painted)film.dataset.playing=figure.dataset.playing=String(running);
  }
  function report(event){
    if(event.type==='layout'){
      figure.style.width=event.width;
      if(painted)return;
      endInit();
      figure.dataset.winterWind='3d';
      figure.dataset.breathAmplitude=String(event.breath);
      film.dataset.winterRoad='snow';
      figure.dataset.renderer=film.dataset.renderer=worker?'worker':'main';
      // Keep the decoded plate visible while the worker builds its meshes.
      plate.append(figure,film);
      painted=true;
      markPlaying();
    }else if(event.type==='pulse' && running){
      progressAt=view.performance.now();
      late=false;
    }
  }
  function lost(){
    release();
    failed=true;
  }
  function startMain(){
    canvases();
    setRunning(visible());
    resumedAt=view.performance.now();
    try{
      player=createPlayer(view,doc,image,film,figure,report,lost);
      player.configure(box,running,idle);
    }catch(err){lost();throw err;}
  }
  function fallback(instance){
    if(worker!==instance || disposed)return;
    workerBlocked=true;
    release();
    if(dynamic()){
      // A transferred HTML canvas cannot be reused for a normal context.
      // A fresh pair renders the same scene if this client lacks worker GL.
      try{startMain();}catch{/* The host will retain the original plate. */}
    }
  }
  function startWorker(){
    if(workerBlocked || !view.Worker || !view.OffscreenCanvas || !view.createImageBitmap ||
       !view.HTMLCanvasElement.prototype.transferControlToOffscreen)return false;
    try{
      const source='('+winterWorker.toString()+')('+createPlayer.toString()+');';
      workerURL=view.URL.createObjectURL(new view.Blob([source],{type:'text/javascript'}));
      const instance=worker=new view.Worker(workerURL,{name:'StarryLibrary.Winter'});
      instance.onerror=e=>{e.preventDefault();fallback(instance);};
      instance.onmessageerror=()=>fallback(instance);
      instance.onmessage=({data})=>{
        if(instance!==worker || disposed)return;
        if(data.type==='error')fallback(instance);
        else report(data);
      };
      setRunning(visible());
      resumedAt=view.performance.now();
      initializing=new Promise(resolve=>{settle=resolve;});
      initTimer=view.setTimeout(()=>fallback(instance),6000);
      view.createImageBitmap(image).then(bitmap=>{
        if(instance!==worker || disposed){bitmap.close();return;}
        try{
          canvases();
          const snow=film.transferControlToOffscreen(),wind=figure.transferControlToOffscreen();
          instance.postMessage({type:'init',image:bitmap,film:snow,figure:wind,box,play:running,idle},
            [bitmap,snow,wind]);
        }catch{bitmap.close();fallback(instance);}
      },()=>fallback(instance));
      return true;
    }catch{
      workerBlocked=true;
      release();
      return false;
    }
  }
  function playback(redraw=false){
    if(disposed)return;
    if(!dynamic()){release();failed=false;return;}
    if(!box || failed)return;
    if(!player && !worker){
      if(!startWorker())startMain();
      return;
    }
    const play=visible();
    if(running===play && !redraw)return;
    if(running!==play){
      setRunning(play);progressAt=0;late=false;
      resumedAt=view.performance.now();
      markPlaying();
    }
    sendState(redraw?box:null);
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
  const resume=()=>{suspended=false;layout();activity();};
  const hide=()=>{pageAway=true;playback();};
  const show=()=>{pageAway=false;resume();};
  function reconcile(){
    if(disposed)return;
    if(doc.hasFocus())suspended=false;
    playback();
    if(!running || !painted)return;
    // A busy UI can delay delivery of a healthy worker's heartbeat. Allow
    // the queue to drain before deciding to fall back on a second check.
    if(view.performance.now()-(progressAt||resumedAt)<=stallMs)return;
    if(worker){
      if(late)fallback(worker);
      else late=true;
    }else if(player){
      player.configure(null,false,idle);
      player.configure(null,true,idle);
      progressAt=0;resumedAt=view.performance.now();
    }
  }
  function ready(){
    if(disposed || !scene.isConnected)return false;
    if(!dynamic())return true;
    reconcile();
    if(worker && !painted)return true; // original 4K plate until first completed draw
    return !failed && painted && film?.isConnected && figure?.isConnected &&
      (worker!==null || player?.ready()===true);
  }
  const events=[[view,'blur',suspend],[view,'focus',resume],[view,'pagehide',hide],[view,'resize',layout],
    [view,'pageshow',show],[doc,'visibilitychange',reconcile],[reduced,'change',reconcile]];
  const inputs=['pointermove','pointerdown','wheel','keydown','input','touchstart'];
  const observer=new view.ResizeObserver(layout);
  function dispose(){
    if(disposed)return;
    disposed=true;
    observer.disconnect();
    for(const [target,event,fn] of events)target.removeEventListener(event,fn);
    for(const event of inputs)view.removeEventListener(event,activity,true);
    release();
    scene.remove();
  }
  try {
    layout();
    observer.observe(stage);
    for(const [target,event,fn] of events)target.addEventListener(event,fn);
    for(const event of inputs)view.addEventListener(event,activity,{capture:true,passive:true});
  } catch(e) {dispose();throw e;}
  return {
    ready,settled:()=>initializing,
    playing:()=>running && progressAt>0 && view.performance.now()-progressAt<=stallMs,
    paused:reason=>{
      switch(reason){
        case 'hidden':return pageAway || doc.hidden || !stage.clientWidth || !stage.clientHeight;
        case 'blur':return suspended;
        case 'reduced-motion':return motionReduced();
        default:return false;
      }
    },
    update(next){settings=next;layout();},
    dispose
  };
})
