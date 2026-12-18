const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/rules.js');
require('../js/bots.js');
require('../js/local.js');
const { bots, rules, solo } = globalThis.Midnight;
const { start, act, view } = rules;

function random(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}
function first(mode = 'cards') {
  const s = start(2, mode, random(15));
  if (mode === 'cards') {
    s.target = 0;
    s.players[0].hand = [1, 0, 0, 2, 1];
    s.players[1].hand = [0, 1, 2, 3, 2];
    act(s, 0, {type:'play', indices:[0,1]});
  } else {
    s.players[1].hand = [3, 1, 2, 4];
    act(s, 0, {type:'bid', count:2, face:3});
  }
  return s;
}
function frequency(brain, table, matches) {
  let hits = 0;
  for (let i = 0; i < 1500; i++) if (matches(brain.decide(table))) hits++;
  return hits / 1500;
}
const calls = move => move.type === 'challenge';

for (const mode of ['cards','dice']) {
  test(mode + ' · 只改变别人的隐藏信息，同一随机序列下对手决定不变', () => {
    const s = first(mode), other = structuredClone(s);
    other.players[0].hand.fill(mode === 'cards' ? 0 : 6);
    if (mode === 'cards') other.claim.values = [0, 0];
    const a = bots.create(bots.profiles[0], random(8)), b = bots.create(bots.profiles[0], random(8));
    const v1 = view(s, 1), v2 = view(other, 1);
    assert.deepEqual(v1, v2);
    for (let i = 0; i < 100; i++) assert.deepEqual(a.plan(v1), b.plan(v2));
  });

  test(mode + ' · 揭晓记录改变质疑率，最近的打法能逐渐扭转印象', () => {
    const s = first(mode), t = view(s, 1), before = view(s, null);
    const brain = bots.create(bots.profiles[1], random(4));
    const honest = structuredClone(s), fake = structuredClone(s);
    if (mode === 'cards') honest.claim.values = [0, 3];
    else {
      honest.players[0].hand = [3,3,1,2];
      fake.players[0].hand = [1,1,2,2];
    }
    for (const x of [honest, fake]) act(x, 1, {type:'challenge'});
    const baseline = frequency(brain, t, calls);
    for (let i = 0; i < 4; i++) brain.observe(before, view(fake, null));
    const suspicious = frequency(brain, t, calls);
    for (let i = 0; i < 9; i++) brain.observe(before, view(honest, null));
    const trusting = frequency(brain, t, calls);
    assert.ok(suspicious > baseline + .13 && baseline > trusting + .12);
    assert.ok(baseline > .08 && baseline < .9);
  });
}

test('对经常质疑的下家减少诈唬，强制质疑不计入主动质疑率', () => {
  const s = first(), t = view(s, 1);
  t.claim = null;
  const bluff = move => move.indices.some(i => !rules.matchesCard(t.hand[i], t.target, move.indices.length));
  function rate(called, forced) {
    const mind = bots.create(bots.profiles[1], random(52));
    const before = {...view(s,null), active:0, forced, claim:{by:2, count:1}};
    for (let i=0; i<8; i++) {
      mind.observe(before, {round:1, mode:'cards', result:called ? {honest:true} : null});
    }
    return frequency(mind, t, bluff);
  }
  assert.ok(rate(false, false) - rate(true, false) > .3);
  assert.equal(rate(true, true), frequency(bots.create(bots.profiles[1],random(52)), t, bluff));
});

test('同一手牌能有多种打法，三种性格的诈唬与质疑倾向有区别', () => {
  const t = view(first(),1), opening = {...t,claim:null};
  const bluff = a => a.indices.some(i => !rules.matchesCard(t.hand[i], t.target, a.indices.length));
  const rates = bots.profiles.map(p => frequency(bots.create(p, random(22)), opening, bluff));
  assert.ok(rates[1] > rates[0] && rates[0] > rates[2]);
  const mind = bots.create(bots.profiles[1], random(27));
  const choices = new Set(Array.from({length:100}, () => JSON.stringify(mind.decide(opening))));
  assert.ok(choices.size >= 4);
  const doubts = bots.profiles.map(p => frequency(bots.create(p, random(31)), t, calls));
  assert.ok(doubts[0] > doubts[1] && doubts[1] > doubts[2]);
});

test('骰子能确定的真话不会误判，超出可能范围立即质疑，必须质疑优先', () => {
  const mind = bots.create(bots.profiles[0],random(17)), t = view(first('dice'),1);
  t.hand = [3,3,1,1];
  assert.equal(frequency(mind,t,calls),0);
  t.claim.count=7;
  assert.equal(frequency(mind,t,calls),1);
  for (const m of ['cards','dice']) assert.ok(calls(mind.decide({...view(first(m),1),forced:true})));
});

