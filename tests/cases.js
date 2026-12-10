/* ============================================================
 * Cas de test partagés (navigateur et Node).
 * Chaque section est ignorée si le module correspondant n'est pas chargé.
 * ============================================================ */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TestCases = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ----------------------------- Outils ----------------------------- */

  function polar(angleDeg, norm, R) {
    var a = angleDeg * Math.PI / 180;
    return { x: Math.sin(a) * norm * R, y: -Math.cos(a) * norm * R };
  }

  function scoreAt(Scoring, angleDeg, norm, opts) {
    var R = 1000;
    var p = polar(angleDeg, norm, R);
    var o = Object.assign({ cx: 0, cy: 0, radiusPx: R }, opts || {});
    return Scoring.pointToScore(p.x, p.y, o);
  }

  /* ----------------------------- Scoring ----------------------------- */

  function scoringTests(t, api) {
    var Scoring = api.Scoring;

    function at(angleDeg, norm, opts) { return scoreAt(Scoring, angleDeg, norm, opts); }

    t.test('centre : bull central (50)', function () {
      var d = at(0, 0);
      t.equal(d.zone, 'DB');
      t.equal(d.points, 50);
      t.equal(d.label, '50');
    });

    t.test('petit bull (25)', function () {
      var d = at(0, 0.06);
      t.equal(d.zone, 'SB');
      t.equal(d.points, 25);
    });

    t.test('limite intérieure du petit bull', function () {
      t.equal(at(0, Scoring.RATIOS.outerBull).zone, 'SB');
      t.equal(at(0, Scoring.RATIOS.outerBull + 0.001).zone, 'S');
    });

    t.test('simple : 20 en haut', function () {
      var d = at(0, 0.5);
      t.equal(d.zone, 'S');
      t.equal(d.number, 20);
      t.equal(d.points, 20);
    });

    t.test('simple : 6 à droite', function () {
      var d = at(90, 0.5);
      t.equal(d.number, 6);
      t.equal(d.points, 6);
    });

    t.test('simple : 3 en bas', function () {
      t.equal(at(180, 0.5).number, 3);
    });

    t.test('simple : 11 à gauche', function () {
      t.equal(at(270, 0.5).number, 11);
    });

    t.test('les 20 secteurs sont corrects', function () {
      for (var i = 0; i < 20; i++) {
        t.equal(at(i * 18, 0.5).number, Scoring.SECTORS[i], 'secteur ' + i);
      }
    });

    t.test('triple : T20 = 60', function () {
      var d = at(0, 0.6);
      t.equal(d.zone, 'T');
      t.equal(d.number, 20);
      t.equal(d.points, 60);
      t.equal(d.marks, 3);
    });

    t.test('limites du triple', function () {
      t.equal(at(0, Scoring.RATIOS.tripleInner - 0.001).zone, 'S');
      t.equal(at(0, Scoring.RATIOS.tripleInner + 0.001).zone, 'T');
      t.equal(at(0, Scoring.RATIOS.tripleOuter - 0.001).zone, 'T');
      t.equal(at(0, Scoring.RATIOS.tripleOuter + 0.001).zone, 'S');
    });

    t.test('double : D20 = 40', function () {
      var d = at(0, 0.98);
      t.equal(d.zone, 'D');
      t.equal(d.number, 20);
      t.equal(d.points, 40);
      t.equal(d.marks, 2);
    });

    t.test('limites du double', function () {
      t.equal(at(0, Scoring.RATIOS.doubleInner - 0.001).zone, 'S');
      t.equal(at(0, Scoring.RATIOS.doubleInner + 0.001).zone, 'D');
      t.equal(at(0, 1).zone, 'D', 'bord extérieur inclus');
    });

    t.test('hors cible', function () {
      var d = at(0, 1.05);
      t.equal(d.zone, 'OUT');
      t.equal(d.points, 0);
      t.equal(d.label, '0');
    });

    t.test('bords des secteurs', function () {
      t.equal(at(0, 0.5).number, 20);
      t.equal(at(8.99, 0.5).number, 20);
      t.equal(at(9, 0.5).number, 1);
      t.equal(at(350.999, 0.5).number, 5);
      t.equal(at(351, 0.5).number, 20);
      t.equal(at(370, 0.5).number, 1, 'angle > 360 normalisé');
    });

    t.test('correction d’échelle des rayons', function () {
      t.equal(at(0, 0.5, { radiusScale: 6 }).zone, 'SB', 'rayon x6 → 0,083 normalisé');
      t.equal(at(0, 0.5, { radiusScale: 0.5 }).zone, 'D', 'rayon /2 → 1,0 normalisé');
    });

    t.test('décalage du centre', function () {
      var R = 1000;
      t.equal(Scoring.pointToScore(0, 0, { cx: 0, cy: 0, radiusPx: R }).zone, 'DB');
      t.equal(Scoring.pointToScore(0, 0, { cx: 0, cy: 0, radiusPx: R, offsetX: 2000 }).zone, 'OUT');
    });

    t.test('makeDart et parseLabel', function () {
      t.deepEqual(
        [Scoring.makeDart('T', 20).label, Scoring.makeDart('D', 16).points,
          Scoring.makeDart('SB', 25).points, Scoring.makeDart('OUT', 0).points],
        ['T20', 32, 25, 0]
      );
      t.equal(Scoring.parseLabel('T20').points, 60);
      t.equal(Scoring.parseLabel('D16').points, 32);
      t.equal(Scoring.parseLabel('25').zone, 'SB');
      t.equal(Scoring.parseLabel('50').zone, 'DB');
      t.equal(Scoring.parseLabel('0').zone, 'OUT');
      t.equal(Scoring.parseLabel('21'), null);
      t.equal(Scoring.parseLabel('X20'), null);
    });

    t.test('totalPoints', function () {
      t.equal(Scoring.totalPoints([Scoring.makeDart('T', 20), Scoring.makeDart('S', 5)]), 65);
    });
  }

  /* ----------------------------- 501 ----------------------------- */

  function game501Tests(t, api) {
    var Games501 = api.Games501;
    var Scoring = api.Scoring;

    function g(opts) {
      return Games501.create(Object.assign({ players: ['A', 'B'], startScore: 501, doubleOut: true }, opts || {}));
    }

    t.test('501 : soustraction simple et rotation', function () {
      var out = Games501.applyTurn(g(), [Scoring.makeDart('T', 20)]);
      t.equal(out.state.players[0].score, 441);
      t.equal(out.state.current, 1);
      t.equal(out.state.round, 1);
    });

    t.test('501 : retour au premier joueur au tour 2', function () {
      var s = g();
      s = Games501.applyTurn(s, [Scoring.makeDart('S', 20)]).state;
      s = Games501.applyTurn(s, [Scoring.makeDart('S', 20)]).state;
      t.equal(s.current, 0);
      t.equal(s.round, 2);
    });

    t.test('501 : double-out gagnant', function () {
      var s = g();
      s.players[0].score = 40;
      var out = Games501.applyTurn(s, [Scoring.makeDart('D', 20)]);
      t.equal(out.state.players[0].score, 0);
      t.equal(out.state.winner, 0);
    });

    t.test('501 : bull central accepté pour finir', function () {
      var s = g();
      s.players[0].score = 50;
      t.equal(Games501.applyTurn(s, [Scoring.makeDart('DB', 25)]).state.winner, 0);
    });

    t.test('501 : finir sur un simple est un dépassement', function () {
      var s = g();
      s.players[0].score = 20;
      var out = Games501.applyTurn(s, [Scoring.makeDart('S', 20)]);
      t.equal(out.result.bust, true);
      t.equal(out.state.players[0].score, 20);
      t.equal(out.state.winner, null);
    });

    t.test('501 : score négatif = dépassement', function () {
      var s = g();
      s.players[0].score = 10;
      var out = Games501.applyTurn(s, [Scoring.makeDart('T', 20)]);
      t.equal(out.result.bust, true);
      t.equal(out.state.players[0].score, 10);
    });

    t.test('501 : arriver à 1 = dépassement', function () {
      var s = g();
      s.players[0].score = 2;
      var out = Games501.applyTurn(s, [Scoring.makeDart('S', 1)]);
      t.equal(out.result.bust, true);
      t.equal(out.state.players[0].score, 2);
    });

    t.test('501 : le tour s’arrête au dépassement', function () {
      var s = g();
      s.players[0].score = 10;
      var out = Games501.applyTurn(s, [Scoring.makeDart('T', 20), Scoring.makeDart('S', 20)]);
      t.equal(out.state.players[0].score, 10);
      t.equal(out.result.darts.length, 0);
    });

    t.test('501 : double-out désactivé', function () {
      var s = g({ doubleOut: false });
      s.players[0].score = 20;
      t.equal(Games501.applyTurn(s, [Scoring.makeDart('S', 20)]).state.winner, 0);
    });

    t.test('501 : tour vide = passage au joueur suivant', function () {
      var out = Games501.applyTurn(g(), []);
      t.equal(out.state.players[0].score, 501);
      t.equal(out.state.current, 1);
    });
  }

  /* ----------------------------- Cricket ----------------------------- */

  function cricketTests(t, api) {
    var Cricket = api.GamesCricket;
    var Scoring = api.Scoring;

    function cricket(opts) {
      return Cricket.create(Object.assign({ players: ['A', 'B'], variant: 'standard' }, opts || {}));
    }

    function closeAllExcept(s, playerIndex, number) {
      Cricket.TARGETS.forEach(function (n) {
        if (n !== number) s.players[playerIndex].marks[n] = 3;
      });
    }

    t.test('cricket : trois marques ferment un numéro', function () {
      var out = Cricket.applyTurn(cricket(), [Scoring.makeDart('T', 20)]);
      t.equal(out.state.players[0].marks[20], 3);
      t.equal(out.state.players[0].score, 0);
    });

    t.test('cricket : double et simple comptent', function () {
      var out = Cricket.applyTurn(cricket(), [Scoring.makeDart('D', 19), Scoring.makeDart('S', 19)]);
      t.equal(out.state.players[0].marks[19], 3);
    });

    t.test('cricket : points sur un numéro fermé', function () {
      var out = Cricket.applyTurn(cricket(), [Scoring.makeDart('T', 20), Scoring.makeDart('T', 20)]);
      t.equal(out.state.players[0].score, 60);
    });

    t.test('cricket : plus de points si l’adversaire a fermé', function () {
      var s = cricket();
      s.players[1].marks[20] = 3;
      var out = Cricket.applyTurn(s, [Scoring.makeDart('T', 20), Scoring.makeDart('T', 20)]);
      t.equal(out.state.players[0].score, 0);
    });

    t.test('cricket : bull simple et bull central', function () {
      var s = cricket();
      s.players[0].marks[25] = 2;
      var out = Cricket.applyTurn(s, [Scoring.makeDart('DB', 25)]);
      t.equal(out.state.players[0].marks[25], 3);
      t.equal(out.state.players[0].score, 25, 'une marque supplémentaire à 25 points');
    });

    t.test('cricket : marques plafonnées à 3', function () {
      var out = Cricket.applyTurn(cricket(), [Scoring.makeDart('T', 20)]);
      t.equal(out.state.players[0].marks[20], 3);
    });

    t.test('cricket : ignore les numéros hors cricket', function () {
      var out = Cricket.applyTurn(cricket(), [Scoring.makeDart('T', 1)]);
      t.equal(out.state.players[0].marks[20], 0);
      t.equal(out.state.players[0].score, 0);
    });

    t.test('cricket : victoire quand tout est fermé et score supérieur', function () {
      var s = cricket();
      closeAllExcept(s, 0, 20);
      t.equal(Cricket.applyTurn(s, [Scoring.makeDart('T', 20)]).state.winner, 0);
    });

    t.test('cricket : pas de victoire si le score est inférieur', function () {
      var s = cricket();
      closeAllExcept(s, 0, 20);
      s.players[1].score = 40;
      var out = Cricket.applyTurn(s, [Scoring.makeDart('T', 20)]);
      t.equal(out.state.winner, null);

      var s2 = out.state;
      s2.current = 0;
      var out2 = Cricket.applyTurn(s2, [Scoring.makeDart('T', 20)]);
      t.equal(out2.state.players[0].score, 60);
      t.equal(out2.state.winner, 0);
    });

    t.test('cricket cut-throat : les points vont aux adversaires', function () {
      var out = Cricket.applyTurn(cricket({ variant: 'cutthroat' }), [
        Scoring.makeDart('T', 20),
        Scoring.makeDart('T', 20)
      ]);
      t.equal(out.state.players[0].score, 0);
      t.equal(out.state.players[1].score, 60);
    });

    t.test('cricket cut-throat : victoire avec le score le plus bas', function () {
      var s = cricket({ variant: 'cutthroat' });
      closeAllExcept(s, 0, 20);
      s.players[1].score = 60;
      t.equal(Cricket.applyTurn(s, [Scoring.makeDart('T', 20)]).state.winner, 0);
    });

    t.test('cricket no score : aucun point', function () {
      var out = Cricket.applyTurn(cricket({ variant: 'noscore' }), [
        Scoring.makeDart('T', 20),
        Scoring.makeDart('T', 20)
      ]);
      t.equal(out.state.players[0].marks[20], 3);
      t.equal(out.state.players[0].score, 0);
    });

    t.test('cricket no score : victoire à la fermeture', function () {
      var s = cricket({ variant: 'noscore' });
      closeAllExcept(s, 0, 25);
      s.players[0].marks[25] = 1;
      t.equal(Cricket.applyTurn(s, [Scoring.makeDart('DB', 25)]).state.winner, 0);
    });
  }

  /* ----------------------------- Around the clock ----------------------------- */

  function atcTests(t, api) {
    var ATC = api.GamesAroundTheClock;
    var Scoring = api.Scoring;

    function atc() { return ATC.create({ players: ['A', 'B'] }); }

    t.test('around the clock : progression dans l’ordre', function () {
      var out = ATC.applyTurn(atc(), [
        Scoring.makeDart('S', 1), Scoring.makeDart('D', 2), Scoring.makeDart('S', 4)
      ]);
      t.equal(out.state.players[0].index, 2, '1 puis 2, le 4 est ignoré');
    });

    t.test('around the clock : simple, double ou triple comptent', function () {
      var out = ATC.applyTurn(atc(), [
        Scoring.makeDart('T', 1), Scoring.makeDart('T', 2), Scoring.makeDart('T', 3)
      ]);
      t.equal(out.state.players[0].index, 3);
    });

    t.test('around the clock : mauvais numéro ignoré', function () {
      t.equal(ATC.applyTurn(atc(), [Scoring.makeDart('T', 20)]).state.players[0].index, 0);
    });

    t.test('around the clock : bull final accepté en petit bull', function () {
      var s = atc();
      s.players[0].index = 20;
      t.equal(ATC.applyTurn(s, [Scoring.makeDart('SB', 25)]).state.winner, 0);
    });

    t.test('around the clock : bull final accepté en bull central', function () {
      var s = atc();
      s.players[0].index = 20;
      t.equal(ATC.applyTurn(s, [Scoring.makeDart('DB', 25)]).state.winner, 0);
    });
  }

  /* ----------------------------- Calibration ----------------------------- */

  function calibrationTests(t, api) {
    var Calibration = api.Calibration;

    t.test('homographie : identité', function () {
      var pts = [
        { x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 0 }, { x: 100, y: 100 }
      ];
      var H = Calibration.computeHomography(pts, pts);
      t.ok(H, 'matrice calculée');
      var p = Calibration.apply(H, 42, 77);
      t.ok(Math.abs(p.x - 42) < 1e-6 && Math.abs(p.y - 77) < 1e-6, 'point inchangé');
    });

    t.test('homographie : mise à l’échelle', function () {
      var from = [
        { x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0 }, { x: 1, y: 1 }
      ];
      var to = [
        { x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 0 }, { x: 100, y: 100 }
      ];
      var H = Calibration.computeHomography(from, to);
      var p = Calibration.apply(H, 0.5, 0.5);
      t.ok(Math.abs(p.x - 50) < 1e-6 && Math.abs(p.y - 50) < 1e-6);
    });

    t.test('homographie : inverse', function () {
      var from = [
        { x: 10, y: 20 }, { x: 30, y: 25 }, { x: 15, y: 60 }, { x: 55, y: 70 }
      ];
      var to = [
        { x: 0, y: 0 }, { x: 0, y: 200 }, { x: 200, y: 0 }, { x: 200, y: 200 }
      ];
      var H = Calibration.computeHomography(from, to);
      var Hinv = Calibration.invert3x3(H);
      var p = Calibration.apply(H, 25, 40);
      var q = Calibration.apply(Hinv, p.x, p.y);
      t.ok(Math.abs(q.x - 25) < 1e-6 && Math.abs(q.y - 40) < 1e-6);
    });

    t.test('calibration : points canoniques', function () {
      var size = 640;
      var canon = Calibration.canonicalPoints(size);
      t.equal(canon.center.x, 320);
      t.equal(canon.center.y, 320);
      var cal = Calibration.create(canon.points, size);
      var center = Calibration.apply(cal.HImgToRect, 320, 320);
      t.ok(Math.abs(center.x - 320) < 1e-6 && Math.abs(center.y - 320) < 1e-6,
        'le centre reste au centre');
      var top = Calibration.apply(cal.HImgToRect, canon.points[0].x, canon.points[0].y);
      t.ok(Math.abs(top.x - canon.points[0].x) < 1e-6 && Math.abs(top.y - canon.points[0].y) < 1e-6,
        'le haut reste en haut');
    });

    t.test('calibration : le redressement utilise la matrice redressé → image', function () {
      var W = 800, H = 450, size = 640;
      var src = new Uint8ClampedArray(W * H * 4);
      var x, y, i;
      for (y = 0; y < H; y++) {
        for (x = 0; x < W; x++) {
          i = (y * W + x) * 4;
          src[i] = 90; src[i + 1] = 90; src[i + 2] = 90; src[i + 3] = 255;
        }
      }
      // Pastille jaune au centre exact de l'image : elle doit se retrouver au centre du carré.
      for (y = H / 2 - 10; y < H / 2 + 10; y++) {
        for (x = W / 2 - 10; x < W / 2 + 10; x++) {
          i = (y * W + x) * 4;
          src[i] = 255; src[i + 1] = 255; src[i + 2] = 0;
        }
      }

      var pts = [
        { x: 400, y: 60 }, { x: 400, y: 390 }, { x: 140, y: 225 }, { x: 660, y: 225 }
      ];
      var cal = Calibration.create(pts, size, W, H);
      var out = new Uint8ClampedArray(size * size * 4);
      Calibration.warp(src, W, H, cal.HRectToImg, out, size);

      var black = 0;
      for (i = 0; i < out.length; i += 4) {
        if (out[i] + out[i + 1] + out[i + 2] === 0) black++;
      }
      t.ok(black / (size * size) < 0.02,
        'le redressement ne produit pas de zones noires (vu ' + black + ' px)');

      var centre = (size / 2) * size + (size / 2);
      var o = centre * 4;
      t.ok(out[o] > 200 && out[o + 1] > 200 && out[o + 2] < 60,
        'le centre de l’image source reste au centre du carré');
    });

    t.test('gabarit : se superpose à l’image sans l’effacer', function () {
      var effacements = 0;
      var ctx = {
        save: function () {}, restore: function () {},
        clearRect: function () { effacements++; },
        beginPath: function () {}, arc: function () {}, stroke: function () {},
        moveTo: function () {}, lineTo: function () {}, setLineDash: function () {}
      };

      Calibration.drawTemplate(ctx, 640, { ratios: null, clear: false });
      t.equal(effacements, 0, 'aucun effacement : la photo reste visible');

      Calibration.drawTemplate(ctx, 640, { ratios: null });
      t.equal(effacements, 1, 'effacement conservé par défaut');
    });
  }

  /* ----------------------------- Voix ----------------------------- */

  function voiceTests(t, api) {
    var V = api.VoiceParse;

    function labels(text) {
      return V.parse(text).darts.map(function (d) { return d.label; });
    }

    t.test('voix : trois simples annoncés', function () {
      t.deepEqual(labels('20, 18, triple 12'), ['20', '18', 'T12']);
    });

    t.test('voix : total de la phrase d’exemple (20 + 18 + 36)', function () {
      t.equal(V.totalOf(V.parse('20, 18, triple 12').darts), 74);
    });

    t.test('voix : mots français', function () {
      t.deepEqual(labels('vingt, dix-huit, triple douze'), ['20', '18', 'T12']);
    });

    t.test('voix : multiplicateurs anglais', function () {
      t.deepEqual(labels('triple 20 double 16'), ['T20', 'D16']);
    });

    t.test('voix : bull et bull’s eye valent 50', function () {
      t.equal(V.parse('bull').darts[0].points, 50);
      t.equal(V.parse("bull's eye").darts[0].points, 50);
      t.equal(V.parse('cinquante').darts[0].points, 50);
    });

    t.test('voix : demi-bull vaut 25', function () {
      t.equal(V.parse('demi-bull').darts[0].points, 25);
      t.equal(V.parse('demie bulle').darts[0].points, 25);
      t.equal(V.parse('25').darts[0].points, 25);
    });

    t.test('voix : zéro, raté, manqué, refus valent 0', function () {
      ['zéro', 'raté', 'manqué', 'refus', 'hors cible'].forEach(function (w) {
        t.equal(V.parse(w).darts[0].points, 0, w);
      });
    });

    t.test('voix : sans séparateurs entre les nombres', function () {
      t.deepEqual(labels('20 5 1'), ['20', '5', '1']);
    });

    t.test('voix : dix-sept et dix-huit sont composés', function () {
      t.deepEqual(labels('dix-sept et dix-huit'), ['17', '18']);
    });

    t.test('voix : limite à 3 fléchettes par défaut', function () {
      t.equal(V.parse('1 2 3 4 5').darts.length, 3);
      t.equal(V.parse('1 2 3 4 5', { maxDarts: 4 }).darts.length, 4);
    });

    t.test('voix : un mot inconnu est signalé', function () {
      t.equal(V.parse('soixante').darts.length, 0);
      t.equal(V.parse('soixante').errors.length, 1);
    });

    t.test('voix : multiplicateur sans numéro signalé', function () {
      t.equal(V.parse('triple').errors.length, 1);
    });

    t.test('voix : relecture lisible', function () {
      t.equal(V.announce(V.parse('12, double 11 et bull').darts), '12, double 11 et bull');
    });

    t.test('voix : confirmation oui / non', function () {
      t.ok(V.isYes('oui c’est correct'));
      t.ok(V.isYes('ok'));
      t.ok(V.isNo('non, recommence'));
      t.ok(!V.isYes('20 18 12'));
    });

    t.test('voix : les mots parasites sont ignorés', function () {
      t.deepEqual(labels("j'ai marqué 20 et puis 5"), ['20', '5']);
    });
  }

  /* ----------------------------- Point d'entrée ----------------------------- */

  function register(t, api) {
    if (api.Scoring) scoringTests(t, api);
    if (api.Calibration) calibrationTests(t, api);
    if (api.VoiceParse) voiceTests(t, api);
    if (api.Games501) game501Tests(t, api);
    if (api.GamesCricket) cricketTests(t, api);
    if (api.GamesAroundTheClock) atcTests(t, api);
  }

  return { register: register };
});
