const $ = (id) => document.getElementById(id);
const service = $('service'), from = $('from'), to = $('to');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const sortBy = $('sort-by'), sortDirection = $('sort-direction');
let latestStats = [];
function setText(id, value) { $(id).textContent = value; }

async function refresh() {
  if (from.value && to.value && from.value > to.value) {
    to.setCustomValidity('End date must be on or after the start date.');
    to.reportValidity();
    return;
  }
  to.setCustomValidity('');
  const params = new URLSearchParams();
  if (service.value) params.set('service', service.value);
  if (from.value) params.set('from', from.value);
  if (to.value) params.set('to', to.value);
  const response = await fetch(`/api/usage?${params}`);
  if (!response.ok) throw new Error(`Usage API returned ${response.status}`);
  const data = await response.json();
  if (!service.options.length || service.options.length === 1) {
    for (const name of data.meta.services) {
      const option = document.createElement('option'); option.value = name; option.textContent = name; service.append(option);
    }
  }
  setText('requests', compact.format(data.summary.requests));
  setText('errors', `${data.summary.errorRate.toFixed(2)}%`);
  setText('error-count', `${compact.format(data.summary.errors)} errors recorded`);
  setText('cost', data.summary.costUsd == null ? '—' : money.format(data.summary.costUsd));
  setText('coverage', `${data.summary.costCoverage.valid} of ${data.summary.costCoverage.total} daily records`);
  const signal = data.signal;
  setText('signal-title', `${signal.service} latency trend`);
  setText('signal-period', signal.startDate && signal.endDate ? `P95 LATENCY · ${signal.startDate.slice(5)} — ${signal.endDate.slice(5)}` : 'P95 LATENCY · SELECTED PERIOD');
  if (signal.changePct == null) {
    setText('signal-change', '—');
    setText('signal-detail', 'Not enough valid latency readings in the selected range to compare two periods.');
  } else {
    const direction = signal.changePct > 0 ? 'increased' : signal.changePct < 0 ? 'decreased' : 'was unchanged';
    setText('signal-change', `${signal.changePct > 0 ? '+' : ''}${Math.round(signal.changePct)}%`);
    setText('signal-detail', `Average daily p95 ${direction} from ${signal.baselineMs} ms to ${signal.recentMs} ms across the selected range.`);
  }
  setText('chart-caption', service.value ? `Daily requests for ${service.value}` : 'Daily requests across selected services');
  const qualityAlerts = Array.isArray(data.meta?.qualityAlerts) ? data.meta.qualityAlerts : null;
  renderQuality(qualityAlerts, service.value);
  renderChart(data.series);
  latestStats = data.serviceStats;
  renderServices(latestStats);
}

function renderQuality(alerts, selectedService) {
  if (!Array.isArray(alerts)) {
    const panel = $('quality'), list = $('quality-list');
    panel.hidden = false;
    list.replaceChildren();
    setText('quality-count', 'API response is missing quality notes');
    const li = document.createElement('li');
    li.textContent = 'Restart the server so it loads the current data API, then refresh this page.';
    list.append(li);
    return;
  }
  const visible = alerts.filter((item) => !item.service || !selectedService || item.service === selectedService);
  const panel = $('quality'), list = $('quality-list'); list.replaceChildren();
  panel.hidden = visible.length === 0;
  setText('quality-count', visible.length ? `${visible.length} item${visible.length === 1 ? '' : 's'} to review` : 'No known issues in this view');
  for (const item of visible) {
    const li = document.createElement('li');
    const serviceName = item.service ? `${item.service}${item.date ? ` · ${item.date}` : ''}: ` : '';
    li.textContent = serviceName + item.message;
    list.append(li);
  }
}

