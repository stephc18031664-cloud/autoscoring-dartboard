/* ============================================================
 * Autoscoring Vocale — voice-parse.js
 * Transforme une phrase dictée en fléchettes.
 * Module pur : aucune dépendance au navigateur, testable avec Node.
 *
 * Exemple : « 20, 18, triple 12 » -> 20, 18, T12 (36 points)
 * ============================================================ */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./scoring.js'));
  else root.VoiceParse = factory(root.Scoring);
})(typeof self !== 'undefined' ? self : this, function (Scoring) {
  'use strict';

  var MULTIPLIERS = {
    simple: 'S', simples: 'S',
    double: 'D', doubles: 'D',
    triple: 'T', triples: 'T', trible: 'T', tribles: 'T'
  };

  var BULL_WORDS = {
    bull: 1, bulls: 1, bullseye: 1, bullsey: 1, boule: 0
  };

  var HALF_BULL_WORDS = { demi: 1, demie: 1, demy: 1, demibull: 1 };

  var MISS_WORDS = {
    zero: 1, zeros: 1, rate: 1, rates: 1, manque: 1, manquee: 1, manques: 1,
    refus: 1, refusee: 1, miss: 1, missed: 1, dehors: 1, hors: 1, out: 1,
    a: 0, cote: 0
  };

  /* Mots parasites produits par la dictée. */
  var FILLER = {
    et: 1, puis: 1, virgule: 1, point: 1, points: 1, flechette: 1, flechettes: 1,
    jai: 1, ai: 1, marque: 1, marques: 1, eu: 1, euh: 1, donc: 1, sur: 1,
    le: 1, la: 1, les: 1, dans: 1, est: 1, voila: 1, voici: 1, ensuite: 1
  };

  var NUMBER_WORDS = {
    /* français */
    un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7,
    huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14,
    quinze: 15, seize: 16, vingt: 20, trente: 30, quarante: 40, cinquante: 50,
    /* anglais */
    one: 1, two: 2, three: 3, four: 4, five: 5, seven: 7, eight: 8,
    nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
    fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
    twenty: 20
  };

  var TEENS = { sept: 7, huit: 8, neuf: 9, cinq: 5, six: 6, un: 1, deux: 2, trois: 3, quatre: 4 };

  var UNITS = { huit: 8, neuf: 9, sept: 7, six: 6, cinq: 5, quatre: 4, trois: 3, deux: 2, un: 1 };

  var YES_WORDS = {
    oui: 1, ouais: 1, correct: 1, correcte: 1, exact: 1, exacte: 1, ok: 1,
    daccord: 1, valide: 1, valider: 1, juste: 1, parfait: 1, yes: 1, yep: 1, bien: 0
  };

  var NO_WORDS = {
    non: 1, nan: 1, recommence: 1, recommencer: 1, erreur: 1, faux: 1, fake: 1,
    trompe: 1, no: 1, nope: 1, repete: 1, repeter: 1
  };

  /** Retire les accents, la ponctuation et la casse. */
  function normalize(text) {
    var s = String(text || '').toLowerCase();
    s = s.replace(/œ/g, 'oe').replace(/æ/g, 'ae');
    if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    s = s.replace(/[’'`]/g, '');
    return s;
  }

  function tokenize(text) {
    return normalize(text).split(/[^a-z0-9]+/).filter(function (t) { return !!t; });
  }

  /** Lit un nombre à la position i (chiffres, mots, composés « dix-huit », « vingt-cinq »). */
  function readNumber(tokens, i) {
    var tok = tokens[i];
    if (!tok) return null;

    if (/^\d+$/.test(tok)) {
      return { value: parseInt(tok, 10), next: i + 1 };
    }

    var base = NUMBER_WORDS[tok];
    if (base === undefined) return null;

    var nextTok = tokens[i + 1];
    if (nextTok && /^\d+$/.test(nextTok) === false) {
      if (tok === 'dix' && TEENS[nextTok] !== undefined) {
        return { value: 10 + TEENS[nextTok], next: i + 2 };
      }
      if (tok === 'vingt' && UNITS[nextTok] !== undefined) {
        return { value: 20 + UNITS[nextTok], next: i + 2 };
      }
    }

    return { value: base, next: i + 1 };
  }

  function dart(zone, number) {
    return Scoring.makeDart(zone, number);
  }

  /**
   * Analyse une phrase.
   * @param {string} text
   * @param {object} [opts] { maxDarts }
   * @returns {{darts: Array, errors: Array, rest: Array}}
   */
  function parse(text, opts) {
    opts = opts || {};
    var maxDarts = opts.maxDarts || 3;
    var tokens = tokenize(text);
    var darts = [];
    var errors = [];
    var pending = null;
    var i = 0;

    while (i < tokens.length) {
      var tok = tokens[i];
      var next = tokens[i + 1] || '';

      if (FILLER[tok]) { i++; continue; }

      if (MULTIPLIERS[tok]) {
        if (pending && pending !== MULTIPLIERS[tok]) {
          errors.push(tok);
        }
        pending = MULTIPLIERS[tok];
        i++;
        continue;
      }

      if (HALF_BULL_WORDS[tok]) {
        /* « demi-bull », « demie-bulle », « demi » seul */
        i++;
        if (BULL_WORDS[next] || next === 'boule') i++;
        darts.push(dart('SB', 25));
        pending = null;
        continue;
      }

      if (tok === 'petit' && (BULL_WORDS[next] || next === 'boule')) {
        i += 2;
        darts.push(dart('SB', 25));
        pending = null;
        continue;
      }

      if (BULL_WORDS[tok]) {
        i++;
        /* « bull's eye », « bull oeil » */
        if (next === 'eye' || next === 'oeil' || next === 's') {
          i++;
          if (tokens[i] === 'eye' || tokens[i] === 'oeil') i++;
        }
        darts.push(dart('DB', 25));
        pending = null;
        continue;
      }

      if (tok === 'a' && next === 'cote') { /* « à côté » */
        i += 2;
        darts.push(dart('OUT', 0));
        pending = null;
        continue;
      }

      if (MISS_WORDS[tok] && tok !== 'a' && tok !== 'cote') {
        i++;
        darts.push(dart('OUT', 0));
        pending = null;
        continue;
      }

      var num = readNumber(tokens, i);
      if (num) {
        if (num.value === 50) {
          darts.push(dart('DB', 25));
        } else if (num.value === 25) {
          darts.push(dart('SB', 25));
        } else if (num.value >= 1 && num.value <= 20) {
          darts.push(dart(pending || 'S', num.value));
        } else {
          errors.push(tokens.slice(i, num.next).join(' '));
        }
        pending = null;
        i = num.next;
        continue;
      }

      errors.push(tok);
      i++;
    }

    if (pending) errors.push('multiplicateur sans numéro');

    var limited = darts.slice(0, maxDarts);
    if (darts.length > maxDarts) limited = darts.slice(0, maxDarts);
    return { darts: limited, errors: errors, rest: tokens.slice(i) };
  }

  /** Forme parlée d'une fléchette : « 20 », « double 11 », « triple 12 », « bull »… */
  function spoken(dartValue) {
    if (!dartValue) return '';
    if (dartValue.zone === 'OUT') return 'raté';
    if (dartValue.zone === 'DB') return 'bull';
    if (dartValue.zone === 'SB') return 'demi-bull';
    if (dartValue.zone === 'T') return 'triple ' + dartValue.number;
    if (dartValue.zone === 'D') return 'double ' + dartValue.number;
    return String(dartValue.number);
  }

  /** Phrase de relecture : « 20, 18 et triple 12 ». */
  function announce(darts) {
    var words = (darts || []).map(spoken);
    if (!words.length) return '';
    if (words.length === 1) return words[0];
    return words.slice(0, -1).join(', ') + ' et ' + words[words.length - 1];
  }

  function textHas(text, words) {
    var tokens = tokenize(text);
    for (var i = 0; i < tokens.length; i++) {
      if (words[tokens[i]] === 1) return true;
    }
    return false;
  }

  function isYes(text) { return textHas(text, YES_WORDS); }
  function isNo(text) { return textHas(text, NO_WORDS); }

  /** « 74 points » ou « 74 ». */
  function totalOf(darts) {
    return Scoring.totalPoints(darts || []);
  }

  return {
    normalize: normalize,
    tokenize: tokenize,
    parse: parse,
    spoken: spoken,
    announce: announce,
    isYes: isYes,
    isNo: isNo,
    totalOf: totalOf
  };
});
