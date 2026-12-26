/* 2048 · 真实滑行位移 + 弹簧合并 + 器物微音效 */
(function (M) {
  'use strict';
  var stage = M.stage('2048');
  var G = M.savegame('2048');
  var SIZE = 4;

  var board, score, over, wonShown, moveCount = 0;
  var tileSeq = 1;
  var tiles = []; // [{ id, val, r, c, el, merged, isNew }]
  var dying = [];

  var boardEl = document.createElement('div');
  boardEl.className = 'board2048';
  var slotsEl = document.createElement('div');
  slotsEl.className = 'slots2048';
  for (var i = 0; i < SIZE * SIZE; i++) {
    var s = document.createElement('div');
    s.className = 'slot2048';
    slotsEl.appendChild(s);
  }
  var tilesEl = document.createElement('div');
  tilesEl.className = 'tiles2048';
  boardEl.appendChild(slotsEl);
  boardEl.appendChild(tilesEl);
  stage.appendChild(boardEl);

  function tileClass(v, extra) {
    var base = 'tile2048 ' + (v > 2048 ? 'tile-super' : 'tile-' + v);
    return extra ? base + ' ' + extra : base;
  }

  function makeTileObj(val, r, c, isNew) {
    var el = document.createElement('div');
    el.className = tileClass(val, isNew ? 'is-new' : '');
    el.style.setProperty('--r', r);
    el.style.setProperty('--c', c);
    var inner = document.createElement('div');
    inner.className = 'tile2048-inner';
    inner.textContent = String(val);
    el.appendChild(inner);
    tilesEl.appendChild(el);
    return { id: tileSeq++, val: val, r: r, c: c, el: el, inner: inner };
  }

  function syncBoardFromTiles() {
    board = new Array(SIZE * SIZE).fill(0);
    tiles.forEach(function (t) { board[t.r * SIZE + t.c] = t.val; });
  }

  function rebuildFromBoard() {
    tilesEl.innerHTML = '';
    tiles = [];
    dying = [];
    for (var idx = 0; idx < SIZE * SIZE; idx++) {
      var v = board[idx];
      if (v) tiles.push(makeTileObj(v, Math.floor(idx / SIZE), idx % SIZE, false));
    }
    M.hud.score(score);
  }

  function emptyCells() {
    var r = [];
    for (var idx = 0; idx < SIZE * SIZE; idx++) if (!board[idx]) r.push(idx);
    return r;
  }

  function addRandom(animate) {
    var empty = emptyCells();
    if (!empty.length) return;
    var spot = empty[Math.floor(Math.random() * empty.length)];
    var val = Math.random() < 0.9 ? 2 : 4;
    board[spot] = val;
    tiles.push(makeTileObj(val, Math.floor(spot / SIZE), spot % SIZE, animate !== false));
  }

  function lineCoords(dir) {
    var lines = [];
    for (var i = 0; i < SIZE; i++) {
      var line = [];
      for (var j = 0; j < SIZE; j++) {
        if (dir === 'left') line.push([i, j]);
        else if (dir === 'right') line.push([i, SIZE - 1 - j]);
        else if (dir === 'up') line.push([j, i]);
        else line.push([SIZE - 1 - j, i]);
      }
      lines.push(line);
    }
    return lines;
  }

  function flushDying() {
    while (dying.length) {
      var el = dying.pop();
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }
  }

  function move(dir) {
    if (over) return;
    flushDying();

    var grid = new Array(SIZE * SIZE).fill(null);
    tiles.forEach(function (t) {
      t.el.classList.remove('is-new', 'is-merged');
      grid[t.r * SIZE + t.c] = t;
    });

    var moved = false, gained = 0, maxMerged = 0, reached2048 = false;
    var nextTiles = [];
    var toRemove = [];

    lineCoords(dir).forEach(function (line) {
      var items = [];
      line.forEach(function (rc) {
        var t = grid[rc[0] * SIZE + rc[1]];
        if (t) items.push(t);
      });
      var outPos = 0;
      for (var k = 0; k < items.length; k++) {
        var dest = line[outPos++];
        var a = items[k];
        if (k + 1 < items.length && a.val === items[k + 1].val) {
          var b = items[k + 1];
          k++;
          if (a.r !== dest[0] || a.c !== dest[1] || b.r !== dest[0] || b.c !== dest[1]) moved = true;
          moved = true;
          // 两个旧块滑向终点，合并成新块
          a.el.style.setProperty('--r', dest[0]);
          a.el.style.setProperty('--c', dest[1]);
          b.el.style.setProperty('--r', dest[0]);
          b.el.style.setProperty('--c', dest[1]);
          a.el.style.zIndex = '1';
          b.el.style.zIndex = '1';
          toRemove.push(a.el, b.el);

          var nv = a.val * 2;
          gained += nv;
          if (nv > maxMerged) maxMerged = nv;
          if (nv === 2048) reached2048 = true;
          var mergedTile = makeTileObj(nv, dest[0], dest[1], false);
          mergedTile.el.style.zIndex = '2';
          mergedTile.el.classList.add('is-merged');
          nextTiles.push(mergedTile);
        } else {
          if (a.r !== dest[0] || a.c !== dest[1]) moved = true;
          a.r = dest[0];
          a.c = dest[1];
          a.el.style.zIndex = '2';
          a.el.style.setProperty('--r', dest[0]);
          a.el.style.setProperty('--c', dest[1]);
          nextTiles.push(a);
        }
      }
    });

    if (!moved) return;

    tiles = nextTiles;
    syncBoardFromTiles();
    if (toRemove.length) {
      toRemove.forEach(function (el) { dying.push(el); });
      setTimeout(flushDying, 145);
    }

    score += gained;
    moveCount += 1;
    addRandom(true);
    M.hud.score(score);

    if (M.sfx) {
      if (maxMerged > 0) M.sfx.merge(Math.max(0, Math.round(Math.log2(maxMerged)) - 2));
      else M.sfx.step();
    }

    if (reached2048) wonShown = true;
    persist();
    if (reached2048) {
      if (M.sfx) M.sfx.win();
      showEnd(true);
      return;
    }
    if (isDead()) {
      over = true;
      finishGame();
      if (M.sfx) M.sfx.lose();
      showEnd(false);
    }
  }

  function isDead() {
    if (emptyCells().length) return false;
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        var v = board[r * SIZE + c];
        if (c + 1 < SIZE && board[r * SIZE + c + 1] === v) return false;
        if (r + 1 < SIZE && board[(r + 1) * SIZE + c] === v) return false;
      }
    }
    return true;
  }

  function persist() {
    G.update(function (d) {
      d.session = { board: board.slice(), score: score, won: wonShown, moveCount: moveCount };
      if (score > (d.best.score || 0)) d.best.score = score;
      var maxTile = Math.max.apply(null, board.filter(Boolean));
      if (maxTile > (d.best.maxTile || 0)) d.best.maxTile = maxTile;
    });
    M.hud.best(G.load().data.best.score || 0);
  }

  function finishGame() {
    G.update(function (d) {
      d.stats.games += 1;
      d.stats.totalMoves = (d.stats.totalMoves || 0) + moveCount;
      d.session = null;
    });
  }

  function showEnd(win) {
    var best = G.load().data.best.score || 0;
    M.overlay(stage, {
      title: win ? '达成 2048！' : '游戏结束',
      lines: [
        '本局得分 ' + score + (gainedBestHint()),
        best ? '最高纪录 ' + best + ' 分' : '还没有纪录',
      ],
      actions: [
        { label: '再来一局', primary: true, onClick: newGame },
      ],
    });
  }

  function gainedBestHint() {
    return score > 0 && score >= (G.load().data.best.score || 0) ? '（新纪录！）' : '';
  }

  function newGame() {
    M.clearOverlays(stage);
    board = new Array(SIZE * SIZE).fill(0);
    tilesEl.innerHTML = '';
    tiles = [];
    dying = [];
    score = 0; over = false; wonShown = false; moveCount = 0;
    addRandom(true); addRandom(true);
    M.hud.score(0);
    persist();
  }

  function restart() {
    var played = score > 0 || board.filter(Boolean).length > 2;
    if (!played || over) { newGame(); M.toast('已重新开始'); return; }
    M.confirm({
      title: '重新开始',
      copy: '当前这局的进度会被清空，最高纪录不受影响。',
      confirmLabel: '重新开始',
      cancelLabel: '继续本局',
      onConfirm: function () { newGame(); M.toast('已重新开始'); },
    });
  }

  function resumeOrNew() {
    var st = G.load();
    M.hud.best((st.data.best && st.data.best.score) || 0);
    var s = st.data.session;
    if (s && Array.isArray(s.board) && s.board.length === SIZE * SIZE && s.board.some(Boolean)) {
      board = s.board.slice();
      score = s.score || 0;
      over = false;
      wonShown = !!s.won;
      moveCount = s.moveCount || 0;
      rebuildFromBoard();
      M.toast('已恢复上次的进度');
      if (isDead()) {
        over = true;
        finishGame();
        showEnd(false);
      }
      return;
    }
    newGame();
  }

  M.onDirectionKeys(move);
  M.onSwipe(boardEl, move);
  M.onRestart(restart);
  window.addEventListener('keydown', function (e) {
    if (M.gamePaused()) return;
    if (e.key === 'r' || e.key === 'R') restart();
  });

  resumeOrNew();
})(window.App);
