'use strict';
const assert=require('node:assert/strict'),E=require('../web/static/js/games/doudizhu-engine.js');
function cards(rs){const used={};return rs.map(r=>r>=16?r+36:(r-3)*4+(used[r]=(used[r]||0)+1)-1);}
const cases=[[[3],'single'],[[4,4],'pair'],[[5,5,5],'triple'],[[3,3,3,4],'tripleSingle'],[[3,3,3,4,4],'triplePair'],[[3,4,5,6,7],'straight'],[[3,3,4,4,5,5],'pairs'],[[3,3,3,4,4,4],'triples'],[[3,3,3,4,4,4,5,6],'planeSingle'],[[3,3,3,4,4,4,5,5,6,6],'planePair'],[[3,3,3,3,4,4],'fourSingle'],[[3,3,3,3,4,4,5,5],'fourPair'],[[3,3,3,3],'bomb'],[[16,17],'rocket']];
for(const [rs,type]of cases){assert.equal(E.classify(cards(rs)).type,type);assert(E.moves(cards(rs),null).some(m=>m.n===rs.length));}
for(const rs of [[11,12,13,14,15],[3,3,4,4],[3,3,3,4,4,4,16,17],[3,3,3,3,16,17],[3,3,3,3,4,4,4,4],[3,3,3,4,4,4,5]]) assert.equal(E.classify(cards(rs)),null);
assert.equal(E.classify([0,0]),null);assert.equal(E.classify([54]),null);
assert(E.beats(E.classify(cards([4,4])),E.classify(cards([3,3]))));
assert(!E.beats(E.classify(cards([4])),E.classify(cards([3,3]))));
assert(E.beats(E.classify(cards([3,3,3,3])),E.classify(cards([17]))));
assert(!E.beats(E.classify(cards([3,3,3,3])),E.classify(cards([16,17]))));
let seed=9143;const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
const roles=new Set(), samples={easy:[],normal:[],hard:[]};let total=0;
for(let game=0;game<90;game++){
 const s=E.deal(random);roles.add(s.landlord);assert.equal(new Set(s.hands.flat()).size,54);assert(E.valid(s));
 for(let turn=0;s.winner===null;turn++){
  assert(turn<250);const p=s.turn,level=['easy','normal','hard'][game%3],v={level,hand:s.hands[p],player:p,landlord:s.landlord,last:s.last,target:s.target,counts:s.hands.map(h=>h.length),history:s.history.flatMap(m=>m.cards)};
  const t=performance.now(),move=E.choose(v);samples[level].push(performance.now()-t);assert(E.play(s,move));total++;
 }
 assert(E.valid(s));assert.equal(s.hands[s.winner].length,0);assert(!E.play(s,[]));
 const bad=structuredClone(s);bad.multiplier++;assert(!E.valid(bad));
}
assert.equal(roles.size,3);
const s=E.deal(random);assert(!E.play(s,[]));
const hand=cards([3,3,3,4,4,4,8,9,11]),view={hand,player:0,landlord:0,last:0,target:null,counts:[8,7,7],history:[]};
assert.equal(E.choose({...view,level:'easy'}).length,1);assert(E.choose({...view,level:'normal'}).length>1);assert(E.choose({...view,level:'hard'}).length>1);
const ally={...view,player:1,landlord:0,last:2,target:E.classify(cards([3])),counts:[6,8,1]};assert.deepEqual(E.choose({...ally,level:'normal'}),[]);assert.deepEqual(E.choose({...ally,level:'hard'}),[]);
const finish={...view,hand:cards([16,17]),target:E.classify(cards([15,15])),counts:[2,3,3]};assert.equal(E.choose({...finish,level:'hard'}).length,2);
const spring={...E.deal(),hands:[cards([3]),cards([4]),cards([5])],landlord:0,turn:0,last:0};assert(E.play(spring,cards([3])));assert(spring.spring);assert.equal(spring.multiplier,2);
const pass={...E.deal(),hands:[cards([3,6]),cards([4,7]),cards([5,8])],landlord:0,turn:0,last:0};assert(E.play(pass,cards([3])));assert(E.play(pass,[]));assert(E.play(pass,[]));assert.equal(pass.target,null);assert.equal(pass.turn,0);
console.log(`PASS: 14 patterns, invalid patterns, comparison, ${total} legal turns in 90 completed games, 3 levels, team play, spring, persistence replay.`);
for(const [level,times]of Object.entries(samples))console.log(level,'max ms',Math.max(...times).toFixed(1));
