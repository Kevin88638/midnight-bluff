const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { webcrypto } = require('node:crypto');
const vm = require('node:vm');
const { join } = require('node:path');

const sources = ['rules', 'privacy', 'online'].map(name =>
  readFileSync(join(__dirname, '..', 'js', name + '.js'), 'utf8')).join('\n');
async function until(ok) {
  const limit = Date.now() + 5000;
  while (!ok()) {
    if (Date.now() > limit) throw Error('等待同步超时');
    await new Promise(setImmediate);
  }
}

// 每台设备有独立的全局对象、密钥和本地存储。仅把 MQTT 中继替换为可重复投递的内存线路。
function setup(mode = 'cards') {
  let now = 100000;
  const peers = new Set(), packets = [];
  function deliver(from, to, data) {
    for (const p of peers) {
      if (p.topic === from.topic && (from.host ? p.id === to : p.host)) p.receive(structuredClone(data));
    }
  }
  async function device(name, host, storage = new Map(), manual = false) {
    const d = { storage };
    const context = vm.createContext({
      crypto: webcrypto, TextDecoder, TextEncoder, atob, btoa, mqtt: {},
      setInterval(fn) { d.tick = fn; }, clearInterval() {}, Date: { now: () => now },
      localStorage: {
        setItem: (k, v) => storage.set(k, v), getItem: k => storage.get(k) ?? null,
        removeItem: k => storage.delete(k)
      }
    });
    vm.runInContext(sources, context);
    const court = d.court = context.Midnight;
    court.relay = p => {
      d.line = p;
      peers.add(p);
      return {
        send(to, msg) {
          packets.push({ from: p, to, msg });
          deliver(p, to, msg);
          if (!p.host) deliver(p, to, msg); // 模拟 QoS 1 重复到达
        },
        retry() { p.status(false, 0); },
        close() { peers.delete(p); }
      };
    };
    d.client = await court.online.open({
      name, mode, room: host?.client.room, pin: manual ? '' : host?.info.pin,
      change(info) { d.info = structuredClone(info); }
    });
    d.line.status(true, 0);
    await until(() => !d.info.status || d.info.reason);
    d.record = () => JSON.parse(storage.get('midnight.v3.' + d.client.room));
    return d;
  }
  return { device, packets, deliver, tick(d, ms) { now += ms; d.tick(); } };
}

async function move(devices, seat, action) {
  const rev = devices[0].info.view.rev;
  devices[seat].client.dispatch(action);
  await until(() => devices.every(p => p.info.view.rev === rev + 1 && !p.info.busy));
}

for (const mode of ['cards', 'dice']) for (const count of [2, 3, 4]) {
  test(mode + ' · ' + count + ' 人加密联机整场，重发、手牌与骰子隔离', async () => {
    const { device, packets } = setup(mode);
    const h = await device('房主');
    const group = [h];
    for (let i = 1; i < count; i++) group.push(await device('来客' + i, h, new Map(), i === 1));
    await until(() => group.every(d => d.info.view.names.length === count));
    await move(group, 0, { type: 'start' });
    assert.match((await device('迟到', h)).info.reason, /开始/);
    for (let j = 0; j < 230; j++) {
      const g = h.record().state.game;
      for (const [i, d] of group.entries()) {
        const { table, seat } = d.info.view;
        assert.equal(seat, i);
        assert.equal(table.mode, mode);
        assert.ok(!('matchSpecial' in table));
        if (i) assert.equal(d.record().state, undefined);
        assert.deepEqual(table.hand, g.phase === 'turn' ? g.players[i].hand : []);
        assert.equal(table.phase, g.phase);
        if (table.claim) assert.ok(!('values' in table.claim));
        for (const p of table.players) {
          assert.ok(!('hand' in p));
          assert.equal(p.count, g.players[p.id].hand.length);
          assert.equal(p.shots, g.players[p.id].shots);
          assert.equal(p.out, g.players[p.id].out);
        }
        if (g.phase === 'turn') assert.equal(table.result, null);
        else assert.deepEqual(table.result, g.result);
      }
      if (g.phase === 'gameEnd') break;
      if (g.phase === 'reveal') await move(group, 0, { type: 'next' });
      else if (g.phase === 'choose') await move(group, g.active, { type:'choose', target:g.active });
      else if (g.phase === 'wheel') await move(group, g.active, { type:g.players[g.active].resetAt===null?'respin':'shoot' });
      else if (g.claim) await move(group, g.active, { type: 'challenge' });
      else await move(group, g.active, mode === 'cards' ?
        { type: 'play', indices: [0] } : { type: 'bid', count: 2, face: 4 });
    }
    assert.equal(h.record().state.game.phase, 'gameEnd');
    for (const { msg } of packets) {
      assert.deepEqual(Object.keys(msg).sort(), msg.probe ? ['probe','pub'] : ['box','iv','pub']);
      assert.doesNotMatch(JSON.stringify(msg), /手牌|房主|来客|"hand"|"claim"|"move"/);
    }
  });
}

