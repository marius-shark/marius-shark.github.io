const API = 'https://dataset.api.hub.geosphere.at/v1/station/historical/klima-v2-1d';

const state = {
  stations: [],
  parameters: [],
  selectedStationId: null,
  selectedParams: [],
  rows: [],
  charts: [],
  map: null,
  markers: {},
};

const PALETTE = ['#38bdf8', '#f472b6', '#facc15', '#4ade80', '#fb923c', '#a78bfa', '#f87171', '#2dd4bf'];
const CHART_THEME = {
  text: '#e2e8f0',
  muted: '#94a3b8',
  grid: '#64748b',
  background: '#0f172a',
};

function $(sel) { return document.querySelector(sel); }

function setStatus(msg, isError) {
  const el = $('#status');
  el.textContent = msg || '';
  el.style.color = isError ? '#f87171' : '';
}

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
      } else { field += c; }
    } else if (c === '"') { inQuotes = true; }
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else { field += c; }
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function parseNumber(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (s === '' || s.toLowerCase() === 'nan' || s === 'null') return null;
  const n = s.includes('.') ? Number(s) : Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function toDateInput(d) {
  return d.toISOString().slice(0, 10);
}

function shiftDays(d, days) {
  const c = new Date(d);
  c.setUTCDate(c.getUTCDate() + days);
  return c;
}

async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Request failed (${r.status}) for ${url}`);
  return r.json();
}

async function fetchText(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Request failed (${r.status}) for ${url}`);
  return r.text();
}

