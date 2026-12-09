/* ============================================================
 * Autoscoring Vocale — app.js
 * Orchestration de l'interface : partie, commande vocale,
 * corrections manuelles, réglages, PWA.
 * ============================================================ */
(function () {
  'use strict';

  /* ----------------------------- Constantes ----------------------------- */

  var KEYS = {
    settings: 'autoscoring.vocale.settings.v1',
    game: 'autoscoring.vocale.game.v1'
  };

  var DEFAULT_SETTINGS = {
    mode: 'cricket',
    variant: 'standard',
    doubleOut: true,
    startScore: 501,
    dartsPerTurn: 3,
    playerNames: ['Joueur 1', 'Joueur 2'],
    playerCount: 2,
    voiceLang: 'fr-FR'
  };

  var GAMES = {
    '501': window.Games501,
    cricket: window.GamesCricket,
    atc: window.GamesAroundTheClock
  };

  /* ----------------------------- État ----------------------------- */

  var state = {
    screen: 'home',
    settings: Object.assign({}, DEFAULT_SETTINGS),
    game: null,               // { engineId, engine, state }
    turnDarts: [],
    history: [],
    voice: {
      ready: false,           // un appui a autorisé le micro
      active: false,          // écoute en cours
      phase: 'idle',          // idle | listen | confirm | speak
      pending: [],            // fléchettes déjà comprises
      heard: '',              // transcription en cours
      attempts: 0,            // échecs consécutifs de compréhension
      confirmTimer: 0,
      status: ''              // message ponctuel affiché à la place du statut
    },
    scoreboardSignature: ''
  };

  var el = {};
  var session = null;         // session de reconnaissance vocale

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
    ['home', 'game'].forEach(function (id) {
      var view = $('view-' + id);
      if (view) view.classList.toggle('is-active', id === name);
    });
    if (name !== 'game') stopVoice();
    if (name === 'home') updateHomeStatus();
    if (name === 'game') renderVoice();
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

  /* ----------------------------- Commande vocale ----------------------------- */

  var VOICE_TEXT = {
    listen: 'J’écoute : annoncez vos fléchettes.',
    repeat: 'Je n’ai pas compris. Répétez les fléchettes.',
    giveUp: 'Je n’ai pas compris. Saisissez le tour avec « Ajouter ».'
  };

  function voiceSupported() {
    return !!(window.VoiceSession && window.VoiceSession.isSupported());
  }

  function dartCount() {
    return Math.max(1, Math.min(6, state.settings.dartsPerTurn || 3));
  }

  function currentPlayerName() {
    if (!state.game) return '';
    var gs = state.game.state;
    var index = gs.current;
    var player = gs.players && gs.players[index];
    return player ? player.name : '';
  }

  function ensureSession() {
    if (session || !voiceSupported()) return session;
    session = VoiceSession.create({
      lang: state.settings.voiceLang || 'fr-FR',
      onStart: function () {
        state.voice.active = true;
        renderVoice();
      },
      onInterim: function (text) {
        state.voice.heard = text;
        renderVoice();
      },
      onFinal: function (text) {
        state.voice.heard = text;
        handleVoiceText(text);
      },
      onError: function (code, message) {
        handleVoiceError(code, message);
      },
      onEnd: function () {
        state.voice.active = false;
        renderVoice();
        if (!state.voice.ready || document.hidden) return;
        if (state.voice.phase === 'listen' || state.voice.phase === 'confirm') {
          /* Écoute en continu : on relance après une pause très courte. */
          setTimeout(function () {
            if (state.voice.phase === 'listen' || state.voice.phase === 'confirm') {
              ensureSession();
              if (session) session.start();
              renderVoice();
            }
          }, 260);
        }
      }
    });
    return session;
  }

  /** Appui sur « Activer la voix » : c’est ce geste qui autorise le micro sur Safari. */
  function activateVoice() {
    if (!voiceSupported()) {
      toast('Reconnaissance vocale non disponible sur ce navigateur', 'error');
      return;
    }
    ensureSession();
    state.voice.ready = true;
    state.voice.attempts = 0;
    startListening();
  }

  function startListening() {
    if (!state.voice.ready || !state.game) return;
    if (state.game.state.winner !== null) return;

    if (state.turnDarts.length >= dartCount()) {
      askConfirm();
      return;
    }

    state.voice.phase = 'listen';
    state.voice.heard = '';
    state.voice.status = '';
    ensureSession();
    if (session) session.start();
    renderVoice();
  }

  /** Applique un changement de réglages vocaux (langue) : la session est recréée. */
  function applyVoiceSettings() {
    if (session) session.abort();
    session = null;
    state.voice.phase = 'idle';
    state.voice.active = false;
    if (window.VoiceSession) VoiceSession.stopSpeaking();
    renderVoice();
  }

  function stopVoice() {
    state.voice.phase = 'idle';
    state.voice.active = false;
    state.voice.heard = '';
    state.voice.status = '';
    clearTimeout(state.voice.confirmTimer);
    if (session) session.abort();
    if (window.VoiceSession) VoiceSession.stopSpeaking();
    renderVoice();
  }

  /** Coupe le micro le temps de parler (sinon l’app s’entend elle-même). */
  function speak(text, done) {
    state.voice.phase = 'speak';
    state.voice.status = '';
    if (session) session.abort();
    renderVoice();
    if (!window.VoiceSession) { if (done) done(); return; }
    VoiceSession.speak(text, function () {
      if (done) done();
      renderVoice();
    });
  }

  function handleVoiceText(text) {
    if (!text) return;

    if (state.voice.phase === 'confirm') {
      if (VoiceParse.isNo(text)) { redoTurn(); return; }
      if (VoiceParse.isYes(text)) {
        clearTimeout(state.voice.confirmTimer);
        if (session) session.abort();
        validateTurn();
      }
      /* Autre chose : on laisse le bouton « Valider le tour ». */
      return;
    }

    if (state.voice.phase !== 'listen') return;

    if (VoiceParse.isNo(text) && state.turnDarts.length) {
      redoTurn();
      return;
    }

    var result = VoiceParse.parse(text, { maxDarts: dartCount() });

    if (result.errors.length && !result.darts.length) {
      askRepeat();
      return;
    }

    result.darts.forEach(function (dart) {
      if (state.turnDarts.length < dartCount()) addDart(dart);
    });

    state.voice.attempts = 0;

    if (state.turnDarts.length >= dartCount()) askConfirm();
    else renderVoice();
  }

  function askRepeat() {
    state.voice.attempts++;
    if (state.voice.attempts > 2) { giveUpVoice(); return; }
    speak(VOICE_TEXT.repeat, function () {
      if (state.voice.ready) startListening();
    });
  }

  function giveUpVoice() {
    state.voice.phase = 'idle';
    state.voice.attempts = 0;
    if (session) session.stop();
    state.voice.status = VOICE_TEXT.giveUp;
    renderVoice();
    toast(VOICE_TEXT.giveUp, 'error');
    openScorePicker('Saisir une fléchette', null, function (dart) { addDart(dart); });
  }

  /** Relecture des fléchettes puis écoute de la confirmation. */
  function askConfirm() {
    if (!state.turnDarts.length) return;
    var count = dartCount();
    if (state.turnDarts.length < count) return;

    clearTimeout(state.voice.confirmTimer);
    var darts = state.turnDarts.slice();
    var total = VoiceParse.totalOf(darts);
    var phrase = 'Vous avez annoncé ' + VoiceParse.announce(darts) + '. ' + total + ' points. C’est correct ?';

    speak(phrase, function () {
      if (!state.voice.ready) return;
      state.voice.phase = 'confirm';
      ensureSession();
      if (session) session.start();
      renderVoice();
      clearTimeout(state.voice.confirmTimer);
      state.voice.confirmTimer = setTimeout(function () {
        if (state.voice.phase !== 'confirm') return;
        /* Personne n’a répondu : on garde le bouton « Valider le tour ». */
        if (session) session.stop();
        state.voice.phase = 'idle';
        renderVoice();
      }, 8000);
    });
  }

  /** « Non » : on efface le tour et on redemande les fléchettes. */
  function redoTurn() {
    clearTimeout(state.voice.confirmTimer);
    state.turnDarts = [];
    state.voice.attempts = 0;
    saveGame();
    renderGame();
    speak('D’accord, redonnez les fléchettes.', function () {
      if (state.voice.ready) startListening();
    });
  }

  /** Après un tour validé : annonce le joueur suivant et relance l’écoute. */
  function voiceNextTurn(prefix) {
    if (!state.voice.ready) return;
    if (!state.game || state.game.state.winner !== null) { stopVoice(); return; }
    var who = currentPlayerName();
    var text = (prefix ? prefix + ' ' : '') + (who ? 'Au tour de ' + who + '. ' : '') + VOICE_TEXT.listen;
    speak(text, function () {
      if (!state.voice.ready) return;
      state.voice.attempts = 0;
      startListening();
    });
  }

  function handleVoiceError(code, message) {
    if (code === 'no-speech' || code === 'aborted') return;

    state.voice.attempts++;
    if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
      state.voice.ready = false;
      state.voice.phase = 'idle';
      toast(message, 'error');
      renderVoice();
      return;
    }
    if (code === 'network') {
      state.voice.phase = 'idle';
      toast(message, 'error');
      renderVoice();
      return;
    }
    if (state.voice.attempts > 2) giveUpVoice();
  }

  function renderVoice() {
    if (!el.voiceStatus) return;
    var v = state.voice;
    var supported = voiceSupported();
    var gameOver = !!(state.game && state.game.state.winner !== null);
    var text;

    if (!supported) {
      text = 'Reconnaissance vocale non disponible : utilisez « Ajouter ».';
    } else if (gameOver) {
      text = 'Partie terminée. Utilisez « Nouvelle partie ».';
    } else if (v.status) {
      text = v.status;
    } else if (!v.ready) {
      text = 'Appuyez sur « Activer la voix » pour autoriser le micro.';
    } else if (v.phase === 'listen') {
      text = state.turnDarts.length
        ? 'J’écoute la suite… (' + state.turnDarts.length + '/' + dartCount() + ')'
        : VOICE_TEXT.listen;
    } else if (v.phase === 'confirm') {
      text = 'Dites « oui », ou appuyez sur « Valider le tour ».';
    } else if (v.phase === 'speak') {
      text = '…';
    } else {
      text = 'Voix prête. Appuyez sur « Écouter ».';
    }

    el.voiceStatus.textContent = text;
    el.voiceTranscript.textContent = v.heard ? '« ' + v.heard + ' »' : '';

    if (el.btnVoiceListen) {
      el.btnVoiceListen.textContent = !supported ? 'Voix indisponible'
        : !v.ready ? 'Activer la voix'
          : v.active ? 'Écoute…' : 'Écouter';
      el.btnVoiceListen.disabled = !supported || gameOver;
    }
    if (el.viewGame) el.viewGame.classList.toggle('is-listening', !!(v.active && supported));
    if (el.btnVoiceRepeat) el.btnVoiceRepeat.disabled = !state.turnDarts.length;

    if (el.voiceSupport) {
      var notes = [];
      if (state.turnDarts.length) {
        notes.push(VoiceParse.announce(state.turnDarts) + ' · ' + VoiceParse.totalOf(state.turnDarts) + ' pts');
      }
      notes.push('La reconnaissance vocale d’iOS a besoin d’Internet.');
      el.voiceSupport.hidden = !supported;
      el.voiceSupport.textContent = notes.join(' — ');
    }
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
    if (state.voice.ready) voiceNextTurn();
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

    saveGame();
    renderGame();

    if (outcome.state.winner !== null) {
      showWinner(outcome.state);
    } else {
      var spoken = '';
      if (outcome.result && outcome.result.bust) {
        toast('Dépassement : tour annulé');
        spoken = 'Dépassement, tour annulé.';
      } else if (outcome.result && afterTurnMessage(outcome.result)) {
        toast(afterTurnMessage(outcome.result), 'ok');
        spoken = afterTurnMessage(outcome.result) + '.';
      }
      voiceNextTurn(spoken);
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
      saveGame();
      renderGame();
      toast('Dernière fléchette retirée');
      return;
    }
    if (state.history.length) {
      var snap = state.history.pop();
      state.game.state = snap.state;
      state.turnDarts = snap.turnDarts || [];
      saveGame();
      renderGame();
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
  }

  function addDart(dart) {
    if (state.turnDarts.length >= state.settings.dartsPerTurn) {
      toast('Le tour est complet', 'error');
      return;
    }
    state.turnDarts.push(dart);
    saveGame();
    renderGame();

    if (state.turnDarts.length >= state.settings.dartsPerTurn && state.voice.phase === 'listen') {
      state.voice.phase = 'idle';
      if (session) session.stop();
      renderVoice();
    }
  }

  function newGame() {
    showScreen('game');
    openSetup();
  }

  function showWinner(gameState) {
    var winnerIndex = gameState.winner;
    if (winnerIndex === null || winnerIndex === undefined) return;
    var player = gameState.players[winnerIndex];

    stopVoice();
    if (state.voice.ready && window.VoiceSession) {
      VoiceSession.speak('Partie terminée. ' + player.name + ' remporte la partie.');
    }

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

    el.btnValidate.disabled = !state.turnDarts.length || gs.winner !== null;
    el.btnUndo.disabled = state.history.length === 0 && state.turnDarts.length === 0;
    renderVoice();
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
      : 'Annoncez vos fléchettes';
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
              },
              function () {
                removeDart(idx);
                renderGame();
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

    body.appendChild(create('p', 'hint', 'Astuce : « Ajouter » ouvre la grille de saisie manuelle. La voix reste disponible en parallèle.'));

    openModal({
      title: 'Corriger le tour',
      body: body,
      buttons: [
        { label: 'Vider le tour', className: 'btn-danger', onClick: function () {
          state.turnDarts = [];
          saveGame();
          renderGame();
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

  /* ------------------ Nouvelle partie : fenêtre unique ------------------ */

  var GAME_LABEL = { '501': '501', cricket: 'Cricket', atc: 'Around the clock' };

  /** Point d'entrée : réinitialise les choix puis ouvre la fenêtre du jeu. */
  function openSetup() {
    window.__setupState = {
      mode: '501',
      variant: 'standard',
      startScore: 501,
      doubleOut: true,
      count: Math.max(1, Math.min(8, state.settings.playerCount || 2)),
      names: (state.settings.playerNames || []).slice()
    };
    openGameStep();
  }

  /** Fenêtre unique : choix du jeu, puis variante (Cricket) ou options (501). */
  function openGameStep() {
    var st = setupState();
    if (!GAME_LABEL[st.mode]) st.mode = '501';
    if (!st.variant) st.variant = 'standard';
    if (!st.startScore) st.startScore = 501;
    if (st.doubleOut === undefined) st.doubleOut = true;

    var body = create('div');

    var modeField = create('div', 'field');
    modeField.appendChild(create('label', '', 'Jeu'));
    modeField.appendChild(segmented([
      { value: '501', label: '501' },
      { value: 'cricket', label: 'Cricket' },
      { value: 'atc', label: 'Around the clock' }
    ], st.mode, function (v) {
      st.mode = v;
      if (el.modalTitle) el.modalTitle.textContent = GAME_LABEL[v];
      renderOptions();
    }));
    body.appendChild(modeField);

    var optionsBox = create('div');
    body.appendChild(optionsBox);

    function renderOptions() {
      while (optionsBox.firstChild) optionsBox.removeChild(optionsBox.firstChild);

      if (st.mode === 'cricket') {
        var variantField = create('div', 'field');
        variantField.appendChild(create('label', '', 'Variante'));
        variantField.appendChild(segmented([
          { value: 'standard', label: 'Classique' },
          { value: 'cutthroat', label: 'Cut-throat' },
          { value: 'noscore', label: 'No Score' }
        ], st.variant, function (v) { st.variant = v; }));
        optionsBox.appendChild(variantField);
      } else if (st.mode === '501') {
        var scoreField = create('div', 'field');
        scoreField.appendChild(create('label', '', 'Score de départ'));
        scoreField.appendChild(segmented([
          { value: 301, label: '301' },
          { value: 501, label: '501' },
          { value: 701, label: '701' }
        ], st.startScore, function (v) { st.startScore = Number(v); }));

        var row = create('label', 'check-row');
        row.style.display = 'flex';
        row.style.alignItems = 'center';
        row.style.gap = '10px';
        row.style.marginTop = '10px';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = st.doubleOut;
        cb.style.width = '22px';
        cb.style.height = '22px';
        cb.addEventListener('change', function () { st.doubleOut = cb.checked; });
        row.appendChild(cb);
        row.appendChild(create('span', '', 'Double-out obligatoire pour finir'));
        scoreField.appendChild(row);
        optionsBox.appendChild(scoreField);
      }
    }

    renderOptions();

    openModal({
      title: GAME_LABEL[st.mode],
      body: body,
      buttons: [
        { label: 'Annuler', className: '', close: true },
        {
          label: 'Suivant',
          className: 'btn-primary',
          close: false,
          onClick: function () { openStep3(); }
        }
      ]
    });
  }

  /** Étape suivante : nombre de joueurs. */
  function openStep3() {
    var st = setupState();
    var local = { count: Math.max(1, Math.min(8, st.count || state.settings.playerCount || 2)) };

    var body = create('div');
    var field = create('div', 'field');
    field.appendChild(create('label', '', 'Nombre de joueurs'));
    field.appendChild(segmented([1, 2, 3, 4, 5, 6, 7, 8].map(function (n) {
      return { value: n, label: String(n) };
    }), local.count, function (v) { local.count = Number(v); }));
    body.appendChild(field);

    openModal({
      title: 'Nombre de joueurs',
      body: body,
      buttons: [
        {
          label: 'Retour',
          className: '',
          close: false,
          onClick: function () { openGameStep(); }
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

  /** Dernière étape : noms des joueurs, puis démarrage. */
  function openStep4(count) {
    var st = setupState();
    count = Math.max(1, Math.min(8, count || st.count || 2));

    var defaults = state.settings.playerNames || [];
    var names = (st.names || []).slice();
    while (names.length < 8) {
      names.push(defaults[names.length] || ('Joueur ' + (names.length + 1)));
    }

    var body = create('div');
    var field = create('div', 'field');
    field.appendChild(create('label', '', 'Noms des joueurs'));
    var box = create('div', 'players-list');
    field.appendChild(box);
    body.appendChild(field);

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
      title: 'Noms des joueurs',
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
            state.settings.playerCount = count;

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
      dartsPerTurn: s.dartsPerTurn,
      voiceLang: s.voiceLang || 'fr-FR'
    };

    body.appendChild(sliderField('Fléchettes par tour', 'dartsPerTurn', 1, 6, 1,
      local.dartsPerTurn, function (v) { local.dartsPerTurn = v; }, function (v) { return v; }));

    var langField = create('div', 'field');
    langField.appendChild(create('label', '', 'Langue de reconnaissance'));
    langField.appendChild(segmented([
      { value: 'fr-FR', label: 'Français' },
      { value: 'en-US', label: 'English' }
    ], local.voiceLang, function (v) { local.voiceLang = v; }));
    body.appendChild(langField);

    body.appendChild(create('p', 'hint',
      'Les mots anglais (bull, triple, double) restent compris en français. ' +
      'Sur iPhone, la reconnaissance vocale passe par Internet ; le reste de l’application fonctionne hors ligne.'));

    var sep = create('div');
    sep.style.borderTop = '1px solid var(--line)';
    sep.style.margin = '14px 0';
    body.appendChild(sep);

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
            state.settings.dartsPerTurn = local.dartsPerTurn;
            state.settings.voiceLang = local.voiceLang;
            saveSettings();
            applyVoiceSettings();
            renderGame();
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

  function clearAllData() {
    [KEYS.settings, KEYS.game].forEach(removeKey);
    state.game = null;
    state.turnDarts = [];
    state.history = [];
    state.settings = Object.assign({}, DEFAULT_SETTINGS);
    stopVoice();
    state.voice.ready = false;
    updateHomeStatus();
    toast('Toutes les données ont été effacées');
  }

  /* ----------------------------- Aide ----------------------------- */

  function openHelp() {
    var body = create('div', 'help');
    body.innerHTML = [
      '<h3>1. Installer</h3>',
      '<p>Safari → Partager → « Sur l’écran d’accueil ». Le micro doit être autorisé : appuyez une fois sur « Activer la voix ».</p>',
      '<h3>2. Annoncer</h3>',
      '<p>À chaque tour, annoncez vos fléchettes dans l’ordre : « 20, 18, triple 12 ». L’application répète : « 20, 18 et triple 12, 74 points ».</p>',
      '<h3>3. Confirmer</h3>',
      '<p>Dites « oui » (ou « correct »), ou appuyez sur « Valider le tour ». Dites « non » pour redonner les fléchettes.</p>',
      '<h3>4. Vocabulaire</h3>',
      '<ul>',
      '<li><b>simple</b>, <b>double</b>, <b>triple</b> + un numéro : « double 16 », « triple 20 ».</li>',
      '<li><b>bull</b> ou <b>bull’s eye</b> : 50 points. <b>demi-bull</b> : 25 points.</li>',
      '<li><b>zéro</b>, <b>raté</b>, <b>manqué</b>, <b>refus</b> : fléchette sans point.</li>',
      '<li>Les nombres peuvent être dits en chiffres ou en mots : « dix-huit », « vingt ».</li>',
      '</ul>',
      '<h3>Raccourcis</h3>',
      '<ul>',
      '<li><b>Redire</b> : répète les fléchettes du tour.</li>',
      '<li><b>Annuler</b> : retire la dernière fléchette, ou annule le tour précédent.</li>',
      '<li><b>Corriger</b> : modifie ou supprime une fléchette du tour.</li>',
      '<li><b>Ajouter</b> : saisie manuelle, si la voix ne comprend pas.</li>',
      '</ul>',
      '<h3>Confidentialité et connexion</h3>',
      '<p>L’application n’envoie aucune donnée. La reconnaissance vocale est celle du navigateur : sur iPhone, Apple transcrit l’audio, ce qui demande une connexion Internet. Sans réseau, utilisez « Ajouter ».</p>',
      '<h3>Dépannage</h3>',
      '<ul>',
      '<li>Rien n’est reconnu : parlez après le bip visuel « J’écoute », à 30–50 cm du micro.</li>',
      '<li>Micro refusé : Réglages → Safari → Micro, puis rechargez la page.</li>',
      '<li>En application installée, si le micro ne démarre pas, ouvrez la page dans Safari.</li>',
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
      ['Réglages', function () { closeModal(); openSettings(); }],
      ['Nouvelle partie', function () { closeModal(); openSetup(); }],
      ['Aide', function () { closeModal(); openHelp(); }],
      ['Retour à l’accueil', function () {
        closeModal();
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

    pill('Reconnaissance vocale', voiceSupported(),
      voiceSupported() ? (state.voice.ready ? 'prête' : 'à activer') : 'non disponible');

    if (state.game) {
      pill('Partie en cours', true, state.game.engine.label || state.game.engine.title);
      el.btnResume.hidden = false;
      el.btnResume.textContent = 'Reprendre la partie';
    } else {
      el.btnResume.hidden = true;
    }
  }

  /* ----------------------------- Initialisation ----------------------------- */

  function cacheElements() {
    var ids = [
      'modal', 'modal-backdrop', 'modal-title', 'modal-body', 'modal-foot', 'modal-close',
      'toast', 'home-status', 'voice-status', 'voice-transcript', 'voice-support',
      'btn-voice-listen', 'btn-voice-repeat', 'btn-add-dart',
      'scoreboard', 'turn-panel', 'game-title', 'game-subtitle',
      'btn-validate', 'btn-undo', 'btn-correct', 'btn-resume'
    ];
    ids.forEach(function (id) {
      el[id.replace(/-([a-z])/g, function (m, c) { return c.toUpperCase(); })] = $(id);
    });
    el.viewGame = $('view-game');
    el.viewHome = $('view-home');
  }

  function bindEvents() {
    el.btnResume.addEventListener('click', function () {
      if (!state.game) return;
      showScreen('game');
      renderGame();
      if (state.voice.ready) voiceNextTurn();
    });

    $('btn-home-settings').addEventListener('click', openSettings);
    $('btn-home-help').addEventListener('click', openHelp);
    $('btn-home-newgame').addEventListener('click', openSetup);

    el.btnValidate.addEventListener('click', function () {
      clearTimeout(state.voice.confirmTimer);
      validateTurn();
    });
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
            { label: 'Continuer', className: 'btn-primary', close: false, onClick: openSetup }
          ]
        });
      } else {
        openSetup();
      }
    });

    el.btnAddDart.addEventListener('click', function () {
      if (!state.game) { openSetup(); return; }
      if (state.game.state.winner !== null) return;
      if (state.turnDarts.length >= state.settings.dartsPerTurn) {
        toast('Le tour est complet', 'error');
        return;
      }
      openScorePicker('Ajouter une fléchette', null, function (dart) {
        addDart(dart);
      });
    });

    el.btnVoiceListen.addEventListener('click', function () {
      if (!state.voice.ready) activateVoice();
      else startListening();
    });

    el.btnVoiceRepeat.addEventListener('click', function () {
      if (!state.turnDarts.length) { toast('Aucune fléchette à relire'); return; }
      var darts = state.turnDarts.slice();
      speak('Vous avez annoncé ' + VoiceParse.announce(darts) + '. ' + VoiceParse.totalOf(darts) + ' points.', function () {
        if (!state.voice.ready) return;
        state.voice.phase = 'idle';
        renderVoice();
      });
    });

    $('btn-game-menu').addEventListener('click', openGameMenu);
    $('btn-game-settings').addEventListener('click', openSettings);

    el.modalClose.addEventListener('click', closeModal);
    el.modalBackdrop.addEventListener('click', closeModal);

    window.addEventListener('resize', function () { renderVoice(); });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (session) session.abort();
        state.voice.active = false;
      } else if (state.voice.ready && state.screen === 'game' && state.voice.phase === 'idle') {
        startListening();
      }
    });

    window.addEventListener('error', function (evt) {
      if (evt && evt.message) console.error('[autoscoring-vocale]', evt.message);
    });
  }

  function init() {
    cacheElements();
    loadSettings();
    loadGame();
    bindEvents();
    updateHomeStatus();
    if (state.game) renderGame();
    else renderVoice();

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
    showScreen: showScreen,
    activateVoice: activateVoice,
    startListening: startListening,
    voiceHeard: handleVoiceText
  };
})();
