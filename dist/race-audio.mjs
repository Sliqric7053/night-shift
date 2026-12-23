// Night Shift · original procedural Foley and a rider-played D minor pentatonic score.
// No context, timers, audio buffers, subscriptions or device access at module import.
const clamp=(v,l=0,h=1)=>Math.min(h,Math.max(l,Number.isFinite(v)?v:0));
const ratio=semitones=>2**(semitones/12);
const wheelbase=1.09; // metres between the two short contacts with a pavement joint

// Ride r1 uses signed radians (+right) and a speed-dependent maximum lean.
// Keep v1's lateral-velocity mapping for runs without a bank field.
export function normalizedBank(s,maxSpeed=45){
  if(!Number.isFinite(s.bank))return clamp(s.vx/6.8,-1,1);
  const limit=.27+.23*clamp(s.speed/maxSpeed);
  return clamp(s.bank/limit,-1,1);
}

// Keep motion tied to the simulation. The optional bank override is signed, normalized.
export function rideParams(s,brake=false,bank){
  const speed=clamp(s.speed,0,48), v=speed/42;
  const lean=clamp(bank??normalizedBank(s),-1,1), turn=Math.abs(lean);
  const push=brake?0:clamp(s.boostLeft*3.5);
  const surface=1+.14*Math.sin(s.d*.57)+.08*Math.sin(s.d*1.73);
  // The tire regains its normal tone as the measured load settles. A close
  // pass, braking alone, or a core without rider telemetry leaves it untouched.
  const pass=s.lastPass;
  const load=pass?.lost>0&&pass.clearance<0
    ? clamp(s.rider?.impact)*clamp((pass.before-speed)/pass.lost) : 0;
  return {
    speed, lean, push,
    rollRate:Math.max(.18,speed/25),
    rollGain:(.144+.234*v)*surface*(1+.25*turn),
    bodyHz:(98+86*v+32*turn)*(1-.22*load),
    treadHz:(315+speed*13)*(1-.49*load),
    hubGain:(.102+.068*v)*(1-.43*push)*(brake?1.07:1),
    airGain:(.008+.061*v*v+.009*push)*(1+.12*Math.sin(s.d*.21)+.16*Math.sin(s.d*.35)),
    airHz:232+638*v+123*push,
    rubGain:(.004+.052*turn+.099*Number(brake))*Math.sqrt(v),
    rubHz:(brake?680:1200)+(brake?1750:1200)*v
  };
}

