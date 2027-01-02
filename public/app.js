/* Monitor Enel RJ v6.4 — Ultra-Lean Edge, Eco 4G Blackout Mode & O(1) Lookups */

const CLOUDFLARE_API = 'https://enel-rj-monitor.ryanmarinho.workers.dev';
const CLOUD_RAW_BASE = 'https://raw.githubusercontent.com/ryanmarinho/enel-rj-monitor/data';
const POLL_MS = 5 * 60 * 1000;

function hasBackendApi() {
  return state.mode === 'local-sqlite' || state.mode === 'cloudflare-d1';
}

function apiUrl(path) {
  return state.mode === 'cloudflare-d1' ? `${CLOUDFLARE_API}${path}` : `.${path}`;
}

function restoreModeBadge() {
  if (state.mode === 'cloudflare-d1') updateLiveBadge('Cloudflare 24/7 • 5 min', 'local');
  else if (state.mode === 'local-sqlite') updateLiveBadge('Local SQLite • 5 min', 'local');
  else updateLiveBadge('Nuvem GitHub • 5 min', 'cloud');
}

const BUCKET_META = [
  { key: 'lt1h', label: 'Abaixo de 1 hora', color: '#38bdf8' },
  { key: 'h1_3', label: 'de 1 a 3 horas', color: '#facc15' },
  { key: 'h3_6', label: 'de 3 a 6 horas', color: '#fb923c' },
  { key: 'h6_12', label: 'de 6 a 12 horas', color: '#f97316' },
  { key: 'h12_24', label: 'de 12 a 24 horas', color: '#ef4444' },
  { key: 'h24_48', label: 'de 24 a 48 horas', color: '#dc2626' },
  { key: 'gt48h', label: 'Acima de 48 horas', color: '#7f1d1d' }
];

const RISK_LABEL = {
  baixo: 'Risco Baixo',
  moderado: 'Risco Moderado',
  alto: 'Risco Alto',
  critico: 'Risco Crítico'
};

const LS = {
  theme: 'enelrj_theme',
  eco: 'enelrj_eco_v1',
  favorites: 'enelrj_favorites_v1',
  homeFav: 'enelrj_home_fav_v1',
  diary: 'enelrj_diary_v1',
  notify: 'enelrj_notify_v1',
  lastSnap: 'enelrj_last_snapshot_v2',
  lastOcc: 'enelrj_last_occ_v2'
};

const MAP_LAYERS = {
  pct: {
    title: '% Interrupções',
    steps: [
      { max: 0, color: '#cbd5e1', label: '0% Normal' },
      { max: 1, color: '#7dd3fc', label: '0 – 1%' },
      { max: 5, color: '#fde047', label: '1 – 5%' },
      { max: 15, color: '#fb923c', label: '5 – 15%' },
      { max: 30, color: '#f97316', label: '15 – 30%' },
      { max: 50, color: '#ef4444', label: '30 – 50%' },
      { max: Infinity, color: '#991b1b', label: '+50%' }
    ],
    value: m => m?.pctInterrompidos || 0
  },
  clients: {
    title: 'Clientes sem luz',
    steps: [
      { max: 0, color: '#cbd5e1', label: '0 Normal' },
      { max: 50, color: '#7dd3fc', label: '1 – 50' },
      { max: 250, color: '#fde047', label: '51 – 250' },
      { max: 1000, color: '#fb923c', label: '251 – 1k' },
      { max: 3000, color: '#f97316', label: '1k – 3k' },
      { max: 8000, color: '#ef4444', label: '3k – 8k' },
      { max: Infinity, color: '#991b1b', label: '+8.000' }
    ],
    value: m => m?.clientesSemLuz || 0
  },
  crit6h: {
    title: 'Ocorr. Críticas ≥6h',
    steps: [
      { max: 0, color: '#cbd5e1', label: '0 Normal' },
      { max: 5, color: '#7dd3fc', label: '1 – 5' },
      { max: 15, color: '#fde047', label: '6 – 15' },
      { max: 35, color: '#fb923c', label: '16 – 35' },
      { max: 65, color: '#f97316', label: '36 – 65' },
      { max: 100, color: '#ef4444', label: '66 – 100' },
      { max: Infinity, color: '#991b1b', label: '+100' }
    ],
    value: m => m?.criticas6h || 0
  },
  load: {
    title: 'Clientes / Equipe',
    steps: [
      { max: 0, color: '#cbd5e1', label: '0 Normal' },
      { max: 25, color: '#7dd3fc', label: '1 – 25' },
      { max: 75, color: '#fde047', label: '26 – 75' },
      { max: 150, color: '#fb923c', label: '76 – 150' },
      { max: 300, color: '#f97316', label: '151 – 300' },
      { max: 600, color: '#ef4444', label: '301 – 600' },
      { max: Infinity, color: '#991b1b', label: '+600/eq' }
    ],
    value: m => m?.clientesPorEquipe || 0
  }
};

const state = {
  mode: 'detecting',
  snapshot: null,
  occurrences: [],
  historyPoints: [],
  rawHistory24h: [],
  compareCity: '',
  comparePoints: [],
  historyRange: '24h',
  selectedMunicipio: null,
  selectedBairro: null,
  selectedRegionFilter: '',
  favorites: [],
  homeFavId: '',
  diary: [],
  lastFetchAt: 0,
  notifyEnabled: false,
  prevFavCounts: new Map(),
  activeTab: 'mapa',
  mobileTab: 'resumo',
  occPageLimit: 60,
  occFilters: { q: '', type: '', bucket: '', quick: 'all', sort: 'afetados' },
  citiesFilters: { q: '', region: '', sort: 'semLuz', onlyAffected: false },
  mapLayerMode: 'pct',
  showHotspots: true,
  radarOn: false,
  radarHost: '',
  radarFrames: [],
  radarIdx: 0,
  radarLayer: null,
  radarTimer: null,
  nextRefreshAt: Date.now() + POLL_MS,
  map: null,
  baseTiles: null,
  municipiosGeo: null,
  municipiosLayer: null,
  hotspotsLayer: null,
  bairrosCache: new Map(),
  bairrosLayer: null,
  gpsMarker: null,
  chartTimeline: null,
  chartTopCities: null,
  chartRegions: null,
  chartHourly: null,
  analytics: null,
  lastSnapEtag: '',
  lastOccEtag: '',
  lastCheckedAt: null,
  lastSavedEnelUpdate: '',
  dirty: { cidades: true, ocorrencias: true, historico: true, diario: true },
  munByNorm: new Map(),
  ecoMode: false,
  occLoaded: false,
  occPromise: null,
  chartJsPromise: null,
  deferredInstallPrompt: null
};

function getPollIntervalMs() {
  return state.ecoMode ? 15 * 60 * 1000 : POLL_MS;
}

function rebuildSnapshotIndexes() {
  state.munByNorm = new Map();
  for (const m of state.snapshot?.municipalities || []) {
    state.munByNorm.set(normalize(m.municipio), m);
  }
}

function initEcoMode() {
  const saved = localStorage.getItem(LS.eco);
  state.ecoMode = saved !== null ? saved === '1' : Boolean(navigator.connection?.saveData);
  applyEcoMode(false);
}

function applyEcoMode(notify = false) {
  const btn = $('btn-eco');
  if (btn) {
    btn.classList.toggle('is-eco-on', state.ecoMode);
    btn.setAttribute('aria-pressed', String(state.ecoMode));
    btn.title = state.ecoMode
      ? 'Modo Economia 4G ATIVO (clique para voltar ao mapa completo)'
      : 'Ativar Modo Economia 4G/5G (sem tiles de mapa, ideal em apagão)';
  }
  const mapEl = $('leaflet-map');
  if (mapEl) mapEl.classList.toggle('is-eco-map', state.ecoMode);

  if (state.map && state.baseTiles) {
    if (state.ecoMode) {
      if (state.map.hasLayer(state.baseTiles)) state.map.removeLayer(state.baseTiles);
      if (state.radarOn) toggleRainRadar();
    } else if (!state.map.hasLayer(state.baseTiles)) {
      state.baseTiles.addTo(state.map);
    }
  }
  if (notify) {
    showToast(
      state.ecoMode
        ? '🌿 Modo Economia 4G ativado: mapa vetorial sem tiles PNG e menor uso de dados/bateria.'
        : 'Modo completo restaurado (tiles de mapa e atualização a cada 5 min).'
    );
  }
}

function ensureChartJs() {
  if (typeof Chart !== 'undefined') return Promise.resolve(true);
  if (state.chartJsPromise) return state.chartJsPromise;
  state.chartJsPromise = new Promise(resolve => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js';
    s.crossOrigin = '';
    s.async = true;
    s.onload = () => resolve(true);
    s.onerror = () => { state.chartJsPromise = null; resolve(false); };
    document.head.appendChild(s);
  });
  return state.chartJsPromise;
}

const $ = id => document.getElementById(id);

const _normCache = new Map();
function normalize(str) {
  const key = String(str || '');
  const hit = _normCache.get(key);
  if (hit !== undefined) return hit;
  const val = key
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase();
  if (_normCache.size >= 2500) _normCache.clear();
  _normCache.set(key, val);
  return val;
}

function fmtInt(n) {
  return (Number(n) || 0).toLocaleString('pt-BR');
}

function fmtPct(n) {
  return `${(Number(n) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

function fmtHours(h) {
  const num = Number(h) || 0;
  const hrs = Math.floor(num);
  const mins = Math.round((num - hrs) * 60);
  if (hrs <= 0) return `${mins} min`;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

function fmtDurationMs(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function fmtDurationShortMs(ms) {
  const mins = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function fmtDateTimeBR(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isScheduled(tp) {
  const t = normalize(tp);
  return t.includes('programad') && !t.includes('nao programad');
}

function bucketForHours(h) {
  const n = Number(h) || 0;
  if (n < 1) return 'lt1h';
  if (n < 3) return 'h1_3';
  if (n < 6) return 'h3_6';
  if (n < 12) return 'h6_12';
  if (n < 24) return 'h12_24';
  if (n < 48) return 'h24_48';
  return 'gt48h';
}

function colorForPct(pct) {
  const p = Number(pct) || 0;
  if (p <= 0) return '#cbd5e1';
  if (p <= 1) return '#7dd3fc';
  if (p <= 5) return '#fde047';
  if (p <= 15) return '#fb923c';
  if (p <= 30) return '#f97316';
  if (p <= 50) return '#ef4444';
  return '#991b1b';
}

function colorForBairroAffected(count) {
  const c = Number(count) || 0;
  if (c <= 0) return '#cbd5e1';
  if (c <= 10) return '#7dd3fc';
  if (c <= 50) return '#fde047';
  if (c <= 150) return '#fb923c';
  if (c <= 400) return '#f97316';
  if (c <= 1000) return '#ef4444';
  return '#991b1b';
}

function colorForLayerValue(layerKey, val) {
  const cfg = MAP_LAYERS[layerKey] || MAP_LAYERS.pct;
  const n = Number(val) || 0;
  for (const s of cfg.steps) {
    if (n <= s.max) return s.color;
  }
  return '#991b1b';
}

function fmtCompactInt(n) {
  const v = Number(n) || 0;
  if (v >= 1000) return `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}k`;
  return String(v);
}

function fmtRelativeAge(iso) {
  const ts = Date.parse(iso || '');
  if (!Number.isFinite(ts)) return '';
  const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (mins < 1) return 'agora';
  if (mins < 60) return `há ${mins} min`;
  const h = Math.floor(mins / 60);
  const rm = mins % 60;
  return `há ${h}h${rm ? ` ${rm}m` : ''}`;
}

function debounce(fn, ms = 150) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

function showToast(msg) {
  const box = $('toast-container');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

/* ========================================================================== */
/*                              THEME & PWA                                   */
/* ========================================================================== */

function initTheme() {
  const saved = localStorage.getItem(LS.theme);
  applyTheme(saved || 'light');
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(LS.theme, theme);
  const isDark = theme === 'dark';
  $('icon-sun').toggleAttribute('hidden', !isDark);
  $('icon-moon').toggleAttribute('hidden', isDark);
  if (state.snapshot) renderCharts();
}

function registerPwa() {
  if ('serviceWorker' in navigator) {
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      location.reload();
    });
    navigator.serviceWorker.register('./sw.js').then(reg => {
      reg.update().catch(() => {});
    }).catch(() => {});
  }
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    $('btn-install').hidden = false;
  });
  $('btn-install').addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    const res = await state.deferredInstallPrompt.userChoice;
    if (res.outcome === 'accepted') $('btn-install').hidden = true;
    state.deferredInstallPrompt = null;
  });
}

/* ========================================================================== */
/*                           DATA & PERSISTENCE LAYER                         */
/* ========================================================================== */

async function fetchJsonWithTimeout(url, timeoutMs = 8000, options = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(t);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    clearTimeout(t);
    throw err;
  }
}

function syncHealthMetaBackground() {
  if (state.mode !== 'cloudflare-d1') return;
  fetchJsonWithTimeout(`${CLOUDFLARE_API}/api/health`, 4000).then(cf => {
    if (!cf?.ok) return;
    if (cf.collectedAt) state.lastCheckedAt = cf.collectedAt;
    if (cf.nextPollInMs > 0) state.nextRefreshAt = Date.now() + cf.nextPollInMs + 2500;
    updateDataAgeBadge();
  }).catch(() => {});
}

async function detectMode() {
  // 1. On production GitHub Pages, assume Cloudflare 24/7 immediately (eliminates serial RTT waterfall!)
  if (location.hostname.endsWith('.github.io')) {
    state.mode = 'cloudflare-d1';
    restoreModeBadge();
    $('diary-sync-status').textContent = 'Cloudflare D1 (PC + Android)';
    syncHealthMetaBackground();
    return;
  }

  // 2. If running on localhost / LAN, prefer local SQLite daemon when available
  try {
    const health = await fetchJsonWithTimeout('./api/health', 2000);
    if (health?.ok && health.mode === 'local-sqlite') {
      state.mode = 'local-sqlite';
      restoreModeBadge();
      if (health.nextPollInMs > 0) {
        state.nextRefreshAt = Date.now() + health.nextPollInMs + 2500;
      }
      $('diary-sync-status').textContent = 'SQLite + Navegador';
      return;
    }
  } catch {}

  // 3. Connect to 24/7 Cloudflare Workers + D1 Edge API
  state.mode = 'cloudflare-d1';
  restoreModeBadge();
  $('diary-sync-status').textContent = 'Cloudflare D1 (PC + Android)';
  syncHealthMetaBackground();
}

function updateLiveBadge(text, kind) {
  const pill = $('live-pill');
  pill.classList.remove('is-cloud', 'is-offline');
  if (kind === 'cloud') pill.classList.add('is-cloud');
  if (kind === 'offline') pill.classList.add('is-offline');
  $('mode-label').textContent = text;
}

async function fetchFreshestCloudJson(filename, preferZeroCache = false) {
  const bust = `?t=${Date.now()}`;
  const requests = [
    fetchJsonWithTimeout(`${CLOUD_RAW_BASE}/${filename}${bust}`, 10000),
    fetchJsonWithTimeout(`./data/${filename}${bust}`, 10000)
  ];
  // Use GitHub Contents Raw API (60s cache vs 300s Fastly CDN) for latest.json or manual refresh
  if (preferZeroCache || filename === 'latest.json') {
    requests.unshift(
      fetchJsonWithTimeout(
        `https://api.github.com/repos/ryanmarinho/enel-rj-monitor/contents/${filename}?ref=data`,
        10000,
        { headers: { Accept: 'application/vnd.github.raw+json' } }
      )
    );
  }
  const results = await Promise.allSettled(requests);
  const valid = results.filter(r => r.status === 'fulfilled' && r.value).map(r => r.value);
  if (!valid.length) throw new Error(`Falha ao carregar ${filename}`);
  const tsOf = obj => Date.parse(obj?.meta?.collectedAt || obj?.collectedAt || obj?.updatedAt || 0) || 0;
  return valid.reduce((best, cur) => (tsOf(cur) > tsOf(best) ? cur : best), valid[0]);
}

async function fetchJsonWithEtag(url, timeoutMs, prevEtag) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const headers = prevEtag ? { 'If-None-Match': prevEtag } : {};
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(timer);
    const etag = res.headers.get('etag') || prevEtag || '';
    if (res.status === 304) return { notModified: true, etag, data: null };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { notModified: false, etag, data: await res.json() };
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function ensureOccurrencesLoaded(force = false) {
  if (!force && state.occLoaded && state.occurrences.length > 0) return;
  if (state.occPromise && !force) return state.occPromise;
  state.occPromise = (async () => {
    try {
      if (hasBackendApi()) {
        const occRes = await fetchJsonWithEtag(apiUrl('/api/occurrences'), 12000, force ? '' : state.lastOccEtag);
        if (!occRes.notModified && occRes.data) {
          state.occurrences = occRes.data.items || [];
          state.lastOccEtag = occRes.etag;
          try { localStorage.setItem(LS.lastOcc, JSON.stringify(state.occurrences.slice(0, 600))); } catch {}
        }
      } else {
        const occ = await fetchFreshestCloudJson('occurrences.json', force);
        state.occurrences = occ.items || [];
      }
      state.occLoaded = true;
      state.dirty.ocorrencias = true;
      if (isTabVisible('ocorrencias')) {
        state.dirty.ocorrencias = false;
        renderOccurrences();
      }
      if (state.selectedMunicipio) renderKpis();
    } catch (err) {
      console.warn('Falha ao carregar ocorrências:', err);
    } finally {
      state.occPromise = null;
    }
  })();
  return state.occPromise;
}

