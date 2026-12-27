/* 全站管弦与钢琴质感微音效（纯 Web Audio API 声学泛音建模 + 音乐厅脉冲混响，零外部音频）。
 * 音色取自印象派室内乐：三角钢琴（带非谐性泛音与琴槌毡击）、弦乐拨奏（Pizzicato）、音乐会竖琴。
 * 默认开启，服从页头一键静音开关。 */
(function (M) {
  'use strict';
  if (!M) return;

  var ctx = null;
  var masterGain = null;
  var reverbSend = null;
  var noiseBuf = null;
  var enabled = true;
  var stepCounter = 0;

  function loadPref() {
    try {
      var st = M.store && M.store.load('app', 'appearance');
      if (st && !st.fromFuture && st.data && typeof st.data.sound === 'boolean') {
        enabled = st.data.sound;
      }
    } catch (e) { /* 忽略存储异常 */ }
  }
  loadPref();

  /* 构造 1.15s 温润木质室内音乐厅脉冲响应（仅初始化一次） */
  function buildHallIR(ac) {
    var dur = 1.15;
    var len = Math.floor(ac.sampleRate * dur);
    var ir = ac.createBuffer(2, len, ac.sampleRate);
    for (var ch = 0; ch < 2; ch++) {
      var data = ir.getChannelData(ch);
      var lp = 0;
      for (var i = 0; i < len; i++) {
        var t = i / len;
        var white = Math.random() * 2 - 1;
        // 温润高频滚降，模拟木质琴厅吸声
        lp = lp * 0.72 + white * 0.28;
        var env = Math.pow(1 - t, 3.2);
        // 前 25ms 稀疏早期反射，增加空间呼吸感
        if (i < ac.sampleRate * 0.025) env *= 0.45;
        data[i] = lp * env;
      }
    }
    return ir;
  }

  function getNoise(ac) {
    if (noiseBuf && noiseBuf.sampleRate === ac.sampleRate) return noiseBuf;
    var len = Math.floor(ac.sampleRate * 0.06);
    var buf = ac.createBuffer(1, len, ac.sampleRate);
    var ch = buf.getChannelData(0);
    for (var i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
    noiseBuf = buf;
    return buf;
  }

  function getCtx() {
    if (!enabled) return null;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      try {
        ctx = new AC();
        masterGain = ctx.createGain();
        masterGain.gain.value = 0.85;
        masterGain.connect(ctx.destination);

        // 公共音乐厅湿声母线
        var conv = ctx.createConvolver();
        conv.buffer = buildHallIR(ctx);
        var wetFilter = ctx.createBiquadFilter();
        wetFilter.type = 'lowpass';
        wetFilter.frequency.value = 3000;
        reverbSend = ctx.createGain();
        reverbSend.gain.value = 0.26;
        reverbSend.connect(conv);
        conv.connect(wetFilter);
        wetFilter.connect(masterGain);
      } catch (e) {
        return null;
      }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(function () {});
    }
    return ctx;
  }

  function routeVoice(ac, node, wetAmount) {
    node.connect(masterGain);
    if (reverbSend && wetAmount > 0) {
      var send = ac.createGain();
      send.gain.value = wetAmount;
      node.connect(send);
      send.connect(reverbSend);
    }
  }

  function humanize(v, amt) {
    return v * (1 + (Math.random() * 2 - 1) * (amt || 0.004));
  }

  /* ============================================================
     1. 音乐会三角钢琴（多泛音非谐性建模 + 同音微失谐 + 琴槌软毡瞬态）
     ============================================================ */
  function piano(ac, freq, opts) {
    opts = opts || {};
    var t0 = ac.currentTime + (opts.delay || 0);
    var dur = opts.dur || 0.72;
    var vel = opts.vel || 0.085;
    var f0 = humanize(freq, 0.0025);
    var B = 0.00032; // 真实钢弦非谐系数

    var bus = ac.createGain();
    bus.gain.setValueAtTime(1, t0);

    // 钢琴音色动态低通：起音明亮，迅速收温润
    var body = ac.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.setValueAtTime(Math.min(5400, f0 * 6.5), t0);
    body.frequency.exponentialRampToValueAtTime(Math.max(420, f0 * 1.9), t0 + Math.min(0.28, dur * 0.55));
    body.Q.value = 0.7;

    // 琴身木质共鸣微抬
    var wood = ac.createBiquadFilter();
    wood.type = 'peaking';
    wood.frequency.value = 320;
    wood.Q.value = 1.1;
    wood.gain.value = 2.2;

    bus.connect(body);
    body.connect(wood);
    routeVoice(ac, wood, opts.wet !== undefined ? opts.wet : 0.42);

    // 泛音列（高次泛音衰减更快，模拟琴槌击弦后的自然衰减）
    var partials = [
      { n: 1, amp: 1.00, decay: 1.00, detune: -1.1 },
      { n: 1, amp: 0.48, decay: 0.94, detune:  1.2 }, // 同音双弦微妙合唱感
      { n: 2, amp: 0.44, decay: 0.66, detune:  0.4 },
      { n: 3, amp: 0.19, decay: 0.44, detune: -0.6 },
      { n: 4, amp: 0.085, decay: 0.30, detune: 0.5 },
      { n: 5, amp: 0.036, decay: 0.21, detune: 0.0 },
    ];

    partials.forEach(function (p) {
      var pf = p.n * f0 * Math.sqrt(1 + B * p.n * p.n);
      if (pf > ac.sampleRate * 0.42) return;
      var osc = ac.createOscillator();
      var g = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(pf, t0);
      osc.detune.setValueAtTime(p.detune, t0);
      var pDur = Math.max(0.06, dur * p.decay);
      var peak = vel * p.amp * 0.52;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + 0.005);
      g.gain.exponentialRampToValueAtTime(peak * 0.36, t0 + pDur * 0.28);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + pDur);
      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + pDur + 0.03);
    });

    // 极轻琴槌软毡击弦瞬态
    var hammer = ac.createBufferSource();
    hammer.buffer = getNoise(ac);
    var hf = ac.createBiquadFilter();
    hf.type = 'bandpass';
    hf.frequency.value = Math.min(2200, Math.max(520, f0 * 2.2));
    hf.Q.value = 1.2;
    var hg = ac.createGain();
    hg.gain.setValueAtTime(vel * 0.22, t0);
    hg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.018);
    hammer.connect(hf);
    hf.connect(hg);
    hg.connect(bus);
    hammer.start(t0);
    hammer.stop(t0 + 0.025);
  }

  /* ============================================================
     2. 弦乐拨奏（提琴 / 大提琴 Pizzicato：木质琴箱共振 + 拨弦瞬态）
     ============================================================ */
  function pizz(ac, freq, opts) {
    opts = opts || {};
    var t0 = ac.currentTime + (opts.delay || 0);
    var dur = opts.dur || 0.24;
    var vel = opts.vel || 0.075;
    var f0 = humanize(freq, 0.005);

    var osc1 = ac.createOscillator();
    var osc2 = ac.createOscillator();
    osc1.type = 'triangle';
    osc2.type = 'sawtooth';
    osc1.frequency.setValueAtTime(f0, t0);
    osc2.frequency.setValueAtTime(f0, t0);
    osc2.detune.setValueAtTime(2.5, t0);

    var mix1 = ac.createGain(); mix1.gain.value = 0.72;
    var mix2 = ac.createGain(); mix2.gain.value = 0.28;

    // 拨弦高频迅速收敛，避免电子锯齿味
    var lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(3400, f0 * 5.2), t0);
    lp.frequency.exponentialRampToValueAtTime(Math.max(260, f0 * 1.35), t0 + Math.min(0.09, dur * 0.45));
    lp.Q.value = 0.9;

    // 提琴木箱双共振峰
    var body = ac.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = f0 < 260 ? 220 : 460;
    body.Q.value = 1.6;
    body.gain.value = 3.5;

    var env = ac.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(vel, t0 + 0.004);
    env.gain.exponentialRampToValueAtTime(vel * 0.25, t0 + dur * 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    osc1.connect(mix1); osc2.connect(mix2);
    mix1.connect(lp); mix2.connect(lp);
    lp.connect(body);
    body.connect(env);
    routeVoice(ac, env, opts.wet !== undefined ? opts.wet : 0.34);

    // 指腹拨弦轻擦瞬态
    var pluck = ac.createBufferSource();
    pluck.buffer = getNoise(ac);
    var pf = ac.createBiquadFilter();
    pf.type = 'bandpass';
    pf.frequency.value = f0 < 260 ? 950 : 1900;
    pf.Q.value = 1.5;
    var pg = ac.createGain();
    pg.gain.setValueAtTime(vel * 0.26, t0);
    pg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.015);
    pluck.connect(pf);
    pf.connect(pg);
    routeVoice(ac, pg, 0.15);

    osc1.start(t0); osc2.start(t0); pluck.start(t0);
    osc1.stop(t0 + dur + 0.02); osc2.stop(t0 + dur + 0.02); pluck.stop(t0 + 0.025);
  }

  /* ============================================================
     3. 音乐会竖琴（德彪西印象派清透拨弦，圆润柔和余韵）
     ============================================================ */
  function harp(ac, freq, opts) {
    opts = opts || {};
    var t0 = ac.currentTime + (opts.delay || 0);
    var dur = opts.dur || 0.95;
    var vel = opts.vel || 0.068;
    var f0 = humanize(freq, 0.003);

    var bus = ac.createGain();
    var lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(4800, f0 * 4.8), t0);
    lp.frequency.exponentialRampToValueAtTime(Math.max(520, f0 * 1.6), t0 + dur * 0.5);
    bus.connect(lp);
    routeVoice(ac, lp, opts.wet !== undefined ? opts.wet : 0.55);

    [
      { n: 1, amp: 1.0, decay: 1.0 },
      { n: 2, amp: 0.32, decay: 0.58 },
      { n: 3, amp: 0.10, decay: 0.32 },
    ].forEach(function (p) {
      var osc = ac.createOscillator();
      var g = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0 * p.n, t0);
      var pDur = dur * p.decay;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(vel * p.amp * 0.58, t0 + 0.007);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + pDur);
      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + pDur + 0.03);
    });
  }

  /* D 大调五声 / 印象派音阶（D4 起，温润通透） */
  var MERGE_SCALE = [
    293.66, // D4
    329.63, // E4
    369.99, // F#4
    440.00, // A4
    493.88, // B4
    587.33, // D5
    659.25, // E5
    739.99, // F#5
    880.00, // A5
    987.77, // B5
    1174.66 // D6
  ];
  var CLICK_NOTES = [587.33, 659.25, 739.99, 659.25]; // D5-E5-F#5-E5 轻盈拨弦轮换
  var STONE_DARK = [146.83, 164.81, 185.00, 220.00];  // 大提琴低音拨弦 D3-E3-F#3-A3
  var STONE_LIGHT = [369.99, 440.00, 493.88, 587.33]; // 轻柔钢琴中音 F#4-A4-B4-D5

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
    /* 轻触按钮 / 导航：羽毛般克制的小提琴高音拨弦 */
    click: function () {
      var ac = getCtx(); if (!ac) return;
      var f = CLICK_NOTES[stepCounter++ % CLICK_NOTES.length];
      pizz(ac, f, { dur: 0.14, vel: 0.044, wet: 0.28 });
    },
    /* 建筑直角滑轨开关：钢琴轻巧双音倚音 */
    switchClick: function (on) {
      var ac = getCtx(); if (!ac) return;
      if (on) {
        piano(ac, 587.33, { dur: 0.22, vel: 0.055, wet: 0.35 });
        piano(ac, 739.99, { dur: 0.32, vel: 0.062, delay: 0.042, wet: 0.42 });
      } else {
        piano(ac, 659.25, { dur: 0.20, vel: 0.050, wet: 0.32 });
        piano(ac, 493.88, { dur: 0.28, vel: 0.052, delay: 0.042, wet: 0.36 });
      }
    },
    /* 棋类落子：大提琴拨弦与软毡钢琴交替，如室内乐二重奏 */
    stone: function (heavy) {
      var ac = getCtx(); if (!ac) return;
      var idx = stepCounter++ % 4;
      if (heavy) {
        pizz(ac, STONE_DARK[idx], { dur: 0.30, vel: 0.095, wet: 0.34 });
        piano(ac, STONE_DARK[idx] * 2, { dur: 0.36, vel: 0.042, wet: 0.40 });
      } else {
        piano(ac, STONE_LIGHT[idx], { dur: 0.42, vel: 0.068, wet: 0.44 });
        pizz(ac, STONE_LIGHT[idx] * 0.5, { dur: 0.22, vel: 0.045, wet: 0.28 });
      }
    },
    /* 翻牌 / 出牌：竖琴轻拂 + 中提琴短拨 */
    card: function () {
      var ac = getCtx(); if (!ac) return;
      var f = CLICK_NOTES[stepCounter++ % CLICK_NOTES.length];
      harp(ac, f * 1.5, { dur: 0.32, vel: 0.048, wet: 0.42 });
      pizz(ac, f * 0.5, { dur: 0.12, vel: 0.036, wet: 0.20 });
    },
    /* 2048 滑动 / 扫雷翻格：极轻短促拨弦 */
    step: function () {
      var ac = getCtx(); if (!ac) return;
      var f = MERGE_SCALE[stepCounter++ % 5];
      pizz(ac, f, { dur: 0.13, vel: 0.042, wet: 0.26 });
    },
    /* 2048 合并 / 配对成功：三角钢琴 + 竖琴泛音上行 */
    merge: function (level) {
      var ac = getCtx(); if (!ac) return;
      var idx = Math.max(0, Math.min(MERGE_SCALE.length - 1, Number(level) || 0));
      var f = MERGE_SCALE[idx];
      piano(ac, f, { dur: 0.62, vel: 0.082, wet: 0.46 });
      harp(ac, f * 1.5, { dur: 0.55, vel: 0.032, delay: 0.018, wet: 0.52 });
    },
    /* 便签与画布取色：清澈竖琴单音 */
    note: function () {
      var ac = getCtx(); if (!ac) return;
      var f = MERGE_SCALE[5 + (stepCounter++ % 4)];
      harp(ac, f, { dur: 0.65, vel: 0.062, wet: 0.52 });
    },
    /* 胜出：印象派 D 大九和弦竖琴与三角钢琴琶音 */
    win: function () {
      var ac = getCtx(); if (!ac) return;
      // 低音钢琴托底 + 竖琴/钢琴清澄琶音（D3 + D4-F#4-A4-C#5-E5）
      piano(ac, 146.83, { dur: 1.45, vel: 0.075, wet: 0.48 });
      [293.66, 369.99, 440.00, 554.37, 659.25].forEach(function (f, i) {
        harp(ac, f, { dur: 1.25, vel: 0.056, delay: i * 0.072, wet: 0.58 });
        if (i === 0 || i === 4) {
          piano(ac, f, { dur: 1.15, vel: 0.058, delay: i * 0.072, wet: 0.48 });
        }
      });
    },
    /* 失利：柔音踏板钢琴与大提琴小调收敛终止 */
    lose: function () {
      var ac = getCtx(); if (!ac) return;
      pizz(ac, 146.83, { dur: 0.55, vel: 0.075, wet: 0.42 });
      piano(ac, 329.63, { dur: 0.65, vel: 0.062, wet: 0.48 });
      piano(ac, 261.63, { dur: 0.95, vel: 0.065, delay: 0.16, wet: 0.52 });
      piano(ac, 220.00, { dur: 1.05, vel: 0.055, delay: 0.18, wet: 0.52 });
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
