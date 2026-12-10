/* ============================================================
 * Autoscoring — opencv-worker.js
 * Charge OpenCV.js et exécute la détection dans un Web Worker,
 * afin de ne jamais bloquer l'interface (le script pèse ~9 Mo).
 * Si le chargement échoue, l'application utilise le pipeline
 * JavaScript pur (js/detection.js).
 * ============================================================ */
'use strict';

importScripts('detection.js');

var ready = false;
var loading = false;
var waiters = [];

function notifyWaiters() {
  var list = waiters;
  waiters = [];
  list.forEach(function (cb) {
    try { cb(ready); } catch (e) { /* ignore */ }
  });
}

function finish(ok) {
  ready = !!ok;
  loading = false;
  notifyWaiters();
}

function init() {
  if (ready) { notifyWaiters(); return; }
  if (loading) return;
  loading = true;

  var timer = setTimeout(function () {
    finish(!!(self.cv && self.cv.Mat));
  }, 30000);

  try {
    importScripts('https://docs.opencv.org/4.x/opencv.js');
  } catch (e) {
    clearTimeout(timer);
    finish(false);
    return;
  }

  if (self.cv && self.cv.Mat) {
    clearTimeout(timer);
    finish(true);
    return;
  }

  if (self.cv) {
    try {
      self.cv.onRuntimeInitialized = function () {
        clearTimeout(timer);
        finish(!!(self.cv && self.cv.Mat));
      };
    } catch (e2) {
      clearTimeout(timer);
      finish(false);
    }
  } else {
    clearTimeout(timer);
    finish(false);
  }
}

self.onmessage = function (event) {
  var data = event.data || {};

  if (data.type === 'load') {
    waiters.push(function (ok) { self.postMessage({ type: 'ready', ok: ok }); });
    init();
    return;
  }

  if (data.type === 'detect') {
    if (!self.cv || !self.cv.Mat) {
      self.postMessage({ type: 'result', id: data.id, result: null });
      return;
    }
    var result = null;
    try {
      result = self.Detection.detectCV(
        self.cv,
        data.ref instanceof Uint8Array ? data.ref : new Uint8Array(data.ref),
        data.cur instanceof Uint8Array ? data.cur : new Uint8Array(data.cur),
        data.width,
        data.height,
        data.options
      );
    } catch (e) {
      result = null;
    }
    if (result && result.mask) delete result.mask;
    self.postMessage({ type: 'result', id: data.id, result: result });
  }
};
