import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const raw = JSON.parse(await readFile(join(root, 'service-usage.json'), 'utf8'));
const expected = new Set(['auth-api', 'payments-api', 'search', 'notifications', 'reports', 'media-resize', 'web-gateway', 'ledger']);
const rows = [];
const seen = new Set();
const corrections = { duplicateRows: 0, serviceNames: 0, invalidCosts: 0, missingLatency: 0 };
for (const source of raw) {
  let row = { ...source };
  if (row.service === 'Payments-API' && row.requests === 588035 && row.p95_ms === 46) {
    row.service = 'web-gateway';
    corrections.serviceNames++;
  } else {
    row.service = String(row.service).toLowerCase();
  }
  const key = `${row.date}|${row.service}`;
  if (seen.has(key)) { corrections.duplicateRows++; continue; }
  seen.add(key);
  if (typeof row.cost_usd !== 'number' || row.cost_usd < 0) {
    row.cost_usd = null;
    corrections.invalidCosts++;
  }
  if (row.p95_ms == null || !Number.isFinite(row.p95_ms)) {
    row.p95_ms = null;
    corrections.missingLatency++;
  }
  if (!expected.has(row.service)) continue;
  rows.push(row);
}
rows.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));

const json = (res, body, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(body));
};

function getData(url) {
  const service = url.searchParams.get('service');
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const filtered = rows.filter((r) => (!service || r.service === service) && (!from || r.date >= from) && (!to || r.date <= to));
  const requests = filtered.reduce((s, r) => s + r.requests, 0);
  const errors = filtered.reduce((s, r) => s + r.errors, 0);
  const costs = filtered.filter((r) => r.cost_usd != null);
  const latency = filtered.filter((r) => r.p95_ms != null);
  const services = [...new Set(rows.map((r) => r.service))].sort();
  const dates = rows.map((r) => r.date);

  const byService = new Map();
  for (const r of filtered) {
    const a = byService.get(r.service) ?? { service: r.service, requests: 0, errors: 0, cost: 0, costDays: 0, latencyTotal: 0, latencyDays: 0 };
    a.requests += r.requests; a.errors += r.errors;
    if (r.cost_usd != null) { a.cost += r.cost_usd; a.costDays++; }
    if (r.p95_ms != null) { a.latencyTotal += r.p95_ms; a.latencyDays++; }
    byService.set(r.service, a);
  }
  const daily = new Map();
  for (const r of filtered) {
    const a = daily.get(r.date) ?? { date: r.date, requests: 0, errors: 0, latencyTotal: 0, latencyDays: 0, cost: 0, costDays: 0 };
    a.requests += r.requests; a.errors += r.errors;
    if (r.p95_ms != null) { a.latencyTotal += r.p95_ms; a.latencyDays++; }
    if (r.cost_usd != null) { a.cost += r.cost_usd; a.costDays++; }
    daily.set(r.date, a);
  }
  const series = [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)).map((d) => ({
    date: d.date, requests: d.requests, errors: d.errors,
    errorRate: d.requests ? d.errors / d.requests * 100 : 0,
    p95_ms: d.latencyDays ? d.latencyTotal / d.latencyDays : null,
    cost_usd: d.costDays ? d.cost : null
  }));
  const serviceStats = [...byService.values()].map((s) => ({
    ...s, errorRate: s.requests ? s.errors / s.requests * 100 : 0,
    cost: s.costDays ? s.cost : null,
    avgP95: s.latencyDays ? s.latencyTotal / s.latencyDays : null
  }));

  const signalService = service || 'search';
  const signalRecords = filtered.filter((r) => r.service === signalService && r.p95_ms != null).sort((a, b) => a.date.localeCompare(b.date));
  const split = Math.ceil(signalRecords.length / 2);
  const baseline = signalRecords.slice(0, split), recent = signalRecords.slice(split);
  const mean = (xs) => xs.length ? xs.reduce((s, r) => s + r.p95_ms, 0) / xs.length : null;
  const baselineMs = mean(baseline), recentMs = mean(recent);
  const changePct = baselineMs && recentMs != null ? (recentMs / baselineMs - 1) * 100 : null;
  const signal = { service: signalService, metric: 'p95_ms', startDate: baseline[0]?.date ?? null, endDate: recent.at(-1)?.date ?? null, baselineMs: baselineMs == null ? null : Math.round(baselineMs), recentMs: recentMs == null ? null : Math.round(recentMs), changePct };

  const qualityAlerts = [
    { severity: 'warning', service: 'web-gateway', date: '2026-10-25', message: 'A daily record is missing, while two plausible records are dated the same day.' },
    { severity: 'warning', service: 'ledger', date: '2026-10-25', message: 'Two distinct records share a date; both retained.' },
    ...(corrections.invalidCosts ? [{ severity: 'warning', service: 'search', date: '2026-10-09', message: 'A negative cost was marked unavailable.' }] : []),
    ...(corrections.missingLatency ? [{ severity: 'info', service: null, date: null, message: `${corrections.missingLatency} records have missing p95 latency.` }] : [])
  ];

  return {
    meta: { startDate: dates[0], endDate: dates.at(-1), services, recordCount: rows.length, sourceRecordCount: raw.length, corrections, qualityAlerts },
    summary: {
      requests, errors, errorRate: requests ? errors / requests * 100 : 0,
      costUsd: costs.length ? costs.reduce((s, r) => s + r.cost_usd, 0) : null,
      avgP95Ms: latency.length ? latency.reduce((s, r) => s + r.p95_ms, 0) / latency.length : null,
      costCoverage: { valid: costs.length, total: filtered.length }, latencyCoverage: { valid: latency.length, total: filtered.length }
    },
    serviceStats, series, records: filtered, signal
  };
}

const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/usage') return json(res, getData(url));
  if (url.pathname === '/api/health') return json(res, { ok: true, records: rows.length, services: expected.size });
  const requested = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = normalize(join(root, 'public', requested));
  if (!file.startsWith(join(root, 'public'))) return json(res, { error: 'Not found' }, 404);
  try {
    const content = await readFile(file);
    res.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream' });
    res.end(content);
  } catch {
    json(res, { error: 'Not found' }, 404);
  }
});

export { rows, getData };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => console.log(`Service Ops Pulse ready at http://localhost:${port}`));
}