async function loadData(forceLive = false) {
  const refreshBtn = $('btn-refresh');
  refreshBtn.classList.add('is-spinning');
  const prevEnelUpdate = state.snapshot?.meta?.enelLastUpdate || '';

  try {
    let histPromise = null;
    let analyticsPromise = null;
    let occPromise = null;
    const needOccNow = forceLive || Boolean(state.selectedMunicipio) || isTabVisible('ocorrencias');

    if (hasBackendApi()) {
      try {
        if (forceLive) {
          showToast(
            state.mode === 'cloudflare-d1'
              ? 'Consultando Enel RJ, ONS, INMET e Clima via Cloudflare Edge...'
              : 'Consultando Enel RJ, INMET e Clima ao vivo...'
          );
          const refRes = await fetchJsonWithTimeout(apiUrl('/api/refresh'), 35000, { method: 'POST' });
          if (refRes?.checkedAt) state.lastCheckedAt = refRes.checkedAt;
          if (refRes?.unchanged && state.snapshot) {
            state.lastFetchAt = Date.now();
            state.nextRefreshAt = Date.now() + getPollIntervalMs();
            updateDataAgeBadge();
            showToast(`Verificado agora — último boletim Enel continua ${refRes.enelLastUpdate || prevEnelUpdate}.`);
            return;
          }
        }
        // Single parallel burst: only fetch /api/occurrences immediately when needed (saves ~115KB on initial RJ boot!)
        histPromise = loadHistory();
        analyticsPromise = loadAnalytics();
        if (needOccNow) occPromise = ensureOccurrencesLoaded(forceLive);
        else state.occLoaded = false;

        const snapRes = await fetchJsonWithEtag(apiUrl('/api/latest'), 12000, forceLive ? '' : state.lastSnapEtag);
        if (!snapRes.notModified && snapRes.data) {
          state.snapshot = snapRes.data;
          state.lastSnapEtag = snapRes.etag;
        }
        if (!forceLive && state.mode === 'cloudflare-d1') syncHealthMetaBackground();
      } catch (apiErr) {
        if (state.mode === 'cloudflare-d1') {
          console.warn('Cloudflare API indisponível temporariamente, usando fallback GitHub:', apiErr);
          state.mode = 'cloud';
          restoreModeBadge();
          const [snap, occ] = await Promise.all([
            fetchFreshestCloudJson('latest.json', forceLive),
            fetchFreshestCloudJson('occurrences.json', forceLive)
          ]);
          state.snapshot = snap;
          state.occurrences = occ.items || [];
          state.occLoaded = true;
          histPromise = loadHistory();
        } else {
          throw apiErr;
        }
      }
    } else {
      const [snap, occ] = await Promise.all([
        fetchFreshestCloudJson('latest.json', forceLive),
        fetchFreshestCloudJson('occurrences.json', forceLive)
      ]);
      state.snapshot = snap;
      state.occurrences = occ.items || [];
      state.occLoaded = true;
      histPromise = loadHistory();
    }

    const curEnelKey = `${state.snapshot?.meta?.enelLastUpdate || ''}|${state.snapshot?.meta?.collectedAt || ''}`;
    if (curEnelKey && curEnelKey !== state.lastSavedEnelUpdate) {
      state.lastSavedEnelUpdate = curEnelKey;
      try {
        localStorage.setItem(LS.lastSnap, JSON.stringify(state.snapshot));
      } catch {}
    }

    rebuildSnapshotIndexes();
    $('status-banner').hidden = true;
    restoreModeBadge();
    state.lastFetchAt = Date.now();
    state.nextRefreshAt = Date.now() + getPollIntervalMs();

    checkFavoriteAlerts();
    renderAll();
    await Promise.all([histPromise, analyticsPromise, occPromise].filter(Boolean));

    if (forceLive) {
      const curEnelUpdate = state.snapshot?.meta?.enelLastUpdate || '';
      if (prevEnelUpdate && curEnelUpdate && prevEnelUpdate === curEnelUpdate) {
        showToast(`Verificado agora — último boletim Enel continua ${curEnelUpdate}.`);
      } else {
        showToast(`Novo boletim Enel RJ carregado (${curEnelUpdate || 'agora'})!`);
      }
    }
  } catch (err) {
    console.warn('Erro ao carregar dados:', err);
    if (!state.snapshot) {
      try {
        const cachedSnap = localStorage.getItem(LS.lastSnap);
        const cachedOcc = localStorage.getItem(LS.lastOcc);
        if (cachedSnap) {
          state.snapshot = JSON.parse(cachedSnap);
          state.occurrences = cachedOcc ? JSON.parse(cachedOcc) : [];
          renderAll();
        }
      } catch {}
    }
    const banner = $('status-banner');
    banner.textContent = 'Modo offline: exibindo último snapshot salvo. Tentando reconectar automaticamente...';
    banner.hidden = false;
    updateLiveBadge('Offline (cache)', 'offline');
  } finally {
    refreshBtn.classList.remove('is-spinning');
  }
}

async function loadHistory() {
  const range = state.historyRange;
  const mun = state.selectedMunicipio || '';
  const cmp = state.compareCity || '';

  try {
    if (hasBackendApi()) {
      const p1 = new URLSearchParams({ range });
      if (mun) p1.set('municipio', mun);
      if (state.mode === 'cloudflare-d1' && !mun && range !== '7d' && range !== '30d') {
        p1.set('spark', '1');
      }
      const reqs = [fetchJsonWithTimeout(apiUrl(`/api/history?${p1}`), 10000)];
      if (cmp) {
        const p2 = new URLSearchParams({ range, municipio: cmp });
        reqs.push(fetchJsonWithTimeout(apiUrl(`/api/history?${p2}`), 10000));
      }
      const [d1, d2] = await Promise.all(reqs);
      state.historyPoints = d1.points || [];
      state.comparePoints = d2 ? (d2.points || []) : [];
      if (state.mode === 'cloudflare-d1' && !mun && range !== '7d' && range !== '30d' && Array.isArray(d1.points)) {
        state.rawHistory24h = d1.points;
        renderFavorites();
      }
    } else {
      const isLong = range === '7d' || range === '30d';
      const file = isLong ? 'history-daily.json' : 'history-24h.json';
      const data = await fetchFreshestCloudJson(file, false);
      const cutoffHours = { '6h': 6, '24h': 24, '48h': 48, '7d': 24 * 7, '30d': 24 * 30 }[range] || 24;
      const since = Date.now() - cutoffHours * 3600 * 1000;

      const extractSeries = (cityName) => {
        if (isLong) {
          return (data.hours || [])
            .filter(h => Date.parse(`${h.h}:00:00.000Z`) >= since)
            .map(h => {
              if (cityName) {
                const mData = h.m?.[cityName] || [0, 0, 0];
                return { t: `${h.h}:00:00.000Z`, ci: mData[0], oc: mData[1], eq: mData[2] };
              }
              return { t: `${h.h}:00:00.000Z`, ci: h.ciMax, oc: h.ocMax, eq: h.eqMax };
            });
        }
        return (data.points || [])
          .filter(p => Date.parse(p.t) >= since)
          .map(p => {
            if (cityName) {
              const mData = p.m?.[cityName] || [0, 0, 0];
              return { t: p.t, ci: mData[0], oc: mData[1], eq: mData[2] };
            }
            return { t: p.t, ci: p.ci, oc: p.oc, eq: p.eq };
          });
      };

      state.historyPoints = extractSeries(mun);
      state.comparePoints = cmp ? extractSeries(cmp) : [];
      if (!isLong && Array.isArray(data.points)) {
        state.rawHistory24h = data.points;
        renderFavorites();
      }
    }
    populateCompareCityDropdown();
    state.dirty.historico = true;
    if (isTabVisible('historico')) renderCharts();
  } catch (err) {
    console.warn('Falha ao carregar histórico:', err);
  }
}

async function loadAnalytics() {
  if (state.mode !== 'cloudflare-d1') return;
  try {
    const p = new URLSearchParams({ days: '7' });
    if (state.selectedMunicipio) p.set('municipio', state.selectedMunicipio);
    state.analytics = await fetchJsonWithTimeout(`${CLOUDFLARE_API}/api/analytics?${p}`, 8000);
    renderAnomalyPill();
    state.dirty.historico = true;
    if (isTabVisible('historico')) renderAnalyticsSection();
  } catch (err) {
    console.warn('Falha ao carregar analytics D1:', err);
  }
}

function renderAnomalyPill() {
  const pill = $('kpi-anomaly-pill');
  if (!pill) return;
  const an = state.analytics?.anomaly;
  if (!an || state.selectedBairro) {
    pill.hidden = true;
    return;
  }
  const absPct = Math.abs(an.vsNormalPct);
  let txt = '';
  if (an.level === 'abaixo') txt = `✓ ${absPct}% abaixo da média das ${an.hourLabel} (méd. ${fmtInt(an.hourAvg)})`;
  else if (an.level === 'normal') txt = `• Dentro do normal p/ ${an.hourLabel} (méd. ${fmtInt(an.hourAvg)})`;
  else if (an.level === 'acima') txt = `⚠️ +${absPct}% acima da média das ${an.hourLabel} (méd. ${fmtInt(an.hourAvg)})`;
  else txt = `🚨 ${an.ratio}× acima da média das ${an.hourLabel} (méd. ${fmtInt(an.hourAvg)})`;
  pill.className = `anomaly-pill is-${an.level}`;
  pill.textContent = txt;
  pill.hidden = false;
}

function populateCompareCityDropdown() {
  const sel = $('hist-compare-city');
  if (!sel || !state.snapshot) return;
  if (sel.options.length > 1) {
    sel.value = state.compareCity;
    return;
  }
  const sorted = state.snapshot.municipalities.slice().sort((a, b) => a.municipio.localeCompare(b.municipio, 'pt-BR'));
  for (const m of sorted) {
    const opt = document.createElement('option');
    opt.value = m.municipio;
    opt.textContent = m.municipio;
    sel.appendChild(opt);
  }
  sel.value = state.compareCity;
}

/* ========================================================================== */
/*                           FAVORITES & ALERTS                               */
/* ========================================================================== */

async function loadFavorites() {
  try {
    state.favorites = JSON.parse(localStorage.getItem(LS.favorites) || '[]');
    state.homeFavId = localStorage.getItem(LS.homeFav) || '';
  } catch {
    state.favorites = [];
  }
  if (hasBackendApi()) {
    try {
      const res = await fetchJsonWithTimeout(apiUrl('/api/favorites'), 4500);
      if (Array.isArray(res.favorites)) {
        const remoteIds = new Set(res.favorites.map(f => f.id));
        const localOnly = state.favorites.filter(f => !remoteIds.has(f.id));
        const byId = new Map(state.favorites.map(f => [f.id, f]));
        for (const f of res.favorites) byId.set(f.id, f);
        state.favorites = Array.from(byId.values());
        localStorage.setItem(LS.favorites, JSON.stringify(state.favorites));
        for (const f of localOnly) {
          fetch(apiUrl('/api/favorites'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(f)
          }).catch(() => {});
        }
      }
    } catch {}
  }
  state.notifyEnabled = localStorage.getItem(LS.notify) === '1' && Notification?.permission === 'granted';
  $('btn-notify').classList.toggle('is-active-alert', state.notifyEnabled);
}

async function togglePinCurrentScope() {
  if (!state.selectedMunicipio) return;
  const mun = state.selectedMunicipio;
  const bairro = state.selectedBairro || '';
  const id = `${normalize(mun)}::${normalize(bairro)}`;
  const idx = state.favorites.findIndex(f => f.id === id);

  if (idx >= 0) {
    state.favorites.splice(idx, 1);
    localStorage.setItem(LS.favorites, JSON.stringify(state.favorites));
    if (hasBackendApi()) {
      fetch(apiUrl(`/api/favorites/${encodeURIComponent(id)}`), { method: 'DELETE' }).catch(() => {});
    }
    showToast(`Removido dos favoritos: ${bairro ? `${bairro}, ${mun}` : mun}`);
  } else {
    const fav = { id, municipio: mun, bairro, alert_enabled: 1, created_at: new Date().toISOString() };
    state.favorites.push(fav);
    localStorage.setItem(LS.favorites, JSON.stringify(state.favorites));
    if (hasBackendApi()) {
      fetch(apiUrl('/api/favorites'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fav)
      }).catch(() => {});
    }
    showToast(`Fixado nos favoritos: ${bairro ? `${bairro}, ${mun}` : mun}`);
  }
  renderScopeHeader();
  renderFavorites();
}

function getFavoriteLiveStats(fav) {
  if (!state.snapshot) return { affected: 0, occ: 0, forecast: '', status: 'ok' };
  if (fav.bairro) {
    const mNorm = normalize(fav.municipio);
    const bNorm = normalize(fav.bairro);
    const bInfo = (state.snapshot.bairros || []).find(
      b => normalize(b.municipio) === mNorm && normalize(b.bairro) === bNorm
    );
    const affected = bInfo?.afetados || 0;
    const occ = bInfo?.ocorrencias || 0;
    const status = affected === 0 ? 'ok' : affected < 50 ? 'warn' : 'crit';
    return { affected, occ, forecast: bInfo?.previsao || '', status };
  }
  const mInfo = (state.snapshot.municipalities || []).find(
    m => normalize(m.municipio) === normalize(fav.municipio)
  );
  const affected = mInfo?.clientesSemLuz || 0;
  const occ = mInfo?.totalOcorrencias || 0;
  const pct = mInfo?.pctInterrompidos || 0;
  const status = affected === 0 ? 'ok' : pct < 1 ? 'warn' : 'crit';
  return { affected, occ, forecast: '', status };
}

function checkFavoriteAlerts() {
  if (!state.notifyEnabled || !('Notification' in window) || Notification.permission !== 'granted') return;
  for (const fav of state.favorites) {
    const stats = getFavoriteLiveStats(fav);
    const prev = state.prevFavCounts.get(fav.id);
    const label = fav.bairro ? `${fav.bairro} (${fav.municipio})` : fav.municipio;
    if (prev !== undefined) {
      if (stats.affected > prev && stats.affected >= 5) {
        new Notification(`⚡ Alerta Enel RJ — ${label}`, {
          body: `${fmtInt(stats.affected)} clientes sem luz (${stats.occ} ocorrências ativas).`,
          icon: './icons/icon-192.png'
        });
      } else if (prev > 0 && stats.affected === 0) {
        new Notification(`✅ Energia restabelecida — ${label}`, {
          body: `Sem ocorrências ativas reportadas pela Enel RJ agora.`,
          icon: './icons/icon-192.png'
        });
      }
    }
    state.prevFavCounts.set(fav.id, stats.affected);
  }
}

/* ========================================================================== */
/*                             SCOPE & KPI RENDER                             */
/* ========================================================================== */

function getScopedMetrics() {
  const snap = state.snapshot;
  if (!snap) return null;

  const findRegionWeather = regionId => {
    const r = (snap.regions || []).find(x => x.id === regionId) || (snap.regions || [])[0];
    return r?.weather ? { ...r.weather, regionName: r.name } : null;
  };

  if (!state.selectedMunicipio) {
    const s = snap.summary;
    const topW = (snap.regions || []).reduce((worst, r) => {
      if (!r.weather) return worst;
      if (!worst || (r.weather.gustKmh || 0) > (worst.gustKmh || 0)) return { ...r.weather, regionName: r.name };
      return worst;
    }, null);
    return {
      scopeLabel: `Enel RJ (${snap.meta.totalMunicipios} municípios)`,
      crewsLabel: 'Equipes em atendimento na região',
      crews: s.equipesEmAtendimento,
      crewsSub: `${snap.meta.municipiosComOcorrencia} de ${snap.meta.totalMunicipios} municípios com ocorrências`,
      activeClients: s.clientesAtivos,
      interrupted: s.clientesInterrompidos,
      pctInterrupted: s.pctInterrompidos,
      deltaClients: snap.trends?.deltaClientsPrev ?? null,
      totalOcc: s.totalOcorrencias,
      emergOcc: s.ocorrenciasEmergenciais,
      progOcc: s.ocorrenciasProgramadas,
      buckets: s.buckets,
      chiTotal: s.chiTotal || 0,
      avgDurH: s.avgDuracaoH || 0,
      maxDurH: s.maxDuracaoH || 0,
      crit6hOcc: s.criticas6h?.ocorrencias || 0,
      crit6hClients: s.criticas6h?.clientes || 0,
      overdueOcc: s.previsoes?.atrasadas || 0,
      overdueClients: s.previsoes?.atrasadasClientes || 0,
      loadCliPerCrew: s.clientesPorEquipe || 0,
      loadOccPerCrew: s.ocorrenciasPorEquipe || 0,
      health: s.health || { score: 100, level: 'normal', label: 'Estável' },
      pipeline: {
        prep: s.pipeline?.preparacao?.occ || 0,
        desl: s.pipeline?.deslocamento?.occ || 0,
        exec: s.pipeline?.execucao?.occ || 0
      },
      previsoes: s.previsoes || null,
      weather: topW,
      forecast: ''
    };
  }

  const mNorm = normalize(state.selectedMunicipio);
  const mun = state.munByNorm.get(mNorm) || snap.municipalities.find(m => normalize(m.municipio) === mNorm);
  const regW = findRegionWeather(mun?.regionId);

  if (!state.selectedBairro) {
    const munDelta = snap.trends?.munDeltaPrev?.[mun?.municipio] ?? null;
    const occList = state.occurrences.filter(o => normalize(o.m) === mNorm);
    const crit6Cli = occList.filter(o => o.d >= 6).reduce((a, o) => a + o.a, 0);
    const overdueCli = occList.filter(o => o.ov).reduce((a, o) => a + o.a, 0);
    return {
      scopeLabel: mun ? `${mun.municipio}${mun.regionName ? ` • ${mun.regionName}` : ''}` : state.selectedMunicipio,
      crewsLabel: `Equipes em atividade (${mun?.municipio || state.selectedMunicipio})`,
      crews: mun?.equipesAtivas ?? 0,
      crewsSub: mun ? `${fmtInt(mun.equipesTotal)} equipes na base regional • ${mun.bairrosAfetados} bairros afetados` : '',
      activeClients: mun?.clientesTotais ?? 0,
      interrupted: mun?.clientesSemLuz ?? 0,
      pctInterrupted: mun?.pctInterrompidos ?? 0,
      deltaClients: munDelta,
      totalOcc: mun?.totalOcorrencias ?? 0,
      emergOcc: mun?.emergenciais ?? 0,
      progOcc: mun?.programadas ?? 0,
      buckets: mun?.buckets || { lt1h: 0, h1_3: 0, h3_6: 0, h6_12: 0, h12_24: 0, h24_48: 0, gt48h: 0 },
      chiTotal: mun?.chiTotal || 0,
      avgDurH: mun?.avgDuracaoH || 0,
      maxDurH: mun?.maxDuracaoH || 0,
      crit6hOcc: mun?.criticas6h || 0,
      crit6hClients: crit6Cli,
      overdueOcc: mun?.atrasadas || 0,
      overdueClients: overdueCli,
      loadCliPerCrew: mun?.clientesPorEquipe || 0,
      loadOccPerCrew: mun?.equipesAtivas > 0 ? Number((mun.totalOcorrencias / mun.equipesAtivas).toFixed(1)) : mun?.totalOcorrencias || 0,
      health: {
        score: mun?.healthScore ?? 100,
        level: mun?.healthLevel || 'normal',
        label: (mun?.healthScore ?? 100) >= 85 ? 'Estável' : (mun?.healthScore ?? 100) >= 65 ? 'Atenção' : (mun?.healthScore ?? 100) >= 40 ? 'Alerta' : 'Crítico'
      },
      pipeline: {
        prep: mun?.pipeline?.preparacao || 0,
        desl: mun?.pipeline?.deslocamento || 0,
        exec: mun?.pipeline?.execucao || 0
      },
      previsoes: {
        comPrevisao: mun?.comPrevisao || 0,
        semPrevisao: Math.max(0, (mun?.totalOcorrencias || 0) - (mun?.comPrevisao || 0)),
        pctComPrevisao: mun?.totalOcorrencias > 0 ? Number(((mun.comPrevisao / mun.totalOcorrencias) * 100).toFixed(1)) : 0,
        atrasadas: mun?.atrasadas || 0
      },
      weather: regW,
      forecast: ''
    };
  }

  const bNorm = normalize(state.selectedBairro);
  const bairroInfo = (snap.bairros || []).find(
    b => normalize(b.municipio) === mNorm && normalize(b.bairro) === bNorm
  );
  const bOccs = state.occurrences.filter(
    o => normalize(o.m) === mNorm && normalize(o.b) === bNorm
  );
  const affected = bairroInfo?.afetados ?? bOccs.reduce((s, o) => s + o.a, 0);
  const totalOcc = bairroInfo?.ocorrencias ?? bOccs.length;
  const emergOcc = bairroInfo?.emergenciais ?? bOccs.filter(o => !isScheduled(o.tp)).length;
  const progOcc = bairroInfo?.programadas ?? bOccs.filter(o => isScheduled(o.tp)).length;
  const pct = mun?.clientesTotais ? Number(((affected / mun.clientesTotais) * 100).toFixed(2)) : 0;
  const chiSum = bOccs.reduce((s, o) => s + (o.chi || 0), 0);
  const avgD = bOccs.length ? bOccs.reduce((s, o) => s + o.d, 0) / bOccs.length : 0;
  const maxD = bOccs.length ? Math.max(...bOccs.map(o => o.d)) : 0;
  const crit6 = bOccs.filter(o => o.d >= 6);
  const overdue = bOccs.filter(o => o.ov);

  return {
    scopeLabel: `${state.selectedBairro} • ${mun?.municipio || state.selectedMunicipio}`,
    crewsLabel: `Equipes atuando em ${mun?.municipio || state.selectedMunicipio}`,
    crews: mun?.equipesAtivas ?? 0,
    crewsSub: mun ? `${fmtInt(mun.equipesTotal)} equipes na base regional` : '',
    activeClients: mun?.clientesTotais ?? 0,
    interrupted: affected,
    pctInterrupted: pct,
    deltaClients: null,
    totalOcc,
    emergOcc,
    progOcc,
    buckets: bairroInfo?.buckets || { lt1h: 0, h1_3: 0, h3_6: 0, h6_12: 0, h12_24: 0, h24_48: 0, gt48h: 0 },
    chiTotal: chiSum,
    avgDurH: avgD,
    maxDurH: maxD,
    crit6hOcc: crit6.length,
    crit6hClients: crit6.reduce((s, o) => s + o.a, 0),
    overdueOcc: overdue.length,
    overdueClients: overdue.reduce((s, o) => s + o.a, 0),
    loadCliPerCrew: mun?.clientesPorEquipe || 0,
    loadOccPerCrew: mun?.equipesAtivas > 0 ? Number((mun.totalOcorrencias / mun.equipesAtivas).toFixed(1)) : 0,
    health: {
      score: affected === 0 ? 100 : Math.max(15, 100 - Math.min(85, Math.round(affected / 15 + crit6.length * 6))),
      level: affected === 0 ? 'normal' : affected < 50 ? 'atencao' : affected < 300 ? 'alerta' : 'critico',
      label: affected === 0 ? 'Estável' : affected < 50 ? 'Atenção' : affected < 300 ? 'Alerta' : 'Crítico'
    },
    pipeline: {
      prep: bOccs.filter(o => normalize(o.st).includes('prepara')).length,
      desl: bOccs.filter(o => normalize(o.st).includes('desloc')).length,
      exec: bOccs.filter(o => normalize(o.st).includes('execu')).length
    },
    previsoes: {
      comPrevisao: bOccs.filter(o => o.pr).length,
      semPrevisao: bOccs.filter(o => !o.pr).length,
      pctComPrevisao: bOccs.length ? Number(((bOccs.filter(o => o.pr).length / bOccs.length) * 100).toFixed(1)) : 0,
      atrasadas: overdue.length
    },
    weather: regW,
    forecast: bairroInfo?.previsao || bOccs.find(o => o.pr)?.pr || ''
  };
}

