// 每个对手只看自己的座位。记忆来自桌面公开变化，不接收牌局状态或其他人的出牌下标。
(function (game) {
  'use strict';
  const { rules } = game;
  const profiles = [
    { name: '山猫', style: '善于抓虚张声势', bluff: .27, doubt: .09, pace: 1, analysis: 1.05, caution: .4 },
    { name: '赤狐', style: '爱诈唬，敢冒险', bluff: .48, doubt: .01, pace: .83, analysis: .08, caution: .2 },
    { name: '白鹿', style: '谨慎，擅长诱敌', bluff: .17, doubt: -.07, pace: 1.13, analysis: .28, caution: 1.25 }
  ];
  const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
  const count = (list, value) => list.filter(n => n === value).length;
  const challenge = { type: 'challenge' };

  // 以先验值平滑少量样本，旧记录逐渐淡出，允许玩家在同一场中改变打法。
  function tendency(prior) {
    let hits = prior * 3, total = 3;
    return {
      add(yes) { hits = .83 * hits + Number(yes); total = .83 * total + 1; },
      rate() { return hits / total; }
    };
  }

  function record() {
    return { calls: tendency(.38), misses: tendency(.4), small: tendency(.4), big: tendency(.4),
      confidence: 0, stress: 0, faces: new Set() };
  }
  function category(t) {
    return (t.mode === 'cards' ? t.claim.count > 1 : t.claim.count > t.total / 6 + 1) ? 'big' : 'small';
  }
  function pick(items, rng, thought) {
    const total = items.reduce((sum, item) => sum + item.weight, 0);
    // 几个备选行动的倾向越接近，越难立即决定。
    thought.options = items.length;
    thought.conflict = 1 - Math.max(...items.map(i => i.weight)) / total;
    let draw = rng() * total;
    return (items.find(item => (draw -= item.weight) < 0) || items.at(-1)).move;
  }
  function nextPlayer(t) {
    for (let step = 1; step < t.players.length; step++) {
      const p = t.players[(t.active + step) % t.players.length];
      if (!p.out && p.count) return p;
    }
  }

  // 对方起手五张里有足够目标牌或 Joker 的概率。自己的已出牌也在已知牌中。
  function possibleCards(good, need) {
    function ways(n, k) {
      let result = 1;
      for (let i = 1; i <= k; i++) result *= (n - i + 1) / i;
      return result;
    }
    let sum = 0;
    for (let i = need; i <= 5; i++) sum += ways(good, i) * ways(17 - good, 5 - i);
    return sum / ways(17, 5);
  }

  function playCards(t, bluff, calls, duel, rng, thought) {
    const good = [], fake = [], traps = [];
    t.hand.forEach((n, i) => {
      const pile = rules.single(n) ? traps : rules.matchesCard(n, t.target, 1) ? good : fake;
      pile.push(i);
    });
    // 下家常质疑时拿特殊牌引诱，下家常放行时适当夹带假牌、留下真牌。
    const risk = clamp(bluff + (.38 - calls) * .8 + (fake.length - good.length) * .045, .04, .85);
    const options = [];
    function add(indices, weight) {
      options.push({ move: { type: 'play', indices }, weight });
    }
    if (traps.length) add([traps[Math.floor(rng() * traps.length)]], .18 + calls * 1.25);
    for (let n = 1; n <= 3; n++) {
      const last = n === t.hand.length;
      if (good.length >= n) {
        const weight = [0, .95, .68, .4][n] * (1 - risk);
        add(good.slice(0, n), last ? 3 : weight);
      }
      if (fake.length && good.length + fake.length >= n) {
        if (last && duel && n > 1) continue;
        const mix = [fake[0], ...good, ...fake.slice(1)].slice(0, n);
        add(mix, risk * [0, 1, .8, .25][n] * (last ? 1.35 : 1));
      }
    }
    return pick(options, rng, thought);
  }

  // 其余骰子独立，每枚出现指定点数的概率为 1/6。只需累加缺少的枚数以下的情况。
  function diceOdds(unseen, need) {
    if (need <= 0) return 1;
    if (need > unseen) return 0;
    let term = (5 / 6) ** unseen, below = term;
    for (let k = 1; k < need; k++) {
      term *= (unseen - k + 1) / (k * 5);
      below += term;
    }
    return clamp(1 - below);
  }

  function create(profile, rng = Math.random) {
    const memory = Array.from({ length: 4 }, record);
    const pace = profile.pace * (.935 + .13 * rng());
    const bluff = profile.bluff + (rng() - .5) * .1;
    const doubt = profile.doubt + (rng() - .5) * .08;
    let round = 0, knownGood = 0;

    function observe(before, after) {
      if (before.round !== after.round) {
        memory.forEach(m => { m.faces.clear(); m.confidence *= .65; m.stress *= .68; });
        return;
      }
      if (before.phase === 'wheel') {
        const event = after.result.events.at(-1);
        const m = memory[event.target];
        if (event.spared) m.stress = clamp(m.stress + .32);
        return;
      }
      if (before.phase !== 'turn') return;
      const called = !!after.result;
      if (before.claim && !before.forced) memory[before.active].calls.add(called);
      if (called) {
        // 刚抓到诈唬的人可能继续追击，刚失手的人可能暂时收敛。被迫质疑不作此推断。
        if (!before.forced) memory[before.active].confidence = after.result.honest ? -.24 : .19;
        const m = memory[before.claim.by];
        const [winner, loser] = after.result.honest ? [m,memory[before.active]] : [memory[before.active],m];
        winner.stress *= .4;
        loser.stress = clamp(loser.stress + .58);
        m.misses.add(!after.result.honest);
        m[category(before)].add(!after.result.honest);
      } else if (after.mode === 'dice') {
        memory[after.claim.by].faces.add(after.claim.face);
      }
    }
    function distrust(t) {
      const m = memory[t.claim.by];
      return (m.misses.rate() - .4) * .31 + (m[category(t)].rate() - .4) * .42;
    }
    function cards(t, calls, thought) {
      if (round !== t.round) {
        round = t.round;
        knownGood = t.hand.filter(n => !rules.single(n) && rules.matchesCard(n, t.target, 1)).length;
      }
      const c = t.claim;
      // 仅剩两手时，自己清手会迫使下家验牌。能稳赢就收尾，别把最后一张假牌送去必验。
      const duel = t.players.filter(p => p.count).length === 2;
      if (duel && t.hand.length <= 3) {
        if (t.hand.every(n => rules.matchesCard(n, t.target, t.hand.length))) {
          thought.clear = true;
          return { type: 'play', indices: t.hand.map((_, i) => i) };
        }
        if (c && t.hand.length === 1) { thought.clear = true; return challenge; }
      }
      if (c) {
        const left = t.players[c.by].count, earlier = 5 - left - c.count;
        const supply = possibleCards(8 - knownGood, c.count);
        const pressure = t.hand.every(n => !rules.matchesCard(n, t.target, 1)) ? .16 : 0;
        // 单张可能是圈套。连续大手出牌、急于清手或自己已无真牌时更愿意验牌。
        const suspicion = (c.count === 1 ? .15 : .19) + (1 - supply) * .59 +
          earlier * .073 + (left === 0 ? .105 : 0) + pressure + distrust(t) + doubt;
        thought.read = clamp(suspicion, .025, .965);
        if (rng() < thought.read) return challenge;
      }
      return playCards(t, bluff, calls, duel, rng, thought);
    }
    function dice(t, calls, thought) {
      const c = t.claim, unseen = t.total - t.hand.length;
      const risk = clamp(bluff + (.38 - calls) * .72, .04, .8);
      const options = [];
      let best = 0, belief = 0;
      for (let face = 1; face <= 6; face++) {
        const own = count(t.hand, face);
        // 多人提过同一面给少量加权，同一人反复叫不重复计入。
        const support = memory.reduce((sum, m, id) =>
          sum + (id !== t.active && m.faces.has(face) ? .16 * (1 - m.misses.rate()) : 0), 0);
        const odds = n => {
          const p = diceOdds(unseen, n - own);
          return p + support * p * (1 - p) * 3;
        };
        if (c && face === c.face) belief = odds(c.count);
        const min = c ? c.count + Number(face <= c.face) : 1;
        for (let n = min; n <= Math.min(t.total, min + 3, unseen + own); n++) {
          const p = odds(n);
          best = Math.max(best, p);
          // 在稳妥跟进和跳叫施压之间取舍，避免从大量近乎不可能的叫法里乱选。
          const pressure = n - (c?.count || 1);
          const weight = Math.exp((p - 1) * (9 - 5 * risk) + pressure * (risk * 2.3 - .33));
          options.push({ move: { type: 'bid', count: n, face }, weight });
        }
      }
      if (!options.length || (c && belief === 0)) { thought.clear = true; return challenge; }
      if (c && belief < 1) {
        const suspicion = (1 - belief) * .76 + (.5 - best) * .48 + distrust(t) + doubt;
        thought.read = clamp(suspicion, .015, .985);
        if (rng() < thought.read) return challenge;
      }
      return pick(options, rng, thought);
    }
    function decide(t, thought = {}) {
      if (t.phase === 'choose') {
        const others = t.players.filter(p => !p.out && p.id !== t.active);
        thought.clear = others.length === 1;
        return pick(others.map(p => ({ move: { type: 'choose', target: p.id },
          weight: 1 + (p.id === t.result.challenger ? .8 : 0) + memory[p.id].calls.rate() })), rng, thought);
      }
      if (t.phase === 'wheel') {
        const p = t.players[t.active];
        const judgingOther = t.result.special === game.JUDGE && t.result.targets[0] !== p.id;
        thought.clear = judgingOther || p.resetAt !== null || rules.used(p) === 0;
        // 对他人裁决时，重转不会保护自己，保留这次机会。
        thought.read = thought.clear ? 0 : [0, .04, .22, .64, .94, 1][rules.used(p)];
        return { type: rng() < thought.read ? 'respin' : 'shoot' };
      }
      if (t.forced) { thought.clear = true; return challenge; }
      const next = memory[nextPlayer(t).id];
      // 自己之前失信也会影响对方。把声誉和下家的习惯、最近一次质疑的体验合并。
      const reputation = memory[t.active].misses.rate() - .4;
      const calls = clamp(next.calls.rate() + next.confidence + reputation * .36);
      thought.calls = calls;
      return t.mode === 'cards' ? cards(t, calls, thought) : dice(t, calls, thought);
    }

    // 决策与用时一起生成，暂停后不会重抽。耗时不读取所选暗牌的真假。
    function plan(t) {
      const thought = { read: 0, options: 1, conflict: 0, calls: .38 };
      const move = decide(t, thought);
      const actor = t.players[t.active], alive = t.players.filter(p => !p.out);
      const duel = alive.length === 2 && (t.round > 1 || t.players.length > 2);
      const stakes = clamp(rules.used(actor) / 6 + (actor.resetAt !== null ? .13 : 0)
        + (duel ? .23 : 0) + memory[t.active].stress * .35);
      const unsure = 1 - Math.abs(thought.read * 2 - 1);
      const deciding = t.phase === 'turn' && t.claim;
      const history = deciding ? Math.abs(distrust(t)) + Math.abs(thought.calls - .38) * .45 : 0;
      const options = Math.min(1, (thought.options - 1) / (t.mode === 'dice' ? 16 : 5));
      const effort = options * .48 + thought.conflict * .36 + t.hand.length * .032;
      const jitter = (rng() + rng() + rng()) / 3;
      const mood = rng();
      let seconds;
      if (thought.clear || (mood < .045 && !duel)) {
        seconds = 1.5 + clamp(jitter + pace - 1) * 1.5;
      } else if (mood > .994 - .009 * stakes) {
        seconds = 12 + 3 * jitter;
      } else {
        const analysis = deciding ? .92 + history + 2.05 * unsure : unsure;
        const reflection = move.type === 'challenge' ? profile.analysis : 0;
        const risk = stakes * (2.25 + profile.caution + unsure);
        const normal = 3.02 + effort * 1.55 + analysis + reflection + risk;
        // 赤狐较常故意停顿。快慢变化既可能伴随真牌，也可能伴随诈唬。
        const feint = mood < .07 + profile.bluff * .12 ? 2.4 + rng() * 2.7 : 0;
        // 平滑收窄高压局面的长尾，避免许多决定都被截到恰好 12 秒。
        const base = normal * pace + feint;
        const center = base < 8 ? base : 8 + 3.4 * Math.tanh((base - 8) / 3.4);
        const sample = center + (jitter - .5) * 4.6 * pace;
        seconds = sample > 11 ? 12 - Math.exp(11 - sample) : Math.max(1.5, sample);
      }
      return { move, ms: Math.round(seconds * 1000) };
    }
    return { observe, decide, plan };
  }

  game.bots = { profiles, create };
})(globalThis.Midnight);
