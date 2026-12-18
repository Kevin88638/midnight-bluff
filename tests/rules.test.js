const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/rules.js');
require('../js/local.js');
const { rules: { start, act, view }, local } = globalThis.Midnight;
const play = (...indices) => ({ type: 'play', indices });
const bid = (count, face) => ({ type: 'bid', count, face });
const challenge = { type: 'challenge' }, next = { type: 'next' };
const shoot = {type:'shoot'}, respin = {type:'respin'};
const choose = target => ({type:'choose',target});
const hit = () => 0, safe = () => 0.99;

function invalid(s, seat, action) {
  const before = structuredClone(s);
  assert.throws(() => act(s, seat, action));
  assert.deepEqual(s, before);
}

test('人数、玩法、基础牌数量上限与 5 张起手牌', () => {
  for (const n of [1, 2.5, 5]) assert.throws(() => start(n, 'cards'));
  assert.throws(() => start(3, 'other'));
  const s = start(4, 'cards', safe);
  const all = s.players.flatMap(p => p.hand);
  assert.equal(all.length,20);
  // safe 固定返回 .99，洗牌顺序不变，前两张普通牌留在牌库，插入两张裁决。
  assert.deepEqual([0,1,2,3,4,5].map(rank => all.filter(n => n === rank).length), [5,5,6,2,0,2]);
  assert.ok(s.players.every(p => p.hand.length === 5 && p.shots === 0 && !p.out));
  assert.ok(s.target >= 0 && s.target < 3);
});

test('未轮到、重复选牌、越界、数量和阶段错误不改变牌局', () => {
  const s = start(2, 'cards');
  invalid(s, 1, play(0));
  for (const a of [null, next, challenge, play(), play(0,1,2,3), play(1,1),
    play(-1), play(5), play(0.5), play('0'), bid(1, 2)]) invalid(s, 0, a);
  act(s, 0, play(0));
  invalid(s, 0, play(1));
  act(s, 1, challenge);
  invalid(s, s.active, challenge);
});

test('Joker 当作目标，质疑只揭最后一次出牌，先前暗牌与个人手牌仍保密', () => {
  const s = start(3, 'cards');
  s.target = 1;
  s.players[1].hand = [3, 2, 1, 0, 1];
  act(s, 0, play(2));
  act(s, 1, play(2, 0));
  const v = view(s, 2);
  assert.deepEqual(v.claim, { by: 1, count: 2, face: null });
  assert.deepEqual(view(s, null).hand, []);
  assert.ok(v.players.every(p => !('hand' in p)));
  v.hand.length = 0;
  assert.equal(s.players[2].hand.length, 5);
  act(s, 2, challenge); act(s, s.active, shoot, safe);
  assert.deepEqual(s.result.shown, [{ id: 1, values: [1, 3] }]);
  assert.equal(s.result.honest, true);
  assert.equal(s.result.targets[0], 2);
  assert.equal(s.players[2].shots, 1);
  assert.deepEqual(view(s, 0).hand, []);
  act(s, 2, next);
  assert.equal(s.round, 2);
  assert.equal(s.active, 2);
  assert.equal(s.claim, null);
  assert.equal(s.result, null);
});

test('跳过空手玩家，最后一人必须质疑，假牌出局后顺延先手', () => {
  const s = start(3, 'cards');
  s.target = 0;
  s.players[0].hand = [0];
  s.players[1].hand = [3, 1, 0];
  act(s, 0, play(0));
  act(s, 1, play(0));
  act(s, 2, play(0));
  assert.equal(s.active, 1);
  act(s, 1, play(0, 1));
  assert.equal(view(s, 2).forced, true);
  assert.deepEqual(view(s, null).players.map(p => p.count), [0,0,4]);
  invalid(s, 2, play(0));
  act(s, 2, challenge); act(s, s.active, shoot, hit);
  assert.equal(s.result.matches, 1);
  assert.equal(s.result.targets[0], 1);
  assert.equal(s.active, 2);
  act(s, 2, next);
  assert.deepEqual(s.players[1].hand, []);
  assert.deepEqual(view(s, 2).players.map(p => p.count), [5,0,5]);
  act(s, 2, play(0));
  assert.equal(s.active, 0);
});

test('骰盅叫点需严格增加，最大叫点只能质疑，1 点不通配', () => {
  const s = start(2, 'dice', hit);
  for (const a of [play(0), bid(0, 1), bid(1, 0), bid(1, 7), bid(9, 6), bid(3.5, 2)]) invalid(s, 0, a);
  act(s, 0, bid(2, 5));
  for (const a of [bid(1, 6), bid(2, 5), bid(2, 4)]) invalid(s, 1, a);
  act(s, 1, bid(2, 6));
  act(s, 0, bid(3, 1));
  act(s, 1, bid(8, 6));
  assert.equal(view(s, 0).forced, true);
  invalid(s, 0, bid(8, 6));
  act(s, 0, challenge); act(s, s.active, shoot, hit);
  assert.equal(s.result.matches, 0);
  assert.equal(s.result.targets[0], 1);
  assert.deepEqual(s.result.shown.map(p => p.values.length), [4, 4]);
});

