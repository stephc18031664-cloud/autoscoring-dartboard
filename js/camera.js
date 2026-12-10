/* ============================================================
 * Autoscoring — camera.js
 * Accès au flux vidéo arrière et capture d'images.
 * ============================================================ */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Camera = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var current = {
    stream: null,
    video: null,
    active: false,
    width: 0,
    height: 0
  };

  var ERROR_MESSAGES = {
    NotAllowedError: "L'accès à la caméra a été refusé. Ouvrez Réglages → Safari → Caméra, autorisez l'accès, puis rechargez la page.",
    PermissionDeniedError: "L'accès à la caméra a été refusé. Autorisez la caméra dans les réglages de Safari.",
    NotFoundError: "Aucune caméra n'a été trouvée sur cet appareil.",
    DevicesNotFoundError: "Aucune caméra n'a été trouvée sur cet appareil.",
    NotReadableError: "La caméra est déjà utilisée par une autre application. Fermez-la puis réessayez.",
    TrackStartError: "La caméra n'a pas pu démarrer. Fermez les autres applications qui l'utilisent.",
    OverconstrainedError: "La caméra ne prend pas en charge la résolution demandée.",
    ConstraintNotSatisfiedError: "La caméra ne prend pas en charge les contraintes demandées.",
    SecurityError: "La caméra nécessite une page sécurisée (HTTPS). Ouvrez le site via GitHub Pages.",
    AbortError: "Le démarrage de la caméra a été interrompu.",
    TimeoutError: "La caméra ne répond pas. Autorisez l'accès dans la fenêtre proposée par Safari, puis touchez Réessayer."
  };

  function withTimeout(promise, ms, name, message) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        var err = new Error(message);
        err.name = name;
        reject(err);
      }, ms);
      promise.then(function (value) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(value);
      }, function (error) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  function describeError(err) {
    if (!err) return 'Erreur inconnue.';
    if (!window.isSecureContext) {
      return "La caméra nécessite HTTPS. Ouvrez l'application via l'adresse GitHub Pages (https://…).";
    }
    var name = err.name || '';
    if (ERROR_MESSAGES[name]) return ERROR_MESSAGES[name];
    if (err.message && /permission|denied/i.test(err.message)) {
      return ERROR_MESSAGES.NotAllowedError;
    }
    return "Impossible de démarrer la caméra" + (err.message ? ' : ' + err.message : '.');
  }

  /**
   * Démarre la caméra arrière. À appeler impérativement depuis un clic
   * (Safari iOS exige une action utilisateur).
   * @param {HTMLVideoElement} video
   * @returns {Promise<{width:number,height:number}>}
   */
  function start(video) {
    if (!video) return Promise.reject(new Error('Élément vidéo absent.'));

    stop();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject(new Error(
        "Ce navigateur ne permet pas l'accès à la caméra. Utilisez Safari sur iPhone."
      ));
    }

    var constraints = {
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      }
    };

    return withTimeout(
      navigator.mediaDevices.getUserMedia(constraints),
      25000,
      'TimeoutError',
      "La caméra ne répond pas."
    )
      .catch(function (err) {
        if (err && (err.name === 'OverconstrainedError' || err.name === 'ConstraintNotSatisfiedError')) {
          return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment' } });
        }
        throw err;
      })
      .then(function (stream) {
        current.stream = stream;
        current.video = video;
        current.active = true;

        video.setAttribute('playsinline', '');
        video.setAttribute('autoplay', '');
        video.muted = true;
        video.srcObject = stream;

        return video.play().catch(function () {
          // Sur iOS, play() peut échouer si l'élément n'est pas encore prêt ;
          // le flux reste attaché et démarre dès que possible.
          return null;
        });
      })
      .then(function () {
        return waitForDimensions(video).then(function () {
          current.width = video.videoWidth;
          current.height = video.videoHeight;
          return { width: current.width, height: current.height };
        });
      })
      .catch(function (err) {
        stop();
        var e = new Error(describeError(err));
        e.original = err;
        throw e;
      });
  }

  function waitForDimensions(video) {
    if (video.videoWidth > 0) return Promise.resolve();
    return new Promise(function (resolve) {
      var tries = 0;
      var timer = setInterval(function () {
        tries++;
        if (video.videoWidth > 0 || tries > 60) {
          clearInterval(timer);
          resolve();
        }
      }, 100);
    });
  }

  function stop() {
    if (current.stream) {
      try {
        current.stream.getTracks().forEach(function (t) { t.stop(); });
      } catch (e) { /* ignore */ }
    }
    if (current.video) {
      try { current.video.srcObject = null; } catch (e2) { /* ignore */ }
    }
    current.stream = null;
    current.video = null;
    current.active = false;
    current.width = 0;
    current.height = 0;
  }

  function isActive() { return current.active; }
  function getStream() { return current.stream; }
  function getSize() { return { width: current.width, height: current.height }; }

  /**
   * Copie l'image courante de la vidéo dans un canvas.
   * @param {HTMLVideoElement} video
   * @param {HTMLCanvasElement} canvas
   * @param {number} [maxWidth] largeur maximale (redimensionnement)
   * @returns {boolean}
   */
  function grab(video, canvas, maxWidth) {
    if (!video || !canvas || !video.videoWidth) return false;

    var vw = video.videoWidth;
    var vh = video.videoHeight;
    var scale = maxWidth && vw > maxWidth ? maxWidth / vw : 1;
    var w = Math.round(vw * scale);
    var h = Math.round(vh * scale);

    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, w, h);
    return true;
  }

  return {
    start: start,
    stop: stop,
    isActive: isActive,
    getStream: getStream,
    getSize: getSize,
    grab: grab,
    describeError: describeError
  };
});
