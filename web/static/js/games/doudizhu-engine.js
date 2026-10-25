(function (root) {
  'use strict';
  const rank = c => c < 52 ? Math.floor(c / 4) + 3 : c - 36;
  const sort = hand => hand.slice().sort((a, b) => rank(b) - rank(a) || b - a);
  function classify(cards) {
    if (!cards.length || new Set(cards).size !== cards.length || cards.some(c => !Number.isInteger(c) || c < 0 || c > 53)) return null;
    const counts = new Map(); cards.forEach(c => counts.set(rank(c), (counts.get(rank(c)) || 0) + 1));
    const keys = [...counts.keys()].sort((a,b) => a-b), n = cards.length;
    const make = (type, high, length = 1) => ({type, high, length, n});
    const chain = ks => ks.at(-1) < 15 && ks.every((k,i) => !i || k === ks[i-1]+1);
    if (n === 2 && keys[0] === 16 && keys[1] === 17) return make('rocket',17);
    if (keys.length === 1) return make(['','single','pair','triple','bomb'][n],keys[0]);
    if (n === 4 && [...counts.values()].includes(3)) return make('tripleSingle',keys.find(k => counts.get(k) === 3));
    if (n === 5 && keys.length === 2 && [...counts.values()].includes(3)) return make('triplePair',keys.find(k => counts.get(k) === 3));
    if (n >= 5 && keys.length === n && chain(keys)) return make('straight',keys.at(-1),n);
    if (n >= 6 && keys.length * 2 === n && keys.every(k => counts.get(k) === 2) && chain(keys)) return make('pairs',keys.at(-1),keys.length);
    for (const wing of [0,1,2]) {
      const len = n / (3 + wing);
      if (!Number.isInteger(len) || len < 2) continue;
      for (let start = 3; start + len - 1 <= 14; start++) {
        const body = Array.from({length:len}, (_,i) => start+i);
        if (!body.every(k => counts.get(k) >= 3)) continue;
        const rem = new Map(counts); body.forEach(k => rem.set(k,rem.get(k)-3));
        if (body.some(k => rem.get(k))) continue;
        const rest = [...rem.values()].filter(Boolean);
        if (wing === 0 && !rest.length || wing === 1 && rest.reduce((a,b) => a+b,0) === len && !(rem.get(16) && rem.get(17)) || wing === 2 && rest.length === len && rest.every(v => v === 2)) return make(['triples','planeSingle','planePair'][wing],start+len-1,len);
      }
    }
    const four = keys.find(k => counts.get(k) === 4);
    if (four && n === 6 && !(counts.get(16) && counts.get(17))) return make('fourSingle',four);
    if (four && n === 8 && keys.length === 3 && keys.filter(k => k !== four).every(k => counts.get(k) === 2)) return make('fourPair',four);
    return null;
  }
  function beats(a,b) {
    if (!a) return false; if (!b) return true;
    if (b.type === 'rocket') return false;
    if (a.type === 'rocket') return true;
    if (a.type === 'bomb' && b.type !== 'bomb') return true;
    return a.type === b.type && a.n === b.n && a.length === b.length && a.high > b.high;
  }
  function moves(hand, target) {
    const buckets = Array.from({length:18}, () => []); hand.forEach(c => buckets[rank(c)].push(c));
    const out = [], seen = new Set();
    function add(cs) { const p = classify(cs); if (!beats(p,target)) return; const key = cs.map(rank).sort((a,b)=>a-b).join(','); if (!seen.has(key)) { seen.add(key); out.push({cards:sort(cs), ...p}); } }
    function wings(body, count, size) {
      const excluded = new Set(body.map(rank)), choices = [];
      for(let r=3;r<=17;r++) if (!excluded.has(r)) for(let j=0;j+size<=buckets[r].length;j+=size) choices.push(buckets[r].slice(j,j+size));
      function visit(at, left, acc) { if (!left) { add(body.concat(acc)); return; } for(let i=at;i<=choices.length-left;i++) visit(i+1,left-1,acc.concat(choices[i])); }
      visit(0,count,[]);
    }
    for(let r=3;r<=17;r++) {
      for(let size=1;size<=buckets[r].length;size++) add(buckets[r].slice(0,size));
      if(buckets[r].length>=3) { wings(buckets[r].slice(0,3),1,1); wings(buckets[r].slice(0,3),1,2); }
      if(buckets[r].length===4) { wings(buckets[r],2,1); wings(buckets[r],2,2); }
    }
    if(buckets[16].length && buckets[17].length) add([52,53]);
    for(const [size,min] of [[1,5],[2,3],[3,2]]) for(let start=3;start<=14;start++) {
      let body=[];
      for(let end=start;end<=14 && buckets[end].length>=size;end++) {
        body=body.concat(buckets[end].slice(0,size)); const len=end-start+1;
        if(len<min) continue; add(body);
        if(size===3) { if(len*4<=hand.length) wings(body,len,1); if(len*5<=hand.length) wings(body,len,2); }
      }
    }
    return out;
  }
  function choose(view) {
    const options=moves(view.hand,view.target);
    if(!options.length) return [];
    const finish=options.find(m=>m.n===view.hand.length); if(finish) return finish.cards;
    if(view.level==='easy') {
      options.sort((a,b)=>a.high-b.high || a.n-b.n);
      return options[0].cards;
    }
    const partner=view.player!==view.landlord && view.last!==view.landlord && view.last!==view.player;
    if(view.target && partner) return [];
    const enemyNext=(view.player+1)%3;
    const danger=view.counts.some((n,i)=>i!==view.player && (view.player===view.landlord || i===view.landlord) && n<=2);
    function value(m) {
      const rest=view.hand.filter(c=>!m.cards.includes(c));
      const counts=Array(18).fill(0); rest.forEach(c=>counts[rank(c)]++);
      let groups=counts.filter(Boolean).length;
      for(let r=3;r<14;r++) if(counts[r] && counts[r+1]) groups-=.22;
      let score=groups*9+rest.length*.7+m.high*.32;
      if(m.type==='bomb'||m.type==='rocket') score+=18;
      if(view.target) score+=m.high*.7;
      if(danger && m.type==='single') score-=m.high*2;
      if(!view.target && view.counts[enemyNext]===1 && m.type==='single') score+=30;
      if(view.publicHands)for(let i=0;i<3;i++) {
        const visible=view.publicHands[i];
        if(i===view.player||!visible||(view.player!==view.landlord&&i!==view.landlord))continue;
        const ending=classify(visible);
        if(ending&&beats(ending,m))score+=80;
      }
      return score;
    }
    options.sort((a,b)=>value(a)-value(b));
    if(view.level!=='hard') return options[0].cards;
    const deadline=Date.now()+420, cache=new Map(); let nodes=0;
    function partition(hand,depth) {
      if(!hand.length)return 0;
      const key=hand.map(rank).sort((a,b)=>a-b).join(',');if(cache.has(key))return cache.get(key);
      const cs=Array(18).fill(0);hand.forEach(c=>cs[rank(c)]++);
      let best=cs.filter(Boolean).length;
      if(depth===0 || nodes++>600 || Date.now()>deadline)return best;
      const possible=moves(hand,null).filter(m=>m.n>1).sort((a,b)=>b.n-a.n||a.high-b.high).slice(0,10);
      for(const m of possible) {
        const next=hand.filter(c=>!m.cards.includes(c));
        best=Math.min(best,1+partition(next,depth-1));if(best<=1)break;
      }
      cache.set(key,best);return best;
    }
    const unknown=Array(18).fill(0);for(let c=0;c<54;c++)unknown[rank(c)]++;
    view.hand.concat(view.history||[]).forEach(c=>unknown[rank(c)]--);
    function control(m) {
      if(m.type==='rocket')return 1;
      const need={single:1,pair:2,triple:3,bomb:4}[m.type];if(!need)return 0;
      return unknown.slice(m.high+1).some(n=>n>=need)?0:1;
    }
    const candidates=options.slice(0,12);let best=candidates[0], bestScore=Infinity;
    for(const m of candidates) {
      const rest=view.hand.filter(c=>!m.cards.includes(c));
      let score=partition(rest,4)*24+value(m)*.2-control(m)*5;
      if(danger && view.target && control(m))score-=28;
      if(danger && view.target && ['bomb','rocket'].includes(m.type))score-=14;
      if(view.target && !danger && ['bomb','rocket'].includes(m.type) && partition(rest,2)>2)score+=35;
      if(score<bestScore){bestScore=score;best=m;}
    }
    return best.cards;
  }
  function deal(random=Math.random) {
    const deck=Array.from({length:54},(_,i)=>i);
    for(let i=53;i>0;i--) {const j=Math.floor(random()*(i+1)); [deck[i],deck[j]]=[deck[j],deck[i]];}
    const landlord=Math.floor(random()*3), hands=[deck.slice(0,17),deck.slice(17,34),deck.slice(34,51)], bottom=deck.slice(51);
    hands[landlord].push(...bottom);
    return {hands:hands.map(sort),bottom,landlord,turn:landlord,last:landlord,target:null,passes:0,played:[[],[],[]],labels:['','',''],history:[],counts:[0,0,0],multiplier:1,winner:null,spring:false};
  }
  function play(s,cards) {
    if(s.winner!==null) return false;
    const p=s.turn, pattern=classify(cards);
    if(!cards.length) {
      if(!s.target) return false;
      s.labels[p]='不出'; s.played[p]=[]; s.passes++;
      if(s.passes===2) {s.target=null;s.passes=0;}
    } else {
      if(!cards.every(c=>s.hands[p].includes(c)) || !beats(pattern,s.target)) return false;
      s.hands[p]=s.hands[p].filter(c=>!cards.includes(c));s.played[p]=cards.slice();s.labels[p]='';s.last=p;s.target=pattern;s.passes=0;s.counts[p]++;
      if(['bomb','rocket'].includes(pattern.type)) s.multiplier*=2;
      if(!s.hands[p].length) {
        s.winner=p;
        s.spring=p===s.landlord ? s.counts.every((n,i)=>i===p || n===0) : s.counts[s.landlord]===1;
        if(s.spring) s.multiplier*=2;
      }
    }
    s.history.push({player:p,cards:cards.slice()});s.turn=(p+1)%3;
    if(!s.target) {s.played=[[],[],[]];s.labels=['','',''];}
    return true;
  }
  function valid(s) {
    if(!s || !Array.isArray(s.hands) || s.hands.length!==3 || !Array.isArray(s.history) || s.history.length>500) return false;
    try {
      const original=s.hands.map(h=>h.slice());s.history.forEach(m=>original[m.player].push(...m.cards));
      const all=original.flat(); if(all.length!==54 || new Set(all).size!==54 || all.some(c=>!Number.isInteger(c)||c<0||c>53)) return false;
      if(![0,1,2].includes(s.landlord)||original.some((h,i)=>h.length!==(i===s.landlord?20:17))||s.bottom.length!==3||new Set(s.bottom).size!==3||!s.bottom.every(c=>original[s.landlord].includes(c))) return false;
      const replay={...deal(),hands:original.map(sort),bottom:s.bottom,landlord:s.landlord,turn:s.landlord,last:s.landlord};
      for(const m of s.history) if(m.player!==replay.turn || !play(replay,m.cards)) return false;
      return ['hands','turn','last','target','passes','counts','multiplier','winner','spring','played','labels'].every(k=>JSON.stringify(replay[k])===JSON.stringify(s[k]));
    } catch (_) {return false;}
  }
  const api={rank,sort,classify,beats,moves,choose,deal,play,valid};
  if(typeof module==='object' && module.exports) module.exports=api; else root.DDZ=api;
})(typeof self!=='undefined'?self:globalThis);
