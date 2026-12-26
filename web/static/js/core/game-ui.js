/* 游戏页共用：控制分层、统一极简设置弹窗（弹簧分段 + 平滑开关）与自适应舞台。 */
(function () {
  'use strict';
  var stage = document.getElementById('stage');
  if (!stage) return;
  var game = stage.dataset.game, shell = stage.closest('.game-shell');
  var ver = new URL(document.currentScript.src).search;
  var header = document.querySelector('.site-header'), actions = document.querySelector('.header-actions');

  function icon(button, name, label) {
    if (!button) return;
    label = label || button.textContent.trim();
    button.setAttribute('aria-label', label); button.title = label;
    button.classList.add('game-icon-button');
    button.innerHTML = '<span class="ti" aria-hidden="true" style="--icon:url(/static/vendor/bootstrap-icons/' + name + '.svg' + ver + ')"></span>';
  }
  function move(selector, target) {
    var node = document.querySelector(selector);
    if (node && target) target.appendChild(node);
    return node;
  }

  // 把页头返回按钮与游戏名统一移入公共页头
  var back = shell.querySelector('.back-link');
  if (back) {
    icon(back, 'arrow-right', '全部游戏');
    back.classList.add('game-back');
    header.insertBefore(back, actions);
  }
  var titleRow = shell.querySelector('.game-title-row');
  if (titleRow) header.insertBefore(titleRow, actions);
  shell.querySelectorAll('.gomoku-back-row, .go-back-row, .c6-back-row').forEach(function (row) { row.remove(); });

  // 六子棋有独立专注下棋布局与极简设置弹窗，不重复创建 #game-settings
  if (game === 'connect6') {
    document.body.classList.add('is-game');
    window.addEventListener('keydown', function (event) {
      if (document.querySelector('dialog[open]')) event.stopImmediatePropagation();
    }, true);
    return;
  }

  document.body.classList.add('is-game');
  stage.classList.add('unified-stage');
  stage.classList.remove('gm-side-info', 'go-side-info');

  // 将任意设置弹窗里的 <select> 与 checkbox 升级为弹簧分段条与滑动开关，并统一顶栏 × + 底栏「完成」
  function upgradeControls(root) {
    if (!root) return;
    root.querySelectorAll('select:not([data-ui-seg])').forEach(function (sel) {
      var opts = Array.prototype.slice.call(sel.options);
      if (opts.length < 2 || opts.length > 5) return;
      sel.dataset.uiSeg = '1';
      sel.hidden = true;
      var seg = document.createElement('div');
      seg.className = 'ui-seg';
      seg.style.setProperty('--seg-count', opts.length);
      seg.setAttribute('role', 'group');
      var thumb = document.createElement('span');
      thumb.className = 'ui-seg-thumb';
      thumb.setAttribute('aria-hidden', 'true');
      seg.appendChild(thumb);
      var buttons = opts.map(function (opt, idx) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'ui-seg-btn';
        b.textContent = opt.textContent;
        b.dataset.value = opt.value;
        b.addEventListener('click', function () {
          if (sel.value === opt.value) return;
          sel.value = opt.value;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          sync();
        });
        seg.appendChild(b);
        return b;
      });
      function sync() {
        var idx = Math.max(0, opts.findIndex(function (o) { return o.value === sel.value; }));
        seg.style.setProperty('--seg-idx', idx);
        buttons.forEach(function (b, i) {
          var on = i === idx;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', String(on));
        });
      }
      sel.addEventListener('change', sync);
      sel.parentNode.insertBefore(seg, sel.nextSibling);
      sel._uiSegSync = sync;
      sync();
    });
    root.querySelectorAll('label:not([data-ui-sw])').forEach(function (lbl) {
      var cb = lbl.querySelector('input[type="checkbox"]');
      if (!cb) return;
      lbl.dataset.uiSw = '1';
      lbl.classList.add('ui-switch-row');
      var text = lbl.textContent.trim();
      lbl.textContent = '';
      var span = document.createElement('span');
      span.textContent = text;
      var track = document.createElement('span');
      track.className = 'ui-switch-track';
      track.setAttribute('aria-hidden', 'true');
      lbl.appendChild(span);
      lbl.appendChild(cb);
      lbl.appendChild(track);
    });
  }

  function enhanceDialog(dlg) {
    if (!dlg || dlg.dataset.uiEnhanced) return;
    dlg.dataset.uiEnhanced = '1';
    var head = dlg.querySelector('header');
    if (head) {
      var oldClose = head.querySelector('button');
      if (oldClose) {
        oldClose.className = 'ui-icon-close';
        oldClose.setAttribute('aria-label', '关闭设置');
        oldClose.innerHTML = '<span class="ti" aria-hidden="true" style="--icon:url(/static/vendor/bootstrap-icons/x-lg.svg' + ver + ')"></span>';
      }
    }
    if (!dlg.querySelector('.ui-modal-foot')) {
      var foot = document.createElement('footer');
      foot.className = 'ui-modal-foot';
      var done = document.createElement('button');
      done.type = 'button';
      done.className = 'btn primary';
      done.textContent = '完成';
      done.addEventListener('click', function () { dlg.close(); });
      foot.appendChild(done);
      dlg.appendChild(foot);
    }
    dlg.addEventListener('click', function (event) {
      if (event.target === dlg) dlg.close();
    });
    upgradeControls(dlg);
    new MutationObserver(function () {
      upgradeControls(dlg);
      dlg.querySelectorAll('select[data-ui-seg]').forEach(function (s) { if (s._uiSegSync) s._uiSegSync(); });
    }).observe(dlg, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
  }

  var dialog, content, trigger;
  var prefix = game === 'gomoku' ? 'gm' : game === 'go' ? 'go' : null;
  if (prefix) {
    dialog = document.getElementById(prefix + '-settings-dialog');
    content = dialog.querySelector('.' + prefix + '-settings-scroll > aside');
    trigger = document.getElementById(prefix + '-open-settings');
    var settings = move(prefix === 'gm' ? '.gm-controls .gm-settings' : '.go-new-settings', content);
    if (settings) content.prepend(settings);
    move('#' + prefix + '-review', content);
    move('#' + prefix + '-resign', content);
    icon(document.getElementById(prefix + '-undo'), 'arrow-counterclockwise');
    [prefix + '-new', prefix + '-accept-new'].forEach(function (id) {
      var button = document.getElementById(id);
      if (!button) return;
      button.addEventListener('click', function () {
        var others = Array.prototype.some.call(document.querySelectorAll('dialog[open]'), function (open) { return open !== dialog; });
        if (!others) dialog.close();
      });
    });
    enhanceDialog(dialog);
  } else if (game !== 'sandstrike') {
    dialog = document.createElement('dialog');
    dialog.className = 'game-settings'; dialog.id = 'game-settings';
    dialog.setAttribute('aria-labelledby', 'game-settings-title');
    dialog.innerHTML = '<header><h2 id="game-settings-title">设置</h2><button type="button" class="ui-icon-close" autofocus></button></header><div class="game-settings-content"></div>';
    stage.appendChild(dialog); content = dialog.lastElementChild;
    trigger = document.createElement('button'); trigger.type = 'button'; trigger.className = 'btn';
    trigger.setAttribute('aria-haspopup', 'dialog'); trigger.setAttribute('aria-controls', dialog.id);
    icon(trigger, 'gear', '设置');
    trigger.addEventListener('click', function () { dialog.showModal(); });
    dialog.querySelector('header button').addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('close', function () { trigger.focus({ preventScroll: true }); });
    if (game === 'chess') {
      var sidebar = stage.querySelector('.chess-sidebar');
      sidebar.appendChild(trigger);
      ['.chess-new-section', '#chess-resign'].forEach(function (selector) { move(selector, content); });
      stage.querySelectorAll('.chess-history-section, .chess-help, #chess-export').forEach(function (n) { n.hidden = true; });
      icon(document.getElementById('chess-undo'), 'arrow-counterclockwise');
      icon(document.getElementById('chess-flip'), 'arrow-down-up');
      document.getElementById('chess-new').addEventListener('click', function () { dialog.close(); });
      document.getElementById('chess-resign').addEventListener('click', function () { dialog.close(); });
    } else {
      document.getElementById('hud').appendChild(trigger);
      move('[data-hud="best"]', content);
      move('#btn-restart', content);
      document.getElementById('btn-restart').addEventListener('click', function () { dialog.close(); });
    }
    enhanceDialog(dialog);
  }

  if (game === 'sandstrike') {
    var fpsObserver = new MutationObserver(function () {
      stage.querySelectorAll('[data-move]:not(.game-icon-button)').forEach(function (button) {
        var rotations = { KeyW: -90, KeyA: 180, KeyS: 90, KeyD: 0 };
        icon(button, 'arrow-right', button.getAttribute('aria-label'));
        button.firstElementChild.style.transform = 'rotate(' + rotations[button.dataset.move] + 'deg)';
      });
    });
    fpsObserver.observe(stage, { childList: true, subtree: true });
  }
  icon(document.getElementById('tetris-pause'), 'pause');
  if (game === 'snake' || game === 'swipe') {
    var pause = document.createElement('button'); pause.type = 'button'; pause.className = 'btn';
    icon(pause, 'pause', '暂停游戏');
    document.getElementById('hud').appendChild(pause);
    function syncPause() { pause.disabled = !!stage.querySelector('.overlay'); }
    new MutationObserver(syncPause).observe(stage, { childList: true }); syncPause();
    pause.addEventListener('click', function () {
      window.App.manualPause = !window.App.manualPause;
      var paused = window.App.manualPause;
      pause.setAttribute('aria-pressed', String(paused));
      icon(pause, paused ? 'play' : 'pause', paused ? '继续游戏' : '暂停游戏');
      window.App.announce(paused ? '已暂停' : '继续游戏', true);
    });
  }

  // 原生弹窗中的按键不能同时驱动背景游戏。
  window.addEventListener('keydown', function (event) {
    if (document.querySelector('dialog[open]')) event.stopImmediatePropagation();
  }, true);

  var frame = stage.querySelector('.gm-board-frame, .go-board-frame, .chess-frame');
  var play = stage.querySelector('.gm-play, .go-play, .chess-play');
  var controls = stage.querySelector('.gm-controls, .go-controls, .chess-sidebar');
  var layout = stage.querySelector('.gm-layout, .go-layout, .chess-layout');
  var raf = 0;
  function fit() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(function () {
      var rect = stage.getBoundingClientRect();
      if (frame) {
        var wide = window.innerWidth >= 700;
        stage.classList.toggle('game-side-controls', wide);
        var width = Math.max(80, rect.width - (wide ? 208 : 0));
        if (game === 'chess') {
          var chessLayout = stage.querySelector('.chess-layout');
          var chessCol = chessLayout ? chessLayout.clientWidth - 344 : 0;
          if (chessCol > 80) width = Math.min(width, chessCol);
        }
        var notice = stage.querySelector('.gm-notice, .go-notice, .chess-notice');
        var height = rect.height - (notice && !notice.hidden ? notice.offsetHeight + 8 : 0);
        if (!wide) height -= controls.offsetHeight + 8;
        var overhead = play.getBoundingClientRect().height - frame.getBoundingClientRect().height;
        var size = Math.floor(Math.max(80, Math.min(width, height - overhead - 4)));
        play.style.width = size + 'px';
        stage.style.setProperty('--gm-size', size + 'px'); stage.style.setProperty('--go-size', size + 'px');
        stage.classList.toggle('gm-compact', size < 340); stage.classList.toggle('go-compact', size < 340);
      } else if (game !== 'sandstrike') {
        var area = shell.getBoundingClientRect();
        var top = stage.getBoundingClientRect().top;
        var available = Math.max(80, area.bottom - top);
        var width = shell.clientWidth;
        if (game === 'tetris') {
          var tetrisWide = window.innerWidth >= 700;
          stage.classList.toggle('game-tetris-wide', tetrisWide);
          var boardWidth = Math.max(40, Math.min((available - 16 - (tetrisWide ? 0 : 80)) / 2, width - (tetrisWide ? 248 : 16)));
          stage.style.width = (boardWidth + 16) + 'px';
          stage.querySelector('.tetris-wrap > .canvas-frame canvas').style.setProperty('width', boardWidth + 'px');
          stage.querySelector('.tetris-wrap > .canvas-frame canvas').style.setProperty('height', boardWidth * 2 + 'px');
        } else if (game === 'squek') {
          stage.style.width = Math.max(80, width) + 'px';
        } else {
          var extra = stage.querySelector('.swipe-meta');
          var size = Math.floor(Math.min(width, available - (extra ? extra.offsetHeight + 14 : 0)));
          stage.style.width = Math.max(80, size) + 'px';
        }
      }
    });
  }
  if (frame) {
    layout.appendChild(controls);
    controls.classList.add('game-live-controls');
    var observer = new ResizeObserver(fit);
    [stage, play, controls].forEach(function (node) { observer.observe(node); });
  } else {
    new ResizeObserver(fit).observe(shell);
  }
  window.addEventListener('resize', fit);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);
  fit();
})();
