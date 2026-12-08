/* ============================================================
 * Autoscoring — Cricket (classique, Cut-throat, No Score)
 * Moteur pur, sans dépendance à l'interface ni à la caméra.
 * ============================================================ */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GamesCricket = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Numéros du cricket, dans l'ordre d'affichage. 25 = bull. */
  var TARGETS = [20, 19, 18, 17, 16, 15, 25];

  var VARIANTS = {
    standard: { id: 'standard', label: 'Cricket classique' },
    cutthroat: { id: 'cutthroat', label: 'Cut-throat' },
    noscore: { id: 'noscore', label: 'No Score' }
  };

  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function emptyMarks() {
    var m = {};
    for (var i = 0; i < TARGETS.length; i++) m[TARGETS[i]] = 0;
    return m;
  }

  function create(options) {
    options = options || {};
    var names = options.players && options.players.length ? options.players : ['Joueur 1'];
    var variant = VARIANTS[options.variant] ? options.variant : 'standard';

    return {
      mode: 'cricket',
      title: VARIANTS[variant].label,
      variant: variant,
      targets: TARGETS.slice(),
      dartsPerTurn: options.dartsPerTurn || 3,
      players: names.map(function (name) {
        return { name: name, marks: emptyMarks(), score: 0 };
      }),
      current: 0,
      winner: null,
      round: 1,
      lastResult: null
    };
  }

  function isTarget(state, number) {
    return state.targets.indexOf(number) !== -1;
  }

  /** Marques apportées par une fléchette sur un numéro du cricket. */
  function marksFor(dart) {
    if (!dart) return 0;
    if (dart.zone === 'DB') return 2;
    if (dart.zone === 'SB') return 1;
    if (dart.zone === 'T') return 3;
    if (dart.zone === 'D') return 2;
    if (dart.zone === 'S') return 1;
    return 0;
  }

  function valuePerMark(number) {
    return number === 25 ? 25 : number;
  }

  function closedAll(player) {
    for (var i = 0; i < TARGETS.length; i++) {
      if ((player.marks[TARGETS[i]] || 0) < 3) return false;
    }
    return true;
  }

  function scoreAgainst(state, playerIndex, variant) {
    var others = [];
    for (var i = 0; i < state.players.length; i++) {
      if (i !== playerIndex) others.push(state.players[i].score);
    }
    if (!others.length) return true;
    if (variant === 'cutthroat') {
      return state.players[playerIndex].score <= Math.min.apply(null, others);
    }
    return state.players[playerIndex].score >= Math.max.apply(null, others);
  }

  /**
   * Joue un tour complet.
   * @returns {{state:object, result:object}}
   */
  function applyTurn(state, darts) {
    var s = clone(state);
    if (s.winner !== null) return { state: s, result: { ignored: true } };

    var index = s.current;
    var player = s.players[index];
    var limit = Math.min(darts.length, s.dartsPerTurn);
    var hits = [];

    for (var i = 0; i < limit; i++) {
      var dart = darts[i];
      var number = dart.number;

      if (!isTarget(s, number)) {
        hits.push({ dart: dart, number: number, marks: 0, points: 0, ignored: true });
        continue;
      }

      var wanted = marksFor(dart);
      var current = player.marks[number] || 0;
      var added = Math.min(3 - current, wanted);
      player.marks[number] = current + added;
      var extra = wanted - added;

      var scored = 0;
      if (extra > 0 && s.variant !== 'noscore') {
        var openOpponents = [];
        for (var j = 0; j < s.players.length; j++) {
          if (j === index) continue;
          if ((s.players[j].marks[number] || 0) < 3) openOpponents.push(j);
        }

        if (openOpponents.length > 0) {
          var value = valuePerMark(number) * extra;
          if (s.variant === 'cutthroat') {
            for (var k = 0; k < openOpponents.length; k++) {
              s.players[openOpponents[k]].score += value;
            }
            scored = value * openOpponents.length;
          } else {
            player.score += value;
            scored = value;
          }
        }
      }

      hits.push({
        dart: dart,
        number: number,
        marks: added,
        extraMarks: extra,
        points: scored,
        closed: player.marks[number] >= 3
      });
    }

    // Condition de victoire, évaluée à la fin du tour.
    if (closedAll(player)) {
      var wins = s.variant === 'noscore' ? true : scoreAgainst(s, index, s.variant);
      if (wins) s.winner = index;
    }

    var result = {
      player: index,
      darts: darts.slice(0, limit),
      hits: hits,
      totalPoints: hits.reduce(function (acc, h) { return acc + (h.points || 0); }, 0)
    };

    s.lastResult = result;

    if (s.winner === null) {
      s.current = (index + 1) % s.players.length;
      if (s.current === 0) s.round += 1;
    }

    return { state: s, result: result };
  }

  function marksLabel(count) {
    if (count <= 0) return '';
    if (count === 1) return '/';
    if (count === 2) return 'X';
    return '⊗';
  }

  function getScoreboard(state) {
    return state.players.map(function (p, i) {
      return {
        name: p.name,
        score: p.score,
        isCurrent: i === state.current && state.winner === null,
        isWinner: i === state.winner,
        marks: state.targets.map(function (n) {
          var c = p.marks[n] || 0;
          return { number: n, count: c, closed: c >= 3, label: n === 25 ? 'B' : String(n), symbol: marksLabel(c) };
        })
      };
    });
  }

  function getStatus(state) {
    if (state.winner !== null) {
      return { text: state.players[state.winner].name + ' a gagné !', finished: true };
    }
    var p = state.players[state.current];
    var remaining = TARGETS.filter(function (n) { return (p.marks[n] || 0) < 3; }).length;
    return {
      text: 'Au tour de ' + p.name,
      detail: remaining + ' numéro' + (remaining > 1 ? 's' : '') + ' à fermer · ' + p.score + ' pts',
      finished: false
    };
  }

  return {
    id: 'cricket',
    label: 'Cricket',
    VARIANTS: VARIANTS,
    TARGETS: TARGETS.slice(),
    create: create,
    applyTurn: applyTurn,
    getScoreboard: getScoreboard,
    getStatus: getStatus,
    marksFor: marksFor,
    isFinished: function (s) { return s.winner !== null; }
  };
});
