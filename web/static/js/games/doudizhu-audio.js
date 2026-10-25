(function(root){
  'use strict';
  root.DDZAudio=function(settings){
    let context=null,musicBus=null,effectsBus=null,clock=null,next=0,step=0,active=false,unlocked=false,destroyed=false;
    let music=settings.music===true,sound=settings.sound===true;
    const voices=new Map(), beat=60/94/2;
    const chords=[[48,55,60,64],[45,52,57,60],[50,57,62,65],[43,50,55,59],[48,55,59,64],[45,52,57,64],[53,60,65,69],[43,50,55,62]];
    const melody=[76,0,79,76,74,72,0,67, 69,72,76,0,74,72,69,0, 74,0,77,74,72,69,0,65, 67,71,74,0,76,74,71,0, 76,79,83,0,79,76,74,0, 76,0,72,69,0,72,76,79, 81,79,77,0,76,74,72,69, 74,71,67,0,71,74,0,0];
    function tone(note,time,duration,volume,bus,type='sine',slide){
      if(!context||context.state!=='running'||voices.size>48)return;
      const osc=context.createOscillator(),gain=context.createGain(),freq=440*Math.pow(2,(note-69)/12);
      osc.type=type;osc.frequency.setValueAtTime(freq,time);if(slide)osc.frequency.exponentialRampToValueAtTime(freq*slide,time+duration);
      gain.gain.setValueAtTime(0,time);gain.gain.linearRampToValueAtTime(volume,time+.006);gain.gain.exponentialRampToValueAtTime(.0001,time+duration);
      osc.connect(gain);gain.connect(bus);voices.set(osc,bus);
      osc.onended=()=>{voices.delete(osc);osc.disconnect();gain.disconnect();};osc.start(time);osc.stop(time+duration+.015);
    }
    function quiet(bus){
      for(const [voice,owner] of voices)if(!bus||owner===bus){try{voice.stop();}catch(_){}voices.delete(voice);}
    }
    function tick(){
      if(!context||context.state!=='running'||!active||!music||document.hidden)return;
      if(next<context.currentTime)next=context.currentTime+.04;
      while(next<context.currentTime+.18){
        const chord=chords[Math.floor(step/8)%chords.length],m=melody[step%melody.length];
        if(step%4===0)tone(chord[0]-12,next,.4,.18,musicBus,'triangle');
        if(step%2===1)for(const n of chord.slice(1))tone(n,next,.24,.045,musicBus,'triangle');
        if(m)tone(m,next,.23,.12,musicBus);
        if(step%2===0)tone(92,next,.028,.024,musicBus,'triangle',.6);
        step=(step+1)%64;next+=beat;
      }
    }
    function sync(){
      clearInterval(clock);clock=null;
      if(!context)return;
      const t=context.currentTime;
      musicBus.gain.cancelScheduledValues(0);musicBus.gain.value=active && music && !document.hidden ? .21 : 0;
      effectsBus.gain.cancelScheduledValues(0);effectsBus.gain.value=sound && !document.hidden ? .32 : 0;
      if(active&&music&&!document.hidden&&context.state==='running'){next=t+.05;tick();clock=setInterval(tick,100);}
    }
    function unlock(){
      if(destroyed||(!music&&!sound))return;
      try{
        if(!context){const C=root.AudioContext||root.webkitAudioContext;if(!C)return;context=new C();musicBus=context.createGain();effectsBus=context.createGain();musicBus.connect(context.destination);effectsBus.connect(context.destination);context.onstatechange=sync;}
        unlocked=true;
        if(context.state!=='running')context.resume().then(sync).catch(()=>{});else if(!clock)sync();
      }catch(_){context=null;}
    }
    function effect(name){
      if(!sound||document.hidden||!context)return;
      if(context.state!=='running'){if(unlocked)context.resume().then(()=>{if(context.state==='running')effect(name);}).catch(()=>{});return;}
      const t=context.currentTime;
      if(name==='select'){tone(83,t,.045,.11,effectsBus);return;}
      if(name==='play'){tone(60,t,.055,.24,effectsBus,'triangle',.7);tone(79,t+.018,.06,.08,effectsBus);return;}
      if(name==='pass'){tone(57,t,.08,.09,effectsBus,'sine',.8);return;}
      if(name==='deal'){for(let i=0;i<7;i++)tone(70+i%3*3,t+i*.055,.04,.12,effectsBus,'triangle',.7);return;}
      if(name==='bomb'){tone(35,t,.48,.45,effectsBus,'triangle',.4);[60,67,72].forEach((n,i)=>tone(n,t+i*.06,.22,.18,effectsBus));return;}
      const notes={rocket:[67,72,79,84,91],win:[72,76,79,84],lose:[67,64,60],turn:[76,79],warn:[81,81]}[name]||[];
      notes.forEach((n,i)=>tone(n,t+i*.12,.26,name==='win'?.2:.13,effectsBus,'triangle'));
    }
    function visibility(){
      if(!context)return;
      if(document.hidden){quiet();sync();context.suspend().catch(()=>{});}
      else if(unlocked&&(music||sound))context.resume().then(sync).catch(()=>{});
    }
    document.addEventListener('visibilitychange',visibility);
    return {
      unlock,effect,
      active(value){active=value;if(!value)quiet(musicBus);sync();},
      set(key,value){if(key==='music'){music=value;if(!value)quiet(musicBus);}if(key==='sound'){sound=value;if(!value)quiet(effectsBus);}sync();},
      suspend(){quiet();clearInterval(clock);clock=null;if(context)context.suspend().catch(()=>{});},
      resume(){if(unlocked)unlock();},
      destroy(){destroyed=true;clearInterval(clock);document.removeEventListener('visibilitychange',visibility);if(context){context.onstatechange=null;context.close().catch(()=>{});}voices.clear();}
    };
  };
})(window);
