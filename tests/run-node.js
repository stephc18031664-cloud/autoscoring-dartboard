#!/usr/bin/env node
/* Exécute les tests sans navigateur : node tests/run-node.js
 * Les modules absents sont simplement ignorés (pratique pendant le développement). */
'use strict';

const { createHarness } = require('./harness.js');
const TestCases = require('./cases.js');

function safeRequire(p) {
  try { return require(p); } catch (e) { return undefined; }
}

const api = {
  Scoring: safeRequire('../js/scoring.js'),
  Calibration: safeRequire('../js/calibration.js'),
  Detection: safeRequire('../js/detection.js'),
  VoiceParse: safeRequire('../js/voice-parse.js'),
  Games501: safeRequire('../js/games/501.js'),
  GamesCricket: safeRequire('../js/games/cricket.js'),
  GamesAroundTheClock: safeRequire('../js/games/aroundtheclock.js')
};

if (!api.Scoring) {
  console.error('Module scoring.js introuvable.');
  process.exit(1);
}

const t = createHarness();
TestCases.register(t, api);

const report = t.run();

report.results.forEach((r) => {
  if (r.ok) {
    console.log('✓ ' + r.name);
  } else {
    console.log('✗ ' + r.name);
    console.log('    ' + r.error);
  }
});

console.log('');
console.log(report.passed + ' réussis / ' + report.total + ' tests' +
  (report.failed ? ' — ' + report.failed + ' échec(s)' : ''));

process.exit(report.failed === 0 ? 0 : 1);
