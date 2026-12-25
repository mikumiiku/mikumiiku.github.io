'use strict';
const assert = require('assert');
const E = require('../web/static/js/games/connect6-engine.js');
const AI = require('../web/static/js/games/connect6-ai.js');

function pt(x, y) { return y * 19 + x; }

// 1. Turn order: 1 black, then 2 white, 2 black, 2 white...
assert.strictEqual(E.colorAt(0), 1);
assert.strictEqual(E.stonesLeftAt(0), 1);
assert.strictEqual(E.colorAt(1), 2);
assert.strictEqual(E.stonesLeftAt(1), 2);
assert.strictEqual(E.colorAt(2), 2);
assert.strictEqual(E.stonesLeftAt(2), 1);
assert.strictEqual(E.colorAt(3), 1);
assert.strictEqual(E.stonesLeftAt(3), 2);
assert.strictEqual(E.colorAt(4), 1);
assert.strictEqual(E.stonesLeftAt(4), 1);

// 2. 5 in a row does NOT win; 6 in a row DOES win immediately (even on 1st of 2 stones)
let moves = [
  pt(9, 9),                // B1
  pt(0, 0), pt(1, 0),      // W2
  pt(10, 9), pt(11, 9),    // B2 -> 3 in row
  pt(2, 0), pt(3, 0),      // W2
  pt(12, 9), pt(13, 9),    // B2 -> 5 in row (not win yet)
  pt(4, 0), pt(0, 1),      // W2 (4 in row on top, not win)
];
let st = E.replay(moves);
assert.strictEqual(st.result, null, '5 in a row must not win Connect6');
assert.strictEqual(st.turn, 1);
assert.strictEqual(st.stonesLeft, 2);

let winSt = E.play(moves, pt(14, 9));
assert.strictEqual(winSt.result, 1, '6 in a row on 1st stone must win immediately');
assert.strictEqual(winSt.line.length, 6);

// 3. Neural model loaded for "神"
assert.strictEqual(AI.hasNeuralModel(), true, 'GPU-trained neural model must be loaded');

// 4. Exact immediate win & threat detection
const winPick = AI.choose(moves, 'god', { budget: 400 });
assert.strictEqual(winPick.moves.length, 1, '1-stone immediate win should return 1 stone');
assert.strictEqual(E.play(moves, winPick.moves[0]).result, 1);

// 5. Double threat detection: open 4 (..XXXX..) requires 2 blocking stones!
const b = E.empty();
b[pt(7, 9)] = 1; b[pt(8, 9)] = 1; b[pt(9, 9)] = 1; b[pt(10, 9)] = 1;
const t2 = AI.analyzeThreats(b, 1);
assert.strictEqual(t2.level, 2, 'open 4 in Connect6 is a double threat');
assert(t2.pairs.length >= 2, 'open 4 has valid 2-stone blocking pairs');

// Blocked on one side (OXXXX..) is only a single threat!
b[pt(6, 9)] = 2;
const t1 = AI.analyzeThreats(b, 1);
assert.strictEqual(t1.level, 1, 'one-side blocked 4 is a single threat');
assert(t1.singleBlocks.includes(pt(11, 9)));

// 6. Three-tier sanity match (fast): medium beats noob, god beats medium
function playMatch(blackLvl, whiteLvl, maxPlies, budgetMap) {
  const m = [];
  let state = E.replay(m);
  for (let p = 0; p < maxPlies && state.result === null; p++) {
    const lvl = state.turn === 1 ? blackLvl : whiteLvl;
    const res = AI.choose(m, lvl, { budget: budgetMap[lvl] });
    for (const cell of res.moves) {
      m.push(cell);
      state = E.replay(m);
      if (state.result !== null) break;
    }
  }
  return { result: state.result, stones: m.length };
}

console.log('Running JS AI tier validation matches...');
const budgets = { noob: 30, medium: 120, god: 450 };
let medVsNoob = 0, godVsMed = 0;
for (let g = 0; g < 4; g++) {
  const r1 = playMatch(g % 2 === 0 ? 'medium' : 'noob', g % 2 === 0 ? 'noob' : 'medium', 120, budgets);
  const medColor = g % 2 === 0 ? 1 : 2;
  if (r1.result === medColor) medVsNoob++;
  console.log(`  Medium vs Noob game ${g + 1}: winner=${r1.result} (med=${medColor}) stones=${r1.stones}`);
}
for (let g = 0; g < 4; g++) {
  const r2 = playMatch(g % 2 === 0 ? 'god' : 'medium', g % 2 === 0 ? 'medium' : 'god', 120, budgets);
  const godColor = g % 2 === 0 ? 1 : 2;
  if (r2.result === godColor) godVsMed++;
  console.log(`  God vs Medium game ${g + 1}: winner=${r2.result} (god=${godColor}) stones=${r2.stones}`);
}
assert(medVsNoob >= 3, `Expected Medium to beat Noob (got ${medVsNoob}/4)`);
assert(godVsMed >= 3, `Expected God to beat Medium (got ${godVsMed}/4)`);
console.log(`ALL CONNECT6 ENGINE & AI TESTS PASSED (Med vs Noob: ${medVsNoob}/4, God vs Med: ${godVsMed}/4)`);