function renderChart(series) {
  const svg = $('chart'), width = 800, height = 208;
  svg.replaceChildren();
  if (!series.length) { setText('scale-top', '—'); setText('scale-mid', '—'); setText('scale-bottom', '0'); $('x-labels').replaceChildren(); renderErrorTrend([]); return; }
  const ns = 'http://www.w3.org/2000/svg';
  const values = series.map((x) => x.requests);
  const min = Math.min(...values), max = Math.max(...values);
  const spread = max - min;
  const pad = Math.max(spread * .16, max * .025, 1);
  const lower = Math.max(0, min - pad), upper = max + pad;
  const range = Math.max(1, upper - lower);
  const yFor = (value) => 8 + (upper - value) / range * (height - 24);
  setText('scale-top', compact.format(upper));
  setText('scale-mid', compact.format((upper + lower) / 2));
  setText('scale-bottom', compact.format(lower));
  const points = series.map((d, i) => ({ x: series.length === 1 ? width / 2 : i * width / (series.length - 1), y: yFor(d.requests), d }));
  const defs = document.createElementNS(ns, 'defs');
  const lineGradient = document.createElementNS(ns, 'linearGradient');
  lineGradient.setAttribute('id', 'requests-gradient'); lineGradient.setAttribute('x1', '0'); lineGradient.setAttribute('y1', '0'); lineGradient.setAttribute('x2', '1'); lineGradient.setAttribute('y2', '0');
  for (const [offset, color] of [['0%', '#7183e3'], ['52%', '#5367c9'], ['100%', '#493eaa']]) {
    const stop = document.createElementNS(ns, 'stop'); stop.setAttribute('offset', offset); stop.setAttribute('stop-color', color); lineGradient.append(stop);
  }
  defs.append(lineGradient);
  const areaGradient = document.createElementNS(ns, 'linearGradient');
  areaGradient.setAttribute('id', 'requests-area-gradient'); areaGradient.setAttribute('x1', '0'); areaGradient.setAttribute('y1', '0'); areaGradient.setAttribute('x2', '0'); areaGradient.setAttribute('y2', '1');
  for (const [offset, opacity] of [['0%', '.20'], ['100%', '0']]) {
    const stop = document.createElementNS(ns, 'stop'); stop.setAttribute('offset', offset); stop.setAttribute('stop-color', '#6879db'); stop.setAttribute('stop-opacity', opacity); areaGradient.append(stop);
  }
  defs.append(areaGradient); svg.append(defs);
  const path = document.createElementNS(ns, 'path'); path.setAttribute('class', 'area'); path.setAttribute('d', `M ${points[0].x} ${height} L ${points.map((p) => `${p.x} ${p.y}`).join(' L ')} L ${points.at(-1).x} ${height} Z`); svg.append(path);
  const step = width / Math.max(series.length, 1);
  const line = document.createElementNS(ns, 'path'); line.setAttribute('class', 'line'); line.setAttribute('d', `M ${points.map((p) => `${p.x} ${p.y}`).join(' L ')}`); svg.append(line);
  for (const p of points) {
    const circle = document.createElementNS(ns, 'circle'); circle.setAttribute('cx', p.x); circle.setAttribute('cy', p.y); circle.setAttribute('r', series.length > 24 ? '2.4' : '3.4'); circle.setAttribute('class', 'point');
    const title = document.createElementNS(ns, 'title'); title.textContent = `${p.d.date}: ${p.d.requests.toLocaleString()} requests, ${p.d.errorRate.toFixed(2)}% errors`; circle.append(title); svg.append(circle);
  }
  renderErrorTrend(series);
  const labels = $('x-labels'); labels.replaceChildren();
  const indexes = [...new Set([0, Math.floor((series.length - 1) / 3), Math.floor(2 * (series.length - 1) / 3), series.length - 1])];
  indexes.forEach((i) => { const span = document.createElement('span'); span.textContent = series[i].date.slice(5); labels.append(span); });
}

