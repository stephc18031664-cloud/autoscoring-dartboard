/* ============================================================
 * Autoscoring — app.js
 * Orchestration de l'interface : caméra, calibration, référence,
 * détection, partie, corrections manuelles, réglages, PWA.
 * ============================================================ */
(function () {
  'use strict';

  /* ----------------------------- Constantes ----------------------------- */

  var RENDER_SIZE = 640;           // taille de l'image redressée (et de la détection)
  var WORK_WIDTH = 800;            // largeur de travail pour la capture caméra
  var BOARD_RADIUS = RENDER_SIZE * 0.48; // 307,2 px

  var KEYS = {
    settings: 'autoscoring.settings.v1',
    reference: 'autoscoring.reference.v1',
    game: 'autoscoring.game.v1'
  };

  var DEFAULT_SETTINGS = {
    mode: 'cricket',
    variant: 'standard',
    doubleOut: true,
    startScore: 501,
    dartsPerTurn: 3,
    playerNames: ['Joueur 1', 'Joueur 2'],
    playerCount: 2,
    radiusScale: 1,
    offsetX: 0,
    offsetY: 0,
    sensitivity: 34,
    useOpenCV: true
  };

  var OPENCV_WORKER = 'js/opencv-worker.js';

  var GAMES = {
    '501': window.Games501,
    cricket: window.GamesCricket,
    atc: window.GamesAroundTheClock
  };

  /* ----------------------------- État ----------------------------- */

  var state = {
    screen: 'home',
    settings: Object.assign({}, DEFAULT_SETTINGS),
    calibNorm: null,          // 4 points normalisés (0..1) de la vidéo
    calibAspect: 0,
    calib: null,              // calibration courante (recalculée selon la taille de travail)
    referenceGray: null,      // Uint8Array RENDER_SIZE²
    referenceDataURL: null,
    referenceSignature: null,
    game: null,               // { engineId, engine, state }
    turnDarts: [],
    history: [],
    calibration: { active: false, phase: 'idle', points: [] },
    addMode: false,
    busy: false,
    detecting: false,
    liveRAF: 0,
    lastFrameTime: 0,
    worker: null,
    workerFailed: false,
    workerSeq: 0,
    workerPending: {},
    cvStatus: 'idle',
    mediaReturn: null,        // écran à rejoindre après la caméra
    pendingGame: null,
    scoreboardSignature: ''
  };

  var el = {};
  var work = {
    canvas: null, ctx: null,
    boardCtx: null,
    boardImage: null,
    dartCtx: null,
    overlayCtx: null,
    refCanvas: null
  };

  /* ----------------------------- Utilitaires ----------------------------- */

  function $(id) { return document.getElementById(id); }

  function create(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var toastTimer = 0;
  function toast(message, type) {
    var node = el.toast;
    node.textContent = message;
    node.className = 'toast' + (type ? ' is-' + type : '');
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.hidden = true; }, type === 'error' ? 5200 : 2800);
  }

  function readJSON(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }

  function removeKey(key) {
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  /* ----------------------------- Modale ----------------------------- */

  var modalButtons = [];

  function openModal(opts) {
    el.modalTitle.textContent = opts.title || '';
    el.modalBody.innerHTML = '';
    el.modalBody.scrollTop = 0;
    if (typeof opts.body === 'string') el.modalBody.innerHTML = opts.body;
    else if (opts.body) el.modalBody.appendChild(opts.body);

    el.modalFoot.innerHTML = '';
    modalButtons = opts.buttons || [];
    modalButtons.forEach(function (b) {
      var btn = create('button', 'btn ' + (b.className || ''), b.label);
      btn.type = 'button';
      btn.addEventListener('click', function () {
        if (b.onClick) b.onClick();
        if (b.close !== false) closeModal();
      });
      el.modalFoot.appendChild(btn);
    });

    el.modal.hidden = false;
    el.modalBody.scrollTop = 0;
  }

  function closeModal() {
    el.modal.hidden = true;
    el.modalBody.innerHTML = '';
    el.modalBody.scrollTop = 0;
    el.modalFoot.innerHTML = '';
  }

  /* ----------------------------- Écrans ----------------------------- */

  function showScreen(name) {
    state.screen = name;
    document.body.dataset.screen = name;
    ['home', 'camera', 'game'].forEach(function (id) {
      var view = $('view-' + id);
      view.classList.toggle('is-active', id === name);
    });
    if (name !== 'camera') stopLiveLoop();
    else {
      var gameBtn = $('btn-cam-newgame');
      if (gameBtn) gameBtn.textContent = state.game ? 'Retour à la partie' : 'Nouvelle partie';
    }
    if (name === 'game') startLiveLoop();
    if (name === 'home') updateHomeStatus();
  }

  /* ----------------------------- Réglages ----------------------------- */

  function loadSettings() {
    var saved = readJSON(KEYS.settings);
    if (saved && typeof saved === 'object') {
      state.settings = Object.assign({}, DEFAULT_SETTINGS, saved);
      if (!Array.isArray(state.settings.playerNames) || !state.settings.playerNames.length) {
        state.settings.playerNames = DEFAULT_SETTINGS.playerNames.slice();
      }
    }
  }

  function saveSettings() {
    writeJSON(KEYS.settings, state.settings);
  }

  function scoreOptions() {
    var s = state.settings;
    return {
      cx: RENDER_SIZE / 2,
      cy: RENDER_SIZE / 2,
      radiusPx: BOARD_RADIUS,
      radiusScale: s.radiusScale,
      offsetX: s.offsetX * (RENDER_SIZE / 1000),
      offsetY: s.offsetY * (RENDER_SIZE / 1000)
    };
  }

  /* ----------------------------- Caméra ----------------------------- */

  function workSize() {
    var size = Camera.getSize();
    if (!size.width || !size.height) return null;
    var w = Math.min(WORK_WIDTH, size.width);
    var h = Math.round(size.height * w / size.width);
    return { width: w, height: h };
  }

  function buildRuntimeCalibration() {
    if (!state.calibNorm) { state.calib = null; return null; }
    var ws = workSize();
    if (!ws) { state.calib = null; return null; }
    try {
      var pts = Calibration.pointsFromNormalized(state.calibNorm, ws.width, ws.height);
      state.calib = Calibration.create(pts, RENDER_SIZE, ws.width, ws.height);
      state.calibWork = { width: ws.width, height: ws.height };
    } catch (e) {
      state.calib = null;
    }
    return state.calib;
  }

  function openCamera() {
    setBusy(true, 'Démarrage de la caméra…');
    hideCamError();
    showScreen('camera');
    var gameBtn = $('btn-cam-newgame');
    if (gameBtn) gameBtn.textContent = state.game ? 'Retour à la partie' : 'Nouvelle partie';

    Camera.start(el.video)
      .then(function () {
        setBusy(false);
        buildRuntimeCalibration();
        ensureWorkCanvas();
        updateCameraStatus();
        if (!state.calibNorm) {
          toast('Calibrez la cible pour commencer', 'ok');
        } else if (!state.referenceGray) {
          toast('Prenez la photo de référence (cible vide)', 'ok');
        }
        startLiveLoop();
      })
      .catch(function (err) {
        setBusy(false);
        showCamError(err.message);
      });
  }

  function closeCamera() {
    stopLiveLoop();
    Camera.stop();
  }

  function setBusy(busy, text) {
    state.busy = busy;
    el.camBusy.hidden = !busy;
    if (text) el.camBusyText.textContent = text;
  }

  function showCamError(message) {
    el.camError.hidden = false;
    el.camErrorText.textContent = message;
  }

  function hideCamError() {
    el.camError.hidden = true;
  }

  function updateCameraStatus() {
    var parts = [];
    if (Camera.isActive()) parts.push('Caméra active');
    else parts.push('Caméra arrêtée');
    if (state.calib) parts.push('calibrée');
    else parts.push('non calibrée');
    if (state.referenceGray) parts.push('référence prête');
    el.camStatus.textContent = parts.join(' · ');
  }

  /* ----------------------------- Boucle vidéo ----------------------------- */

  function startLiveLoop() {
    if (state.liveRAF) return;
    if (state.screen !== 'game' && state.screen !== 'camera') return;

    function frame(ts) {
      state.liveRAF = requestAnimationFrame(frame);
      if (document.hidden) return;
      if (ts - state.lastFrameTime < 110) return;
      state.lastFrameTime = ts;

      if (state.screen === 'game') renderGameFrame();
      else if (state.calibration.phase === 'check') drawCalibrationPreview();
      else if (state.calibration.active) syncCalibrationOverlay();
    }
    state.liveRAF = requestAnimationFrame(frame);
  }

  function stopLiveLoop() {
    if (state.liveRAF) {
      cancelAnimationFrame(state.liveRAF);
      state.liveRAF = 0;
    }
  }

  function ensureWorkCanvas() {
    if (!work.canvas) {
      work.canvas = document.createElement('canvas');
      work.ctx = work.canvas.getContext('2d', { willReadFrequently: true });
    }
    if (!work.boardCtx && el.boardCanvas) {
      work.boardCtx = el.boardCanvas.getContext('2d');
      work.boardImage = work.boardCtx.createImageData(RENDER_SIZE, RENDER_SIZE);
    }
    if (!work.dartCtx && el.dartLayer) {
      work.dartCtx = el.dartLayer.getContext('2d');
    }
  }

  /**
   * Capture une image de la caméra et la redresse.
   * @returns {{gray:Uint8Array, width:number, height:number}|null}
   */
  function grabRectified() {
    if (!Camera.isActive() || !state.calib) return null;
    ensureWorkCanvas();
    if (!Camera.grab(el.video, work.canvas, WORK_WIDTH)) return null;

    var ws = workSize();
    if (!ws) return null;
    if (state.calibWork && (state.calibWork.width !== ws.width || state.calibWork.height !== ws.height)) {
      buildRuntimeCalibration();
    }
    if (!state.calib) return null;

    var src = work.ctx.getImageData(0, 0, work.canvas.width, work.canvas.height);
    Calibration.warp(src.data, work.canvas.width, work.canvas.height, state.calib.HRectToImg, work.boardImage.data, RENDER_SIZE);
    return { gray: Detection.toGray(work.boardImage.data, RENDER_SIZE, RENDER_SIZE), width: RENDER_SIZE, height: RENDER_SIZE };
  }

  function renderGameFrame() {
    var rect = grabRectified();
    if (rect) {
      ensureWorkCanvas();
      work.boardCtx.putImageData(work.boardImage, 0, 0);
      el.boardPlaceholder.hidden = true;
    } else if (state.referenceGray && work.boardCanvasReady !== state.referenceSignature) {
      drawReference();
    }
  }

  function drawReference() {
    if (!state.referenceDataURL || !work.boardCtx) return;
    var img = new Image();
    img.onload = function () {
      work.boardCtx.drawImage(img, 0, 0, RENDER_SIZE, RENDER_SIZE);
      el.boardPlaceholder.hidden = true;
    };
    img.src = state.referenceDataURL;
  }

  /* ----------------------------- Calibration ----------------------------- */

  function startCalibration() {
    if (!Camera.isActive()) { toast('Démarrez la caméra d’abord', 'error'); return; }
    state.calibration = { active: true, phase: 'capture', points: [] };
    hideCamError();
    el.calibPreviewWrap.hidden = true;
    el.calibBanner.hidden = false;
    el.calibOverlay.hidden = false;
    el.calibOverlay.style.pointerEvents = 'auto';
    el.camBottom.hidden = true;
    resizeCalibrationOverlay();
    renderCalibrationUI();
  }

  function cancelCalibration() {
    state.calibration = { active: false, phase: 'idle', points: [] };
    el.calibBanner.hidden = true;
    el.calibPreviewWrap.hidden = true;
    el.calibOverlay.hidden = true;
    el.camBottom.hidden = false;
    drawCalibrationOverlay();
  }

  function renderCalibrationUI() {
    var c = state.calibration;
    el.calibActions.innerHTML = '';

    if (c.phase === 'capture') {
      var names = ['le haut', 'le bas', 'la gauche', 'la droite'];
      var idx = c.points.length;
      el.calibText.textContent = idx < 4
        ? 'Touchez ' + names[idx] + ' du double extérieur (' + (idx + 1) + '/4)'
        : '4 points enregistrés';

      addCalibButton('Annuler le point', 'btn', function () {
        c.points.pop();
        drawCalibrationOverlay();
        renderCalibrationUI();
      }, c.points.length === 0);

      addCalibButton('Quitter', 'btn', cancelCalibration, false);
    } else if (c.phase === 'check') {
      var verdicts = {
        ok: 'Vérifiez l’alignement du gabarit avec la cible. En haut à gauche, la vue brute montre où vos 4 points ont été pris.',
        black: 'L’image capturée est noire : la caméra n’a rien envoyé. Touchez Recommencer, puis vérifiez que la vidéo est visible.',
        empty: 'La zone visée est vide : les 4 points ne sont pas sur la cible. Touchez Recommencer et visez le double extérieur.'
      };
      el.calibText.textContent = verdicts[c.verdict] || 'Capture de l’image en cours…';
      addCalibButton('Recommencer', 'btn', function () {
        state.calibration = { active: true, phase: 'capture', points: [] };
        el.calibPreviewWrap.hidden = true;
        el.calibOverlay.hidden = false;
        resizeCalibrationOverlay();
        renderCalibrationUI();
      }, false);
      addCalibButton('Valider', 'btn btn-primary', validateCalibration, c.verdict !== 'ok');
    }
  }

  function addCalibButton(label, cls, handler, disabled) {
    var b = create('button', cls || 'btn', label);
    b.type = 'button';
    b.disabled = !!disabled;
    b.addEventListener('click', handler);
    el.calibActions.appendChild(b);
  }

  function resizeCalibrationOverlay() {
    var videoRect = el.video.getBoundingClientRect();
    var vw = el.video.videoWidth || videoRect.width;
    var vh = el.video.videoHeight || videoRect.height;
    if (!vw || !vh) return;

    var scale = Math.min(videoRect.width / vw, videoRect.height / vh);
    var w = vw * scale;
    var h = vh * scale;

    el.calibOverlay.style.width = w + 'px';
    el.calibOverlay.style.height = h + 'px';
    el.calibOverlay.style.left = (videoRect.left - el.viewCamera.getBoundingClientRect().left + (videoRect.width - w) / 2) + 'px';
    el.calibOverlay.style.top = (videoRect.top - el.viewCamera.getBoundingClientRect().top + (videoRect.height - h) / 2) + 'px';

    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    el.calibOverlay.width = Math.round(w * dpr);
    el.calibOverlay.height = Math.round(h * dpr);
    el.calibOverlay._dpr = dpr;
    el.calibOverlay._displayW = w;
    el.calibOverlay._displayH = h;
    drawCalibrationOverlay();
  }

  /**
   * Sur iOS, la taille réelle de la vidéo peut n’être connue qu’après le
   * démarrage du flux. On remesure la zone de calibration dès qu’elle change :
   * sans cela, les points touchés ne correspondent pas à l’image affichée.
   */
  function syncCalibrationOverlay() {
    var c = state.calibration;
    var w = el.video.videoWidth || 0;
    var h = el.video.videoHeight || 0;
    if (!w || !h) return;
    var sig = w + 'x' + h + ':' + (el.video.getBoundingClientRect().width | 0);
    if (c.overlaySig === sig) return;
    c.overlaySig = sig;
    resizeCalibrationOverlay();
  }

  function drawCalibrationOverlay() {
    var canvas = el.calibOverlay;
    var ctx = canvas.getContext('2d');
    var dpr = canvas._dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    var vw = el.video.videoWidth || 1;
    var vh = el.video.videoHeight || 1;
    var dispW = canvas._displayW || canvas.width;
    var dispH = canvas._displayH || canvas.height;

    var pts = state.calibration.points;
    ctx.lineWidth = 2;
    ctx.font = 'bold 16px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Cercle passant par les points (aperçu)
    if (pts.length >= 2) {
      ctx.strokeStyle = 'rgba(255, 196, 71, .85)';
      ctx.beginPath();
      pts.forEach(function (p, i) {
        var x = p.x * dispW, y = p.y * dispH;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      if (pts.length === 4) ctx.closePath();
      ctx.stroke();
    }

    pts.forEach(function (p, i) {
      var x = p.x * dispW, y = p.y * dispH;
      ctx.beginPath();
      ctx.arc(x, y, 12, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(59, 130, 246, .9)';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText(String(i + 1), x, y + 1);
    });
  }

  function handleCalibrationTap(evt) {
    if (!state.calibration.active || state.calibration.phase !== 'capture') return;
    if (state.calibration.points.length >= 4) return;

    var canvas = el.calibOverlay;
    var rect = canvas.getBoundingClientRect();
    var x = (evt.clientX - rect.left) / rect.width;
    var y = (evt.clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;

    state.calibration.points.push({ x: x, y: y });
    drawCalibrationOverlay();

    if (state.calibration.points.length === 4) {
      enterCalibrationCheck(state.calibration.points);
    } else {
      renderCalibrationUI();
    }
  }

  function enterCalibrationCheck(points) {
    var ws = workSize();
    if (!ws) { toast('Image caméra indisponible', 'error'); return; }

    var imagePoints = Calibration.pointsFromNormalized(points, ws.width, ws.height);
    var calib;
    try {
      calib = Calibration.create(imagePoints, RENDER_SIZE, ws.width, ws.height);
    } catch (e) {
      toast(e.message, 'error');
      state.calibration = { active: true, phase: 'capture', points: points.slice(0, 3) };
      renderCalibrationUI();
      return;
    }

    state.calibration.pending = calib;
    state.calibration.phase = 'check';
    state.calibration.verdict = null;
    el.calibPreviewWrap.hidden = false;
    el.calibOverlay.hidden = true;
    renderCalibrationUI();

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var size = RENDER_SIZE;
    el.calibPreview.width = size;
    el.calibPreview.height = size;
    el.calibPreview.style.width = 'min(92vw, 62vh, 560px)';
    drawCalibrationPreview();
  }

  function drawCalibrationPreview() {
    var calib = state.calibration.pending;
    if (!calib || !Camera.isActive()) return;
    ensureWorkCanvas();
    if (!Camera.grab(el.video, work.canvas, WORK_WIDTH)) return;

    var ws = workSize();
    if (!ws) return;
    var img = work.ctx.getImageData(0, 0, work.canvas.width, work.canvas.height);
    var out = new Uint8ClampedArray(RENDER_SIZE * RENDER_SIZE * 4);
    Calibration.warp(img.data, work.canvas.width, work.canvas.height, calib.HRectToImg, out, RENDER_SIZE);

    var ctx = el.calibPreview.getContext('2d');
    var tmp = ctx.createImageData(RENDER_SIZE, RENDER_SIZE);
    tmp.data.set(out);
    ctx.putImageData(tmp, 0, 0);

    Calibration.drawTemplate(ctx, RENDER_SIZE, {
      ratios: Scoring.RATIOS,
      color: 'rgba(80, 230, 255, .95)'
    });

    drawRawThumbnail(ctx, work.canvas);
    updatePreviewQuality(img.data, out);
  }

  /**
   * Luminance moyenne (0..255) d'une image RGBA, en échantillonnant 1 pixel sur 16.
   * Sert à repérer une capture noire ou une zone vide.
   */
  function meanLuma(data) {
    if (!data || data.length < 4) return 0;
    var sum = 0, n = 0;
    for (var i = 0; i + 3 < data.length; i += 64) {
      sum += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
      n++;
    }
    return n ? sum / n : 0;
  }

  /**
   * Incruste la vue brute (avec les 4 points) en haut à gauche de l'aperçu :
   * on distingue ainsi une capture noire d'un simple décalage des points.
   */
  function drawRawThumbnail(ctx, source) {
    var size = RENDER_SIZE;
    var tw = Math.round(size * 0.34);
    var th = Math.max(1, Math.round(tw * source.height / source.width));
    var pad = Math.round(size * 0.02);

    ctx.save();
    ctx.drawImage(source, pad, pad, tw, th);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, .75)';
    ctx.strokeRect(pad, pad, tw, th);

    var pts = state.calibration.points || [];
    if (pts.length >= 2) {
      ctx.beginPath();
      pts.forEach(function (p, i) {
        var x = pad + p.x * tw;
        var y = pad + p.y * th;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      if (pts.length === 4) ctx.closePath();
      ctx.strokeStyle = 'rgba(255, 196, 71, .95)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    pts.forEach(function (p, i) {
      var x = pad + p.x * tw;
      var y = pad + p.y * th;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(59, 130, 246, .95)';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 10px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), x, y + 1);
    });
    ctx.restore();
  }

  /**
   * Qualifie l'aperçu : capture noire, zone visée vide, ou correct.
   * Met à jour le bandeau et l'état du bouton Valider.
   */
  function updatePreviewQuality(raw, rect) {
    var c = state.calibration;
    if (!c || c.phase !== 'check') return;

    var rawLuma = meanLuma(raw);
    var rectLuma = meanLuma(rect);
    var verdict;
    if (rawLuma < 5) verdict = 'black';
    else if (rectLuma < 6) verdict = 'empty';
    else verdict = 'ok';

    if (c.verdict === verdict) return;
    c.verdict = verdict;
    c.rawLuma = Math.round(rawLuma);
    c.rectLuma = Math.round(rectLuma);
    renderCalibrationUI();
  }

  function validateCalibration() {
    var calib = state.calibration.pending;
    if (!calib || !calib.normalizedPoints) { toast('Calibration invalide', 'error'); return; }
    if (state.calibration.verdict !== 'ok') {
      toast('Aperçu inutilisable : recommencez la calibration.', 'error');
      return;
    }

    state.calibNorm = calib.normalizedPoints;
    state.calibAspect = (el.video.videoWidth || 1) / (el.video.videoHeight || 1);
    state.calib = calib;

    Calibration.save({
      size: RENDER_SIZE,
      normalizedPoints: state.calibNorm,
      aspect: state.calibAspect
    });

    // La référence dépend de la géométrie : elle devient obsolète.
    clearReference(false);

    state.calibration = { active: false, phase: 'idle', points: [] };
    el.calibBanner.hidden = true;
    el.calibPreviewWrap.hidden = true;
    el.calibOverlay.hidden = true;
    el.camBottom.hidden = false;
    drawCalibrationOverlay();
    updateCameraStatus();

    toast('Calibration enregistrée. Prenez une photo de référence.', 'ok');
  }

  function resetCalibration() {
    Calibration.clear();
    state.calibNorm = null;
    state.calib = null;
    state.calibAspect = 0;
    clearReference(false);
    updateCameraStatus();
    updateHomeStatus();
    toast('Calibration supprimée');
  }

  /* ----------------------------- Référence ----------------------------- */

  function referenceSignature() {
    if (!state.calibNorm) return '';
    var pts = state.calibNorm.map(function (p) {
      return p.x.toFixed(5) + ',' + p.y.toFixed(5);
    }).join(';');
    return pts + '|' + RENDER_SIZE;
  }

  function captureReference() {
    if (!Camera.isActive()) { toast('Démarrez la caméra d’abord', 'error'); return; }
    if (!state.calib) { toast('Calibrez la cible d’abord', 'error'); return; }
    if (state.turnDarts.length) { toast('Terminez ou videz le tour en cours d’abord', 'error'); return; }

    var rect = grabRectified();
    if (!rect) { toast('Capture impossible, réessayez', 'error'); return; }

    ensureWorkCanvas();
    // Canvas de référence : image redressée + encodage JPEG
    if (!work.refCanvas) {
      work.refCanvas = document.createElement('canvas');
      work.refCanvas.width = RENDER_SIZE;
      work.refCanvas.height = RENDER_SIZE;
    }
    var rctx = work.refCanvas.getContext('2d');
    var tmp = rctx.createImageData(RENDER_SIZE, RENDER_SIZE);
    tmp.data.set(work.boardImage.data);
    rctx.putImageData(tmp, 0, 0);

    var dataURL;
    try {
      dataURL = work.refCanvas.toDataURL('image/jpeg', 0.9);
    } catch (e) {
      toast('Impossible d’enregistrer la référence', 'error');
      return;
    }

    state.referenceDataURL = dataURL;
    state.referenceGray = rect.gray;
    state.referenceSignature = referenceSignature();

    var ok = writeJSON(KEYS.reference, {
      dataURL: dataURL,
      signature: state.referenceSignature,
      savedAt: new Date().toISOString()
    });

    if (!ok) toast('Référence enregistrée en mémoire (stockage plein)', 'error');
    else toast('Photo de référence enregistrée', 'ok');

    updateCameraStatus();
    updateHomeStatus();
    drawReference();
  }

  function clearReference(notify) {
    state.referenceGray = null;
    state.referenceDataURL = null;
    state.referenceSignature = null;
    removeKey(KEYS.reference);
    if (notify !== false) toast('Photo de référence supprimée');
  }

  function loadReference() {
    if (!state.calibNorm) return;
    var data = readJSON(KEYS.reference);
    if (!data || !data.dataURL) return;
    if (data.signature !== referenceSignature()) {
      removeKey(KEYS.reference);
      return;
    }
    var img = new Image();
    img.onload = function () {
      if (!work.refCanvas) {
        work.refCanvas = document.createElement('canvas');
        work.refCanvas.width = RENDER_SIZE;
        work.refCanvas.height = RENDER_SIZE;
      }
      var ctx = work.refCanvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, RENDER_SIZE, RENDER_SIZE);
      var dataImg = ctx.getImageData(0, 0, RENDER_SIZE, RENDER_SIZE);
      state.referenceGray = Detection.toGray(dataImg.data, RENDER_SIZE, RENDER_SIZE);
      state.referenceDataURL = data.dataURL;
      state.referenceSignature = data.signature;
      updateCameraStatus();
      updateHomeStatus();
    };
    img.src = data.dataURL;
  }

  /* ----------------------------- Détection ----------------------------- */

  /* OpenCV.js (~9 Mo) est chargé dans un Web Worker : l'interface ne gèle jamais.
   * Tant qu'il n'est pas prêt, le pipeline JavaScript pur est utilisé. */

  function getWorker() {
    if (state.worker) return state.worker;
    if (state.workerFailed) return null;
    try {
      state.worker = new Worker(OPENCV_WORKER);
      state.worker.onmessage = handleWorkerMessage;
      state.worker.onerror = function () {
        state.workerFailed = true;
        state.cvStatus = 'unavailable';
        state.worker = null;
      };
      return state.worker;
    } catch (e) {
      state.workerFailed = true;
      state.cvStatus = 'unavailable';
      return null;
    }
  }

  function handleWorkerMessage(event) {
    var data = event.data || {};
    if (data.type === 'ready') {
      state.cvStatus = data.ok ? 'ready' : 'unavailable';
      return;
    }
    if (data.type === 'result') {
      var callback = state.workerPending[data.id];
      if (callback) {
        delete state.workerPending[data.id];
        callback(data.result || null);
      }
    }
  }

  function ensureOpenCV() {
    if (!state.settings.useOpenCV) return;
    if (state.cvStatus === 'ready' || state.cvStatus === 'loading' || state.cvStatus === 'unavailable') return;
    var worker = getWorker();
    if (!worker) return;
    state.cvStatus = 'loading';
    try { worker.postMessage({ type: 'load' }); }
    catch (e) { state.cvStatus = 'unavailable'; }
  }

  function detectViaWorker(refGray, curGray, options) {
    var worker = state.worker;
    if (!worker || state.cvStatus !== 'ready') return Promise.resolve(null);

    var id = ++state.workerSeq;
    return new Promise(function (resolve) {
      var timer = setTimeout(function () {
        delete state.workerPending[id];
        resolve(null);
      }, 5000);

      state.workerPending[id] = function (result) {
        clearTimeout(timer);
        resolve(result);
      };

      try {
        worker.postMessage({
          type: 'detect',
          id: id,
          ref: refGray.slice(),
          cur: curGray.slice(),
          width: RENDER_SIZE,
          height: RENDER_SIZE,
          options: options
        });
      } catch (e) {
        clearTimeout(timer);
        delete state.workerPending[id];
        resolve(null);
      }
    });
  }

  function runDetection() {
    if (state.detecting) return;
    if (!Camera.isActive()) {
      toast('Activez la caméra pour la détection automatique');
      openCamera();
      return;
    }
    if (!state.calib) {
      toast('Calibrez la cible pour lancer la détection');
      showScreen('camera');
      return;
    }
    if (!state.referenceGray) {
      toast('Prenez la photo de référence (cible vide)');
      showScreen('camera');
      return;
    }

    var remaining = state.settings.dartsPerTurn - state.turnDarts.length;
    if (remaining <= 0) { toast('Le tour est complet : validez ou corrigez', 'error'); return; }

    state.detecting = true;
    el.btnDetect.disabled = true;
    el.btnDetect.textContent = 'Détection…';

    setTimeout(function () {
      var rect = grabRectified();
      if (!rect) {
        finishDetection();
        toast('Capture impossible', 'error');
        return;
      }

      var options = {
        threshold: Number(state.settings.sensitivity),
        maxDarts: remaining,
        center: { x: RENDER_SIZE / 2, y: RENDER_SIZE / 2 }
      };

      function fallback() {
        applyDetection(Detection.detect(
          state.referenceGray, rect.gray, RENDER_SIZE, RENDER_SIZE, options
        ));
      }

      if (state.cvStatus === 'ready') {
        detectViaWorker(state.referenceGray, rect.gray, options).then(function (result) {
          if (result) applyDetection(result);
          else fallback();
        });
      } else {
        fallback();
        ensureOpenCV(); // chargement pour les prochaines détections
      }
    }, 30);
  }

  function applyDetection(result) {
    if (!result) { finishDetection(); return; }

    var remaining = state.settings.dartsPerTurn - state.turnDarts.length;
    var found = (result.darts || []).slice(0, Math.max(0, remaining));

    if (!found.length) {
      toast('Aucune fléchette détectée. Ajustez la sensibilité ou ajoutez à la main.', 'error');
    } else {
      found.forEach(function (d) {
        var dart = Scoring.pointToScore(d.x, d.y, scoreOptions());
        dart.x = d.x;
        dart.y = d.y;
        dart.area = d.area;
        dart.source = result.backend === 'opencv' ? 'opencv' : 'auto';
        state.turnDarts.push(dart);
      });
      drawMarkers();
      renderGame();
      toast(found.length + ' fléchette' + (found.length > 1 ? 's' : '') +
        ' détectée' + (found.length > 1 ? 's' : ''), 'ok');
    }

    if (result.changedRatio > 0.32) {
      toast('La scène a beaucoup changé : vérifiez l’éclairage ou refaites la référence.', 'error');
    }

    finishDetection();
  }

  function finishDetection() {
    state.detecting = false;
    el.btnDetect.disabled = false;
    el.btnDetect.textContent = 'Lancer détection';
  }

  /* ----------------------------- Partie ----------------------------- */

  function currentEngine() { return state.game ? state.game.engine : null; }

  function startGame(config) {
    var engine = GAMES[config.mode];
    if (!engine) { toast('Mode inconnu', 'error'); return; }

    var options = {
      players: config.players,
      dartsPerTurn: state.settings.dartsPerTurn
    };
    if (config.mode === '501') {
      options.startScore = config.startScore;
      options.doubleOut = config.doubleOut;
    }
    if (config.mode === 'cricket') {
      options.variant = config.variant;
    }

    state.game = {
      engineId: config.mode,
      engine: engine,
      state: engine.create(options)
    };
    state.turnDarts = [];
    state.history = [];
    state.addMode = false;
    state.settings.mode = config.mode;
    state.settings.playerCount = config.players.length;
    state.settings.playerNames = config.players.map(function (p) {
      if (typeof p === 'string') return p;
      return (p && p.name) || '';
    });
    if (config.mode === 'cricket') state.settings.variant = config.variant;
    if (config.mode === '501') {
      state.settings.startScore = config.startScore;
      state.settings.doubleOut = config.doubleOut;
    }
    saveSettings();
    saveGame();

    showScreen('game');
    renderGame();
    ensureOpenCV();
  }

  function saveGame() {
    if (!state.game) { removeKey(KEYS.game); return; }
    writeJSON(KEYS.game, {
      engineId: state.game.engineId,
      state: state.game.state,
      turnDarts: state.turnDarts,
      savedAt: new Date().toISOString()
    });
  }

  function loadGame() {
    var data = readJSON(KEYS.game);
    if (!data || !data.engineId || !GAMES[data.engineId] || !data.state) return null;
    var engine = GAMES[data.engineId];
    if (!data.state.players || !Array.isArray(data.state.players)) return null;
    state.game = { engineId: data.engineId, engine: engine, state: data.state };
    state.turnDarts = Array.isArray(data.turnDarts) ? data.turnDarts : [];
    return state.game;
  }

  function validateTurn() {
    if (!state.game) return;
    if (state.game.state.winner !== null) { toast('La partie est terminée'); return; }
    if (!state.turnDarts.length) { toast('Aucune fléchette à valider', 'error'); return; }

    var previous = JSON.parse(JSON.stringify(state.game.state));
    var outcome = state.game.engine.applyTurn(state.game.state, state.turnDarts);

    state.history.push({ state: previous, turnDarts: JSON.parse(JSON.stringify(state.turnDarts)) });
    if (state.history.length > 30) state.history.shift();

    state.game.state = outcome.state;
    state.turnDarts = [];
    state.addMode = false;

    saveGame();
    renderGame();
    drawMarkers();

    if (outcome.state.winner !== null) {
      showWinner(outcome.state);
    } else if (outcome.result && outcome.result.bust) {
      toast('Dépassement : tour annulé');
    } else if (outcome.result && afterTurnMessage(outcome.result)) {
      toast(afterTurnMessage(outcome.result), 'ok');
    }
  }

  function afterTurnMessage(result) {
    if (!result) return '';
    if (result.total) return result.total + ' points';
    if (result.advances) return 'avance de ' + result.advances;
    if (result.hits && result.hits.length) {
      var pts = result.totalPoints || 0;
      if (pts) return pts + ' points marqués';
    }
    return '';
  }

  function undoLast() {
    if (state.turnDarts.length) {
      state.turnDarts.pop();
      state.addMode = false;
      saveGame();
      renderGame();
      drawMarkers();
      toast('Dernière fléchette retirée');
      return;
    }
    if (state.history.length) {
      var snap = state.history.pop();
      state.game.state = snap.state;
      state.turnDarts = snap.turnDarts || [];
      saveGame();
      renderGame();
      drawMarkers();
      toast('Tour précédent annulé');
      return;
    }
    toast('Rien à annuler');
  }

  function removeDart(index) {
    if (index < 0 || index >= state.turnDarts.length) return;
    state.turnDarts.splice(index, 1);
    saveGame();
    renderGame();
    drawMarkers();
  }

  function addDart(dart) {
    if (state.turnDarts.length >= state.settings.dartsPerTurn) {
      toast('Le tour est complet', 'error');
      return;
    }
    state.turnDarts.push(dart);
    saveGame();
    renderGame();
    drawMarkers();
  }

  function newGame() {
    showScreen('game');
    openSetup();
  }

  function showWinner(gameState) {
    var winnerIndex = gameState.winner;
    if (winnerIndex === null || winnerIndex === undefined) return;
    var player = gameState.players[winnerIndex];

    var body = create('div', 'help');
    body.innerHTML =
      '<p style="font-size:1.15rem;font-weight:800;text-align:center;margin-bottom:8px">' +
      escapeHtml(player.name) + ' remporte la partie !</p>' +
      '<p class="muted" style="text-align:center">' +
      escapeHtml(state.game.engine.label || state.game.engine.title) + '</p>';

    openModal({
      title: 'Partie terminée',
      body: body,
      buttons: [
        { label: 'Nouvelle partie', className: 'btn-primary', onClick: function () { openSetup(); } },
        { label: 'Fermer', className: '', close: true }
      ]
    });
  }

  /* ----------------------------- Rendu ----------------------------- */

  function renderGame() {
    if (!state.game) return;
    var engine = state.game.engine;
    var gs = state.game.state;

    var status = engine.getStatus(gs);
    el.gameTitle.textContent = engine.label || engine.title;
    el.gameSubtitle.textContent = status.text + (status.detail ? ' · ' + status.detail : '');

    renderScoreboard(gs);
    renderTurn(gs);
    drawMarkers();

    el.btnValidate.disabled = !state.turnDarts.length || gs.winner !== null;
    el.btnUndo.disabled = state.history.length === 0 && state.turnDarts.length === 0;
    el.btnAddDart.classList.toggle('btn-primary', state.addMode);
    el.btnDetect.disabled = state.detecting || gs.winner !== null || state.turnDarts.length >= state.settings.dartsPerTurn;
    el.boardBadge.hidden = !state.addMode;
    if (state.addMode) el.boardBadge.textContent = 'Touchez la cible pour placer la fléchette';
  }

  function renderScoreboard(gs) {
    var engine = state.game.engine;
    var rows = engine.getScoreboard(gs);
    var box = el.scoreboard;
    box.innerHTML = '';

    rows.forEach(function (row, index) {
      var div = create('div', 'score-row' +
        (row.isCurrent ? ' is-current' : '') +
        (row.isWinner ? ' is-winner' : ''));
      div.appendChild(create('div', 'score-name', row.name));

      if (state.game.engineId === 'cricket' && row.marks) {
        var marks = create('div', 'cricket-marks');
        row.marks.forEach(function (m) {
          var cell = create('div', 'cricket-mark' + (m.closed ? ' is-closed' : ''));
          cell.appendChild(create('span', 'm', m.symbol || '·'));
          cell.appendChild(create('span', '', m.label));
          marks.appendChild(cell);
        });
        div.appendChild(marks);
        div.appendChild(create('div', 'score-value', String(row.score)));
      } else if (state.game.engineId === 'atc') {
        div.appendChild(create('div', 'score-value', row.detail || ''));
      } else {
        if (row.detail) div.appendChild(create('div', 'mini-turn', row.detail));
        div.appendChild(create('div', 'score-value', String(row.score)));
      }

      if (row.isCurrent) {
        div.addEventListener('click', function () { /* rien : le joueur courant est déjà actif */ });
      }
      box.appendChild(div);
    });
  }

  function renderTurn(gs) {
    var panel = el.turnPanel;
    panel.innerHTML = '';

    var status = state.game.engine.getStatus(gs);
    var head = create('div', 'turn-head');
    head.appendChild(create('span', 'turn-who', state.game.state.winner !== null ? 'Partie terminée' : status.text));
    var hintText = state.turnDarts.length
      ? state.turnDarts.length + '/' + state.settings.dartsPerTurn + ' fléchette(s)'
      : 'Lancez puis détectez';
    head.appendChild(create('span', 'turn-hint', hintText));
    panel.appendChild(head);

    var row = create('div', 'darts-row');
    for (var i = 0; i < state.settings.dartsPerTurn; i++) {
      var dart = state.turnDarts[i];
      var chip = create('button', 'dart-chip' + (dart ? '' : ' is-empty'));
      chip.type = 'button';
      if (dart) {
        chip.appendChild(create('span', '', dart.label));
        chip.appendChild(create('span', 'dart-sub', dart.points + ' pts'));
        chip.addEventListener('click', (function (idx) {
          return function () {
            openScorePicker(
              'Corriger la fléchette ' + (idx + 1),
              state.turnDarts[idx],
              function (newDart) {
                state.turnDarts[idx] = newDart;
                saveGame();
                renderGame();
                drawMarkers();
              },
              function () {
                removeDart(idx);
                renderGame();
                drawMarkers();
              }
            );
          };
        })(i));
      } else {
        chip.appendChild(create('span', '', '+'));
        chip.appendChild(create('span', 'dart-sub', 'vide'));
        chip.addEventListener('click', function () {
          if (!state.game || state.game.state.winner !== null) return;
          openScorePicker('Ajouter une fléchette', null, function (newDart) {
            addDart(newDart);
          });
        });
      }
      row.appendChild(chip);
    }
    panel.appendChild(row);

    if (state.addMode) {
      panel.appendChild(create('p', 'turn-hint', 'Mode ajout : touchez la cible sur l’image.'));
    }
  }

  function drawMarkers() {
    if (!work.dartCtx) return;
    var ctx = work.dartCtx;
    ctx.clearRect(0, 0, RENDER_SIZE, RENDER_SIZE);

    state.turnDarts.forEach(function (dart, i) {
      if (typeof dart.x !== 'number' || typeof dart.y !== 'number') return;
      ctx.beginPath();
      ctx.arc(dart.x, dart.y, 17, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 196, 71, .92)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#1b1200';
      ctx.stroke();

      ctx.fillStyle = '#1b1200';
      ctx.font = 'bold 16px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), dart.x, dart.y + 1);
    });
  }

  /* ----------------------------- Interactions cible ----------------------------- */

  function canvasPointFromEvent(canvas, evt) {
    var rect = canvas.getBoundingClientRect();
    var size = RENDER_SIZE;
    var scale = Math.min(rect.width / size, rect.height / size);
    var dispW = size * scale;
    var dispH = size * scale;
    var left = rect.left + (rect.width - dispW) / 2;
    var top = rect.top + (rect.height - dispH) / 2;
    return {
      x: (evt.clientX - left) / scale,
      y: (evt.clientY - top) / scale,
      inside: evt.clientX >= left && evt.clientX <= left + dispW && evt.clientY >= top && evt.clientY <= top + dispH
    };
  }

  function handleBoardTap(evt) {
    if (!state.game) return;
    if (!state.calib) { toast('Calibrez la cible pour placer une fléchette', 'error'); return; }
    if (state.game.state.winner !== null) return;

    var pt = canvasPointFromEvent(el.dartLayer, evt);
    if (!pt.inside) return;

    if (!state.addMode) {
      if (state.turnDarts.length === 0) {
        toast('Appuyez sur « Ajouter » pour placer une fléchette');
      }
      return;
    }

    var dart = Scoring.pointToScore(pt.x, pt.y, scoreOptions());
    dart.x = pt.x;
    dart.y = pt.y;
    dart.source = 'manuel';
    addDart(dart);
  }

  /* ----------------------------- Sélecteur de score ----------------------------- */

  function openScorePicker(title, current, onPick, onDelete) {
    var wrap = create('div', 'score-grid');

    var head = create('div', 'score-grid-head');
    head.appendChild(create('span', '', 'N°'));
    ['Simple', 'Double', 'Triple'].forEach(function (t) { head.appendChild(create('span', '', t)); });
    wrap.appendChild(head);

    var zones = ['S', 'D', 'T'];
    for (let n = 1; n <= 20; n++) {
      var row = create('div', 'score-grid-row');
      row.appendChild(create('div', 'score-num', String(n)));
      zones.forEach(function (z) {
        var value = z === 'T' ? n * 3 : (z === 'D' ? n * 2 : n);
        var btn = create('button', 'score-cell', String(value));
        btn.type = 'button';
        btn.title = (z === 'T' ? 'Triple ' : z === 'D' ? 'Double ' : 'Simple ') + n;
        btn.addEventListener('click', function () {
          onPick(Scoring.makeDart(z, n));
          closeModal();
        });
        row.appendChild(btn);
      });
      wrap.appendChild(row);
    }

    var special = create('div', 'score-special');
    [['Petit bull (25)', 'SB', 25], ['Bull (50)', 'DB', 25], ['Hors cible (0)', 'OUT', 0]].forEach(function (item) {
      var b = create('button', 'btn', item[0]);
      b.type = 'button';
      b.addEventListener('click', function () {
        onPick(Scoring.makeDart(item[1], item[2]));
        closeModal();
      });
      special.appendChild(b);
    });
    wrap.appendChild(special);

    var buttons = [];
    if (onDelete) {
      buttons.push({
        label: 'Supprimer', className: 'btn-danger', close: false, onClick: function () {
          onDelete();
          closeModal();
        }
      });
    }
    buttons.push({ label: 'Annuler', className: '', close: true });

    openModal({
      title: title || 'Choisir le score',
      body: wrap,
      buttons: buttons
    });

    if (current) {
      // Rien à pré-sélectionner : la grille est directe.
    }
  }

  function openCorrection() {
    if (!state.game) return;
    var body = create('div', 'help');

    if (!state.turnDarts.length) {
      body.innerHTML = '<p class="muted">Aucune fléchette dans le tour en cours.</p>';
    } else {
      var list = create('div', 'players-list');
      state.turnDarts.forEach(function (dart, i) {
        var row = create('div', 'player-row');
        var label = create('div', 'input', (i + 1) + '. ' + Scoring.describe(dart));
        label.style.display = 'flex';
        label.style.alignItems = 'center';
        row.appendChild(label);

        var edit = create('button', 'btn btn-sm', 'Modifier');
        edit.type = 'button';
        edit.addEventListener('click', function () {
          closeModal();
          openScorePicker('Corriger la fléchette ' + (i + 1), dart, function (newDart) {
            state.turnDarts[i] = newDart;
            saveGame();
            renderGame();
            drawMarkers();
          });
        });
        row.appendChild(edit);

        var del = create('button', 'btn btn-sm btn-danger', '✕');
        del.type = 'button';
        del.addEventListener('click', function () {
          removeDart(i);
          closeModal();
          openCorrection();
        });
        row.appendChild(del);
        list.appendChild(row);
      });
      body.appendChild(list);
    }

    body.appendChild(create('p', 'hint', 'Astuce : touchez directement la cible avec « Ajouter » pour placer une fléchette.'));

    openModal({
      title: 'Corriger le tour',
      body: body,
      buttons: [
        { label: 'Vider le tour', className: 'btn-danger', onClick: function () {
          state.turnDarts = [];
          state.addMode = false;
          saveGame();
          renderGame();
          drawMarkers();
        } },
        { label: 'Fermer', className: 'btn-primary', close: true }
      ]
    });
  }

  /* ----------------------------- Configuration de partie ----------------------------- */

  /* ------------------ Nouvelle partie : assistant en étapes ------------------ */

  /** État partagé entre les étapes (survit à la fermeture des modales). */
  function setupState() {
    if (!window.__setupState) window.__setupState = {};
    return window.__setupState;
  }

  /** Étape 1 : choix du jeu. */
  function openStep1() {
    var st = setupState();
    var local = { mode: st.mode || state.settings.mode || 'cricket' };

    var body = create('div');
    body.appendChild(create('label', '', 'Jeu'));
    body.appendChild(segmented([
      { value: 'cricket', label: 'Cricket' },
      { value: '501', label: '501' },
      { value: 'atc', label: 'Around the clock' }
    ], local.mode, function (v) { local.mode = v; st.mode = local.mode; if (typeof el !== 'undefined' && el.modalTitle) el.modalTitle.textContent = local.mode === 'cricket' ? 'Nouvelle partie : Cricket' : local.mode === '501' ? 'Nouvelle partie : 501' : 'Nouvelle partie : Around the clock'; }));

    openModal({
      title: 'Nouvelle partie',
      body: body,
      buttons: [
        { label: 'Annuler', className: '', close: true },
        {
          label: 'Suivant',
          className: 'btn-primary',
          close: false,
          onClick: function () {
            st.mode = local.mode;
            if (local.mode === 'cricket' || local.mode === '501') openStep2();
            else openStep3();
          }
        }
      ]
    });
  }

  /** Étape 2 : variante (Cricket) ou options de score (501). */
  function openStep2() {
    var st = setupState();
    var local = {
      variant: st.variant || state.settings.variant || 'standard',
      startScore: st.startScore || state.settings.startScore || 501,
      doubleOut: st.doubleOut !== undefined ? st.doubleOut : state.settings.doubleOut !== false
    };

    var body = create('div');

    if (st.mode === '501') {
      body.appendChild(create('label', '', 'Score de départ'));
      body.appendChild(segmented([
        { value: 301, label: '301' },
        { value: 501, label: '501' },
        { value: 701, label: '701' }
      ], local.startScore, function (v) { local.startScore = Number(v); }));

      var row = create('label', 'check-row');
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.gap = '10px';
      row.style.marginTop = '12px';
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = local.doubleOut;
      cb.style.width = '22px';
      cb.style.height = '22px';
      cb.addEventListener('change', function () { local.doubleOut = cb.checked; });
      row.appendChild(cb);
      row.appendChild(create('span', '', 'Double-out obligatoire pour finir'));
      body.appendChild(row);
    } else {
      body.appendChild(create('label', '', 'Variante'));
      body.appendChild(segmented([
        { value: 'standard', label: 'Classique' },
        { value: 'cutthroat', label: 'Cut-throat' },
        { value: 'noscore', label: 'No Score' }
      ], local.variant, function (v) { local.variant = v; }));
    }

    openModal({
      title: st.mode === 'cricket' ? 'Nouvelle partie : Cricket - ' + st.variant : st.mode === '501' ? 'Nouvelle partie : 501 - options' : 'Nouvelle partie : Around the clock',
      body: body,
      buttons: [
        { label: 'Retour', className: '', close: false, onClick: function () { openStep1(); } },
        {
          label: 'Suivant',
          className: 'btn-primary',
          close: false,
          onClick: function () {
            st.variant = local.variant;
            st.startScore = local.startScore;
            st.doubleOut = local.doubleOut;
            openStep3();
          }
        }
      ]
    });
  }

  /** Étape 3 : nombre de joueurs. */
  function openStep3() {
    var st = setupState();
    var local = { count: Math.max(1, Math.min(8, st.count || state.settings.playerCount || 2)) };

    var body = create('div');
    body.appendChild(create('label', '', 'Nombre de joueurs'));
    body.appendChild(segmented([1, 2, 3, 4, 5, 6, 7, 8].map(function (n) {
      return { value: n, label: String(n) };
    }), local.count, function (v) { local.count = Number(v); }));

    openModal({
      title: 'Nouvelle partie : joueurs',
      body: body,
      buttons: [
        {
          label: 'Retour',
          className: '',
          close: false,
          onClick: function () {
            if (st.mode === 'cricket' || st.mode === '501') openStep2();
            else openStep1();
          }
        },
        {
          label: 'Suivant',
          className: 'btn-primary',
          close: false,
          onClick: function () {
            st.count = local.count;
            openStep4(local.count);
          }
        }
      ]
    });
  }

  /** Étape 4 : noms des joueurs, puis démarrage. */
  function openStep4(count) {
    var st = setupState();
    count = Math.max(1, Math.min(8, count || st.count || 2));

    var defaults = state.settings.playerNames || [];
    var names = (st.names || []).slice();
    while (names.length < 8) {
      names.push(defaults[names.length] || ('Joueur ' + (names.length + 1)));
    }

    var body = create('div');
    body.appendChild(create('label', '', 'Noms des joueurs'));

    var box = create('div', 'players-list');
    body.appendChild(box);

    var inputs = [];
    for (var i = 0; i < count; i++) {
      var row = create('div', 'player-row');
      var input = document.createElement('input');
      input.className = 'input';
      input.type = 'text';
      input.maxLength = 24;
      input.value = names[i] || ('Joueur ' + (i + 1));
      input.placeholder = 'Joueur ' + (i + 1);
      input.setAttribute('aria-label', 'Nom du joueur ' + (i + 1));
      row.appendChild(input);
      box.appendChild(row);
      inputs.push(input);
    }

    openModal({
      title: 'Nouvelle partie : noms',
      body: body,
      buttons: [
        { label: 'Retour', className: '', close: false, onClick: function () { openStep3(); } },
        {
          label: 'Commencer',
          className: 'btn-primary',
          close: false,
          onClick: function () {
            var players = [];
            for (var i = 0; i < count; i++) {
              var v = (inputs[i].value || '').trim();
              players.push(v || ('Joueur ' + (i + 1)));
            }
            st.names = players.slice();
            st.count = count;

            var padded = players.slice();
            while (padded.length < 8) padded.push('Joueur ' + (padded.length + 1));
            state.settings.playerNames = padded;

            closeModal();
            startGame({
              mode: st.mode,
              variant: st.variant,
              startScore: st.startScore,
              doubleOut: st.doubleOut,
              players: players
            });
          }
        }
      ]
    });
  }

  /** Point d'entrée : démarre l'assistant de nouvelle partie. */
  function openSetup() {
    window.__setupState = {};
    openStep1();
  }

  /** Ancienne fenêtre unique, conservée mais plus utilisée. */
  function openSetupLegacy() {
    var body = create('div');
    var local = {
      mode: state.settings.mode || 'cricket',
      variant: state.settings.variant || 'standard',
      startScore: state.settings.startScore || 501,
      doubleOut: state.settings.doubleOut !== false,
      count: Math.max(1, Math.min(8, state.settings.playerCount || 2)),
      names: (state.settings.playerNames || []).slice()
    };

    while (local.names.length < 8) local.names.push('Joueur ' + (local.names.length + 1));

    // Mode
    var modeField = create('div', 'field');
    modeField.appendChild(create('label', '', 'Mode de jeu'));
    modeField.appendChild(segmented([
      { value: 'cricket', label: 'Cricket' },
      { value: '501', label: '501' },
      { value: 'atc', label: 'Around the clock' }
    ], local.mode, function (v) { local.mode = v; refreshOptions(); }));
    body.appendChild(modeField);

    // Options spécifiques
    var optionsField = create('div', 'field');
    body.appendChild(optionsField);

    function refreshOptions() {
      optionsField.innerHTML = '';

      if (local.mode === 'cricket') {
        optionsField.appendChild(create('label', '', 'Variante'));
        optionsField.appendChild(segmented([
          { value: 'standard', label: 'Classique' },
          { value: 'cutthroat', label: 'Cut-throat' },
          { value: 'noscore', label: 'No Score' }
        ], local.variant, function (v) { local.variant = v; }));
        optionsField.appendChild(create('p', 'hint', 'Numéros 15 à 20 et bull. Trois marques pour fermer.'));
      } else if (local.mode === '501') {
        optionsField.appendChild(create('label', '', 'Score de départ'));
        optionsField.appendChild(segmented([
          { value: 301, label: '301' },
          { value: 501, label: '501' },
          { value: 701, label: '701' }
        ], local.startScore, function (v) { local.startScore = Number(v); }));

        var toggle = create('label', 'check-row');
        toggle.style.display = 'flex';
        toggle.style.alignItems = 'center';
        toggle.style.gap = '10px';
        toggle.style.marginTop = '10px';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = local.doubleOut;
        cb.style.width = '22px';
        cb.style.height = '22px';
        cb.addEventListener('change', function () { local.doubleOut = cb.checked; });
        toggle.appendChild(cb);
        toggle.appendChild(create('span', '', 'Double-out obligatoire pour finir'));
        optionsField.appendChild(toggle);
        optionsField.appendChild(create('p', 'hint', 'Dépassement ou arrivée à 1 : le tour est annulé.'));
      } else {
        optionsField.appendChild(create('p', 'hint', 'Atteignez 1, 2, 3… 20 puis le bull, dans l’ordre. Toute zone compte.'));
      }
    }

    // Joueurs
    var playersField = create('div', 'field');
    playersField.appendChild(create('label', '', 'Nombre de joueurs'));
    playersField.appendChild(segmented([1, 2, 3, 4, 5, 6, 7, 8].map(function (n) {
      return { value: n, label: String(n) };
    }), local.count, function (v) {
      local.count = Number(v);
      renderPlayers();
    }));

    var playersBox = create('div', 'players-list');
    playersField.appendChild(playersBox);
    body.appendChild(playersField);

    function renderPlayers() {
      playersBox.innerHTML = '';
      for (var i = 0; i < local.count; i++) {
        var row = create('div', 'player-row');
        var input = document.createElement('input');
        input.className = 'input';
        input.type = 'text';
        input.maxLength = 24;
        input.value = local.names[i] || ('Joueur ' + (i + 1));
        input.placeholder = 'Joueur ' + (i + 1);
        input.setAttribute('aria-label', 'Nom du joueur ' + (i + 1));
        (function (idx, inp) {
          inp.addEventListener('input', function () { local.names[idx] = inp.value; });
          inp.addEventListener('blur', function () {
            if (!inp.value.trim()) {
              inp.value = 'Joueur ' + (idx + 1);
              local.names[idx] = inp.value;
            }
          });
        })(i, input);
        row.appendChild(input);
        playersBox.appendChild(row);
      }
    }

    refreshOptions();
    renderPlayers();

    openModal({
      title: 'Nouvelle partie',
      body: body,
      buttons: [
        { label: 'Annuler', className: '', close: true },
        {
          label: 'Commencer',
          className: 'btn-primary',
          onClick: function () {
            var names = [];
            for (var i = 0; i < local.count; i++) {
              var n = (local.names[i] || '').trim();
              names.push(n || ('Joueur ' + (i + 1)));
            }
            state.settings.playerCount = local.count;
            state.settings.playerNames = local.names.map(function (n) { return (n || '').trim(); });
            while (state.settings.playerNames.length < 8) state.settings.playerNames.push('Joueur ' + (state.settings.playerNames.length + 1));
            startGame({
              mode: local.mode,
              variant: local.variant,
              startScore: local.startScore,
              doubleOut: local.doubleOut,
              players: names
            });
          }
        }
      ]
    });
  }

  function segmented(options, value, onChange) {
    var box = create('div', 'seg');
    var buttons = [];
    options.forEach(function (opt) {
      var b = create('button', '', opt.label);
      b.type = 'button';
      if (String(opt.value) === String(value)) b.classList.add('is-active');
      b.addEventListener('click', function () {
        buttons.forEach(function (x) { x.classList.remove('is-active'); });
        b.classList.add('is-active');
        onChange(opt.value);
      });
      buttons.push(b);
      box.appendChild(b);
    });
    return box;
  }

  /* ----------------------------- Réglages ----------------------------- */

  function openSettings() {
    var s = state.settings;
    var body = create('div');
    var local = {
      radiusScale: s.radiusScale,
      offsetX: s.offsetX,
      offsetY: s.offsetY,
      sensitivity: s.sensitivity,
      useOpenCV: s.useOpenCV,
      dartsPerTurn: s.dartsPerTurn
    };

    body.appendChild(sliderField('Échelle des rayons', 'radiusScale', 0.85, 1.15, 0.01,
      local.radiusScale, function (v) { local.radiusScale = v; }, function (v) { return Math.round(v * 100) + ' %'; }));

    body.appendChild(sliderField('Décalage horizontal du centre', 'offsetX', -40, 40, 1,
      local.offsetX, function (v) { local.offsetX = v; }, function (v) { return v + ' px'; }));

    body.appendChild(sliderField('Décalage vertical du centre', 'offsetY', -40, 40, 1,
      local.offsetY, function (v) { local.offsetY = v; }, function (v) { return v + ' px'; }));

    body.appendChild(sliderField('Sensibilité de détection', 'sensitivity', 10, 80, 1,
      local.sensitivity, function (v) { local.sensitivity = v; }, function (v) { return v; }));

    body.appendChild(sliderField('Fléchettes par tour', 'dartsPerTurn', 1, 6, 1,
      local.dartsPerTurn, function (v) { local.dartsPerTurn = v; }, function (v) { return v; }));

    var cvRow = create('label', 'check-row');
    cvRow.style.display = 'flex';
    cvRow.style.alignItems = 'center';
    cvRow.style.gap = '10px';
    cvRow.style.margin = '4px 0 14px';
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = local.useOpenCV;
    cb.style.width = '22px';
    cb.style.height = '22px';
    cb.addEventListener('change', function () { local.useOpenCV = cb.checked; });
    cvRow.appendChild(cb);
    cvRow.appendChild(create('span', '', 'Utiliser OpenCV.js si disponible'));
    body.appendChild(cvRow);

    body.appendChild(create('p', 'hint',
      'Les réglages de rayons et de centre s’appliquent aux fléchettes détectées. ' +
      'Une calibration décalée se corrige d’abord en refaisant la calibration.'));

    var sep = create('div');
    sep.style.borderTop = '1px solid var(--line)';
    sep.style.margin = '14px 0';
    body.appendChild(sep);

    var reset = create('button', 'btn btn-block', 'Réinitialiser la calibration');
    reset.type = 'button';
    reset.style.marginBottom = '8px';
    reset.addEventListener('click', function () {
      resetCalibration();
      closeModal();
    });
    body.appendChild(reset);

    var resetRef = create('button', 'btn btn-block', 'Supprimer la photo de référence');
    resetRef.type = 'button';
    resetRef.style.marginBottom = '8px';
    resetRef.addEventListener('click', function () {
      clearReference();
      closeModal();
    });
    body.appendChild(resetRef);

    var wipe = create('button', 'btn btn-block btn-danger', 'Effacer toutes les données');
    wipe.type = 'button';
    wipe.addEventListener('click', function () {
      clearAllData();
      closeModal();
    });
    body.appendChild(wipe);

    openModal({
      title: 'Réglages',
      body: body,
      buttons: [
        { label: 'Annuler', className: '', close: true },
        {
          label: 'Enregistrer',
          className: 'btn-primary',
          onClick: function () {
            state.settings.radiusScale = local.radiusScale;
            state.settings.offsetX = local.offsetX;
            state.settings.offsetY = local.offsetY;
            state.settings.sensitivity = local.sensitivity;
            state.settings.useOpenCV = local.useOpenCV;
            state.settings.dartsPerTurn = local.dartsPerTurn;
            saveSettings();
            rescoreTurnDarts();
            renderGame();
            drawMarkers();
            toast('Réglages enregistrés', 'ok');
          }
        }
      ]
    });
  }

  function sliderField(label, id, min, max, step, value, onChange, format) {
    var field = create('div', 'field');
    var head = create('div');
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    head.style.alignItems = 'baseline';
    head.appendChild(create('label', '', label));

    var out = create('span', 'muted');
    out.style.fontSize = '.82rem';
    out.textContent = format(value);
    head.appendChild(out);
    field.appendChild(head);

    var input = document.createElement('input');
    input.type = 'range';
    input.min = min;
    input.max = max;
    input.step = step;
    input.value = value;
    input.id = 'setting-' + id;
    input.style.width = '100%';
    input.style.height = '36px';
    input.addEventListener('input', function () {
      var v = step < 1 ? parseFloat(input.value) : parseInt(input.value, 10);
      out.textContent = format(v);
      onChange(v);
    });
    field.appendChild(input);
    return field;
  }

  function rescoreTurnDarts() {
    state.turnDarts = state.turnDarts.map(function (dart) {
      if (typeof dart.x === 'number' && typeof dart.y === 'number') {
        var nd = Scoring.pointToScore(dart.x, dart.y, scoreOptions());
        nd.x = dart.x;
        nd.y = dart.y;
        nd.source = dart.source;
        return nd;
      }
      return dart;
    });
  }

  function clearAllData() {
    [KEYS.settings, KEYS.reference, KEYS.game, Calibration.STORAGE_KEY].forEach(removeKey);
    state.calibNorm = null;
    state.calib = null;
    state.referenceGray = null;
    state.referenceDataURL = null;
    state.game = null;
    state.turnDarts = [];
    state.history = [];
    state.settings = Object.assign({}, DEFAULT_SETTINGS);
    updateHomeStatus();
    updateCameraStatus();
    toast('Toutes les données ont été effacées');
  }

  /* ----------------------------- Aide ----------------------------- */

  function openHelp() {
    var body = create('div', 'help');
    body.innerHTML = [
      '<h3>1. Installer</h3>',
      '<p>Safari → Partager → « Sur l’écran d’accueil ». La caméra exige HTTPS et une action : appuyez sur « Démarrer ».</p>',
      '<h3>2. Monter l’iPhone</h3>',
      '<p>Paysage, fixe, à environ 70 cm du centre de la cible, incliné de 10 à 15° vers le bas. Éclairage constant.</p>',
      '<h3>3. Calibrer</h3>',
      '<p>Touchez le haut, le bas, la gauche puis la droite du <b>double extérieur</b>. Vérifiez que le gabarit coïncide, puis validez.</p>',
      '<h3>4. Référence</h3>',
      '<p>Cible vide, appuyez sur « Photo de référence ». Ne la refaites que si la lumière ou le téléphone change.</p>',
      '<h3>5. Jouer</h3>',
      '<p>Lancez vos fléchettes puis « Lancer détection ». Corrigez si besoin, puis « Valider le tour ».</p>',
      '<h3>Raccourcis</h3>',
      '<ul>',
      '<li><b>Annuler</b> : retire la dernière fléchette, ou annule le tour précédent.</li>',
      '<li><b>Corriger</b> : modifie ou supprime une fléchette du tour.</li>',
      '<li><b>Ajouter</b> : touchez ensuite la cible pour placer une fléchette à la main.</li>',
      '</ul>',
      '<h3>Confidentialité</h3>',
      '<p>Tout reste sur l’iPhone : aucune image n’est envoyée. Les réglages et la calibration sont dans le stockage local du navigateur.</p>',
      '<h3>Dépannage</h3>',
      '<ul>',
      '<li>Pas de détection : vérifiez l’éclairage, refaites la référence, baissez la sensibilité.</li>',
      '<li>Score décalé : refaites la calibration ou ajustez l’échelle des rayons dans les réglages.</li>',
      '<li>Caméra refusée : Réglages → Safari → Caméra.</li>',
      '</ul>'
    ].join('');

    openModal({
      title: 'Aide',
      body: body,
      buttons: [{ label: 'Fermer', className: 'btn-primary', close: true }]
    });
  }

  /* ----------------------------- Menu de partie ----------------------------- */

  function openGameMenu() {
    var body = create('div');
    body.style.display = 'flex';
    body.style.flexDirection = 'column';
    body.style.gap = '8px';

    var actions = [
      ['Caméra & calibration', function () {
        closeModal();
        showScreen('camera');
        if (Camera.isActive()) {
          updateCameraStatus();
          startLiveLoop();
        } else {
          openCamera();
        }
      }],
      ['Réglages', function () { closeModal(); openSettings(); }],
      ['Nouvelle partie', function () { closeModal(); openSetup(); }],
      ['Aide', function () { closeModal(); openHelp(); }],
      ['Retour à l’accueil', function () {
        closeModal();
        closeCamera();
        showScreen('home');
      }]
    ];

    actions.forEach(function (a) {
      var b = create('button', 'btn btn-block', a[0]);
      b.type = 'button';
      b.addEventListener('click', a[1]);
      body.appendChild(b);
    });

    openModal({ title: 'Menu', body: body, buttons: [{ label: 'Fermer', close: true }] });
  }

  /* ----------------------------- Statut accueil ----------------------------- */

  function updateHomeStatus() {
    var box = el.homeStatus;
    if (!box) return;
    box.innerHTML = '';

    function pill(label, ok, text) {
      var div = create('div', 'status-pill');
      var left = create('span');
      var dot = create('span', 'dot' + (ok ? ' ok' : ''));
      left.appendChild(dot);
      left.appendChild(document.createTextNode(' ' + label));
      div.appendChild(left);
      div.appendChild(create('b', '', text));
      box.appendChild(div);
    }

    pill('Calibration', !!state.calibNorm, state.calibNorm ? 'enregistrée' : 'à faire');
    pill('Photo de référence', !!state.referenceGray, state.referenceGray ? 'prête' : 'à faire');

    if (state.game) {
      pill('Partie en cours', true, state.game.engine.label || state.game.engine.title);
      el.btnResume.hidden = false;
    } else {
      el.btnResume.hidden = true;
    }
  }

  /* ----------------------------- Initialisation ----------------------------- */

  function cacheElements() {
    var ids = [
      'video', 'calib-overlay', 'calib-preview-wrap', 'calib-preview', 'cam-busy', 'cam-busy-text',
      'cam-error', 'cam-error-text', 'cam-status', 'calib-banner', 'calib-text', 'calib-actions',
      'cam-bottom', 'modal', 'modal-backdrop', 'modal-title', 'modal-body', 'modal-foot', 'modal-close',
      'toast', 'home-status', 'board-canvas', 'dart-layer', 'board-placeholder', 'board-badge',
      'scoreboard', 'turn-panel', 'game-title', 'game-subtitle', 'btn-validate', 'btn-undo',
      'btn-correct', 'btn-add-dart', 'btn-detect', 'btn-resume', 'btn-start', 'home-status'
    ];
    ids.forEach(function (id) {
      el[id.replace(/-([a-z])/g, function (m, c) { return c.toUpperCase(); })] = $(id);
    });
    el.viewCamera = $('view-camera');
    el.viewGame = $('view-game');
    el.viewHome = $('view-home');
  }

  function bindEvents() {
    el.btnStart.addEventListener('click', function () {
      el.btnStart.blur();
      openCamera();
    });

    if (el.btnResume) {
      el.btnResume.addEventListener('click', function () {
        if (!state.game) return;
        showScreen('game');
        renderGame();
        drawMarkers();
        if (!Camera.isActive()) startLiveLoop();
      });
    }

    $('btn-home-settings').addEventListener('click', openSettings);
    $('btn-home-help').addEventListener('click', openHelp);
    $('btn-home-newgame').addEventListener('click', openSetup);

    $('btn-cam-back').addEventListener('click', function () {
      closeCamera();
      showScreen(state.game ? 'game' : 'home');
      if (state.game) { renderGame(); drawMarkers(); }
      else updateHomeStatus();
    });

    $('btn-cam-cancel').addEventListener('click', function () {
      closeCamera();
      setBusy(false);
      hideCamError();
      showScreen(state.game ? 'game' : 'home');
      if (state.game) { renderGame(); drawMarkers(); }
      else updateHomeStatus();
      toast('Démarrage de la caméra annulé');
    });

    $('btn-cam-settings').addEventListener('click', openSettings);
    $('btn-calibrate').addEventListener('click', startCalibration);
    $('btn-reference').addEventListener('click', captureReference);

    var newGameBtn = $('btn-cam-newgame');
    newGameBtn.addEventListener('click', function () {
      if (state.game) {
        showScreen('game');
        renderGame();
        drawMarkers();
        startLiveLoop();
      } else {
        openSetup();
      }
    });

    $('btn-cam-retry').addEventListener('click', openCamera);
    $('btn-cam-offline').addEventListener('click', function () {
      hideCamError();
      if (state.game) {
        showScreen('game');
        renderGame();
        drawMarkers();
      } else {
        openSetup();
      }
    });
    $('btn-cam-error-back').addEventListener('click', function () {
      hideCamError();
      closeCamera();
      showScreen(state.game ? 'game' : 'home');
      if (state.game) { renderGame(); drawMarkers(); }
      else updateHomeStatus();
    });

    el.calibOverlay.addEventListener('pointerdown', function (evt) {
      evt.preventDefault();
      handleCalibrationTap(evt);
    });

    el.btnValidate.addEventListener('click', validateTurn);
    el.btnUndo.addEventListener('click', undoLast);
    el.btnCorrect.addEventListener('click', openCorrection);
    el.btnNewGame = $('btn-newgame');
    el.btnNewGame.addEventListener('click', function () {
      if (state.game && state.game.state.winner === null) {
        openModal({
          title: 'Nouvelle partie',
          body: '<p>Abandonner la partie en cours et en démarrer une nouvelle ?</p>',
          buttons: [
            { label: 'Annuler', close: true },
            { label: 'Continuer', className: 'btn-primary', onClick: openSetup }
          ]
        });
      } else {
        openSetup();
      }
    });

    el.btnDetect.addEventListener('click', runDetection);

    el.btnAddDart.addEventListener('click', function () {
      if (!state.game) { openSetup(); return; }
      if (state.game.state.winner !== null) return;
      if (state.turnDarts.length >= state.settings.dartsPerTurn) {
        toast('Le tour est complet', 'error');
        return;
      }
      // Sans calibration (ou sans caméra), la saisie se fait par la grille de scores.
      if (!state.calib) {
        openScorePicker('Ajouter une fléchette', null, function (dart) {
          addDart(dart);
        });
        return;
      }
      state.addMode = !state.addMode;
      if (state.addMode) {
        closeModal();
        renderGame();
        toast('Touchez la cible pour placer la fléchette');
      } else {
        renderGame();
      }
    });

    el.dartLayer.addEventListener('pointerdown', function (evt) {
      evt.preventDefault();
      handleBoardTap(evt);
    });

    $('btn-game-menu').addEventListener('click', openGameMenu);
    $('btn-game-settings').addEventListener('click', openSettings);

    el.modalClose.addEventListener('click', closeModal);
    el.modalBackdrop.addEventListener('click', closeModal);

    window.addEventListener('resize', function () {
      if (state.calibration.active && state.calibration.phase === 'capture') resizeCalibrationOverlay();
      drawMarkers();
    });

    window.addEventListener('orientationchange', function () {
      setTimeout(function () {
        if (state.calibration.active && state.calibration.phase === 'capture') resizeCalibrationOverlay();
        checkAspect();
      }, 350);
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && Camera.isActive() && el.video.paused) {
        el.video.play().catch(function () { /* ignore */ });
      }
    });

    window.addEventListener('error', function (evt) {
      if (evt && evt.message) console.error('[autoscoring]', evt.message);
    });
  }

  function checkAspect() {
    if (!state.calibAspect || !Camera.isActive()) return;
    var current = (el.video.videoWidth || 1) / (el.video.videoHeight || 1);
    var previous = state.calibAspect;
    if (Math.abs(current - previous) / previous > 0.08) {
      toast('L’orientation a changé : refaites la calibration.', 'error');
      state.calib = null;
      updateCameraStatus();
    }
  }

  function loadCalibrationFromStorage() {
    var data = Calibration.load();
    if (!data) return;
    state.calibNorm = data.normalizedPoints;
    state.calibAspect = data.aspect || 0;
  }

  function init() {
    cacheElements();
    ensureWorkCanvas();
    loadSettings();
    loadCalibrationFromStorage();
    loadGame();
    bindEvents();
    updateHomeStatus();
    updateCameraStatus();
    loadReference();

    // Reprise d'une partie en cours : mémorisée mais pas ouverte automatiquement.
    if (state.game) {
      el.btnResume.hidden = false;
    }

    // Enregistrement du service worker (PWA hors-ligne).
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(function () { /* ignore */ });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Exposé pour le débogage et les tests manuels.
  window.Autoscoring = {
    state: state,
    renderGame: renderGame,
    startGame: startGame,
    runDetection: runDetection,
    showScreen: showScreen
  };
})();
