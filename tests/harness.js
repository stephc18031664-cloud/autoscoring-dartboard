/* ============================================================
 * Mini-harnais de test (aucune dépendance, navigateur + Node).
 * ============================================================ */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TestHarness = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function createHarness() {
    var tests = [];

    function test(name, fn) { tests.push({ name: name, fn: fn }); }

    function format(v) {
      try { return JSON.stringify(v); } catch (e) { return String(v); }
    }

    function equal(actual, expected, message) {
      if (actual !== expected) {
        throw new Error((message ? message + ' — ' : '') +
          'attendu ' + format(expected) + ', obtenu ' + format(actual));
      }
    }

    function deepEqual(actual, expected, message) {
      if (format(actual) !== format(expected)) {
        throw new Error((message ? message + ' — ' : '') +
          'attendu ' + format(expected) + ', obtenu ' + format(actual));
      }
    }

    function ok(value, message) {
      if (!value) throw new Error(message || 'valeur fausse');
    }

    function throws(fn, message) {
      var threw = false;
      try { fn(); } catch (e) { threw = true; }
      if (!threw) throw new Error(message || 'une erreur était attendue');
    }

    function run() {
      var results = [];
      var passed = 0;
      var failed = 0;

      tests.forEach(function (t) {
        try {
          t.fn();
          results.push({ name: t.name, ok: true });
          passed++;
        } catch (e) {
          results.push({ name: t.name, ok: false, error: e.message });
          failed++;
        }
      });

      return { total: tests.length, passed: passed, failed: failed, results: results };
    }

    return {
      test: test,
      equal: equal,
      deepEqual: deepEqual,
      ok: ok,
      throws: throws,
      run: run,
      tests: tests
    };
  }

  return { createHarness: createHarness };
});
