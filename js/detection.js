/* ============================================================
 * Autoscoring — detection.js
 * Détection des fléchettes par comparaison avec l'image de référence.
 * Pipeline : différence absolue → seuil → nettoyage → composantes connexes
 * → point de la pointe (pixel le plus proche du centre).
 * Une implémentation JavaScript pure est toujours disponible ; OpenCV.js
 * est utilisé en complément lorsqu'il est chargé (voir app.js).
 * ============================================================ */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Detection = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULTS = {
    threshold: 34,      // différence de luminosité (0-255)
    minArea: 70,        // aire minimale d'une fléchette (pixels)
    maxArea: 40000,
    maxDarts: 3,
    mergeDistance: 20,  // fusion de blobs proches (pixels)
    noiseNeighbors: 1   // voisins minimum pour conserver un pixel
  };

  /** Convertit une ImageData RGBA en niveaux de gris (Uint8Array). */
  function toGray(rgba, width, height) {
    var n = width * height;
    var gray = new Uint8Array(n);
    for (var i = 0, p = 0; i < n; i++, p += 4) {
      gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
    }
    return gray;
  }

  /** Différence absolue + seuil. */
  function diffMask(refGray, curGray, width, height, threshold) {
    var n = width * height;
    var mask = new Uint8Array(n);
    for (var i = 0; i < n; i++) {
      var d = curGray[i] - refGray[i];
      if (d < 0) d = -d;
      if (d > threshold) mask[i] = 1;
    }
    return mask;
  }

  /**
   * Supprime les pixels isolés puis referme les petits trous.
   * Conserve les structures fines (pointe de fléchette).
   */
  function cleanMask(mask, width, height, minNeighbors) {
    minNeighbors = minNeighbors == null ? 1 : minNeighbors;
    var n = width * height;
    var tmp = new Uint8Array(n);

    for (var y = 0; y < height; y++) {
      for (var x = 0; x < width; x++) {
        var i = y * width + x;
        if (!mask[i]) continue;
        var count = 0;
        for (var dy = -1; dy <= 1; dy++) {
          var yy = y + dy;
          if (yy < 0 || yy >= height) continue;
          for (var dx = -1; dx <= 1; dx++) {
            var xx = x + dx;
            if (xx < 0 || xx >= width) continue;
            if (dx === 0 && dy === 0) continue;
            if (mask[yy * width + xx]) count++;
          }
        }
        if (count >= minNeighbors) tmp[i] = 1;
      }
    }

    // Dilatation 3×3 pour reconnecter les morceaux d'une même fléchette.
    var out = new Uint8Array(n);
    for (var y2 = 0; y2 < height; y2++) {
      for (var x2 = 0; x2 < width; x2++) {
        if (!tmp[y2 * width + x2]) continue;
        for (var dy2 = -1; dy2 <= 1; dy2++) {
          var yy2 = y2 + dy2;
          if (yy2 < 0 || yy2 >= height) continue;
          for (var dx2 = -1; dx2 <= 1; dx2++) {
            var xx2 = x2 + dx2;
            if (xx2 < 0 || xx2 >= width) continue;
            out[yy2 * width + xx2] = 1;
          }
        }
      }
    }
    return out;
  }

  /**
   * Étiquette les composantes connexes (8-connectivité) et calcule pour
   * chacune l'aire, la boîte englobante, le centroïde et la pointe.
   */
  function connectedComponents(mask, width, height, center, opts) {
    opts = opts || {};
    var maxArea = opts.maxArea || DEFAULTS.maxArea;
    var n = width * height;
    var visited = new Uint8Array(n);
    var queue = new Int32Array(n);
    var comps = [];

    var cx = center.x, cy = center.y;

    for (var start = 0; start < n; start++) {
      if (!mask[start] || visited[start]) continue;

      var head = 0, tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      var area = 0;
      var minX = width, minY = height, maxX = 0, maxY = 0;
      var sumX = 0, sumY = 0;
      var bestDist = Infinity, bestX = 0, bestY = 0;
      var pixels = [];

      while (head < tail) {
        var idx = queue[head++];
        var px = idx % width;
        var py = (idx / width) | 0;

        area++;
        sumX += px; sumY += py;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;

        var dx0 = px - cx, dy0 = py - cy;
        var dist = dx0 * dx0 + dy0 * dy0;
        if (dist < bestDist) { bestDist = dist; bestX = px; bestY = py; }

        if (area <= maxArea * 2) pixels.push(idx);
        if (area > maxArea * 4) break; // composante énorme : on abandonne

        for (var dy = -1; dy <= 1; dy++) {
          var yy = py + dy;
          if (yy < 0 || yy >= height) continue;
          var row = yy * width;
          for (var dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            var xx = px + dx;
            if (xx < 0 || xx >= width) continue;
            var j = row + xx;
            if (mask[j] && !visited[j]) {
              visited[j] = 1;
              queue[tail++] = j;
            }
          }
        }
      }

      if (area > maxArea * 4) continue;

      // Raffine la pointe : moyenne des pixels très proches de la distance minimale.
      var limit = bestDist + 4;
      var sx = 0, sy = 0, cnt = 0;
      for (var k = 0; k < pixels.length; k++) {
        var pi = pixels[k];
        var qx = pi % width;
        var qy = (pi / width) | 0;
        var ddx = qx - cx, ddy = qy - cy;
        if (ddx * ddx + ddy * ddy <= limit) { sx += qx; sy += qy; cnt++; }
      }
      if (cnt > 0) { bestX = sx / cnt; bestY = sy / cnt; }

      comps.push({
        area: area,
        minX: minX, minY: minY, maxX: maxX, maxY: maxY,
        width: maxX - minX + 1,
        height: maxY - minY + 1,
        centroidX: sumX / area,
        centroidY: sumY / area,
        tipX: bestX,
        tipY: bestY,
        distance: Math.sqrt(bestDist),
        distanceFromCenter: Math.sqrt((bestX - cx) * (bestX - cx) + (bestY - cy) * (bestY - cy))
      });
    }

    return comps;
  }

  /** Fusionne les composantes dont les pointes sont proches (morceaux d'une même fléchette). */
  function mergeComponents(comps, distance) {
    var result = comps.slice().sort(function (a, b) { return b.area - a.area; });
    var merged = [];
    for (var i = 0; i < result.length; i++) {
      var c = result[i];
      var absorbed = false;
      for (var j = 0; j < merged.length; j++) {
        var m = merged[j];
        var dx = c.tipX - m.tipX;
        var dy = c.tipY - m.tipY;
        if (Math.sqrt(dx * dx + dy * dy) <= distance) {
          var total = m.area + c.area;
          m.tipX = (m.tipX * m.area + c.tipX * c.area) / total;
          m.tipY = (m.tipY * m.area + c.tipY * c.area) / total;
          m.area = total;
          m.minX = Math.min(m.minX, c.minX);
          m.minY = Math.min(m.minY, c.minY);
          m.maxX = Math.max(m.maxX, c.maxX);
          m.maxY = Math.max(m.maxY, c.maxY);
          m.merged = (m.merged || 1) + 1;
          absorbed = true;
          break;
        }
      }
      if (!absorbed) {
        var copy = {
          area: c.area, minX: c.minX, minY: c.minY, maxX: c.maxX, maxY: c.maxY,
          width: c.width, height: c.height,
          centroidX: c.centroidX, centroidY: c.centroidY,
          tipX: c.tipX, tipY: c.tipY,
          distanceFromCenter: c.distanceFromCenter
        };
        merged.push(copy);
      }
    }
    return merged;
  }

  /**
   * Détection complète (JavaScript pur).
   * @param {Uint8Array} refGray référence (niveaux de gris)
   * @param {Uint8Array} curGray image courante
   * @param {number} width
   * @param {number} height
   * @param {object} options
   * @returns {{darts:Array, changedRatio:number, candidates:number}}
   */
  function detect(refGray, curGray, width, height, options) {
    var opts = Object.assign({}, DEFAULTS, options || {});
    var center = opts.center || { x: width / 2, y: height / 2 };

    var raw = diffMask(refGray, curGray, width, height, opts.threshold);
    var mask = cleanMask(raw, width, height, opts.noiseNeighbors);

    var changed = 0;
    for (var i = 0; i < mask.length; i++) changed += mask[i];

    var comps = connectedComponents(mask, width, height, center, opts);
    comps = comps.filter(function (c) {
      return c.area >= opts.minArea && c.area <= opts.maxArea;
    });

    comps = mergeComponents(comps, opts.mergeDistance);

    comps.sort(function (a, b) { return b.area - a.area; });
    var kept = comps.slice(0, opts.maxDarts);

    kept.sort(function (a, b) { return a.distanceFromCenter - b.distanceFromCenter; });

    var darts = kept.map(function (c, index) {
      return {
        index: index,
        x: c.tipX,
        y: c.tipY,
        nx: c.tipX / width,
        ny: c.tipY / height,
        area: c.area,
        bbox: { x: c.minX, y: c.minY, w: c.width, h: c.height }
      };
    });

    return {
      darts: darts,
      candidates: comps.length,
      changedRatio: changed / (width * height),
      mask: mask,
      maskWidth: width,
      maskHeight: height
    };
  }

  /* ----------------------------- Variante OpenCV.js ----------------------------- */

  /**
   * Même détection via OpenCV.js (si chargé). Renvoie null en cas d'échec,
   * ce qui permet à l'appelant de retomber sur le pipeline JavaScript.
   */
  function detectCV(cv, refGray, curGray, width, height, options) {
    if (!cv || !cv.matFromArray) return null;
    var opts = Object.assign({}, DEFAULTS, options || {});
    var center = opts.center || { x: width / 2, y: height / 2 };
    var mats = [];

    try {
      var ref = cv.matFromArray(height, width, cv.CV_8UC1, refGray);
      var cur = cv.matFromArray(height, width, cv.CV_8UC1, curGray);
      mats.push(ref, cur);

      var diff = new cv.Mat(); mats.push(diff);
      cv.absdiff(cur, ref, diff);

      var mask = new cv.Mat(); mats.push(mask);
      cv.threshold(diff, mask, opts.threshold, 255, cv.THRESH_BINARY);

      var kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(3, 3));
      mats.push(kernel);
      cv.morphologyEx(mask, mask, cv.MORPH_OPEN, kernel);
      cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, kernel);

      var labels = new cv.Mat(), stats = new cv.Mat(), centroids = new cv.Mat();
      mats.push(labels, stats, centroids);
      var count = cv.connectedComponentsWithStats(mask, labels, stats, centroids, 8, cv.CV_32S);

      var labelsData = labels.data32S;
      var maskData = mask.data;
      var changed = 0;
      for (var i = 0; i < maskData.length; i++) if (maskData[i]) changed++;

      var comps = [];
      for (var label = 1; label < count; label++) {
        var area = stats.intAt(label, cv.CC_STAT_AREA);
        if (area < opts.minArea || area > opts.maxArea) continue;

        var minX = stats.intAt(label, cv.CC_STAT_LEFT);
        var minY = stats.intAt(label, cv.CC_STAT_TOP);
        var w = stats.intAt(label, cv.CC_STAT_WIDTH);
        var h = stats.intAt(label, cv.CC_STAT_HEIGHT);

        // Pointe = pixel de l'étiquette le plus proche du centre.
        var best = Infinity, bx = 0, by = 0;
        for (var y = minY; y < minY + h; y++) {
          var row = y * width;
          for (var x = minX; x < minX + w; x++) {
            if (labelsData[row + x] !== label) continue;
            var dx = x - center.x, dy = y - center.y;
            var d2 = dx * dx + dy * dy;
            if (d2 < best) { best = d2; bx = x; by = y; }
          }
        }

        comps.push({
          area: area,
          minX: minX, minY: minY, maxX: minX + w - 1, maxY: minY + h - 1,
          width: w, height: h,
          centroidX: centroids.doubleAt(label, 0),
          centroidY: centroids.doubleAt(label, 1),
          tipX: bx, tipY: by,
          distanceFromCenter: Math.sqrt(best),
          opencv: true
        });
      }

      comps = mergeComponents(comps, opts.mergeDistance);
      comps.sort(function (a, b) { return b.area - a.area; });
      var kept = comps.slice(0, opts.maxDarts);
      kept.sort(function (a, b) { return a.distanceFromCenter - b.distanceFromCenter; });

      return {
        darts: kept.map(function (c, index) {
          return {
            index: index,
            x: c.tipX, y: c.tipY,
            nx: c.tipX / width, ny: c.tipY / height,
            area: c.area,
            bbox: { x: c.minX, y: c.minY, w: c.width, h: c.height }
          };
        }),
        candidates: comps.length,
        changedRatio: changed / (width * height),
        backend: 'opencv'
      };
    } catch (e) {
      return null;
    } finally {
      for (var m = 0; m < mats.length; m++) {
        try { mats[m].delete(); } catch (e2) { /* ignore */ }
      }
    }
  }

  /** Convertit un masque binaire en ImageData (visualisation de débogage). */
  function maskToImageData(mask, width, height) {
    var data = new Uint8ClampedArray(width * height * 4);
    for (var i = 0; i < mask.length; i++) {
      var o = i * 4;
      if (mask[i]) { data[o] = 255; data[o + 1] = 190; data[o + 2] = 60; data[o + 3] = 255; }
      else { data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 255; }
    }
    return data;
  }

  return {
    DEFAULTS: DEFAULTS,
    toGray: toGray,
    diffMask: diffMask,
    cleanMask: cleanMask,
    connectedComponents: connectedComponents,
    mergeComponents: mergeComponents,
    detect: detect,
    detectCV: detectCV,
    maskToImageData: maskToImageData
  };
});
