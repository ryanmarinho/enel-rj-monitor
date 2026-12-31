/* Monitor Enel RJ v2.0 — Frontend App (Desktop PC + Android PWA) */

const CLOUD_RAW_BASE = 'https://raw.githubusercontent.com/ryanmarinho/enel-rj-monitor/data';
const POLL_MS = 5 * 60 * 1000;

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
  favorites: 'enelrj_favorites_v1',
  diary: 'enelrj_diary_v1',
  notify: 'enelrj_notify_v1',
  lastSnap: 'enelrj_last_snapshot_v2',
  lastOcc: 'enelrj_last_occ_v2'
};

const state = {
  mode: 'detecting',
  snapshot: null,
  occurrences: [],
  historyPoints: [],
  historyRange: '24h',
  selectedMunicipio: null,
  selectedBairro: null,
  selectedRegionFilter: '',
  favorites: [],
  diary: [],
  notifyEnabled: false,
  prevFavCounts: new Map(),
  activeTab: 'mapa',
  mobileTab: 'resumo',
  occPageLimit: 60,
  occFilters: { q: '', type: '', bucket: '', quick: 'all', sort: 'afetados' },
  citiesFilters: { q: '', region: '', sort: 'semLuz', onlyAffected: false },
  nextRefreshAt: Date.now() + POLL_MS,
  map: null,
  baseTiles: null,
  municipiosGeo: null,
  municipiosLayer: null,
  bairrosCache: new Map(),
  bairrosLayer: null,
  gpsMarker: null,
  chartTimeline: null,
  chartTopCities: null,
  chartRegions: null,
  deferredInstallPrompt: null
};

const $ = id => document.getElementById(id);

