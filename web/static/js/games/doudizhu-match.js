(function(root) {
  'use strict';
  const fresh=()=>({balance:3000,rounds:0,round:null});
  function prepare(run,E,level,reveal=false) {
    if(run.balance<=0 || run.round && run.round.winner===null)return false;
    const s=E.deal();s.level=level;s.phase='bidding';s.doubles=[1,1,1];s.reveals=[reveal?5:1,1,1];s.settlement=null;
    s.auction={start:s.landlord,actions:[]};s.bidMultiplier=1;
    s.hands[s.landlord]=s.hands[s.landlord].filter(c=>!s.bottom.includes(c));s.landlord=null;
    run.round=s;return true;
  }
  function strength(hand,E) {
    const ranks=hand.map(E.rank), groups=new Map();ranks.forEach(r=>groups.set(r,(groups.get(r)||0)+1));
    return ranks.filter(r=>r>=15).length+Array.from(groups.values()).filter(n=>n===4).length*3;
  }
  function wantsBid(s,E) {return strength(s.hands[s.turn],E)>=(s.level==='easy'?4:s.level==='hard'?2:3);}
  function bid(run,E,take) {
    const s=run.round;if(!s||s.phase!=='bidding'||typeof take!=='boolean')return false;
    s.auction.actions.push({player:s.turn,take});if(take)s.bidMultiplier*=2;
    if(s.auction.actions.length<3){s.turn=(s.turn+1)%3;return true;}
    const winner=s.auction.actions.filter(a=>a.take).at(-1);
    if(!winner){const level=s.level,reveal=s.reveals[0]===5;run.round=null;prepare(run,E,level,reveal);return true;}
    s.landlord=winner.player;s.turn=s.landlord;s.last=s.landlord;s.hands[s.landlord]=E.sort([...s.hands[s.landlord],...s.bottom]);s.phase='prepare';
    for(const i of [1,2]) {
      const power=strength(s.hands[i],E);
      s.doubles[i]=power>=(s.level==='easy'?6:s.level==='hard'?3:4)?2:1;
      s.reveals[i]=power>=8?2:1;
    }
    return true;
  }
  function stakes(s) {
    const common=100*s.multiplier*s.bidMultiplier*Math.max(...s.reveals), result=[0,0,0];
    for(let i=0;i<3;i++)if(i!==s.landlord){result[i]=common*s.doubles[i]*s.doubles[s.landlord];result[s.landlord]+=result[i];}
    return result;
  }
  function settle(run) {
    const s=run.round;if(s.winner===null || s.settlement)return false;
    const won=(s.winner===s.landlord)===(s.landlord===0), nominal=(won?1:-1)*stakes(s)[0], before=run.balance;
    run.balance=Math.max(0,before+nominal);run.rounds++;
    s.phase=run.balance===0?'failed':'result';s.settlement={before,after:run.balance,delta:run.balance-before,nominal};return true;
  }
  function valid(run,E) {
    if(!run || !Number.isSafeInteger(run.balance)||run.balance<0||!Number.isSafeInteger(run.rounds)||run.rounds<0)return false;
    const s=run.round;if(!s)return run.balance===3000&&run.rounds===0;
    if(!validAuction(s,E)||!['easy','normal','hard'].includes(s.level)||!Array.isArray(s.doubles)||s.doubles.length!==3||s.doubles.some(n=>![1,2].includes(n))||!Array.isArray(s.reveals)||s.reveals.length!==3||s.reveals.some((n,i)=>!(i===0?[1,2,5]:[1,2]).includes(n)))return false;
    if(s.winner===null)return run.balance>0&&!s.settlement&&(['bidding','prepare','playing'].includes(s.phase))&&(s.phase==='playing'||s.history.length===0);
    const t=s.settlement;
    if(!t||!Number.isSafeInteger(t.before)||t.before<=0)return false;
    if(t.legacy)return s.phase==='result'&&t.delta===0&&t.after===3000&&run.balance===3000;
    const nominal=((s.winner===s.landlord)===(s.landlord===0)?1:-1)*stakes(s)[0];
    return run.rounds>0&&t.nominal===nominal&&t.after===Math.max(0,t.before+nominal)&&t.delta===t.after-t.before&&run.balance===t.after&&s.phase===(run.balance===0?'failed':'result');
  }
  function validAuction(s,E) {
    if(s.auction===null)return s.bidMultiplier===1&&s.phase!=='bidding'&&E.valid(s);
    try {
      const a=s.auction;if(![0,1,2].includes(a.start)||!Array.isArray(a.actions)||a.actions.length>3||a.actions.some((m,i)=>m.player!==(a.start+i)%3||typeof m.take!=='boolean'))return false;
      if(s.bidMultiplier!==2**a.actions.filter(m=>m.take).length)return false;
      if(s.phase!=='bidding')return a.actions.length===3&&s.landlord===a.actions.filter(m=>m.take).at(-1)?.player&&E.valid(s);
      if(a.actions.length>=3||s.landlord!==null||s.turn!==(a.start+a.actions.length)%3||s.last!==a.start||s.hands.some(h=>h.length!==17)||s.history.length||s.doubles.some(n=>n!==1)||s.reveals.slice(1).some(n=>n!==1))return false;
      const copy=structuredClone(s);copy.landlord=a.start;copy.turn=a.start;copy.hands[a.start]=E.sort([...copy.hands[a.start],...s.bottom]);return E.valid(copy);
    }catch(_){return false;}
  }
  const api={fresh,prepare,stakes,settle,valid,bid,wantsBid};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.DDZMatch=api;
})(typeof self!=='undefined'?self:globalThis);