function renderInmetBanner() {
  const alerts = state.snapshot?.weatherAlerts?.rjAlerts || [];
  const banner = $('inmet-banner');
  if (!alerts.length) {
    banner.hidden = true;
    return;
  }
  const top = alerts[0];
  const isSevere = /grande perigo|perigo$/i.test(top.severidade) && !/potencial/i.test(top.severidade);
  banner.classList.toggle('is-severe', isSevere);
  $('inmet-banner-sev').textContent = `INMET • ${top.severidade}`;
  $('inmet-banner-text').textContent = `${top.descricao} no RJ (${top.municipiosCount} municípios até ${top.fim})${alerts.length > 1 ? ` +${alerts.length - 1} alerta(s)` : ''}`;
  banner.hidden = false;
}

function renderScopeHeader() {
  const m = getScopedMetrics();
  if (!m) return;
  $('scope-title').textContent = m.scopeLabel;
  $('btn-reset-scope').hidden = !state.selectedMunicipio;
  const pinBtn = $('btn-pin-scope');
  pinBtn.hidden = !state.selectedMunicipio;
  if (state.selectedMunicipio) {
    const id = `${normalize(state.selectedMunicipio)}::${normalize(state.selectedBairro || '')}`;
    const isPinned = state.favorites.some(f => f.id === id);
    pinBtn.classList.toggle('is-pinned', isPinned);
    pinBtn.innerHTML = isPinned ? '<span>★ Fixado</span>' : '<span>☆ Fixar</span>';
  }
  $('btn-clear-municipio').hidden = !state.selectedMunicipio;
  $('btn-clear-bairro').hidden = !state.selectedBairro;
}

function renderKpis() {
  const m = getScopedMetrics();
  const snap = state.snapshot;
  if (!m || !snap) return;

  $('kpi-crews-label').textContent = m.crewsLabel;
  $('kpi-crews').textContent = fmtInt(m.crews);
  $('kpi-crews-sub').textContent = m.crewsSub;

  const stage = snap.meta.estagioOperacao || 0;
  const stageEl = $('stage-pill');
  stageEl.classList.remove('is-warn', 'is-crit');
  if (stage >= 2) {
    stageEl.textContent = `Estágio ${stage} • Crise`;
    stageEl.classList.add('is-crit');
  } else if (stage === 1) {
    stageEl.textContent = 'Estágio 1 • Atenção';
    stageEl.classList.add('is-warn');
  } else {
    stageEl.textContent = 'Operação Normal';
  }

  $('kpi-active-clients').textContent = fmtInt(m.activeClients);
  $('kpi-total-occ').textContent = fmtInt(m.totalOcc);
  $('tab-badge-occ').textContent = fmtInt(m.totalOcc);
  $('tab-badge-cities').textContent = fmtInt(snap.meta.municipiosComOcorrencia || snap.meta.totalMunicipios);

  const emergPct = m.totalOcc > 0 ? (m.emergOcc / m.totalOcc) * 100 : 0;
  const progPct = m.totalOcc > 0 ? (m.progOcc / m.totalOcc) * 100 : 0;
  $('bar-emerg').style.width = `${m.totalOcc > 0 ? emergPct : 0}%`;
  $('bar-prog').style.width = `${m.totalOcc > 0 ? progPct : 0}%`;

  $('kpi-emerg-text').textContent = `${fmtInt(m.emergOcc)} • ${fmtPct(emergPct)}`;
  $('kpi-prog-text').textContent = `${fmtInt(m.progOcc)} • ${fmtPct(progPct)}`;

  $('kpi-interrupted').textContent = fmtInt(m.interrupted);
  const pctEl = $('kpi-interrupted-pct');
  pctEl.textContent = fmtPct(m.pctInterrupted);
  pctEl.classList.toggle('is-ok', m.interrupted === 0);

  // Trend delta pill
  const deltaEl = $('kpi-interrupted-delta');
  if (m.deltaClients !== null && m.deltaClients !== 0) {
    const up = m.deltaClients > 0;
    deltaEl.textContent = `${up ? '▲ +' : '▼ '}${fmtInt(m.deltaClients)}`;
    deltaEl.className = `delta-pill ${up ? 'is-up' : 'is-down'}`;
    deltaEl.title = 'Variação em relação à coleta anterior';
    deltaEl.hidden = false;
  } else {
    deltaEl.hidden = true;
  }

  $('kpi-forecast-sub').textContent = m.forecast
    ? `Previsão de retorno mais próxima: ${m.forecast}`
    : m.interrupted === 0
      ? 'Fornecimento normalizado neste recorte'
      : '';

  $('kpi-last-update').textContent = snap.meta.enelLastUpdate || fmtDateTimeBR(snap.meta.collectedAt);
  updateDataAgeBadge();

  // Health Score meter
  const h = m.health || { score: 100, level: 'normal', label: 'Estável' };
  const hPill = $('health-score-pill');
  hPill.textContent = `Saúde ${h.score}/100 • ${h.label}`;
  hPill.className = `health-pill health-${h.level}`;
  const hBar = $('health-score-bar');
  hBar.style.width = `${h.score}%`;
  hBar.style.background = h.score >= 85 ? '#16a34a' : h.score >= 65 ? '#d97706' : h.score >= 40 ? '#ea580c' : '#dc2626';

  // Operational Intelligence Card
  $('intel-chi').textContent = fmtInt(Math.round(m.chiTotal));
  $('intel-avg-dur').textContent = m.avgDurH > 0 ? fmtHours(m.avgDurH) : '0 min';
  $('intel-max-dur').textContent = m.maxDurH > 0 ? `Máx: ${fmtHours(m.maxDurH)}` : 'Sem ativas';
  $('intel-crit6').textContent = fmtInt(m.crit6hOcc);
  $('intel-crit6-sub').textContent = `${fmtInt(m.crit6hClients)} clientes`;
  $('intel-overdue').textContent = fmtInt(m.overdueOcc);
  $('intel-overdue-sub').textContent = m.overdueClients > 0 ? `${fmtInt(m.overdueClients)} cli. atrasados` : 'nenhuma vencida';
  $('intel-load').textContent = fmtInt(m.loadCliPerCrew);
  $('intel-load-sub').textContent = `cli/eq • ${m.loadOccPerCrew} ocorr/eq`;

  if (m.weather) {
    $('intel-weather-pill').textContent = m.weather.regionName;
    const feelTxt = m.weather.apparentTempC && (m.weather.apparentTempC - m.weather.tempC >= 2)
      ? ` (sens. ${m.weather.apparentTempC}°C)` : '';
    $('intel-weather-main').textContent = `${m.weather.tempC}°C${feelTxt}`;
    const capeTag = m.weather.maxCape12h >= 1200
      ? ` • ⚡ Raios/CAPE ${fmtInt(m.weather.maxCape12h)}${m.weather.peakRiskHour ? ` (${m.weather.peakRiskHour})` : ''}`
      : ` • 💨 ${m.weather.gustKmh} km/h`;
    $('intel-weather-sub').textContent = `${m.weather.weatherLabel}${m.weather.rainMm > 0 ? ` (${m.weather.rainMm}mm)` : ''}${capeTag}`;
  } else {
    $('intel-weather-main').textContent = '—';
    $('intel-weather-sub').textContent = 'Sem leitura';
  }

  // Field Pipeline Bar
  const pTot = m.pipeline.prep + m.pipeline.desl + m.pipeline.exec;
  $('pipeline-total-label').textContent = `${fmtInt(pTot)} ocorrências`;
  $('pipe-bar-prep').style.width = pTot ? `${(m.pipeline.prep / pTot) * 100}%` : '0%';
  $('pipe-bar-desl').style.width = pTot ? `${(m.pipeline.desl / pTot) * 100}%` : '0%';
  $('pipe-bar-exec').style.width = pTot ? `${(m.pipeline.exec / pTot) * 100}%` : '0%';
  $('pipe-prep-val').textContent = fmtInt(m.pipeline.prep);
  $('pipe-desl-val').textContent = fmtInt(m.pipeline.desl);
  $('pipe-exec-val').textContent = fmtInt(m.pipeline.exec);

  // Forecast Horizon Mini-Breakdown
  const fp = m.previsoes;
  const fBlock = $('sidebar-forecast-block');
  if (fp) {
    fBlock.hidden = false;
    $('forecast-cov-pct').textContent = `${fp.pctComPrevisao ?? 0}% com previsão`;
    const pills = [];
    if (fp.atrasadas > 0) pills.push(`<span class="fpill is-overdue">⏰ ${fmtInt(fp.atrasadas)} atrasadas</span>`);
    if (fp.prox1h !== undefined) {
      pills.push(`<span class="fpill is-soon">≤1h: ${fmtInt(fp.prox1h)}</span>`);
      pills.push(`<span class="fpill">1–3h: ${fmtInt(fp.prox3h)}</span>`);
      pills.push(`<span class="fpill">3–6h: ${fmtInt(fp.prox6h)}</span>`);
      pills.push(`<span class="fpill">+6h: ${fmtInt(fp.mais6h)}</span>`);
    }
    pills.push(`<span class="fpill">Sem prev.: ${fmtInt(fp.semPrevisao || 0)}</span>`);
    $('forecast-horizon-pills').innerHTML = pills.join('');
  } else {
    fBlock.hidden = true;
  }

  // Duration buckets
  const bucketsEl = $('buckets-list');
  const maxVal = Math.max(1, ...BUCKET_META.map(b => m.buckets[b.key] || 0));
  bucketsEl.innerHTML = BUCKET_META.map(b => {
    const val = m.buckets[b.key] || 0;
    const width = val > 0 ? Math.max(3, Math.round((val / maxVal) * 100)) : 0;
    return `
      <button class="bucket-row" data-bucket="${b.key}" title="Ver ocorrências nesta faixa">
        <div class="bucket-head">
          <span class="bucket-label">${b.label}</span>
          <span class="bucket-val">${fmtInt(val)}</span>
        </div>
        <div class="bucket-track">
          <div class="bucket-fill" style="width:${width}%;background:${b.color}"></div>
        </div>
      </button>`;
  }).join('');

  bucketsEl.querySelectorAll('.bucket-row').forEach(btn => {
    btn.addEventListener('click', () => {
      state.occFilters.bucket = btn.dataset.bucket;
      state.occFilters.quick = 'all';
      $('occ-filter-bucket').value = btn.dataset.bucket;
      syncQuickFilterButtons();
      switchTab('ocorrencias');
      renderOccurrences();
    });
  });

  // Mobile map quick summary bar
  $('map-mobile-summary').innerHTML = `
    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(m.scopeLabel)}</span>
    <span style="color:var(--danger);font-variant-numeric:tabular-nums;white-space:nowrap">${fmtInt(m.interrupted)} sem luz • ${fmtInt(m.totalOcc)} ocorr.</span>`;

  renderPulseCard();
}

function updateDataAgeBadge() {
  const iso = state.lastCheckedAt || state.snapshot?.meta?.collectedAt;
  const el = $('kpi-age-label');
  const sub = $('kpi-collected-sub');
  if (!el || !iso) return;
  const ageMin = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  el.textContent = fmtRelativeAge(iso);
  el.classList.toggle('is-stale', ageMin >= 15);
  if (sub) {
    const tStr = new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    sub.textContent = `Verificado às ${tStr} (Enel atualiza a cada ~15 min)`;
  }
}

function renderPulseCard() {
  const tr = state.snapshot?.trends;
  const body = $('pulse-body');
  const velEl = $('pulse-velocity');
  const diffEl = $('pulse-occ-diff');
  if (!body) return;

  const worsening = tr?.worsening || [];
  const improving = tr?.improving || [];
  const prevTimeShort = tr?.prevEnelUpdate ? tr.prevEnelUpdate.split(' ')[1]?.slice(0, 5) : '';
  $('pulse-since').textContent = prevTimeShort
    ? `vs boletim ${prevTimeShort}`
    : tr?.prevPointAt ? `vs ${fmtRelativeAge(tr.prevPointAt)}` : 'coleta inicial';

  if (velEl) {
    const v = tr?.velocityPerHour;
    if (v !== null && v !== undefined && v !== 0) {
      const recovering = v < 0;
      const etaTxt = recovering && tr?.etaHours ? ` • ⏱️ Est. norm.: ~${String(tr.etaHours).replace('.', ',')}h` : '';
      velEl.hidden = false;
      velEl.className = `pulse-velocity ${recovering ? 'is-recovering' : 'is-worsening'}`;
      velEl.textContent = recovering
        ? `⚡ ${fmtInt(Math.abs(v))} cli/h restabelecendo${etaTxt}`
        : `⚠️ +${fmtInt(v)} cli/h entrando sem luz`;
    } else {
      velEl.hidden = true;
    }
  }

  if (diffEl) {
    const nw = Number(tr?.newOccCount || 0);
    const res = Number(tr?.resolvedOccCount || 0);
    if (nw > 0 || res > 0) {
      diffEl.hidden = false;
      diffEl.innerHTML =
        (nw > 0 ? `<span class="diff-tag is-new">🆕 +${fmtInt(nw)} novas ocorrências</span>` : '') +
        (res > 0 ? `<span class="diff-tag is-res">✅ -${fmtInt(res)} resolvidas</span>` : '');
    } else {
      diffEl.hidden = true;
    }
  }

  if (!worsening.length && !improving.length) {
    body.innerHTML = '<div class="fav-empty">Rede estável sem variação relevante de clientes sem luz em relação à coleta anterior.</div>';
    return;
  }

  let html = '';
  if (worsening.length) {
    html += `
      <div>
        <div class="pulse-group-label">▲ Piorando agora (mais clientes sem luz)</div>
        <div class="pulse-chips">
          ${worsening.slice(0, 5).map(w => `
            <button class="pulse-chip up" data-pulse-city="${escapeHtml(w.municipio)}">
              <span>${escapeHtml(w.municipio)}</span>
              <strong>+${fmtInt(w.delta)}</strong>
            </button>`).join('')}
        </div>
      </div>`;
  }
  if (improving.length) {
    html += `
      <div>
        <div class="pulse-group-label">▼ Restabelecendo (energia voltando)</div>
        <div class="pulse-chips">
          ${improving.slice(0, 5).map(w => `
            <button class="pulse-chip down" data-pulse-city="${escapeHtml(w.municipio)}">
              <span>${escapeHtml(w.municipio)}</span>
              <strong>${fmtInt(w.delta)}</strong>
            </button>`).join('')}
        </div>
      </div>`;
  }
  body.innerHTML = html;
  body.querySelectorAll('[data-pulse-city]').forEach(btn => {
    btn.addEventListener('click', () => selectLocation(btn.dataset.pulseCity, null));
  });
}

