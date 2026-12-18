(function (game) {
  'use strict';
  game.local = function (names, mode, change, diceCount) {
    const state = game.rules.start(names.length, mode, Math.random, diceCount);
    let covered = true;
    function show() {
      const seat = covered ? null : state.active;
      change({ host: true, local: true, covered, view: {
        names, mode, seat, table: game.rules.view(state, seat)
      } });
    }
    return {
      show,
      dispatch(action) {
        if (covered) {
          if (action.type !== 'uncover') return;
          covered = false;
        } else {
          game.rules.act(state, state.active, action);
          covered = state.phase === 'turn';
        }
        show();
      }
    };
  };
})(globalThis.Midnight);

// 单人固定坐在 0 号位。界面完成过场后才开始计时，结算由真人决定何时继续。
(function (game) {
  'use strict';
  game.solo = function (opponents, mode, change, diceCount) {
    const { rules, bots } = game;
    const names = ['你', ...opponents.map(id => bots.profiles[id].name)];
    const portraits = [0, ...opponents.map(id => id + 1)];
    const state = rules.start(names.length, mode, Math.random, diceCount);
    const minds = opponents.map(id => bots.create(bots.profiles[id]));
    let timer = null, pending = null, due = 0, ended = false;
    function show() {
      if (!ended) change({ host: true, solo: true, view: {
        names, portraits, mode, seat: 0, table: rules.view(state, 0)
      } });
    }
    function move(action) {
      const before = rules.view(state, null);
      rules.act(state, state.active, action);
      const after = rules.view(state, null);
      minds.forEach(mind => mind.observe(before, after));
      show();
    }
    function pause() {
      if (timer === null) return;
      clearTimeout(timer);
      timer = null;
      pending.ms = Math.max(0, due - performance.now());
    }
    function ready() {
      if (ended || timer !== null || !state.active || ['reveal', 'gameEnd'].includes(state.phase)) return;
      // 只在过场完成后生成一次行动；恢复时只补上未过去的时间。
      pending ??= minds[state.active - 1].plan(rules.view(state, state.active));
      due = performance.now() + pending.ms;
      const handle = timer = setTimeout(() => {
        if (ended || timer !== handle) return;
        const action = pending.move;
        timer = pending = null;
        move(action);
      }, pending.ms);
    }
    return {
      show, ready, pause,
      dispatch(action) {
        if (ended) return;
        if (action.type !== 'next' && state.active !== 0) throw Error('对手正在行动');
        move(action);
      },
      leave() { ended = true; pause(); pending = null; }
    };
  };
})(globalThis.Midnight);
