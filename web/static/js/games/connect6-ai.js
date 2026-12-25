/* Connect6 (19x19) Three-Tier AI:
 *   - noob   ("菜"):     clumsy beginner (noisy local moves, misses complex threats)
 *   - medium ("中等马"):  solid heuristic + exact immediate defense + shallow pair alpha-beta
 *   - god    ("神"):     GPU-trained 2D ResNet (Policy+Value) + Pattern NNUE + Exact TSS (VC2) + Alpha-Beta
 * Pure browser/Node JS; no UI, network, or persistence dependencies.
 */
(function (root) {
  'use strict';
  var E = root.Connect6Engine;
  if (!E && typeof require === 'function') E = require('./connect6-engine.js');
  var WPayload = root.Connect6Weights;
  if (!WPayload && typeof require === 'function') {
    try { WPayload = require('./connect6-weights.js'); } catch (e) { WPayload = null; }
  }

  var N = 19, SIZE = 361, NUM_WIN = 924;
  var DX = [1, 0, 1, 1], DY = [0, 1, 1, -1];
  var VH = 48, V_IN = 112, V_H1 = 64, V_H2 = 32;
  var C_IN = 5, C_CH = 32, C_BLOCKS = 4;

  // ---- Static tables (100% identical to tools/train_connect6/selfplay.cpp & train_gpu.py) ----
  var VAL_CANON = new Int16Array(63 * 9);
  var NUM_VAL_PATS = 0;
  (function initCanon() {
    VAL_CANON.fill(-1);
    for (var core = 1; core < 64; core++) {
      for (var l = 0; l < 3; l++) {
        for (var r = 0; r < 3; r++) {
          var raw = (core - 1) * 9 + l * 3 + r;
          if (VAL_CANON[raw] !== -1) continue;
          var rcore = 0;
          for (var b = 0; b < 6; b++) if (core & (1 << b)) rcore |= 1 << (5 - b);
          var rraw = (rcore - 1) * 9 + r * 3 + l;
          var id = NUM_VAL_PATS++;
          VAL_CANON[raw] = id;
          VAL_CANON[rraw] = id;
        }
      }
    }
  })();

  var WIN_CELLS = new Int16Array(NUM_WIN * 6);
  var WIN_LEFT = new Int16Array(NUM_WIN);
  var WIN_RIGHT = new Int16Array(NUM_WIN);
  var CELL_WINDOWS = new Array(SIZE);
  for (var ci = 0; ci < SIZE; ci++) CELL_WINDOWS[ci] = [];

  (function initWindows() {
    var widx = 0;
    for (var d = 0; d < 4; d++) {
      var dx = DX[d], dy = DY[d];
      for (var y = 0; y < N; y++) {
        for (var x = 0; x < N; x++) {
          var ex = x + 5 * dx, ey = y + 5 * dy;
          if (ex < 0 || ex >= N || ey < 0 || ey >= N) continue;
          var base = widx * 6;
          for (var k = 0; k < 6; k++) {
            var c = (y + k * dy) * N + (x + k * dx);
            WIN_CELLS[base + k] = c;
            CELL_WINDOWS[c].push(widx);
          }
          var lx = x - dx, ly = y - dy;
          WIN_LEFT[widx] = (lx >= 0 && lx < N && ly >= 0 && ly < N) ? (ly * N + lx) : -1;
          var rx = x + 6 * dx, ry = y + 6 * dy;
          WIN_RIGHT[widx] = (rx >= 0 && rx < N && ry >= 0 && ry < N) ? (ry * N + rx) : -1;
          widx++;
        }
      }
    }
  })();

  // Zobrist hashing (two 32-bit halves for exact fast JS keys)
  var Z_LO = new Uint32Array(SIZE * 3), Z_HI = new Uint32Array(SIZE * 3);
  (function initZobrist() {
    var s = 0x9E3779B9;
    function next32() {
      s = (s + 0x6D2B79F5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (t ^ (t >>> 14)) >>> 0;
    }
    for (var i = 0; i < SIZE * 3; i++) { Z_LO[i] = next32(); Z_HI[i] = next32(); }
  })();

  // ---- Decode quantized Int8 GPU-trained Hybrid Model (ResNet + Pattern NNUE) ----
  function decodeBase64(str) {
    if (typeof atob === 'function') {
      var bin = atob(str), len = bin.length, bytes = new Uint8Array(len);
      for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    }
    return new Uint8Array(Buffer.from(str, 'base64'));
  }

  var MODEL = null;
  function getModel() {
    if (MODEL !== null) return MODEL;
    var payload = WPayload || root.Connect6Weights;
    if (!payload || !payload.data) { MODEL = false; return false; }
    try {
      var bytes = decodeBase64(payload.data);
      var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      var off = 0;
      function readU32() { var v = dv.getUint32(off, true); off += 4; return v; }
      function readF32() { var v = dv.getFloat32(off, true); off += 4; return v; }
      function readQ8(n) {
        var scale = readF32();
        var out = new Float32Array(n);
        for (var i = 0; i < n; i++) out[i] = dv.getInt8(off++) * scale;
        return out;
      }
      if (readU32() !== 0x3136434E) { MODEL = false; return false; }
      var m = { dwW: [], dwB: [], pwW: [], pwB: [] };
      m.stemW = readQ8(C_CH * C_IN * 9); m.stemB = readQ8(C_CH);
      for (var b = 0; b < C_BLOCKS; b++) {
        m.dwW.push(readQ8(C_CH * 25)); m.dwB.push(readQ8(C_CH));
        m.pwW.push(readQ8(C_CH * C_CH)); m.pwB.push(readQ8(C_CH));
      }
      m.polW1 = readQ8(8 * C_CH); m.polB1 = readQ8(8);
      m.polW2 = readQ8(8); m.polB2 = readF32();
      m.valCW = readQ8(4 * C_CH); m.valCB = readQ8(4);
      m.valFC1W = readQ8(32 * 24); m.valFC1B = readQ8(32);
      m.valFC2W = readQ8(32); m.valFC2B = readF32();

      m.vEmb = readQ8(NUM_VAL_PATS * VH);
      m.vW1 = readQ8(V_H1 * V_IN); m.vB1 = readQ8(V_H1);
      m.vW2 = readQ8(V_H2 * V_H1); m.vB2 = readQ8(V_H2);
      m.vW3 = readQ8(V_H2); m.vB3 = readF32();
      MODEL = m;
      return m;
    } catch (e) {
      MODEL = false;
      return false;
    }
  }

  // Reusable scratch buffers for zero-GC neural inference
  var SCR_MY_PATS = new Int16Array(NUM_WIN), SCR_OPP_PATS = new Int16Array(NUM_WIN);
  var SCR_GLOB = new Float32Array(16);
  var SCR_MY_HEAT = new Float32Array(SIZE), SCR_OPP_HEAT = new Float32Array(SIZE);
  var SCR_MY_LINES = new Uint8Array(SIZE), SCR_OPP_LINES = new Uint8Array(SIZE);
  var SCR_V_IN = new Float32Array(V_IN), SCR_V_H1 = new Float32Array(V_H1), SCR_V_H2 = new Float32Array(V_H2);
  var SCR_INP = new Float32Array(C_IN * SIZE), SCR_FEAT = new Float32Array(C_CH * SIZE), SCR_TMP = new Float32Array(C_CH * SIZE);
  var SCR_COL = new Float32Array(C_CH), SCR_VPOOL = new Float32Array(24), SCR_VH = new Float32Array(32);

  function extractFeatures(board, moveCount, me, stonesLeft, wantHeat) {
    var opp = 3 - me;
    var nMy = 0, nOpp = 0;
    var m1 = 0, m2 = 0, m3 = 0, m4 = 0, m5 = 0;
    var o1 = 0, o2 = 0, o3 = 0, o4 = 0, o5 = 0;
    SCR_MY_LINES.fill(0);
    SCR_OPP_LINES.fill(0);
    if (wantHeat) { SCR_MY_HEAT.fill(0); SCR_OPP_HEAT.fill(0); }

    for (var w = 0; w < NUM_WIN; w++) {
      var base = w * 6;
      var mc = 0, oc = 0, mMask = 0, oMask = 0;
      for (var k = 0; k < 6; k++) {
        var v = board[WIN_CELLS[base + k]];
        if (v === me) { mc++; mMask |= 1 << k; }
        else if (v === opp) { oc++; oMask |= 1 << k; }
      }
      if (mc > 0 && oc === 0) {
        if (mc === 1) m1++; else if (mc === 2) m2++; else if (mc === 3) m3++; else if (mc === 4) m4++; else if (mc === 5) m5++;
        var wl = WIN_LEFT[w], wr = WIN_RIGHT[w];
        var l = wl < 0 ? 2 : (board[wl] === me ? 1 : (board[wl] === opp ? 2 : 0));
        var r = wr < 0 ? 2 : (board[wr] === me ? 1 : (board[wr] === opp ? 2 : 0));
        SCR_MY_PATS[nMy++] = VAL_CANON[(mMask - 1) * 9 + l * 3 + r];
        if (mc >= 2) {
          var mh = mc === 2 ? 0.25 : (mc === 3 ? 0.6 : 1.0);
          for (var k2 = 0; k2 < 6; k2++) {
            var c = WIN_CELLS[base + k2];
            if (board[c] === 0) {
              SCR_MY_LINES[c]++;
              if (wantHeat && mh > SCR_MY_HEAT[c]) SCR_MY_HEAT[c] = mh;
            }
          }
        }
      } else if (oc > 0 && mc === 0) {
        if (oc === 1) o1++; else if (oc === 2) o2++; else if (oc === 3) o3++; else if (oc === 4) o4++; else if (oc === 5) o5++;
        var wl2 = WIN_LEFT[w], wr2 = WIN_RIGHT[w];
        var l2 = wl2 < 0 ? 2 : (board[wl2] === opp ? 1 : (board[wl2] === me ? 2 : 0));
        var r2 = wr2 < 0 ? 2 : (board[wr2] === opp ? 1 : (board[wr2] === me ? 2 : 0));
        SCR_OPP_PATS[nOpp++] = VAL_CANON[(oMask - 1) * 9 + l2 * 3 + r2];
        if (oc >= 2) {
          var oh = oc === 2 ? 0.25 : (oc === 3 ? 0.6 : 1.0);
          for (var k3 = 0; k3 < 6; k3++) {
            var c2 = WIN_CELLS[base + k3];
            if (board[c2] === 0) {
              SCR_OPP_LINES[c2]++;
              if (wantHeat && oh > SCR_OPP_HEAT[c2]) SCR_OPP_HEAT[c2] = oh;
            }
          }
        }
      }
    }
    var myForks = 0, oppForks = 0;
    for (var i = 0; i < SIZE; i++) {
      if (SCR_MY_LINES[i] >= 3) myForks++;
      if (SCR_OPP_LINES[i] >= 3) oppForks++;
    }
    SCR_GLOB[0] = Math.min(1, m2 / 20);
    SCR_GLOB[1] = Math.min(1, m3 / 10);
    SCR_GLOB[2] = Math.min(1, m4 / 4);
    SCR_GLOB[3] = Math.min(1, m5 / 2);
    SCR_GLOB[4] = (m4 + m5) > 0 ? 1 : 0;
    SCR_GLOB[5] = Math.min(1, myForks / 12);
    SCR_GLOB[6] = Math.min(1, m1 / 40);
    SCR_GLOB[7] = Math.min(1, o2 / 20);
    SCR_GLOB[8] = Math.min(1, o3 / 10);
    SCR_GLOB[9] = Math.min(1, o4 / 4);
    SCR_GLOB[10] = Math.min(1, o5 / 2);
    SCR_GLOB[11] = (o4 + o5) > 0 ? 1 : 0;
    SCR_GLOB[12] = Math.min(1, oppForks / 12);
    SCR_GLOB[13] = Math.min(1, o1 / 40);
    SCR_GLOB[14] = stonesLeft === 2 ? 1 : 0;
    SCR_GLOB[15] = Math.min(1, moveCount / 80);
    return (nMy << 16) | nOpp;
  }

  function evalNNUE(m, board, moveCount, me, stonesLeft) {
    var counts = extractFeatures(board, moveCount, me, stonesLeft, false);
    var nMy = counts >>> 16, nOpp = counts & 0xFFFF;
    SCR_V_IN.fill(0);
    var emb = m.vEmb;
    for (var i = 0; i < nMy; i++) {
      var off = SCR_MY_PATS[i] * VH;
      for (var h = 0; h < VH; h++) SCR_V_IN[h] += emb[off + h];
    }
    for (var i2 = 0; i2 < nOpp; i2++) {
      var off2 = SCR_OPP_PATS[i2] * VH;
      for (var h2 = 0; h2 < VH; h2++) SCR_V_IN[VH + h2] += emb[off2 + h2];
    }
    for (var h3 = 0; h3 < VH * 2; h3++) {
      var x = SCR_V_IN[h3] * 0.125;
      SCR_V_IN[h3] = x < -4 ? -4 : (x > 4 ? 4 : x);
    }
    for (var g = 0; g < 16; g++) SCR_V_IN[VH * 2 + g] = SCR_GLOB[g];

    var w1 = m.vW1, b1 = m.vB1;
    for (var i3 = 0; i3 < V_H1; i3++) {
      var s = b1[i3], row = i3 * V_IN;
      for (var j = 0; j < V_IN; j++) s += w1[row + j] * SCR_V_IN[j];
      SCR_V_H1[i3] = s > 0 ? (s < 4 ? s : 4) : 0;
    }
    var w2 = m.vW2, b2 = m.vB2;
    for (var i4 = 0; i4 < V_H2; i4++) {
      var s2 = b2[i4], row2 = i4 * V_H1;
      for (var j2 = 0; j2 < V_H1; j2++) s2 += w2[row2 + j2] * SCR_V_H1[j2];
      SCR_V_H2[i4] = s2 > 0 ? (s2 < 4 ? s2 : 4) : 0;
    }
    var out = m.vB3, w3 = m.vW3;
    for (var i5 = 0; i5 < V_H2; i5++) out += w3[i5] * SCR_V_H2[i5];
    return Math.tanh(out);
  }

  function evalResNet(m, board, moveCount, me, stonesLeft, outPolicy) {
    extractFeatures(board, moveCount, me, stonesLeft, true);
    var opp = 3 - me, slVal = stonesLeft === 2 ? 1 : 0;
    for (var i = 0; i < SIZE; i++) {
      SCR_INP[i] = board[i] === me ? 1 : 0;
      SCR_INP[SIZE + i] = board[i] === opp ? 1 : 0;
      SCR_INP[2 * SIZE + i] = SCR_MY_HEAT[i];
      SCR_INP[3 * SIZE + i] = SCR_OPP_HEAT[i];
      SCR_INP[4 * SIZE + i] = slVal;
    }
    // Stem 3x3 Conv
    var stemW = m.stemW, stemB = m.stemB;
    for (var oc = 0; oc < C_CH; oc++) {
      var b0 = stemB[oc], oOff = oc * SIZE;
      for (var y = 0; y < N; y++) {
        for (var x = 0; x < N; x++) {
          var s = b0;
          for (var ic = 0; ic < C_IN; ic++) {
            var kOff = (oc * C_IN + ic) * 9, iOff = ic * SIZE;
            for (var ky = -1; ky <= 1; ky++) {
              var yy = y + ky; if (yy < 0 || yy >= N) continue;
              var yRow = iOff + yy * N, kRow = kOff + (ky + 1) * 3;
              for (var kx = -1; kx <= 1; kx++) {
                var xx = x + kx; if (xx < 0 || xx >= N) continue;
                s += stemW[kRow + kx + 1] * SCR_INP[yRow + xx];
              }
            }
          }
          SCR_FEAT[oOff + y * N + x] = s > 0 ? s : 0;
        }
      }
    }
    // 4x Depthwise 5x5 + Pointwise 1x1 Residual Blocks
    for (var blk = 0; blk < C_BLOCKS; blk++) {
      var dwW = m.dwW[blk], dwB = m.dwB[blk], pwW = m.pwW[blk], pwB = m.pwB[blk];
      for (var c = 0; c < C_CH; c++) {
        var cOff = c * SIZE, kBase = c * 25, db = dwB[c];
        for (var y2 = 0; y2 < N; y2++) {
          for (var x2 = 0; x2 < N; x2++) {
            var s2 = db;
            for (var ky2 = -2; ky2 <= 2; ky2++) {
              var yy2 = y2 + ky2; if (yy2 < 0 || yy2 >= N) continue;
              var yRow2 = cOff + yy2 * N, kRow2 = kBase + (ky2 + 2) * 5;
              for (var kx2 = -2; kx2 <= 2; kx2++) {
                var xx2 = x2 + kx2; if (xx2 < 0 || xx2 >= N) continue;
                s2 += dwW[kRow2 + kx2 + 2] * SCR_FEAT[yRow2 + xx2];
              }
            }
            SCR_TMP[cOff + y2 * N + x2] = s2 > 0 ? s2 : 0;
          }
        }
      }
      for (var p = 0; p < SIZE; p++) {
        for (var c2 = 0; c2 < C_CH; c2++) SCR_COL[c2] = SCR_TMP[c2 * SIZE + p];
        for (var oc2 = 0; oc2 < C_CH; oc2++) {
          var s3 = pwB[oc2] + SCR_FEAT[oc2 * SIZE + p], row = oc2 * C_CH;
          for (var ic2 = 0; ic2 < C_CH; ic2++) s3 += pwW[row + ic2] * SCR_COL[ic2];
          SCR_FEAT[oc2 * SIZE + p] = s3 > 0 ? s3 : 0;
        }
      }
    }
    // Policy head
    if (outPolicy) {
      var pw1 = m.polW1, pb1 = m.polB1, pw2 = m.polW2, pb2 = m.polB2;
      for (var p2 = 0; p2 < SIZE; p2++) {
        var po = pb2;
        for (var oc3 = 0; oc3 < 8; oc3++) {
          var s4 = pb1[oc3], row2 = oc3 * C_CH;
          for (var ic3 = 0; ic3 < C_CH; ic3++) s4 += pw1[row2 + ic3] * SCR_FEAT[ic3 * SIZE + p2];
          if (s4 > 0) po += pw2[oc3] * s4;
        }
        outPolicy[p2] = po;
      }
    }
    // Value head
    var vcw = m.valCW, vcb = m.valCB;
    for (var vc = 0; vc < 4; vc++) {
      var sum = 0, mx = 0, vRow = vc * C_CH, vb = vcb[vc];
      for (var p3 = 0; p3 < SIZE; p3++) {
        var s5 = vb;
        for (var ic4 = 0; ic4 < C_CH; ic4++) s5 += vcw[vRow + ic4] * SCR_FEAT[ic4 * SIZE + p3];
        if (s5 > 0) { sum += s5; if (s5 > mx) mx = s5; }
      }
      SCR_VPOOL[vc] = sum / SIZE;
      SCR_VPOOL[4 + vc] = mx;
    }
    for (var g2 = 0; g2 < 16; g2++) SCR_VPOOL[8 + g2] = SCR_GLOB[g2];
    var f1w = m.valFC1W, f1b = m.valFC1B;
    for (var i6 = 0; i6 < 32; i6++) {
      var s6 = f1b[i6], row3 = i6 * 24;
      for (var j3 = 0; j3 < 24; j3++) s6 += f1w[row3 + j3] * SCR_VPOOL[j3];
      SCR_VH[i6] = s6 > 0 ? s6 : 0;
    }
    var vo = m.valFC2B, f2w = m.valFC2W;
    for (var i7 = 0; i7 < 32; i7++) vo += f2w[i7] * SCR_VH[i7];
    return Math.tanh(vo);
  }

  // ---- Exact Connect6 Threat Analysis & Immediate Win Check ----
  function findImmediateWin(board, me, stonesLeft) {
    var need = 6 - stonesLeft, bestWin = -1, bestCnt = -1;
    for (var w = 0; w < NUM_WIN; w++) {
      var base = w * 6, cnt = 0, blocked = false;
      for (var k = 0; k < 6; k++) {
        var v = board[WIN_CELLS[base + k]];
        if (v === me) cnt++;
        else if (v !== 0) { blocked = true; break; }
      }
      if (!blocked && cnt >= need && cnt > bestCnt) {
        bestCnt = cnt; bestWin = w;
        if (cnt === 5) break;
      }
    }
    if (bestWin < 0) return null;
    var out = [], base2 = bestWin * 6;
    for (var k2 = 0; k2 < 6; k2++) {
      var c = WIN_CELLS[base2 + k2];
      if (board[c] === 0) out.push(c);
    }
    return out; // length 1 or 2
  }

  function analyzeThreats(board, attacker) {
    var threatWins = [];
    for (var w = 0; w < NUM_WIN; w++) {
      var base = w * 6, cnt = 0, blocked = false;
      for (var k = 0; k < 6; k++) {
        var v = board[WIN_CELLS[base + k]];
        if (v === attacker) cnt++;
        else if (v !== 0) { blocked = true; break; }
      }
      if (!blocked && cnt >= 4) threatWins.push(w);
    }
    var nW = threatWins.length;
    if (!nW) return { level: 0, singleBlocks: [], pairs: [] };

    var hit = new Uint8Array(SIZE), cand = [];
    for (var i = 0; i < nW; i++) {
      var base2 = threatWins[i] * 6;
      for (var k2 = 0; k2 < 6; k2++) {
        var c = WIN_CELLS[base2 + k2];
        if (board[c] === 0) {
          if (hit[c] === 0) cand.push(c);
          hit[c]++;
        }
      }
    }
    var singleBlocks = [];
    for (var j = 0; j < cand.length; j++) if (hit[cand[j]] === nW) singleBlocks.push(cand[j]);
    if (singleBlocks.length) return { level: 1, singleBlocks: singleBlocks, pairs: [] };

    // Pick threat window with fewest empty cells (1 or 2)
    var bestW = threatWins[0], bestEmpty = 7;
    for (var i2 = 0; i2 < nW; i2++) {
      var ec = 0, b3 = threatWins[i2] * 6;
      for (var k3 = 0; k3 < 6; k3++) if (board[WIN_CELLS[b3 + k3]] === 0) ec++;
      if (ec < bestEmpty) { bestEmpty = ec; bestW = threatWins[i2]; }
    }
    var firstCells = [], b4 = bestW * 6;
    for (var k4 = 0; k4 < 6; k4++) {
      var c2 = WIN_CELLS[b4 + k4];
      if (board[c2] === 0) firstCells.push(c2);
    }
    var pairs = [], seen = new Set();
    for (var fi = 0; fi < firstCells.length; fi++) {
      var e1 = firstCells[fi], hit2 = new Uint8Array(SIZE), remCount = 0, cand2 = [];
      for (var i3 = 0; i3 < nW; i3++) {
        var b5 = threatWins[i3] * 6, covered = false;
        for (var k5 = 0; k5 < 6; k5++) if (WIN_CELLS[b5 + k5] === e1) { covered = true; break; }
        if (covered) continue;
        remCount++;
        for (var k6 = 0; k6 < 6; k6++) {
          var c3 = WIN_CELLS[b5 + k6];
          if (board[c3] === 0 && c3 !== e1) {
            if (hit2[c3] === 0) cand2.push(c3);
            hit2[c3]++;
          }
        }
      }
      for (var j2 = 0; j2 < cand2.length; j2++) {
        if (hit2[cand2[j2]] === remCount) {
          var a = Math.min(e1, cand2[j2]), b = Math.max(e1, cand2[j2]);
          var pk = a * SIZE + b;
          if (!seen.has(pk)) { seen.add(pk); pairs.push([a, b]); }
        }
      }
    }
    return { level: pairs.length ? 2 : 3, singleBlocks: [], pairs: pairs };
  }

  // ---- Heuristic Evaluators ----
  var ATT_W = [0, 3, 28, 260, 4200, 50000];
  var DEF_W = [0, 2.5, 24, 240, 4500, 55000];
  var BOARD_W = [0, 2, 24, 220, 2800, 8000, 100000];

  function heuristicCellScore(board, pos, me) {
    var opp = 3 - me, s = 0, a3 = 0, d3 = 0, a2 = 0, d2 = 0;
    var wins = CELL_WINDOWS[pos];
    for (var i = 0; i < wins.length; i++) {
      var base = wins[i] * 6, mc = 0, oc = 0;
      for (var k = 0; k < 6; k++) {
        var v = board[WIN_CELLS[base + k]];
        if (v === me) mc++; else if (v !== 0) oc++;
      }
      if (oc === 0 && mc > 0) { s += ATT_W[mc]; if (mc === 3) a3++; else if (mc === 2) a2++; }
      if (mc === 0 && oc > 0) { s += DEF_W[oc]; if (oc === 3) d3++; else if (oc === 2) d2++; }
    }
    if (a3 >= 2) s += 450;
    if (d3 >= 2) s += 420;
    if (a2 >= 3) s += 80;
    if (d2 >= 3) s += 70;
    var x = pos % N, y = Math.floor(pos / N);
    return s + (18 - Math.abs(x - 9) - Math.abs(y - 9)) * 0.4;
  }

  function heuristicBoardEval(board, me) {
    var opp = 3 - me, score = 0;
    for (var w = 0; w < NUM_WIN; w++) {
      var base = w * 6, mc = 0, oc = 0;
      for (var k = 0; k < 6; k++) {
        var v = board[WIN_CELLS[base + k]];
        if (v === me) mc++; else if (v !== 0) oc++;
      }
      if (oc === 0 && mc > 0) score += BOARD_W[mc];
      else if (mc === 0 && oc > 0) score -= BOARD_W[oc] * 1.08;
    }
    return Math.tanh(score / 1800);
  }

  function getCandidates(board, radius) {
    radius = radius || 2;
    var mark = new Uint8Array(SIZE), out = [], used = false;
    for (var i = 0; i < SIZE; i++) {
      if (!board[i]) continue;
      used = true;
      var x = i % N, y = Math.floor(i / N);
      for (var dy = -radius; dy <= radius; dy++) {
        var yy = y + dy; if (yy < 0 || yy >= N) continue;
        for (var dx = -radius; dx <= radius; dx++) {
          var xx = x + dx; if (xx < 0 || xx >= N) continue;
          var p = yy * N + xx;
          if (!board[p] && !mark[p]) { mark[p] = 1; out.push(p); }
        }
      }
    }
    if (!used) return [9 * N + 9];
    if (!out.length) for (var j = 0; j < SIZE; j++) if (!board[j]) out.push(j);
    return out;
  }

  function pickEmptyNot(board, avoid) {
    var cands = getCandidates(board, 2);
    for (var i = 0; i < cands.length; i++) if (cands[i] !== avoid && !board[cands[i]]) return cands[i];
    for (var j = 0; j < SIZE; j++) if (j !== avoid && !board[j]) return j;
    return -1;
  }

  // ---- Tier 1: "菜" (noob) — playful, clumsy beginner ----
  function chooseNoob(board, me, stonesLeft, moveCount, rnd) {
    if (moveCount === 0) {
      var rx = 7 + Math.floor(rnd() * 5), ry = 7 + Math.floor(rnd() * 5);
      return { moves: [ry * N + rx], depth: 0 };
    }
    // Sometimes sees immediate wins, sometimes misses broken-4 wins
    var win = findImmediateWin(board, me, stonesLeft);
    if (win) {
      var seeProb = win.length === 1 ? 0.80 : 0.50;
      if (rnd() < seeProb) return { moves: win.slice(0, stonesLeft), depth: 0 };
    }
    var chosen = [];
    // Clumsy threat defense: only notices threats ~60% of the time, and only blocks 1 spot
    var oppT = analyzeThreats(board, 3 - me);
    if (oppT.level >= 1 && rnd() < 0.60) {
      var blockPool = oppT.singleBlocks.length ? oppT.singleBlocks : (oppT.pairs.length ? oppT.pairs[0] : []);
      if (blockPool.length) {
        var bp = blockPool[Math.floor(rnd() * blockPool.length)];
        board[bp] = me;
        chosen.push(bp);
      }
    }
    while (chosen.length < stonesLeft) {
      var cands = getCandidates(board, 2);
      if (!cands.length) break;
      var ranked = cands.map(function (c) {
        return { c: c, s: heuristicCellScore(board, c, me) * (0.25 + rnd() * 1.5) + rnd() * 65 };
      }).sort(function (a, b) { return b.s - a.s; });
      var pool = Math.min(ranked.length, 10);
      var pick = ranked[Math.floor(rnd() * Math.min(pool, 6))].c;
      board[pick] = me;
      chosen.push(pick);
    }
    for (var u = 0; u < chosen.length; u++) board[chosen[u]] = 0;
    return { moves: chosen, depth: 0 };
  }

  // ---- Pair generator shared by "中等马" and "神" ----
  function genPairs(board, me, topSingles, maxPairs, policyMap) {
    function cellScore(c) {
      var h = heuristicCellScore(board, c, me);
      if (policyMap) h += policyMap[c] * 220;
      return h;
    }
    var oppT = analyzeThreats(board, 3 - me);
    var res = [];
    if (oppT.level === 3) {
      var c0 = getCandidates(board, 2);
      if (c0.length >= 2) return [{ p1: c0[0], p2: c0[1], s: -1000 }];
      return [];
    }
    if (oppT.level === 2) {
      for (var i = 0; i < oppT.pairs.length; i++) {
        var pr = oppT.pairs[i];
        res.push({ p1: pr[0], p2: pr[1], s: cellScore(pr[0]) + cellScore(pr[1]) });
      }
      res.sort(function (a, b) { return b.s - a.s; });
      return res.slice(0, maxPairs);
    }
    if (oppT.level === 1) {
      var blocks = oppT.singleBlocks.map(function (c) { return { c: c, s: cellScore(c) }; });
      blocks.sort(function (a, b) { return b.s - a.s; });
      var nb = Math.min(blocks.length, 4);
      var seen1 = new Set();
      for (var bi = 0; bi < nb; bi++) {
        var p1 = blocks[bi].c;
        board[p1] = me;
        var cands1 = getCandidates(board, 2);
        var scs = cands1.map(function (c) { return { c: c, s: cellScore(c) }; });
        scs.sort(function (a, b) { return b.s - a.s; });
        var k2 = Math.min(scs.length, Math.max(4, Math.ceil(maxPairs / nb)));
        for (var j = 0; j < k2; j++) {
          var p2 = scs[j].c;
          var key = Math.min(p1, p2) * SIZE + Math.max(p1, p2);
          if (!seen1.has(key)) {
            seen1.add(key);
            res.push({ p1: p1, p2: p2, s: blocks[bi].s + scs[j].s });
          }
        }
        board[p1] = 0;
      }
      res.sort(function (a, b) { return b.s - a.s; });
      return res.slice(0, maxPairs);
    }

    var cands = getCandidates(board, 2);
    var sc1 = cands.map(function (c) { return { c: c, s: cellScore(c) }; });
    sc1.sort(function (a, b) { return b.s - a.s; });
    var k1 = Math.min(sc1.length, topSingles);
    var seenPair = new Set();
    for (var i2 = 0; i2 < k1; i2++) {
      var a1 = sc1[i2].c;
      for (var j2 = i2 + 1; j2 < k1; j2++) {
        var b1 = sc1[j2].c;
        var pk = Math.min(a1, b1) * SIZE + Math.max(a1, b1);
        seenPair.add(pk);
        res.push({ p1: a1, p2: b1, s: sc1[i2].s + sc1[j2].s });
      }
      if (i2 < 4) {
        board[a1] = me;
        var wins = CELL_WINDOWS[a1];
        for (var wi = 0; wi < wins.length; wi++) {
          var base = wins[wi] * 6, mc = 0, oc = 0;
          for (var kk = 0; kk < 6; kk++) {
            var v = board[WIN_CELLS[base + kk]];
            if (v === me) mc++; else if (v !== 0) { oc++; break; }
          }
          if (oc === 0 && mc >= 3) {
            for (var kk2 = 0; kk2 < 6; kk2++) {
              var b2 = WIN_CELLS[base + kk2];
              if (board[b2] !== 0) continue;
              var pk2 = Math.min(a1, b2) * SIZE + Math.max(a1, b2);
              if (!seenPair.has(pk2)) {
                seenPair.add(pk2);
                res.push({ p1: a1, p2: b2, s: sc1[i2].s + cellScore(b2) + 140 });
              }
            }
          }
        }
        board[a1] = 0;
      }
    }
    res.sort(function (a, b) { return b.s - a.s; });
    return res.slice(0, maxPairs);
  }

  // ---- Exact Double-Threat Generator & Threat-Space Search (TSS / VC2) for "神" ----
  function genDoubleThreats(board, me, maxOut, policyMap) {
    var oppT = analyzeThreats(board, 3 - me);
    if (oppT.level >= 2) return [];
    var hot = new Uint8Array(SIZE), hotCells = [];
    for (var w = 0; w < NUM_WIN; w++) {
      var base = w * 6, mc = 0, oc = 0;
      for (var k = 0; k < 6; k++) {
        var v = board[WIN_CELLS[base + k]];
        if (v === me) mc++; else if (v !== 0) { oc++; break; }
      }
      if (oc === 0 && mc >= 2) {
        for (var k2 = 0; k2 < 6; k2++) {
          var c = WIN_CELLS[base + k2];
          if (board[c] === 0 && !hot[c]) { hot[c] = 1; hotCells.push(c); }
        }
      }
    }
    if (!hotCells.length) return [];
    var ranked = hotCells.map(function (c) {
      return { c: c, s: heuristicCellScore(board, c, me) + (policyMap ? policyMap[c] * 180 : 0) };
    }).sort(function (a, b) { return b.s - a.s; });

    var out = [], lim = Math.min(ranked.length, 16);
    if (oppT.level === 1) {
      for (var bi = 0; bi < oppT.singleBlocks.length; bi++) {
        var p1 = oppT.singleBlocks[bi];
        board[p1] = me;
        for (var j = 0; j < lim; j++) {
          var p2 = ranked[j].c;
          if (p2 === p1 || board[p2]) continue;
          board[p2] = me;
          var myT = analyzeThreats(board, me);
          board[p2] = 0;
          if (myT.level >= 2) out.push({ p1: p1, p2: p2, s: (myT.level >= 3 ? 1e6 : 0) + ranked[j].s });
        }
        board[p1] = 0;
      }
    } else {
      for (var i = 0; i < lim; i++) {
        var a = ranked[i].c;
        board[a] = me;
        for (var j2 = i + 1; j2 < lim; j2++) {
          var b = ranked[j2].c;
          board[b] = me;
          var myT2 = analyzeThreats(board, me);
          board[b] = 0;
          if (myT2.level >= 2) out.push({ p1: a, p2: b, s: (myT2.level >= 3 ? 1e6 : 0) + ranked[i].s + ranked[j2].s });
        }
        board[a] = 0;
      }
    }
    out.sort(function (a, b) { return b.s - a.s; });
    return out.slice(0, maxOut);
  }

  // ---- Main Entry: choose(moves, level, options) ----
  // Returns { moves: [p1] or [p1, p2], depth, nodes, elapsed, tactical, neural }
  function choose(moves, level, options) {
    options = options || {};
    var st = E.replay(moves);
    if (st.result !== null) return { moves: [], depth: 0 };
    var board = st.board, me = st.turn, stonesLeft = st.stonesLeft, moveCount = moves.length;
    var rnd = options.random || Math.random;
    var started = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    function now() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

    // Tier 1: 菜
    if (level === 'noob') {
      var nb = chooseNoob(board, me, stonesLeft, moveCount, rnd);
      nb.elapsed = now() - started;
      return nb;
    }

    // Opening center move
    if (moveCount === 0) return { moves: [9 * N + 9], depth: 0, elapsed: now() - started };

    // Immediate win check (both 中等马 & 神)
    var winNow = findImmediateWin(board, me, stonesLeft);
    if (winNow) {
      // If 1 stone already makes 6, return just that 1 stone!
      return { moves: winNow.slice(0, stonesLeft), depth: 0, tactical: true, elapsed: now() - started };
    }

    var isGod = level === 'god';
    var model = isGod ? getModel() : false;
    var useNN = !!(isGod && model);
    var budget = options.budget !== undefined ? options.budget : (isGod ? 2000 : 400);
    var deadline = started + budget;
    var nodes = 0, timeout = {};
    function checkTime() { if ((nodes & 31) === 0 && now() >= deadline) throw timeout; }

    // Handle rare 1-stone remaining turn (e.g. player requested Hint after placing 1st of 2 stones)
    if (stonesLeft === 1) {
      var oppT1 = analyzeThreats(board, 3 - me);
      var pool1 = oppT1.level === 1 ? oppT1.singleBlocks : getCandidates(board, 2);
      var pol1 = null;
      if (useNN) { pol1 = new Float32Array(SIZE); evalResNet(model, board, moveCount, me, 1, pol1); }
      var best1 = pool1[0], bestS1 = -1e9;
      for (var i1 = 0; i1 < pool1.length; i1++) {
        var c1 = pool1[i1];
        board[c1] = me;
        var v1 = useNN ? -evalNNUE(model, board, moveCount + 1, 3 - me, 2) : -heuristicBoardEval(board, 3 - me);
        if (pol1) v1 += pol1[c1] * 0.08;
        v1 += heuristicCellScore(board, c1, me) * 0.0001;
        board[c1] = 0;
        if (v1 > bestS1) { bestS1 = v1; best1 = c1; }
      }
      return { moves: [best1], depth: 1, neural: useNN, elapsed: now() - started };
    }

    // Compute Zobrist hash of current board
    var hLo = 0, hHi = 0;
    for (var zi = 0; zi < SIZE; zi++) {
      if (board[zi]) {
        hLo = (hLo ^ Z_LO[zi * 3 + board[zi]]) >>> 0;
        hHi = (hHi ^ Z_HI[zi * 3 + board[zi]]) >>> 0;
      }
    }

    function placeZ(p, c) {
      board[p] = c;
      hLo = (hLo ^ Z_LO[p * 3 + c]) >>> 0;
      hHi = (hHi ^ Z_HI[p * 3 + c]) >>> 0;
    }
    function unplaceZ(p, c) {
      board[p] = 0;
      hLo = (hLo ^ Z_LO[p * 3 + c]) >>> 0;
      hHi = (hHi ^ Z_HI[p * 3 + c]) >>> 0;
    }

    // ---- Threat-Space Search (TSS / VC2) for "神" ----
    var tssTT = new Map();
    function tssWin(attacker, depth, tssDeadline, rootPol) {
      nodes++;
      if ((nodes & 15) === 0 && now() >= tssDeadline) return null;
      var w = findImmediateWin(board, attacker, 2);
      if (w) return w;
      if (depth <= 0) return null;
      var key = (hHi * 4294967296 + hLo) + ':' + attacker + ':' + depth;
      if (tssTT.has(key)) return tssTT.get(key);

      var threats = genDoubleThreats(board, attacker, depth >= 6 ? 10 : 6, rootPol);
      var defender = 3 - attacker;
      for (var i = 0; i < threats.length; i++) {
        var mv = threats[i];
        placeZ(mv.p1, attacker); placeZ(mv.p2, attacker);
        var myT = analyzeThreats(board, attacker);
        var defWin = findImmediateWin(board, defender, 2);
        if (myT.level >= 3) {
          unplaceZ(mv.p2, attacker); unplaceZ(mv.p1, attacker);
          if (!defWin) { var r3 = [mv.p1, mv.p2]; tssTT.set(key, r3); return r3; }
          continue;
        }
        if (defWin) { unplaceZ(mv.p2, attacker); unplaceZ(mv.p1, attacker); continue; }
        var allLost = myT.pairs.length > 0;
        for (var j = 0; j < myT.pairs.length; j++) {
          var dp = myT.pairs[j];
          placeZ(dp[0], defender); placeZ(dp[1], defender);
          var sub = tssWin(attacker, depth - 2, tssDeadline, null);
          unplaceZ(dp[1], defender); unplaceZ(dp[0], defender);
          if (!sub) { allLost = false; break; }
        }
        unplaceZ(mv.p2, attacker); unplaceZ(mv.p1, attacker);
        if (allLost) { var rw = [mv.p1, mv.p2]; tssTT.set(key, rw); return rw; }
      }
      if (tssTT.size < 60000) tssTT.set(key, null);
      return null;
    }

    var rootPolicy = null;
    if (useNN) {
      rootPolicy = new Float32Array(SIZE);
      evalResNet(model, board, moveCount, me, 2, rootPolicy);
    }

    // 1. For "神", run progressive TSS (depth 4 -> 8) first!
    if (isGod) {
      var tssCap = started + Math.min(budget * 0.40, 750);
      for (var td = 4; td <= 8; td += 2) {
        if (now() >= tssCap) break;
        var winPair = tssWin(me, td, tssCap, rootPolicy);
        if (winPair) {
          if (winPair.length === 1) {
            var extra = pickEmptyNot(board, winPair[0]);
            if (extra >= 0) winPair = [winPair[0], extra];
          }
          return { moves: winPair, depth: td, nodes: nodes, tactical: true, neural: useNN, elapsed: now() - started };
        }
      }
    }

    // 2. Generate ordered root move pairs
    var rootPairs = genPairs(board, me, isGod ? 12 : 9, isGod ? 16 : 11, rootPolicy);
    if (!rootPairs.length) {
      var fb = getCandidates(board, 2);
      return { moves: fb.slice(0, 2), depth: 0, elapsed: now() - started };
    }
    if (rootPairs.length === 1) {
      return { moves: [rootPairs[0].p1, rootPairs[0].p2], depth: 1, tactical: true, neural: useNN, elapsed: now() - started };
    }

    function evalLeaf(turn, mc) {
      if (useNN) {
        return 0.72 * evalNNUE(model, board, mc, turn, 2) + 0.28 * heuristicBoardEval(board, turn);
      }
      return heuristicBoardEval(board, turn);
    }

    var abTT = new Map();
    function alphaBeta(turn, depth, alpha, beta, mc) {
      checkTime();
      nodes++;
      if (findImmediateWin(board, turn, 2)) return 0.99 - (mc - moveCount) * 0.001;
      var oppT = analyzeThreats(board, 3 - turn);
      if (oppT.level >= 3) return -0.98 + (mc - moveCount) * 0.001;
      if (depth <= 0) return evalLeaf(turn, mc);

      var ttKey = (hHi * 4294967296 + hLo) + ':' + turn;
      var entry = abTT.get(ttKey);
      if (entry && entry.d >= depth) {
        if (entry.f === 0) return entry.v;
        if (entry.f === 1 && entry.v >= beta) return entry.v;
        if (entry.f === 2 && entry.v <= alpha) return entry.v;
      }

      var pairs = genPairs(board, turn, isGod ? 8 : 7, depth >= 2 ? (isGod ? 10 : 7) : 6, null);
      if (!pairs.length) return 0;
      var origAlpha = alpha, best = -2;
      for (var i = 0; i < pairs.length; i++) {
        var mv = pairs[i];
        placeZ(mv.p1, turn); placeZ(mv.p2, turn);
        var v;
        try { v = -alphaBeta(3 - turn, depth - 1, -beta, -alpha, mc + 2); }
        finally { unplaceZ(mv.p2, turn); unplaceZ(mv.p1, turn); }
        if (v > best) best = v;
        if (v > alpha) alpha = v;
        if (alpha >= beta) break;
      }
      if (abTT.size < 40000) {
        abTT.set(ttKey, { d: depth, v: best, f: best <= origAlpha ? 2 : (best >= beta ? 1 : 0) });
      }
      return best;
    }

    var bestPair = rootPairs[0], depthDone = 0;
    var maxDepth = isGod ? 3 : 2;
    for (var depth = 1; depth <= maxDepth; depth++) {
      var iterBest = bestPair, iterVal = -2;
      try {
        // Put previous iteration's best first
        rootPairs.sort(function (a, b) {
          var ba = (a.p1 === bestPair.p1 && a.p2 === bestPair.p2) ? 1 : 0;
          var bb = (b.p1 === bestPair.p1 && b.p2 === bestPair.p2) ? 1 : 0;
          return bb - ba;
        });
        for (var i = 0; i < rootPairs.length; i++) {
          checkTime();
          var mv = rootPairs[i];
          placeZ(mv.p1, me); placeZ(mv.p2, me);
          var v;
          try {
            v = -alphaBeta(3 - me, depth - 1, -2, -iterVal, moveCount + 2);
            // GPU-trained 2D ResNet root value refinement on top candidates
            if (useNN && depth >= 2 && i < 6 && Math.abs(v) < 0.90) {
              var rv = -evalResNet(model, board, moveCount + 2, 3 - me, 2, null);
              v = 0.65 * v + 0.35 * rv;
            }
            // Defensive TSS check for "神" so it avoids walking into forced double-threat traps
            if (isGod && depth >= 2 && i < 6 && v > -0.80) {
              var defCap = Math.min(deadline, now() + 90);
              tssTT.clear();
              if (tssWin(3 - me, 4, defCap, null)) v = -0.95;
            }
          } finally {
            unplaceZ(mv.p2, me); unplaceZ(mv.p1, me);
          }
          if (v > iterVal) { iterVal = v; iterBest = mv; }
        }
        bestPair = iterBest;
        depthDone = depth;
        if (iterVal >= 0.95) break;
      } catch (e) {
        if (e !== timeout) throw e;
        break;
      }
    }

    return {
      moves: [bestPair.p1, bestPair.p2],
      depth: depthDone,
      nodes: nodes,
      neural: useNN,
      elapsed: now() - started
    };
  }

  // Worker failure fallback: fast local tactical move
  function fallback(moves, level, callback) {
    var cancelled = false;
    setTimeout(function () {
      if (cancelled) return;
      try {
        var r = choose(moves, level === 'noob' ? 'noob' : 'medium', { budget: 120 });
        callback(r.moves);
      } catch (e) {
        callback([]);
      }
    }, 0);
    return function () { cancelled = true; };
  }

  var api = {
    choose: choose,
    fallback: fallback,
    analyzeThreats: analyzeThreats,
    findImmediateWin: findImmediateWin,
    hasNeuralModel: function () { return !!getModel(); }
  };
  root.Connect6AI = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