function renderErrorTrend(series) {
  const spark = $('error-spark'); spark.replaceChildren();
  if (!series.length) { setText('error-rate-latest', '—'); setText('error-date-start', '—'); setText('error-date-end', '—'); return; }
  const max = Math.max(.01, ...series.map((x) => x.errorRate));
  const values = series.map((x) => x.errorRate);
  const width = 400, height = 42, ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', `0 0 ${width} ${height}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  const points = values.map((value, i) => `${series.length === 1 ? width / 2 : i * width / (series.length - 1)},${height - 3 - value / max * (height - 6)}`);
  const path = document.createElementNS(ns, 'path'); path.setAttribute('d', `M ${points.join(' L ')}`); svg.append(path); spark.append(svg);
  const latest = series.at(-1); setText('error-rate-latest', `${latest.errorRate.toFixed(2)}%`);
  setText('error-date-start', series[0].date.slice(5)); setText('error-date-end', latest.date.slice(5));
  spark.setAttribute('aria-label', `Error rate from ${series[0].date}: ${values[0].toFixed(2)} percent to ${latest.date}: ${latest.errorRate.toFixed(2)} percent`);
}

function renderServices(stats) {
  const list = $('service-list'); list.replaceChildren();
  const metric = sortBy.value;
  const direction = sortDirection.dataset.direction === 'asc' ? 1 : -1;
  const sorted = [...stats].sort((a, b) => {
    const av = metric === 'service' ? a.service : a[metric] ?? -Infinity;
    const bv = metric === 'service' ? b.service : b[metric] ?? -Infinity;
    return (typeof av === 'string' ? av.localeCompare(bv) : av - bv) * direction;
  });
  const values = sorted.map((s) => metric === 'service' ? 0 : s[metric] ?? 0);
  const max = Math.max(1, ...values);
  setText('service-count', String(sorted.length));
  const captions = { requests: 'requests', errorRate: 'error rate', cost: 'cost', avgP95: 'average p95 latency', service: 'service name' };
  setText('sort-caption', `Sorted by ${captions[metric]} · ${direction === 1 ? 'ascending' : 'descending'}`);
  for (const s of sorted) {
    const row = document.createElement('div'); row.className = 'service-row'; row.tabIndex = 0; row.setAttribute('role', 'button'); row.setAttribute('aria-label', `Filter to ${s.service}`);
    const name = document.createElement('span'); name.className = 'service-name'; name.textContent = s.service;
    const sortValue = metric === 'service' ? 0 : s[metric] ?? 0;
    const track = document.createElement('span'); track.className = 'bar-track'; const fill = document.createElement('span'); fill.className = 'bar-fill'; fill.style.width = `${metric === 'service' ? 0 : sortValue / max * 100}%`; track.append(fill);
    const value = document.createElement('span'); value.className = 'service-value';
    value.textContent = metric === 'service' ? '—' : metric === 'errorRate' ? `${sortValue.toFixed(2)}%` : metric === 'cost' ? (s.cost == null ? 'n/a' : money.format(s.cost)) : metric === 'avgP95' ? (s.avgP95 == null ? 'n/a' : `${Math.round(s.avgP95)} ms`) : compact.format(s.requests);
    row.append(name, track, value); row.addEventListener('click', () => { service.value = s.service; refresh(); }); row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); service.value = s.service; refresh(); } }); list.append(row);
  }
}

for (const control of [service, from, to]) control.addEventListener('change', refresh);
sortBy.addEventListener('change', () => renderServices(latestStats));
sortDirection.dataset.direction = 'desc';
sortDirection.addEventListener('click', () => { sortDirection.dataset.direction = sortDirection.dataset.direction === 'desc' ? 'asc' : 'desc'; sortDirection.textContent = sortDirection.dataset.direction === 'desc' ? '↓' : '↑'; sortDirection.setAttribute('aria-label', `Sort ${sortDirection.dataset.direction === 'desc' ? 'descending' : 'ascending'}`); renderServices(latestStats); });
$('quality-toggle').addEventListener('click', () => { const list = $('quality-list'); const expanded = $('quality-toggle').getAttribute('aria-expanded') === 'true'; list.hidden = expanded; $('quality-toggle').setAttribute('aria-expanded', String(!expanded)); $('quality-toggle').textContent = expanded ? 'Show' : 'Hide'; });
$('reset').addEventListener('click', () => { service.value = ''; from.value = '2026-10-01'; to.value = '2026-10-30'; refresh(); });
refresh().catch((error) => { console.error(error); setText('chart-caption', 'Unable to load usage data. Check the local API and refresh.'); });