async function shareCurrentScope() {
  const m = getScopedMetrics();
  const snap = state.snapshot;
  if (!m || !snap) return;

  const shareUrl = new URL(location.href);
  if (state.selectedMunicipio) shareUrl.searchParams.set('cidade', state.selectedMunicipio);
  else shareUrl.searchParams.delete('cidade');
  if (state.selectedBairro) shareUrl.searchParams.set('bairro', state.selectedBairro);
  else shareUrl.searchParams.delete('bairro');

  const lines = [
    `⚡ *Monitor Enel RJ — ${m.scopeLabel}*`,
    `• *Sem energia:* ${fmtInt(m.interrupted)} clientes (${fmtPct(m.pctInterrupted)})`,
    `• *Ocorrências ativas:* ${fmtInt(m.totalOcc)} (${fmtInt(m.emergOcc)} emergenciais)`,
    `• *Equipes em campo:* ${fmtInt(m.crews)} | Críticas ≥6h: ${fmtInt(m.crit6hOcc)}`,
    m.forecast ? `• *Previsão mais próxima:* ${m.forecast}` : null,
    `• *Atualizado Enel:* ${snap.meta.enelLastUpdate}`,
    `Acompanhe ao vivo: ${shareUrl.toString()}`
  ].filter(Boolean).join('\n');

  if (navigator.share) {
    try {
      await navigator.share({ title: `Monitor Enel RJ — ${m.scopeLabel}`, text: lines });
      return;
    } catch {}
  }
  try {
    await navigator.clipboard.writeText(lines);
    showToast('Resumo copiado! Cole direto no WhatsApp.');
  } catch {
    window.open(`https://wa.me/?text=${encodeURIComponent(lines)}`, '_blank', 'noopener');
  }
}

function buildCitySparklineSvg(municipio) {
  const pts = state.rawHistory24h || [];
  if (pts.length < 2) return '';
  const vals = pts.slice(-24).map(p => Number(p.m?.[municipio]?.[0] || 0));
  const max = Math.max(1, ...vals);
  const min = Math.min(...vals);
  const span = Math.max(1, max - min);
  const w = 56, h = 20;
  const coords = vals.map((v, i) => {
    const x = (i / Math.max(1, vals.length - 1)) * w;
    const y = h - 2 - ((v - min) / span) * (h - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const rising = vals[vals.length - 1] > vals[0];
  const color = vals[vals.length - 1] === 0 ? '#16a34a' : rising ? '#dc2626' : '#2563eb';
  return `<svg class="fav-spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="${coords}"/></svg>`;
}

function cityHasInmetAlert(municipio) {
  const alerts = state.snapshot?.weatherAlerts?.rjAlerts || [];
  if (!alerts.length) return false;
  const mn = normalize(municipio);
  return alerts.some(a =>
    (Array.isArray(a.municipiosAll) && a.municipiosAll.includes(mn)) ||
    a.municipiosCount >= 90
  );
}

function renderFavorites() {
  const list = $('favorites-list');
  $('favorites-hint').hidden = state.favorites.length > 0;
  if (!state.favorites.length) {
    list.innerHTML = '<div class="fav-empty">Nenhum local fixado ainda. Pesquise sua cidade ou bairro acima e toque em <strong>☆ Fixar</strong> para acompanhar num instante.</div>';
    return;
  }

  const ordered = state.favorites.slice().sort((a, b) => (b.id === state.homeFavId ? 1 : 0) - (a.id === state.homeFavId ? 1 : 0));

  list.innerHTML = ordered.map(fav => {
    const s = getFavoriteLiveStats(fav);
    const isHome = fav.id === state.homeFavId;
    const label = fav.bairro ? `${fav.bairro}` : fav.municipio;
    const inmetHit = cityHasInmetAlert(fav.municipio);
    const sub = fav.bairro
      ? `${fav.municipio} • ${s.occ} ocorr.${s.forecast ? ` • Prev: ${s.forecast}` : ''}`
      : `${s.occ} ocorrências ativas`;
    const spark = buildCitySparklineSvg(fav.municipio);
    return `
      <div class="fav-item ${isHome ? 'is-home' : ''}" data-fav-id="${escapeHtml(fav.id)}">
        <div class="fav-left">
          <span class="fav-dot ${s.status}"></span>
          <div style="min-width:0">
            <div class="fav-name">${isHome ? '🏠 ' : ''}${escapeHtml(label)}${inmetHit ? '<span class="fav-inmet-tag">INMET</span>' : ''}</div>
            <div class="fav-sub">${escapeHtml(sub)}</div>
          </div>
        </div>
        <div class="fav-right">
          ${spark}
          <span class="fav-count ${s.affected > 0 ? 'is-danger' : 'is-ok'}">${s.affected > 0 ? fmtInt(s.affected) : 'OK'}</span>
          <div class="fav-actions">
            <button class="fav-mini-btn ${isHome ? 'is-home-on' : ''}" data-home-fav="${escapeHtml(fav.id)}" title="${isHome ? 'Remover como Minha Casa' : 'Definir como Minha Casa'}">🏠</button>
            <button class="fav-mini-btn bolt" data-outage-fav="${escapeHtml(fav.id)}" title="Registrar falta de luz aqui agora">⚡</button>
            <button class="fav-del" data-del-fav="${escapeHtml(fav.id)}" title="Remover favorito">&times;</button>
          </div>
        </div>
      </div>`;
  }).join('');

  list.querySelectorAll('.fav-item').forEach(row => {
    row.addEventListener('click', e => {
      if (e.target.closest('button')) return;
      const fav = state.favorites.find(f => f.id === row.dataset.favId);
      if (fav) selectLocation(fav.municipio, fav.bairro || null);
    });
  });

  list.querySelectorAll('[data-home-fav]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.homeFav;
      state.homeFavId = state.homeFavId === id ? '' : id;
      localStorage.setItem(LS.homeFav, state.homeFavId);
      renderFavorites();
      showToast(state.homeFavId ? 'Local definido como 🏠 Minha Casa!' : 'Marcação Minha Casa removida.');
    });
  });

  list.querySelectorAll('[data-outage-fav]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const fav = state.favorites.find(f => f.id === btn.dataset.outageFav);
      if (!fav) return;
      $('diary-quick-mun').value = fav.municipio;
      $('diary-quick-bairro').value = fav.bairro || '';
      switchTab('diario');
      const active = state.diary.find(d => !d.ended_at);
      if (!active) $('btn-start-outage').click();
    });
  });

  list.querySelectorAll('[data-del-fav]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.delFav;
      state.favorites = state.favorites.filter(f => f.id !== id);
      if (state.homeFavId === id) { state.homeFavId = ''; localStorage.removeItem(LS.homeFav); }
      localStorage.setItem(LS.favorites, JSON.stringify(state.favorites));
      if (hasBackendApi()) {
        fetch(apiUrl(`/api/favorites/${encodeURIComponent(id)}`), { method: 'DELETE' }).catch(() => {});
      }
      renderFavorites();
      renderScopeHeader();
    });
  });
}

/* ========================================================================== */
/*                    NEW: REGIONS, WEATHER & 66 CITIES TAB                   */
/* ========================================================================== */

function renderRegionsAndCities() {
  const snap = state.snapshot;
  if (!snap) return;

  // 0. ONS Real-Time National & SE/CO Grid Telemetry
  const onsCard = $('ons-grid-card');
  if (onsCard) {
    const ons = snap.onsGrid;
    if (ons?.seco?.cargaMW > 0) {
      const se = ons.seco;
      const totG = Math.max(1, se.hidraulicaMW + se.itaipuMW + se.termicaMW + se.nuclearMW + se.eolicaMW + se.solarMW);
      const pctOf = v => Math.max(0, Math.round((v / totG) * 100));
      const onsTime = ons.data ? fmtDateTimeBR(ons.data) : fmtDateTimeBR(ons.fetchedAt);
      const mix = [
        { k: 'Hidráulica', v: se.hidraulicaMW, c: '#2563eb' },
        { k: 'Itaipu', v: se.itaipuMW, c: '#0891b2' },
        { k: 'Térmica', v: se.termicaMW, c: '#f97316' },
        { k: 'Nuclear (Angra)', v: se.nuclearMW, c: '#9333ea' },
        { k: 'Solar/Eólica', v: se.solarMW + se.eolicaMW, c: '#eab308' }
      ].filter(x => x.v > 0);
      onsCard.hidden = false;
      onsCard.innerHTML = `
        <div class="ons-header">
          <div class="ons-title">⚡ ONS — Sistema Elétrico Interligado (Sudeste / RJ em Tempo Real)</div>
          <span class="hint-micro">Telemetria ONS: ${escapeHtml(onsTime)}</span>
        </div>
        <div class="ons-metrics">
          <div class="ons-box"><span>Carga Sudeste / CO</span><strong>${fmtInt(se.cargaMW)} MW</strong></div>
          <div class="ons-box"><span>Carga Total Brasil (SIN)</span><strong>${fmtInt(ons.sin?.cargaTotalMW || 0)} MW</strong></div>
          <div class="ons-box"><span>Nuclear (Angra 1 &amp; 2)</span><strong style="color:#9333ea">${fmtInt(se.nuclearMW)} MW</strong></div>
          <div class="ons-box"><span>Intercâmbio Líquido SE</span><strong>${se.importacaoMW >= se.exportacaoMW ? '+' : '-'}${fmtInt(Math.abs(se.importacaoMW - se.exportacaoMW))} MW</strong></div>
        </div>
        <div class="ons-mix-bar" title="Mix de geração instantânea do Sudeste/Centro-Oeste">
          ${mix.map(x => `<div style="width:${(x.v / totG) * 100}%;background:${x.c}" title="${x.k}: ${fmtInt(x.v)} MW (${pctOf(x.v)}%)"></div>`).join('')}
        </div>
        <div class="ons-mix-legend">
          ${mix.map(x => `<span><i class="ons-swatch" style="background:${x.c}"></i>${x.k}: <strong>${fmtInt(x.v)} MW</strong> (${pctOf(x.v)}%)</span>`).join('')}
        </div>`;
    } else {
      onsCard.hidden = true;
    }
  }

  // 1. INMET Alerts Section
  const alerts = snap.weatherAlerts?.rjAlerts || [];
  const inmetWrap = $('inmet-cards-section');
  if (!alerts.length) {
    inmetWrap.innerHTML = `
      <div class="inmet-card is-ok">
        <div class="inmet-card-head">
          <span class="inmet-card-title">✅ INMET Rio de Janeiro — Sem alertas meteorológicos severos ativos</span>
          <span class="inmet-card-meta">${fmtInt(snap.weatherAlerts?.nationalCount || 0)} avisos ativos em outros estados</span>
        </div>
      </div>`;
  } else {
    inmetWrap.innerHTML = alerts.map(a => {
      const isSevere = /grande perigo|perigo$/i.test(a.severidade) && !/potencial/i.test(a.severidade);
      return `
        <div class="inmet-card ${isSevere ? 'is-severe' : ''}">
          <div class="inmet-card-head">
            <span class="inmet-card-title">⛈️ INMET — ${escapeHtml(a.descricao)} (${escapeHtml(a.severidade)})</span>
            <span class="inmet-card-meta">Vigência: ${escapeHtml(a.inicio)} até ${escapeHtml(a.fim)} • ${fmtInt(a.municipiosCount)} municípios no RJ</span>
          </div>
          ${a.riscos?.length ? `<div class="inmet-card-body"><strong>Riscos:</strong> ${escapeHtml(a.riscos.join(' '))}</div>` : ''}
          ${a.municipiosSample?.length ? `<div class="inmet-card-meta"><strong>Cidades afetadas no RJ:</strong> ${escapeHtml(a.municipiosSample.join(', '))}${a.municipiosCount > a.municipiosSample.length ? ` e mais ${a.municipiosCount - a.municipiosSample.length}` : ''}</div>` : ''}
        </div>`;
    }).join('');
  }

  // 2. 7 Macro-Regions Cards
  const regions = snap.regions || [];
  const regSelect = $('cities-filter-region');
  if (regSelect.options.length <= 1 && regions.length) {
    for (const r of regions) {
      const opt = document.createElement('option');
      opt.value = r.id;
      opt.textContent = r.name;
      regSelect.appendChild(opt);
    }
  }
  regSelect.value = state.citiesFilters.region;
  $('btn-clear-region-filter').hidden = !state.citiesFilters.region;

  $('regions-grid').innerHTML = regions.map(r => {
    const w = r.weather;
    const isSel = state.citiesFilters.region === r.id;
    return `
      <button class="region-card ${isSel ? 'is-selected' : ''}" data-region-id="${escapeHtml(r.id)}">
        <div class="region-head">
          <div>
            <div class="region-name">${escapeHtml(r.name)}</div>
            <div class="region-ref">${escapeHtml(r.refCity)} • ${r.municipiosComOcorrencia}/${r.municipiosTotal} cidades</div>
          </div>
          ${w ? `<span class="risk-pill risk-${escapeHtml(w.risk)}">${escapeHtml(RISK_LABEL[w.risk] || w.risk)}</span>` : ''}
        </div>
        <div class="region-metrics">
          <div class="rm-item"><span>Sem luz</span><strong class="${r.clientesSemLuz > 0 ? 'danger' : ''}">${fmtInt(r.clientesSemLuz)}</strong></div>
          <div class="rm-item"><span>Ocorrências</span><strong>${fmtInt(r.totalOcorrencias)}</strong></div>
          <div class="rm-item"><span>Equipes</span><strong>${fmtInt(r.equipesAtivas)}</strong></div>
          <div class="rm-item"><span>% Rede</span><strong>${fmtPct(r.pctInterrompidos)}</strong></div>
          <div class="rm-item"><span>Críticas ≥6h</span><strong>${fmtInt(r.criticas6h)}</strong></div>
          <div class="rm-item"><span>CHI</span><strong>${fmtInt(Math.round(r.chiTotal))}</strong></div>
        </div>
        <div class="region-weather-bar">
          ${w
            ? `<span>🌡️ ${w.tempC}°C${w.apparentTempC && (w.apparentTempC - w.tempC >= 2) ? ` (sens. ${w.apparentTempC}°C)` : ''} • ${escapeHtml(w.weatherLabel)}</span><span>💨 ${w.gustKmh} km/h • ${w.maxCape12h >= 1000 ? `⚡ CAPE ${fmtInt(w.maxCape12h)}${w.peakRiskHour ? ` (${w.peakRiskHour})` : ''}` : `🌧️ ${w.maxRainProb6h}% (6h)`}</span>`
            : `<span>Clima indisponível</span>`}
        </div>
        ${w?.hourly12?.length ? `
          <div class="region-hourly-strip" title="Previsão de risco elétrico nas próximas 12 horas">
            ${w.hourly12.filter((_, idx) => idx % 2 === 0).slice(0, 6).map(slot => {
              const storm = slot.w >= 95 || slot.c >= 1600 || slot.g >= 42 || slot.p >= 70;
              return `<div class="rh-chip ${storm ? 'is-storm' : ''}">
                <strong>${escapeHtml(slot.h)}</strong>
                <span>${storm ? '⛈️' : slot.p >= 40 ? '🌧️' : '☀️'} ${slot.t}°</span>
                <span>${slot.p}% • ${slot.g}k</span>
              </div>`;
            }).join('')}
          </div>` : ''}
      </button>`;
  }).join('');

  $('regions-grid').querySelectorAll('[data-region-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.regionId;
      state.citiesFilters.region = state.citiesFilters.region === id ? '' : id;
      renderRegionsAndCities();
    });
  });

  // 3. Full 66 Municipalities Table
  const { q, region, sort, onlyAffected } = state.citiesFilters;
  const qn = normalize(q);
  const deltaMap = snap.trends?.munDeltaPrev || {};

  let rows = snap.municipalities.filter(m => {
    if (region && m.regionId !== region) return false;
    if (onlyAffected && m.clientesSemLuz === 0 && m.totalOcorrencias === 0) return false;
    if (qn && !normalize(m.municipio).includes(qn) && !normalize(m.topBairro || '').includes(qn) && !normalize(m.regionName || '').includes(qn)) return false;
    return true;
  });

  rows = rows.slice();
  if (sort === 'pct') rows.sort((a, b) => b.pctInterrompidos - a.pctInterrompidos || b.clientesSemLuz - a.clientesSemLuz);
  else if (sort === 'occ') rows.sort((a, b) => b.totalOcorrencias - a.totalOcorrencias);
  else if (sort === 'chi') rows.sort((a, b) => (b.chiTotal || 0) - (a.chiTotal || 0));
  else if (sort === 'crit6h') rows.sort((a, b) => (b.criticas6h || 0) - (a.criticas6h || 0));
  else if (sort === 'atrasadas') rows.sort((a, b) => (b.atrasadas || 0) - (a.atrasadas || 0));
  else if (sort === 'carga') rows.sort((a, b) => (b.clientesPorEquipe || 0) - (a.clientesPorEquipe || 0));
  else if (sort === 'nome') rows.sort((a, b) => a.municipio.localeCompare(b.municipio, 'pt-BR'));
  else rows.sort((a, b) => b.clientesSemLuz - a.clientesSemLuz || b.totalOcorrencias - a.totalOcorrencias);

  const tbody = $('cities-tbody');
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="12" class="empty-state">Nenhum município encontrado com os filtros atuais.</td></tr>';
    return;
  }

  tbody.innerHTML = rows.map(m => {
    const d = deltaMap[m.municipio] || 0;
    const dHtml = d !== 0 ? `<span class="delta-mini ${d > 0 ? 'up' : 'down'}">${d > 0 ? `+${fmtInt(d)}` : fmtInt(d)}</span>` : '';
    return `
      <tr data-city-row="${escapeHtml(m.municipio)}">
        <td>
          <div class="city-cell-main">${escapeHtml(m.municipio)}</div>
          <div class="city-cell-sub">${escapeHtml(m.regionName || '')}</div>
        </td>
        <td class="num"><strong style="color:${m.clientesSemLuz > 0 ? 'var(--danger)' : 'var(--success)'}">${fmtInt(m.clientesSemLuz)}</strong>${dHtml}</td>
        <td class="num">${fmtPct(m.pctInterrompidos)}</td>
        <td class="num">${fmtInt(m.totalOcorrencias)}</td>
        <td class="num">${fmtInt(m.equipesAtivas)}<span class="muted">/${fmtInt(m.equipesTotal)}</span></td>
        <td class="num">${fmtInt(m.clientesPorEquipe || 0)}</td>
        <td class="num" style="color:${(m.criticas6h || 0) > 0 ? 'var(--danger)' : 'inherit'}">${fmtInt(m.criticas6h || 0)}</td>
        <td class="num" style="color:${(m.atrasadas || 0) > 0 ? 'var(--warning)' : 'inherit'}">${fmtInt(m.atrasadas || 0)}</td>
        <td class="num">${m.avgDuracaoH > 0 ? fmtHours(m.avgDuracaoH) : '—'}</td>
        <td class="num">${fmtInt(Math.round(m.chiTotal || 0))}</td>
        <td>${m.topBairro ? `${escapeHtml(m.topBairro)} <span class="muted">(${fmtInt(m.topBairroAfetados)})</span>` : '<span class="muted">—</span>'}</td>
        <td><button class="link-btn" data-open-city="${escapeHtml(m.municipio)}">Mapa →</button></td>
      </tr>`;
  }).join('');

  tbody.querySelectorAll('[data-city-row]').forEach(tr => {
    tr.addEventListener('click', () => {
      const city = tr.dataset.cityRow;
      selectLocation(city, null);
      switchTab('mapa');
    });
  });
}

/* ========================================================================== */
/*                              SEARCH AUTOCOMPLETE                           */
/* ========================================================================== */

