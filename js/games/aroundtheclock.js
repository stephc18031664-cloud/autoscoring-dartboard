/* ============================================================
 * Autoscoring — Around the clock
 * Atteindre 1, 2, … 20 puis le bull, dans l'ordre.
 * Règle retenue (documentée) : n'importe quelle zone du numéro compte
 * (simple, double ou triple) ; le bull compte en petit bull (25) ou bull (50).
 * ============================================================ */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GamesAroundTheClock = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SEQUENCE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 25];

  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function create(options) {
    options = options || {};
    var names = options.players && options.players.length ? options.players : ['Joueur 1'];

    return {
      mode: 'atc',
      title: 'Around the clock',
      sequence: SEQUENCE.slice(),
      dartsPerTurn: options.dartsPerTurn || 3,
      players: names.map(function (name) {
        return { name: name, index: 0 };
      }),
      current: 0,
      winner: null,
      round: 1,
      lastResult: null
    };
  }

  function targetOf(player) {
    if (player.index >= SEQUENCE.length) return null;
    return SEQUENCE[player.index];
  }

  function applyTurn(state, darts) {
    var s = clone(state);
    if (s.winner !== null) return { state: s, result: { ignored: true } };

    var index = s.current;
    var player = s.players[index];
    var limit = Math.min(darts.length, s.dartsPerTurn);
    var advances = 0;
    var before = player.index;

    for (var i = 0; i < limit; i++) {
      var dart = darts[i];
      var target = targetOf(player);
      if (target === null) break;

      // Le bull (25) est atteint par le petit bull comme par le bull central.
      if (dart.number === target) {
        player.index += 1;
        advances += 1;
      }
    }

    var result = {
      player: index,
      darts: darts.slice(0, limit),
      advances: advances,
      from: before,
      to: player.index,
      finished: player.index >= SEQUENCE.length
    };

    if (player.index >= SEQUENCE.length) {
      s.winner = index;
    } else {
      s.current = (index + 1) % s.players.length;
      if (s.current === 0) s.round += 1;
    }

    s.lastResult = result;
    return { state: s, result: result };
  }

  function getScoreboard(state) {
    return state.players.map(function (p, i) {
      var target = targetOf(p);
      return {
        name: p.name,
        score: Math.min(p.index, SEQUENCE.length),
        isCurrent: i === state.current && state.winner === null,
        isWinner: i === state.winner,
        detail: target === null ? 'terminé' : 'cible ' + (target === 25 ? 'bull' : target),
        progress: p.index + '/' + SEQUENCE.length
      };
    });
  }

  function getStatus(state) {
    if (state.winner !== null) {
      return { text: state.players[state.winner].name + ' a gagné !', finished: true };
    }
    var p = state.players[state.current];
    var t = targetOf(p);
    return {
      text: 'Au tour de ' + p.name,
      detail: 'cible : ' + (t === 25 ? 'bull' : t) + ' (' + p.index + '/' + SEQUENCE.length + ')',
      finished: false
    };
  }

  return {
    id: 'atc',
    label: 'Around the clock',
    SEQUENCE: SEQUENCE.slice(),
    create: create,
    applyTurn: applyTurn,
    getScoreboard: getScoreboard,
    getStatus: getStatus,
    targetOf: targetOf,
    isFinished: function (s) { return s.winner !== null; }
  };
});