// A single, mono-compatible generated sample bank, built only after explicit opt-in.
// The loops are source material for speed-dependent filters, not a pre-mixed backing track.
function instruments(ctx){
  const hz=24000, tau=2*Math.PI;
  let seed=0x5da7e;
  function noise(){
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
    return (seed>>>0)/2147483648-1;
  }
  function buffer(seconds,sample,channels=1){
    const b=ctx.createBuffer(channels,Math.round(hz*seconds),hz);
    for(let c=0;c<channels;c++){
      const data=b.getChannelData(c);
      for(let i=0;i<data.length;i++)data[i]=sample(i/hz,i);
    }
    return b;
  }
  // Twenty-four turns of a 2.12 m wheel at the nominal 25 m/s. Slightly uneven
  // pawl attacks and missing teeth keep the coasting texture from becoming a motor tone.
  const teeth=18,rev=2.12/25;
  const hub=buffer(24*rev,()=>0), pawls=hub.getChannelData(0);
  for(let n=0;n<24*teeth;n++){
    const start=Math.floor((n+.22+.18*noise())*rev/teeth*hz);
    const amp=(.52+.20*noise())*(.81+.19*Math.sin(tau*n/teeth))*(n%3===0?1.52:.86);
    const pitch=1850+510*noise();
    for(let j=0;j<68;j++)pawls[start+j]=amp*(.36*noise()+.44*Math.sin(tau*pitch*j/hz)+.37*Math.sin(tau*923*j/hz))*Math.exp(-j/18);
  }
  const road=buffer(19*rev,t=>noise()*(.66+.23*Math.sin(tau*t/rev)+.21*Math.sin(tau*t*5/(19*rev))));
  const air=buffer(2.61,noise,2);
  // A soft mallet with short, slightly inharmonic metal partials above the fundamental.
  const bell=buffer(.91,t=>{
    const a=tau*293.665*t;
    return (1-Math.exp(-860*t))*(
      .64*Math.sin(a)*Math.exp(-7.8*t)+.19*Math.sin(2.006*a)*Math.exp(-13*t)
      +.10*Math.sin(3.017*a)*Math.exp(-22*t)+.08*Math.sin(4.19*a)*Math.exp(-41*t)
    );
  });
  const kick=buffer(.33,t=>(1-Math.exp(-1200*t))*(
    Math.sin(tau*(64*t+1.93*(1-Math.exp(-49*t))))*.8*Math.exp(-19*t)
    +Math.sin(tau*197*t)*.26*Math.exp(-41*t)+noise()*.18*Math.exp(-154*t)
  ));
  const click=buffer(.076,t=>(.53*noise()+.39*Math.sin(tau*965*t)+.14*Math.sin(tau*2160*t))*Math.exp(-111*t));
  // Brake rotor sings very briefly under pressure. The boost bloom is pitched
  // separately from the freehub so only successful boosts have a musical bass tail.
  const rotor=buffer(.26,t=>(1-Math.exp(-90*t))*Math.exp(-14*t)*(
    Math.sin(tau*(1200*t+8*(1-Math.exp(-40*t)))+.8*Math.sin(138*t))*.62+
    Math.sin(tau*(611*t+4*(1-Math.exp(-46*t))))*.38
  ));
  const bloom=buffer(.78,t=>{
    const a=tau*(146.833*t-6.12*(1-Math.exp(-12*t)));
    return (1-Math.exp(-33*t))*Math.exp(-5.3*t)*(.81*Math.sin(a)+.21*Math.sin(2.003*a));
  });
  return {hub,road,air,bell,kick,click,rotor,bloom};
}

function target(param,value,t,lag=.037) {
  param.setTargetAtTime(value,t,lag);
}

function panner(ctx,dest,pan=0){
  if(!ctx.createStereoPanner)return null;
  const p=ctx.createStereoPanner();p.pan.value=pan;p.connect(dest);return p;
}

