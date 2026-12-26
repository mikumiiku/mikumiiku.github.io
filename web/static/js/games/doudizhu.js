(function (M,E) {
  'use strict';
  const stage=M.stage('doudizhu'), save=M.savegame('doudizhu'), source=new URL(document.currentScript.src), version=source.search;
  const key=M.store.PREFIX+'doudizhu:main';
  const Match=window.DDZMatch;let run=Match.fresh();
  const icon=(name)=>`<span class="ti" aria-hidden="true" style="--icon:url(/static/vendor/bootstrap-icons/${name}.svg${version})"></span>`;
  document.body.classList.add('is-game','is-doudizhu'); stage.classList.add('dd-stage');
  const shell=stage.closest('.game-shell'), header=document.querySelector('.site-header'), actions=document.querySelector('.header-actions');
  const back=shell.querySelector('.back-link');back.classList.add('game-back','game-icon-button');back.innerHTML=icon('arrow-right');back.setAttribute('aria-label','全部游戏');back.title='全部游戏';
  header.insertBefore(back,actions);header.insertBefore(shell.querySelector('.game-title-row'),actions);
  document.getElementById('hud').hidden=true;shell.querySelector('.hint-line').hidden=true;
  stage.innerHTML=`<div class="dd-table-art" aria-hidden="true"><span>♠</span></div><div class="dd-event" id="dd-event" aria-hidden="true"></div><div class="dd-toolbar"><div class="dd-bottom" aria-label="底牌"></div><span class="dd-multiplier">×<b id="dd-multiple">1</b></span><button class="dd-icon" id="dd-settings" aria-label="规则与战绩" title="规则与战绩">${icon('gear')}</button></div>
    <div class="dd-opponents"><section class="dd-seat" id="dd-seat-2"></section><section class="dd-seat" id="dd-seat-1"></section></div>
    <div class="dd-center"><div class="dd-trick dd-trick-left" id="dd-trick-2"></div><div class="dd-center-label" id="dd-center-label"></div><div class="dd-trick dd-trick-right" id="dd-trick-1"></div></div>
    <div class="dd-my-trick dd-trick" id="dd-trick-0"></div>
    <div class="dd-control"><span id="dd-status" role="status" aria-live="polite"></span><div class="dd-buttons"><button id="dd-pass">不出</button><button class="dd-icon" id="dd-hint" aria-label="提示出牌" title="提示出牌">${icon('lightbulb')}</button><button class="dd-primary" id="dd-play">出牌 ${icon('arrow-right')}</button></div></div>
    <div class="dd-hand" id="dd-hand" role="group" aria-label="你的手牌"></div><div class="dd-self"><span id="dd-role"></span><span id="dd-total"></span></div>
    <div class="dd-start" id="dd-start"><div class="dd-start-art" aria-hidden="true"><span>♠<b>A</b></span><span>♥<b>2</b></span><span>♣<b>K</b></span></div><h2>斗地主</h2><div class="dd-levels" id="dd-start-levels" role="group" aria-label="电脑难度"></div><button class="dd-primary" id="dd-deal">开始游戏 ${icon('play')}</button></div>
    <dialog id="dd-dialog" class="dd-dialog" aria-labelledby="dd-dialog-title"><header><h2 id="dd-dialog-title">规则与战绩</h2><button class="dd-icon" id="dd-close" aria-label="关闭" title="关闭">${icon('x-lg')}</button></header><div id="dd-dialog-content"></div></dialog>
    <p class="dd-notice" id="dd-notice" role="alert" hidden></p>`;
  const $=id=>document.getElementById(id), names=['你','电脑右家','电脑左家'];
  document.querySelector('.dd-control').insertAdjacentHTML('beforeend','<div class="dd-buttons" id="dd-preparation" hidden></div>');
  document.querySelector('.dd-opponents').insertAdjacentHTML('afterend','<div class="dd-public-hands"><div id="dd-public-2" aria-label="电脑左家明牌"></div><div id="dd-public-1" aria-label="电脑右家明牌"></div></div>');
  $('dd-deal').insertAdjacentHTML('beforebegin','<p>3000 分 · 底分 100</p><button id="dd-open-deal">明牌开局 ×5</button>');
  $('dd-settings').title='设置';$('dd-settings').setAttribute('aria-label','设置');
  let data, state=null, selected=new Set(), worker=null, request=0, timer=null, busy=false, blocked=false, notice='', hints=[], hintIndex=0;
  try {data=save.load().data; if(data.session) {if(Match.valid(data.session,E)){run=data.session;state=run.round;} else {blocked=true;notice='对局存档无法读取，请导出备份后重新开始。';}}} catch (_) {blocked=true;notice='存档无法读取，请导出备份后重新开始。';}
  if(!data) data={best:{streak:0},stats:{games:0,wins:0,streak:0,points:0},settings:{level:'normal',music:true,sound:true},session:null};
  if(!data.best || !data.stats || !data.settings || ['games','wins','streak','points'].some(k=>!Number.isFinite(data.stats[k])) || !Number.isFinite(data.best.streak) || !['easy','normal','hard'].includes(data.settings.level)) {
    blocked=true;notice='存档无法读取，请导出备份后开始新局。';state=null;
    data={best:{streak:0},stats:{games:0,wins:0,streak:0,points:0},settings:{level:'normal',music:true,sound:true},session:null};
  }
  let raw=null;
  try {raw=localStorage.getItem(key);if(raw && (!JSON.parse(raw).d || JSON.parse(raw).v>4)) {blocked=true;notice='存档来自更新版本，请导出备份后开始新局。';}} catch (_) {blocked=true;notice='存档无法读取，请导出备份后开始新局。';}
  const audio=new window.DDZAudio(data.settings);
  const unlockAudio=()=>audio.unlock();
  stage.addEventListener('pointerdown',unlockAudio,{passive:true});
  stage.addEventListener('keydown',unlockAudio);
  function accent(kind,text) {
    const event=$('dd-event');event.textContent=text;event.dataset.kind=kind;
    event.classList.remove('show');void event.offsetWidth;event.classList.add('show');
  }
  function persist() {
    if(blocked) return;
    try {
      if(localStorage.getItem(key)!==raw) {conflict();return;}
      run.round=state;data.session=run;
      if(!save.save(data)) notice='进度未能保存，请检查浏览器存储空间。';
      raw=localStorage.getItem(key);
    } catch (_) {notice='进度未能保存，请检查浏览器存储空间。';}
    showNotice();
  }
  function showNotice() {$('dd-notice').hidden=!notice;$('dd-notice').textContent=notice;}
  function conflict() {blocked=true;audio.active(false);cancel();notice='另一页面已更新对局，请刷新后继续。';showNotice();render();}
  window.addEventListener('storage',e=>{if(e.key===key || e.key===null) conflict();});
  function cardName(c) {const r=E.rank(c);return r>15 ? (r===16?'黑色 JOKER':'红色 JOKER') : ['黑桃','红桃','梅花','方块'][c%4]+({11:'J',12:'Q',13:'K',14:'A',15:'2'}[r]||r);}
  function card(c,button=false) {
    const r=E.rank(c), red=r===17 || r<16 && c%2===1, face={11:'J',12:'Q',13:'K',14:'A',15:'2',16:'JOKER',17:'JOKER'}[r]||r, suit=r>15?'JOKER':['♠','♥','♣','♦'][c%4];
    const art=r>15?`<span class="dd-joker-art" aria-hidden="true" style="--joker-art:url(/static/img/doudizhu/joker.svg${version})"></span>`:suit;
    return `<${button?'button':'span'} class="dd-card${r>15?' dd-joker-card':''}${red?' dd-red':''}${selected.has(c)&&button?' selected':''}" ${button?`type="button" data-card="${c}" aria-pressed="${selected.has(c)}"` : ''} aria-label="${cardName(c)}"><span class="dd-corner"><b>${face}</b><i>${art}</i></span><span class="dd-pip${r>15?' dd-joker-pip':''}" aria-hidden="true">${art}</span><span class="dd-corner dd-inverse" aria-hidden="true"><b>${face}</b><i>${art}</i></span></${button?'button':'span'}>`;
  }
  function cancel() {request++;clearTimeout(timer);worker?.terminate();worker=null;busy=false;}
  function view(player) {return {level:state.level || data.settings.level,history:state.history.flatMap(m=>m.cards),hand:state.hands[player],publicHands:state.hands.map((h,i)=>state.reveals[i]>1?h:null),player,landlord:state.landlord,last:state.last,target:state.target,counts:state.hands.map(h=>h.length)};}
  function compute(player,onDone) {
    if(blocked)return; busy=true;const id=++request;renderControls();
    try {
      worker ||= new Worker(new URL('doudizhu-worker.js'+version,source));
      worker.onmessage=event=>{if(event.data.id!==request)return;clearTimeout(timer);busy=false;if(event.data.error){failed();return;}onDone(event.data.cards,event.data.options);};
      worker.onerror=failed;
      timer=setTimeout(failed,12000);worker.postMessage({id,view:view(player)});
    } catch (_) {failed();}
  }
  function failed() {cancel();notice='出牌计算中断，点击重试。';showNotice();$('dd-notice').innerHTML='出牌计算中断。 <button id="dd-retry">重试</button>';$('dd-retry').onclick=()=>{notice='';showNotice();if(state.turn===0)$('dd-hint').click();else schedule();};renderControls();}
  function schedule() {
    if(document.hidden || !state || !['bidding','playing'].includes(state.phase) || state.winner!==null || blocked || state.turn===0 || $('dd-dialog').open)return;
    clearTimeout(timer);timer=setTimeout(()=>state.phase==='bidding'?commitBid(Match.wantsBid(state,E)):compute(state.turn,cards=>commit(cards)),650);
  }
  function commitBid(take) {
    if(blocked||!Match.bid(run,E,take))return;
    const redealt=state!==run.round;state=run.round;audio.effect(take?'turn':'pass');
    if(redealt)accent('combo','无人抢地主 · 重新发牌');
    persist();render();schedule();
  }
  function commit(cards) {
    const player=state.turn,pattern=E.classify(cards);
    if(blocked || state.phase!=='playing' || !E.play(state,cards))return;
    const kind=pattern?.type;
    audio.effect(kind==='bomb'?'bomb':kind==='rocket'?'rocket':cards.length?'play':'pass');
    if(kind==='bomb'||kind==='rocket')accent(kind,kind==='bomb'?'炸弹':'火箭');
    else if(['straight','pairs','triples','planeSingle','planePair'].includes(kind))accent('combo',{straight:'顺子',pairs:'连对',triples:'飞机',planeSingle:'飞机',planePair:'飞机'}[kind]);
    if(state.hands[player].length>0&&state.hands[player].length<=2&&cards.length)audio.effect('warn');
    selected.clear();hints=[];hintIndex=0;
    if(state.winner!==null) {
      const won=(state.winner===state.landlord)===(state.landlord===0);
      data.stats.games++;data.stats.wins+=Number(won);data.stats.streak=won?data.stats.streak+1:0;
      data.best.streak=Math.max(data.best.streak,data.stats.streak);
      Match.settle(run);data.stats.points+=state.settlement.delta;
    }
    persist();render();
    if(cards.length){const played=$(`dd-trick-${player}`);played.classList.remove('dd-play-in');void played.offsetWidth;played.classList.add('dd-play-in');}
    if(state.winner!==null){audio.active(false);audio.effect((state.winner===state.landlord)===(state.landlord===0)?'win':'lose');result();}
    else {if(state.turn===0)audio.effect('turn');schedule();}
  }
  function begin(reveal=false) {if(blocked||!Match.prepare(run,E,data.settings.level,reveal))return;cancel();selected.clear();state=run.round;hints=[];hintIndex=0;persist();render();audio.active(true);audio.effect('deal');schedule();}
  function prepareControls() {
    const host=$('dd-preparation');host.hidden=!state||!['prepare','bidding'].includes(state.phase);
    if(host.hidden)return;
    if(state.phase==='bidding') {
      host.innerHTML='<button id="dd-no-bid">不抢</button><button class="dd-primary" id="dd-bid">抢地主 ×2</button>';
      host.querySelectorAll('button').forEach(b=>b.disabled=blocked||state.turn!==0);
      $('dd-bid').onclick=()=>{if(state.turn===0)commitBid(true);};$('dd-no-bid').onclick=()=>{if(state.turn===0)commitBid(false);};return;
    }
    host.innerHTML=`<button id="dd-double" aria-pressed="${state.doubles[0]===2}">加倍 ×2</button><button id="dd-reveal" aria-pressed="${state.reveals[0]>1}" ${state.reveals[0]===5?'disabled':''}>明牌 ×${state.reveals[0]===5?5:2}</button><button class="dd-primary" id="dd-ready">${state.doubles[0]===2?'加倍开打':'不加倍开打'}</button>`;
    $('dd-double').onclick=()=>{if(blocked)return;state.doubles[0]=state.doubles[0]===2?1:2;persist();render();};
    $('dd-reveal').onclick=()=>{if(blocked)return;state.reveals[0]=state.reveals[0]===2?1:2;persist();render();};
    $('dd-ready').onclick=()=>{if(blocked)return;state.phase='playing';persist();render();audio.effect('turn');schedule();};
    host.querySelectorAll('button').forEach(b=>b.disabled=blocked||b.id==='dd-reveal'&&state.reveals[0]===5);
  }
  const levels={easy:'低 · 入门',normal:'中 · 练习',hard:'高 · 挑战'};
  function levelButtons(id) {
    const host=$(id);if(!host)return;
    host.innerHTML=Object.entries(levels).map(([value,label])=>`<button data-level="${value}" aria-pressed="${data.settings.level===value}">${label}</button>`).join('');
    host.querySelectorAll('button').forEach(button=>button.onclick=()=>{data.settings.level=button.dataset.level;persist();levelButtons(id);});
  }
  levelButtons('dd-start-levels');
  function renderControls() {
    const mine=state && state.phase==='playing' && state.turn===0 && state.winner===null && !blocked;
    $('dd-pass').disabled=!mine||busy||!state.target;
    $('dd-play').disabled=!mine||busy||!E.beats(E.classify([...selected]),state.target);
    $('dd-hint').disabled=!mine||busy;
    $('dd-status').textContent=!state?'':blocked?'对局已暂停':state.phase==='prepare'?'底分 100 · 选择本局倍数':state.winner!==null?'对局结束':state.turn===0 ? (busy?'正在选牌':selected.size?(!E.classify([...selected])?'牌型不符':!E.beats(E.classify([...selected]),state.target)?'无法压过上家':`${selected.size} 张已选`):'轮到你出牌'):`${names[state.turn]}出牌中`;
    if(state?.phase==='bidding'&&!blocked)$('dd-status').textContent=state.turn===0?'轮到你抢地主':`${names[state.turn]}正在选择`;
    document.querySelector('.dd-control>.dd-buttons').hidden=['prepare','bidding'].includes(state?.phase);prepareControls();
  }
  function render() {
    stage.classList.toggle('dd-preparing',['prepare','bidding'].includes(state?.phase));
    $('dd-start').hidden=!!state;$('dd-control')?.classList.toggle('dd-idle',!state);
    stage.classList.toggle('dd-idle',!state);
    if(!state){$('dd-hand').innerHTML='';document.querySelector('.dd-bottom').innerHTML='';for(const i of [1,2]){$(`dd-public-${i}`).innerHTML='';$(`dd-seat-${i}`).innerHTML='';}for(const i of [0,1,2])$(`dd-trick-${i}`).innerHTML='';$('dd-center-label').innerHTML='';$('dd-role').innerHTML='';$('dd-total').textContent='';renderControls();showNotice();return;}
    const bidding=state.phase==='bidding';
    document.querySelector('.dd-bottom').innerHTML=bidding?'<span class="dd-card dd-card-back" aria-label="未揭晓的底牌"></span>'.repeat(3):state.bottom.map(c=>card(c)).join('');$('dd-multiple').textContent=state.multiplier*state.bidMultiplier*Math.max(...state.reveals);
    for(const i of [2,1]) {
      $(`dd-seat-${i}`).classList.toggle('active',state.turn===i && state.winner===null);
      $(`dd-seat-${i}`).innerHTML=`<div class="dd-avatar" aria-hidden="true">${icon(i===state.landlord?'flag':'person')}</div><div><b>${names[i]}</b><span class="dd-badge ${i===state.landlord?'landlord':''}">${i===state.landlord?'地主':'农民'}</span></div><strong aria-label="剩余 ${state.hands[i].length} 张">${state.hands[i].length}<small>张</small></strong>`;
      $(`dd-seat-${i}`).querySelector('.dd-badge').textContent+=` · ×${state.doubles[i]}`;
      if(bidding){const action=state.auction.actions.find(a=>a.player===i);$(`dd-seat-${i}`).querySelector('.dd-badge').textContent=action?(action.take?'抢地主':'不抢'):'待定';}
      $(`dd-public-${i}`).innerHTML=state.reveals[i]>1?state.hands[i].map(c=>card(c)).join(''):'';
    }
    for(let i=0;i<3;i++) $(`dd-trick-${i}`).innerHTML=state.played[i].length?`<div class="dd-played-cards" style="--count:${state.played[i].length}">${E.sort(state.played[i]).map(c=>card(c)).join('')}</div>`:`<span class="dd-pass-label">${state.labels[i]}</span>`;
    $('dd-center-label').innerHTML=state.history.length||['prepare','bidding'].includes(state.phase)?'':`<span>${names[state.landlord]}是地主</span>`;
    const focus=document.activeElement?.dataset.card;
    const hand=$('dd-hand');hand.innerHTML=state.hands[0].map(c=>card(c,true)).join('');
    hand.querySelectorAll('button').forEach(b=>b.disabled=blocked||state.phase!=='playing'||state.turn!==0||state.winner!==null);
    if(focus) hand.querySelector(`[data-card="${focus}"]`)?.focus({preventScroll:true});
    $('dd-role').innerHTML=`<span class="dd-badge ${state.landlord===0?'landlord':''}">${state.landlord===0?'地主':'农民'}</span>你 <b>${state.hands[0].length}</b> 张`;
    $('dd-role').insertAdjacentHTML('beforeend',` · ×${state.doubles[0]}${state.reveals[0]>1?' · 明牌':''}`);
    if(bidding){const action=state.auction.actions.find(a=>a.player===0);$('dd-role').querySelector('.dd-badge').textContent=action?(action.take?'抢地主':'不抢'):'待定';}
    $('dd-total').textContent=`${run.balance.toLocaleString()} 分 · 第 ${run.rounds+(state.winner===null?1:0)} 局`;
    renderControls();fit();showNotice();
  }
  function fit() {
    const hand=$('dd-hand'), n=state?.hands[0].length||1, width=hand.clientWidth;
    const mobile=width<600, cols=mobile?Math.ceil(n/2):n, rows=mobile&&n>1?2:1;
    const cardWidth=mobile?62:Math.max(66,Math.min(104,width/10));
    const step=Math.min(cardWidth+5,(width-cardWidth-8)/Math.max(1,cols-1));
    hand.style.setProperty('--card-width',cardWidth+'px');hand.style.setProperty('--rows',rows);
    const total=cardWidth+(cols-1)*step;
    [...hand.children].forEach((b,i)=>{b.style.left=((width-total)/2+(i%cols)*step)+'px';b.style.top=(Math.floor(i/cols)*86+16)+'px';b.style.zIndex=i%cols+1;});
  }
  $('dd-hand').addEventListener('click',event=>{
    const button=event.target.closest('[data-card]');if(!button || button.disabled || busy)return;
    const c=Number(button.dataset.card);if(selected.has(c))selected.delete(c);else selected.add(c);
    audio.effect('select');button.classList.toggle('selected',selected.has(c));button.setAttribute('aria-pressed',String(selected.has(c)));renderControls();
  });
  $('dd-hand').addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    const buttons=[...$('dd-hand').children], index=buttons.indexOf(event.target);if(index<0)return;event.preventDefault();
    buttons[event.key==='Home'?0:event.key==='End'?buttons.length-1:Math.max(0,Math.min(buttons.length-1,index+(event.key==='ArrowRight'?1:-1)))].focus();
  });
  $('dd-play').onclick=()=>{if(!$('dd-play').disabled)commit([...selected]);};
  $('dd-pass').onclick=()=>{if(!$('dd-pass').disabled)commit([]);};
  $('dd-hint').onclick=()=>{
    if($('dd-hint').disabled)return;
    if(hints.length) {selected=new Set(hints[hintIndex++%hints.length].cards);render();return;}
    compute(0,(cards,options)=>{hints=options||[];selected=new Set(cards.length?cards:(hints[0]?.cards||[]));hintIndex=0;render();if(!hints.length)$('dd-status').textContent='没有能压过的牌';});
  };
  document.addEventListener('keydown',event=>{
    if($('dd-dialog').open || event.target.closest('button,a,input') || event.repeat)return;
    if(event.key==='Enter'){event.preventDefault();$('dd-play').click();}
    if(event.code==='Space'){event.preventDefault();$('dd-pass').click();}
  });
  function open(title,html) {audio.active(false);cancel();$('dd-dialog-title').textContent=title;$('dd-dialog-content').innerHTML=html;if(!$('dd-dialog').open)$('dd-dialog').showModal();}
  function result() {
    const won=(state.winner===state.landlord)===(state.landlord===0), t=state.settlement;
    const farmers=[0,1,2].filter(i=>i!==state.landlord), common=state.multiplier*state.bidMultiplier*Math.max(...state.reveals);
    open(run.balance===0?'积分耗尽 · 游戏失败':won?'你赢了':'本局结束',`<div class="dd-result"><strong>${t.delta>=0?'+':'−'}${Math.abs(t.delta)}</strong><p>${state.winner===state.landlord?'地主获胜':'农民获胜'}${state.spring?(state.winner===state.landlord?' · 春天':' · 反春天'):''}</p><p>${t.before.toLocaleString()} → ${t.after.toLocaleString()} 分</p></div><div class="dd-score-lines">${t.legacy?'<p>此前对局已结算，当前积分 3000</p>':farmers.map(i=>`<p>${names[state.landlord]} ↔ ${names[i]}<b>100 × ${common} × ${state.doubles[state.landlord]} × ${state.doubles[i]} = ${Match.stakes(state)[i]}</b></p>`).join('')}${t.delta!==t.nominal?'<p>扣分以剩余积分为限</p>':''}</div><div class="dd-reveal">${[1,2].map(i=>`<p>${names[i]}</p><div>${E.sort(state.hands[i]).map(c=>card(c)).join('')||'已出完'}</div>`).join('')}</div><div class="dd-buttons"><button class="dd-primary" id="dd-again">${run.balance===0?'重新开始 · 3000 分':'下一局'}</button>${run.balance>0?'<button id="dd-again-open">明牌开局 ×5</button>':''}</div>`);
    $('dd-again').onclick=()=>{if(blocked)return;$('dd-dialog').close();if(run.balance===0){run=Match.fresh();state=null;}begin();};
    if($('dd-again-open'))$('dd-again-open').onclick=()=>{$('dd-dialog').close();begin(true);};
  }
  $('dd-settings').onclick=()=>{
    const lvKeys=Object.keys(levels), lvIdx=Math.max(0,lvKeys.indexOf(data.settings.level));
    open('设置',`
      <div class="dd-cfg-list">
        <div class="dd-cfg-row"><span class="dd-cfg-label">电脑难度</span><div class="dd-seg" id="dd-setting-levels" style="--seg-count:${lvKeys.length};--seg-idx:${lvIdx}" role="group" aria-label="电脑难度"><span class="dd-seg-thumb" aria-hidden="true"></span>${lvKeys.map(k=>`<button type="button" class="dd-seg-btn${data.settings.level===k?' active':''}" data-level="${k}" aria-pressed="${data.settings.level===k}">${levels[k]}</button>`).join('')}</div></div>
        <label class="dd-switch-row"><span>背景音乐</span><input type="checkbox" id="dd-music" ${data.settings.music?'checked':''}><span class="dd-switch-track" aria-hidden="true"></span></label>
        <label class="dd-switch-row"><span>音效</span><input type="checkbox" id="dd-sound" ${data.settings.sound?'checked':''}><span class="dd-switch-track" aria-hidden="true"></span></label>
      </div>
      <div class="dd-dialog-foot"><button id="dd-new">${blocked?'重置存档':state?.winner!==null&&state?'查看结算':'重新开始'}</button>${blocked?'<button id="dd-backup">导出存档</button>':''}<button class="dd-primary" id="dd-done">完成</button></div>`);
    const seg=$('dd-setting-levels');
    seg.querySelectorAll('[data-level]').forEach(b=>b.onclick=()=>{
      data.settings.level=b.dataset.level;persist();
      seg.style.setProperty('--seg-idx',lvKeys.indexOf(data.settings.level));
      seg.querySelectorAll('.dd-seg-btn').forEach(x=>{const on=x.dataset.level===data.settings.level;x.classList.toggle('active',on);x.setAttribute('aria-pressed',String(on));});
      levelButtons('dd-start-levels');
    });
    for(const key of ['music','sound'])$(`dd-${key}`).onchange=()=>{
      data.settings[key]=$(`dd-${key}`).checked;audio.set(key,data.settings[key]);audio.unlock();persist();
      if(key==='sound'&&data.settings.sound)audio.effect('select');
    };
    $('dd-done').onclick=()=>$('dd-dialog').close();
    $('dd-new').onclick=()=>{
      if(!blocked&&state&&state.winner!==null){result();return;}
      open('重新开始？',`<p>${blocked?'重置无法读取的存档。':'放弃当前进度，积分重置为 3000。'}</p><div class="dd-buttons"><button id="dd-cancel">取消</button><button class="dd-primary" id="dd-confirm">重新开始</button></div>`);
      $('dd-cancel').onclick=()=>$('dd-dialog').close();$('dd-cancel').focus();
      $('dd-confirm').onclick=()=>{if(blocked){blocked=false;notice='';try{raw=localStorage.getItem(key);}catch(_){}data={best:{streak:0},stats:{games:0,wins:0,streak:0,points:0},settings:{level:'normal',music:true,sound:true},session:null};}run=Match.fresh();state=null;$('dd-dialog').close();persist();render();};
    };
    if($('dd-backup'))$('dd-backup').onclick=()=>{const url=URL.createObjectURL(new Blob([raw||''],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='doudizhu-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  };
  $('dd-dialog').addEventListener('click',e=>{if(e.target===$('dd-dialog'))$('dd-dialog').close();});
  $('dd-close').onclick=()=>$('dd-dialog').close();$('dd-dialog').addEventListener('close',()=>{audio.active(!!state&&state.winner===null&&!blocked);renderControls();$('dd-settings').focus();schedule();});
  $('dd-deal').onclick=()=>{if(blocked)$('dd-settings').click();else begin();};
  $('dd-open-deal').onclick=()=>{if(blocked)$('dd-settings').click();else begin(true);};
  new ResizeObserver(fit).observe($('dd-hand'));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();else {renderControls();schedule();}});
  window.addEventListener('pagehide',()=>{cancel();audio.active(false);audio.suspend();});
  window.addEventListener('pageshow',()=>{audio.active(!!state&&state.winner===null&&!blocked&&!$('dd-dialog').open);audio.resume();schedule();});
  audio.active(!!state&&state.winner===null&&!blocked);
  render();if(state?.winner!==null && state)result();else schedule();
})(window.App,window.DDZ);