function setupSearch() {
  const inputMun = $('input-municipio');
  const dropMun = $('dropdown-municipio');
  const inputBai = $('input-bairro');
  const dropBai = $('dropdown-bairro');

  function showMunSuggestions(term) {
    if (!state.snapshot) return;
    const q = normalize(term);
    const list = state.snapshot.municipalities
      .filter(m => !q || normalize(m.municipio).includes(q))
      .slice(0, 12);

    if (!list.length) { dropMun.hidden = true; return; }

    dropMun.innerHTML = list.map(m => {
      const cls = m.clientesSemLuz === 0 ? 'is-ok' : m.pctInterrompidos < 1 ? 'is-warn' : 'is-crit';
      return `
        <button class="ac-item" data-mun="${escapeHtml(m.municipio)}">
          <span class="ac-main">
            <span class="ac-name">${escapeHtml(m.municipio)}</span>
            <span class="ac-sub">${fmtInt(m.totalOcorrencias)} ocorr. • ${fmtInt(m.equipesAtivas)} equipes • ${escapeHtml(m.regionName || '')}</span>
          </span>
          <span class="ac-badge ${cls}">${fmtInt(m.clientesSemLuz)} sem luz</span>
        </button>`;
    }).join('');
    dropMun.hidden = false;

    dropMun.querySelectorAll('.ac-item').forEach(btn => {
      btn.addEventListener('click', () => {
        dropMun.hidden = true;
        selectLocation(btn.dataset.mun, null);
      });
    });
  }

  function showBairroSuggestions(term) {
    if (!state.snapshot) return;
    const q = normalize(term);
    const mNorm = state.selectedMunicipio ? normalize(state.selectedMunicipio) : '';
    const list = (state.snapshot.bairros || [])
      .filter(b => (!mNorm || normalize(b.municipio) === mNorm) && (!q || normalize(b.bairro).includes(q) || normalize(b.municipio).includes(q)))
      .slice(0, 14);

    if (!list.length) { dropBai.hidden = true; return; }

    dropBai.innerHTML = list.map(b => {
      const cls = b.afetados === 0 ? 'is-ok' : b.afetados < 50 ? 'is-warn' : 'is-crit';
      return `
        <button class="ac-item" data-mun="${escapeHtml(b.municipio)}" data-bai="${escapeHtml(b.bairro)}">
          <span class="ac-main">
            <span class="ac-name">${escapeHtml(b.bairro)}</span>
            <span class="ac-sub">${escapeHtml(b.municipio)} • ${fmtInt(b.ocorrencias)} ocorrências</span>
          </span>
          <span class="ac-badge ${cls}">${fmtInt(b.afetados)} sem luz</span>
        </button>`;
    }).join('');
    dropBai.hidden = false;

    dropBai.querySelectorAll('.ac-item').forEach(btn => {
      btn.addEventListener('click', () => {
        dropBai.hidden = true;
        selectLocation(btn.dataset.mun, btn.dataset.bai);
      });
    });
  }

  function handleAutocompleteKeys(e, dropEl) {
    if (dropEl.hidden) return;
    const items = Array.from(dropEl.querySelectorAll('.ac-item'));
    if (!items.length) return;
    let cur = items.findIndex(el => el.classList.contains('is-kb-active'));
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (cur >= 0) items[cur].classList.remove('is-kb-active');
      cur = (cur + 1) % items.length;
      items[cur].classList.add('is-kb-active');
      items[cur].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cur >= 0) items[cur].classList.remove('is-kb-active');
      cur = (cur - 1 + items.length) % items.length;
      items[cur].classList.add('is-kb-active');
      items[cur].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      (items[cur >= 0 ? cur : 0])?.click();
    } else if (e.key === 'Escape') {
      dropEl.hidden = true;
    }
  }

  inputMun.addEventListener('focus', () => showMunSuggestions(inputMun.value));
  inputMun.addEventListener('input', () => showMunSuggestions(inputMun.value));
  inputMun.addEventListener('keydown', e => handleAutocompleteKeys(e, dropMun));
  $('btn-search-municipio').addEventListener('click', () => {
    const first = dropMun.querySelector('.ac-item');
    if (first) first.click(); else showMunSuggestions(inputMun.value);
  });
  $('btn-clear-municipio').addEventListener('click', () => selectLocation(null, null));

  inputBai.addEventListener('focus', () => showBairroSuggestions(inputBai.value));
  inputBai.addEventListener('input', () => showBairroSuggestions(inputBai.value));
  inputBai.addEventListener('keydown', e => handleAutocompleteKeys(e, dropBai));
  $('btn-search-bairro').addEventListener('click', () => {
    const first = dropBai.querySelector('.ac-item');
    if (first) first.click(); else showBairroSuggestions(inputBai.value);
  });
  $('btn-clear-bairro').addEventListener('click', () => selectLocation(state.selectedMunicipio, null));

  document.addEventListener('click', e => {
    if (!e.target.closest('.search-group')) {
      dropMun.hidden = true;
      dropBai.hidden = true;
    }
  });
}

async function selectLocation(municipio, bairro = null) {
  state.selectedMunicipio = municipio || null;
  state.selectedBairro = bairro || null;
  $('input-municipio').value = municipio || '';
  $('input-bairro').value = bairro || '';
  if (municipio) {
    $('diary-quick-mun').value = municipio;
    $('diary-quick-bairro').value = bairro || '';
  }

  // Sync URL query params for shareable deep links
  try {
    const u = new URL(location.href);
    if (municipio) u.searchParams.set('cidade', municipio);
    else u.searchParams.delete('cidade');
    if (bairro) u.searchParams.set('bairro', bairro);
    else u.searchParams.delete('bairro');
    history.replaceState(null, '', u.toString());
  } catch {}

  renderScopeHeader();
  renderKpis();
  renderOccurrences();
  await Promise.all([loadHistory(), loadAnalytics(), municipio ? ensureOccurrencesLoaded() : null].filter(Boolean));

  if (municipio) {
    const munObj = state.munByNorm.get(normalize(municipio)) || state.snapshot?.municipalities?.find(m => normalize(m.municipio) === normalize(municipio));
    if (munObj?.idMunicipio) {
      await drillIntoMunicipioOnMap(munObj);
    }
  } else {
    resetMapToState();
  }
}

/* ========================================================================== */
/*                             LEAFLET INTERACTIVE MAP                        */
/* ========================================================================== */

function initMap() {
  state.map = L.map('leaflet-map', {
    center: [-22.15, -42.85],
    zoom: 8,
    zoomSnap: 0.5,
    minZoom: 7,
    maxZoom: 17,
    zoomControl: false
  });
  L.control.zoom({ position: 'bottomleft' }).addTo(state.map);
  state.baseTiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap | Dados: Enel RJ',
    maxZoom: 19
  });
  if (!state.ecoMode) state.baseTiles.addTo(state.map);
  else $('leaflet-map')?.classList.add('is-eco-map');
  state.map.on('zoomend', () => {
    if (state.showHotspots && !state.bairrosLayer) renderHotspotMarkers();
  });
  loadMunicipiosGeo();
}

async function loadMunicipiosGeo() {
  try {
    state.municipiosGeo = await fetchJsonWithTimeout('./geo/municipios.geojson', 15000);
    renderMunicipiosOnMap();
  } catch (err) {
    console.warn('Falha ao carregar GeoJSON de municípios:', err);
  }
}

function renderMapLegend() {
  const cfg = MAP_LAYERS[state.mapLayerMode] || MAP_LAYERS.pct;
  const legend = $('map-legend');
  if (!legend) return;
  legend.innerHTML = `
    <div class="legend-title">${escapeHtml(cfg.title)}</div>
    <div class="legend-items">
      ${cfg.steps.map(s => `<div class="legend-item"><span class="swatch" style="background:${s.color}"></span><span>${escapeHtml(s.label)}</span></div>`).join('')}
    </div>`;
}

function renderHotspotMarkers() {
  if (!state.map) return;
  if (state.hotspotsLayer) {
    state.map.removeLayer(state.hotspotsLayer);
    state.hotspotsLayer = null;
  }
  if (!state.showHotspots || state.bairrosLayer || !state.snapshot) return;

  const top5 = state.snapshot.municipalities
    .filter(m => m.clientesSemLuz > 0 && Array.isArray(m.center))
    .slice(0, 5);

  // Pixel-space collision avoidance so nearby cities (e.g., Niteroi, Sao Goncalo, Marica) never overlap
  const placed = [];
  const offsets = [
    [0, 0],
    [0, -34],
    [0, 34],
    [115, -30],
    [-115, -30],
    [115, 30],
    [-115, 30],
    [0, -68],
    [0, 68],
    [140, 0],
    [-140, 0]
  ];

  const markers = top5.map(m => {
    const labelText = `${m.municipio} • ${fmtCompactInt(m.clientesSemLuz)}`;
    const estW = Math.max(120, labelText.length * 8 + 38);
    const estH = 30;
    const basePt = state.map.latLngToContainerPoint(m.center);

    let chosenOff = [0, 0];
    let chosenBox = { x1: basePt.x - estW / 2, y1: basePt.y - estH / 2, x2: basePt.x + estW / 2, y2: basePt.y + estH / 2 };
    for (const [dx, dy] of offsets) {
      const box = { x1: basePt.x + dx - estW / 2, y1: basePt.y + dy - estH / 2, x2: basePt.x + dx + estW / 2, y2: basePt.y + dy + estH / 2 };
      const collides = placed.some(b => !(box.x2 + 6 < b.x1 || box.x1 - 6 > b.x2 || box.y2 + 6 < b.y1 || box.y1 - 6 > b.y2));
      if (!collides) {
        chosenOff = [dx, dy];
        chosenBox = box;
        break;
      }
    }
    placed.push(chosenBox);

    const [dx, dy] = chosenOff;
    const icon = L.divIcon({
      className: 'hotspot-marker',
      html: `<div class="hotspot-tag" style="position:relative;left:${dx}px;top:${dy}px"><span class="hotspot-pulse"></span><span>${escapeHtml(labelText)}</span></div>`,
      iconSize: [0, 0]
    });
    const mk = L.marker(m.center, { icon, interactive: true });
    mk.on('click', () => selectLocation(m.municipio, null));
    return mk;
  });
  state.hotspotsLayer = L.layerGroup(markers).addTo(state.map);
}

function renderMunicipiosOnMap() {
  if (!state.map || !state.municipiosGeo || !state.snapshot) return;
  if (state.bairrosLayer) return;

  if (state.municipiosLayer) {
    state.map.removeLayer(state.municipiosLayer);
    state.municipiosLayer = null;
  }

  renderMapLegend();

  const cfg = MAP_LAYERS[state.mapLayerMode] || MAP_LAYERS.pct;
  const byIbge = new Map();
  const byNorm = new Map();
  for (const m of state.snapshot.municipalities) {
    if (m.idMunicipio) byIbge.set(String(m.idMunicipio), m);
    byNorm.set(normalize(m.municipio), m);
  }

  state.municipiosLayer = L.geoJSON(state.municipiosGeo, {
    style: feature => {
      const p = feature.properties || {};
      const m = byIbge.get(String(p.CD_MUN)) || byNorm.get(normalize(p.NM_MUN));
      const val = cfg.value(m);
      return {
        fillColor: colorForLayerValue(state.mapLayerMode, val),
        fillOpacity: val > 0 ? 0.64 : 0.24,
        color: '#475569',
        weight: 1.1
      };
    },
    onEachFeature: (feature, layer) => {
      const p = feature.properties || {};
      const m = byIbge.get(String(p.CD_MUN)) || byNorm.get(normalize(p.NM_MUN));
      const name = m?.municipio || p.NM_MUN || 'Município';
      const html = `
        <div class="tt-title">${escapeHtml(name)}</div>
        <div class="tt-grid">
          <span class="tt-k">Sem energia:</span><span class="tt-v ${m?.clientesSemLuz ? 'danger' : ''}">${fmtInt(m?.clientesSemLuz || 0)}</span>
          <span class="tt-k">% Interrompidos:</span><span class="tt-v">${fmtPct(m?.pctInterrompidos || 0)}</span>
          <span class="tt-k">Ocorrências:</span><span class="tt-v">${fmtInt(m?.totalOcorrencias || 0)}</span>
          <span class="tt-k">Equipes ativas:</span><span class="tt-v">${fmtInt(m?.equipesAtivas || 0)} (${fmtInt(m?.clientesPorEquipe || 0)}/eq)</span>
          <span class="tt-k">Críticas ≥6h:</span><span class="tt-v">${fmtInt(m?.criticas6h || 0)}</span>
          <span class="tt-k">Saúde da Rede:</span><span class="tt-v">${m?.healthScore ?? 100}/100</span>
        </div>`;

      layer.bindTooltip(html, { className: 'enel-tooltip', sticky: true });
      layer.on('mouseover', () => layer.setStyle({ weight: 2.5, fillOpacity: 0.82 }));
      layer.on('mouseout', () => state.municipiosLayer?.resetStyle(layer));
      layer.on('click', () => { if (m) selectLocation(m.municipio, null); });
    }
  }).addTo(state.map);

  renderHotspotMarkers();
}

async function drillIntoMunicipioOnMap(munObj) {
  if (!state.map || !munObj?.idMunicipio) return;
  const cdMun = String(munObj.idMunicipio);

  $('btn-map-back').hidden = false;
  $('map-breadcrumb').textContent = `${munObj.municipio} • Carregando bairros...`;

  try {
    let bGeo = state.bairrosCache.get(cdMun);
    if (!bGeo) {
      bGeo = await fetchJsonWithTimeout(`./geo/bairros/${cdMun}.geojson`, 12000);
      state.bairrosCache.set(cdMun, bGeo);
    }

    if (state.municipiosLayer) { state.map.removeLayer(state.municipiosLayer); state.municipiosLayer = null; }
    if (state.hotspotsLayer) { state.map.removeLayer(state.hotspotsLayer); state.hotspotsLayer = null; }
    if (state.bairrosLayer) { state.map.removeLayer(state.bairrosLayer); state.bairrosLayer = null; }

    const regById = new Map();
    for (const r of state.snapshot?.regioesGeo || []) {
      if (r.m === cdMun) regById.set(r.id, r);
    }
    const mNorm = normalize(munObj.municipio);
    const baiByNorm = new Map();
    for (const b of state.snapshot?.bairros || []) {
      if (normalize(b.municipio) === mNorm) baiByNorm.set(normalize(b.bairro), b);
    }

    state.bairrosLayer = L.geoJSON(bGeo, {
      style: feature => {
        const p = feature.properties || {};
        const reg = regById.get(String(p.CD_LOCALIDADE));
        const bInfo = baiByNorm.get(normalize(p.NM_LOCALIDADE));
        const regTotal = reg ? (reg.t ?? ((reg.b1 || 0) + (reg.b3 || 0) + (reg.b6 || 0) + (reg.b12 || 0) + (reg.b24 || 0) + (reg.b48 || 0))) : 0;
        const count = Math.max(bInfo?.afetados || 0, regTotal);
        const isSelected = state.selectedBairro && normalize(p.NM_LOCALIDADE) === normalize(state.selectedBairro);
        return {
          fillColor: colorForBairroAffected(count),
          fillOpacity: isSelected ? 0.85 : count > 0 ? 0.65 : 0.2,
          color: isSelected ? '#1d4ed8' : '#334155',
          weight: isSelected ? 2.6 : 0.8
        };
      },
      onEachFeature: (feature, layer) => {
        const p = feature.properties || {};
        const bName = p.NM_LOCALIDADE || 'Bairro';
        const reg = regById.get(String(p.CD_LOCALIDADE));
        const bInfo = baiByNorm.get(normalize(bName));
        const regTotal = reg ? (reg.t ?? ((reg.b1 || 0) + (reg.b3 || 0) + (reg.b6 || 0) + (reg.b12 || 0) + (reg.b24 || 0) + (reg.b48 || 0))) : 0;
        const count = Math.max(bInfo?.afetados || 0, regTotal);

        const html = `
          <div class="tt-title">${escapeHtml(bName)}</div>
          <div class="tt-grid">
            <span class="tt-k">Município:</span><span class="tt-v">${escapeHtml(munObj.municipio)}</span>
            <span class="tt-k">Sem energia:</span><span class="tt-v ${count > 0 ? 'danger' : ''}">${fmtInt(count)}</span>
            <span class="tt-k">Ocorrências:</span><span class="tt-v">${fmtInt(bInfo?.ocorrencias || 0)}</span>
            ${bInfo?.previsao ? `<span class="tt-k">Previsão:</span><span class="tt-v">${escapeHtml(bInfo.previsao)}</span>` : ''}
          </div>`;

        layer.bindTooltip(html, { className: 'enel-tooltip', sticky: true });
        layer.on('mouseover', () => layer.setStyle({ weight: 2.4, fillOpacity: 0.85 }));
        layer.on('mouseout', () => state.bairrosLayer?.resetStyle(layer));
        layer.on('click', () => selectLocation(munObj.municipio, bName));
      }
    }).addTo(state.map);

    const bounds = state.bairrosLayer.getBounds();
    if (bounds.isValid()) state.map.fitBounds(bounds, { padding: [24, 24], maxZoom: 13 });
    $('map-breadcrumb').textContent = state.selectedBairro
      ? `${munObj.municipio} › ${state.selectedBairro}`
      : `${munObj.municipio} (${bGeo.features.length} bairros)`;
  } catch (err) {
    console.warn('Sem GeoJSON de bairros para', cdMun, err);
    $('map-breadcrumb').textContent = munObj.municipio;
    if (munObj.center) state.map.setView(munObj.center, 11);
  }
}

function resetMapToState() {
  if (!state.map) return;
  if (state.bairrosLayer) { state.map.removeLayer(state.bairrosLayer); state.bairrosLayer = null; }
  $('btn-map-back').hidden = true;
  $('map-breadcrumb').textContent = 'Clique em um município para ver os bairros';
  renderMunicipiosOnMap();
  state.map.setView([-22.15, -42.85], 8);
}

function stopRadarAnimation() {
  if (state.radarTimer) {
    clearInterval(state.radarTimer);
    state.radarTimer = null;
  }
  const btn = $('btn-radar-play');
  if (btn) btn.textContent = '▶';
}