function mixer(ctx){
  const bank=instruments(ctx);
  // Soft ceiling bounds even overlapping rewards without compressor lookahead.
  const ceiling=ctx.createWaveShaper();
  ceiling.curve=Float32Array.from({length:1025},(_,i)=>.85*Math.tanh((i/512-1)*1.32));
  ceiling.connect(ctx.destination);
  let group,loops,phase,readyGain,braking=false,lastUpdate=-1;
  function layer(sample,type,hz,q,offset,when){
    const src=ctx.createBufferSource(), filter=ctx.createBiquadFilter(), level=ctx.createGain();
    src.buffer=bank[sample];src.loop=true;
    filter.type=type;filter.frequency.value=hz;filter.Q.value=q;
    level.gain.value=0;
    const pan=panner(ctx,group);
    src.connect(filter);filter.connect(level);level.connect(pan||group);
    src.start(when,offset);
    return {src,filter,level,pan};
  }
  function fade(t){
    if(!group)return;
    target(group.gain,0,t,.004);
    group.gain.setValueAtTime(0,t+.028);
    if(loops)for(const l of Object.values(loops))l.src.stop(t+.03);
    loops=group=readyGain=null;
  }
  function mode(name,t){
    if(phase===name)return;
    phase=name;fade(t);
    if(!['countdown','running','finished'].includes(name))return;
    group=ctx.createGain();group.connect(ceiling);
    if(name==='running'){
      loops={
        body:layer('road','bandpass',150,1.34,0,t),
        tread:layer('road','bandpass',690,1.43,.79,t),
        hub:layer('hub','highpass',490,.2,0,t),
        air:layer('air','bandpass',740,.81,.4,t),
        rub:layer('road','bandpass',1850,1.72,.32,t)
      };
      lastUpdate=-1;braking=false;
    }
  }
  function set({src,filter,level,pan},t,rate,gain,freq,side,lag=.037){
    target(src.playbackRate,rate,t,lag);
    target(level.gain,gain,t,lag);
    if(freq)target(filter.frequency,freq,t,lag);
    if(pan)target(pan.pan,side,t,lag);
  }
  function ride(s,brake,bankOverride,t){
    // Avoid re-scheduling filters on every high-refresh frame. Cues always bypass this cap.
    if(t-lastUpdate<1/60-.0001&&braking===brake)return;
    braking=brake;lastUpdate=t;
    const r=rideParams(s,brake,bankOverride);
    const {rollRate:rate,lean,rollGain:roll,speed}=r;
    set(loops.body,t,rate,roll,r.bodyHz,lean*.32);
    set(loops.tread,t,rate,roll*.191,r.treadHz,lean*.49);
    set(loops.hub,t,rate,r.hubGain,0,lean*.25-.08);
    set(loops.air,t,.84+speed*.006,r.airGain,r.airHz,-lean*.19,.067);
    set(loops.rub,t,.58+.48*rate,r.rubGain,r.rubHz,lean*.62,.018);
  }
  function hit(name,t,gain,rate=1,pan=0){
    const src=ctx.createBufferSource(),level=ctx.createGain();
    src.buffer=bank[name];src.playbackRate.value=rate;level.gain.value=gain;
    src.connect(level);level.connect(pan?panner(ctx,group,pan)||group:group);
    src.start(t);
    return level.gain;
  }
  function sweep(t,amp,from,to,length,side=0){
    const air=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),level=ctx.createGain();
    air.buffer=bank.air;
    filter.type='bandpass';filter.Q.value=1.65;
    filter.frequency.setValueAtTime(from,t);filter.frequency.exponentialRampToValueAtTime(to,t+length);
    level.gain.setValueAtTime(0,t);level.gain.linearRampToValueAtTime(amp,t+length*.18);
    level.gain.exponentialRampToValueAtTime(.0001,t+length);
    air.connect(filter);filter.connect(level);level.connect(panner(ctx,group,side)||group);
    air.start(t,.73);air.stop(t+length+.002);
  }
  function cue(kind,s,t,pan=0){
    if(!group)return;
    // An immediate score damps the ready note without moving either onset.
    if(readyGain&&['good','perfect','express','bump','miss'].includes(kind)){
      target(readyGain,0,t,.003);readyGain=null;
    }
    const note=(semi,delay,amp,side=0)=>hit('bell',t+delay,amp,ratio(semi),side);
    switch(kind){
      case 'count': note(-5,0,.117);hit('click',t,.08,.91);break;
      case 'go': hit('kick',t,.19);note(0,0,.195);note(7,.077,.133,.16);break;
      case 'joint': {
        const amp=.063+.018*Math.sin(Math.floor(s.d/28)*3.9);
        hit('kick',t,amp,1.54,pan);
        const rear=t+wheelbase/Math.max(7,s.speed);
        hit('kick',rear,amp*.78,1.33,-pan);
        hit('click',rear+.004,.036,.69,-pan);
        break;
      }
      case 'brake':
        hit('click',t,.13,.76,-.22);
        hit('rotor',t,.044,.74+.012*s.speed,-.21);
        sweep(t,.115,2110,590,.26,-.12);
        break;
      case 'ready':
        readyGain=hit('bell',t,.113,ratio(7),pan);
        target(readyGain,0,t+.026,.009);
        readyGain.setValueAtTime(0,t+.074);
        break;
      case 'miss':sweep(t,.113,1470,341,.19,pan);break;
      case 'bump': {
        const p=s.lastPass, force=p?.lost==null?1:.28+.72*clamp(p.lost/22);
        const depth=p?clamp(-p.clearance/.95):1;
        if(p?.kind==='graze'){
          // One dry lateral scuff, with no second heavy impact or pitched alert.
          hit('click',t,.143*force,1.44-.53*depth,pan);
          hit('kick',t,.045*force,1.51);
          sweep(t,.154*force,3320,970,.09+.046*force,pan);
          hit('click',t+.026,.073*force,1.09,pan);
        }else{
          hit('kick',t,.201*force,.95-.16*depth);hit('click',t,.143*force,.52,pan);
          hit('click',t+.043,.105*force,.76,-pan);hit('kick',t+.067,.075*force,1.54);
          sweep(t,.154*force,1240,210,.235,pan);
        }
        break;
      }
      case 'good':
      case 'perfect':
      case 'express':{
        const express=kind==='express', bright=kind!=='good';
        const root=[0,3,5,7,5,3,-2,0][Math.max(0,s.combo-1)%8];
        hit('kick',t,bright?.192:.134,bright?1:.86);
        hit('bloom',t,bright?.108:.062,ratio(root));
        const fifth=root===7?5:7;
        note(root,0,.209,pan*.47);note(root+fifth,.089,.177,-.24);
        if(bright)note(root+12,.178,.161,.27);
        if(express){note(root+12+fifth,.267,.153,-.31);note(root+12,.445,.087,.4)}
        sweep(t,express?.181:.138,176,express?3050:1900,bright?.53:.36,pan*.3);
        break;
      }
      case 'finish':
        hit('kick',t,.154,.92);
        for(const [i,n] of [0,7,12,15,19,24].entries())note(n,i*.09,.207-i*.018,i%2?.24:-.24);
        note(0,.448,.118);break;
    }
  }
  return {mode,ride,cue,now:()=>ctx.currentTime,stop(t=ctx.currentTime){phase=null;fade(t)}};
}

