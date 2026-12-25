(function (M, E, AI) {
  'use strict';
  var stage = M.stage('connect6'), savegame = M.savegame('connect6');
  var source = new URL(document.currentScript.src), workerURL = new URL('connect6-worker.js' + source.search, source);
  var key = M.store.PREFIX + 'connect6:main', data, session, state, readonly = false, conflict = false;
  var worker = null, cancelFallback = null, watchdog = null, stepTimer = null, request = 0, busy = '';
  var preview = -1, hints = [], cursor = 180, review = null, animatedIndex = -1, winAnimatedKey = '', activeTab = 'setup';
  var rawBefore = null, focusBefore = null, mounted = false;
  var names = { noob: '菜', medium: '中等马', god: '神' };
  var STAR_POINTS = new Set([60, 66, 72, 174, 180, 186, 288, 294, 300]);

  stage.closest('.game-shell').classList.add('c6-shell');
  document.getElementById('hud').hidden = true;
  stage.classList.add('c6-stage');
  stage.innerHTML = `
    <div class="c6-notice" id="c6-notice" role="status" hidden><span id="c6-notice-text"></span><button class="btn" id="c6-reload" type="button" hidden>加载最新进度</button><button class="btn" id="c6-export" type="button" hidden>导出原存档</button></div>
    <div class="c6-layout">
      <section class="c6-play" aria-label="六子棋对局">
        <div class="c6-players">
          <div class="c6-player" id="c6-black"><span class="c6-disc black" aria-hidden="true"></span><div><b id="c6-black-name"></b><span>黑棋 · 首手 1 子</span></div></div>
          <div class="c6-turn"><div class="c6-turn-meta"><span id="c6-count">0 子</span><span class="c6-pips" id="c6-pips" aria-hidden="true"><i class="c6-pip"></i><i class="c6-pip"></i></span></div><div class="c6-status" id="c6-status" role="status" aria-live="polite"></div></div>
          <div class="c6-player" id="c6-white"><span class="c6-disc white" aria-hidden="true"></span><div><b id="c6-white-name"></b><span>白棋 · 每手 2 子</span></div></div>
          <button class="btn c6-settings-trigger" id="c6-open-settings" type="button" aria-label="设置" title="设置" aria-haspopup="dialog" aria-controls="c6-settings-dialog"><span class="ti" style="--icon:url(/static/vendor/bootstrap-icons/gear.svg${source.search})" aria-hidden="true"></span></button>
        </div>
        <div class="c6-board-area">
          <div class="c6-board-frame">
            <div class="c6-axis c6-axis-top" aria-hidden="true"></div>
            <div class="c6-axis c6-axis-left" aria-hidden="true"></div>
            <div class="c6-board" id="c6-board" role="grid" aria-label="19 行 19 列六子棋棋盘" aria-rowcount="19" aria-colcount="19" aria-describedby="c6-status"></div>
            <svg class="c6-line" viewBox="0 0 19 19" aria-hidden="true"><line id="c6-win-line" hidden /></svg>
          </div>
          <div class="c6-precision" id="c6-precision" role="status" hidden><div><b id="c6-precision-coord"></b><span>局部放大</span></div><div class="c6-loupe" id="c6-loupe" aria-hidden="true"></div></div>
          <div class="c6-board-controls" id="c6-board-controls" hidden><button class="btn" id="c6-cancel-preview" type="button">取消选择</button><button class="btn primary" id="c6-confirm" type="button">确认落子</button></div>
          <div class="c6-review" id="c6-review-controls" hidden><button class="btn" data-review="first" type="button">开局</button><button class="btn" data-review="prev" type="button">上一步</button><span id="c6-review-count"></span><button class="btn" data-review="next" type="button">下一步</button><button class="btn" data-review="last" type="button">末手</button><button class="btn" data-review="exit" type="button">结束复盘</button></div>
        </div>
        <aside class="c6-controls" aria-label="对局控制与难度设置">
          <section class="c6-panel-block c6-session-actions">
            <div class="c6-block-head"><h3 class="c6-block-title">本局操作</h3></div>
            <div class="c6-actions">
              <button class="btn" id="c6-undo" type="button">悔棋</button>
              <button class="btn" id="c6-hint" type="button">提示一步</button>
              <button class="btn" id="c6-review" type="button" hidden>复盘本局</button>
            </div>
          </section>
          <section class="c6-panel-block">
            <div class="c6-block-head"><h3 class="c6-block-title">对局配置</h3></div>
            <div class="c6-field-group">
              <span class="c6-field-label">对战方式</span>
              <div class="c6-seg" role="group" aria-label="对战方式">
                <button class="c6-seg-btn" type="button" data-setting="mode" data-value="ai">人机对战</button>
                <button class="c6-seg-btn" type="button" data-setting="mode" data-value="local">同屏双人</button>
              </div>
            </div>
            <div class="c6-ai-settings">
              <div class="c6-field-group">
                <span class="c6-field-label">电脑难度</span>
                <div class="c6-seg" role="group" aria-label="电脑难度">
                  <button class="c6-seg-btn" type="button" data-setting="level" data-level="noob" data-value="noob">菜</button>
                  <button class="c6-seg-btn" type="button" data-setting="level" data-level="medium" data-value="medium">中等马</button>
                  <button class="c6-seg-btn" type="button" data-setting="level" data-level="god" data-value="god">神</button>
                </div>
              </div>
              <div class="c6-field-group" style="margin-top:10px">
                <span class="c6-field-label">我的执棋</span>
                <div class="c6-seg" role="group" aria-label="我的执棋">
                  <button class="c6-seg-btn" type="button" data-setting="color" data-value="black">黑先</button>
                  <button class="c6-seg-btn" type="button" data-setting="color" data-value="white">白后</button>
                  <button class="c6-seg-btn" type="button" data-setting="color" data-value="random">随机</button>
                </div>
              </div>
            </div>
            <p class="c6-pending-tip" id="c6-pending-tip" hidden></p>
            <button class="btn primary c6-new" id="c6-new" type="button">开始新局</button>
          </section>
        </aside>
      </section>
    </div>

    <dialog class="c6-settings-dialog" id="c6-settings-dialog" aria-labelledby="c6-settings-title">
      <header class="c6-modal-head">
        <div>
          <h2 id="c6-settings-title">六子棋设置</h2>
          <p class="c6-modal-sub">配置难度、执棋方式与棋盘偏好，仅保存于本机</p>
        </div>
        <button class="c6-icon-close" id="c6-close-settings" type="button" aria-label="关闭设置" autofocus>
          <span class="ti" style="--icon:url(/static/vendor/bootstrap-icons/x-lg.svg${source.search})" aria-hidden="true"></span>
        </button>
      </header>
      <div class="c6-tabs" role="tablist" aria-label="设置分区">
        <button class="c6-tab active" type="button" role="tab" data-tab="setup" aria-selected="true">对局设置</button>
        <button class="c6-tab" type="button" role="tab" data-tab="records" aria-selected="false">战绩棋谱</button>
        <button class="c6-tab" type="button" role="tab" data-tab="rules" aria-selected="false">规则说明</button>
      </div>
      <div class="c6-settings-scroll">
        <p class="c6-settings-notice" id="c6-settings-notice" role="status" hidden></p>

        <div class="c6-tab-panel" data-panel="setup">
          <div>
            <p class="c6-section-label">电脑难度</p>
            <div class="c6-tier-cards" role="group" aria-label="选择电脑难度">
              <button class="c6-tier-card" type="button" data-setting="level" data-level="noob" data-value="noob">
                <span class="c6-tier-top"><span class="c6-tier-name">菜</span><span class="c6-tier-tag">入门</span></span>
                <span class="c6-tier-desc">零深度前瞻，偶尔漏防，适合轻松上手</span>
              </button>
              <button class="c6-tier-card" type="button" data-setting="level" data-level="medium" data-value="medium">
                <span class="c6-tier-top"><span class="c6-tier-name">中等马</span><span class="c6-tier-tag">进阶</span></span>
                <span class="c6-tier-desc">精准单双威胁攻防 + 浅层双子搜索</span>
              </button>
              <button class="c6-tier-card" type="button" data-setting="level" data-level="god" data-value="god">
                <span class="c6-tier-top"><span class="c6-tier-name">神</span><span class="c6-tier-tag">神经+算杀</span></span>
                <span class="c6-tier-desc">GPU 训练残差网 + NNUE + 连续双杀 TSS</span>
              </button>
            </div>
          </div>

          <div>
            <p class="c6-section-label">对局模式</p>
            <div class="c6-field-group">
              <div class="c6-seg" role="group" aria-label="对战方式">
                <button class="c6-seg-btn" type="button" data-setting="mode" data-value="ai">人机对战</button>
                <button class="c6-seg-btn" type="button" data-setting="mode" data-value="local">同屏双人</button>
              </div>
            </div>
            <div class="c6-ai-settings-modal" style="margin-top:10px">
              <div class="c6-seg" role="group" aria-label="我的执棋">
                <button class="c6-seg-btn" type="button" data-setting="color" data-value="black">黑棋先手</button>
                <button class="c6-seg-btn" type="button" data-setting="color" data-value="white">白棋后手</button>
                <button class="c6-seg-btn" type="button" data-setting="color" data-value="random">随机执棋</button>
              </div>
            </div>
          </div>

          <div>
            <p class="c6-section-label">棋盘与交互</p>
            <div class="c6-setting-row">
              <div class="c6-setting-info"><strong>显示手数</strong><span>在棋子上标注第几子落点</span></div>
              <label class="c6-switch"><input type="checkbox" id="c6-numbers"><span class="c6-switch-track"></span></label>
            </div>
            <div class="c6-setting-row" style="flex-direction:column;align-items:stretch;gap:10px">
              <div class="c6-setting-info"><strong>落子确认与局部放大</strong><span>自动模式下仅触屏设备启用 5×5 放大确认</span></div>
              <div class="c6-seg" role="group" aria-label="落子确认">
                <button class="c6-seg-btn" type="button" data-setting="confirm" data-value="auto">自动</button>
                <button class="c6-seg-btn" type="button" data-setting="confirm" data-value="always">始终确认</button>
                <button class="c6-seg-btn" type="button" data-setting="confirm" data-value="never">直接落子</button>
              </div>
            </div>
          </div>
        </div>

        <div class="c6-tab-panel" data-panel="records" hidden>
          <div id="c6-stats"></div>
          <div class="c6-history-wrap">
            <div class="c6-history-head"><span>本局棋谱</span><span id="c6-game-kind"></span></div>
            <p class="c6-small" id="c6-history-empty">尚未落子</p>
            <ol class="c6-history" id="c6-history" aria-label="落子记录"></ol>
          </div>
        </div>

        <div class="c6-tab-panel" data-panel="rules" hidden>
          <div class="c6-rules-list">
            <div class="c6-rule-item"><h4>六子棋规则</h4><p>19×19 棋盘。开局黑棋先落 1 子，之后白、黑双方轮流每回合各落 2 子。横、竖或斜向先连成 6 颗及以上同色棋子立即获胜（即使在回合第 1 子达成也立刻结束）；棋盘下满无人获胜为和棋。</p></div>
            <div class="c6-rule-item"><h4>三档电脑强度</h4><p><strong>菜</strong>为入门随机陪练；<strong>中等马</strong>具备完整即胜与威胁防守和浅层搜索；<strong>神</strong>搭载本地 RTX 3060 训练的 2D 残差卷积网络 + Pattern NNUE 模型，配合连续双威胁算杀（TSS/VC2）与 Alpha-Beta 深度搜索，全程在浏览器 Web Worker 本地计算。</p></div>
            <div class="c6-rule-item"><h4>操作与战绩</h4><p>键盘支持方向键移位、Enter / 空格落子、Escape 取消预览。使用悔棋或提示的对局单独记为辅助局，不计入无辅助最佳连胜；未完成对局不计胜负。</p></div>
          </div>
          <div id="c6-credits"></div>
        </div>
      </div>
      <footer class="c6-modal-foot">
        <span class="c6-modal-foot-note" id="c6-modal-foot-note">偏好已自动保存</span>
        <div class="c6-modal-foot-actions">
          <button class="btn" id="c6-modal-done" type="button">完成</button>
          <button class="btn primary" id="c6-modal-apply" type="button">应用并开新局</button>
        </div>
      </footer>
    </dialog>

    <dialog class="c6-dialog" id="c6-dialog" aria-labelledby="c6-dialog-title">
      <h2 id="c6-dialog-title">开始新局？</h2>
      <p>当前对局尚未结束，开始新局将替换现有棋局，未完成的对局不计胜负。</p>
      <div class="c6-actions">
        <button class="btn" id="c6-cancel-new" type="button" autofocus>继续本局</button>
        <button class="btn primary" id="c6-accept-new" type="button">开始新局</button>
      </div>
    </dialog>`;

  function el(id) { return document.getElementById('c6-' + id); }
  var boardEl = el('board'), settingsDialog = el('settings-dialog'), cells = [];
  var footer = document.querySelector('.site-footer');
  if (footer) el('credits').appendChild(footer);

  function setTab(name) {
    activeTab = name;
    settingsDialog.querySelectorAll('[data-tab]').forEach(function (t) {
      var on = t.dataset.tab === name;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', String(on));
    });
    settingsDialog.querySelectorAll('[data-panel]').forEach(function (p) {
      p.hidden = p.dataset.panel !== name;
    });
  }
  settingsDialog.querySelectorAll('[data-tab]').forEach(function (t) {
    t.addEventListener('click', function () { setTab(t.dataset.tab); });
  });

  function closeSettings() { if (settingsDialog.open) settingsDialog.close(); }
  el('open-settings').addEventListener('click', function () {
    gesture = null; pointers.clear();
    setTab(activeTab);
    settingsDialog.showModal();
  });
  el('close-settings').addEventListener('click', closeSettings);
  el('modal-done').addEventListener('click', closeSettings);
  el('modal-apply').addEventListener('click', function () {
    closeSettings();
    if (conflict) return;
    newGame();
    revealBoard();
  });
  settingsDialog.addEventListener('click', function (event) {
    if (event.target === settingsDialog) closeSettings();
  });
  settingsDialog.addEventListener('close', function () { el('open-settings').focus({ preventScroll: true }); });

  var fitFrame = 0;
  function fitBoard() {
    cancelAnimationFrame(fitFrame);
    fitFrame = requestAnimationFrame(function () {
      if (stage.classList.contains('unified-stage')) return;
      var controls = el('board-controls'), reviewControls = el('review-controls'), precision = el('precision');
      var noticeHeight = el('notice').hidden ? 0 : el('notice').offsetHeight + 12;
      var bottom = (controls.hidden ? 0 : controls.offsetHeight + 10) + (precision.hidden ? 0 : precision.offsetHeight + 10);
      if (!reviewControls.hidden) bottom += reviewControls.offsetHeight + 10;
      var width = stage.clientWidth, height = stage.clientHeight - noticeHeight;
      var side = window.matchMedia('(min-width: 900px), (min-width: 700px) and (max-height: 500px)').matches;
      stage.classList.toggle('c6-side-info', side);
      var size = Math.floor(side ? Math.max(260, Math.min(width - 332, height - 84 - bottom)) : Math.min(width, Math.max(260, window.innerHeight - 24)));
      stage.style.setProperty('--c6-size', size + 'px');
    });
  }
  var fitObserver = new ResizeObserver(fitBoard);
  [stage, stage.querySelector('.c6-players'), el('notice'), el('board-controls'), el('review-controls'), el('precision')].forEach(function (node) { fitObserver.observe(node); });
  window.addEventListener('resize', fitBoard);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fitBoard);

  for (var y = 0; y < 19; y++) {
    var row = document.createElement('div'); row.className = 'c6-row'; row.setAttribute('role', 'row');
    for (var x = 0; x < 19; x++) {
      var i = y * 19 + x, cell = document.createElement('div');
      cell.className = 'c6-cell'; cell.id = 'c6-cell-' + i; cell.dataset.index = i;
      cell.setAttribute('role', 'gridcell'); cell.setAttribute('aria-rowindex', y + 1); cell.setAttribute('aria-colindex', x + 1); cell.tabIndex = -1;
      if (STAR_POINTS.has(i)) cell.classList.add('star');
      var stone = document.createElement('span'); stone.className = 'c6-stone'; stone.setAttribute('aria-hidden', 'true'); cell.appendChild(stone);
      row.appendChild(cell); cells.push(cell);
    }
    boardEl.appendChild(row);
    var topAxis = document.createElement('span'); topAxis.textContent = E.COLS[y]; stage.querySelector('.c6-axis-top').appendChild(topAxis);
    var leftAxis = document.createElement('span'); leftAxis.textContent = 19 - y; stage.querySelector('.c6-axis-left').appendChild(leftAxis);
  }

  function needsConfirm() {
    if (data.settings.confirm === 'always') return true;
    if (data.settings.confirm === 'never') return false;
    return M.platform.isTouch;
  }
  function hasPendingGameChange() {
    if (!session) return false;
    return session.settings.mode !== data.settings.mode ||
      (data.settings.mode === 'ai' && (session.settings.level !== data.settings.level || session.settings.color !== data.settings.color));
  }

  function raw() { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function notice(message, reload, backup) {
    if (readonly) { backup = true; if (!message.includes('原存档')) message += ' 原存档已保留，当前为临时对局，可导出原存档备份。'; }
    el('notice').hidden = false; el('notice-text').textContent = message;
    el('settings-notice').hidden = false; el('settings-notice').textContent = message + ' 关闭设置后可查看提示和处理选项。';
    el('reload').hidden = !reload; el('export').hidden = !backup; fitBoard();
  }
  function defaults() {
    return { best: { streak: 0 }, stats: { buckets: {} }, settings: { mode: 'ai', level: 'medium', color: 'black', confirm: 'auto', numbers: false }, session: null };
  }
  function settingsValid(s) {
    return s && ['ai', 'local'].includes(s.mode) && Object.hasOwn(names, s.level) && ['black', 'white', 'random'].includes(s.color) && ['auto', 'always', 'never'].includes(s.confirm) && typeof s.numbers === 'boolean';
  }
  function validate(d) {
    if (!d || !settingsValid(d.settings) || !d.best || !Number.isInteger(d.best.streak) || d.best.streak < 0 || !d.stats || !d.stats.buckets || typeof d.stats.buckets !== 'object' || Array.isArray(d.stats.buckets)) throw new Error('存档结构无效');
    Object.entries(d.stats.buckets).forEach(function (entry) {
      if (!['ai:noob', 'ai:medium', 'ai:god', 'local'].includes(entry[0])) return;
      ['wins', 'losses', 'draws', 'assisted', 'streak'].forEach(function (k) { if (!Number.isInteger(entry[1][k]) || entry[1][k] < 0) throw new Error('战绩无效'); });
    });
    if (d.session !== null) {
      var s = d.session;
      if (!s || typeof s.id !== 'string' || !settingsValid(s.settings) || ![1, 2].includes(s.human) || typeof s.assisted !== 'boolean' || typeof s.settled !== 'boolean') throw new Error('对局信息无效');
      var rep = E.replay(s.moves);
      if (s.result !== rep.result || (s.settled && s.result === null)) throw new Error('对局结果不一致');
    }
  }
  function syncSettings() {
    var s = data.settings;
    stage.querySelectorAll('[data-setting]').forEach(function (btn) {
      var k = btn.dataset.setting, v = btn.dataset.value;
      var active = String(s[k]) === v;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    el('numbers').checked = s.numbers;
    var isAI = s.mode === 'ai';
    stage.querySelector('.c6-ai-settings').hidden = !isAI;
    stage.querySelector('.c6-ai-settings-modal').hidden = !isAI;
    var pending = hasPendingGameChange() && session && session.moves.length > 0 && state && state.result === null;
    var tip = el('pending-tip');
    tip.hidden = !pending;
    if (pending) {
      tip.textContent = isAI
        ? '已选「' + names[s.level] + '」，点击下方「开始新局」立即生效'
        : '已切换为同屏双人，点击下方「开始新局」立即生效';
    }
    el('modal-foot-note').textContent = pending ? '对局配置已变更，开新局生效' : '偏好已自动保存';
  }

  function applySetting(prop, value) {
    if (conflict) return;
    if (data.settings[prop] === value) return;
    data.settings = Object.assign({}, data.settings, (function () { var o = {}; o[prop] = value; return o; })());
    preview = -1;
    // If game hasn't started yet (0 moves) or is already over, apply game-level setting immediately!
    var isGameProp = prop === 'mode' || prop === 'level' || prop === 'color';
    if (isGameProp && session && (session.moves.length === 0 || state.result !== null)) {
      newGame();
      syncSettings();
      return;
    }
    save();
    syncSettings();
    render();
  }

  stage.querySelectorAll('[data-setting]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      applySetting(btn.dataset.setting, btn.dataset.value);
    });
  });
  el('numbers').addEventListener('change', function () {
    applySetting('numbers', el('numbers').checked);
  });

  function load() {
    cancel(); conflict = false; readonly = false; review = null; rawBefore = raw();
    el('notice').hidden = true; el('settings-notice').hidden = true;
    try {
      if (rawBefore !== null) {
        var envelope = JSON.parse(rawBefore);
        if (!envelope || !Number.isInteger(envelope.v) || envelope.v < 1 || !envelope.d) throw new Error('存档无法解析');
      }
      var loaded = savegame.load();
      if (loaded.fromFuture) throw new Error('存档来自更新版本');
      data = loaded.data; validate(data);
    } catch (e) {
      readonly = true; data = defaults(); notice('原存档无法读取，已保留。当前仅进行临时对局，可导出原存档备份。', false, true);
    }
    if (M.store.backendKind() !== 'local' && !readonly) notice('浏览器未开放本地存储，本次进度在关闭页面后不会保留。');
    session = data.session;
    if (!session) newGame();
    else { state = E.replay(session.moves); preview = -1; hints = []; cursor = session.moves.at(-1) ?? 180; settle(); syncSettings(); render(); schedule(); }
    mounted = true;
  }
  function save() {
    if (readonly || conflict) return false;
    if (M.store.backendKind() === 'local' && raw() !== rawBefore) { lockConflict(); return false; }
    data.session = session;
    if (!savegame.save(data)) { notice('无法保存进度，请检查浏览器存储空间；当前仍可继续对局。'); return false; }
    rawBefore = raw(); return true;
  }
  function lockConflict() {
    conflict = true; cancel(); preview = -1; hints = [];
    notice('另一页面已更新本局，已暂停操作，避免覆盖进度。请加载最新进度。', true);
    if (session) render();
  }
  function cancel() {
    request++; if (worker) worker.terminate(); worker = null;
    if (cancelFallback) cancelFallback(); cancelFallback = null;
    clearTimeout(watchdog); clearTimeout(stepTimer); stepTimer = null; busy = '';
  }
  function newGame() {
    if (conflict) return;
    cancel(); review = null; preview = -1; hints = []; cursor = 180; winAnimatedKey = '';
    var human = data.settings.color === 'random' ? (Math.random() < .5 ? 1 : 2) : data.settings.color === 'white' ? 2 : 1;
    session = { id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2), settings: Object.assign({}, data.settings), human: human, moves: [], assisted: false, result: null, settled: false };
    data.session = session; state = E.replay([]); save(); syncSettings(); render(); schedule();
  }
  function settle() {
    if (session.result === null || session.settled) return;
    var k = session.settings.mode === 'local' ? 'local' : 'ai:' + session.settings.level;
    var b = data.stats.buckets[k] || { wins: 0, losses: 0, draws: 0, assisted: 0, streak: 0 };
    if (session.assisted) { b.assisted++; b.streak = 0; }
    else {
      var win = session.result === (session.settings.mode === 'ai' ? session.human : 1);
      if (session.result === 0) b.draws++; else if (win) b.wins++; else b.losses++;
      b.streak = win ? b.streak + 1 : 0;
      if (session.settings.mode === 'ai') data.best.streak = Math.max(data.best.streak, b.streak);
    }
    data.stats.buckets[k] = b; session.settled = true; save();
  }
  function canMove() { return !conflict && review === null && state.result === null && !busy && (session.settings.mode === 'local' || state.turn === session.human); }
  function commit(i, skipSchedule) {
    if (conflict) return false;
    var next = E.play(session.moves, i); if (!next) return false;
    session.moves.push(i); state = next; session.result = state.result; preview = -1; cursor = i; animatedIndex = i;
    hints = hints.filter(function (h) { return h !== i; });
    if (state.turn !== session.human || state.result !== null) hints = [];
    settle(); save(); syncSettings(); render();
    if (!skipSchedule) schedule();
    return true;
  }
  function select(i) {
    if (!E.valid(i)) return;
    cursor = i;
    if (canMove() && !state.board[i]) {
      if (needsConfirm()) { preview = i; render(); }
      else commit(i);
    } else render();
  }
  function schedule() {
    if (!conflict && state.result === null && session.settings.mode === 'ai' && state.turn !== session.human) compute('move');
  }
  function compute(kind) {
    cancel(); busy = kind; preview = -1;
    var token = request, gameID = session.id, snapshot = session.moves.slice(), fallbackUsed = false;
    render();
    function receive(moveList) {
      if (request !== token || session.id !== gameID || conflict || session.moves.length !== snapshot.length) return;
      if (!Array.isArray(moveList) || !moveList.length || !E.valid(moveList[0]) || state.board[moveList[0]]) { fallback(); return; }
      clearTimeout(watchdog);
      if (worker) { worker.terminate(); worker = null; }
      if (kind === 'hint') {
        busy = '';
        hints = moveList.filter(function (p, idx) { return E.valid(p) && !state.board[p] && moveList.indexOf(p) === idx; }).slice(0, state.stonesLeft);
        if (hints.length) cursor = hints[0];
        render();
        return;
      }
      var p1 = moveList[0], p2 = moveList.length > 1 ? moveList[1] : -1;
      if (p2 >= 0 && state.stonesLeft === 2) {
        var ok1 = commit(p1, true);
        if (!ok1 || state.result !== null || state.turn === session.human) { busy = ''; render(); return; }
        stepTimer = setTimeout(function () {
          if (request !== token || session.id !== gameID || conflict) return;
          busy = '';
          if (E.valid(p2) && !state.board[p2]) commit(p2);
          else schedule();
        }, 260);
      } else {
        busy = '';
        commit(p1);
      }
    }
    function fallback() {
      if (request !== token || fallbackUsed) return;
      fallbackUsed = true;
      if (worker) worker.terminate(); worker = null; clearTimeout(watchdog);
      notice('电脑搜索暂不可用，已切换为快速搜索，本局可继续游玩。');
      cancelFallback = AI.fallback(snapshot, kind === 'hint' ? 'medium' : session.settings.level, receive);
    }
    try {
      worker = new Worker(workerURL);
      worker.onmessage = function (event) {
        var r = event.data;
        if (r.game !== gameID || r.request !== token) return;
        if (r.error) fallback(); else receive(r.moves);
      };
      worker.onerror = function (event) { event.preventDefault(); fallback(); };
      var lv = kind === 'hint' ? 'god' : session.settings.level;
      worker.postMessage({ game: gameID, request: token, moves: snapshot, level: lv });
      watchdog = setTimeout(fallback, ({ noob: 2000, medium: 4000, god: 8000 }[lv] || 5000));
    } catch (e) { fallback(); }
  }
  function undoTarget() {
    var len = session.moves.length;
    if (!len) return -1;
    if (session.settings.mode === 'local') return len - 1;
    if (state.result === null && state.turn === session.human && state.stonesLeft === 1 && E.colorAt(len - 1) === session.human) {
      return len - 1;
    }
    var i = len - 1;
    while (i >= 0 && E.colorAt(i) !== session.human) i--;
    if (i < 0) return -1;
    while (i > 0 && E.colorAt(i - 1) === session.human) i--;
    return i;
  }
  function undo() {
    if (conflict || review !== null || state.result !== null) return;
    var to = undoTarget();
    if (to < 0) return;
    cancel(); session.moves.length = to; session.assisted = true; state = E.replay(session.moves); session.result = null;
    hints = []; preview = -1; cursor = session.moves.at(-1) ?? 180; save(); syncSettings(); render();
  }
  function resultText() {
    if (state.result === 0) return '本局和棋';
    if (session.settings.mode === 'local') return state.result === 1 ? '黑棋获胜' : '白棋获胜';
    return state.result === session.human ? '你赢了' : '电脑获胜';
  }
  function renderLoupe(view) {
    var precisionEl = el('precision'), show = preview >= 0 && needsConfirm() && review === null && state.result === null;
    precisionEl.hidden = !show;
    if (!show) return;
    el('precision-coord').textContent = E.coord(preview);
    var loupe = el('loupe'); loupe.replaceChildren();
    var px = preview % 19, py = Math.floor(preview / 19);
    for (var dy = -2; dy <= 2; dy++) {
      for (var dx = -2; dx <= 2; dx++) {
        var xx = px + dx, yy = py + dy, pt = document.createElement('div');
        pt.className = 'c6-loupe-point';
        if (xx < 0 || xx >= 19 || yy < 0 || yy >= 19) pt.classList.add('outside');
        else {
          var v = view.board[yy * 19 + xx];
          if (v === 1) pt.classList.add('black'); else if (v === 2) pt.classList.add('white');
          if (dx === 0 && dy === 0) pt.classList.add('selected');
        }
        loupe.appendChild(pt);
      }
    }
  }
  var historyKey = '';
  function render() {
    if (!state) return;
    var displayed = review === null ? session.moves : session.moves.slice(0, review), view = E.replay(displayed), indices = new Map();
    displayed.forEach(function (i, n) { indices.set(i, n + 1); });
    var enabled = canMove(), lastSet = new Set(E.lastTurnStones(displayed)), winningOrder = new Map(), hintSet = new Set(hints);
    view.line.forEach(function (idx, ord) { winningOrder.set(idx, ord); });
    var justIdx = review === null ? animatedIndex : -1;
    animatedIndex = -1;
    boardEl.classList.toggle('c6-enabled', enabled); boardEl.dataset.turn = state.turn;
    boardEl.setAttribute('aria-busy', busy ? 'true' : 'false');
    cells.forEach(function (cell, i) {
      cell.classList.toggle('black', view.board[i] === 1); cell.classList.toggle('white', view.board[i] === 2);
      cell.classList.toggle('last', lastSet.has(i));
      var isWin = winningOrder.has(i);
      cell.classList.toggle('winning', isWin);
      if (isWin) cell.style.setProperty('--win-order', winningOrder.get(i));
      else cell.style.removeProperty('--win-order');
      if (i === justIdx) {
        cell.classList.remove('just-placed');
        void cell.offsetWidth;
        cell.classList.add('just-placed');
      } else if (!view.board[i]) {
        cell.classList.remove('just-placed');
      }
      cell.classList.toggle('preview', i === preview); cell.classList.toggle('suggested', hintSet.has(i));
      cell.tabIndex = i === cursor ? 0 : -1;
      cell.setAttribute('aria-selected', i === preview ? 'true' : 'false');
      cell.setAttribute('aria-label', E.coord(i) + '，' + (view.board[i] ? (view.board[i] === 1 ? '黑棋' : '白棋') + '，第 ' + indices.get(i) + ' 子' : '空位') + (hintSet.has(i) ? '，建议落点' : ''));
      cell.firstChild.textContent = data.settings.numbers && view.board[i] ? indices.get(i) : '';
    });
    var lineEl = el('win-line'); lineEl.toggleAttribute('hidden', !view.line.length); lineEl.style.display = view.line.length ? '' : 'none';
    if (view.line.length) {
      var a = view.line[0], b = view.line.at(-1);
      var x1 = a % 19 + .5, y1 = Math.floor(a / 19) + .5, x2 = b % 19 + .5, y2 = Math.floor(b / 19) + .5;
      var lineLen = Math.hypot(x2 - x1, y2 - y1).toFixed(3);
      lineEl.setAttribute('x1', x1); lineEl.setAttribute('y1', y1);
      lineEl.setAttribute('x2', x2); lineEl.setAttribute('y2', y2);
      lineEl.style.strokeDasharray = lineLen;
      lineEl.style.setProperty('--line-len', lineLen);
      var wKey = session.id + ':' + view.line.join(',');
      if (wKey !== winAnimatedKey) {
        winAnimatedKey = wKey;
        lineEl.classList.remove('draw');
        void lineEl.getBoundingClientRect();
        lineEl.classList.add('draw');
      }
    } else {
      winAnimatedKey = '';
      lineEl.classList.remove('draw');
    }
    var aiLabel = '电脑 · ' + names[session.settings.level];
    el('black-name').textContent = session.settings.mode === 'local' ? '黑棋玩家' : session.human === 1 ? '你' : aiLabel;
    el('white-name').textContent = session.settings.mode === 'local' ? '白棋玩家' : session.human === 2 ? '你' : aiLabel;
    var activeBlack = state.result === null && view.turn === 1;
    var activeWhite = state.result === null && view.turn === 2;
    el('black').classList.toggle('active', activeBlack);
    el('white').classList.toggle('active', activeWhite);
    el('black').classList.toggle('thinking', busy === 'move' && activeBlack);
    el('white').classList.toggle('thinking', busy === 'move' && activeWhite);
    var pipsEl = el('pips');
    if (pipsEl) {
      var showPips = state.result === null && review === null;
      pipsEl.hidden = !showPips;
      if (showPips) {
        var totalInTurn = displayed.length === 0 ? 1 : 2;
        var pips = pipsEl.children;
        for (var pi = 0; pi < pips.length; pi++) {
          pips[pi].hidden = pi >= totalInTurn;
          pips[pi].className = 'c6-pip ' + (view.turn === 1 ? 'black' : 'white') + (pi < view.stonesLeft ? ' filled' : '');
        }
      }
    }
    el('count').textContent = displayed.length + ' 子 · 第 ' + view.turnNumber + ' 回合';
    var turnPrompt = (state.turn === 1 ? '轮到黑棋' : '轮到白棋') + '（还需 ' + state.stonesLeft + ' 子）';
    var text = conflict ? '对局已暂停，请加载最新进度'
      : review !== null ? '复盘 · 第 ' + review + ' / ' + session.moves.length + ' 子'
      : state.result !== null ? resultText() + (session.assisted ? ' · 辅助对局' : '')
      : busy === 'hint' ? '正在计算建议落点…'
      : busy ? names[session.settings.level] + ' 正在思考…'
      : preview >= 0 ? '待确认 ' + E.coord(preview) + '（还需 ' + state.stonesLeft + ' 子）'
      : hints.length ? '建议 ' + hints.map(E.coord).join(' / ')
      : turnPrompt;
    el('status').textContent = text;
    el('undo').disabled = conflict || review !== null || state.result !== null || undoTarget() < 0;
    el('hint').hidden = session.settings.mode === 'local'; el('hint').disabled = !enabled;
    var showConfirm = needsConfirm() && state.result === null && review === null;
    el('board-controls').hidden = !showConfirm;
    el('confirm').disabled = !enabled || preview < 0;
    el('cancel-preview').disabled = preview < 0;
    renderLoupe(view);
    el('review').hidden = state.result === null || review !== null; el('review').disabled = conflict;
    el('review-controls').hidden = review === null;
    el('review-count').textContent = (review ?? 0) + ' / ' + session.moves.length;
    stage.querySelectorAll('[data-review]').forEach(function (button) {
      button.disabled = conflict || (['first', 'prev'].includes(button.dataset.review) && review === 0) || (['last', 'next'].includes(button.dataset.review) && review === session.moves.length);
    });
    el('new').disabled = conflict;
    el('game-kind').textContent = session.settings.mode === 'local' ? '同屏双人' : '人机 · ' + names[session.settings.level];

    var nextHistoryKey = session.id + ':' + session.moves.join(',') + ':' + review;
    if (nextHistoryKey !== historyKey) {
      var historyEl = el('history'), nearBottom = historyEl.scrollHeight - historyEl.scrollTop - historyEl.clientHeight < 35;
      historyEl.replaceChildren();
      session.moves.forEach(function (i, n) {
        var item = document.createElement('li');
        item.textContent = (n + 1) + '. ' + (E.colorAt(n) === 1 ? '黑' : '白') + ' ' + E.coord(i);
        if (review !== null && n >= review) item.className = 'c6-future';
        if (review === n + 1) item.className = 'c6-current';
        historyEl.appendChild(item);
      });
      el('history-empty').hidden = session.moves.length > 0;
      if (nearBottom && review === null) historyEl.scrollTop = historyEl.scrollHeight;
      if (review !== null) { var cur = historyEl.querySelector('.c6-current'); if (cur) historyEl.scrollTop = Math.max(0, cur.offsetTop - historyEl.offsetTop - historyEl.clientHeight / 2); }
      historyKey = nextHistoryKey;
    }

    var statsEl = el('stats');
    statsEl.replaceChildren();
    var hero = document.createElement('div'); hero.className = 'c6-stat-hero';
    hero.innerHTML = '<span>人机最佳连胜</span><b>' + data.best.streak + '</b>';
    statsEl.appendChild(hero);
    var grid = document.createElement('div'); grid.className = 'c6-stat-grid'; grid.style.marginTop = '10px';
    ['ai:noob', 'ai:medium', 'ai:god', 'local'].forEach(function (k) {
      var b = data.stats.buckets[k] || { wins: 0, losses: 0, draws: 0, assisted: 0 };
      var card = document.createElement('div'); card.className = 'c6-stat-card';
      var title = k === 'local' ? '同屏双人' : '电脑 · ' + names[k.split(':')[1]];
      var line = k === 'local'
        ? '黑胜 ' + b.wins + ' · 白胜 ' + b.losses + ' · 和 ' + b.draws
        : '胜 ' + b.wins + ' · 负 ' + b.losses + ' · 和 ' + b.draws + (b.assisted ? ' · 辅助 ' + b.assisted : '');
      card.innerHTML = '<b>' + title + '</b><span>' + line + '</span>';
      grid.appendChild(card);
    });
    statsEl.appendChild(grid);
    fitBoard();
  }

  var pointers = new Set(), gesture = null;
  function nearest(event) {
    var rect = boardEl.getBoundingClientRect(), x = Math.floor((event.clientX - rect.left) / rect.width * 19), y = Math.floor((event.clientY - rect.top) / rect.height * 19);
    return x >= 0 && x < 19 && y >= 0 && y < 19 ? y * 19 + x : -1;
  }
  boardEl.addEventListener('pointerdown', function (event) {
    if (event.button !== 0) return;
    pointers.add(event.pointerId);
    if (pointers.size > 1) { if (gesture) gesture.cancelled = true; return; }
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, cancelled: !event.isPrimary };
  });
  window.addEventListener('pointerdown', function (event) { if (gesture && event.pointerId !== gesture.id) gesture.cancelled = true; });
  window.addEventListener('pointermove', function (event) {
    if (gesture && event.pointerId === gesture.id && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8) gesture.cancelled = true;
  });
  window.addEventListener('pointerup', function (event) {
    pointers.delete(event.pointerId);
    if (!gesture || event.pointerId !== gesture.id) return;
    var g = gesture; gesture = null;
    if (g.cancelled || Math.hypot(event.clientX - g.x, event.clientY - g.y) > 8) return;
    var i = nearest(event);
    if (i >= 0) { select(i); if (event.pointerType === 'mouse') cells[cursor].focus({ preventScroll: true }); }
  });
  window.addEventListener('pointercancel', function (event) { pointers.delete(event.pointerId); if (gesture) gesture.cancelled = true; });
  window.addEventListener('blur', function () { gesture = null; pointers.clear(); });
  boardEl.addEventListener('click', function (event) { if (event.detail === 0) { var cell = event.target.closest('.c6-cell'); if (cell) select(Number(cell.dataset.index)); } });
  boardEl.addEventListener('focusin', function (event) { var c = event.target.closest('.c6-cell'); if (c) cursor = Number(c.dataset.index); });
  boardEl.addEventListener('keydown', function (event) {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    var x = cursor % 19, y = Math.floor(cursor / 19), next = cursor;
    if (event.key === 'ArrowLeft') next = y * 19 + Math.max(0, x - 1);
    else if (event.key === 'ArrowRight') next = y * 19 + Math.min(18, x + 1);
    else if (event.key === 'ArrowUp') next = Math.max(0, y - 1) * 19 + x;
    else if (event.key === 'ArrowDown') next = Math.min(18, y + 1) * 19 + x;
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!event.repeat) {
        if (preview === cursor && needsConfirm() && canMove()) commit(preview);
        else select(cursor);
      }
      return;
    }
    else if (event.key === 'Escape') { preview = -1; render(); return; }
    else return;
    event.preventDefault(); cursor = next; render(); cells[cursor].focus({ preventScroll: true });
  });

  function revealBoard() { boardEl.closest('.c6-board-area').scrollIntoView({ block: 'nearest', behavior: 'instant' }); }
  el('undo').addEventListener('click', function () { undo(); revealBoard(); });
  el('hint').addEventListener('click', function () { if (canMove()) { revealBoard(); session.assisted = true; save(); if (!conflict) compute('hint'); } });
  el('confirm').addEventListener('click', function () { if (canMove() && preview >= 0) commit(preview); });
  el('cancel-preview').addEventListener('click', function () { preview = -1; render(); });
  el('review').addEventListener('click', function () { if (state.result !== null) { review = session.moves.length; render(); revealBoard(); } });
  stage.querySelectorAll('[data-review]').forEach(function (button) { button.addEventListener('click', function () {
    if (conflict || review === null) return;
    var action = button.dataset.review;
    review = action === 'exit' ? null : action === 'first' ? 0 : action === 'last' ? session.moves.length : Math.max(0, Math.min(session.moves.length, review + (action === 'prev' ? -1 : 1)));
    render(); if (review === null) el('review').focus({ preventScroll: true });
  }); });
  function closeDialog() { el('dialog').close(); }
  el('dialog').addEventListener('close', function () { if (focusBefore && focusBefore.isConnected && focusBefore.getClientRects().length) focusBefore.focus(); else el('open-settings').focus(); });
  el('new').addEventListener('click', function () {
    if (conflict) return;
    if (session.moves.length && state.result === null) { focusBefore = document.activeElement; el('dialog').showModal(); }
    else { newGame(); revealBoard(); }
  });
  el('cancel-new').addEventListener('click', closeDialog);
  el('accept-new').addEventListener('click', function () { closeDialog(); newGame(); revealBoard(); });
  el('reload').addEventListener('click', load);
  el('export').addEventListener('click', function () {
    var url = URL.createObjectURL(new Blob([rawBefore || ''], { type: 'application/json' }));
    var a = document.createElement('a'); a.href = url; a.download = 'connect6-original-save.json'; a.click(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  });
  window.addEventListener('storage', function (event) { if (mounted && (event.key === key || event.key === null) && raw() !== rawBefore) lockConflict(); });
  window.addEventListener('pagehide', cancel);
  window.addEventListener('pageshow', function (event) { if (event.persisted) { if (raw() !== rawBefore) lockConflict(); else { render(); schedule(); } } });
  load();
})(window.App, window.Connect6Engine, window.Connect6AI);
