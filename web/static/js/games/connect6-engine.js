/* Shared pure Connect6 (19x19) rules; used by the UI, worker and Node tests. */
(function (root) {
  'use strict';
  var N = 19, SIZE = N * N, dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
  var COLS = 'ABCDEFGHJKLMNOPQRST';

  function valid(i) { return Number.isInteger(i) && i >= 0 && i < SIZE; }
  function empty() { return new Int8Array(SIZE); }

  // 0-based stone index k -> 1 (black) or 2 (white).
  // k=0: black (1 stone); k=1,2: white (2); k=3,4: black (2); ...
  function colorAt(k) {
    if (k === 0) return 1;
    return Math.floor((k + 1) / 2) % 2 === 1 ? 2 : 1;
  }

  // Remaining stones to place in the current turn at move count k.
  function stonesLeftAt(k) {
    if (k === 0) return 1;
    return k % 2 === 1 ? 2 : 1;
  }

  // 1-based turn index (turn 1: black 1 stone; turn 2: white 2 stones; ...).
  function turnNumberAt(k) {
    if (k === 0) return 1;
    return Math.floor((k + 1) / 2) + 1;
  }

  function line(board, i) {
    if (!valid(i) || !board[i]) return [];
    var x = i % N, y = Math.floor(i / N), color = board[i];
    for (var d = 0; d < 4; d++) {
      var dx = dirs[d][0], dy = dirs[d][1];
      var cells = [i];
      for (var s = -1; s <= 1; s += 2) {
        var xx = x + dx * s, yy = y + dy * s, side = [];
        while (xx >= 0 && xx < N && yy >= 0 && yy < N && board[yy * N + xx] === color) {
          side.push(yy * N + xx);
          xx += dx * s;
          yy += dy * s;
        }
        cells = s < 0 ? side.reverse().concat(cells) : cells.concat(side);
      }
      if (cells.length >= 6) return cells;
    }
    return [];
  }

  function replay(moves) {
    if (!Array.isArray(moves) || moves.length > SIZE) throw new Error('棋谱格式不正确');
    var board = empty(), result = null, winning = [];
    for (var k = 0; k < moves.length; k++) {
      var i = moves[k];
      if (result !== null || !valid(i) || board[i]) throw new Error('棋谱含无效落子');
      var c = colorAt(k);
      board[i] = c;
      winning = line(board, i);
      if (winning.length) result = c;
      else if (k === SIZE - 1) result = 0;
    }
    return {
      board: board,
      turn: colorAt(moves.length),
      stonesLeft: result === null ? stonesLeftAt(moves.length) : 0,
      turnNumber: turnNumberAt(moves.length),
      result: result,
      line: winning
    };
  }

  function play(moves, i) {
    var st = replay(moves);
    if (st.result !== null || !valid(i) || st.board[i]) return null;
    return replay(moves.concat(i));
  }

  // Returns stone indices from the latest move's turn (1 or 2 stones) for UI highlighting.
  function lastTurnStones(moves) {
    var len = moves.length;
    if (!len) return [];
    if (len === 1) return [moves[0]];
    var lastColor = colorAt(len - 1);
    if (len >= 2 && colorAt(len - 2) === lastColor) return [moves[len - 2], moves[len - 1]];
    return [moves[len - 1]];
  }

  function coord(i) {
    return COLS[i % N] + (N - Math.floor(i / N));
  }

  var api = {
    N: N, SIZE: SIZE, COLS: COLS, dirs: dirs,
    valid: valid, empty: empty, colorAt: colorAt, stonesLeftAt: stonesLeftAt,
    turnNumberAt: turnNumberAt, line: line, replay: replay, play: play,
    lastTurnStones: lastTurnStones, coord: coord
  };
  root.Connect6Engine = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
