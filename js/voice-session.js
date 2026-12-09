/* ============================================================
 * Autoscoring Vocale — voice-session.js
 * Enveloppe la reconnaissance vocale du navigateur
 * (webkitSpeechRecognition sur Safari) et la synthèse vocale.
 *
 * Aucun envoi vers un serveur de notre côté : sur iPhone, le
 * navigateur transmet lui-même l'audio à Apple pour transcrire.
 * ============================================================ */
(function (root) {
  'use strict';

  var SR = root.SpeechRecognition || root.webkitSpeechRecognition || null;

  function isSupported() { return !!SR; }
  function hasSpeech() { return !!(root.speechSynthesis && root.SpeechSynthesisUtterance); }

  /* Messages lisibles pour les erreurs de reconnaissance. */
  var ERRORS = {
    'not-allowed': 'Micro refusé. Autorisez le micro dans Réglages → Safari.',
    'service-not-allowed': 'Reconnaissance vocale bloquée par le navigateur.',
    'audio-capture': 'Aucun micro détecté.',
    'network': 'Pas de connexion : la reconnaissance vocale en a besoin.',
    'no-speech': 'Je n’ai rien entendu.',
    'aborted': 'Écoute interrompue.',
    'language-not-supported': 'Langue non disponible sur cet appareil.'
  };

  function messageFor(code) {
    return ERRORS[code] || ('Erreur de reconnaissance : ' + code);
  }

  /**
   * Crée une session d'écoute.
   * @param {object} opts
   *   - lang (défaut 'fr-FR')
   *   - onFinal(text), onInterim(text), onError(code), onStart(), onEnd()
   */
  function create(opts) {
    opts = opts || {};
    var lang = opts.lang || 'fr-FR';
    var rec = null;
    var listening = false;
    var stopping = false;
    var muted = false;

    function build() {
      var r = new SR();
      r.lang = lang;
      r.continuous = true;
      r.interimResults = true;
      r.maxAlternatives = 1;

      r.onstart = function () {
        listening = true;
        if (opts.onStart) opts.onStart();
      };

      r.onresult = function (event) {
        if (muted) return;
        var finalText = '';
        var interim = '';
        for (var i = event.resultIndex; i < event.results.length; i++) {
          var res = event.results[i];
          if (res.isFinal) finalText += res[0].transcript;
          else interim += res[0].transcript;
        }
        if (interim && opts.onInterim) opts.onInterim(interim.trim());
        if (finalText && opts.onFinal) opts.onFinal(finalText.trim());
      };

      r.onerror = function (event) {
        /* « aborted » est provoqué par nos propres arrêts : ce n'est pas une panne. */
        if (event && event.error === 'aborted') return;
        if (opts.onError) opts.onError(event && event.error, messageFor(event && event.error));
      };

      r.onend = function () {
        listening = false;
        if (opts.onEnd) opts.onEnd();
      };

      return r;
    }

    function start() {
      if (!SR) {
        if (opts.onError) opts.onError('unsupported', 'Ce navigateur ne gère pas la reconnaissance vocale.');
        return false;
      }
      if (listening) return true;
      stopping = false;
      muted = false;
      try {
        rec = build();
        rec.start();
        return true;
      } catch (e) {
        /* Safari : une instance déjà utilisée ne redémarre pas toujours.
         * Une erreur ici signifie souvent que l'écoute tourne déjà. */
        listening = false;
        return false;
      }
    }

    function stop() {
      stopping = true;
      if (rec) {
        try { rec.stop(); } catch (e) { /* ignore */ }
      }
    }

    function abort() {
      stopping = true;
      if (rec) {
        try { rec.abort(); } catch (e) { /* ignore */ }
      }
      listening = false;
    }

    /** Ignore les résultats pendant une lecture audio (le micro entend la voix). */
    function mute() { muted = true; }
    function unmute() { muted = false; }

    function isListening() { return listening; }
    function isStopping() { return stopping; }

    return {
      start: start,
      stop: stop,
      abort: abort,
      mute: mute,
      unmute: unmute,
      isListening: isListening,
      isStopping: isStopping,
      lang: lang
    };
  }

  var speakTimer = 0;

  /**
   * Lit un texte à voix haute.
   * @param {string} text
   * @param {Function} [done] appelé à la fin (ou si la synthèse est indisponible)
   */
  function speak(text, done) {
    var finish = function () {
      clearTimeout(speakTimer);
      if (done) { var f = done; done = null; f(); }
    };

    if (!text || !hasSpeech()) { finish(); return; }

    try {
      root.speechSynthesis.cancel();
      var u = new root.SpeechSynthesisUtterance(text);
      u.lang = 'fr-FR';
      u.rate = 0.95;
      u.pitch = 1;
      u.onend = finish;
      u.onerror = finish;
      /* Filet de sécurité : certaines voix iOS n'appellent pas onend. */
      clearTimeout(speakTimer);
      speakTimer = setTimeout(finish, Math.max(2500, text.length * 90));
      root.speechSynthesis.speak(u);
    } catch (e) {
      finish();
    }
  }

  function stopSpeaking() {
    clearTimeout(speakTimer);
    if (hasSpeech()) {
      try { root.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    }
  }

  root.VoiceSession = {
    isSupported: isSupported,
    hasSpeech: hasSpeech,
    create: create,
    speak: speak,
    stopSpeaking: stopSpeaking,
    messageFor: messageFor
  };
})(typeof self !== 'undefined' ? self : this);