test('个人轮盘跨轮累积，真话由质疑者承担，最多第六次出局', () => {
  const s = start(2, 'dice', hit);
  for (let round = 1; round <= 6; round++) {
    if (round > 1) act(s, 1, bid(1, 1));
    act(s, 0, bid(round === 1 ? 7 : 8, 1));
    act(s, 1, challenge); act(s, s.active, shoot, safe);
    assert.equal(s.result.honest, true);
    assert.equal(s.result.targets[0], 1);
    assert.equal(s.result.events[0].spared, round < 6);
    assert.equal(s.players[1].shots, round);
    assert.equal(s.players[0].shots, 0);
    if (round < 6) act(s, 1, next, hit);
  }
  assert.equal(view(s, 0).winner, 0);
  invalid(s, s.active, next);
});

test('2–4 人整局只发一种特殊牌，每轮全桌可发 0、1、2 张，未发时也不公开种类', () => {
  const { DEVIL, JUDGE, rules } = Midnight;
  for (const n of [2,3,4]) {
    const empty = [];
    for (const kind of [DEVIL,JUDGE]) {
      // 两局的初始牌完全相同，只有房主保存的牌种不同。
      const picks = [kind === DEVIL ? .49 : .5, 0];
      let s = start(n, 'cards', () => picks.shift() ?? .99);
      empty.push(s.players.map(p => view(s,p.id)));
      for (const count of [0,2,1,0,2]) {
        if (s.phase === 'reveal') {
          s = JSON.parse(JSON.stringify(s));
          act(s, s.active, next, () => (count + .5) / 3);
        }
        assert.equal(s.matchSpecial, kind);
        const all = s.players.flatMap(p => p.hand);
        assert.ok(s.players.every(p => p.hand.length === 5));
        assert.deepEqual(all.filter(rules.single), Array(count).fill(kind));
        assert.ok(all.filter(v => v === 3).length <= 2);
        for (const seat of [null, ...s.players.map(p => p.id)]) {
          assert.ok(!('matchSpecial' in view(s,seat)));
        }
        const index = s.players[s.active].hand.findIndex(v => !rules.single(v));
        act(s, s.active, play(index));
        act(s, s.active, challenge);
        act(s, s.active, shoot, safe);
      }
    }
    assert.deepEqual(empty[0], empty[1]);
  }
});

test('玩家出局后只给在场者发牌，旧存档沿用已揭晓的恶魔牌', () => {
  const s = specialGame(Midnight.DEVIL, 3);
  delete s.matchSpecial;
  act(s,0,play(0)); act(s,1,challenge);
  act(s,1,shoot,hit); act(s,2,shoot,safe);
  act(s,s.active,next,safe);
  assert.deepEqual(s.players.map(p => p.hand.length),[5,0,5]);
  assert.deepEqual(s.players.flatMap(p => p.hand).filter(Midnight.rules.single),[4,4]);
});

function specialGame(rank, n=4) {
  const s=start(n,'cards',hit);
  s.matchSpecial=rank;
  s.players[0].hand=[rank,3,2,1,0];
  s.target=2;
  return s;
}

test('恶魔与裁决只能单出，未质疑时不发动，不公开牌种', () => {
  for(const rank of [4,5]){
    const s=specialGame(rank);
    invalid(s,0,play(0,1));
    invalid(s,0,play(1,2,0));
    act(s,0,play(0));
    assert.deepEqual(view(s,1).claim,{by:0,count:1,face:null});
    act(s,1,play(0));
    assert.ok(!s.result && s.players.every(p=>!p.shots));
  }
});

test('质疑恶魔按序全员判定，出牌者豁免，空手者参与且已淘汰者跳过', () => {
  const s=specialGame(4);
  s.players[1].hand=[];
  s.players[3].out=true;
  s.players[3].hand=[];
  act(s,0,play(0));
  act(s,2,challenge);
  assert.deepEqual(s.result.targets,[2,1]);
  invalid(s,0,shoot);
  invalid(s,2,next);
  act(s,2,shoot,hit);
  assert.equal(s.active,1);
  assert.equal(s.phase,'wheel');
  invalid(s,2,shoot);
  act(s,1,respin,safe);
  assert.equal(s.phase,'reveal');
  assert.deepEqual(s.players.map(p=>p.shots),[0,1,1,0]);
  assert.equal(s.active,0);
  assert.deepEqual(s.result.events.map(e=>e.spared),[false,true]);
});

