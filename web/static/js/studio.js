/* 主页画室桌面：自由便签 + 自由画布 + 最近玩过直达（全本地 localStorage 持久化）。 */
(function (M) {
  'use strict';
  if (!M || !document.body.classList.contains('is-home')) return;

  var S = M.store;
  var notesHost = document.getElementById('studio-notes');
  var addNoteBtn = document.getElementById('studio-add-note');
  var toggleNotesBtn = document.getElementById('studio-toggle-notes');
  var toggleNotesLabel = document.getElementById('studio-toggle-notes-label');
  var openCanvasBtn = document.getElementById('studio-open-canvas');
  var canvasLayer = document.getElementById('studio-canvas-layer');
  var canvasEl = document.getElementById('studio-canvas');
  var bgCanvasEl = document.getElementById('studio-canvas-bg');
  var ver = '';
  try { ver = new URL(document.currentScript.src).search; } catch (e) {}

  /* 1) 最近玩过直达（最多 3 个，安静列在左栏下方） */
  (function renderHomeRecent() {
    var strip = document.getElementById('home-recent');
    var list = document.getElementById('home-recent-list');
    if (!strip || !list) return;
    var meta = {};
    (window.GAMES_META || []).forEach(function (g) { meta[g.id] = g; });
    var recent = (S.getActivity().recent || []).filter(function (x) { return x && x.g && meta[x.g]; });
    if (!recent.length) return;
    recent.slice(0, 3).forEach(function (x) {
      var g = meta[x.g];
      var a = document.createElement('a');
      a.className = 'recent-item';
      a.href = '/game/' + g.id;
      a.innerHTML = '<span></span><span class="when"></span>';
      a.children[0].textContent = g.title;
      a.children[1].textContent = M.fmt.ago(x.t);
      list.appendChild(a);
    });
    strip.hidden = false;
  })();

  /* 2) 状态加载与持久化 */
  var COLORS = ['paper', 'moss', 'mist', 'ochre'];
  var state = S.load('app', 'studio').data;
  if (!Array.isArray(state.notes)) state.notes = [];

  if (!state.seeded && state.notes.length === 0) {
    state.seeded = true;
    state.notes.push({
      id: 'n-' + Date.now(),
      text: '画室便签\n拖动顶栏自由摆放，点击色块换纸色，或打开下方「自由画布」随手涂鸦。',
      x: 64,
      y: 22,
      color: 'paper',
      z: 1,
    });
    saveStudio();
  }

  var saveTimer = null;
  function saveStudio(immediate) {
    clearTimeout(saveTimer);
    if (immediate) {
      S.save('app', 'studio', state);
      return;
    }
    saveTimer = setTimeout(function () { S.save('app', 'studio', state); }, 240);
  }

  function maxZ() {
    var m = 1;
    state.notes.forEach(function (n) { if ((n.z || 1) > m) m = n.z; });
    return m;
  }

  /* 3) 自由便签渲染与拖拽 */
  function syncNotesVisibility() {
    var hidden = !!state.notesHidden;
    if (notesHost) notesHost.hidden = hidden;
    if (toggleNotesBtn) toggleNotesBtn.setAttribute('aria-pressed', String(hidden));
    if (toggleNotesLabel) toggleNotesLabel.textContent = hidden ? '显示便签' : '隐藏便签';
  }

  function autoResize(ta) {
    ta.style.height = 'auto';
    ta.style.height = Math.max(84, Math.min(260, ta.scrollHeight)) + 'px';
  }

  function createNoteEl(note) {
    var el = document.createElement('article');
    el.className = 'studio-note';
    el.dataset.id = note.id;
    el.dataset.color = note.color || 'paper';
    el.style.left = Math.max(2, Math.min(82, note.x)) + '%';
    el.style.top = Math.max(8, Math.min(78, note.y)) + '%';
    el.style.zIndex = String(note.z || 1);

    var head = document.createElement('header');
    head.className = 'studio-note-head';
    head.title = '拖动移动便签';

    var colorBtn = document.createElement('button');
    colorBtn.type = 'button';
    colorBtn.className = 'studio-note-color';
    colorBtn.setAttribute('aria-label', '切换便签纸色');
    colorBtn.title = '切换纸色';
    colorBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var idx = COLORS.indexOf(note.color || 'paper');
      note.color = COLORS[(idx + 1) % COLORS.length];
      el.dataset.color = note.color;
      if (M.sfx) M.sfx.note();
      saveStudio();
    });

    var dragHint = document.createElement('span');
    dragHint.className = 'studio-note-grip';
    dragHint.setAttribute('aria-hidden', 'true');

    var delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'studio-note-del';
    delBtn.setAttribute('aria-label', '删除便签');
    delBtn.title = '删除便签';
    delBtn.innerHTML = '<span class="ti" style="--icon:url(/static/vendor/bootstrap-icons/x-lg.svg' + ver + ')" aria-hidden="true"></span>';
    delBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      state.notes = state.notes.filter(function (item) { return item.id !== note.id; });
      el.classList.add('is-leaving');
      setTimeout(function () { el.remove(); }, 180);
      saveStudio(true);
    });

    head.appendChild(colorBtn);
    head.appendChild(dragHint);
    head.appendChild(delBtn);

    var ta = document.createElement('textarea');
    ta.className = 'studio-note-text';
    ta.placeholder = '随手记点什么…';
    ta.value = note.text || '';
    ta.rows = 3;
    ta.addEventListener('input', function () {
      note.text = ta.value;
      autoResize(ta);
      saveStudio();
    });

    el.addEventListener('pointerdown', function () {
      note.z = maxZ() + 1;
      el.style.zIndex = String(note.z);
    });

    // 拖动顶栏自由定位（宽屏生效）
    head.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button') || window.innerWidth <= 760) return;
      e.preventDefault();
      var rect = el.getBoundingClientRect();
      var startX = e.clientX, startY = e.clientY;
      var origLeft = rect.left, origTop = rect.top;
      el.classList.add('is-dragging');
      head.setPointerCapture(e.pointerId);

      function onMove(ev) {
        var vw = Math.max(1, window.innerWidth), vh = Math.max(1, window.innerHeight);
        var nx = Math.max(12, Math.min(vw - rect.width - 12, origLeft + (ev.clientX - startX)));
        var ny = Math.max(60, Math.min(vh - rect.height - 12, origTop + (ev.clientY - startY)));
        note.x = (nx / vw) * 100;
        note.y = (ny / vh) * 100;
        el.style.left = note.x.toFixed(2) + '%';
        el.style.top = note.y.toFixed(2) + '%';
      }
      function onUp() {
        el.classList.remove('is-dragging');
        head.removeEventListener('pointermove', onMove);
        head.removeEventListener('pointerup', onUp);
        head.removeEventListener('pointercancel', onUp);
        saveStudio(true);
      }
      head.addEventListener('pointermove', onMove);
      head.addEventListener('pointerup', onUp);
      head.addEventListener('pointercancel', onUp);
    });

    el.appendChild(head);
    el.appendChild(ta);
    requestAnimationFrame(function () { autoResize(ta); });
    return el;
  }

  function renderNotes() {
    if (!notesHost) return;
    notesHost.innerHTML = '';
    state.notes.forEach(function (note) { notesHost.appendChild(createNoteEl(note)); });
    syncNotesVisibility();
  }
  renderNotes();

  if (addNoteBtn) {
    addNoteBtn.addEventListener('click', function () {
      if (state.notes.length >= 16) {
        M.toast('最多同时贴 16 张便签');
        return;
      }
      state.notesHidden = false;
      var offset = (state.notes.length % 5) * 3.5;
      var note = {
        id: 'n-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
        text: '',
        x: Math.min(72, 48 + offset),
        y: Math.min(62, 18 + offset * 1.4),
        color: COLORS[state.notes.length % COLORS.length],
        z: maxZ() + 1,
      };
      state.notes.push(note);
      syncNotesVisibility();
      var el = createNoteEl(note);
      notesHost.appendChild(el);
      if (M.sfx) M.sfx.note();
      saveStudio(true);
      var ta = el.querySelector('textarea');
      if (ta) ta.focus();
    });
  }

  if (toggleNotesBtn) {
    toggleNotesBtn.addEventListener('click', function () {
      state.notesHidden = !state.notesHidden;
      syncNotesVisibility();
      saveStudio(true);
    });
  }

  /* 4) 自由画布：莫奈色板 + 贝塞尔顺滑笔触 + 撤销 + 导出 + 后台持久化展示 */
  if (!canvasLayer || !canvasEl || !bgCanvasEl) return;
  var ctx = canvasEl.getContext('2d');
  var bgCtx = bgCanvasEl.getContext('2d');
  var swatchesEl = document.getElementById('studio-swatches');
  var sizesEl = document.getElementById('studio-sizes');
  var penBtn = document.getElementById('studio-mode-pen');
  var eraserBtn = document.getElementById('studio-mode-eraser');
  var paperBtn = document.getElementById('studio-paper-toggle');
  var undoBtn = document.getElementById('studio-undo');
  var clearBtn = document.getElementById('studio-clear');
  var exportBtn = document.getElementById('studio-export');
  var closeCanvasBtn = document.getElementById('studio-close-canvas');

  function palette() {
    var dark = M.theme && M.theme.isDark();
    return [
      { id: 'ink', name: dark ? '象牙白' : '深苔墨', hex: dark ? '#e3e2ea' : '#1b2a22' },
      { id: 'cobalt', name: '钴蓝天', hex: dark ? '#7cc4da' : '#2a679c' },
      { id: 'ochre', name: '橄榄赭', hex: dark ? '#cbbd72' : '#adab71' },
      { id: 'rose', name: '玫瑰陶', hex: dark ? '#d98f79' : '#a8523f' },
      { id: 'wisteria', name: '睡莲紫', hex: dark ? '#93a8e0' : '#7c7fa5' },
      { id: 'sky', name: '湖水青', hex: dark ? '#6f8f7a' : '#4d94cd' },
    ];
  }

  var brushColor = palette()[0].hex;
  var brushSize = 5.5;
  var tool = 'pen'; // 'pen' | 'eraser'
  var undoStack = [];
  var drawing = false;
  var lastPt = null, midPt = null;
  var canvasOpen = false;

  function renderSwatches() {
    if (!swatchesEl) return;
    var cols = palette();
    if (!cols.some(function (c) { return c.hex === brushColor; })) brushColor = cols[0].hex;
    swatchesEl.innerHTML = '';
    cols.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'studio-swatch' + (c.hex === brushColor ? ' active' : '');
      b.style.background = c.hex;
      b.title = c.name;
      b.setAttribute('aria-label', c.name);
      b.setAttribute('aria-pressed', String(c.hex === brushColor));
      b.addEventListener('click', function () {
        brushColor = c.hex;
        setTool('pen');
        renderSwatches();
        if (M.sfx) M.sfx.note();
      });
      swatchesEl.appendChild(b);
    });
  }
  renderSwatches();
  window.addEventListener('themechange', renderSwatches);

  function setTool(t) {
    tool = t;
    if (penBtn) { penBtn.classList.toggle('active', t === 'pen'); penBtn.setAttribute('aria-pressed', String(t === 'pen')); }
    if (eraserBtn) { eraserBtn.classList.toggle('active', t === 'eraser'); eraserBtn.setAttribute('aria-pressed', String(t === 'eraser')); }
  }
  if (penBtn) penBtn.addEventListener('click', function () { setTool('pen'); });
  if (eraserBtn) eraserBtn.addEventListener('click', function () { setTool('eraser'); });

  if (sizesEl) {
    sizesEl.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-size]');
      if (!b) return;
      brushSize = parseFloat(b.dataset.size) || 5.5;
      sizesEl.querySelectorAll('button').forEach(function (x) {
        var on = x === b;
        x.classList.toggle('active', on);
        x.setAttribute('aria-pressed', String(on));
      });
    });
  }

  function syncPaperMode() {
    var on = !!state.canvasPaper;
    canvasLayer.classList.toggle('is-paper', on);
    if (paperBtn) {
      paperBtn.classList.toggle('active', on);
      paperBtn.setAttribute('aria-pressed', String(on));
    }
  }
  syncPaperMode();
  if (paperBtn) {
    paperBtn.addEventListener('click', function () {
      state.canvasPaper = !state.canvasPaper;
      syncPaperMode();
      saveStudio(true);
    });
  }

  function sizeCanvas(target, context, preserveDataUrl) {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = window.innerWidth, h = window.innerHeight;
    target.width = Math.max(1, Math.floor(w * dpr));
    target.height = Math.max(1, Math.floor(h * dpr));
    target.style.width = w + 'px';
    target.style.height = h + 'px';
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    if (preserveDataUrl) {
      var img = new Image();
      img.onload = function () {
        context.save();
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.drawImage(img, 0, 0, target.width, target.height);
        context.restore();
      };
      img.src = preserveDataUrl;
    }
  }

  function syncBgPreview() {
    sizeCanvas(bgCanvasEl, bgCtx, state.canvasData);
  }
  if (state.canvasData) syncBgPreview();

  function pushUndo() {
    try {
      undoStack.push(canvasEl.toDataURL('image/png'));
      if (undoStack.length > 20) undoStack.shift();
    } catch (e) {}
  }

  function persistCanvas() {
    try {
      var data = canvasEl.toDataURL('image/png');
      state.canvasData = data;
      saveStudio(true);
      syncBgPreview();
    } catch (e) {}
  }

  function openCanvas() {
    canvasOpen = true;
    canvasLayer.hidden = false;
    document.body.classList.add('studio-drawing');
    if (openCanvasBtn) openCanvasBtn.setAttribute('aria-pressed', 'true');
    sizeCanvas(canvasEl, ctx, state.canvasData);
    undoStack = state.canvasData ? [state.canvasData] : [];
  }

  function closeCanvas() {
    canvasOpen = false;
    canvasLayer.hidden = true;
    document.body.classList.remove('studio-drawing');
    if (openCanvasBtn) openCanvasBtn.setAttribute('aria-pressed', 'false');
    syncBgPreview();
  }

  if (openCanvasBtn) openCanvasBtn.addEventListener('click', function () {
    if (canvasOpen) closeCanvas(); else openCanvas();
  });
  if (closeCanvasBtn) closeCanvasBtn.addEventListener('click', closeCanvas);

  window.addEventListener('keydown', function (e) {
    if (!canvasOpen) return;
    if (e.key === 'Escape') closeCanvas();
    else if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      if (undoBtn) undoBtn.click();
    }
  });

  function getPt(e) {
    var r = canvasEl.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, p: e.pressure && e.pressure > 0 ? e.pressure : 0.5 };
  }

  canvasEl.addEventListener('pointerdown', function (e) {
    if (e.button > 0) return;
    e.preventDefault();
    pushUndo();
    drawing = true;
    canvasEl.setPointerCapture(e.pointerId);
    lastPt = getPt(e);
    midPt = lastPt;
    ctx.save();
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.fillStyle = brushColor;
    var r = (tool === 'eraser' ? brushSize * 2.4 : brushSize) * 0.5;
    ctx.beginPath();
    ctx.arc(lastPt.x, lastPt.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });

  canvasEl.addEventListener('pointermove', function (e) {
    if (!drawing || !lastPt) return;
    var pt = getPt(e);
    var nextMid = { x: (lastPt.x + pt.x) / 2, y: (lastPt.y + pt.y) / 2 };
    ctx.save();
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = brushColor;
    var w = tool === 'eraser' ? brushSize * 2.6 : brushSize * (0.75 + pt.p * 0.55);
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(midPt.x, midPt.y);
    ctx.quadraticCurveTo(lastPt.x, lastPt.y, nextMid.x, nextMid.y);
    ctx.stroke();
    ctx.restore();
    lastPt = pt;
    midPt = nextMid;
  });

  function endStroke() {
    if (!drawing) return;
    drawing = false;
    lastPt = null; midPt = null;
    persistCanvas();
  }
  canvasEl.addEventListener('pointerup', endStroke);
  canvasEl.addEventListener('pointercancel', endStroke);

  if (undoBtn) {
    undoBtn.addEventListener('click', function () {
      if (!undoStack.length) return;
      var prev = undoStack.pop();
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
      ctx.restore();
      if (prev) {
        var img = new Image();
        img.onload = function () {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(img, 0, 0, canvasEl.width, canvasEl.height);
          ctx.restore();
          persistCanvas();
        };
        img.src = prev;
      } else {
        state.canvasData = null;
        saveStudio(true);
        syncBgPreview();
      }
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      pushUndo();
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
      ctx.restore();
      state.canvasData = null;
      saveStudio(true);
      syncBgPreview();
      M.toast('画布已清空');
    });
  }

  if (exportBtn) {
    exportBtn.addEventListener('click', function () {
      var out = document.createElement('canvas');
      out.width = canvasEl.width;
      out.height = canvasEl.height;
      var octx = out.getContext('2d');
      octx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--card').trim() || '#f2f3ee';
      octx.fillRect(0, 0, out.width, out.height);
      octx.drawImage(canvasEl, 0, 0);
      var a = document.createElement('a');
      a.download = 'studio-sketch.png';
      a.href = out.toDataURL('image/png');
      a.click();
      M.toast('已导出 PNG');
    });
  }

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (canvasOpen) sizeCanvas(canvasEl, ctx, state.canvasData);
      if (state.canvasData) syncBgPreview();
    }, 180);
  });
})(window.App);
