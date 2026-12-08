const $ = (id) => document.getElementById(id);
const service = $('service'), from = $('from'), to = $('to');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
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
  setText('signal-change', `+${Math.round(signal.changePct)}%`);
  setText('signal-detail', `Search p95 averaged ${signal.baselineMs} ms early in October and ${signal.recentMs} ms in the final ten days, alongside a sharp rise in errors.`);
  setText('chart-caption', service.value ? `Daily requests and error rate for ${service.value}` : 'Daily totals for all services in the selected period');
  renderChart(data.series);
  renderServices(data.serviceStats);
}

function renderChart(series) {
  const svg = $('chart'), width = 800, height = 208;
  svg.replaceChildren();
  if (!series.length) { setText('scale-top', '—'); setText('scale-mid', '—'); $('x-labels').replaceChildren(); return; }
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
  for (const p of points) {
    const rect = document.createElementNS(ns, 'rect'); const barHeight = Math.min(height - 4, p.d.errorRate * 8);
    rect.setAttribute('x', p.x - Math.max(2, step * .28)); rect.setAttribute('y', height - barHeight); rect.setAttribute('width', Math.max(4, step * .56)); rect.setAttribute('height', barHeight); rect.setAttribute('rx', '2'); rect.setAttribute('class', 'error-bar'); svg.append(rect);
  }
  const line = document.createElementNS(ns, 'path'); line.setAttribute('class', 'line'); line.setAttribute('d', `M ${points.map((p) => `${p.x} ${p.y}`).join(' L ')}`); svg.append(line);
  for (const p of points) {
    const circle = document.createElementNS(ns, 'circle'); circle.setAttribute('cx', p.x); circle.setAttribute('cy', p.y); circle.setAttribute('r', series.length > 24 ? '2.4' : '3.4'); circle.setAttribute('class', 'point');
    const title = document.createElementNS(ns, 'title'); title.textContent = `${p.d.date}: ${p.d.requests.toLocaleString()} requests, ${p.d.errorRate.toFixed(2)}% errors`; circle.append(title); svg.append(circle);
  }
  const labels = $('x-labels'); labels.replaceChildren();
  const indexes = [...new Set([0, Math.floor((series.length - 1) / 3), Math.floor(2 * (series.length - 1) / 3), series.length - 1])];
  indexes.forEach((i) => { const span = document.createElement('span'); span.textContent = series[i].date.slice(5); labels.append(span); });
}

function renderServices(stats) {
  const list = $('service-list'); list.replaceChildren();
  const max = Math.max(1, ...stats.map((s) => s.requests));
  const sorted = [...stats].sort((a, b) => b.requests - a.requests);
  setText('service-count', String(sorted.length));
  for (const s of sorted) {
    const row = document.createElement('div'); row.className = 'service-row'; row.tabIndex = 0; row.setAttribute('role', 'button'); row.setAttribute('aria-label', `Filter to ${s.service}`);
    const name = document.createElement('span'); name.className = 'service-name'; name.textContent = s.service;
    const track = document.createElement('span'); track.className = 'bar-track'; const fill = document.createElement('span'); fill.className = 'bar-fill'; fill.style.width = `${s.requests / max * 100}%`; track.append(fill);
    const value = document.createElement('span'); value.className = 'service-value'; value.textContent = compact.format(s.requests);
    row.append(name, track, value); row.addEventListener('click', () => { service.value = s.service; refresh(); }); row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); service.value = s.service; refresh(); } }); list.append(row);
  }
}

for (const control of [service, from, to]) control.addEventListener('change', refresh);
$('reset').addEventListener('click', () => { service.value = ''; from.value = '2026-10-01'; to.value = '2026-10-30'; refresh(); });
refresh().catch((error) => { console.error(error); setText('chart-caption', 'Unable to load usage data. Check the local API and refresh.'); });
