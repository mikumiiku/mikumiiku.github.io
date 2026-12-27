/* 蘑菇大陆（Godot Web 第一关）集成脚本：
 * - 在 #stage 内嵌 /games/mario-level1/ 独立 Godot Web 页面；
 * - 接收 Godot postMessage 事件，同步外层 HUD 并通过 M.store 统一存档；
 * - Godot 游戏内部不直接读写 localStorage，遵守全站单一存档契约。
 */
(function (M) {
  'use strict';

  var stage = M.stage('mario');
  var GODOT_URL = '/games/mario-level1/';

  stage.innerHTML = '';
  var wrap = document.createElement('div');
  wrap.className = 'mario-wrap';

  var frame = document.createElement('iframe');
  frame.className = 'mario-frame';
  frame.src = GODOT_URL;
  frame.title = '蘑菇大陆 · 第一关';
  frame.allow = 'autoplay; fullscreen; gamepad';
  frame.allowFullscreen = true;
  frame.loading = 'eager';
  wrap.appendChild(frame);

  stage.appendChild(wrap);

  var bar = document.createElement('div');
  bar.className = 'mario-toolbar';
  var hintSpan = document.createElement('span');
  hintSpan.textContent = '方向键 / A·D 移动，空格 / W / ↑ / Z 跳跃 · 中文输入法请按 Shift 切英文后再玩';
  var actions = document.createElement('div');
  actions.className = 'mario-toolbar-actions';

  var fsBtn = document.createElement('button');
  fsBtn.type = 'button';
  fsBtn.textContent = '全屏游玩';
  fsBtn.addEventListener('click', function () {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else if (wrap.requestFullscreen) {
      wrap.requestFullscreen().then(function () {
        if (frame.contentWindow) frame.contentWindow.focus();
      }).catch(function () { M.toast('当前浏览器不支持全屏'); });
    }
  });

  var openLink = document.createElement('a');
  openLink.href = GODOT_URL;
  openLink.target = '_blank';
  openLink.rel = 'noopener';
  openLink.textContent = '独立页面';

  actions.appendChild(fsBtn);
  actions.appendChild(openLink);
  bar.appendChild(hintSpan);
  bar.appendChild(actions);
  stage.parentNode.insertBefore(bar, stage.nextSibling);

  // 顶部 HUD 与本地最佳成绩
  M.hud.label('score', '金币');
  M.hud.score(0);
  var bestText = M.store.bestText('mario', 'main');
  M.hud.best(bestText || '暂无纪录');

  function updateBest(coins) {
    try {
      var st = M.store.load('mario', 'main');
      if (st.fromFuture) return;
      var best = st.data.best.coins || 0;
      if (coins > best) {
        M.store.update('mario', 'main', function (d) {
          d.best.coins = Math.max(d.best.coins || 0, coins);
        });
      }
      var text = M.store.bestText('mario', 'main');
      if (text) M.hud.best(text);
    } catch (e) { /* 存档异常不阻塞游戏 */ }
  }

  // 页头「重新开始」按钮：通知 iframe 内重开本关
  M.onRestart(function () {
    try {
      var win = frame.contentWindow;
      if (win && typeof win.marioBridge === 'function') {
        win.marioBridge('restart');
      } else {
        frame.src = GODOT_URL;
      }
      frame.contentWindow.focus();
    } catch (e) {
      frame.src = GODOT_URL;
    }
  });

  // 键盘焦点与首次按键接管：确保未点中画布或刚点过工具栏按钮时，方向+跳跃能同时生效
  function focusGame() {
    try {
      if (!frame.contentWindow) return;
      frame.contentWindow.focus();
      var doc = frame.contentWindow.document;
      var canvas = doc && (doc.getElementById('canvas') || doc.querySelector('canvas'));
      if (canvas && canvas.focus) canvas.focus({ preventScroll: true });
    } catch (e) { /* 跨源或未加载完成时忽略 */ }
  }

  function stageInView() {
    var r = wrap.getBoundingClientRect();
    return r.bottom > 140 && r.top < (window.innerHeight || 800) - 60;
  }

  var forwardedKeys = {};
  var GAME_KEY_CODES = {
    ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1,
    Space: 1, KeyA: 1, KeyD: 1, KeyW: 1, KeyZ: 1, KeyJ: 1, KeyR: 1
  };

  function forwardKeyToFrame(type, ev) {
    try {
      if (!frame.contentWindow || !frame.contentWindow.document) return;
      var canvas = frame.contentWindow.document.getElementById('canvas');
      if (!canvas) return;
      var evt = new KeyboardEvent(type, {
        key: ev.key, code: ev.code, keyCode: ev.keyCode, which: ev.which,
        bubbles: true, cancelable: true
      });
      // Godot Web 的键盘监听器只绑定在 canvas 元素上，必须派发到 canvas
      canvas.dispatchEvent(evt);
    } catch (e) { /* 忽略 */ }
  }

  window.addEventListener('keydown', function (ev) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.defaultPrevented) return;
    if (document.activeElement === frame || !GAME_KEY_CODES[ev.code]) return;
    if (!stageInView()) return;
    // 游戏区域在视野内而焦点不在 iframe（例如刚点了按钮或还没点过游戏）：
    // 阻止空格滚动页面/误触按钮，把焦点交给游戏，并把这一次按键同步转发进去。
    ev.preventDefault();
    forwardedKeys[ev.code] = true;
    focusGame();
    forwardKeyToFrame('keydown', ev);
  }, true);

  window.addEventListener('keyup', function (ev) {
    if (!forwardedKeys[ev.code]) return;
    delete forwardedKeys[ev.code];
    if (document.activeElement !== frame) {
      forwardKeyToFrame('keyup', ev);
    } else {
      // 焦点在按下后已进入 iframe，松开事件大概率直接到达 iframe；兜底再补一次 keyup 防卡键
      forwardKeyToFrame('keyup', ev);
    }
  }, true);

  window.addEventListener('blur', function () {
    Object.keys(forwardedKeys).forEach(function (code) {
      forwardKeyToFrame('keyup', { key: '', code: code, keyCode: 0, which: 0 });
      delete forwardedKeys[code];
    });
  });

  wrap.addEventListener('pointerdown', function () { focusGame(); });
  stage.addEventListener('click', function () { focusGame(); });
  frame.addEventListener('load', function () {
    setTimeout(focusGame, 300);
  });

  window.addEventListener('message', function (ev) {
    if (ev.origin !== window.location.origin) return;
    var data = ev.data;
    if (!data || data.source !== 'mario-level1') return;

    if (typeof data.coins === 'number') {
      M.hud.score(data.coins);
      updateBest(data.coins);
    }

    try {
      if (data.type === 'restart') {
        M.store.update('mario', 'main', function (d) { d.stats.plays = (d.stats.plays || 0) + 1; });
      } else if (data.type === 'death') {
        M.store.update('mario', 'main', function (d) { d.stats.deaths = (d.stats.deaths || 0) + 1; });
      } else if (data.type === 'stomp') {
        M.store.update('mario', 'main', function (d) { d.stats.stomps = (d.stats.stomps || 0) + 1; });
      } else if (data.type === 'win') {
        M.store.update('mario', 'main', function (d) {
          d.stats.wins = (d.stats.wins || 0) + 1;
          if (data.time > 0 && (!(d.best.time > 0) || data.time < d.best.time)) {
            d.best.time = data.time;
          }
          d.best.coins = Math.max(d.best.coins || 0, data.coins || 0);
        });
        var t = M.store.bestText('mario', 'main');
        if (t) M.hud.best(t);
        M.toast('恭喜通关！金币 ' + (data.coins || 0) + ' 枚');
      }
    } catch (e) { /* 存储失败不影响游玩 */ }
  });

  // 首次进入视为一次游玩
  try {
    M.store.update('mario', 'main', function (d) { d.stats.plays = (d.stats.plays || 0) + 1; });
  } catch (e) { /* 忽略 */ }
})(window.App);
