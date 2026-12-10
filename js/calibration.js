/* ============================================================
 * Autoscoring — calibration.js
 * Homographie 4 points, redressement (warp) et sauvegarde locale.
 * Indépendant de la caméra et de l'interface.
 * ============================================================ */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Calibration = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STORAGE_KEY = 'autoscoring.calibration.v1';

  /** Rayon du double extérieur, en fraction de la taille de l'image redressée. */
  var BOARD_RADIUS_RATIO = 0.48;

  /* ----------------------------- Algèbre ----------------------------- */

  /** Résout A·x = b par élimination de Gauss avec pivot partiel. */
  function solveLinear(A, b) {
    var n = b.length;
    var M = [];
    for (var i = 0; i < n; i++) M.push(A[i].slice());
    var rhs = b.slice();

    for (var col = 0; col < n; col++) {
      var pivot = col;
      for (var r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
      }
      if (Math.abs(M[pivot][col]) < 1e-12) return null;

      if (pivot !== col) {
        var tmp = M[pivot]; M[pivot] = M[col]; M[col] = tmp;
        var t = rhs[pivot]; rhs[pivot] = rhs[col]; rhs[col] = t;
      }

      var p = M[col][col];
      for (var r2 = col + 1; r2 < n; r2++) {
        var f = M[r2][col] / p;
        if (f === 0) continue;
        for (var c = col; c < n; c++) M[r2][c] -= f * M[col][c];
        rhs[r2] -= f * rhs[col];
      }
    }

    var x = new Array(n);
    for (var i2 = n - 1; i2 >= 0; i2--) {
      var s = rhs[i2];
      for (var c2 = i2 + 1; c2 < n; c2++) s -= M[i2][c2] * x[c2];
      x[i2] = s / M[i2][i2];
    }
    return x;
  }

  /**
   * Homographie 3×3 qui envoie les 4 points `from` sur les 4 points `to`.
   * @param {Array<{x:number,y:number}>} from
   * @param {Array<{x:number,y:number}>} to
   * @returns {number[]|null} matrice 9 valeurs (ligne par ligne) ou null
   */
  function computeHomography(from, to) {
    if (!from || !to || from.length !== 4 || to.length !== 4) return null;

    var A = [];
    var b = [];
    for (var i = 0; i < 4; i++) {
      var p = from[i], q = to[i];
      A.push([p.x, p.y, 1, 0, 0, 0, -q.x * p.x, -q.x * p.y]);
      b.push(q.x);
      A.push([0, 0, 0, p.x, p.y, 1, -q.y * p.x, -q.y * p.y]);
      b.push(q.y);
    }

    var h = solveLinear(A, b);
    if (!h || h.some(function (v) { return !isFinite(v); })) return null;
    return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
  }

  /** Inverse d'une matrice 3×3 (null si non inversible). */
  function invert3x3(H) {
    var a = H[0], b = H[1], c = H[2];
    var d = H[3], e = H[4], f = H[5];
    var g = H[6], h = H[7], i = H[8];

    var A = e * i - f * h;
    var B = -(d * i - f * g);
    var C = d * h - e * g;
    var det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) return null;

    var inv = 1 / det;
    return [
      A * inv, -(b * i - c * h) * inv, (b * f - c * e) * inv,
      B * inv, (a * i - c * g) * inv, -(a * f - c * d) * inv,
      C * inv, -(a * h - b * g) * inv, (a * e - b * d) * inv
    ];
  }

  /** Applique une homographie à un point. */
  function apply(H, x, y) {
    var w = H[6] * x + H[7] * y + H[8];
    if (!w) return { x: 0, y: 0 };
    return {
      x: (H[0] * x + H[1] * y + H[2]) / w,
      y: (H[3] * x + H[4] * y + H[5]) / w
    };
  }

  /* ----------------------------- Repère redressé ----------------------------- */

  /** Les 4 points canoniques (haut, bas, gauche, droite) pour une image `size`×`size`. */
  function canonicalPoints(size) {
    var c = size / 2;
    var R = size * BOARD_RADIUS_RATIO;
    return {
      center: { x: c, y: c },
      radius: R,
      points: [
        { x: c, y: c - R }, // haut (12 h)
        { x: c, y: c + R }, // bas (6 h)
        { x: c - R, y: c }, // gauche (9 h)
        { x: c + R, y: c }  // droite (3 h)
      ]
    };
  }

  /**
   * Construit le modèle de calibration à partir des 4 points de l'image.
   * @param {Array<{x:number,y:number}>} imagePoints ordre : haut, bas, gauche, droite
   * @param {number} size taille de l'image redressée
   * @param {number} [imageWidth] largeur vidéo (pour normaliser)
   * @param {number} [imageHeight] hauteur vidéo
   */
  function create(imagePoints, size, imageWidth, imageHeight) {
    if (!imagePoints || imagePoints.length !== 4) {
      throw new Error('Quatre points de calibration sont nécessaires.');
    }
    var canon = canonicalPoints(size);
    var HImgToRect = computeHomography(imagePoints, canon.points);
    if (!HImgToRect) throw new Error('Calibration impossible : points alignés ou invalides.');
    var HRectToImg = invert3x3(HImgToRect);
    if (!HRectToImg) throw new Error('Calibration impossible : matrice non inversible.');

    var normalized = null;
    if (imageWidth && imageHeight) {
      normalized = imagePoints.map(function (p) {
        return { x: p.x / imageWidth, y: p.y / imageHeight };
      });
    }

    return {
      size: size,
      center: canon.center,
      radius: canon.radius,
      imagePoints: imagePoints,
      normalizedPoints: normalized,
      HImgToRect: HImgToRect,
      HRectToImg: HRectToImg
    };
  }

  /** Recalcule les points image à partir des points normalisés et de la taille vidéo. */
  function pointsFromNormalized(normalized, width, height) {
    return normalized.map(function (p) { return { x: p.x * width, y: p.y * height }; });
  }

  /* ----------------------------- Redressement ----------------------------- */

  /**
   * Redresse une image (vue caméra) vers le repère de la cible.
   * Pour chaque pixel du carré de sortie, on échantillonne l'image source :
   * `H` doit donc être la matrice **redressé → image** (`HRectToImg`).
   * @param {Uint8ClampedArray} srcData pixels RGBA de l'image source
   * @param {number} sw largeur source
   * @param {number} sh hauteur source
   * @param {number[]} H matrice redressé → image
   * @param {Uint8ClampedArray} outData destination RGBA (size*size*4)
   * @param {number} size taille de sortie
   */
  function warp(srcData, sw, sh, H, outData, size) {
    if (!srcData || !outData || !H) return false;

    var h0 = H[0], h1 = H[1], h2 = H[2];
    var h3 = H[3], h4 = H[4], h5 = H[5];
    var h6 = H[6], h7 = H[7], h8 = H[8];

    var maxX = sw - 1, maxY = sh - 1;

    for (var v = 0; v < size; v++) {
      var fv = h1 * v + h2;
      var gv = h4 * v + h5;
      var kv = h7 * v + h8;
      var rowOut = v * size;

      for (var u = 0; u < size; u++) {
        var w = h6 * u + kv;
        var sx = (h0 * u + fv) / w;
        var sy = (h3 * u + gv) / w;

        // Hors champ : noir
        if (!(sx >= 0 && sx <= maxX && sy >= 0 && sy <= maxY)) {
          var o0 = (rowOut + u) * 4;
          outData[o0] = 0; outData[o0 + 1] = 0; outData[o0 + 2] = 0; outData[o0 + 3] = 255;
          continue;
        }

        // Interpolation bilinéaire
        var x0 = sx | 0, y0 = sy | 0;
        var x1 = x0 < maxX ? x0 + 1 : x0;
        var y1 = y0 < maxY ? y0 + 1 : y0;
        var fx = sx - x0, fy = sy - y0;

        var i00 = (y0 * sw + x0) * 4;
        var i10 = (y0 * sw + x1) * 4;
        var i01 = (y1 * sw + x0) * 4;
        var i11 = (y1 * sw + x1) * 4;

        var w00 = (1 - fx) * (1 - fy);
        var w10 = fx * (1 - fy);
        var w01 = (1 - fx) * fy;
        var w11 = fx * fy;

        var o = (rowOut + u) * 4;
        outData[o] = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
        outData[o + 1] = srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11;
        outData[o + 2] = srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11;
        outData[o + 3] = 255;
      }
    }
    return true;
  }

  /* ----------------------------- Gabarit ----------------------------- */

  /**
   * Dessine le gabarit de la cible (cercles + rayons) pour vérifier la calibration.
   * `opts.clear === false` conserve l'image déjà présente sous le gabarit
   * (superposition sur la photo de la cible au lieu d'un fond noir).
   */
  function drawTemplate(ctx, size, opts) {
    opts = opts || {};
    var c = size / 2;
    var R = size * BOARD_RADIUS_RATIO;
    var ratios = opts.ratios;
    var color = opts.color || 'rgba(120, 230, 255, 0.9)';

    ctx.save();
    if (opts.clear !== false) ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, size / 400);
    ctx.setLineDash(opts.dashed ? [6, 6] : []);

    if (ratios) {
      var rings = ['innerBull', 'outerBull', 'tripleInner', 'tripleOuter', 'doubleInner', 'doubleOuter'];
      for (var i = 0; i < rings.length; i++) {
        ctx.beginPath();
        ctx.arc(c, c, R * ratios[rings[i]], 0, Math.PI * 2);
        ctx.stroke();
      }
      for (var s = 0; s < 20; s++) {
        var a = (s * 18 - 9) * Math.PI / 180;
        ctx.beginPath();
        ctx.moveTo(c + Math.sin(a) * R * ratios.outerBull, c - Math.cos(a) * R * ratios.outerBull);
        ctx.lineTo(c + Math.sin(a) * R, c - Math.cos(a) * R);
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.arc(c, c, R, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(c, c, Math.max(2, R * 0.02), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /* ----------------------------- Sauvegarde ----------------------------- */

  function save(calibration) {
    try {
      var payload = {
        version: 1,
        size: calibration.size,
        normalizedPoints: calibration.normalizedPoints,
        savedAt: new Date().toISOString()
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch (e) {
      return false;
    }
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || data.version !== 1) return null;
      if (!Array.isArray(data.normalizedPoints) || data.normalizedPoints.length !== 4) return null;
      return data;
    } catch (e) {
      return null;
    }
  }

  function clear() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    BOARD_RADIUS_RATIO: BOARD_RADIUS_RATIO,
    solveLinear: solveLinear,
    computeHomography: computeHomography,
    invert3x3: invert3x3,
    apply: apply,
    canonicalPoints: canonicalPoints,
    create: create,
    pointsFromNormalized: pointsFromNormalized,
    warp: warp,
    drawTemplate: drawTemplate,
    save: save,
    load: load,
    clear: clear
  };
});
