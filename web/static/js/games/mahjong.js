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
    <dialog class="mj-dialog" id="mj-dialog" aria-labelledby="mj-dialog-title"><header><h2 id="mj-dialog-title">规则与设置</h2><button class="btn" id="mj-close" autofocus>完成</button></header><div class="mj-dialog-content"><p>设置在下一局生效。底分 1 分，积分仅记录本地对局。</p><div class="mj-options" id="mj-options"></div><p id="mj-stats"></p><button class="btn" id="mj-new">重新开始</button><details open><summary>玩法与计分</summary><div id="mj-rules"></div></details><details><summary>本局记录与结算</summary><div id="mj-record"></div></details><div id="mj-credits"></div></div></dialog>`;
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
  const credits=document.querySelector('body > .site-footer');if(credits)$('mj-credits').appendChild(credits);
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
  const ruleText=`<p>仅万、筒、条各 36 张，共 108 张；不可吃。换三张须同花色，所有人按同一随机方向交换，然后定缺。定缺牌优先打完，手中还有定缺牌不能碰、杠、胡。</p><p>胡牌为四组顺子／刻子加一对将，或七对。碰后直接出牌，杠后从牌尾补牌；补杠可抢，暗杠不可抢。胡优先于碰杠，支持一炮多响。胡牌者退出后续摸打与杠分，剩余玩家继续，三家胡牌或牌墙摸完结束。</p><p>平胡 0 番（1 分），碰碰胡 1 番，七对 2 番；清一色加 2 番，每根（四张相同牌）加 1 番，四副碰杠的金钩钓再加 1 番。龙七对按七对加根，清七对等组合按对应项目相加，不重复计基础牌型。</p><p>杠上花、杠上炮、抢杠胡、海底捞月／海底炮各加 1 番。自摸按设置加 1 番或每家加 1 底分。胡分＝2 的番数次方，先封顶，自摸加底在封顶后加 1。点炮由点炮者付，自摸由尚未胡牌者各付。</p><p>点杠收放杠者 2 分，及时补杠收其余未胡牌者各 1 分，暗杠各 2 分。补杠必须在自己的摸牌回合；非当次摸到的补杠只计根，不收杠分。抢杠成功不成立杠、不收杠分。</p><p>呼叫转移开启时，杠后第一张弃牌被胡，将最近一次杠收入转给胡家；一炮多响平均分，余分从距点炮家最近者分起。已转移杠款不再退税，连续杠只转移最近一杠。</p><p>流局先查花猪：仍有定缺牌者向每位非花猪（含已胡牌者）赔封顶分。再查大叫：未胡、非花猪且未听牌者，赔给未胡听牌者最大的牌面胡分，不加自摸及临时胡牌时机番。最后退税：未听牌者及花猪退还未转移的全部杠收入。已胡牌、听牌者不退税。三家胡牌正常结束不查叫。</p><p>过手胡：放弃点炮／抢杠胡后，本人下次摸牌前不得再胡相同或更低封顶番的点炮。过碰：放弃碰后，本人下次摸牌前不可再碰杠该牌。牌墙剩最后四张时能胡必须胡；牌墙空时不可再杠。听牌按自身牌张不超过四张判断，不要求牌墙仍有该牌。</p><p>可选番型：将对（全 2、5、8 的对对胡）3 番，将七对 4 番，带幺九（每组及将都含 1 或 9）2 番，基础取最高；门清、中张各加 1 番。门清允许暗杠；中张不含 1、9。天胡为庄家首张未出、无人碰杠时胡牌，地胡为闲家胡庄家第一张弃牌且无人碰杠，各加 5 番，仍受封顶限制。</p><p>第一局随机庄家；下一局首位胡牌者坐庄，一炮多响按出牌顺序取首位；无人胡牌原庄继续。你胡牌后可观看电脑打完。进度自动保存，刷新可续局。</p><p>本游戏采用上述明确场规；四川各地玩法有差异。规则参考 <a href="https://www.gametea.com/games/sichuangmajiang.html" target="_blank" rel="noopener noreferrer">游戏茶苑血战到底</a>，换三张及可选项以本页说明为准。</p>`;
  $('mj-rules').innerHTML=ruleText;
  function openSettings(){stop();$('mj-options').innerHTML=`<label>封顶番数<select id="mj-cap">${[3,4,5,6].map(n=>`<option value="${n}" ${data.settings.cap===n?'selected':''}>${n} 番（${2**n} 分）</option>`).join('')}</select></label><label>自摸计分<select id="mj-self-draw"><option value="fan" ${data.settings.selfDraw==='fan'?'selected':''}>自摸加番</option><option value="point" ${data.settings.selfDraw==='point'?'selected':''}>自摸加底</option></select></label>`+[['exchange','换三张'],['transfer','呼叫转移'],['extra','幺九将对'],['menqing','门清加番'],['zhongzhang','中张加番'],['tiandi','天地胡']].map(([k,l])=>`<label class="mj-check"><input type="checkbox" data-setting="${k}" ${data.settings[k]?'checked':''}>${l}</label>`).join('');
    $('mj-options').querySelectorAll('input,select').forEach(el=>{el.disabled=blocked;el.onchange=()=>{if(!canWrite())return;if(el.id==='mj-cap')data.settings.cap=Number(el.value);else if(el.id==='mj-self-draw')data.settings.selfDraw=el.value;else data.settings[el.dataset.setting]=el.checked;persist();};});
    $('mj-stats').textContent='完成 '+data.stats.games+' 局 · 胡牌 '+data.stats.wins+' 局 · 累计 '+data.stats.points+' 分 · 单局最高 '+data.best.score+' 分';
    const record=$('mj-record');record.replaceChildren();if(!state)record.textContent='尚未开始对局。';else {const summary=document.createElement('p');summary.textContent='本局：'+state.rules.cap+' 番封顶，自摸'+(state.rules.selfDraw==='fan'?'加番':'加底')+'；'+(state.rules.exchange?'换三张':'不换三张')+'。';record.appendChild(summary);const list=document.createElement('ol');state.ledger.forEach(x=>{const li=document.createElement('li');li.textContent=names[x.from]+' → '+names[x.to]+'：'+x.amount+' 分（'+x.reason+'）';list.appendChild(li);});record.appendChild(list);const events=document.createElement('details'),title=document.createElement('summary');title.textContent='摸打记录';events.appendChild(title);state.events.forEach(t=>{const p=document.createElement('p');p.textContent=t.replace(/第([1-4])家/g,(_,n)=>names[Number(n)-1]);events.appendChild(p);});record.appendChild(events);}
    $('mj-new').disabled=blocked;dialog.showModal();}
  $('mj-settings').onclick=openSettings;$('mj-start-settings').onclick=openSettings;$('mj-close').onclick=()=>dialog.close();dialog.addEventListener('close',()=>{renderActions();schedule();});
  $('mj-start').onclick=start;$('mj-new').onclick=()=>{dialog.close();if(!state||state.phase==='ended')start();else M.confirm({title:'重新开始本局？',copy:'当前未完成的牌局将被放弃，累计战绩保留。',confirmLabel:'放弃并重新开始',cancelLabel:'继续对局',onConfirm:start});};
  // 公共确认弹窗关闭（取消或 Escape）后恢复电脑回合。
  new MutationObserver(()=>schedule()).observe(document.body,{childList:true});
  $('mj-export').onclick=()=>{const blob=new Blob([raw||''],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='四川麻将-原存档.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  $('mj-reload').onclick=()=>location.reload();$('mj-temporary').onclick=()=>{stop();temporary=true;blocked=false;data=fallback();state=null;notice='临时游戏不会覆盖原存档，关闭页面后进度丢失。';render();};
  settle();if(state&&!blocked)persist();render();schedule();
})(window.App,window.SCMahjong);