test('多人同时出局时恶魔出牌者唯一获胜，不重复处理',()=>{
  for(const count of [2,3,4]){
    const s=specialGame(4,count);
    act(s,0,play(0)); act(s,1,challenge);
    for(let i=1;i<count;i++) act(s,i,shoot,hit);
    assert.equal(view(s,null).winner,0);
    assert.equal(s.players[0].shots,0);
    assert.equal(s.result.events.length,count-1);
    invalid(s,0,next);
  }
});

test('裁决权在出牌者，可选自己、质疑者和其他人，不能选已淘汰者',()=>{
  for(const target of [0,1,2]){
    const s=specialGame(5);
    s.players[3].out=true; s.players[3].hand=[];
    act(s,0,play(0)); act(s,1,challenge);
    assert.equal(s.phase,'choose');
    invalid(s,1,choose(2));
    for(const bad of [3,4,-1,'0',null]) invalid(s,0,choose(bad));
    act(s,0,choose(target));
    assert.equal(s.active,0);
    invalid(s,0,choose(1));
    for (const other of [1,2]) {
      invalid(s,other,respin);
      invalid(s,other,shoot);
    }
    act(s,0,shoot,safe);
    assert.deepEqual(s.result.targets,[target]);
    assert.equal(s.active,target);
    assert.equal(s.result.events[0].id,0);
    assert.equal(s.result.events[0].target,target);
    assert.equal(s.players[0].shots,1);
    assert.equal(s.players.reduce((a,p)=>a+p.shots,0),1);
  }
});

test('重转只属于当前玩家，跨轮不可再次使用，记录与下一格准确',()=>{
  const s=specialGame(4);
  s.players[1].shots=5;
  act(s,0,play(0)); act(s,1,challenge);
  act(s,1,respin,safe);
  assert.equal(s.players[1].resetAt,5);
  assert.equal(s.players[1].shots,6);
  assert.equal(s.result.events[0].slot,5);
  assert.equal(Midnight.rules.cursor(s.players[1]),0);
  assert.equal(Midnight.rules.used(s.players[1]),1);
  const visible = view(s,2);
  visible.result.targets.pop(); visible.result.events[0].slot=2;
  assert.equal(s.result.events[0].slot,5); assert.equal(s.result.targets.length,3);
  act(s,2,respin,safe); act(s,3,shoot,safe);
  act(s,1,next);
  s.players[1].hand=[(s.target+1)%3,0];
  act(s,1,play(0)); act(s,2,challenge);
  invalid(s,1,respin);
  act(s,1,shoot,safe);
  assert.equal(s.result.events[0].slot,0);
  assert.equal(s.players[2].resetAt,0);
  assert.equal(s.players[3].resetAt,null);
});

test('同机交接时隐藏手牌，遮盖期间无法出牌', () => {
  let v;
  const session = local(['甲', '乙'], 'cards', data => { v = data.view; });
  session.show();
  assert.deepEqual(v.table.hand, []);
  session.dispatch(play(0));
  assert.equal(v.table.turn, 1);
  session.dispatch({ type: 'uncover' });
  assert.equal(v.table.hand.length, 5);
  session.dispatch(play(0));
  assert.equal(v.seat, null);
  assert.deepEqual(v.table.hand, []);
  assert.equal(v.table.claim.count, 1);
  assert.deepEqual(v.table.players.map(p => p.count), [4,5]);
  assert.equal(v.table.active, 1);
});

test('600 场可复现的随机牌局均能结束，无人可以质疑自己', () => {
  let seed = 1107;
  const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (const mode of ['cards', 'dice']) for (const n of [2, 3, 4]) for (let i = 0; i < 100; i++) {
    const s = start(n, mode, rng);
    while (s.phase !== 'gameEnd') {
      // 每次裁决命中至多增加一个新周期，且必须有一名玩家出局。
      assert.ok(s.round <= 11*n + 6*(n-1) && s.turn <= 24*n + 1);
      const seat = s.active;
      if (s.phase === 'reveal') {
        act(s, seat, next, rng);
        continue;
      }
      if (s.phase === 'choose') {
        const ids=s.players.filter(p=>!p.out);
        act(s,seat,choose(ids[Math.floor(rng()*ids.length)].id),rng);
        continue;
      }
      if (s.phase === 'wheel') {
        act(s,seat,s.players[seat].resetAt===null && rng()<.25 ? respin : shoot,rng);
        continue;
      }
      const t = view(s, seat);
      assert.ok(!t.players[seat].out && t.hand.length);
      assert.notEqual(t.claim?.by, seat);
      let action;
      if (t.forced || (t.claim && rng() < 0.15)) action = challenge;
      else if (mode === 'cards') {
        const size = 1 + Math.floor(rng() * Math.min(3, t.hand.length));
        action = t.hand.slice(0,size).some(Midnight.rules.single) ? play(0) : play(...Array.from({length: size}, (_, k) => k));
      } else {
        const low = t.claim ? (t.claim.count - 1) * 6 + t.claim.face : 0;
        const value = low + Math.floor(rng() * (t.total * 6 - low));
        action = bid(Math.floor(value / 6) + 1, value % 6 + 1);
      }
      act(s, seat, action, rng);
    }
    assert.deepEqual(s.players.filter(p => !p.out).map(p => p.id), [view(s, null).winner]);
  }
});