test('客人无法越权开局、冒充房主出牌或解开他人收包，密文篡改无效', async () => {
  const { device, packets } = setup();
  const h = await device('甲'), a = await device('乙', h), b = await device('丙', h);
  await until(() => a.info.view.names.length === 3);
  a.client.dispatch({ type: 'start' });
  await until(() => !a.info.busy);
  assert.equal(h.record().state.game, null);
  await move([h, a, b], 0, { type: 'start' });
  const original = h.record().state;
  a.client.dispatch({ type: 'play', indices:[1], seat: 0 });
  await until(() => !a.info.busy);
  assert.deepEqual(h.record().state, original);
  const message = packets.findLast(e => e.to === a.line.id).msg;
  const aKeys = await a.court.privacy.channel(a.client.room, a.record().me, false);
  const bKeys = await b.court.privacy.channel(b.client.room, b.record().me, false);
  assert.ok((await aKeys.open(message)).view);
  await assert.rejects(bKeys.open(message));
  const tampered = { ...message, box: (message.box[0] === 'A' ? 'B' : 'A') + message.box.slice(1) };
  await assert.rejects(aKeys.open(tampered));
});

test('房间人数上限、重名和退出大厅释放座位', async () => {
  const { device } = setup();
  const host = await device('A');
  assert.match((await device('A', host)).info.reason, /昵称/);
  const a = await device('B', host);
  await device('C', host);
  await device('D', host);
  assert.match((await device('E', host)).info.reason, /已满/);
  await until(() => a.info.view.names.length === 4);
  await a.client.leave();
  await until(() => host.info.view.names.length === 3);
  assert.equal((await device('E', host)).info.view.seat, 3);
});

test('心跳丢失后暂停，房主及客人刷新可接续同一回合，旧动作不能重放', async () => {
  const { device, tick, packets, deliver } = setup();
  const host = await device('A'), guest = await device('B', host);
  await move([host, guest], 0, { type: 'start' });
  await move([host, guest], 0, { type: 'play', indices:[1] });
  const before = host.record().state;
  const old = packets.findLast(e => !e.from.host);
  host.client.close();
  tick(guest, 13000);
  assert.match(guest.info.status, /暂停/);
  const nextHost = await device('A', host, host.storage);
  guest.line.status(true, 0);
  await until(() => !guest.info.status);
  assert.deepEqual(nextHost.record().state, before);
  guest.client.close();
  const nextGuest = await device('B', nextHost, guest.storage);
  assert.deepEqual(nextGuest.info.view, guest.info.view);
  deliver(old.from, old.to, old.msg);
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.deepEqual(nextHost.record().state, before);
});

test('结算页刷新房主和来客，胜者不变且不滞留连接页面', async () => {
  const { device } = setup('dice');
  const h = await device('甲'), g = await device('乙', h);
  await move([h, g], 0, { type: 'start' });
  for (let turn = 0; turn < 64; turn++) {
    const t = h.info.view.table;
    if (t.phase === 'gameEnd') break;
    if (t.phase === 'reveal') await move([h, g], 0, { type: 'next' });
    else if (t.phase === 'wheel') await move([h,g],t.active,{type:'shoot'});
    else await move([h, g], t.active, t.claim ? { type: 'challenge' } : { type: 'bid', count: 1, face: 4 });
  }
  assert.equal(h.info.view.table.phase, 'gameEnd');
  h.client.close();
  g.client.close();
  const h2 = await device('甲', h, h.storage);
  const g2 = await device('乙', h2, g.storage);
  assert.deepEqual(h2.info.view, h.info.view);
  assert.deepEqual(g2.info.view, g.info.view);
});

