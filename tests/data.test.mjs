import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getData, rows } from '../server.mjs';

test('normalizes source data and removes only the exact duplicate', async () => {
  const source = JSON.parse(await readFile(new URL('../service-usage.json', import.meta.url), 'utf8'));
  assert.equal(source.length, 241);
  assert.equal(rows.length, 240);
  const perService = Object.fromEntries([...new Set(rows.map((row) => row.service))].map((name) => [name, rows.filter((row) => row.service === name).length]));
  assert.deepEqual(perService, {
    'auth-api': 30, ledger: 30, 'media-resize': 30, notifications: 30,
    'payments-api': 30, reports: 30, search: 30, 'web-gateway': 30
  });
  assert.equal(rows.find((row) => row.requests === 588035)?.service, 'web-gateway');
  assert.equal(rows.find((row) => row.date === '2026-10-09' && row.service === 'search')?.cost_usd, null);
  assert.equal(rows.filter((row) => row.p95_ms == null).length, 2);
});

test('service/date filters affect summary and trend signal', () => {
  const result = getData(new URL('http://localhost/api/usage?service=search&from=2026-10-21&to=2026-10-30'));
  assert.equal(result.records.length, 10);
  assert.ok(result.records.every((row) => row.service === 'search'));
  assert.equal(result.signal.service, 'search');
  assert.equal(result.signal.startDate, '2026-10-21');
  assert.equal(result.signal.endDate, '2026-10-30');
  assert.ok(result.signal.changePct > 0);
  assert.equal(result.series.length, 10);
});

test('quality alerts describe unresolved date and metric anomalies', () => {
  const result = getData(new URL('http://localhost/api/usage'));
  assert.ok(result.meta.qualityAlerts.some((item) => item.service === 'web-gateway' && item.date === '2026-10-25'));
  assert.ok(result.meta.qualityAlerts.some((item) => item.service === 'ledger' && item.date === '2026-10-25' && item.message.includes('Two distinct')));
  assert.ok(result.meta.qualityAlerts.some((item) => item.message.includes('negative cost')));
});
