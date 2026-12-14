(function (game) {
  'use strict';
  game.local = function (names, mode, change) {
    const state = game.rules.start(names.length, mode);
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
