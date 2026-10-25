const assert=require('node:assert/strict');
const E=require('../web/static/js/games/doudizhu-engine.js');
const M=require('../web/static/js/games/doudizhu-match.js');
for(let landlord=0;landlord<3;landlord++)for(let bits=0;bits<8;bits++)for(const reveal of [1,2,5]) {
  const s={landlord,multiplier:8,bidMultiplier:1,doubles:[0,1,2].map(i=>bits&(1<<i)?2:1),reveals:[reveal,2,1]};
  const stakes=M.stakes(s),common=100*8*Math.max(reveal,2);
  assert.equal(stakes[landlord],stakes.reduce((a,b,i)=>a+(i===landlord?0:b),0));
  for(let i=0;i<3;i++)if(i!==landlord)assert.equal(stakes[i],common*s.doubles[i]*s.doubles[landlord]);
  for(const winner of [landlord,(landlord+1)%3])for(const balance of [1,3000,100000]) {
    const run={balance,rounds:0,round:{...s,winner,settlement:null}};
    assert(M.settle(run));assert(run.balance>=0);assert.equal(run.round.settlement.delta,run.balance-balance);
    const snapshot=JSON.stringify(run);assert(!M.settle(run));assert.equal(JSON.stringify(run),snapshot);
  }
}
for(let n=0;n<15;n++) {
  const run=M.fresh();assert(M.valid(run,E));assert(M.prepare(run,E,'easy',n%2===0));assert(M.valid(run,E));
  assert(!M.prepare(run,E,'easy'));while(run.round.phase==='bidding')M.bid(run,E,true);run.round.phase='playing';
  while(run.round.winner===null){const s=run.round,p=s.turn;assert(E.play(s,E.choose({hand:s.hands[p],level:'easy',player:p,landlord:s.landlord,last:s.last,target:s.target,counts:s.hands.map(h=>h.length),history:[]})));}
  assert(M.settle(run));assert(M.valid(run,E));
  const bad=structuredClone(run);bad.round.settlement.delta++;assert(!M.valid(bad,E));
  if(run.balance===0)assert(!M.prepare(run,E,'easy'));
}
console.log('Scoring: 72 factor combinations, 432 settlements, 15 complete games, caps, replay validation and duplicate settlement passed.');