// The same event driver runs in the game and in OfflineAudioContext tests.
// A frame observes counters after all physics substeps, never parses translated HUD strings.
export function createRaceScore({lanes,nextGate,gateCue,notify=()=>{}}){
  // Only v1 needs local window rules. A null cue from the ride core is final.
  const scoringCue=gateCue??(s=>{
    const gate=nextGate(s);
    if(!gate)return null;
    const gap=gate.d-s.d;
    return {lane:gate.lane,ready:gap<=14&&gap>=-3&&Math.abs(lanes[gate.lane]-s.x)<=1.1};
  });
  let mix,previous,lastCount,perfect,good,express,bumps,missed,block,braking;
  let signalled=-1,gateSide=0,lastPassT;
  function reset(keepGate=false){
    previous=undefined;gateSide=0;
    if(!keepGate)signalled=-1;
  }
  function frame(s,mode,{brake=false,count=0,bank}={},at=mix?.now()??0){
    mix?.mode(mode,at);
    function fire(kind,pan=0,when=at){
      mix?.cue(kind,s,when,pan);
      notify(kind,when,pan);
    }
    const number=Math.ceil(count);
    if(mode==='countdown'&&(previous!==mode||number!==lastCount))fire('count');
    if(mode==='finished'&&previous==='running')fire('finish');
    if(mode==='running'){
      bank??=normalizedBank(s);
      const side=clamp(bank,-1,1)*.31;
      const segment=Math.floor(s.d/28);
      mix?.ride(s,brake,bank,at);
      if(previous==='countdown')fire('go');
      if(previous==='running'){
        if(s.collisions>bumps){
          const p=s.lastPass;
          if(p===undefined)fire('bump',side||.22); // Legacy core.
          else if(p&&p.t!==lastPassT&&p.clearance<0&&(p.kind==='graze'||p.kind==='hit')){
            // The obstacle is on the opposite side of the rider. Center a head-on hit.
            // Offline schedules can honor the swept crossing. Live audio starts now.
            const pan=-p.side*.6*clamp(1+p.clearance/.95);
            fire('bump',pan,Math.max(mix?.now()??0,at-clamp(s.elapsed-p.t,0,.12)));
          }
        }else if(s.express>express)fire('express',gateSide);
        else if(s.perfect>perfect)fire('perfect',gateSide);
        else if(s.good>good)fire('good',gateSide);
        else if(s.missed>missed)fire('miss',gateSide);
        if(brake&&!braking)fire('brake');
        if(segment>block)fire('joint',side);
      }
      const cue=scoringCue(s);
      if(cue){
        // Split markers share an index. Pan to the scoring lane, never the hazard hint.
        gateSide=clamp(lanes[cue.lane]/6,-.6,.6);
        if(cue.ready&&s.gateIndex!==signalled){
          signalled=s.gateIndex;fire('ready',gateSide);
        }
      }
      block=segment;braking=brake;
    }else if(mode!=='paused')signalled=-1;
    previous=mode;lastCount=number;lastPassT=s.lastPass?.t;
    perfect=s.perfect;good=s.good;express=s.express;bumps=s.collisions;missed=s.missed;
  }
  return {
    frame,
    connect(ctx){mix=mixer(ctx)},
    disconnect(){mix?.stop();mix=null},
    reset
  };
}