async function loadMetadata() {
  const meta = await fetchJson(`${API}/metadata?f=json`);
  state.stations = (meta.stations || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const csv = await fetchText(`${API}/metadata/parameters?f=csv`);
  const rows = parseCsv(csv);
  const header = (rows[0] || []).map(h => h.toLowerCase());
  const iCode = header.findIndex(h => h.includes('parameter'));
  const iShort = header.findIndex(h => h.includes('kurzbeschreibung'));
  const iUnit = header.findIndex(h => h.includes('einheit'));
  state.parameters = rows.slice(1)
    .filter(r => r[iCode] && !r[iCode].endsWith('_flag'))
    .map(r => ({ code: r[iCode], short: r[iShort] || r[iCode], unit: r[iUnit] || '' }));
}

function buildStationUI() {
  const dl = $('#station-list');
  dl.innerHTML = '';
  for (const s of state.stations) {
    const opt = document.createElement('option');
    opt.value = `${s.name} (${s.state})`;
    opt.dataset.id = s.id;
    dl.appendChild(opt);
  }
  const defaultStation = state.stations.find(s => /^Kolm-Saigurn$/i.test(s.name)) || state.stations[0];
  if (defaultStation) selectStation(defaultStation.id);
}

function selectStation(id) {
  state.selectedStationId = id;
  const s = state.stations.find(x => x.id === id);
  if (!s) return;
  $('#station-search').value = `${s.name} (${s.state})`;
  $('#station-info').textContent =
    `${s.name}, ${s.state} · ${s.lat.toFixed(4)}°N ${s.lon.toFixed(4)}°E · ${Math.round(s.altitude)} m a.s.l.`;
  for (const [k, m] of Object.entries(state.markers)) {
    m.setStyle({ radius: +k === id ? 9 : 5, weight: +k === id ? 3 : 1 });
  }
}

function buildParameterUI() {
  const box = $('#parameter-list');
  box.innerHTML = '';
  const byCode = new Map(state.parameters.map(p => [p.code.toLowerCase(), p]));
  const defaultParameters = [
    ['rr', /niederschlag.*24h/i],
    ['tl', /lufttemperatur.*(tagesmittel|mittelwert)/i],
  ];
  const defaultCodes = new Set(defaultParameters.map(([code, re]) => {
    const p = byCode.get(code) || state.parameters.find(x => re.test(x.short));
    return p ? p.code : null;
  }).filter(Boolean));
  for (const p of state.parameters) {
    const label = document.createElement('label');
    label.className = 'd-flex align-items-start gap-2 py-1';
    const cb = document.createElement('input');
    cb.className = 'form-check-input float-none ms-0 mt-1 flex-shrink-0';
    cb.type = 'checkbox';
    cb.value = p.code;
    cb.checked = defaultCodes.has(p.code);
    const code = document.createElement('span');
    code.className = 'code font-monospace';
    code.textContent = p.code;
    const desc = document.createElement('span');
    desc.className = 'small';
    desc.textContent = p.short;
    const unit = document.createElement('span');
    unit.className = 'unit text-secondary small';
    unit.textContent = p.unit;
    label.append(cb, code, desc, unit);
    box.appendChild(label);
  }
  box.addEventListener('change', () => {
    state.selectedParams = [...box.querySelectorAll('input:checked')].map(cb => cb.value);
  });
  state.selectedParams = [...box.querySelectorAll('input:checked')].map(cb => cb.value);

  const search = $('#parameter-search');
  const filterParameters = () => {
    const query = search.value.trim().toLowerCase();
    for (const label of box.querySelectorAll('label')) {
      const matches = label.textContent.toLowerCase().includes(query);
      if (matches) {
        label.style.removeProperty('display');
      } else {
        label.style.setProperty('display', 'none', 'important');
      }
    }
  };
  search.addEventListener('input', filterParameters);
  filterParameters();
}

function initMap() {
  state.map = L.map('map').setView([47.7, 13.8], 6);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(state.map);
  for (const s of state.stations) {
    const m = L.circleMarker([s.lat, s.lon], {
      radius: 5, weight: 1, color: '#38bdf8', fillColor: '#0284c7', fillOpacity: 0.7,
    }).addTo(state.map);
    m.bindTooltip(`${s.name} (${s.state})`);
    m.on('click', () => { selectStation(s.id); loadData(); });
    state.markers[s.id] = m;
  }
}

function setPeriod(days) {
  const end = new Date();
  const start = shiftDays(end, -days);
  $('#start-date').value = toDateInput(start);
  $('#end-date').value = toDateInput(end);
  document.querySelectorAll('.preset-row button').forEach(b => b.classList.toggle('active', +b.dataset.days === days));
}

function parseDataCsv(text, paramCodes) {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const sep = rows[0].some(c => String(c).includes(';')) ? ';' : ',';
  const header = rows[0].map(h => String(h).trim());
  const lower = header.map(h => h.toLowerCase());
  let timeCol = lower.findIndex(h => /zeit|time|date|datum/i.test(h));
  if (timeCol < 0) timeCol = lower.findIndex((h, i) => i > 0 && /^\d{4}-\d{2}-\d{2}/.test(String(rows[1][i] || '')));
  const stationCol = lower.findIndex(h => /station/i.test(h));
  const paramCols = {};
  for (const code of paramCodes) {
    const idx = lower.findIndex(h => h === code.toLowerCase());
    if (idx >= 0) paramCols[code] = idx;
  }
  const longParamCol = lower.findIndex(h => /parameter|param/i.test(h));
  const longValueCol = lower.findIndex(h => /value|wert|messwert/i.test(h));
  const out = [];
  if (Object.keys(paramCols).length > 0) {
    for (const r of rows.slice(1)) {
      if (!r[timeCol]) continue;
      const values = {};
      for (const [code, idx] of Object.entries(paramCols)) values[code] = parseNumber(r[idx]);
      out.push({ time: String(r[timeCol]).trim(), station: stationCol >= 0 ? String(r[stationCol]) : '', values });
    }
  } else if (longParamCol >= 0 && longValueCol >= 0) {
    for (const r of rows.slice(1)) {
      if (!r[timeCol]) continue;
      const code = String(r[longParamCol]).trim();
      if (!paramCodes.some(c => c.toLowerCase() === code.toLowerCase())) continue;
      let row = out.find(x => x.time === String(r[timeCol]).trim());
      if (!row) { row = { time: String(r[timeCol]).trim(), station: stationCol >= 0 ? String(r[stationCol]) : '', values: {} }; out.push(row); }
      row.values[paramCodes.find(c => c.toLowerCase() === code.toLowerCase())] = parseNumber(r[longValueCol]);
    }
  }
  out.sort((a, b) => a.time < b.time ? -1 : 1);
  return out;
}

function fmt(n, digits = 1) {
  return n === null || !Number.isFinite(n) ? '—' : n.toFixed(digits);
}

function renderStats(paramCodes) {
  const box = $('#stats');
  box.innerHTML = '';
  for (const code of paramCodes) {
    const p = state.parameters.find(x => x.code === code);
    const vals = state.rows.map(r => r.values[code]).filter(v => v !== null && v !== undefined);
    const card = document.createElement('div');
    card.className = 'card stat-card h-100';
    const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    card.innerHTML =
      `<div class="card-body">` +
        `<div class="name text-secondary small">${p ? p.short : code} (${code})${p && p.unit ? ' · ' + p.unit : ''}</div>` +
        `<div class="value h4 mb-1">${vals.length ? fmt(mean) : '—'}</div>` +
        `<div class="detail text-secondary small">min ${vals.length ? fmt(Math.min(...vals)) : '—'} · max ${vals.length ? fmt(Math.max(...vals)) : '—'} · n=${vals.length}</div>` +
      `</div>`;
    box.appendChild(card);
  }
}

function renderCharts(paramCodes) {
  const host = $('#charts');
  host.innerHTML = '';
  for (const c of state.charts) c.destroy();
  state.charts = [];
  const labels = state.rows.map(r => r.time.slice(0, 10));
  paramCodes.forEach((code, i) => {
    const p = state.parameters.find(x => x.code === code);
    const isPrecip = /niederschlag/i.test(p ? p.short : '') || (p && p.unit === 'mm');
    const card = document.createElement('div');
    card.className = 'card chart-card h-100';
    const body = document.createElement('div');
    body.className = 'card-body';
    const h = document.createElement('h3');
    h.className = 'h6 card-title';
    h.textContent = `${p ? p.short : code} — ${code}${p && p.unit ? ' (' + p.unit + ')' : ''}`;
    const canvas = document.createElement('canvas');
    body.append(h, canvas);
    card.appendChild(body);
    host.appendChild(card);
    const chart = new Chart(canvas.getContext('2d'), {
      type: isPrecip ? 'bar' : 'line',
      data: {
        labels,
        datasets: [{
          label: code,
          data: state.rows.map(r => r.values[code] ?? null),
          borderColor: PALETTE[i % PALETTE.length],
          backgroundColor: PALETTE[i % PALETTE.length] + 'CC',
          borderWidth: 2,
          pointRadius: labels.length > 120 ? 0 : 3,
          pointBackgroundColor: PALETTE[i % PALETTE.length],
          pointBorderColor: CHART_THEME.background,
          spanGaps: false,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: true,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: {
            ticks: { maxTicksLimit: 12, autoSkip: true, color: CHART_THEME.text },
            grid: { color: CHART_THEME.grid },
            border: { color: CHART_THEME.muted },
          },
          y: {
            ticks: { color: CHART_THEME.text },
            grid: { color: CHART_THEME.grid },
            border: { color: CHART_THEME.muted },
            title: {
              display: !!(p && p.unit),
              text: p ? p.unit : '',
              color: CHART_THEME.text,
            },
          },
        },
        plugins: {
          legend: { display: false, labels: { color: CHART_THEME.text } },
          tooltip: {
            backgroundColor: CHART_THEME.background,
            titleColor: CHART_THEME.text,
            bodyColor: CHART_THEME.text,
            borderColor: CHART_THEME.muted,
            borderWidth: 1,
          },
        },
      },
    });
    state.charts.push(chart);
  });
}

function renderTable(paramCodes) {
  const thead = $('#data-table thead');
  const tbody = $('#data-table tbody');
  thead.innerHTML = '';
  tbody.innerHTML = '';
  const trh = document.createElement('tr');
  trh.innerHTML = '<th>Date (UTC)</th>' + paramCodes.map(c => {
    const p = state.parameters.find(x => x.code === c);
    return `<th>${c}${p && p.unit ? ' [' + p.unit + ']' : ''}</th>`;
  }).join('');
  thead.appendChild(trh);
  for (const r of state.rows.slice(0, 500)) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${r.time.slice(0, 10)}</td>` + paramCodes.map(c => `<td>${fmt(r.values[c])}</td>`).join('');
    tbody.appendChild(tr);
  }
}

function renderCsvDownload(paramCodes) {
  const lines = ['date,' + paramCodes.join(',')];
  for (const r of state.rows) {
    lines.push(r.time.slice(0, 10) + ',' + paramCodes.map(c => r.values[c] ?? '').join(','));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const link = $('#csv-link');
  link.href = URL.createObjectURL(blob);
  link.classList.remove('hidden');
}

async function loadData() {
  if (!state.selectedStationId) return;
  const params = state.selectedParams;
  if (!params.length) { setStatus('Select at least one parameter.', true); return; }
  const start = $('#start-date').value;
  const end = $('#end-date').value;
  if (!start || !end) { setStatus('Choose a start and end date.', true); return; }
  setStatus('Loading…');
  $('#load-btn').disabled = true;
  try {
    const url = `${API}?output_format=csv&parameters=${encodeURIComponent(params.join(','))}` +
      `&station_ids=${state.selectedStationId}&start=${start}T00:00&end=${end}T23:59`;
    const text = await fetchText(url);
    state.rows = parseDataCsv(text, params);
    if (!state.rows.length) {
      setStatus('No data returned for this station/period/parameter combination.', true);
    } else {
      const s = state.stations.find(x => x.id === state.selectedStationId);
      setStatus(`${state.rows.length} daily values loaded for ${s ? s.name : 'station ' + state.selectedStationId} (${start} → ${end}).`);
    }
    renderStats(params);
    renderCharts(params);
    renderTable(params);
    renderCsvDownload(params);
  } catch (e) {
    setStatus(String(e.message || e), true);
  } finally {
    $('#load-btn').disabled = false;
  }
}

async function init() {
  setPeriod(30);
  document.querySelectorAll('.preset-row button').forEach(b =>
    b.addEventListener('click', () => setPeriod(+b.dataset.days)));
  $('#start-date').addEventListener('change', () => document.querySelectorAll('.preset-row button').forEach(x => x.classList.remove('active')));
  $('#end-date').addEventListener('change', () => document.querySelectorAll('.preset-row button').forEach(x => x.classList.remove('active')));
  $('#load-btn').addEventListener('click', loadData);
  $('#station-search').addEventListener('change', () => {
    const v = $('#station-search').value;
    const opt = [...$('#station-list').options].find(o => o.value === v);
    if (opt) { selectStation(+opt.dataset.id); loadData(); }
  });
  try {
    setStatus('Loading station and parameter metadata…');
    await loadMetadata();
    buildStationUI();
    buildParameterUI();
    initMap();
    setStatus('');
    await loadData();
  } catch (e) {
    setStatus('Failed to initialise: ' + (e.message || e), true);
  }
}

document.addEventListener('DOMContentLoaded', init);
