/* 有限信息电脑：只接收自己的暗牌与桌面公开信息。搜索由 Worker 调用。 */
(function(root){
  'use strict';
  const E=root.SCMahjong||(typeof require!=='undefined'?require('./mahjong-engine.js'):null);
  function shanten(hand,melds,que) {
    const c=E.count(hand.filter(t=>E.suit(t)!==que));let best=8;
    function dfs(at,m,t,p){
      while(at<27&&!c[at])at++;
      if(at===27){best=Math.min(best,8-2*(m+melds)-Math.min(t,4-m-melds)-p);return;}
      if(c[at]>=3){c[at]-=3;dfs(at,m+1,t,p);c[at]+=3;}
      if(at%9<7&&c[at+1]&&c[at+2]){c[at]--;c[at+1]--;c[at+2]--;dfs(at,m+1,t,p);c[at]++;c[at+1]++;c[at+2]++;}
      if(c[at]>=2){c[at]-=2;if(!p)dfs(at,m,t,1);if(t+m+melds<4)dfs(at,m,t+1,p);c[at]+=2;}
      if(t+m+melds<4)for(let d=1;d<=2;d++)if(at%9+d<9&&c[at+d]){c[at]--;c[at+d]--;dfs(at,m,t+1,p);c[at]++;c[at+d]++;}
      c[at]--;dfs(at,m,t,p);c[at]++;
    }
    dfs(0,0,0,0);
    if(!melds)best=Math.min(best,6-c.reduce((n,v)=>n+Math.floor(v/2),0));
    return best;
  }
  function choose(v) {
    const opts=v.options, h=v.hand, c=E.count(h), memo=new Map();
    const distance=(hand,n=v.melds.length)=>{const key=E.count(hand).join('')+':'+n;if(!memo.has(key))memo.set(key,shanten(hand,n,v.que));return memo.get(key);};
    if(v.phase==='exchange') {const suits=[0,1,2].map(s=>h.filter(t=>E.suit(t)===s)).filter(h=>h.length>=3).sort((a,b)=>a.length-b.length);const tiles=suits[0].slice().sort((a,b)=>cohesion(a)-cohesion(b)||a-b).slice(0,3);return {type:'exchange',tiles};}
    function cohesion(t){return c[t]*3+[-2,-1,1,2].reduce((n,d)=>n+(t+d>=0&&E.suit(t+d)===E.suit(t)?(c[t+d]||0)*(Math.abs(d)===1?1.2:0.6):0),0);}
    if(v.phase==='que')return opts.slice().sort((a,b)=>h.filter(t=>E.suit(t)===a.suit).length-h.filter(t=>E.suit(t)===b.suit).length)[0];
    const hu=opts.find(a=>a.type==='hu');if(hu)return hu;
    const gang=opts.find(a=>['an','bu','ming'].includes(a.type));
    if(gang){const removed=gang.type==='bu'?1:gang.type==='an'?4:3, after=h.slice();for(let i=0;i<removed;i++)after.splice(after.indexOf(gang.tile),1);if(distance(after,v.melds.length+(gang.type==='bu'?0:1))<=distance(h)+1)return gang;}
    if(v.phase==='response'){
      const peng=opts.find(a=>a.type==='peng');if(peng){const after=h.slice();after.splice(after.indexOf(peng.tile),1);after.splice(after.indexOf(peng.tile),1);if(distance(after,v.melds.length+1)<distance(h))return peng;}
      return opts.find(a=>a.type==='pass')||opts[0];
    }
    const known=E.count(h.concat(v.visible));
    const candidates=opts.filter(a=>a.type==='discard').map(a=>{const hand=h.slice();hand.splice(hand.indexOf(a.tile),1);return {a,hand,d:distance(hand)};});
    const min=Math.min(...candidates.map(x=>x.d));let best=null,bestValue=-Infinity;
    for(const x of candidates.filter(x=>x.d===min)){
      let improve=0;for(let t=0;t<27;t++)if(E.suit(t)!==v.que&&known[t]<4&&distance(x.hand.concat(t))<x.d)improve+=4-known[t];
      // 同向听优先有效进张；公开弃牌和定缺提供保守的安全性估计。
      const safety=v.opponents.reduce((n,p)=>n+(p.win?0:p.que===E.suit(x.a.tile)?1:p.river.includes(x.a.tile)?.35:0),0);
      const value=improve*8-cohesion(x.a.tile)+safety;
      if(value>bestValue){bestValue=value;best=x.a;}
    }
    return best||opts[0];
  }
  const api={choose,shanten};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.SCMahjongAI=api;
})(typeof self!=='undefined'?self:globalThis);
