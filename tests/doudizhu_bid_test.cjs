const assert=require('node:assert/strict'),E=require('../web/static/js/games/doudizhu-engine.js'),M=require('../web/static/js/games/doudizhu-match.js');
for(let mask=0;mask<8;mask++)for(let start=0;start<3;start++) {
 const r=M.fresh();M.prepare(r,E,'normal',true);const s=r.round;s.auction.start=start;s.turn=start;s.last=start;
 assert(M.valid(r,E));assert.deepEqual(s.hands.map(h=>h.length),[17,17,17]);
 let last=null;
 for(let i=0;i<3;i++) {const take=!!(mask&(1<<i));if(take)last=(start+i)%3;assert(M.bid(r,E,take));assert(M.valid(r,E));}
 if(mask===0){assert.notEqual(r.round,s);assert.equal(r.round.phase,'bidding');assert.equal(r.balance,3000);assert.equal(r.round.reveals[0],5);continue;}
 assert.equal(s.landlord,last);assert.equal(s.phase,'prepare');assert.equal(s.hands[last].length,20);assert.equal(new Set(s.hands.flat()).size,54);assert.equal(s.bidMultiplier,2**s.auction.actions.filter(a=>a.take).length);
 assert(!M.bid(r,E,true));
 const bad=structuredClone(r);bad.round.bidMultiplier*=2;assert(!M.valid(bad,E));
 const base={...s,bidMultiplier:1};assert.equal(M.stakes(s)[0],M.stakes(base)[0]*s.bidMultiplier);
}
console.log('PASS: 24 auctions, every starting seat/choice, redeal, hidden bottom, landlord allocation, multiplier, save replay and invalid actions.');
