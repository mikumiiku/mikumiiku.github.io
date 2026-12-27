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
  hintSpan.textContent = 'Godot 4.4 制作 · 全本地运行 · 存档仅保存在当前浏览器';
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

  // 点击外层舞台帮助 iframe 获取键盘焦点
  stage.addEventListener('click', function () {
    if (frame.contentWindow) frame.contentWindow.focus();
  });
  frame.addEventListener('load', function () {
    try { frame.contentWindow.focus(); } catch (e) { /* 忽略 */ }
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