test('单人模式只发本人的视图，不能代玩；计时可暂停且退出后不会继续行动', ctx => {
  ctx.mock.timers.enable({apis:['setTimeout']});
  const log = [];
  const session = solo([2,1],'cards',data=>log.push(data.view));
  session.show();
  const initial = log[0].table.hand;
  assert.deepEqual(log[0].names,['你','白鹿','赤狐']);
  assert.deepEqual(log[0].portraits,[0,3,2]);
  session.dispatch({type:'play', indices:[0]});
  assert.deepEqual(log.at(-1).table.hand, initial.slice(1));
  assert.throws(()=>session.dispatch({type:'challenge'}));
  ctx.mock.timers.tick(5000);
  assert.equal(log.length,2);
  session.ready(); session.ready(); session.pause();
  ctx.mock.timers.tick(5000);
  assert.equal(log.length,2);
  session.ready(); session.ready();
  ctx.mock.timers.tick(15000);
  assert.equal(log.length,3);
  assert.ok(log.every(v=>v.seat===0 && v.table.players.every(p=>!('hand' in p))));
  session.ready();session.leave();session.ready();
  ctx.mock.timers.tick(5000);
  assert.equal(log.length,3);
});

test('600 场人机策略模拟，2–4 人两种模式均能完整结束，包含裁决、恶魔及重转', () => {
  const seen = new Set();
  for (const mode of ['cards','dice']) for (const n of [2,3,4]) {
    for (let i=1;i<=100;i++) {
      const rng = random(i*9553+n), s = start(n,mode,rng,4 + i%5);
      const minds = s.players.map(p=>bots.create(bots.profiles[(i+p.id)%3],random(9101*i+p.id)));
      let step = 0;
      while (s.phase !== 'gameEnd') {
        assert.ok(++step < 1000);
        const before = view(s,null), bot = minds[s.active];
        const action = s.phase==='reveal' ? {type:'next'} : bot.plan(view(s,s.active)).move;
        seen.add(action.type);
        act(s,s.active,action,rng);
        const after = view(s,null);
        if (after.result?.special != null) seen.add(after.result.special);
        for (const mind of minds) mind.observe(before,after);
      }
      assert.equal(s.players.filter(p=>!p.out).length,1);
      assert.ok(!s.players[s.active].out);
    }
  }
  for (const key of [4,5,'choose','respin','play','bid','challenge','next','shoot']) assert.ok(seen.has(key));
});

test('最后两手会预判对手被迫验牌，能出完真牌时收尾，最后一张假牌时改为质疑', () => {
  const mind = bots.create(bots.profiles[1],random(127)), t = view(first(),1);
  t.hand = [3,0,0]; t.players[1].count=3;
  assert.deepEqual(mind.decide(t),{type:'play',indices:[0,1,2]});
  t.hand = [2]; t.players[1].count=1;
  assert.ok(calls(mind.decide(t)));
  t.hand = [4];
  assert.deepEqual(mind.decide(t),{type:'play',indices:[0]});
});

test('下家刚抓对或抓错时，即使质疑次数相同，诈唬频率也不同', () => {
  function bluffRate(honest) {
    const mind = bots.create(bots.profiles[1],random(8));
    const before = {round:1, mode:'cards', phase:'turn', active:0, claim:{by:2,count:1}};
    mind.observe(before,{round:1, result:{honest}});
    mind.observe({round:1, phase:'reveal'},{round:2});
    const t = {...view(first(),1),round:2,claim:null};
    return frequency(mind,t,a=>a.indices.some(i=>!rules.matchesCard(t.hand[i],t.target,a.indices.length)));
  }
  assert.ok(bluffRate(true) > bluffRate(false) + .12);
});

test('暂停与恢复只扣实际思考时长，不重新决定、提前行动或重复提交',ctx=>{
  ctx.mock.timers.enable({apis:['setTimeout','Date']});
  ctx.mock.method(performance,'now',()=>Date.now());
  const plan=ctx.mock.fn(t=>({ms:7300,move:{type:'bid',count:2,face:1}}));
  ctx.mock.method(bots,'create',()=>({plan,observe(){}}));
  const log=[];
  const game=solo([0,1],'dice',d=>log.push(d.view.table),8);
  game.show();game.dispatch({type:'bid',count:1,face:1});
  assert.equal(log.at(-1).total,24);
  ctx.mock.timers.tick(3000);assert.equal(plan.mock.callCount(),0);
  game.ready();game.ready();ctx.mock.timers.tick(3100);
  game.pause();ctx.mock.timers.tick(27000);
  game.ready();ctx.mock.timers.tick(4199);
  assert.equal(plan.mock.callCount(),1);
  assert.equal(log.length,2);
  ctx.mock.timers.tick(1);
  assert.equal(log.length,3);assert.equal(log[2].active,2);
  ctx.mock.timers.tick(20000);assert.equal(log.length,3);
  game.ready();assert.equal(plan.mock.callCount(),2);
  game.leave();ctx.mock.timers.tick(20000);assert.equal(log.length,3);
});

test('机器人裁决他人时保留自己的重转机会',()=>{
  const s=start(2,'cards'), mind=bots.create(bots.profiles[0],random(123));
  s.players[0].hand[0]=5;s.players[0].shots=5;
  act(s,0,{type:'play',indices:[0]});act(s,1,{type:'challenge'});
  act(s,0,mind.plan(view(s,0)).move);
  assert.equal(s.active,0);assert.deepEqual(s.result.targets,[1]);
  const turn=mind.plan(view(s,0));
  assert.equal(turn.move.type,'shoot');
  act(s,0,turn.move);
  assert.equal(view(s,0).winner,0);
  assert.equal(s.players[0].resetAt,null);
});
