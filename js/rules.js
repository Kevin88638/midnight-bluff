// 牌局只由同机控制器或房主调用。所有随机结果随状态保存，重连和动画都不会再抽取。
(function (game) {
  'use strict';
  const symbols = ['A', 'K', 'Q', 'Joker', '恶魔', '裁决'];
  const JOKER = 3, DEVIL = 4, JUDGE = 5, wheelSize = 6;
  const diceCounts = [4,5,6,7,8];
  const modes = { cards: '暗牌局', dice: '骰盅局' };
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const roll = (rng, range) => Math.floor(rng() * range);
  const living = s => s.players.filter(p => !p.out);

  // 只有普通牌与 Joker 能一起打出。
  const single = n => n === DEVIL || n === JUDGE;

  function deal(s, rng) {
    s.round++;
    s.turn = 1;
    s.phase = 'turn';
    s.target = null;
    const deck = [];
    if (s.mode === 'cards') {
      // 牌种只选一次，随房主存档保留。旧存档优先沿用刚揭晓或手中已有的特殊牌。
      s.matchSpecial ??= s.result?.special ?? s.players.flatMap(p => p.hand ?? []).find(single)
        ?? (rng() < 0.5 ? DEVIL : JUDGE);
      const specialCount = roll(rng, 3);
      s.target = roll(rng, 3);
      for (let i = 0; i < 18; i++) deck.push(i % 3);
      deck.push(JOKER, JOKER);
      for (let i = deck.length - 1; i > 0; i--) {
        const j = roll(rng, i + 1);
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
      // 只在实际发出的牌中随机插入，人数减少也不影响 0、1、2 张的概率。
      const dealt = living(s).length * 5;
      deck.splice(0, deck.length - (dealt - specialCount));
      for (let i = 0; i < specialCount; i++) {
        deck.splice(roll(rng, deck.length + 1), 0, s.matchSpecial);
      }
    }
    s.claim = s.result = null;
    for (const p of s.players) {
      p.hand = p.out ? [] : s.mode === 'cards' ? deck.splice(-5) :
        Array.from({ length: s.diceCount ?? 4 }, () => roll(rng, 6) + 1);
    }
    return s;
  }

  function start(count, mode, rng = Math.random, diceCount = 4) {
    assert(Number.isInteger(count) && count >= 2 && count <= 4, '需要 2–4 位玩家');
    assert(mode === 'cards' || mode === 'dice', '未知玩法');
    assert(mode !== 'dice' || diceCounts.includes(diceCount), '每人只能选择 4–8 枚骰子');
    const players = Array.from({ length: count }, (_, id) => ({ id, shots: 0, resetAt: null, cycleAt: 0, offset: 0, out: false }));
    return deal({ players, mode, diceCount: mode === 'dice' ? diceCount : null, active: 0, round: 0 }, rng);
  }

  function after(s, from, includeEmpty) {
    for (let i = 1; i <= s.players.length; i++) {
      const player = s.players[(from + i) % s.players.length];
      if (!player.out && (includeEmpty || player.hand.length)) return player.id;
    }
    throw Error('没有可行动的玩家');
  }

  function limits(s) {
    const total = living(s).reduce((sum, p) => sum + p.hand.length, 0);
    const forced = !!s.claim && (s.mode === 'cards' ?
      s.players.every(p => p.id === s.active || p.hand.length === 0) :
      s.claim.count === total && s.claim.face === 6);
    return { forced, total };
  }

  // cycleAt 标记自然换轮盘，resetAt 只标记整场唯一的主动重转。
  const used = p => p.shots - Math.max(p.cycleAt ?? 0, p.resetAt ?? 0);
  const cursor = p => (p.offset + used(p)) % wheelSize;
  const matchesCard = (value, target, count) =>
    value === target || value === JOKER || (single(value) && count === 1);

  function challenge(s) {
    const claim = s.claim;
    assert(claim, '首位玩家需要先出牌或叫点');
    const cards = s.mode === 'cards';
    const shown = cards ? [{ id: claim.by, values: claim.values.slice() }] :
      living(s).map(p => ({ id: p.id, values: p.hand.slice() }));
    const matches = shown.flatMap(x => x.values).filter(n => cards ?
      matchesCard(n, s.target, claim.count) : n === claim.face).length;
    const honest = matches >= claim.count;
    const special = cards && single(claim.values[0]) ? claim.values[0] : null;
    const challenger = s.active;
    const targets = [];
    if (special === DEVIL) {
      // 从质疑者开始按座次处理，包括已出完牌但未出局的人。
      for (let i = 0; i < s.players.length; i++) {
        const p = s.players[(challenger + i) % s.players.length];
        if (!p.out && p.id !== claim.by) targets.push(p.id);
      }
    } else if (special !== JUDGE) {
      targets.push(honest ? challenger : claim.by);
    }
    s.result = { shown, matches, honest, challenger, special, targets, events: [] };
    s.phase = special === JUDGE ? 'choose' : 'wheel';
    s.active = targets[0] ?? claim.by;
  }

  function resolveWheel(s, spin, rng) {
    const r = s.result, p = s.players[s.active];
    const target = s.players[r.targets[r.events.length]];
    const owner = r.special === JUDGE ? s.claim.by : target?.id;
    assert(!p.out && target && !target.out && owner === p.id, '不在本轮名单中');
    if (spin) {
      assert(p.resetAt === null, '本场重转机会已使用');
      p.resetAt = p.shots;
      p.offset = roll(rng, wheelSize);
    }
    const slot = cursor(p);
    target.out = roll(rng, wheelSize - used(p)) === 0;
    p.shots++;
    // id 是轮盘持有者，target 是承担结果的人。保留旧周期用于过场和结算回放。
    const event = { id:p.id, target:target.id, slot, spin, spared:!target.out };
    if (target.out && !p.out) {
      event.cycleAt = p.cycleAt ?? 0;
      event.offset = p.offset;
      p.cycleAt = p.shots;
      p.offset = 0;
    }
    r.events.push(event);
    if (r.events.length < r.targets.length) {
      s.active = r.targets[r.events.length];
      return;
    }
    // 沿用原来的先手顺序，以首位接受判定者为准。
    const first = r.targets[0];
    s.active = s.players[first].out ? after(s, first, true) : first;
    s.phase = living(s).length === 1 ? 'gameEnd' : 'reveal';
  }

  function act(s, seat, action, rng = Math.random) {
    assert(seat === s.active && action && typeof action === 'object', '还没轮到你');
    if (action.type === 'next') {
      assert(s.phase === 'reveal', '现在不能开始下一轮');
      return deal(s, rng);
    }
    if (s.phase === 'choose') {
      const id = action.target;
      assert(action.type === 'choose' && Number.isInteger(id) && s.players[id] && !s.players[id].out,
        '请选择一位仍在场的玩家');
      // 选人后仍由裁决者决定是否使用自己的重转机会。
      s.result.targets.push(id);
      s.phase = 'wheel';
      return s;
    }
    if (s.phase === 'wheel') {
      assert(action.type === 'shoot' || action.type === 'respin', '请先完成轮盘判定');
      resolveWheel(s, action.type === 'respin', rng);
      return s;
    }
    assert(s.phase === 'turn', '本轮已结束');
    if (action.type === 'challenge') {
      challenge(s);
      return s;
    }
    const { forced, total } = limits(s);
    assert(!forced, '本回合只能质疑');
    if (s.mode === 'cards') {
      const hand = s.players[seat].hand;
      const ids = action.indices;
      assert(action.type === 'play' && Array.isArray(ids) && ids.length >= 1 && ids.length <= 3 &&
        new Set(ids).size === ids.length &&
        ids.every(i => Number.isInteger(i) && i >= 0 && i < hand.length), '请选择 1–3 张手牌');
      const values = ids.map(i => hand[i]);
      assert(values.length === 1 || !values.some(single), '恶魔牌和裁决牌只能单出');
      s.players[seat].hand = hand.filter((_, i) => !ids.includes(i));
      s.claim = { by: seat, count: ids.length, values };
    } else {
      const { count, face } = action;
      assert(action.type === 'bid' && Number.isInteger(count) && count >= 1 && count <= total &&
        Number.isInteger(face) && face >= 1 && face <= 6, '叫点超出范围');
      assert(!s.claim || count > s.claim.count || (count === s.claim.count && face > s.claim.face),
        '请增加数量，或在数量相同时提高点数');
      s.claim = { by: seat, count, face };
    }
    s.active = after(s, seat, false);
    s.turn++;
    return s;
  }

  // 明确列出可见字段；暗扣的牌、未揭晓的骰子、其他玩家的私有手牌均不出现在消息中。
  function view(s, seat) {
    const { round, turn, phase, active, mode, target, result, claim } = s;
    return {
      round, turn, phase, active, mode, target, diceCount: mode === 'dice' ? s.diceCount ?? 4 : null, ...limits(s),
      claim: claim && { by: claim.by, count: claim.count, face: claim.face ?? null },
      players: s.players.map(p => ({ id: p.id, out: p.out, shots: p.shots, resetAt: p.resetAt, cycleAt: p.cycleAt ?? 0, offset: p.offset, count: p.hand.length })),
      hand: phase === 'turn' && s.players[seat] ? s.players[seat].hand.slice() : [],
      result: result && { ...result, targets: result.targets.slice(), events: result.events.map(e=>({...e})), shown: result.shown.map(p => ({ id:p.id, values:p.values.slice() })) },
      winner: phase === 'gameEnd' ? active : null
    };
  }

  Object.assign(game, { symbols, modes, diceCounts, wheelSize, DEVIL, JUDGE, rules: { start, act, view, matchesCard, single, used, cursor } });
})(globalThis.Midnight = {});
