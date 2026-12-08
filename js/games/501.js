/* ============================================================
 * Autoscoring — jeu 501
 * Moteur pur, sans dépendance à l'interface ni à la caméra.
 * ============================================================ */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Games501 = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function create(options) {
    options = options || {};
    var names = options.players && options.players.length ? options.players : ['Joueur 1'];
    var startScore = options.startScore || 501;
    var doubleOut = options.doubleOut !== false;

    return {
      mode: '501',
      title: '501',
      startScore: startScore,
      doubleOut: doubleOut,
      dartsPerTurn: options.dartsPerTurn || 3,
      players: names.map(function (name) {
        return { name: name, score: startScore, lastTurn: null };
      }),
      current: 0,
      winner: null,
      round: 1,
      lastResult: null
    };
  }

  function isDouble(dart) {
    return dart && (dart.zone === 'D' || dart.zone === 'DB');
  }

  /**
   * Joue un tour complet (1 à n fléchettes).
   * @returns {{state:object, result:object}}
   */
  function applyTurn(state, darts) {
    var s = clone(state);
    if (s.winner !== null) return { state: s, result: { ignored: true } };

    var index = s.current;
    var player = s.players[index];
    var before = player.score;
    var limit = Math.min(darts.length, s.dartsPerTurn);
    var bust = false;
    var finished = false;
    var applied = [];
    var checkoutsTried = 0;

    for (var i = 0; i < limit; i++) {
      var dart = darts[i];
      var remaining = player.score - (dart.points || 0);

      if (remaining < 0) { bust = true; break; }

      if (s.doubleOut) {
        if (remaining === 1) { bust = true; break; }
        if (remaining === 0) {
          checkoutsTried++;
          if (isDouble(dart)) {
            player.score = 0;
            applied.push(dart);
            finished = true;
            break;
          }
          bust = true;
          break;
        }
      } else if (remaining === 0) {
        player.score = 0;
        applied.push(dart);
        finished = true;
        break;
      }

      player.score = remaining;
      applied.push(dart);
    }

    if (bust) {
      player.score = before;
    }

    player.lastTurn = {
      before: before,
      after: player.score,
      darts: applied.slice(),
      bust: bust,
      total: bust ? 0 : before - player.score
    };

    if (finished) {
      s.winner = index;
    } else {
      s.current = (index + 1) % s.players.length;
      if (s.current === 0) s.round += 1;
    }

    s.lastResult = player.lastTurn;
    return { state: s, result: player.lastTurn };
  }

  function getScoreboard(state) {
    return state.players.map(function (p, i) {
      return {
        name: p.name,
        score: p.score,
        isCurrent: i === state.current && state.winner === null,
        isWinner: i === state.winner,
        detail: p.lastTurn && p.lastTurn.bust ? 'dépassement' :
          (p.lastTurn && p.lastTurn.total ? '-' + p.lastTurn.total : '')
      };
    });
  }

  function getStatus(state) {
    if (state.winner !== null) {
      return { text: state.players[state.winner].name + ' a gagné !', finished: true };
    }
    return {
      text: 'Au tour de ' + state.players[state.current].name,
      detail: 'reste ' + state.players[state.current].score + ' · double-out ' + (state.doubleOut ? 'oui' : 'non'),
      finished: false
    };
  }

  return {
    id: '501',
    label: '501',
    create: create,
    applyTurn: applyTurn,
    getScoreboard: getScoreboard,
    getStatus: getStatus,
    isFinished: function (s) { return s.winner !== null; }
  };
});