function showRadarFrame(idx) {
  if (!state.map || !state.radarFrames.length) return;
  const i = Math.max(0, Math.min(state.radarFrames.length - 1, idx));
  state.radarIdx = i;
  const frame = state.radarFrames[i];
  const url = `${state.radarHost}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`;
  if (state.radarLayer) state.map.removeLayer(state.radarLayer);
  state.radarLayer = L.tileLayer(url, { opacity: 0.58, zIndex: 350, maxNativeZoom: 7, maxZoom: 17 }).addTo(state.map);

  const slider = $('radar-slider');
  if (slider) {
    slider.max = String(state.radarFrames.length - 1);
    slider.value = String(i);
  }
  const tEl = $('radar-time');
  if (tEl) {
    tEl.textContent = new Date(frame.time * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
}

async function toggleRainRadar() {
  const btn = $('btn-map-radar');
  const ctrls = $('radar-controls');
  if (state.radarOn) {
    state.radarOn = false;
    stopRadarAnimation();
    if (state.radarLayer) { state.map.removeLayer(state.radarLayer); state.radarLayer = null; }
    btn.classList.remove('is-radar-on');
    ctrls.hidden = true;
    return;
  }

  try {
    showToast('Carregando radar de chuva ao vivo (RainViewer)...');
    const data = await fetchJsonWithTimeout('https://api.rainviewer.com/public/weather-maps.json', 10000);
    const frames = [...(data?.radar?.past || []), ...(data?.radar?.nowcast || [])];
    if (!frames.length) throw new Error('Sem quadros de radar');
    state.radarHost = data.host || 'https://tilecache.rainviewer.com';
    state.radarFrames = frames;
    state.radarOn = true;
    btn.classList.add('is-radar-on');
    ctrls.hidden = false;
    showRadarFrame(frames.length - 1);
  } catch (err) {
    console.warn('RainViewer erro:', err);
    showToast('Não foi possível carregar o radar de chuva agora.');
  }
}

function toggleRadarPlay() {
  if (state.radarTimer) {
    stopRadarAnimation();
    return;
  }
  if (!state.radarFrames.length) return;
  $('btn-radar-play').textContent = '⏸';
  state.radarTimer = setInterval(() => {
    const next = (state.radarIdx + 1) % state.radarFrames.length;
    showRadarFrame(next);
  }, 750);
}

function locateUserGps() {
  if (!navigator.geolocation) { showToast('Geolocalização não disponível neste navegador.'); return; }
  showToast('Obtendo sua localização...');
  navigator.geolocation.getCurrentPosition(
    pos => {
      const { latitude, longitude } = pos.coords;
      if (state.gpsMarker) state.map.removeLayer(state.gpsMarker);
      state.gpsMarker = L.circleMarker([latitude, longitude], {
        radius: 8, fillColor: '#2563eb', color: '#ffffff', weight: 3, fillOpacity: 1
      }).addTo(state.map).bindTooltip('Você está aqui', { className: 'enel-tooltip' });

      let nearest = null, bestDist = Infinity;
      for (const m of state.snapshot?.municipalities || []) {
        if (!m.center) continue;
        const d = Math.hypot(m.center[0] - latitude, m.center[1] - longitude);
        if (d < bestDist) { bestDist = d; nearest = m; }
      }
      if (nearest && bestDist < 0.8) {
        selectLocation(nearest.municipio, null);
        showToast(`Localizado próximo a ${nearest.municipio}`);
      } else {
        state.map.setView([latitude, longitude], 12);
      }
    },
    () => showToast('Não foi possível acessar o GPS. Verifique a permissão.')
  );
}

/* ========================================================================== */
/*                           OCCURRENCES VIEW                                 */
/* ========================================================================== */

function syncQuickFilterButtons() {
  let scoped = state.occurrences;
  if (state.selectedMunicipio) {
    const mn = normalize(state.selectedMunicipio);
    scoped = scoped.filter(o => normalize(o.m) === mn);
  }
  if (state.selectedBairro) {
    const bn = normalize(state.selectedBairro);
    scoped = scoped.filter(o => normalize(o.b) === bn);
  }
  const counts = {
    all: scoped.length,
    new: scoped.filter(o => o.nw === 1 || (o.up || 0) > 0).length,
    crit6h: scoped.filter(o => o.d >= 6).length,
    crit24h: scoped.filter(o => o.d >= 24).length,
    overdue: scoped.filter(o => o.ov === 1).length,
    exec: scoped.filter(o => normalize(o.st).includes('execu')).length,
    desl: scoped.filter(o => normalize(o.st).includes('desloc')).length,
    prep: scoped.filter(o => normalize(o.st).includes('prepara')).length
  };
  const labels = {
    all: 'Todas',
    new: '🆕 Novas / Pioraram',
    crit6h: '⚠️ Críticas (≥6h)',
    crit24h: '🔴 +24h',
    overdue: '⏰ Previsão atrasada',
    exec: '🔧 Em execução',
    desl: '🚗 Em deslocamento',
    prep: '⏳ Em preparação'
  };
  document.querySelectorAll('#occ-quick-pills .qpill').forEach(b => {
    const k = b.dataset.qfilter;
    b.classList.toggle('is-active', k === state.occFilters.quick);
    if (labels[k]) b.textContent = `${labels[k]} (${fmtInt(counts[k] || 0)})`;
  });
}

function getFilteredOccurrences() {
  let list = state.occurrences;
  if (state.selectedMunicipio) {
    const mNorm = normalize(state.selectedMunicipio);
    list = list.filter(o => normalize(o.m) === mNorm);
  }
  if (state.selectedBairro) {
    const bNorm = normalize(state.selectedBairro);
    list = list.filter(o => normalize(o.b) === bNorm);
  }
  const { q, type, bucket, quick, sort } = state.occFilters;
  if (q) {
    const qn = normalize(q);
    list = list.filter(o =>
      normalize(o.m).includes(qn) ||
      normalize(o.b).includes(qn) ||
      normalize(o.n).includes(qn) ||
      normalize(o.c).includes(qn) ||
      normalize(o.st).includes(qn)
    );
  }
  if (type === 'emergencial') list = list.filter(o => !isScheduled(o.tp));
  if (type === 'programada') list = list.filter(o => isScheduled(o.tp));
  if (bucket) list = list.filter(o => bucketForHours(o.d) === bucket);

  if (quick === 'new') list = list.filter(o => o.nw === 1 || (o.up || 0) > 0);
  else if (quick === 'crit6h') list = list.filter(o => o.d >= 6);
  else if (quick === 'crit24h') list = list.filter(o => o.d >= 24);
  else if (quick === 'overdue') list = list.filter(o => o.ov === 1);
  else if (quick === 'exec') list = list.filter(o => normalize(o.st).includes('execu'));
  else if (quick === 'desl') list = list.filter(o => normalize(o.st).includes('desloc'));
  else if (quick === 'prep') list = list.filter(o => normalize(o.st).includes('prepara'));

  const sorted = list.slice();
  if (sort === 'duracao') sorted.sort((a, b) => b.d - a.d || b.a - a.a);
  else if (sort === 'recentes') sorted.sort((a, b) => a.d - b.d || b.a - a.a);
  else if (sort === 'chi') sorted.sort((a, b) => b.chi - a.chi);
  else sorted.sort((a, b) => b.a - a.a || b.d - a.d);

  return sorted;
}

function renderOccurrences() {
  if (!state.snapshot) return;

  const scopeTitle = state.selectedBairro
    ? `• ${state.selectedBairro}, ${state.selectedMunicipio}`
    : state.selectedMunicipio
      ? `• ${state.selectedMunicipio}`
      : '• Todo o RJ';
  $('occ-scope-subtitle').textContent = scopeTitle;
  $('top-bairros-scope').textContent = state.selectedMunicipio ? `(${state.selectedMunicipio})` : '(RJ)';
  syncQuickFilterButtons();

  const topCities = state.snapshot.municipalities.filter(m => m.clientesSemLuz > 0).slice(0, 8);
  $('top-cities-chips').innerHTML = topCities.map(m => `
    <button class="rank-chip" data-rank-mun="${escapeHtml(m.municipio)}">
      <span>${escapeHtml(m.municipio)}</span>
      <strong>${fmtInt(m.clientesSemLuz)}</strong>
    </button>`).join('');
  $('top-cities-chips').querySelectorAll('[data-rank-mun]').forEach(btn => {
    btn.addEventListener('click', () => selectLocation(btn.dataset.rankMun, null));
  });

  const mNorm = state.selectedMunicipio ? normalize(state.selectedMunicipio) : '';
  const topBairros = (state.snapshot.bairros || [])
    .filter(b => (!mNorm || normalize(b.municipio) === mNorm) && b.afetados > 0)
    .slice(0, 8);
  $('top-bairros-chips').innerHTML = topBairros.length
    ? topBairros.map(b => `
      <button class="rank-chip" data-rank-mun="${escapeHtml(b.municipio)}" data-rank-bai="${escapeHtml(b.bairro)}">
        <span>${escapeHtml(b.bairro)}${!mNorm ? ` (${escapeHtml(b.municipio)})` : ''}</span>
        <strong>${fmtInt(b.afetados)}</strong>
      </button>`).join('')
    : '<span class="muted" style="font-size:12px">Sem bairros afetados neste recorte</span>';
  $('top-bairros-chips').querySelectorAll('[data-rank-bai]').forEach(btn => {
    btn.addEventListener('click', () => selectLocation(btn.dataset.rankMun, btn.dataset.rankBai));
  });

  const filtered = getFilteredOccurrences();
  const hasFilter = Boolean(state.occFilters.q || state.occFilters.type || state.occFilters.bucket || state.occFilters.quick !== 'all');
  $('btn-clear-occ-filters').hidden = !hasFilter;
  $('occ-count-label').textContent = `Exibindo ${fmtInt(Math.min(filtered.length, state.occPageLimit))} de ${fmtInt(filtered.length)} ocorrências`;

  const slice = filtered.slice(0, state.occPageLimit);
  const container = $('occ-list');

  if (!slice.length) {
    container.innerHTML = '<div class="empty-state card" style="grid-column:1/-1">Nenhuma ocorrência encontrada com os filtros atuais.</div>';
    $('occ-load-more-wrap').hidden = true;
    return;
  }

  container.innerHTML = slice.map(o => {
    const prog = isScheduled(o.tp);
    const stNorm = normalize(o.st);
    const stCls = stNorm.includes('execu') ? 'pill-prog' : stNorm.includes('desloc') ? 'pill-exec' : stNorm.includes('prepara') ? 'pill-prep' : 'pill-neutral';
    return `
      <article class="occ-card ${prog ? 'is-prog' : ''}">
        <div class="occ-top">
          <div>
            <div class="occ-loc">${escapeHtml(o.b)}</div>
            <div class="occ-city">${escapeHtml(o.m)}</div>
          </div>
          <div class="occ-affected">
            <strong>${fmtInt(o.a)}</strong>
            <span>afetados</span>
          </div>
        </div>
        <div class="occ-badges">
          ${o.nw ? '<span class="pill pill-new">🆕 NOVA</span>' : ''}
          ${o.up ? `<span class="pill pill-grow">📈 +${fmtInt(o.up)}</span>` : ''}
          <span class="pill ${prog ? 'pill-prog' : 'pill-emerg'}">${prog ? 'Programada' : 'Emergencial'}</span>
          <span class="pill ${stCls}">${escapeHtml(o.st)}</span>
          ${o.ov ? '<span class="pill pill-emerg">⏰ ATRASADA</span>' : ''}
          <span class="pill pill-neutral">${escapeHtml(o.c)}</span>
        </div>
        <div class="occ-details">
          <div class="occ-kv"><span>Duração</span><strong>${fmtHours(o.d)}</strong></div>
          <div class="occ-kv forecast"><span>Previsão retorno</span><strong style="${o.ov ? 'color:var(--danger)' : ''}">${escapeHtml(o.pr || 'Não informada')}</strong></div>
          <div class="occ-kv"><span>Início</span><strong>${fmtDateTimeBR(o.dt)}</strong></div>
          <div class="occ-kv"><span>Protocolo / CHI</span><button class="occ-proto-btn" data-copy="${escapeHtml(o.n)}" title="Copiar número">${escapeHtml(o.n)}</button> <span class="muted" style="display:inline">(${fmtInt(Math.round(o.chi || 0))} CHI)</span></div>
        </div>
      </article>`;
  }).join('');

  container.querySelectorAll('[data-copy]').forEach(btn => {
    btn.addEventListener('click', () => {
      navigator.clipboard?.writeText(btn.dataset.copy).catch(() => {});
      showToast(`Ocorrência ${btn.dataset.copy} copiada!`);
    });
  });

  $('occ-load-more-wrap').hidden = filtered.length <= state.occPageLimit;
}

/* ========================================================================== */
/*                             HISTORY & CHARTS                               */
/* ========================================================================== */

async function renderCharts() {
  if (!state.snapshot) return;
  if (typeof Chart === 'undefined') {
    const ok = await ensureChartJs();
    if (!ok || typeof Chart === 'undefined') return;
  }
  state.dirty.historico = false;
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.08)';
  const tickColor = isDark ? '#94a3b8' : '#64748b';

  $('hist-scope-subtitle').textContent = state.selectedMunicipio ? `• ${state.selectedMunicipio}` : '• Toda a Enel RJ';
  $('hist-persistence-info').textContent = state.mode === 'cloudflare-d1'
    ? 'Série histórica persistida 24/7 no Cloudflare D1 (Cron automático a cada 5 min, independente do PC).'
    : state.mode === 'local-sqlite'
      ? 'Série histórica persistida no banco SQLite local (coleta automática a cada 5 min).'
      : 'Série histórica persistida na nuvem GitHub (backup automático).';

  const pts = state.historyPoints.length
    ? state.historyPoints
    : [{
        t: state.snapshot.meta.collectedAt,
        ci: getScopedMetrics().interrupted,
        oc: getScopedMetrics().totalOcc,
        eq: getScopedMetrics().crews
      }];

  const clientsArr = pts.map(p => Number(p.ci) || 0);
  const occArr = pts.map(p => Number(p.oc) || 0);
  const eqArr = pts.map(p => Number(p.eq) || 0);

  $('hist-peak-clients').textContent = fmtInt(Math.max(0, ...clientsArr));
  $('hist-avg-clients').textContent = fmtInt(Math.round(clientsArr.reduce((a, b) => a + b, 0) / Math.max(1, clientsArr.length)));
  $('hist-peak-occ').textContent = fmtInt(Math.max(0, ...occArr));
  $('hist-points-count').textContent = fmtInt(pts.length);

  $('chart-timeline-note').textContent = pts.length < 3
    ? 'As coletas automáticas a cada 5 minutos estão acumulando histórico contínuo — a linha ficará mais granular a cada ciclo.'
    : `Exibindo ${pts.length} registros persistidos no período selecionado (${state.historyRange}). Clique na legenda para ligar/desligar séries.`;

  const labels = pts.map(p => {
    const d = new Date(p.t);
    if (state.historyRange === '7d' || state.historyRange === '30d') {
      return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit' }) + 'h';
    }
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  });

  const datasets = [
    {
      label: state.selectedMunicipio ? `Sem luz (${state.selectedMunicipio})` : 'Clientes sem luz (RJ)',
      data: clientsArr,
      borderColor: '#dc2626',
      backgroundColor: 'rgba(220, 38, 38, 0.14)',
      fill: true,
      tension: 0.3,
      pointRadius: pts.length < 20 ? 4 : 1.5,
      yAxisID: 'y'
    }
  ];

  if (state.compareCity && state.comparePoints.length) {
    const cmpByTime = new Map(state.comparePoints.map(p => [p.t, Number(p.ci) || 0]));
    datasets.push({
      label: `Comparar: ${state.compareCity}`,
      data: pts.map(p => cmpByTime.get(p.t) ?? 0),
      borderColor: '#9333ea',
      backgroundColor: 'rgba(147, 51, 234, 0.1)',
      fill: false,
      tension: 0.3,
      pointRadius: pts.length < 20 ? 4 : 1.5,
      yAxisID: 'y'
    });
  } else {
    datasets.push(
      {
        label: 'Ocorrências ativas',
        data: occArr,
        borderColor: '#2563eb',
        backgroundColor: 'transparent',
        borderDash: [5, 4],
        tension: 0.3,
        pointRadius: pts.length < 20 ? 3 : 0,
        yAxisID: 'y1'
      },
      {
        label: 'Equipes em campo',
        data: eqArr,
        borderColor: '#16a34a',
        backgroundColor: 'transparent',
        tension: 0.3,
        pointRadius: pts.length < 20 ? 3 : 0,
        yAxisID: 'y1'
      }
    );
  }

  const timelineOpts = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: { legend: { labels: { color: tickColor, usePointStyle: true } } },
    scales: {
      x: { ticks: { color: tickColor, maxTicksLimit: 8 }, grid: { color: gridColor } },
      y: { position: 'left', beginAtZero: true, ticks: { color: tickColor }, grid: { color: gridColor } },
      y1: { position: 'right', beginAtZero: true, ticks: { color: tickColor }, grid: { drawOnChartArea: false } }
    }
  };
  if (state.chartTimeline) {
    state.chartTimeline.data.labels = labels;
    state.chartTimeline.data.datasets = datasets;
    state.chartTimeline.options = timelineOpts;
    state.chartTimeline.update('none');
  } else {
    state.chartTimeline = new Chart($('chart-timeline'), {
      type: 'line',
      data: { labels, datasets },
      options: timelineOpts
    });
  }

  // Top 10 municipalities bar chart (flicker-free in-place update)
  const top10 = state.snapshot.municipalities.slice(0, 10);
  const top10Data = {
    labels: top10.map(m => m.municipio),
    datasets: [{
      label: 'Clientes sem luz',
      data: top10.map(m => m.clientesSemLuz),
      backgroundColor: top10.map(m => colorForPct(m.pctInterrompidos)),
      borderRadius: 6
    }]
  };
  const hBarOpts = {
    indexAxis: 'y',
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { beginAtZero: true, ticks: { color: tickColor }, grid: { color: gridColor } },
      y: { ticks: { color: tickColor, font: { size: 11 } }, grid: { display: false } }
    }
  };
  if (state.chartTopCities) {
    state.chartTopCities.data = top10Data;
    state.chartTopCities.options = hBarOpts;
    state.chartTopCities.update('none');
  } else {
    state.chartTopCities = new Chart($('chart-top-cities'), { type: 'bar', data: top10Data, options: hBarOpts });
  }

  // Macro-Regions chart (flicker-free in-place update)
  const regs = state.snapshot.regions || [];
  const regData = {
    labels: regs.map(r => r.name),
    datasets: [{
      label: 'Clientes sem luz',
      data: regs.map(r => r.clientesSemLuz),
      backgroundColor: regs.map(r => colorForPct(r.pctInterrompidos)),
      borderRadius: 6
    }]
  };
  if (state.chartRegions) {
    state.chartRegions.data = regData;
    state.chartRegions.options = hBarOpts;
    state.chartRegions.update('none');
  } else {
    state.chartRegions = new Chart($('chart-regions'), { type: 'bar', data: regData, options: hBarOpts });
  }

  // Causes, Status & Forecast compliance 3-col breakdown
  const causes = (state.snapshot.causes || []).slice(0, 5);
  const statuses = (state.snapshot.statuses || []).slice(0, 5);
  const maxCause = Math.max(1, ...causes.map(c => c.afetados));
  const maxStatus = Math.max(1, ...statuses.map(s => s.ocorrencias));
  const prev = state.snapshot.summary.previsoes || {};
  const noPrazo = Math.max(0, (prev.comPrevisao || 0) - (prev.atrasadas || 0));
  const maxPrev = Math.max(1, noPrazo, prev.atrasadas || 0, prev.semPrevisao || 0);

  $('causes-status-breakdown').innerHTML = `
    <div>
      <div class="bd-group-title">Principais Causas (Afetados)</div>
      ${causes.map(c => `
        <div class="bd-row">
          <div class="bd-row-head"><span>${escapeHtml(c.causa)}</span><strong>${fmtInt(c.afetados)} (${fmtInt(c.ocorrencias)})</strong></div>
          <div class="bd-bar"><div class="bd-fill" style="width:${Math.max(4, Math.round((c.afetados / maxCause) * 100))}%;background:#dc2626"></div></div>
        </div>`).join('')}
    </div>
    <div>
      <div class="bd-group-title">Status de Campo (Ocorrências)</div>
      ${statuses.map(s => `
        <div class="bd-row">
          <div class="bd-row-head"><span>${escapeHtml(s.status)}</span><strong>${fmtInt(s.ocorrencias)} (${fmtInt(s.afetados)} cli.)</strong></div>
          <div class="bd-bar"><div class="bd-fill" style="width:${Math.max(4, Math.round((s.ocorrencias / maxStatus) * 100))}%;background:#2563eb"></div></div>
        </div>`).join('')}
    </div>
    <div>
      <div class="bd-group-title">Cumprimento de Previsões</div>
      <div class="bd-row">
        <div class="bd-row-head"><span>No prazo oficial</span><strong>${fmtInt(noPrazo)}</strong></div>
        <div class="bd-bar"><div class="bd-fill" style="width:${Math.max(4, Math.round((noPrazo / maxPrev) * 100))}%;background:#16a34a"></div></div>
      </div>
      <div class="bd-row">
        <div class="bd-row-head"><span>Previsão vencida / atrasada</span><strong>${fmtInt(prev.atrasadas || 0)}</strong></div>
        <div class="bd-bar"><div class="bd-fill" style="width:${Math.max(4, Math.round(((prev.atrasadas || 0) / maxPrev) * 100))}%;background:#dc2626"></div></div>
      </div>
      <div class="bd-row">
        <div class="bd-row-head"><span>Sem previsão informada</span><strong>${fmtInt(prev.semPrevisao || 0)}</strong></div>
        <div class="bd-bar"><div class="bd-fill" style="width:${Math.max(4, Math.round(((prev.semPrevisao || 0) / maxPrev) * 100))}%;background:#64748b"></div></div>
      </div>
    </div>`;

  renderHighlights();
}

