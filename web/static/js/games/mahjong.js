(function(M,E){
  'use strict';
  const stage=M.stage('mahjong'), save=M.savegame('mahjong'), source=new URL(document.currentScript.src), ver=source.search, key=M.store.PREFIX+'mahjong:main';
  const names=['你','右家','对家','左家'], suits=['万','筒','条'];
  const icon=name=>`<span class="ti" aria-hidden="true" style="--icon:url(/static/vendor/bootstrap-icons/${name}.svg${ver})"></span>`;
  document.body.classList.add('is-game','is-mahjong');stage.classList.add('mj-stage');
  const shell=stage.closest('.game-shell'), header=document.querySelector('.site-header'), headerActions=document.querySelector('.header-actions'),back=shell.querySelector('.back-link');
  back.classList.add('game-back','game-icon-button');back.innerHTML=icon('arrow-right');back.setAttribute('aria-label','全部游戏');back.title='全部游戏';header.insertBefore(back,headerActions);header.insertBefore(shell.querySelector('.game-title-row'),headerActions);
  document.getElementById('hud').hidden=true;shell.querySelector('.hint-line').hidden=true;
  stage.style.setProperty('--mj-portraits',`url(/static/img/mahjong/portraits.png${ver})`);
  const avatar=i=>`<span class="mj-avatar mj-avatar-${i}" aria-hidden="true"></span>`;
  stage.innerHTML=`<div class="mj-toolbar"><span class="mj-table-name">血战到底</span><span id="mj-wall">四川麻将</span><span id="mj-rule-summary"></span><div class="mj-tools"><button type="button" class="btn game-icon-button" id="mj-sound" aria-label="对局音效" aria-pressed="true" title="对局音效">${icon('volume-up')}</button><button type="button" class="btn game-icon-button" id="mj-fullscreen" aria-label="全屏牌桌" title="全屏牌桌">${icon('fullscreen')}</button><button type="button" class="btn game-icon-button" id="mj-settings" aria-label="规则与设置" title="规则与设置">${icon('gear')}</button></div></div>
    <p id="mj-notice" class="mj-notice" role="alert" hidden></p><div id="mj-recovery" class="mj-actions" hidden><button class="btn" id="mj-export">导出原存档</button><button class="btn" id="mj-reload">加载最新进度</button><button class="btn" id="mj-temporary">临时游戏（不保存）</button></div>
    <div id="mj-welcome" class="mj-welcome"><div class="mj-welcome-table" aria-hidden="true"><div class="mj-welcome-rim"></div><span class="mj-welcome-opponent mj-welcome-left">${avatar(3)}</span><span class="mj-welcome-opponent mj-welcome-top">${avatar(2)}</span><span class="mj-welcome-opponent mj-welcome-right">${avatar(1)}</span></div><div class="mj-welcome-copy"><p class="mj-welcome-mode">四人对局 · 四川规则</p><h2>四川麻将</h2><p>换三张，定缺，血战到底。</p><div class="mj-preview" aria-hidden="true"></div><button class="btn primary" id="mj-start">开始对局</button><button class="btn" id="mj-start-settings">规则与设置</button></div></div>
    <div id="mj-game" hidden><div class="mj-arena" id="mj-arena"><div class="mj-table-frame" aria-hidden="true"></div>
      <div class="mj-board" id="mj-board" aria-label="四人麻将桌">
        <div class="mj-table-mark" aria-hidden="true">川</div>
        ${[1,2,3].map(i=>`<div class="mj-away mj-away-${i}" id="mj-away-${i}" aria-label="${names[i]}的手牌和副露"></div>`).join('')}
        ${[0,1,2,3].map(i=>`<section class="mj-river mj-river-${i}" aria-label="${names[i]}的弃牌"><h3 class="sr-only">${names[i]}的弃牌</h3><div id="mj-river-${i}"></div></section>`).join('')}
        <div class="mj-center"><div class="mj-center-inner"><span id="mj-center-phase">换三张</span><b id="mj-remaining">55</b><small>余牌</small><small id="mj-hu-count">已胡 0 / 3 家</small></div>${[0,1,2,3].map(i=>`<div class="mj-center-score mj-center-score-${i}" id="mj-center-score-${i}"></div>`).join('')}</div>
      </div>
      ${[1,2,3].map(i=>`<section class="mj-seat mj-seat-${i}" id="mj-seat-${i}" aria-label="${names[i]}"></section>`).join('')}
      <div class="mj-last" id="mj-last" aria-live="off"></div><div class="mj-callout" id="mj-callout" aria-hidden="true"></div>
    </div>
    <div class="mj-play-area"><div class="mj-self">${avatar(0)}<div><strong id="mj-self-label"></strong><span id="mj-self-score"></span></div></div><div class="mj-controls"><p id="mj-status" role="status" aria-live="polite"></p><div id="mj-actions" class="mj-actions"></div></div><div class="mj-hand-tray"><div id="mj-hand" class="mj-hand" role="group" aria-label="你的手牌"></div><div id="mj-melds" class="mj-melds"></div></div><p id="mj-waits" class="mj-waits"></p></div>
    <section id="mj-result" class="mj-result" hidden></section></div>
    <dialog class="mj-dialog" id="mj-dialog" aria-labelledby="mj-dialog-title"><header><h2 id="mj-dialog-title">设置</h2><button class="mj-icon-close" id="mj-close" type="button" aria-label="关闭设置" autofocus>${icon('x-lg')}</button></header><div class="mj-dialog-content"><div class="mj-options" id="mj-options"></div></div><footer class="mj-modal-foot"><button class="btn" id="mj-new" type="button">重新开始</button><button class="btn primary" id="mj-done" type="button">完成</button></footer></dialog>`;
  const $=id=>document.getElementById(id), dialog=$('mj-dialog');
  const fallback=()=>({best:{score:0},stats:{games:0,wins:0,points:0},settings:{...E.defaults},session:null});
  let soundEnabled=true, audioContext=null;
  let data=fallback(), state=null, selected=new Set(), worker=null, timer=null, timeout=null, request=0, busy=false, blocked=false, temporary=false, notice='', raw=null, workerFailed=false, retryHint=false;
  try {
    if(M.store.backendKind()!=='memory')raw=localStorage.getItem(key);const loaded=save.load();data=loaded.data;
    if(loaded.fromFuture)throw Error('存档来自更新版本，请保留原存档。');
    if(raw){const envelope=JSON.parse(raw);if(envelope.v!==1||!envelope.d)throw Error('存档格式无法读取。');}
    E.rules(data.settings);
    if(!data.best||!data.stats||!Number.isFinite(data.best.score)||['games','wins','points'].some(k=>!Number.isFinite(data.stats[k])))throw Error('战绩格式无法读取。');
    if(data.session)state=E.restore(data.session);
  }catch(error){blocked=true;notice='存档无法安全恢复。可导出原存档，或开始不保存的临时游戏。';data=fallback();state=null;}
  if(M.store.backendKind()==='memory')notice='浏览器存储不可用，本次进度仅在当前页面保留。';
  function tile(t,extra=''){return `<span class="mj-tile ${extra}" title="${E.name(t)}"><img src="/static/img/mahjong/${['Man','Pin','Sou'][E.suit(t)]}${E.rank(t)}.svg${ver}" alt="${E.name(t)}" width="60" height="80" draggable="false"></span>`;}
  $('mj-welcome').querySelector('.mj-preview').innerHTML=[1,4,7,12,22].map(t=>tile(t)).join('');
  function stop(){request++;clearTimeout(timer);clearTimeout(timeout);worker?.terminate();worker=null;busy=false;}
  function showNotice(){ $('mj-notice').textContent=notice;$('mj-notice').hidden=!notice;$('mj-recovery').hidden=!blocked; }
  function conflict(){if(temporary)return;blocked=true;notice='另一页面已更新对局。请加载最新进度后继续。';stop();render();}
  window.addEventListener('storage',e=>{if(e.key===key||e.key===null)conflict();});
  function canWrite(){if(blocked)return false;if(!temporary&&M.store.backendKind()!=='memory'){try{if(localStorage.getItem(key)!==raw){conflict();return false;}}catch(_){/* store handles in-memory fallback */}}return true;}
  function persist(){if(!canWrite()||temporary)return;data.session=state?E.snapshot(state):null;if(!save.save(data))notice='进度保存失败，请检查浏览器存储空间；当前页面仍可继续。';try{raw=localStorage.getItem(key);}catch(_){}showNotice();}
  function settle(){if(state?.phase!=='ended'||state.settled)return;state.settled=true;data.stats.games++;data.stats.wins+=Number(!!state.players[0].win);data.stats.points+=state.players[0].score;data.best.score=Math.max(data.best.score,state.players[0].score);}
  function commit(action){if(!canWrite()||!state)return;const actor=E.actor(state),wins=state.winners.length,kongs=state.kongs.length,meldCounts=state.players.map(p=>p.melds.length);if(!E.act(state,action))return;selected.clear();workerFailed=false;settle();persist();render();
    if(action.type==='discard'){const last=$('mj-river-'+actor).lastElementChild;last?.classList.add('mj-just-played');sound('tile');}
    if(state.winners.length>wins){const winner=state.winners[wins];callout(state.players[winner].win.self?'自摸':'胡',winner);sound('hu');}
    else if(state.kongs.length>kongs){callout('杠',state.kongs.at(-1).player);sound('call');}
    else {const claimed=state.players.findIndex((p,i)=>p.melds.length>meldCounts[i]);if(claimed>=0){callout('碰',claimed);sound('call');}}
    if(E.actor(state)===0&&actor!==0)sound('turn');schedule();}
  function start(){if(!canWrite())return;stop();let seed;const bytes=new Uint32Array(1);crypto.getRandomValues(bytes);seed=bytes[0];const dealer=state?(state.winners.length?state.winners[0]:state.dealer):seed%4;state=E.create(data.settings,seed,dealer);selected.clear();workerFailed=false;persist();render();sound('deal');schedule();}
  function failure(){stop();workerFailed=true;notice='电脑计算中断。可重试，进度仍保留在本机。';render();}
  function compute(hint=false){if(!state||busy||blocked||dialog.open||document.hidden)return;busy=true;retryHint=hint;const id=++request,who=E.actor(state);renderActions();
    try{worker||=new Worker(new URL('mahjong-worker.js'+ver,source));worker.onmessage=e=>{if(e.data.id!==request)return;clearTimeout(timeout);busy=false;if(e.data.error){failure();return;}if(hint){const a=e.data.action;selected.clear();if(a.type==='discard')selected.add(state.players[0].hand.indexOf(a.tile));renderHand();renderActions();}else commit(e.data.action);};worker.onerror=failure;timeout=setTimeout(failure,15000);const view=E.view(state,who);if(hint)view.options=view.options.filter(o=>o.type==='discard');worker.postMessage({id,view});}catch(_){failure();}}
  function schedule(){clearTimeout(timer);if(blocked||busy||workerFailed||!state||state.phase==='ended'||E.actor(state)===0||document.hidden||dialog.open||M.gamePaused())return;timer=setTimeout(()=>compute(),450);}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();else schedule();});
  function melds(p,owner=false,reveal=false){return p.melds.map(m=>`<span class="mj-meld" aria-label="${{peng:'碰',ming:'明杠',bu:'补杠',an:'暗杠'}[m.kind]}">${m.kind==='an'&&!owner&&!reveal?'<span class="mj-concealed">暗杠 · 4 张</span>':Array(m.kind==='peng'?3:4).fill(0).map(()=>tile(m.tile)).join('')}</span>`).join('');}
  function renderHand(){if(!state)return;const p=state.players[0],who=E.actor(state),phase=state.phase,opts=who===0?E.options(state):[], can=who===0&&!blocked&&!busy&&(phase==='exchange'||phase==='play');
    $('mj-hand').innerHTML=p.hand.map((t,i)=>{const drawn=phase==='play'&&state.turn===0&&p.drawn===t&&p.hand.lastIndexOf(t)===i;const allowed=can&&(phase==='exchange'||opts.some(o=>o.type==='discard'&&o.tile===t));return `<button type="button" class="mj-hand-tile${drawn?' mj-drawn':''}${selected.has(i)?' selected':''}${p.que===E.suit(t)?' mj-missing':''}" data-index="${i}" aria-label="${E.name(t)}${p.que===E.suit(t)?'，定缺牌':''}" aria-pressed="${selected.has(i)}" ${allowed?'':'disabled'}>${tile(t)}${p.que===E.suit(t)?'<small>缺</small>':drawn?'<small class="mj-drawn-label">摸</small>':''}</button>`;}).join('');
    if(p.win&&!p.win.self)$('mj-hand').insertAdjacentHTML('beforeend',tile(p.win.tile,'mj-winning'));
    $('mj-melds').innerHTML=melds(p,true);const listening=p.hand.length===13-3*p.melds.length&&!p.win?E.waits(p.hand,p.melds,p.que,state.rules):[];
    $('mj-waits').textContent=listening.length?'听牌：'+listening.map(w=>E.name(w.tile)+'（'+w.points+' 分）').join('、'):p.win?(phase==='ended'?'本局已结束。':'你已胡牌，继续观战。已胡 '+state.winners.length+' / 3 家，三家胡牌或余牌摸完后结算。'):phase==='exchange'?'选择同一花色的三张牌，再确认交换。':phase==='play'?'点击手牌选中，再点「出牌」。定缺牌必须先打完。':'';
  }
  function actionButton(text,id,primary=false,disabled=false){return `<button type="button" class="btn${primary?' primary':''}" id="${id}" ${disabled?'disabled':''}>${text}</button>`;}
  function renderActions(){const host=$('mj-actions');host.innerHTML='';if(!state)return;const p=state.players[0],who=E.actor(state),mine=who===0&&!blocked,opts=mine?E.options(state):[];
    const status=state.phase==='ended'?'本局结束':blocked?'对局已暂停':workerFailed?'计算中断，等待重试':state.phase==='exchange'?'换三张 · '+(mine?'请选择三张同花色牌':'等待'+names[who]+'选牌'):state.phase==='que'?'定缺 · '+(mine?'选择本局不保留的花色':'等待'+names[who]+'定缺'):state.phase==='response'?(mine?'有人出牌，请选择操作':'等待'+names[who]+'回应'):mine?'轮到你出牌':names[who]+'正在出牌';
    $('mj-status').textContent=status;
    if(workerFailed){host.innerHTML=actionButton('重试计算','mj-retry');$('mj-retry').onclick=()=>{workerFailed=false;notice='';showNotice();compute(retryHint);};return;}
    if(state.phase==='ended')return;
    if(!mine){host.innerHTML='<span class="mj-waiting">'+(p.win?'继续观战 · 已胡 '+state.winners.length+' / 3 家':'等待其他玩家')+'</span>';return;}
    if(state.phase==='exchange'){const tiles=[...selected].map(i=>p.hand[i]);host.innerHTML=actionButton('交换三张（'+tiles.length+'/3）','mj-exchange',true,tiles.length!==3||new Set(tiles.map(E.suit)).size!==1);$('mj-exchange').onclick=()=>commit({type:'exchange',tiles});return;}
    if(state.phase==='que'){host.innerHTML=suits.map((s,i)=>actionButton('定缺'+s,'mj-que-'+i)).join('');suits.forEach((_,i)=>$('mj-que-'+i).onclick=()=>commit({type:'que',suit:i}));return;}
    opts.filter(o=>o.type!=='discard').forEach((o,i)=>{const label={hu:state.phase==='play'?'自摸':'胡牌',peng:'碰',ming:'明杠',an:'暗杠',bu:'补杠',pass:'过'}[o.type]+(o.tile!==undefined?' '+E.name(o.tile):'');host.insertAdjacentHTML('beforeend',actionButton(label,'mj-action-'+i,o.type==='hu',busy));$('mj-action-'+i).onclick=()=>commit(o);});
    if(state.phase==='play'&&opts.some(o=>o.type==='discard')){host.insertAdjacentHTML('beforeend',actionButton(busy?'计算中…':'出牌提示','mj-hint',false,busy)+actionButton('出牌','mj-discard',true,selected.size!==1||busy));$('mj-hint').onclick=()=>compute(true);$('mj-discard').onclick=()=>{if(selected.size===1)commit({type:'discard',tile:p.hand[[...selected][0]]});};}
  }
  function render(){showNotice();$('mj-welcome').hidden=!!state;$('mj-game').hidden=!state;$('mj-start').disabled=blocked;const r=state?.rules||data.settings;$('mj-rule-summary').textContent=r.cap+' 番封顶 · 自摸'+(r.selfDraw==='fan'?'加番':'加底');if(!state)return;
    $('mj-wall').textContent=names[state.dealer]+'坐庄 · 底分 1';const who=E.actor(state),ended=state.phase==='ended';$('mj-game').classList.toggle('is-ended',ended);
    $('mj-center-phase').textContent={exchange:'换三张',que:'定缺',play:'血战到底',response:'血战到底',ended:'本局结束'}[state.phase];$('mj-remaining').textContent=state.wall.length;$('mj-hu-count').textContent='已胡 '+state.winners.length+' / 3 家';
    [1,2,3].forEach(i=>{const p=state.players[i],reveal=ended,hand=p.hand;$('mj-seat-'+i).classList.toggle('is-active',who===i);$('mj-seat-'+i).classList.toggle('has-won',!!p.win);$('mj-seat-'+i).innerHTML=`${avatar(i)}<div class="mj-seat-info"><strong>${names[i]}${i===state.dealer?'<em>庄</em>':''}</strong><span>${p.win?'第'+p.win.order+'位胡牌':p.que===null?'等待定缺':'缺'+suits[p.que]}<small> · ${p.hand.length} 张</small></span><b>${p.score>0?'+':''}${p.score}<small> 分</small></b></div>`;
      $('mj-away-'+i).innerHTML=`<div class="mj-opponent-hand">${reveal?hand.map(t=>tile(t)).join(''):hand.map(()=>'<span class="mj-tile-back" aria-hidden="true"></span>').join('')}</div><div class="mj-melds">${melds(p,false,reveal)}</div>`;});
    state.players.forEach((p,i)=>{
      $('mj-center-score-'+i).innerHTML='<span>'+names[i]+(i===state.dealer?' 庄':'')+'</span><b>'+(p.score>0?'+':'')+p.score+'</b>';$('mj-center-score-'+i).classList.toggle('is-active',who===i);
      $('mj-river-'+i).innerHTML=p.river.map((x,n)=>`<span class="mj-river-tile${x.claimed?' claimed':''}${x.winners.length?' won':''}${n===p.river.length-1?' latest':''}">${tile(x.tile)}${x.claimed?'<small>取</small>':x.winners.length?'<small>胡</small>':''}</span>`).join('');
    });
    const q=state.pending; // 回应时突出正在争取的牌。
    $('mj-last').innerHTML=q?`<span>${names[q.from]}${q.kind==='bu'?'补杠':'打出'}</span>${tile(q.tile)}`:'';$('mj-last').hidden=!q;
    $('mj-self-label').textContent='你'+(state.dealer===0?' · 庄家':'')+(state.players[0].que===null?'':' · 缺'+suits[state.players[0].que])+(state.players[0].win?' · 已胡牌':'');$('mj-self-score').textContent=(state.players[0].score>0?'+':'')+state.players[0].score+' 分';document.querySelector('.mj-self').classList.toggle('is-active',who===0);
    renderHand();renderActions();$('mj-result').hidden=!ended;if(ended){$('mj-result').innerHTML='<p class="mj-result-mode">四川麻将 · 血战到底</p><h2>'+ (state.ended==='wall'?'流局结算':'三家已胡，本局结束')+'</h2><div class="mj-scores">'+state.players.map((p,i)=>`<div>${avatar(i)}<b>${names[i]}</b><span>${state.checks[i]}</span><strong class="${p.score>0?'positive':''}">${p.score>0?'+':''}${p.score}<small> 分</small></strong>${p.win?'<small>'+p.win.labels.join('、')+' · '+p.win.points+' 分'+(p.win.fan>p.win.capped?'（封顶）':'')+'</small>':''}</div>`).join('')+'</div><div class="mj-result-actions">'+actionButton('查看结算明细','mj-detail')+actionButton('开始下一局','mj-next',true,blocked)+'</div>';$('mj-next').onclick=start;$('mj-detail').onclick=()=>{openSettings();dialog.querySelectorAll('details')[1].open=true;};}
    fitTable();
  }
  function fitTable(){
    const arena=$('mj-arena');if(!arena||!arena.clientWidth||!arena.clientHeight)return;
    const width=arena.clientWidth,height=arena.clientHeight,narrow=width<=600;
    const size=Math.max(60,Math.min(width-28,height-124,780));
    stage.style.setProperty('--mj-board-size',size+'px');stage.style.setProperty('--mj-board-scale',size/680);
    arena.classList.toggle('mj-compact',!narrow&&height<360);
    const base=width>1100?220:190,centerSize=Math.min(base,Math.max(64,height*.38));
    arena.style.setProperty('--mj-river-gap',(height<360?6:20)+'px');
    arena.style.setProperty('--mj-river-tile',(height<360?Math.max(10,Math.min(24,height*.08)):width>1100?34:30)+'px');
    arena.style.setProperty('--mj-center-base',base+'px');
    arena.style.setProperty('--mj-center-size',centerSize+'px');
    arena.style.setProperty('--mj-center-scale',centerSize/base);
    arena.style.setProperty('--mj-away-scale',Math.min(1,Math.max(0.15,(height*.88-20)/(width>1100?560:460))));
    arena.style.setProperty('--mj-top-scale',height<360?Math.max(.25,Math.min(.55,height/600)):1);
    if(!state)return;
    const css=getComputedStyle(arena),center=parseFloat(css.getPropertyValue('--mj-center-size'))||148,tileWidth=parseFloat(css.getPropertyValue('--mj-river-tile'))||26;
    const cx=width/2,cy=height*.54,edge=center/2+(height<360?6:20),gap=height<360?4:16;
    // 牌河沿各家的方向向外增长；只在接近手牌时缩小该家牌河。
    const leftHand=$('mj-away-3').getBoundingClientRect(),rightHand=$('mj-away-1').getBoundingClientRect(),topHand=$('mj-away-2').getBoundingClientRect(),box=arena.getBoundingClientRect();
    const room=[height-24-cy-edge,rightHand.left-box.left-gap-cx-edge,cy-edge-(topHand.bottom-box.top+gap),cx-edge-(leftHand.right-box.left+gap)];
    const along=[width-8-(cx-center/2-4),cy+center/2+4-8,cx+center/2+4-8,height-8-(cy-center/2-4)];
    state.players.forEach((p,i)=>{const rows=Math.max(1,Math.ceil(p.river.length/6)),natural=rows*tileWidth*4/3+(rows-1)*5;const scale=narrow?Math.min(1,4/rows):Math.min(1,Math.max(4,room[i])/natural,along[i]/(tileWidth*6+15));$('mj-river-'+i).parentElement.style.setProperty('--mj-river-scale',scale);});
  }
  new ResizeObserver(fitTable).observe($('mj-arena'));
  let callTimer;
  function callout(text,player){const el=$('mj-callout');clearTimeout(callTimer);el.innerHTML=avatar(player)+'<span>'+text+'</span><small>'+names[player]+'</small>';el.classList.remove('show');void el.offsetWidth;el.classList.add('show');callTimer=setTimeout(()=>el.classList.remove('show'),1100);}
  function unlockSound(){try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio||!soundEnabled)return;audioContext||=new Audio();if(audioContext.state==='suspended')audioContext.resume().catch(()=>{});}catch(_){/* 声音不可用不影响牌局。 */}}
  function sound(kind){if(!soundEnabled||document.hidden||!audioContext||audioContext.state!=='running')return;const now=audioContext.currentTime,notes=kind==='hu'?[523,659,784]:kind==='call'?[392,587]:kind==='turn'?[660]:kind==='deal'?[330,440,550]:[1200,700];notes.forEach((freq,i)=>{const osc=audioContext.createOscillator(),gain=audioContext.createGain(),at=now+i*.065;osc.type=kind==='tile'?'triangle':'sine';osc.frequency.setValueAtTime(freq,at);gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(kind==='tile'?.065:.04,at+.005);gain.gain.exponentialRampToValueAtTime(.0001,at+(kind==='tile'?.045:.16));osc.connect(gain);gain.connect(audioContext.destination);osc.start(at);osc.stop(at+.2);});}
  stage.addEventListener('pointerdown',unlockSound,{passive:true});stage.addEventListener('keydown',unlockSound);
  $('mj-sound').onclick=()=>{soundEnabled=!soundEnabled;$('mj-sound').setAttribute('aria-pressed',String(soundEnabled));$('mj-sound').innerHTML=icon(soundEnabled?'volume-up':'volume-mute');if(soundEnabled){unlockSound();sound('turn');}};
  $('mj-fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch(_){M.toast('当前浏览器不支持全屏，可横屏游玩。');}};
  document.addEventListener('fullscreenchange',()=>{$('mj-fullscreen').setAttribute('aria-label',document.fullscreenElement?'退出全屏':'全屏牌桌');fitTable();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)audioContext?.suspend().catch(()=>{});else if(soundEnabled)audioContext?.resume().catch(()=>{});});
  $('mj-hand').addEventListener('click',event=>{const b=event.target.closest('[data-index]');if(!b||b.disabled||blocked||busy)return;const i=Number(b.dataset.index);sound('tile');if(state.phase!=='exchange'){const had=selected.has(i);selected.clear();if(!had)selected.add(i);}else if(selected.has(i))selected.delete(i);else if(selected.size<3)selected.add(i);renderHand();renderActions();$('mj-hand').querySelector(`[data-index="${i}"]`)?.focus({preventScroll:true});});
  stage.addEventListener('keydown',e=>{if(e.isComposing||dialog.open||M.gamePaused())return;if(e.key==='Enter'&&e.target.closest('#mj-hand')&&state?.phase==='play'){e.preventDefault();$('mj-discard')?.click();}});
  function openSettings(){
    stop();
    const caps=[3,4,5,6], capIdx=Math.max(0,caps.indexOf(data.settings.cap));
    const sdList=['fan','point'], sdIdx=Math.max(0,sdList.indexOf(data.settings.selfDraw));
    $('mj-options').innerHTML=`
      <div class="mj-cfg-row"><span class="mj-cfg-label">封顶番数</span><div class="mj-seg" id="mj-seg-cap" style="--seg-count:4;--seg-idx:${capIdx}" role="group"><span class="mj-seg-thumb" aria-hidden="true"></span>${caps.map(n=>`<button type="button" class="mj-seg-btn${data.settings.cap===n?' active':''}" data-cap="${n}" aria-pressed="${data.settings.cap===n}">${n} 番</button>`).join('')}</div></div>
      <div class="mj-cfg-row"><span class="mj-cfg-label">自摸计分</span><div class="mj-seg" id="mj-seg-sd" style="--seg-count:2;--seg-idx:${sdIdx}" role="group"><span class="mj-seg-thumb" aria-hidden="true"></span><button type="button" class="mj-seg-btn${data.settings.selfDraw==='fan'?' active':''}" data-sd="fan" aria-pressed="${data.settings.selfDraw==='fan'}">自摸加番</button><button type="button" class="mj-seg-btn${data.settings.selfDraw==='point'?' active':''}" data-sd="point" aria-pressed="${data.settings.selfDraw==='point'}">自摸加底</button></div></div>
      <div class="mj-switches">${[['exchange','换三张'],['transfer','呼叫转移'],['extra','幺九将对'],['menqing','门清加番'],['zhongzhang','中张加番'],['tiandi','天地胡']].map(([k,l])=>`<label class="mj-switch-row"><span>${l}</span><input type="checkbox" data-setting="${k}" ${data.settings[k]?'checked':''} ${blocked?'disabled':''}><span class="mj-switch-track" aria-hidden="true"></span></label>`).join('')}</div>`;
    $('mj-options').querySelectorAll('[data-cap]').forEach(b=>b.onclick=()=>{if(blocked||!canWrite())return;data.settings.cap=Number(b.dataset.cap);const seg=$('mj-seg-cap');seg.style.setProperty('--seg-idx',caps.indexOf(data.settings.cap));seg.querySelectorAll('.mj-seg-btn').forEach(x=>{const on=Number(x.dataset.cap)===data.settings.cap;x.classList.toggle('active',on);x.setAttribute('aria-pressed',String(on));});persist();});
    $('mj-options').querySelectorAll('[data-sd]').forEach(b=>b.onclick=()=>{if(blocked||!canWrite())return;data.settings.selfDraw=b.dataset.sd;const seg=$('mj-seg-sd');seg.style.setProperty('--seg-idx',sdList.indexOf(data.settings.selfDraw));seg.querySelectorAll('.mj-seg-btn').forEach(x=>{const on=x.dataset.sd===data.settings.selfDraw;x.classList.toggle('active',on);x.setAttribute('aria-pressed',String(on));});persist();});
    $('mj-options').querySelectorAll('input[data-setting]').forEach(el=>{el.onchange=()=>{if(!canWrite())return;data.settings[el.dataset.setting]=el.checked;persist();};});
    $('mj-new').disabled=blocked;dialog.showModal();
  }
  $('mj-settings').onclick=openSettings;$('mj-start-settings').onclick=openSettings;$('mj-close').onclick=()=>dialog.close();$('mj-done').onclick=()=>dialog.close();dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});dialog.addEventListener('close',()=>{renderActions();schedule();});
  $('mj-start').onclick=start;$('mj-new').onclick=()=>{dialog.close();if(!state||state.phase==='ended')start();else M.confirm({title:'重新开始本局？',copy:'当前未完成的牌局将被放弃，累计战绩保留。',confirmLabel:'放弃并重新开始',cancelLabel:'继续对局',onConfirm:start});};
  // 公共确认弹窗关闭（取消或 Escape）后恢复电脑回合。
  new MutationObserver(()=>schedule()).observe(document.body,{childList:true});
  $('mj-export').onclick=()=>{const blob=new Blob([raw||''],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='四川麻将-原存档.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  $('mj-reload').onclick=()=>location.reload();$('mj-temporary').onclick=()=>{stop();temporary=true;blocked=false;data=fallback();state=null;notice='临时游戏不会覆盖原存档，关闭页面后进度丢失。';render();};
  settle();if(state&&!blocked)persist();render();schedule();
})(window.App,window.SCMahjong);