test('恶魔牌结算中刷新，保留座位、轮到的人、重转消耗，拒绝替别人操作', async () => {
  const { device } = setup();
  const h = await device('甲'), a = await device('乙', h), b = await device('丙', h);
  const group = [h, a, b];
  await until(() => group.every(d => d.info.view.names.length === 3));
  const rules = h.court.rules;
  const start = rules.start, act = rules.act;
  rules.start = (n,mode) => {
    const picks = [0, .99];
    return start(n, mode, () => picks.shift() ?? .99);
  };
  rules.act = (state, seat, action) => act(state, seat, action, () => .75);
  await move(group, 0, { type:'start' });
  const index = h.info.view.table.hand.indexOf(h.court.DEVIL);
  assert.ok(index >= 0);
  await move(group, 0, { type:'play', indices:[index] });
  await move(group, 1, { type:'challenge' });
  await move(group, 1, { type:'respin' });
  const checkpoint = h.record().state;
  assert.equal(checkpoint.game.active, 2);
  assert.equal(checkpoint.game.players[1].resetAt, 0);
  assert.equal(checkpoint.game.result.events.length, 1);
  h.client.close();
  const restored = await device('甲', h, h.storage);
  group[0] = restored;
  for (const guest of [a,b]) guest.line.status(true, 0);
  await until(() => group.every(d => !d.info.status && d.info.view.rev === checkpoint.rev));
  assert.deepEqual(restored.record().state, checkpoint);
  assert.deepEqual(restored.info.view.table, b.info.view.table);
  a.client.dispatch({ type:'shoot' });
  await until(() => !a.info.busy);
  assert.deepEqual(restored.record().state, checkpoint);
  const resumedAct = restored.court.rules.act;
  restored.court.rules.act = (s,seat,action) => resumedAct(s, seat, action, () => .99);
  await move(group, 2, { type:'shoot' });
  for (const d of group) {
    const { table } = d.info.view;
    assert.equal(table.phase, 'reveal');
    assert.deepEqual(table.result.events.map(e => e.id), [1,2]);
    assert.deepEqual(table.players.map(p => p.shots), [0,1,1]);
    assert.equal(table.players[1].resetAt, 0);
  }
  await move(group, 0, { type:'next' });
  const cards = group.flatMap(d => d.info.view.table.hand);
  assert.deepEqual(cards.filter(h.court.rules.single), [h.court.DEVIL,h.court.DEVIL]);
  assert.ok(group.every(d => !('matchSpecial' in d.info.view.table)));
});

test('客人打裁决牌，另一人被指定。刷新后仍由裁决者操作，所有座位得到同一判定',async()=>{
  const {device}=setup();
  let h=await device('甲');
  const a=await device('乙',h),b=await device('丙',h);
  const group=[h,a,b];
  await until(()=>group.every(d=>d.info.view.names.length===3));
  const start=h.court.rules.start;
  h.court.rules.start=(...args)=>{
    const s=start(...args);
    s.players[1].hand[0]=5;
    s.players[1].shots=2;
    s.players[2].shots=4;
    return s;
  };
  await move(group,0,{type:'start'});
  await move(group,0,{type:'play',indices:[0]});
  await move(group,1,{type:'play',indices:[0]});
  await move(group,2,{type:'challenge'});
  await move(group,1,{type:'choose',target:2});
  const checkpoint=h.record().state;
  assert.equal(checkpoint.game.active,1);
  h.client.close();h=await device('甲',h,h.storage);group[0]=h;
  for(const d of [a,b]) d.line.status(true,0);
  await until(()=>group.every(d=>!d.info.status && d.info.view.rev===checkpoint.rev));
  b.client.dispatch({type:'respin'});await until(()=>!b.info.busy);
  assert.deepEqual(h.record().state,checkpoint);
  const act=h.court.rules.act;
  h.court.rules.act=(s,seat,a)=>act(s,seat,a,()=>0);
  await move(group,1,{type:'respin'});
  for(const d of group){
    const t=d.info.view.table;
    assert.equal(t.phase,'reveal');
    assert.equal(t.result.events.length,1);
    assert.equal(t.result.events[0].id,1);
    assert.equal(t.result.events[0].target,2);
    assert.deepEqual(t.players.map(p=>p.shots),[0,3,4]);
    assert.deepEqual(t.players.map(p=>p.out),[false,false,true]);
    assert.equal(t.players[1].resetAt,2);
    assert.equal(t.players[1].cycleAt,3);
    assert.equal(t.players[2].resetAt,null);
  }
});

test('只有房主能在开局前调整骰子数，8 枚的配置、手牌与进度可以恢复',async()=>{
  const {device}=setup('dice');
  let h=await device('甲');
  const a=await device('乙',h);
  const group=[h,a];
  await until(()=>h.info.view.names.length===2);
  for (const count of [3,9,7.5]) assert.throws(()=>h.client.dispatch({type:'diceCount',count}));
  a.client.dispatch({type:'diceCount',count:5});await until(()=>!a.info.busy);
  assert.equal(h.info.view.diceCount,4);
  await move(group,0,{type:'diceCount',count:8});
  assert.equal(a.info.view.diceCount,8);
  await move(group,0,{type:'start'});
  assert.throws(()=>h.client.dispatch({type:'diceCount',count:6}));
  const old=a.info.view;
  h.client.close();h=await device('甲',h,h.storage);group[0]=h;
  a.line.status(true,0);
  await until(()=>!a.info.status);
  assert.deepEqual(a.info.view,old);
  for (const d of group){
    assert.equal(d.info.view.table.total,16);
    assert.equal(d.info.view.table.hand.length,8);
    assert.equal(d.info.view.table.diceCount,8);
  }
  await move(group,0,{type:'bid',face:6,count:16});
  assert.equal(a.info.view.table.forced,true);
  await move(group,1,{type:'challenge'});
  assert.deepEqual(a.info.view.table.result.shown.map(p=>p.values.length),[8,8]);
});
