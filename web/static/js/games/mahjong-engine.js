/* 四川麻将：纯客户端规则状态机。牌种 0..26 = 万、筒、条各九种。
 * session 仅保存 seed / rules / dealer / actions，恢复逐步重放合法动作。
 * 本站场规及可选项见 MAHJONG_RULES.md。 */
(function (root) {
  'use strict';
  const defaults = {exchange:true,cap:4,selfDraw:'fan',transfer:true,extra:false,menqing:false,zhongzhang:false,tiandi:false};
  const suit=t=>Math.floor(t/9), rank=t=>t%9+1, name=t=>['一','二','三','四','五','六','七','八','九'][t%9]+['万','筒','条'][suit(t)];
  const count=h=>{const c=Array(27).fill(0);h.forEach(t=>c[t]++);return c;};
  const sorted=h=>h.sort((a,b)=>a-b);
  const active=s=>s.players.map((p,i)=>p.win?null:i).filter(i=>i!==null);
  const next=(s,i)=>{for(let n=1;n<=4;n++)if(!s.players[(i+n)%4].win)return (i+n)%4;return i;};
  function rules(input={}) {const r={...defaults,...input};if(![3,4,5,6].includes(r.cap)||!['fan','point'].includes(r.selfDraw)||Object.keys(defaults).some(k=>typeof defaults[k]==='boolean'&&typeof r[k]!=='boolean'))throw Error('规则设置无效');return Object.fromEntries(Object.keys(defaults).map(k=>[k,r[k]]));}
  function rng(seed){let x=seed>>>0;return ()=>{x+=0x6D2B79F5;let t=x;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
  function decompositions(hand, melds) {
    if(hand.length!==14-3*melds.length)return [];
    const c=count(hand), out=[];
    function visit(groups,pair) {
      const t=c.findIndex(n=>n>0);if(t<0){out.push({groups:groups.slice(),pair});return;}
      if(c[t]>=3){c[t]-=3;groups.push([t,t,t]);visit(groups,pair);groups.pop();c[t]+=3;}
      if(t%9<7&&c[t+1]&&c[t+2]){c[t]--;c[t+1]--;c[t+2]--;groups.push([t,t+1,t+2]);visit(groups,pair);groups.pop();c[t]++;c[t+1]++;c[t+2]++;}
    }
    for(let t=0;t<27;t++)if(c[t]>=2){c[t]-=2;visit([],t);c[t]+=2;}
    return out;
  }
  function score(hand,melds,que,r=defaults,ctx={}) {
    if(!Array.isArray(hand)||hand.some(t=>!Number.isInteger(t)||t<0||t>26))return null;
    const all=hand.concat(melds.flatMap(m=>Array(m.kind==='peng'?3:4).fill(m.tile))), c=count(all);
    if(all.some(t=>suit(t)===que)||c.some(n=>n>4)||new Set(all.map(suit)).size>2)return null;
    const parts=decompositions(hand,melds), seven=melds.length===0&&hand.length===14&&c.every(n=>n%2===0);
    if(!parts.length&&!seven)return null;
    let base=seven?2:0, labels=seven?['七对']:['平胡'];
    const peng=parts.some(p=>p.groups.every(g=>g[0]===g[1]));
    if(peng&&base<1){base=1;labels=['碰碰胡'];}
    if(r.extra&&all.every(t=>[2,5,8].includes(rank(t)))&&(peng||seven)) {base=seven?4:3;labels=[seven?'将七对':'将对'];}
    if(r.extra&&parts.some(p=>[1,9].includes(rank(p.pair))&&p.groups.concat(melds.map(m=>[m.tile,m.tile,m.tile])).every(g=>g.some(t=>[1,9].includes(rank(t)))))&&base<2){base=2;labels=['带幺九'];}
    let fan=base;const add=(label,n)=>{fan+=n;labels.push(label+' +'+n);};
    if(new Set(all.map(suit)).size===1)add('清一色',2);
    const roots=c.filter(n=>n===4).length;if(roots)add(seven?'龙七对（'+roots+'根）':roots+'根',roots);
    if(melds.length===4)add('金钩钓',1);
    if(r.menqing&&melds.every(m=>m.kind==='an'))add('门清',1);
    if(r.zhongzhang&&all.every(t=>rank(t)!==1&&rank(t)!==9))add('中张',1);
    if(ctx.kongDraw)add('杠上花',1);
    if(ctx.kongDiscard)add('杠上炮',1);
    if(ctx.rob)add('抢杠胡',1);
    if(ctx.last)add(ctx.self?'海底捞月':'海底炮',1);
    if(r.tiandi&&ctx.heaven)add('天胡',5);
    if(r.tiandi&&ctx.earth)add('地胡',5);
    if(ctx.self&&r.selfDraw==='fan')add('自摸',1);
    const capped=Math.min(fan,r.cap), points=2**capped+(ctx.self&&r.selfDraw==='point'?1:0);
    if(ctx.self&&r.selfDraw==='point')labels.push('自摸加底');
    return {fan,capped,points,labels};
  }
  function waits(hand,melds,que,r=defaults){const c=count(hand.concat(melds.flatMap(m=>Array(m.kind==='peng'?3:4).fill(m.tile))));const out=[];for(let t=0;t<27;t++)if(c[t]<4){const v=score(hand.concat(t),melds,que,r);if(v)out.push({tile:t,...v});}return out;}
  function create(input={},seed=Date.now()>>>0,dealer=0) {
    if(!Number.isInteger(seed)||seed<0||seed>4294967295||!Number.isInteger(dealer)||dealer<0||dealer>3)throw Error('开局数据无效');
    const r=rules(input), random=rng(seed), wall=Array.from({length:108},(_,i)=>Math.floor(i/4));
    for(let i=107;i>0;i--){const j=Math.floor(random()*(i+1));[wall[i],wall[j]]=[wall[j],wall[i]];}
    const players=Array.from({length:4},()=>({hand:[],melds:[],river:[],que:null,win:null,score:0,passFan:-1,passPeng:[],drawn:null,afterKong:null,draws:0,discards:0}));
    for(let n=0;n<13;n++)for(let p=0;p<4;p++)players[(dealer+p)%4].hand.push(wall.pop());
    const tile=wall.pop();players[dealer].hand.push(tile);players[dealer].drawn=tile;players[dealer].draws=1;players.forEach(p=>sorted(p.hand));
    return {rules:r,seed,dealer,wall,players,phase:r.exchange?'exchange':'que',turn:dealer,exchange:Array(4).fill(null),direction:1+Math.floor(random()*3),pending:null,ledger:[],kongs:[],winners:[],events:[],actions:[],ended:null,settled:false,drawCount:1};
  }
  function event(s,text){s.events.push(text);}
  function pay(s,from,to,amount,reason){if(amount<=0)return;s.players[from].score-=amount;s.players[to].score+=amount;s.ledger.push({from,to,amount,reason});}
  function actor(s){if(s.phase==='exchange')return s.exchange.findIndex(x=>x===null);if(s.phase==='que')return s.players.findIndex(p=>p.que===null);if(s.phase==='response')return s.pending.offers.find(o=>!s.pending.answers.some(a=>a.player===o.player))?.player??-1;return s.phase==='play'?s.turn:-1;}
  function context(s,i,self) {
    const p=s.players[i];return self?{self:true,kongDraw:p.afterKong!==null,last:s.wall.length===0,heaven:i===s.dealer&&s.drawCount===1&&s.players.every(x=>!x.discards)&&s.players.every(x=>!x.melds.length)}:{rob:s.pending?.kind==='bu',kongDiscard:s.pending?.kong!==null&&s.pending?.kind==='discard',last:s.wall.length===0,earth:i!==s.dealer&&s.drawCount===1&&s.players[s.dealer].discards===1&&s.players.every(x=>!x.melds.length)};
  }
  function hu(s,i,tile,self){const p=s.players[i];return score(self?p.hand:p.hand.concat(tile),p.melds,p.que,s.rules,context(s,i,self));}
  function options(s,i=actor(s)) {
    if(i<0||i!==actor(s))return [];
    const p=s.players[i];
    if(s.phase==='exchange')return [{type:'exchange'}];
    if(s.phase==='que')return [0,1,2].map(suit=>({type:'que',suit}));
    if(s.phase==='response')return s.pending.offers.find(o=>o.player===i).options;
    const out=[], win=hu(s,i,null,true), must=win&&s.wall.length<=4;
    if(win)out.push({type:'hu'});if(must)return out;
    const forced=p.hand.some(t=>suit(t)===p.que), c=count(p.hand);
    if(s.wall.length&&!forced&&p.drawn!==null)for(let t=0;t<27;t++)if(suit(t)!==p.que){if(c[t]===4)out.push({type:'an',tile:t});if(c[t]&&p.melds.some(m=>m.kind==='peng'&&m.tile===t))out.push({type:'bu',tile:t});}
    [...new Set(p.hand)].forEach(t=>{if(!forced||suit(t)===p.que)out.push({type:'discard',tile:t});});return out;
  }
  function draw(s,i,kong=null) {
    if(!s.wall.length){finish(s,'wall');return;}
    const p=s.players[i], tile=kong===null?s.wall.pop():s.wall.shift();p.hand.push(tile);sorted(p.hand);p.drawn=tile;p.draws++;p.passFan=-1;p.passPeng=[];p.afterKong=kong;s.drawCount++;s.turn=i;s.phase='play';s.pending=null;
  }
  function remove(hand,tile,n){for(let k=0;k<n;k++)hand.splice(hand.indexOf(tile),1);}
  function collectKong(s,i,tile,kind,from) {
    const p=s.players[i], receipts=[];
    const payers=kind==='ming'?[from]:active(s).filter(j=>j!==i), amount=kind==='bu'?1:2;
    // 非及时补杠仅计根，不收杠分；仍可补牌与被抢杠。
    const timely=kind!=='bu'||p.drawn===tile;
    if(timely)payers.forEach(j=>{pay(s,j,i,amount,{ming:'点杠',bu:'补杠',an:'暗杠'}[kind]);receipts.push({from:j,amount});});
    const id=s.kongs.length;s.kongs.push({player:i,tile,kind,receipts,transferred:false,refunded:false});
    event(s,'第'+(i+1)+'家'+{ming:'点杠',bu:'补杠',an:'暗杠'}[kind]+' '+name(tile)+(timely?'':'（非及时，不收分）'));draw(s,i,id);
  }
  function offers(s,from,tile,kind,kong=null) {
    s.pending={from,tile,kind,kong,offers:[],answers:[]};
    for(let n=1;n<4;n++) {const i=(from+n)%4,p=s.players[i];if(p.win)continue;const list=[],v=hu(s,i,tile,false);
      if(v&&(s.wall.length<=4||v.capped>p.passFan))list.push({type:'hu'});
      const forced=p.hand.some(t=>suit(t)===p.que), c=count(p.hand)[tile];
      if(!(v&&s.wall.length<=4)&&kind==='discard'&&!forced&&suit(tile)!==p.que&&!p.passPeng.includes(tile)) {if(c>=3&&s.wall.length)list.push({type:'ming',tile});if(c>=2)list.push({type:'peng',tile});}
      if(list.length){if(!(v&&s.wall.length<=4))list.push({type:'pass'});s.pending.offers.push({player:i,options:list});}
    }
    s.phase='response';if(!s.pending.offers.length)resolve(s);
  }
  function win(s,i,tile,self,from,value) {
    const p=s.players[i];p.win={tile,self,from,...value,order:s.winners.length+1};s.winners.push(i);
    const payers=self?active(s).filter(j=>j!==i):[from];payers.forEach(j=>pay(s,j,i,value.points,self?'自摸':'点炮'));
    event(s,'第'+(i+1)+'家'+(self?'自摸':'胡 '+name(tile))+'，'+value.labels.join('、')+'，'+value.points+' 分'+(self?'／家':''));
  }
  function resolve(s) {
    const q=s.pending, winners=q.answers.filter(a=>a.type==='hu').map(a=>a.player);
    if(winners.length) {
      if(q.kind==='bu'){remove(s.players[q.from].hand,q.tile,1);s.players[q.from].river.push({tile:q.tile,claimed:false,winners});}
      else s.players[q.from].river.at(-1).winners=winners;
      winners.forEach(i=>win(s,i,q.tile,false,q.from,hu(s,i,q.tile,false)));
      if(q.kong!==null&&s.rules.transfer&&q.kind==='discard'){
        const k=s.kongs[q.kong],total=k.receipts.reduce((n,x)=>n+x.amount,0);k.transferred=true;
        // 一炮多响平均分配，不能整除的余分按离点炮家最近顺序分。
        winners.forEach((i,n)=>pay(s,q.from,i,Math.floor(total/winners.length)+(n<total%winners.length?1:0),'呼叫转移'));
      }
      s.pending=null;if(active(s).length<=1)finish(s,'three');else draw(s,next(s,q.from));return;
    }
    if(q.kind==='bu') {const p=s.players[q.from];remove(p.hand,q.tile,1);p.melds.find(m=>m.tile===q.tile&&m.kind==='peng').kind='bu';s.pending=null;collectKong(s,q.from,q.tile,'bu',null);return;}
    const take=q.answers.find(a=>a.type==='ming')||q.answers.find(a=>a.type==='peng');
    if(take){const p=s.players[take.player];remove(p.hand,q.tile,take.type==='ming'?3:2);p.melds.push({tile:q.tile,kind:take.type,from:q.from});s.players[q.from].river.at(-1).claimed=true;p.drawn=null;p.afterKong=null;s.pending=null;
      if(take.type==='ming')collectKong(s,take.player,q.tile,'ming',q.from);else {s.turn=take.player;s.phase='play';event(s,'第'+(take.player+1)+'家碰 '+name(q.tile));}return;
    }
    s.pending=null;draw(s,next(s,q.from));
  }
  function finish(s,reason) {
    s.phase='ended';s.pending=null;s.ended=reason;
    if(reason==='wall') {
      const alive=active(s), pigs=alive.filter(i=>s.players[i].hand.some(t=>suit(t)===s.players[i].que)), ready={};
      alive.forEach(i=>{const p=s.players[i];ready[i]=pigs.includes(i)?[]:waits(p.hand,p.melds,p.que,s.rules);});
      pigs.forEach(i=>s.players.forEach((p,j)=>{if(i!==j&&!pigs.includes(j))pay(s,i,j,2**s.rules.cap,'查花猪');}));
      alive.filter(i=>!pigs.includes(i)&&!ready[i].length).forEach(i=>alive.filter(j=>ready[j].length).forEach(j=>pay(s,i,j,Math.max(...ready[j].map(v=>v.points)),'查大叫')));
      s.kongs.forEach(k=>{if(!k.transferred&&!k.refunded&&alive.includes(k.player)&&!ready[k.player].length){k.receipts.forEach(x=>pay(s,k.player,x.from,x.amount,'退税'));k.refunded=true;}});
      s.checks=s.players.map((p,i)=>p.win?'已胡牌':pigs.includes(i)?'花猪':ready[i]?.length?'听牌':'未听牌');
    } else s.checks=s.players.map(p=>p.win?'已胡牌':'未胡牌');
    event(s,reason==='wall'?'牌墙摸完，完成查花猪、查大叫与退税。':'三家胡牌，本局结束。');
  }
  function act(s,action) {
    const i=actor(s);if(i<0||!action||typeof action!=='object')return false;const p=s.players[i];
    if(s.phase==='exchange') {
      const tiles=action.tiles;if(action.type!=='exchange'||!Array.isArray(tiles)||tiles.length!==3||new Set(tiles.map(suit)).size!==1)return false;
      const c=count(p.hand);if(tiles.some(t=>!Number.isInteger(t)||t<0||t>26||--c[t]<0))return false;
      s.exchange[i]=tiles.slice();if(s.exchange.every(Boolean)) {s.players.forEach((p,j)=>s.exchange[j].forEach(t=>remove(p.hand,t,1)));s.players.forEach((p,j)=>{p.hand.push(...s.exchange[(j-s.direction+4)%4]);sorted(p.hand);});s.phase='que';event(s,'换三张完成：'+['','交给下家','交给对家','交给上家'][s.direction]);}
    } else if(s.phase==='que') {if(action.type!=='que'||![0,1,2].includes(action.suit))return false;p.que=action.suit;if(s.players.every(p=>p.que!==null)){s.phase='play';event(s,'定缺完成，庄家先出牌。');}}
    else {
      if(!options(s,i).some(o=>o.type===action.type&&(o.tile===undefined||o.tile===action.tile)))return false;
      if(s.phase==='response') {
        const q=s.pending, opts=q.offers.find(o=>o.player===i).options;
        if(action.type!=='hu'&&opts.some(o=>o.type==='hu'))p.passFan=Math.max(p.passFan,hu(s,i,q.tile,false).capped);
        if(action.type==='pass'&&opts.some(o=>o.type==='peng'))p.passPeng.push(q.tile);
        q.answers.push({player:i,type:action.type});if(q.answers.length===q.offers.length)resolve(s);
      } else if(action.type==='hu') {win(s,i,p.drawn,true,null,hu(s,i,null,true));if(active(s).length<=1)finish(s,'three');else draw(s,next(s,i));}
      else if(action.type==='discard') {const tile=action.tile,kong=p.afterKong;remove(p.hand,tile,1);p.river.push({tile,claimed:false,winners:[]});p.drawn=null;p.afterKong=null;p.discards++;event(s,'第'+(i+1)+'家打出 '+name(tile));offers(s,i,tile,'discard',kong);}
      else if(action.type==='an') {remove(p.hand,action.tile,4);p.melds.push({tile:action.tile,kind:'an',from:i});collectKong(s,i,action.tile,'an',null);}
      else if(action.type==='bu')offers(s,i,action.tile,'bu');
    }
    s.actions.push(JSON.parse(JSON.stringify(action)));return true;
  }
  function snapshot(s){return {seed:s.seed,rules:s.rules,dealer:s.dealer,actions:s.actions,settled:s.settled};}
  function restore(record) {
    if(!record||!Number.isInteger(record.seed)||!Number.isInteger(record.dealer)||!record.rules||!Array.isArray(record.actions)||record.actions.length>1000||typeof record.settled!=='boolean')throw Error('对局存档无效');
    const s=create(record.rules,record.seed,record.dealer);for(const a of record.actions)if(!act(s,a))throw Error('对局记录不合法');
    if(record.settled&&s.phase!=='ended')throw Error('结算标记无效');s.settled=record.settled;return s;
  }
  // Worker 输入仅本方暗牌、公开牌、合法动作，不发送牌墙或对手暗牌。
  function view(s,i) {const p=s.players[i];return {hand:p.hand.slice(),melds:p.melds,que:p.que,rules:s.rules,phase:s.phase,options:options(s,i),visible:s.players.flatMap((p,j)=>p.river.filter(t=>!t.claimed).map(t=>t.tile).concat(p.melds.filter(m=>m.kind!=='an'||i===j).flatMap(m=>Array(m.kind==='peng'?3:4).fill(m.tile)))),opponents:s.players.map((p,j)=>({que:p.que,win:!!p.win,river:p.river.map(t=>t.tile),melds:p.melds.map(m=>({kind:m.kind,tile:m.kind==='an'&&j!==i?null:m.tile}))}))};}
  const api={defaults,rules,name,suit,rank,count,score,waits,decompositions,create,act,actor,options,snapshot,restore,view};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;root.SCMahjong=api;
})(typeof self!=='undefined'?self:globalThis);