function renderHighlights() {
  const bigEl = $('highlights-biggest');
  const longEl = $('highlights-longest');
  if (!bigEl || !longEl) return;

  const biggest = state.snapshot?.highlights?.biggestOutages || state.occurrences.slice(0, 5);
  const longest = state.snapshot?.highlights?.longestOutages || state.occurrences.slice().sort((a, b) => b.d - a.d).slice(0, 5);

  const renderList = (el, items, mode) => {
    if (!items.length) {
      el.innerHTML = '<div class="fav-empty">Sem ocorrências ativas no momento.</div>';
      return;
    }
    el.innerHTML = items.map(o => `
      <button class="hl-row" data-hl-mun="${escapeHtml(o.m)}" data-hl-bai="${escapeHtml(o.b)}">
        <div class="hl-main">
          <div class="hl-title">${escapeHtml(o.b)} • ${escapeHtml(o.m)}</div>
          <div class="hl-sub">${escapeHtml(o.st)}${o.pr ? ` • Prev: ${escapeHtml(o.pr)}` : ''} • #${escapeHtml(o.n)}</div>
        </div>
        <div class="hl-stat">
          <strong>${mode === 'big' ? fmtInt(o.a) : fmtHours(o.d)}</strong>
          <span>${mode === 'big' ? fmtHours(o.d) : `${fmtInt(o.a)} afetados`}</span>
        </div>
      </button>`).join('');

    el.querySelectorAll('.hl-row').forEach(btn => {
      btn.addEventListener('click', () => {
        selectLocation(btn.dataset.hlMun, btn.dataset.hlBai);
        switchTab('mapa');
      });
    });
  };

  renderList(bigEl, biggest, 'big');
  renderList(longEl, longest, 'long');
  renderAnalyticsSection();
}

function renderAnalyticsSection() {
  const an = state.analytics;
  const hCard = $('hourly-profile-card');
  const bGrid = $('analytics-bottom-grid');
  if (!hCard || !bGrid) return;

  if (!an || !an.hourlyProfile?.length) {
    hCard.hidden = true;
    bGrid.hidden = true;
    return;
  }
  if (typeof Chart === 'undefined') {
    ensureChartJs().then(ok => { if (ok && isTabVisible('historico')) renderAnalyticsSection(); });
    return;
  }

  hCard.hidden = false;
  bGrid.hidden = false;
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.08)';
  const tickColor = isDark ? '#94a3b8' : '#64748b';
  const nowBrtHour = new Date(Date.now() - 3 * 3600e3).getUTCHours();

  $('hourly-scope-label').textContent = an.municipio ? `• ${an.municipio}` : '• Toda a Enel RJ';
  const pills = [];
  if (an.worstHour) pills.push(`<span class="hm-pill is-worst">🔥 Pior horário: ${an.worstHour.label} (méd. ${fmtInt(an.worstHour.avgClients)})</span>`);
  if (an.bestHour) pills.push(`<span class="hm-pill is-best">✅ Mais tranquilo: ${an.bestHour.label} (méd. ${fmtInt(an.bestHour.avgClients)})</span>`);
  if (an.stats?.totalSnapshots) pills.push(`<span class="hm-pill">Base D1: ${fmtInt(an.stats.totalSnapshots)} coletas (${an.stats.spanHours}h)</span>`);
  $('hourly-meta-pills').innerHTML = pills.join('');

  const worstHr = an.worstHour?.hour;
  const hrData = {
    labels: an.hourlyProfile.map(h => h.label),
    datasets: [{
      label: 'Média de clientes sem luz',
      data: an.hourlyProfile.map(h => h.avgClients),
      backgroundColor: an.hourlyProfile.map(h =>
        h.hour === worstHr ? '#dc2626'
          : h.hour === nowBrtHour ? '#2563eb'
            : h.samples === 0 ? 'rgba(148,163,184,0.2)'
              : 'rgba(249, 115, 22, 0.72)'
      ),
      borderRadius: 5
    }]
  };
  const hrOpts = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          afterLabel: ctx => {
            const slot = an.hourlyProfile[ctx.dataIndex];
            return slot ? `Pico: ${fmtInt(slot.maxClients)} • ${slot.samples} coletas` : '';
          }
        }
      }
    },
    scales: {
      x: { ticks: { color: tickColor, font: { size: 10.5 } }, grid: { display: false } },
      y: { beginAtZero: true, ticks: { color: tickColor }, grid: { color: gridColor } }
    }
  };
  if (state.chartHourly) {
    state.chartHourly.data = hrData;
    state.chartHourly.options = hrOpts;
    state.chartHourly.update('none');
  } else {
    state.chartHourly = new Chart($('chart-hourly-profile'), { type: 'bar', data: hrData, options: hrOpts });
  }

  // City Reliability Ranking
  const relEl = $('reliability-list');
  const cities = (an.cityReliability || []).slice(0, 10);
  relEl.innerHTML = cities.length ? cities.map((c, idx) => {
    const barColor = c.reliabilityPct >= 80 ? '#16a34a' : c.reliabilityPct >= 45 ? '#f59e0b' : '#dc2626';
    return `
      <button class="rel-row" data-rel-city="${escapeHtml(c.municipio)}">
        <div class="rel-row-top">
          <span>${idx + 1}. ${escapeHtml(c.municipio)}</span>
          <span style="color:${barColor}">${c.reliabilityPct}% estável</span>
        </div>
        <div class="rel-row-sub">
          <span>Méd: <strong>${fmtInt(c.avgClients)}</strong> • Pico: <strong>${fmtInt(c.peakClients)}</strong></span>
          <span>${c.hoursCrit100}h com ≥100 sem luz</span>
        </div>
        <div class="rel-bar"><div class="rel-bar-fill" style="width:${Math.max(4, c.reliabilityPct)}%;background:${barColor}"></div></div>
      </button>`;
  }).join('') : '<div class="fav-empty">Acumulando dados históricos...</div>';
  relEl.querySelectorAll('[data-rel-city]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectLocation(btn.dataset.relCity, null);
      switchTab('mapa');
    });
  });

  // Official Enel Bulletin Feed
  const bfEl = $('bulletin-feed-list');
  const feed = an.bulletinFeed || [];
  bfEl.innerHTML = feed.length ? feed.map(b => {
    const d = Number(b.deltaClients) || 0;
    const cls = d > 0 ? 'up' : d < 0 ? 'down' : 'flat';
    const dTxt = d > 0 ? `+${fmtInt(d)}` : d < 0 ? fmtInt(d) : '0';
    return `
      <div class="bulletin-row">
        <div>
          <div class="bulletin-time">Boletim ${escapeHtml(b.enelLastUpdate)}</div>
          <div class="bulletin-meta">${fmtInt(b.occ)} ocorr. • ${fmtInt(b.crews)} equipes</div>
        </div>
        <div class="bulletin-right">
          <span class="bulletin-val">${fmtInt(b.clients)} sem luz</span>
          <span class="bulletin-delta ${cls}">${dTxt}</span>
        </div>
      </div>`;
  }).join('') : '<div class="fav-empty">Sem boletins registrados ainda.</div>';
}

/* ========================================================================== */
/*                           PERSONAL OUTAGE DIARY                            */
/* ========================================================================== */

async function loadDiary() {
  try { state.diary = JSON.parse(localStorage.getItem(LS.diary) || '[]'); } catch { state.diary = []; }
  if (hasBackendApi()) {
    try {
      const res = await fetchJsonWithTimeout(apiUrl('/api/diary'), 4500);
      if (Array.isArray(res.entries)) {
        const remoteIds = new Set(res.entries.map(e => e.id));
        const localOnly = state.diary.filter(e => !remoteIds.has(e.id));
        const byId = new Map(state.diary.map(e => [e.id, e]));
        for (const e of res.entries) byId.set(e.id, e);
        state.diary = Array.from(byId.values()).sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
        localStorage.setItem(LS.diary, JSON.stringify(state.diary));
        for (const e of localOnly) {
          fetch(apiUrl('/api/diary'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(e)
          }).catch(() => {});
        }
      }
    } catch {}
  }
  renderDiary();
}

async function saveDiaryEntry(entry) {
  const idx = state.diary.findIndex(e => e.id === entry.id);
  if (idx >= 0) state.diary[idx] = entry;
  else state.diary.unshift(entry);
  state.diary.sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
  localStorage.setItem(LS.diary, JSON.stringify(state.diary));

  if (hasBackendApi()) {
    fetch(apiUrl('/api/diary'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry)
    }).catch(() => {});
  }
  renderDiary();
}

async function deleteDiaryEntry(id) {
  state.diary = state.diary.filter(e => e.id !== id);
  localStorage.setItem(LS.diary, JSON.stringify(state.diary));
  if (hasBackendApi()) {
    fetch(apiUrl(`/api/diary/${encodeURIComponent(id)}`), { method: 'DELETE' }).catch(() => {});
  }
  renderDiary();
  showToast('Registro excluído do diário.');
}

function findMatchingEnelOccurrence(mun, bairro) {
  if (!mun || !state.occurrences.length) return null;
  const mn = normalize(mun);
  const bn = normalize(bairro);
  if (bn) {
    const exact = state.occurrences.find(o => normalize(o.m) === mn && normalize(o.b).includes(bn));
    if (exact) return exact;
  }
  return state.occurrences.find(o => normalize(o.m) === mn) || null;
}

function renderDiary() {
  const active = state.diary.find(e => !e.ended_at);
  $('diary-idle-view').hidden = Boolean(active);
  $('diary-active-view').hidden = !active;
  $('diary-hero-card').classList.toggle('is-running', Boolean(active));
  $('tab-badge-diary').hidden = !active;

  if (active) {
    $('diary-active-meta').textContent =
      `Iniciada em ${fmtDateTimeBR(active.started_at)} • ${active.municipio}${active.bairro ? ` (${active.bairro})` : ''}` +
      (active.enel_occurrence_num ? ` • Ocorr. Enel #${active.enel_occurrence_num}` : '');
    if (!$('diary-active-protocol').value) $('diary-active-protocol').value = active.protocol || '';
    if (!$('diary-active-notes').value) $('diary-active-notes').value = active.notes || '';
  }

  const cutoff30d = Date.now() - 30 * 24 * 3600 * 1000;
  const recent = state.diary.filter(e => Date.parse(e.started_at) >= cutoff30d);
  let totalMs = 0, longestMs = 0;
  for (const e of recent) {
    const start = Date.parse(e.started_at);
    const end = e.ended_at ? Date.parse(e.ended_at) : Date.now();
    const dur = Math.max(0, end - start);
    totalMs += dur;
    if (dur > longestMs) longestMs = dur;
  }

  $('diary-stat-count').textContent = fmtInt(recent.length);
  $('diary-stat-hours').textContent = fmtDurationShortMs(totalMs);
  $('diary-stat-longest').textContent = fmtDurationShortMs(longestMs);
  renderAneelRightsSummary(recent, totalMs, longestMs);

  const list = $('diary-entries-list');
  if (!state.diary.length) {
    list.innerHTML = '<div class="empty-state">Nenhuma queda registrada ainda. Use o botão <strong>⚡ Faltou luz agora!</strong> sempre que a energia cair na sua residência.</div>';
    return;
  }

  list.innerHTML = state.diary.map(e => {
    const start = Date.parse(e.started_at);
    const end = e.ended_at ? Date.parse(e.ended_at) : Date.now();
    const durLabel = e.ended_at ? fmtDurationShortMs(end - start) : 'Em andamento...';
    return `
      <div class="diary-entry">
        <div>
          <div class="diary-entry-title">${escapeHtml(e.municipio)}${e.bairro ? ` — ${escapeHtml(e.bairro)}` : ''}</div>
          <div class="diary-entry-sub">Início: ${fmtDateTimeBR(e.started_at)} • Retorno: ${e.ended_at ? fmtDateTimeBR(e.ended_at) : 'Sem energia'}</div>
          <div class="diary-entry-sub">
            ${e.protocol ? `Protocolo: <strong>${escapeHtml(e.protocol)}</strong> • ` : ''}
            ${e.enel_occurrence_num ? `Enel #${escapeHtml(e.enel_occurrence_num)} (${fmtInt(e.enel_affected)} afetados • ${escapeHtml(e.enel_cause)})` : 'Sem ocorrência Enel vinculada'}
          </div>
          ${e.notes ? `<div class="diary-entry-notes">${escapeHtml(e.notes)}</div>` : ''}
        </div>
        <div class="diary-entry-right">
          <span class="diary-dur">${durLabel}</span>
          <button class="link-btn" style="color:var(--danger)" data-del-diary="${escapeHtml(e.id)}">Excluir</button>
        </div>
      </div>`;
  }).join('');

  list.querySelectorAll('[data-del-diary]').forEach(btn => {
    btn.addEventListener('click', () => deleteDiaryEntry(btn.dataset.delDiary));
  });
}

function renderAneelRightsSummary(recent30d, totalMs, longestMs) {
  const box = $('aneel-rights-summary');
  if (!box) return;
  const totalHours = totalMs / 3600000;
  const longestHours = longestMs / 3600000;
  const over4h = recent30d.filter(e => ((e.ended_at ? Date.parse(e.ended_at) : Date.now()) - Date.parse(e.started_at)) >= 4 * 3600000).length;
  const over24h = recent30d.filter(e => ((e.ended_at ? Date.parse(e.ended_at) : Date.now()) - Date.parse(e.started_at)) >= 24 * 3600000).length;

  const dicAlert = totalHours >= 6;
  const dmicAlert = longestHours >= 4;

  box.innerHTML = `
    <div class="aneel-metrics-strip">
      <div class="aneel-pill ${dicAlert ? 'is-alert' : 'is-ok'}"><strong>DIC (30d):</strong> ${totalHours.toFixed(1)}h sem luz</div>
      <div class="aneel-pill ${recent30d.length >= 4 ? 'is-alert' : 'is-ok'}"><strong>FIC (30d):</strong> ${recent30d.length} interrupções</div>
      <div class="aneel-pill ${dmicAlert ? 'is-alert' : 'is-ok'}"><strong>DMIC (máx):</strong> ${longestHours.toFixed(1)}h contínuas</div>
      <div class="aneel-pill ${over24h ? 'is-alert' : ''}"><strong>Quedas ≥4h:</strong> ${over4h} ${over24h ? `(${over24h} ≥24h!)` : ''}</div>
    </div>
    <div>
      ${over24h > 0
        ? '⚠️ <strong>Alerta regulatório:</strong> há registro de interrupção superior a 24h. Pela <strong>REN 1000/2021 da ANEEL</strong>, você pode exigir compensação na fatura e registrar reclamação formal na ANEEL (Disque 167) ou Consumidor.gov.br.'
        : over4h > 0 || recent30d.length >= 3
          ? 'ℹ️ Você já possui interrupções relevantes registradas nos últimos 30 dias. Caso a Enel não credite compensação automática por violação de DIC/FIC/DMIC na fatura, use o botão acima para copiar o texto pronto da reclamação.'
          : 'Registre suas quedas de energia neste diário para acompanhar automaticamente os indicadores pessoais <strong>DIC</strong> (duração), <strong>FIC</strong> (frequência) e <strong>DMIC</strong> (máxima contínua) conforme a REN 1000/2021.'}
    </div>`;
}

async function copyAneelClaimText() {
  const cutoff30d = Date.now() - 30 * 24 * 3600 * 1000;
  const recent = state.diary.filter(e => Date.parse(e.started_at) >= cutoff30d);
  if (!recent.length) {
    showToast('Registre ao menos uma queda no diário antes de gerar o texto.');
    return;
  }
  const totalMs = recent.reduce((acc, e) => acc + Math.max(0, (e.ended_at ? Date.parse(e.ended_at) : Date.now()) - Date.parse(e.started_at)), 0);
  const loc = `${recent[0].municipio}${recent[0].bairro ? ` (${recent[0].bairro})` : ''}`;
  const lines = [
    `RECLAMAÇÃO FORMAL — FALHAS REITERADAS NO FORNECIMENTO DE ENERGIA (ENEL RIO / ANEEL REN 1000/2021)`,
    ``,
    `Localidade: ${loc}`,
    `Resumo dos últimos 30 dias: ${recent.length} interrupção(ões), totalizando ${fmtDurationShortMs(totalMs)} sem fornecimento de energia elétrica.`,
    ``,
    `Histórico cronológico registrado:`,
    ...recent.map((e, i) => {
      const dur = e.ended_at ? fmtDurationShortMs(Date.parse(e.ended_at) - Date.parse(e.started_at)) : 'Em andamento';
      const proto = [e.protocol ? `Prot. ${e.protocol}` : '', e.enel_occurrence_num ? `Ocorr. Enel #${e.enel_occurrence_num}` : ''].filter(Boolean).join(' / ');
      return `${i + 1}. ${fmtDateTimeBR(e.started_at)} até ${e.ended_at ? fmtDateTimeBR(e.ended_at) : 'em andamento'} (${dur})${proto ? ` — ${proto}` : ''}${e.notes ? ` | ${e.notes}` : ''}`;
    }),
    ``,
    `Solicito verificação técnica definitiva da rede local, apuração dos indicadores individuais DIC/FIC/DMIC e eventual compensação na fatura conforme a Resolução Normativa ANEEL nº 1.000/2021.`
  ].join('\n');

  try {
    await navigator.clipboard.writeText(lines);
    showToast('Texto pronto para reclamação ANEEL / Consumidor.gov.br copiado!');
  } catch {
    showToast('Não foi possível copiar automaticamente.');
  }
}