const patterns={go:9,good:9,perfect:[10,29,9],express:[12,27,19],bump:23,brake:5,finish:[10,44,12]};
export function createRaceAudio({button,lanes,nextGate,gateCue,hapticAnchors=[]}){
  let ctx=null,haptics=false,lastBuzz=-1;
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  const toggles=[];
  const score=createRaceScore({lanes,nextGate,gateCue,notify(kind){
    if(!haptics||!patterns[kind]||motion.matches||document.hidden)return;
    const now=performance.now();
    if(now-lastBuzz<110&&kind==='brake')return;
    try{navigator.vibrate(patterns[kind]);lastBuzz=now}catch{/* Vibration is best effort. */}
  }});
  function stopBuzz(){
    if(haptics&&lastBuzz>=0){
      try{navigator.vibrate(0)}catch{}
      lastBuzz=-1;
    }
  }
  // A context can exist indefinitely without ever producing audio on iOS.
  // Keep the touch target in place. The HUD hides button text on small screens.
  let state='off',timer,session,modeNow='menu',lastTime=0,lastChange=0;
  const status=document.createElement('span');
  status.id='sound-status';status.setAttribute('role','status');status.setAttribute('aria-atomic','true');
  button.after(status);
  const labels={off:'Enable sound',starting:'Cancel sound startup',on:'Disable sound',
    interrupted:'Resume sound',retry:'Retry sound',unavailable:'Sound unavailable in this browser'};
  function paint(next=state){
    state=next;
    const on=state==='on',help=state==='interrupted'||state==='retry';
    button.dataset.sound=state;
    button.setAttribute('aria-pressed',String(on));
    button.setAttribute('aria-label',labels[state]);
    button.textContent=on?'SOUND ON':help?'RETRY SOUND':'SOUND OFF';
    const prompt=help?'Tap speaker to retry':state==='unavailable'?'Sound unavailable':'';
    status.className=prompt?'':'sr-only';
    status.style.cssText=prompt?'position:absolute;top:calc(100% + 2px);right:0;pointer-events:none;white-space:nowrap;padding:2px 5px;background:var(--ink);color:var(--amber);border-radius:3px;font:700 11px/1 var(--type)':'';
    status.textContent=prompt||(on?'Sound on':state==='starting'?'Starting sound':'Sound off');
    for(const b of toggles){
      b.setAttribute('aria-pressed',String(haptics));
      b.textContent=haptics?'HAPTICS ON':'HAPTICS OFF';
      b.hidden=motion.matches;
    }
  }
  function release(next){
    clearTimeout(timer);
    const old=ctx;ctx=null;
    if(old)old.onstatechange=null;
    try{score.disconnect()}catch{}
    if(!haptics)score.reset(true);
    if(old){
      const close=()=>{try{old.close().catch(()=>{})}catch{}};
      if(next==='off'&&state==='on'&&modeNow!=='menu')setTimeout(close,45);else close();
    }
    try{
      if(session&&session.api.type==='playback')session.api.type=session.prior;
    }catch{}
    session=null;
    paint(next);
  }
  function enable(confirm=false){
    const Context=window.AudioContext||window.webkitAudioContext;
    if(!Context){paint('unavailable');return}
    // On supporting WebKit, route explicitly requested sound as media. Leave
    // capture sessions alone and restore the page's prior policy on release.
    try{
      const api=navigator.audioSession,prior=api?.type;
      if(prior==='auto'||prior==='ambient'){api.type='playback';session={api,prior}}
    }catch{}
    try{
      const active=ctx=new Context({latencyHint:'interactive'});
      const epoch=active.currentTime,deadline=performance.now()+1500;
      paint('starting');
      function check(){
        if(ctx!==active)return;
        clearTimeout(timer);
        if(state==='on'){
          if(active.state!=='running')release('interrupted');
          return;
        }
        if(active.state==='running'&&active.currentTime>epoch){
          try{score.connect(active)}catch{release('retry');return}
          lastChange=performance.now();lastTime=active.currentTime;
          paint('on');
        }else if(active.state==='closed'||performance.now()>=deadline)release('retry');
        else timer=setTimeout(check,40);
      }
      active.onstatechange=check;
      // Both operations stay in the activation handler. A blocked resume()
      // may never settle. Never queue race events on a frozen audio clock.
      if(active.state!=='running')active.resume().catch(()=>{if(ctx===active&&state==='starting')release('retry')});
      const src=active.createBufferSource(),hz=active.sampleRate;
      const ping=confirm&&modeNow==='menu';
      src.buffer=active.createBuffer(1,ping?Math.ceil(.075*hz):1,hz);
      if(ping){
        const data=src.buffer.getChannelData(0);
        for(let i=0;i<data.length;i++)data[i]=.035*Math.sin(2*Math.PI*523*i/hz)*Math.sin(Math.PI*i/data.length)**2;
      }
      src.connect(active.destination);src.start();
      check();
    }catch{release('retry')}
  }
  function wake(){
    // Called by the existing Start and Resume actions, never by a frame,
    // orientation change or page restore. A fresh context avoids stale cues.
    if(document.hidden||!navigator.userActivation?.isActive)return;
    if(state==='on'&&ctx.state!=='running')release('interrupted');
    if(state==='interrupted')enable();
  }
  button.addEventListener('click',event=>{
    if(!event.isTrusted||document.hidden)return;
    if(state==='on'&&ctx.state!=='running')release('interrupted');
    if(ctx)release('off');else enable(true);
  });
  function background(){
    stopBuzz();
    if(ctx)release(state==='on'?'interrupted':'retry');
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)background()});
  window.addEventListener('pagehide',background);
  if(typeof navigator.vibrate==='function'&&window.matchMedia('(any-pointer: coarse)').matches){
    for(const anchor of hapticAnchors.filter(Boolean)){
      const b=document.createElement('button');
      b.type='button';b.className='icon-button';b.style.marginTop='9px';
      b.addEventListener('click',event=>{
        if(!event.isTrusted||motion.matches)return;
        stopBuzz();haptics=!haptics;
        if(!ctx)score.reset(true);
        paint();
      });
      anchor.after(b);toggles.push(b);
    }
    motion.addEventListener?.('change',()=>{
      if(motion.matches){stopBuzz();haptics=false}
      paint();
    });
  }
  paint();
  function frame(s,mode,options){
    modeNow=mode;
    if(state==='on'){
      if(ctx.state!=='running')release('interrupted');
      else if(mode==='running'||mode==='countdown'){
        const t=ctx.currentTime;
        if(t!==lastTime){lastTime=t;lastChange=performance.now()}
        else if(performance.now()-lastChange>1500)release('retry');
      }
    }
    if(state!=='on'&&!haptics){
      if(mode==='menu'||mode==='countdown')score.reset();
      return;
    }
    if(document.hidden)mode='paused';
    if(mode==='paused'||mode==='menu'||mode==='countdown')stopBuzz();
    try{score.frame(s,mode,options)}catch{release('retry')}
  }
  return {frame,wake};
}
