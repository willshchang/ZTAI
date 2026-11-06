// The outage watch: one alert per outage, a new one after a recovery, and a
// failed alert tried again. Scenario: "The database is down during a write"
// (intent/m1-database.md). Threat model row E15, ADR 0012.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { createOutageWatch } from '../../../src/outage/outage.ts';
import type { LogLine, OutageAlert } from '../../../src/outage/outage.ts';

function watched(raise?: (alert: OutageAlert) => void) {
  const alerts: OutageAlert[] = [];
  const lines: LogLine[] = [];
  const watch = createOutageWatch(raise ?? ((alert) => alerts.push(alert)), (line) => lines.push(line));
  return { watch, alerts, lines };
}

test('the first failure raises one alert, with the reference id and nothing else', () => {
  const { watch, alerts } = watched();
  watch.failed('database', 'ref1');
  assert.deepEqual(alerts, [{ alert: 'outage', component: 'database', ref: 'ref1' }]);
  assert.equal(Object.isFrozen(alerts[0]), true);
});

test('more failures in the same outage raise nothing more', () => {
  const { watch, alerts } = watched();
  for (const ref of ['ref1', 'ref2', 'ref3']) watch.failed('database', ref);
  assert.equal(alerts.length, 1);
});

test('after a recovery the next failure is a new outage', () => {
  const { watch, alerts } = watched();
  watch.failed('database', 'ref1');
  watch.recovered('database');
  watch.failed('database', 'ref2');
  watch.failed('database', 'ref3');
  assert.deepEqual(alerts.map((alert) => alert.ref), ['ref1', 'ref2']);
});

test('each component has its own outage', () => {
  const { watch, alerts } = watched();
  watch.failed('database', 'ref1');
  watch.failed('directory', 'ref2');
  watch.failed('database', 'ref3');
  assert.deepEqual(alerts.map((alert) => `${alert.component}:${alert.ref}`), ['database:ref1', 'directory:ref2']);
});

test('an alert that could not be raised is logged, and the next failure tries again', () => {
  let calls = 0;
  const raised: OutageAlert[] = [];
  const { watch, lines } = watched((alert) => {
    calls += 1;
    if (calls === 1) throw new Error('channel down');
    raised.push(alert);
  });
  watch.failed('database', 'ref1');
  assert.deepEqual(lines, [{ event: 'outage.alert_failed', component: 'database', ref: 'ref1' }]);
  watch.failed('database', 'ref2');
  assert.deepEqual(raised.map((alert) => alert.ref), ['ref2']);
  watch.failed('database', 'ref3');
  assert.equal(raised.length, 1, 'once raised, the latch holds');
});

test('a log that throws as well changes nothing for the caller', () => {
  const watch = createOutageWatch(
    () => {
      throw new Error('channel down');
    },
    () => {
      throw new Error('log down');
    },
  );
  assert.doesNotThrow(() => watch.failed('database', 'ref1'));
});

test('stderrLine writes one line of JSON to stderr, for an alert and a log line', () => {
  const module = join(import.meta.dirname, '..', '..', '..', 'src', 'outage', 'outage.ts');
  const script = [
    `const { stderrLine } = await import(${JSON.stringify(pathToFileURL(module).href)});`,
    "stderrLine({ alert: 'outage', component: 'database', ref: 'r1' });",
    "stderrLine({ event: 'store.unavailable', ref: 'r1', code: 'ECONNREFUSED' });",
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 20_000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.deepEqual(result.stderr.split('\n'), [
    '{"alert":"outage","component":"database","ref":"r1"}',
    '{"event":"store.unavailable","ref":"r1","code":"ECONNREFUSED"}',
    '',
  ]);
});