function normalize(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase();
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
    navigator.serviceWorker.register('./sw.js').catch(() => {});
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

async function detectMode() {
  try {
    const health = await fetchJsonWithTimeout('./api/health', 2200);
    if (health?.ok && health.mode === 'local-sqlite') {
      state.mode = 'local-sqlite';
      updateLiveBadge('Local SQLite • 5 min', 'local');
      if (health.nextPollInMs > 0) {
        state.nextRefreshAt = Date.now() + health.nextPollInMs + 2500;
      }
      $('diary-sync-status').textContent = 'SQLite + Navegador';
      return;
    }
  } catch {}
  state.mode = 'cloud';
  updateLiveBadge('Nuvem • 5 min', 'cloud');
  $('diary-sync-status').textContent = 'Navegador (PWA)';
}

function updateLiveBadge(text, kind) {
  const pill = $('live-pill');
  pill.classList.remove('is-cloud', 'is-offline');
  if (kind === 'cloud') pill.classList.add('is-cloud');
  if (kind === 'offline') pill.classList.add('is-offline');
  $('mode-label').textContent = text;
}

async function fetchFreshestCloudJson(filename, bypassCdn = false) {
  const bust = `?t=${Date.now()}`;
  const requests = [
    fetchJsonWithTimeout(`${CLOUD_RAW_BASE}/${filename}${bust}`, 10000),
    fetchJsonWithTimeout(`./data/${filename}${bust}`, 10000)
  ];
  if (bypassCdn) {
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

async function loadData(forceLive = false) {
  const refreshBtn = $('btn-refresh');
  refreshBtn.classList.add('is-spinning');

  try {
    if (state.mode === 'local-sqlite') {
      if (forceLive) {
        showToast('Consultando Enel RJ, INMET e Clima ao vivo...');
        await fetchJsonWithTimeout('./api/refresh', 35000, { method: 'POST' });
      }
      const [snap, occ] = await Promise.all([
        fetchJsonWithTimeout('./api/latest', 12000),
        fetchJsonWithTimeout('./api/occurrences', 12000)
      ]);
      state.snapshot = snap;
      state.occurrences = occ.items || [];
    } else {
      const [snap, occ] = await Promise.all([
        fetchFreshestCloudJson('latest.json', forceLive),
        fetchFreshestCloudJson('occurrences.json', forceLive)
      ]);
      state.snapshot = snap;
      state.occurrences = occ.items || [];
    }

    try {
      localStorage.setItem(LS.lastSnap, JSON.stringify(state.snapshot));
      localStorage.setItem(LS.lastOcc, JSON.stringify(state.occurrences.slice(0, 600)));
    } catch {}

    $('status-banner').hidden = true;
    state.nextRefreshAt = Date.now() + POLL_MS;

    checkFavoriteAlerts();
    renderAll();
    await loadHistory();
    if (forceLive) showToast('Dados atualizados!');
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

  try {
    if (state.mode === 'local-sqlite') {
      const params = new URLSearchParams({ range });
      if (mun) params.set('municipio', mun);
      const data = await fetchJsonWithTimeout(`./api/history?${params}`, 10000);
      state.historyPoints = data.points || [];
    } else {
      const isLong = range === '7d' || range === '30d';
      const file = isLong ? 'history-daily.json' : 'history-24h.json';
      const data = await fetchFreshestCloudJson(file);
      const cutoffHours = { '6h': 6, '24h': 24, '48h': 48, '7d': 24 * 7, '30d': 24 * 30 }[range] || 24;
      const since = Date.now() - cutoffHours * 3600 * 1000;

      if (isLong) {
        state.historyPoints = (data.hours || [])
          .filter(h => Date.parse(`${h.h}:00:00.000Z`) >= since)
          .map(h => {
            if (mun) {
              const mData = h.m?.[mun] || [0, 0, 0];
              return { t: `${h.h}:00:00.000Z`, ci: mData[0], oc: mData[1], eq: mData[2] };
            }
            return { t: `${h.h}:00:00.000Z`, ci: h.ciMax, oc: h.ocMax, eq: h.eqMax };
          });
      } else {
        state.historyPoints = (data.points || [])
          .filter(p => Date.parse(p.t) >= since)
          .map(p => {
            if (mun) {
              const mData = p.m?.[mun] || [0, 0, 0];
              return { t: p.t, ci: mData[0], oc: mData[1], eq: mData[2] };
            }
            return { t: p.t, ci: p.ci, oc: p.oc, eq: p.eq };
          });
      }
    }
    renderCharts();
  } catch (err) {
    console.warn('Falha ao carregar histórico:', err);
  }
}

/* ========================================================================== */
/*                           FAVORITES & ALERTS                               */
/* ========================================================================== */

async function loadFavorites() {
  try {
    state.favorites = JSON.parse(localStorage.getItem(LS.favorites) || '[]');
  } catch {
    state.favorites = [];
  }
  if (state.mode === 'local-sqlite') {
    try {
      const res = await fetchJsonWithTimeout('./api/favorites', 4000);
      if (Array.isArray(res.favorites) && res.favorites.length) {
        const byId = new Map(state.favorites.map(f => [f.id, f]));
        for (const f of res.favorites) byId.set(f.id, f);
        state.favorites = Array.from(byId.values());
        localStorage.setItem(LS.favorites, JSON.stringify(state.favorites));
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
    if (state.mode === 'local-sqlite') {
      fetch(`./api/favorites/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
    }
    showToast(`Removido dos favoritos: ${bairro ? `${bairro}, ${mun}` : mun}`);
  } else {
    const fav = { id, municipio: mun, bairro, alert_enabled: 1, created_at: new Date().toISOString() };
    state.favorites.push(fav);
    localStorage.setItem(LS.favorites, JSON.stringify(state.favorites));
    if (state.mode === 'local-sqlite') {
      fetch('./api/favorites', {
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
  const mun = snap.municipalities.find(m => normalize(m.municipio) === mNorm);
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
    $('intel-weather-main').textContent = `${m.weather.tempC}°C • ${m.weather.gustKmh} km/h`;
    $('intel-weather-sub').textContent = `${m.weather.weatherLabel}${m.weather.rainMm > 0 ? ` (${m.weather.rainMm}mm)` : ''} • ${RISK_LABEL[m.weather.risk] || ''}`;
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
}

function renderFavorites() {
  const list = $('favorites-list');
  $('favorites-hint').hidden = state.favorites.length > 0;
  if (!state.favorites.length) {
    list.innerHTML = '<div class="fav-empty">Nenhum local fixado ainda. Pesquise sua cidade ou bairro acima e toque em <strong>☆ Fixar</strong> para acompanhar num instante.</div>';
    return;
  }

  list.innerHTML = state.favorites.map(fav => {
    const s = getFavoriteLiveStats(fav);
    const label = fav.bairro ? `${fav.bairro}` : fav.municipio;
    const sub = fav.bairro
      ? `${fav.municipio} • ${s.occ} ocorr.${s.forecast ? ` • Prev: ${s.forecast}` : ''}`
      : `${s.occ} ocorrências ativas`;
    return `
      <div class="fav-item" data-fav-id="${escapeHtml(fav.id)}">
        <div class="fav-left">
          <span class="fav-dot ${s.status}"></span>
          <div style="min-width:0">
            <div class="fav-name">${escapeHtml(label)}</div>
            <div class="fav-sub">${escapeHtml(sub)}</div>
          </div>
        </div>
        <div class="fav-right">
          <span class="fav-count ${s.affected > 0 ? 'is-danger' : 'is-ok'}">${s.affected > 0 ? fmtInt(s.affected) : 'OK'}</span>
          <button class="fav-del" data-del-fav="${escapeHtml(fav.id)}" title="Remover favorito">&times;</button>
        </div>
      </div>`;
  }).join('');

  list.querySelectorAll('.fav-item').forEach(row => {
    row.addEventListener('click', e => {
      if (e.target.closest('[data-del-fav]')) return;
      const fav = state.favorites.find(f => f.id === row.dataset.favId);
      if (fav) selectLocation(fav.municipio, fav.bairro || null);
    });
  });

  list.querySelectorAll('[data-del-fav]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.delFav;
      state.favorites = state.favorites.filter(f => f.id !== id);
      localStorage.setItem(LS.favorites, JSON.stringify(state.favorites));
      if (state.mode === 'local-sqlite') {
        fetch(`./api/favorites/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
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
            ? `<span>🌡️ ${w.tempC}°C • ${escapeHtml(w.weatherLabel)}</span><span>💨 ${w.gustKmh} km/h • 🌧️ ${w.maxRainProb6h}% (6h)</span>`
            : `<span>Clima indisponível</span>`}
        </div>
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

  inputMun.addEventListener('focus', () => showMunSuggestions(inputMun.value));
  inputMun.addEventListener('input', () => showMunSuggestions(inputMun.value));
  inputMun.addEventListener('keydown', e => {
    if (e.key === 'Enter') { const first = dropMun.querySelector('.ac-item'); if (first) first.click(); }
  });
  $('btn-search-municipio').addEventListener('click', () => {
    const first = dropMun.querySelector('.ac-item');
    if (first) first.click(); else showMunSuggestions(inputMun.value);
  });
  $('btn-clear-municipio').addEventListener('click', () => selectLocation(null, null));

  inputBai.addEventListener('focus', () => showBairroSuggestions(inputBai.value));
  inputBai.addEventListener('input', () => showBairroSuggestions(inputBai.value));
  inputBai.addEventListener('keydown', e => {
    if (e.key === 'Enter') { const first = dropBai.querySelector('.ac-item'); if (first) first.click(); }
  });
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

  renderScopeHeader();
  renderKpis();
  renderOccurrences();
  await loadHistory();

  if (municipio) {
    const munObj = state.snapshot?.municipalities?.find(m => normalize(m.municipio) === normalize(municipio));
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
  }).addTo(state.map);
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

function renderMunicipiosOnMap() {
  if (!state.map || !state.municipiosGeo || !state.snapshot) return;
  if (state.bairrosLayer) return;

  if (state.municipiosLayer) {
    state.map.removeLayer(state.municipiosLayer);
    state.municipiosLayer = null;
  }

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
      const pct = m?.pctInterrompidos || 0;
      return {
        fillColor: colorForPct(pct),
        fillOpacity: pct > 0 ? 0.62 : 0.25,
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
          <span class="tt-k">Equipes ativas:</span><span class="tt-v">${fmtInt(m?.equipesAtivas || 0)}</span>
          <span class="tt-k">Críticas ≥6h:</span><span class="tt-v">${fmtInt(m?.criticas6h || 0)}</span>
          <span class="tt-k">CHI:</span><span class="tt-v">${fmtInt(Math.round(m?.chiTotal || 0))}</span>
        </div>`;

      layer.bindTooltip(html, { className: 'enel-tooltip', sticky: true });
      layer.on('mouseover', () => layer.setStyle({ weight: 2.5, fillOpacity: 0.8 }));
      layer.on('mouseout', () => state.municipiosLayer?.resetStyle(layer));
      layer.on('click', () => { if (m) selectLocation(m.municipio, null); });
    }
  }).addTo(state.map);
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
        const regTotal = reg ? (reg.b1 + reg.b3 + reg.b6 + reg.b12 + reg.b24 + reg.b48) : 0;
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
        const regTotal = reg ? (reg.b1 + reg.b3 + reg.b6 + reg.b12 + reg.b24 + reg.b48) : 0;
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
  document.querySelectorAll('#occ-quick-pills .qpill').forEach(b => {
    b.classList.toggle('is-active', b.dataset.qfilter === state.occFilters.quick);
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

  if (quick === 'crit6h') list = list.filter(o => o.d >= 6);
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

function renderCharts() {
  if (!state.snapshot || typeof Chart === 'undefined') return;
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.08)';
  const tickColor = isDark ? '#94a3b8' : '#64748b';

  $('hist-scope-subtitle').textContent = state.selectedMunicipio ? `• ${state.selectedMunicipio}` : '• Toda a Enel RJ';
  $('hist-persistence-info').textContent = state.mode === 'local-sqlite'
    ? 'Série histórica persistida no banco SQLite local (coleta automática a cada 5 min).'
    : 'Série histórica persistida na nuvem GitHub (coleta automática a cada 5 min).';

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

  if (state.chartTimeline) state.chartTimeline.destroy();
  state.chartTimeline = new Chart($('chart-timeline'), {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Clientes sem luz',
          data: clientsArr,
          borderColor: '#dc2626',
          backgroundColor: 'rgba(220, 38, 38, 0.14)',
          fill: true,
          tension: 0.3,
          pointRadius: pts.length < 20 ? 4 : 1.5,
          yAxisID: 'y'
        },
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
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { labels: { color: tickColor, usePointStyle: true } } },
      scales: {
        x: { ticks: { color: tickColor, maxTicksLimit: 8 }, grid: { color: gridColor } },
        y: { position: 'left', beginAtZero: true, ticks: { color: tickColor }, grid: { color: gridColor } },
        y1: { position: 'right', beginAtZero: true, ticks: { color: tickColor }, grid: { drawOnChartArea: false } }
      }
    }
  });

  // Top 10 municipalities bar chart
  const top10 = state.snapshot.municipalities.slice(0, 10);
  if (state.chartTopCities) state.chartTopCities.destroy();
  state.chartTopCities = new Chart($('chart-top-cities'), {
    type: 'bar',
    data: {
      labels: top10.map(m => m.municipio),
      datasets: [{
        label: 'Clientes sem luz',
        data: top10.map(m => m.clientesSemLuz),
        backgroundColor: top10.map(m => colorForPct(m.pctInterrompidos)),
        borderRadius: 6
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { beginAtZero: true, ticks: { color: tickColor }, grid: { color: gridColor } },
        y: { ticks: { color: tickColor, font: { size: 11 } }, grid: { display: false } }
      }
    }
  });

  // Macro-Regions chart
  const regs = state.snapshot.regions || [];
  if (state.chartRegions) state.chartRegions.destroy();
  state.chartRegions = new Chart($('chart-regions'), {
    type: 'bar',
    data: {
      labels: regs.map(r => r.name),
      datasets: [{
        label: 'Clientes sem luz',
        data: regs.map(r => r.clientesSemLuz),
        backgroundColor: regs.map(r => colorForPct(r.pctInterrompidos)),
        borderRadius: 6
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { beginAtZero: true, ticks: { color: tickColor }, grid: { color: gridColor } },
        y: { ticks: { color: tickColor, font: { size: 11 } }, grid: { display: false } }
      }
    }
  });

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
}

/* ========================================================================== */
/*                           PERSONAL OUTAGE DIARY                            */
/* ========================================================================== */

async function loadDiary() {
  try { state.diary = JSON.parse(localStorage.getItem(LS.diary) || '[]'); } catch { state.diary = []; }
  if (state.mode === 'local-sqlite') {
    try {
      const res = await fetchJsonWithTimeout('./api/diary', 4000);
      if (Array.isArray(res.entries)) {
        const byId = new Map(state.diary.map(e => [e.id, e]));
        for (const e of res.entries) byId.set(e.id, e);
        state.diary = Array.from(byId.values()).sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
        localStorage.setItem(LS.diary, JSON.stringify(state.diary));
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

  if (state.mode === 'local-sqlite') {
    fetch('./api/diary', {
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
  if (state.mode === 'local-sqlite') {
    fetch(`./api/diary/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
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

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('is-active', b.dataset.tab === tab));
  document.querySelectorAll('.main-content .view-panel').forEach(p => {
    p.classList.toggle('is-active', p.id === `panel-${tab}`);
  });
  switchMobileTab(tab);
  if (tab === 'mapa' && state.map) setTimeout(() => state.map.invalidateSize(), 80);
  if (tab === 'historico') renderCharts();
  if (tab === 'cidades') renderRegionsAndCities();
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
  if (tab === 'mapa' && state.map) setTimeout(() => state.map.invalidateSize(), 80);
  if (tab === 'historico') renderCharts();
  if (tab === 'cidades') renderRegionsAndCities();
}

function renderAll() {
  renderInmetBanner();
  renderScopeHeader();
  renderFavorites();
  renderKpis();
  renderRegionsAndCities();
  renderOccurrences();
  renderDiary();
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

  $('btn-pin-scope').addEventListener('click', togglePinCurrentScope);
  $('btn-reset-scope').addEventListener('click', () => selectLocation(null, null));
  $('btn-map-back').addEventListener('click', () => selectLocation(null, null));
  $('btn-map-gps').addEventListener('click', locateUserGps);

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

  // Regions & 66 Cities filters
  $('cities-filter-q').addEventListener('input', e => { state.citiesFilters.q = e.target.value; renderRegionsAndCities(); });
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
  $('occ-filter-q').addEventListener('input', e => { state.occFilters.q = e.target.value; state.occPageLimit = 60; renderOccurrences(); });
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
    const rows = getFilteredOccurrences().map(o => [o.n, o.m, o.b, o.a, o.d, o.fx, o.dt, o.pr, o.ov ? 'ATRASADA' : 'OK', o.c, o.tp, o.st, o.chi]);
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
  $('btn-start-outage').addEventListener('click', () => {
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

  setInterval(() => {
    const remain = Math.max(0, state.nextRefreshAt - Date.now());
    const m = Math.floor(remain / 60000);
    const s = Math.floor((remain % 60000) / 1000);
    $('countdown-label').textContent = `Próx. ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;

    const active = state.diary.find(e => !e.ended_at);
    if (active) {
      $('diary-live-timer').textContent = fmtDurationMs(Date.now() - Date.parse(active.started_at));
    }

    if (remain === 0) {
      state.nextRefreshAt = Date.now() + POLL_MS;
      loadData(false);
    }
  }, 1000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.nextRefreshAt <= Date.now() + 30000) {
      loadData(false);
    }
  });
}

/* ========================================================================== */
/*                                  BOOTSTRAP                                 */
/* ========================================================================== */

async function bootstrap() {
  initTheme();
  registerPwa();
  setupSearch();
  bindEvents();
  initMap();

  await detectMode();
  await Promise.all([loadFavorites(), loadDiary()]);
  await loadData(false);

  const hash = location.hash.replace('#', '');
  if (['mapa', 'cidades', 'ocorrencias', 'historico', 'diario'].includes(hash)) {
    switchTab(hash);
  }
}

bootstrap();
