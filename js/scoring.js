/* ============================================================
 * Autoscoring — scoring.js
 * Conversion d'une position (pixels redressés) en score de fléchette.
 * Totalement indépendant de la caméra : testable seul.
 * ============================================================ */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Scoring = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * Ordre des secteurs, dans le sens horaire, en partant du 20 (en haut).
   * C'est l'ordre officiel d'une cible de fléchettes.
   */
  var SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

  /** Dimensions officielles (mm). */
  var DIMENSIONS_MM = {
    doubleOuter: 170,
    doubleInner: 162,
    tripleOuter: 107,
    tripleInner: 99,
    outerBull: 15.9,
    innerBull: 6.35
  };

  /**
   * Rayons exprimés en fraction du rayon du double extérieur.
   * Une valeur normalisée <= ratio appartient à la zone.
   */
  var RATIOS = {
    innerBull: DIMENSIONS_MM.innerBull / DIMENSIONS_MM.doubleOuter,
    outerBull: DIMENSIONS_MM.outerBull / DIMENSIONS_MM.doubleOuter,
    tripleInner: DIMENSIONS_MM.tripleInner / DIMENSIONS_MM.doubleOuter,
    tripleOuter: DIMENSIONS_MM.tripleOuter / DIMENSIONS_MM.doubleOuter,
    doubleInner: DIMENSIONS_MM.doubleInner / DIMENSIONS_MM.doubleOuter,
    doubleOuter: 1
  };

  var ZONE_LABELS = {
    S: 'Simple',
    D: 'Double',
    T: 'Triple',
    SB: 'Petit bull',
    DB: 'Bull',
    OUT: 'Hors cible'
  };

  function clamp(v, min, max) { return v < min ? min : (v > max ? max : v); }

  /** Ramène un angle en degrés dans [0, 360). */
  function normalizeAngle(deg) {
    var a = deg % 360;
    return a < 0 ? a + 360 : a;
  }

  /**
   * Secteur (numéro) pour un angle donné.
   * 0° = 12 heures, sens horaire. Chaque secteur fait 18°, centré sur son numéro.
   * Le 20 occupe donc [-9°, +9°], le 1 [+9°, +27°], etc.
   */
  function sectorForAngle(deg) {
    var a = normalizeAngle(deg);
    var index = Math.floor(((a + 9) % 360) / 18) % 20;
    return SECTORS[index];
  }

  /** Index (0..19) du secteur pour un angle donné. */
  function sectorIndexForAngle(deg) {
    var a = normalizeAngle(deg);
    return Math.floor(((a + 9) % 360) / 18) % 20;
  }

  /**
   * Convertit une position de la vue redressée en score.
   *
   * @param {number} x  abscisse en pixels
   * @param {number} y  ordonnée en pixels
   * @param {object} opts
   *   - cx, cy        centre de la cible (pixels)
   *   - radiusPx      rayon du double extérieur (pixels)
   *   - radiusScale   correction d'échelle (1 = normal), défaut 1
   *   - offsetX/offsetY  décalage du centre en pixels (défaut 0)
   * @returns {object} fléchette décrite
   */
  function pointToScore(x, y, opts) {
    opts = opts || {};
    var cx = (opts.cx || 0) + (opts.offsetX || 0);
    var cy = (opts.cy || 0) + (opts.offsetY || 0);
    var radiusPx = opts.radiusPx || 1;
    var scale = typeof opts.radiusScale === 'number' ? opts.radiusScale : 1;
    var R = radiusPx * scale;

    var dx = x - cx;
    var dy = y - cy;
    var r = Math.sqrt(dx * dx + dy * dy);

    var angle = normalizeAngle(Math.atan2(dx, -dy) * 180 / Math.PI);
    var norm = R > 0 ? r / R : Infinity;

    var dart = {
      x: x,
      y: y,
      angleDeg: angle,
      radiusPx: r,
      norm: norm,
      distanceMm: norm * DIMENSIONS_MM.doubleOuter,
      sectorIndex: sectorIndexForAngle(angle),
      sector: sectorForAngle(angle),
      zone: 'OUT',
      number: 0,
      multiplier: 1,
      marks: 0,
      points: 0,
      label: '0',
      zoneLabel: ZONE_LABELS.OUT
    };

    if (!isFinite(norm) || norm > RATIOS.doubleOuter) {
      return dart;
    }

    if (norm <= RATIOS.innerBull) {
      dart.zone = 'DB';
      dart.number = 25;
      dart.multiplier = 2;
      dart.marks = 2;
      dart.points = 50;
      dart.label = '50';
    } else if (norm <= RATIOS.outerBull) {
      dart.zone = 'SB';
      dart.number = 25;
      dart.multiplier = 1;
      dart.marks = 1;
      dart.points = 25;
      dart.label = '25';
    } else {
      var zone;
      if (norm <= RATIOS.tripleInner) zone = 'S';
      else if (norm <= RATIOS.tripleOuter) zone = 'T';
      else if (norm <= RATIOS.doubleInner) zone = 'S';
      else zone = 'D';

      dart.zone = zone;
      dart.number = dart.sector;
      dart.multiplier = zone === 'T' ? 3 : (zone === 'D' ? 2 : 1);
      dart.marks = dart.multiplier;
      dart.points = dart.number * dart.multiplier;
      dart.label = (zone === 'S' ? '' : zone) + dart.number;
    }

    dart.zoneLabel = ZONE_LABELS[dart.zone];
    return dart;
  }

  /**
   * Construit une fléchette à partir d'une zone et d'un numéro.
   * Utile pour les tests et la saisie manuelle.
   */
  function makeDart(zone, number) {
    zone = String(zone || 'S').toUpperCase();
    number = Number(number);

    if (zone === 'OUT' || zone === 'MISS' || number === 0) {
      return {
        zone: 'OUT', number: 0, multiplier: 1, marks: 0, points: 0,
        label: '0', zoneLabel: ZONE_LABELS.OUT, sector: 0, sectorIndex: -1,
        angleDeg: 0, radiusPx: 0, norm: 1.5, distanceMm: 255
      };
    }

    if (zone === 'DB' || zone === 'BULL' || number === 50) {
      return {
        zone: 'DB', number: 25, multiplier: 2, marks: 2, points: 50,
        label: '50', zoneLabel: ZONE_LABELS.DB, sector: 25, sectorIndex: -1,
        angleDeg: 0, radiusPx: 0, norm: RATIOS.innerBull / 2, distanceMm: 3
      };
    }

    if (zone === 'SB' || number === 25) {
      return {
        zone: 'SB', number: 25, multiplier: 1, marks: 1, points: 25,
        label: '25', zoneLabel: ZONE_LABELS.SB, sector: 25, sectorIndex: -1,
        angleDeg: 0, radiusPx: 0, norm: (RATIOS.innerBull + RATIOS.outerBull) / 2, distanceMm: 11
      };
    }

    if (!isFinite(number) || number < 1 || number > 20) {
      throw new Error('Numéro invalide : ' + number);
    }

    var mult = zone === 'T' ? 3 : (zone === 'D' ? 2 : 1);
    var realZone = zone === 'T' ? 'T' : (zone === 'D' ? 'D' : 'S');
    return {
      zone: realZone,
      number: number,
      multiplier: mult,
      marks: mult,
      points: number * mult,
      label: (realZone === 'S' ? '' : realZone) + number,
      zoneLabel: ZONE_LABELS[realZone],
      sector: number,
      sectorIndex: SECTORS.indexOf(number),
      angleDeg: (SECTORS.indexOf(number) * 18 + 360 - 9) % 360,
      radiusPx: 0,
      norm: realZone === 'T' ? 0.6 : (realZone === 'D' ? 0.98 : 0.3),
      distanceMm: 0
    };
  }

  /**
   * Analyse un libellé (« T20 », « D16 », « 25 », « 50 », « 5 », « 0 »).
   * Renvoie null si le libellé n'est pas reconnu.
   */
  function parseLabel(label) {
    var s = String(label || '').trim().toUpperCase();
    if (!s) return null;
    if (s === '0' || s === 'MISS' || s === 'HORS' || s === 'OUT') return makeDart('OUT', 0);
    if (s === '25' || s === 'SB' || s === 'BULL25') return makeDart('SB', 25);
    if (s === '50' || s === 'DB' || s === 'BULL') return makeDart('DB', 25);

    var m = /^([SDT])?\s*(\d{1,2})$/.exec(s);
    if (!m) return null;
    var zone = m[1] || 'S';
    var n = parseInt(m[2], 10);
    if (n < 1 || n > 20) return null;
    return makeDart(zone, n);
  }

  /** Chaîne lisible : « Triple 20 », « Bull », … */
  function describe(dart) {
    if (!dart) return '—';
    if (dart.zone === 'OUT') return 'Hors cible';
    if (dart.zone === 'DB') return 'Bull (50)';
    if (dart.zone === 'SB') return 'Petit bull (25)';
    return dart.zoneLabel + ' ' + dart.number + ' (' + dart.points + ')';
  }

  /** Somme des points d'une liste de fléchettes. */
  function totalPoints(darts) {
    var total = 0;
    for (var i = 0; i < darts.length; i++) total += darts[i].points || 0;
    return total;
  }

  return {
    SECTORS: SECTORS.slice(),
    DIMENSIONS_MM: DIMENSIONS_MM,
    RATIOS: RATIOS,
    ZONE_LABELS: ZONE_LABELS,
    normalizeAngle: normalizeAngle,
    sectorForAngle: sectorForAngle,
    sectorIndexForAngle: sectorIndexForAngle,
    pointToScore: pointToScore,
    makeDart: makeDart,
    parseLabel: parseLabel,
    describe: describe,
    totalPoints: totalPoints,
    clamp: clamp
  };
});