function downloadCsv(filename, headers, rows) {
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '\uFEFF' + [headers.map(esc).join(';'), ...rows.map(r => r.map(esc).join(';'))].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ========================================================================== */
/*                              NAVIGATION & EVENTS                           */
/* ========================================================================== */

function isTabVisible(tab) {
  const isMobile = window.matchMedia('(max-width: 960px)').matches;
  return isMobile ? state.mobileTab === tab : state.activeTab === tab;
}

function flushTabRender(tab) {
  if (!state.snapshot) return;
  if (tab === 'cidades' && state.dirty.cidades) {
    state.dirty.cidades = false;
    renderRegionsAndCities();
  } else if (tab === 'ocorrencias' && state.dirty.ocorrencias) {
    state.dirty.ocorrencias = false;
    if (!state.occLoaded) ensureOccurrencesLoaded();
    renderOccurrences();
  } else if (tab === 'historico' && state.dirty.historico) {
    renderCharts();
  } else if (tab === 'diario' && state.dirty.diario) {
    state.dirty.diario = false;
    renderDiary();
  }
}

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('is-active', b.dataset.tab === tab));
  document.querySelectorAll('.main-content .view-panel').forEach(p => {
    p.classList.toggle('is-active', p.id === `panel-${tab}`);
  });
  switchMobileTab(tab);
  const activePanel = tab === 'resumo' ? $('panel-resumo') : $(`panel-${tab}`);
  if (activePanel && activePanel.scrollTo) activePanel.scrollTo({ top: 0, behavior: 'instant' });
  if (tab === 'mapa' && state.map) setTimeout(() => state.map.invalidateSize(), 80);
  flushTabRender(tab);
}

function switchMobileTab(tab) {
  state.mobileTab = tab;
  document.querySelectorAll('.mnav-btn').forEach(b => b.classList.toggle('is-active', b.dataset.mobileTab === tab));
  const isResumo = tab === 'resumo';
  $('panel-resumo').classList.toggle('is-mobile-active', isResumo);
  document.querySelector('.main-content').classList.toggle('is-mobile-visible', !isResumo);
  document.querySelectorAll('.main-content .view-panel').forEach(p => {
    p.classList.toggle('is-mobile-active', p.id === `panel-${tab}`);
  });
  const activePanel = tab === 'resumo' ? $('panel-resumo') : $(`panel-${tab}`);
  if (activePanel && activePanel.scrollTo) activePanel.scrollTo({ top: 0, behavior: 'instant' });
  if (tab === 'mapa' && state.map) setTimeout(() => state.map.invalidateSize(), 80);
  flushTabRender(tab);
}

function renderAll() {
  renderInmetBanner();
  renderScopeHeader();
  renderFavorites();
  renderKpis();

  // Lazy tab rendering: only build DOM/Charts for the currently visible tab!
  state.dirty.cidades = true;
  state.dirty.ocorrencias = true;
  state.dirty.historico = true;
  state.dirty.diario = true;
  const currentTab = window.matchMedia('(max-width: 960px)').matches ? state.mobileTab : state.activeTab;
  flushTabRender(currentTab);

  if (state.selectedMunicipio) {
    const m = state.snapshot?.municipalities?.find(x => normalize(x.municipio) === normalize(state.selectedMunicipio));
    if (m?.idMunicipio && !state.bairrosLayer) drillIntoMunicipioOnMap(m);
  } else {
    renderMunicipiosOnMap();
  }
}

function bindEvents() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll('.mnav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.mobileTab;
      if (target !== 'resumo') {
        state.activeTab = target;
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('is-active', b.dataset.tab === target));
        document.querySelectorAll('.main-content .view-panel').forEach(p => p.classList.toggle('is-active', p.id === `panel-${target}`));
      }
      switchMobileTab(target);
    });
  });

  $('btn-inmet-details').addEventListener('click', () => switchTab('cidades'));

  $('btn-eco')?.addEventListener('click', () => {
    state.ecoMode = !state.ecoMode;
    localStorage.setItem(LS.eco, state.ecoMode ? '1' : '0');
    state.nextRefreshAt = Date.now() + getPollIntervalMs();
    applyEcoMode(true);
  });

  $('btn-theme').addEventListener('click', () => {
    const curr = document.documentElement.getAttribute('data-theme');
    applyTheme(curr === 'dark' ? 'light' : 'dark');
  });

  $('btn-refresh').addEventListener('click', () => loadData(true));

  $('btn-notify').addEventListener('click', async () => {
    if (!('Notification' in window)) { showToast('Seu navegador não suporta notificações.'); return; }
    if (state.notifyEnabled) {
      state.notifyEnabled = false;
      localStorage.setItem(LS.notify, '0');
      $('btn-notify').classList.remove('is-active-alert');
      showToast('Alertas desativados.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      state.notifyEnabled = true;
      localStorage.setItem(LS.notify, '1');
      $('btn-notify').classList.add('is-active-alert');
      showToast('Alertas ativados para seus locais fixados!');
    } else {
      showToast('Permissão de notificação negada no navegador.');
    }
  });

  $('btn-share-scope').addEventListener('click', shareCurrentScope);
  $('btn-pin-scope').addEventListener('click', togglePinCurrentScope);
  $('btn-reset-scope').addEventListener('click', () => selectLocation(null, null));
  $('btn-map-back').addEventListener('click', () => selectLocation(null, null));
  $('btn-map-gps').addEventListener('click', locateUserGps);
  $('map-layer-select').addEventListener('change', e => {
    state.mapLayerMode = e.target.value;
    renderMunicipiosOnMap();
  });
  $('btn-map-radar').addEventListener('click', toggleRainRadar);
  $('btn-radar-play').addEventListener('click', toggleRadarPlay);
  $('radar-slider').addEventListener('input', e => {
    stopRadarAnimation();
    showRadarFrame(Number(e.target.value));
  });
  $('btn-map-hotspots').addEventListener('click', () => {
    state.showHotspots = !state.showHotspots;
    $('btn-map-hotspots').classList.toggle('is-active-pill', state.showHotspots);
    renderHotspotMarkers();
  });
  $('hist-compare-city').addEventListener('change', e => {
    state.compareCity = e.target.value;
    loadHistory();
  });
  $('btn-copy-aneel-claim').addEventListener('click', copyAneelClaimText);

  // Operational Intelligence quick jump buttons
  $('btn-intel-crit6').addEventListener('click', () => {
    state.occFilters.quick = 'crit6h';
    state.occFilters.bucket = '';
    $('occ-filter-bucket').value = '';
    syncQuickFilterButtons();
    switchTab('ocorrencias');
    renderOccurrences();
  });
  $('btn-intel-overdue').addEventListener('click', () => {
    state.occFilters.quick = 'overdue';
    state.occFilters.bucket = '';
    $('occ-filter-bucket').value = '';
    syncQuickFilterButtons();
    switchTab('ocorrencias');
    renderOccurrences();
  });
  document.querySelectorAll('[data-pipe-status]').forEach(btn => {
    btn.addEventListener('click', () => {
      const s = btn.dataset.pipeStatus;
      state.occFilters.quick = s.includes('execu') ? 'exec' : s.includes('desloc') ? 'desl' : 'prep';
      syncQuickFilterButtons();
      switchTab('ocorrencias');
      renderOccurrences();
    });
  });

  // Regions & 66 Cities filters (debounced search)
  $('cities-filter-q').addEventListener('input', debounce(e => { state.citiesFilters.q = e.target.value; renderRegionsAndCities(); }, 150));
  $('cities-filter-region').addEventListener('change', e => { state.citiesFilters.region = e.target.value; renderRegionsAndCities(); });
  $('cities-sort').addEventListener('change', e => { state.citiesFilters.sort = e.target.value; renderRegionsAndCities(); });
  $('cities-only-affected').addEventListener('change', e => { state.citiesFilters.onlyAffected = e.target.checked; renderRegionsAndCities(); });
  $('btn-clear-region-filter').addEventListener('click', () => { state.citiesFilters.region = ''; renderRegionsAndCities(); });
  $('btn-export-cities').addEventListener('click', () => {
    const rows = (state.snapshot?.municipalities || []).map(m => [
      m.municipio, m.regionName, m.clientesTotais, m.clientesSemLuz, m.pctInterrompidos,
      m.totalOcorrencias, m.emergenciais, m.programadas, m.equipesAtivas, m.equipesTotal,
      m.clientesPorEquipe, m.criticas6h, m.atrasadas, m.avgDuracaoH, m.chiTotal, m.topBairro
    ]);
    downloadCsv(`enel-rj-66-municipios-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Municipio', 'Regiao', 'Clientes_Ativos', 'Sem_Luz', 'Pct_Interrompidos', 'Ocorrencias', 'Emergenciais', 'Programadas', 'Equipes_Ativas', 'Equipes_Total', 'Clientes_Por_Equipe', 'Criticas_6h', 'Atrasadas', 'Duracao_Media_h', 'CHI', 'Bairro_Mais_Afetado'], rows);
  });

  // Occurrences filters
  document.querySelectorAll('#occ-quick-pills .qpill').forEach(btn => {
    btn.addEventListener('click', () => {
      state.occFilters.quick = btn.dataset.qfilter;
      state.occPageLimit = 60;
      syncQuickFilterButtons();
      renderOccurrences();
    });
  });
  $('occ-filter-q').addEventListener('input', debounce(e => { state.occFilters.q = e.target.value; state.occPageLimit = 60; renderOccurrences(); }, 150));
  $('occ-filter-type').addEventListener('change', e => { state.occFilters.type = e.target.value; state.occPageLimit = 60; renderOccurrences(); });
  $('occ-filter-bucket').addEventListener('change', e => { state.occFilters.bucket = e.target.value; state.occPageLimit = 60; renderOccurrences(); });
  $('occ-sort').addEventListener('change', e => { state.occFilters.sort = e.target.value; renderOccurrences(); });
  $('btn-clear-occ-filters').addEventListener('click', () => {
    state.occFilters = { q: '', type: '', bucket: '', quick: 'all', sort: 'afetados' };
    $('occ-filter-q').value = '';
    $('occ-filter-type').value = '';
    $('occ-filter-bucket').value = '';
    $('occ-sort').value = 'afetados';
    syncQuickFilterButtons();
    renderOccurrences();
  });
  $('btn-occ-more').addEventListener('click', () => { state.occPageLimit += 60; renderOccurrences(); });

  $('btn-export-occ').addEventListener('click', () => {
    const rows = getFilteredOccurrences().map(o => [
      o.n, o.m, o.b, o.a, o.d,
      o.fx || BUCKET_META.find(b => b.key === bucketForHours(o.d))?.label || '',
      o.dt, o.pr || '', o.ov ? 'ATRASADA' : 'OK', o.c, o.tp || 'Não Programado', o.st, o.chi || 0
    ]);
    downloadCsv(`enel-rj-ocorrencias-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Ocorrencia', 'Municipio', 'Bairro', 'Afetados', 'Duracao_h', 'Faixa', 'Inicio', 'Previsao', 'Prazo', 'Causa', 'Tipo', 'Status', 'CHI'], rows);
  });

  // History range pills
  document.querySelectorAll('.range-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.historyRange = btn.dataset.range;
      document.querySelectorAll('.range-btn').forEach(b => b.classList.toggle('is-active', b === btn));
      loadHistory();
    });
  });

  $('btn-export-history').addEventListener('click', () => {
    const rows = state.historyPoints.map(p => [p.t, p.ci, p.oc, p.eq || 0]);
    downloadCsv(`enel-rj-historico-${state.historyRange}.csv`, ['Timestamp_UTC', 'Clientes_Sem_Luz', 'Ocorrencias', 'Equipes'], rows);
  });

  // Personal Diary actions
  $('btn-start-outage').addEventListener('click', async () => {
    if (!state.occLoaded) await ensureOccurrencesLoaded();
    const mun = $('diary-quick-mun').value.trim() || state.selectedMunicipio || state.favorites[0]?.municipio || 'Rio de Janeiro (Enel RJ)';
    const bairro = $('diary-quick-bairro').value.trim() || state.selectedBairro || state.favorites[0]?.bairro || '';
    const match = findMatchingEnelOccurrence(mun, bairro);
    const entry = {
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      started_at: new Date().toISOString(),
      ended_at: null,
      municipio: mun,
      bairro,
      protocol: '',
      notes: '',
      enel_affected: match?.a || 0,
      enel_cause: match?.c || '',
      enel_occurrence_num: match?.n || '',
      created_at: new Date().toISOString()
    };
    saveDiaryEntry(entry);
    showToast('Cronômetro de falta de energia iniciado!');
  });

  $('btn-stop-outage').addEventListener('click', () => {
    const active = state.diary.find(e => !e.ended_at);
    if (!active) return;
    active.ended_at = new Date().toISOString();
    active.protocol = $('diary-active-protocol').value.trim();
    active.notes = $('diary-active-notes').value.trim();
    $('diary-active-protocol').value = '';
    $('diary-active-notes').value = '';
    saveDiaryEntry(active);
    showToast('Queda encerrada e salva no seu histórico!');
  });

  $('form-manual-diary').addEventListener('submit', e => {
    e.preventDefault();
    const startVal = $('manual-start').value;
    const endVal = $('manual-end').value;
    if (!startVal || !endVal) return;
    const entry = {
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      started_at: new Date(startVal).toISOString(),
      ended_at: new Date(endVal).toISOString(),
      municipio: $('manual-mun').value.trim(),
      bairro: $('manual-bairro').value.trim(),
      protocol: $('manual-protocol').value.trim(),
      notes: $('manual-notes').value.trim(),
      enel_affected: 0,
      enel_cause: '',
      enel_occurrence_num: '',
      created_at: new Date().toISOString()
    };
    saveDiaryEntry(entry);
    e.target.reset();
    showToast('Queda anterior registrada no diário!');
  });

  $('btn-export-diary').addEventListener('click', () => {
    const rows = state.diary.map(e => {
      const durMin = e.ended_at ? Math.round((Date.parse(e.ended_at) - Date.parse(e.started_at)) / 60000) : 'Em andamento';
      return [fmtDateTimeBR(e.started_at), e.ended_at ? fmtDateTimeBR(e.ended_at) : 'Em andamento', durMin, e.municipio, e.bairro, e.protocol, e.enel_occurrence_num, e.enel_cause, e.notes];
    });
    downloadCsv(`meu-diario-quedas-enel-rj-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Inicio', 'Retorno', 'Duracao_Minutos', 'Municipio', 'Bairro', 'Protocolo_Enel', 'Ocorrencia_Enel', 'Causa_Enel', 'Observacoes'], rows);
  });

  $('btn-backup-export').addEventListener('click', () => {
    const payload = JSON.stringify({ exportedAt: new Date().toISOString(), favorites: state.favorites, diary: state.diary }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `enel-rj-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $('input-backup-import').addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (Array.isArray(data.favorites)) {
        state.favorites = data.favorites;
        localStorage.setItem(LS.favorites, JSON.stringify(state.favorites));
      }
      if (Array.isArray(data.diary)) {
        state.diary = data.diary;
        localStorage.setItem(LS.diary, JSON.stringify(state.diary));
      }
      renderFavorites();
      renderDiary();
      showToast('Backup restaurado com sucesso!');
    } catch {
      showToast('Arquivo de backup inválido.');
    }
    e.target.value = '';
  });

  // Keyboard shortcuts: / or Ctrl+K focuses search, R refreshes
  document.addEventListener('keydown', e => {
    const tag = document.activeElement?.tagName;
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      $('input-municipio').focus();
      $('input-municipio').select();
    } else if (!isTyping && e.key === '/') {
      e.preventDefault();
      e.stopPropagation();
      requestAnimationFrame(() => $('input-municipio').focus());
    } else if (!isTyping && e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      loadData(true);
    }
  });

  setInterval(() => {
    // Battery/4G friendly: skip DOM ticks & polling while tab is hidden / phone locked
    if (document.hidden) return;
    const remain = Math.max(0, state.nextRefreshAt - Date.now());
    const m = Math.floor(remain / 60000);
    const s = Math.floor((remain % 60000) / 1000);
    $('countdown-label').textContent = `Próx. ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    if (s % 30 === 0) updateDataAgeBadge();

    const active = state.diary.find(e => !e.ended_at);
    if (active) {
      $('diary-live-timer').textContent = fmtDurationMs(Date.now() - Date.parse(active.started_at));
    }

    if (remain === 0) {
      state.nextRefreshAt = Date.now() + getPollIntervalMs();
      loadData(false);
    }
  }, 1000);

  // Instant catch-up when returning to the app / unlocking Android screen
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (Date.now() - state.lastFetchAt) >= 4 * 60 * 1000) {
      loadData(false);
    }
  });
}

/* ========================================================================== */
/*                                  BOOTSTRAP                                 */
/* ========================================================================== */

async function bootstrap() {
  initTheme();
  initEcoMode();
  registerPwa();
  setupSearch();
  bindEvents();
  initMap();

  // Instant zero-latency paint from local cache before any network call
  try {
    const cachedSnap = localStorage.getItem(LS.lastSnap);
    const cachedOcc = localStorage.getItem(LS.lastOcc);
    if (cachedSnap) {
      state.snapshot = JSON.parse(cachedSnap);
      rebuildSnapshotIndexes();
      state.occurrences = cachedOcc ? JSON.parse(cachedOcc) : [];
      renderAll();
    }
  } catch {}

  await detectMode();
  // Parallel boot burst: Favorites, Diary, and Live Data + History + Analytics all fire together!
  await Promise.all([loadFavorites(), loadDiary(), loadData(false)]);

  // Warm Chart.js & occurrences silently during idle time (skipped in Eco 4G mode to save mobile data!)
  if (!state.ecoMode && 'requestIdleCallback' in window) {
    requestIdleCallback(() => {
      ensureChartJs();
      ensureOccurrencesLoaded();
    }, { timeout: 3500 });
  }

  // URL deep-link support (?cidade=Maricá&bairro=Ponta Negra)
  const params = new URLSearchParams(location.search);
  const qCity = params.get('cidade');
  const qBairro = params.get('bairro');
  if (qCity) {
    await selectLocation(qCity, qBairro || null);
  }

  const hash = location.hash.replace('#', '');
  if (['mapa', 'cidades', 'ocorrencias', 'historico', 'diario'].includes(hash)) {
    switchTab(hash);
  }
}

bootstrap();
