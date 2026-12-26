/* 全站程序化器物微音效（纯 Web Audio API，零外部音频依赖）。
 * 风格：温润木石、纸张轻拂与克制机械触感；默认开启，可在页头一键静音。 */
(function (M) {
  'use strict';
  if (!M) return;

  var ctx = null;
  var noiseBuf = null;
  var enabled = true;

  function loadPref() {
    try {
      var st = M.store && M.store.load('app', 'appearance');
      if (st && !st.fromFuture && st.data && typeof st.data.sound === 'boolean') {
        enabled = st.data.sound;
      }
    } catch (e) { /* 忽略存储异常 */ }
  }
  loadPref();

  function getCtx() {
    if (!enabled) return null;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      try { ctx = new AC(); } catch (e) { return null; }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function getNoise(ac) {
    if (noiseBuf && noiseBuf.sampleRate === ac.sampleRate) return noiseBuf;
    var len = Math.floor(ac.sampleRate * 0.08);
    var buf = ac.createBuffer(1, len, ac.sampleRate);
    var ch = buf.getChannelData(0);
    for (var i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
    noiseBuf = buf;
    return buf;
  }

  function jitter(v, amt) {
    return v * (1 + (Math.random() * 2 - 1) * (amt || 0.03));
  }

  function tone(ac, opts) {
    var t0 = ac.currentTime + (opts.delay || 0);
    var dur = opts.dur || 0.05;
    var osc = ac.createOscillator();
    var gain = ac.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(opts.f0, t0);
    if (opts.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.f1), t0 + dur);
    var vol = opts.vol || 0.05;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + (opts.attack || 0.003));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.01);
  }

  function noise(ac, opts) {
    var t0 = ac.currentTime + (opts.delay || 0);
    var dur = opts.dur || 0.025;
    var src = ac.createBufferSource();
    src.buffer = getNoise(ac);
    var flt = ac.createBiquadFilter();
    flt.type = opts.filter || 'bandpass';
    flt.frequency.setValueAtTime(opts.freq || 2000, t0);
    flt.Q.setValueAtTime(opts.q || 1.4, t0);
    var gain = ac.createGain();
    gain.gain.setValueAtTime(opts.vol || 0.04, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(flt);
    flt.connect(gain);
    gain.connect(ac.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.01);
  }

  var SCALE = [523.25, 587.33, 659.25, 783.99, 880.00, 1046.50, 1174.66, 1318.51, 1567.98];

  var sfx = {
    enabled: function () { return enabled; },
    set: function (on) {
      enabled = !!on;
      try {
        if (M.store) M.store.update('app', 'appearance', function (d) { d.sound = enabled; });
      } catch (e) { /* 忽略存储异常 */ }
      syncBtn();
      window.dispatchEvent(new CustomEvent('soundchange', { detail: { enabled: enabled } }));
    },
    toggle: function () {
      sfx.set(!enabled);
      if (enabled) sfx.switchClick(true);
    },
    /* 轻触微响：普通按钮、导航、分段选项 */
    click: function () {
      var ac = getCtx(); if (!ac) return;
      tone(ac, { f0: jitter(960, 0.04), f1: 520, dur: 0.022, vol: 0.036 });
      noise(ac, { freq: 2800, q: 2.2, dur: 0.012, vol: 0.018 });
    },
    /* 建筑直角滑轨开关声 */
    switchClick: function (on) {
      var ac = getCtx(); if (!ac) return;
      if (on) {
        tone(ac, { f0: 660, f1: 920, dur: 0.032, vol: 0.048 });
        noise(ac, { freq: 3200, q: 2.5, dur: 0.014, vol: 0.022 });
      } else {
        tone(ac, { f0: 640, f1: 440, dur: 0.032, vol: 0.042 });
        noise(ac, { freq: 2100, q: 2.2, dur: 0.014, vol: 0.018 });
      }
    },
    /* 落子木石共振：围棋 / 五子棋 / 六子棋 / 国际象棋 */
    stone: function (heavy) {
      var ac = getCtx(); if (!ac) return;
      var base = heavy ? 172 : 210;
      tone(ac, { f0: jitter(base, 0.05), f1: base * 0.48, dur: 0.068, vol: 0.095, type: 'triangle' });
      tone(ac, { f0: jitter(1380, 0.06), f1: 680, dur: 0.018, vol: 0.042 });
      noise(ac, { freq: jitter(2500, 0.08), q: 1.6, dur: 0.016, vol: 0.05 });
    },
    /* 纸牌轻拂 / 翻牌：记忆翻牌 / 扑克 / 麻将 */
    card: function () {
      var ac = getCtx(); if (!ac) return;
      noise(ac, { filter: 'highpass', freq: jitter(1900, 0.08), q: 0.9, dur: 0.032, vol: 0.042 });
      tone(ac, { f0: jitter(340, 0.05), f1: 180, dur: 0.028, vol: 0.032 });
    },
    /* 轻步滑动 / 翻格：2048 移动 / 扫雷翻开 */
    step: function () {
      var ac = getCtx(); if (!ac) return;
      noise(ac, { filter: 'bandpass', freq: jitter(1600, 0.1), q: 1.2, dur: 0.022, vol: 0.024 });
      tone(ac, { f0: jitter(420, 0.05), f1: 280, dur: 0.024, vol: 0.022 });
    },
    /* 合并 / 连击 / 得分：克制五声音阶木琴泛音 */
    merge: function (level) {
      var ac = getCtx(); if (!ac) return;
      var idx = Math.max(0, Math.min(SCALE.length - 1, Number(level) || 0));
      var f = jitter(SCALE[idx], 0.012);
      tone(ac, { f0: f, f1: f * 0.996, dur: 0.14, vol: 0.055, type: 'sine' });
      tone(ac, { f0: f * 2, f1: f * 1.99, dur: 0.07, vol: 0.018, type: 'triangle' });
    },
    /* 便签贴纸 / 画笔取色 */
    note: function () {
      var ac = getCtx(); if (!ac) return;
      noise(ac, { filter: 'bandpass', freq: 2200, q: 1.1, dur: 0.028, vol: 0.03 });
      tone(ac, { f0: jitter(580, 0.04), f1: 760, dur: 0.038, vol: 0.036 });
    },
    /* 胜出：清雅和弦琶音 */
    win: function () {
      var ac = getCtx(); if (!ac) return;
      [523.25, 659.25, 783.99, 1174.66].forEach(function (f, i) {
        tone(ac, { f0: f, dur: 0.24, vol: 0.05, delay: i * 0.065, type: 'sine' });
      });
    },
    /* 失利 / 踩雷：低沉收敛木鸣 */
    lose: function () {
      var ac = getCtx(); if (!ac) return;
      tone(ac, { f0: 293.66, f1: 220, dur: 0.14, vol: 0.06, type: 'triangle' });
      tone(ac, { f0: 220, f1: 164.81, dur: 0.22, vol: 0.055, delay: 0.09, type: 'triangle' });
    },
  };

  /* 页头声音开关同步 */
  var btn = document.getElementById('sound-toggle');
  function syncBtn() {
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(enabled));
    btn.setAttribute('aria-label', enabled ? '关闭页面音效' : '开启页面音效');
    btn.title = enabled ? '关闭音效' : '开启音效';
    btn.classList.toggle('is-muted', !enabled);
  }
  syncBtn();
  if (btn) {
    btn.addEventListener('click', function () { sfx.toggle(); });
  }

  /* 全站通用控件轻触委派（不干扰已有自定义音效的游戏元素） */
  document.addEventListener('pointerdown', function (e) {
    if (!enabled || e.button > 0) return;
    var el = e.target && e.target.closest && e.target.closest(
      'button:not(:disabled), .placard, .site-nav a, .recent-item'
    );
    if (!el || el.id === 'sound-toggle' || el.dataset.sfx === 'none') return;
    if (el.classList.contains('mem-card') || el.classList.contains('mine-cell') || el.classList.contains('mj-hand-tile') || el.classList.contains('dd-card')) return;
    if (el.classList.contains('theme-toggle')) {
      sfx.switchClick(document.documentElement.dataset.theme !== 'dark');
      return;
    }
    sfx.click();
  }, { passive: true });

  document.addEventListener('change', function (e) {
    if (!enabled) return;
    var t = e.target;
    if (t && t.type === 'checkbox') sfx.switchClick(t.checked);
  }, { passive: true });

  M.sfx = sfx;
})(window.App);