test('逐张验牌与计数一致，混出时非目标普通牌为红色', () => {
  const { matchesCard } = globalThis.Midnight.rules;
  for (const target of [0,1,2]) {
    const s = start(2,'cards');
    s.target=target;
    s.players[0].hand=[target,3,(target+1)%3,4,2];
    act(s,0,play(0,1,2));
    act(s,1,challenge);
    const flags=s.result.shown[0].values.map(v=>matchesCard(v,target,3));
    assert.deepEqual(flags,[true,true,false]);
    assert.equal(flags.filter(Boolean).length,s.result.matches);
    assert.equal(matchesCard((target+1)%3,target,1),false);
    assert.equal(matchesCard(4,target,1),true);
  }
});

test('裁决用出牌者的进度，命中他人后进入新周期，重转资格保持原样',()=>{
  for(const manual of [false,true]) for (const progress of [1,5]) {
    const s=specialGame(5,3), owner=s.players[0], target=s.players[1];
    if(manual) {owner.resetAt=2;owner.offset=4;}
    owner.shots=progress+(owner.resetAt??0);
    target.shots=3;target.resetAt=1;target.offset=2;
    const checkpoint=structuredClone(target);
    act(s,0,play(0));act(s,1,challenge);act(s,0,choose(1));
    if(manual)invalid(s,0,respin);
    act(s,0,shoot,progress===5?safe:hit);
    assert.deepEqual(target,{...checkpoint,out:true});
    assert.equal(owner.out,false);
    assert.equal(owner.shots,progress+1+(manual?2:0));
    assert.equal(owner.resetAt,manual?2:null);
    assert.equal(Midnight.rules.used(owner),0);
    assert.equal(Midnight.rules.cursor(owner),0);
    assert.equal(s.result.events[0].slot,((manual?4:0)+progress)%6);
    assert.equal(s.active,2);
    // 顺延先手，下一次普通质疑由原裁决者承担。
    act(s,2,next,safe);
    s.players[2].hand[0]=s.target;
    act(s,2,play(0));act(s,0,challenge);
    if(manual)invalid(s,0,respin);
    act(s,0,manual?shoot:respin,safe);
    assert.equal(s.players[0].out,false);
    assert.equal(Midnight.rules.used(owner),1);
    assert.equal(owner.resetAt,manual?2:owner.shots-1);
  }
});

test('裁决空响、重转与自选，其他玩家的轮盘不会变化',()=>{
  const s=specialGame(5,3);
  s.players[0].shots=3;s.players[2].shots=5;
  const other=structuredClone(s.players[2]);
  act(s,0,play(0));act(s,1,challenge);act(s,0,choose(2));
  act(s,0,respin,safe);
  assert.equal(s.players[0].resetAt,3);
  assert.equal(Midnight.rules.used(s.players[0]),1);
  assert.deepEqual(s.players[2],other);
  assert.equal(s.result.events[0].spared,true);
  invalid(s,0,shoot);
  const duel=specialGame(5,2);
  act(duel,0,play(0));act(duel,1,challenge);act(duel,0,choose(0));act(duel,0,shoot,hit);
  assert.equal(duel.players[0].out,true);
  assert.equal(duel.players[0].shots,1);
  assert.equal(view(duel,1).winner,1);
});

test('4–8 枚骰子用于本轮、下一轮、开盅和叫点上限，非法配置被拒绝',()=>{
  for (const n of [0,1,3,4.5,9,'5',null,NaN]) assert.throws(()=>start(2,'dice',safe,n));
  for (const size of [4,5,6,7,8]) for (const n of [2,3,4]){
    const s=start(n,'dice',safe,size);
    assert.equal(view(s,0).total,size*n);
    assert.ok(s.players.every(p=>p.hand.length===size));
    invalid(s,0,bid(size*n+1,1));
    act(s,0,bid(size*n,6));assert.ok(view(s,1).forced);act(s,1,challenge);
    assert.equal(s.result.matches,size*n);
    assert.ok(s.result.shown.every(p=>p.values.length===size));
    act(s,1,shoot,safe);act(s,1,next,safe);
    assert.equal(view(s,1).hand.length,size);
  }
  let last;
  const game=local(['A','B'],'dice',info=>last=info.view,8);
  game.show(); assert.equal(last.table.hand.length,0);
  game.dispatch({type:'uncover'});assert.equal(last.table.hand.length,8);
});
