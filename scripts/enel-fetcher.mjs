import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const ENEL_SERVLET = 'https://www.enel.com.br/bin/enel/servlet/ocorrencias';
const ENEL_MAP_PAGE = 'https://www.enel.com.br/pt/Informativos/mapa-falta-de-luz.html';
const INMET_ALERTS_URL = 'https://apiprevmet3.inmet.gov.br/avisos/ativos';

const HEADERS_JSON = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/javascript, */*; q=0.01',
  'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
  'Referer': 'https://www.enel.com.br/pt/Informativos/ocorrencias-de-falta-de-luz.html',
  'X-Requested-With': 'XMLHttpRequest'
};

const HEADERS_HTML = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8'
};

// Official 7 RJ macro-regions served by Enel RJ with reference weather coordinates
export const RJ_REGIONS = [
  {
    id: 'metropolitana-leste',
    name: 'Metropolitana Leste',
    refCity: 'Niterói / Maricá',
    lat: -22.90,
    lon: -42.98,
    cities: [
      'Niterói', 'São Gonçalo', 'Maricá', 'Itaboraí', 'Magé', 'Guapimirim',
      'Tanguá', 'Rio Bonito', 'Duque de Caxias'
    ]
  },
  {
    id: 'regiao-dos-lagos',
    name: 'Região dos Lagos',
    refCity: 'Cabo Frio / Araruama',
    lat: -22.88,
    lon: -42.15,
    cities: [
      'Araruama', 'Armação dos Búzios', 'Arraial do Cabo', 'Cabo Frio',
      'Casimiro de Abreu', 'Iguaba Grande', 'Rio das Ostras',
      'São Pedro da Aldeia', 'Saquarema', 'Silva Jardim'
    ]
  },
  {
    id: 'costa-verde',
    name: 'Costa Verde',
    refCity: 'Angra dos Reis / Paraty',
    lat: -23.01,
    lon: -44.32,
    cities: ['Angra dos Reis', 'Paraty', 'Mangaratiba']
  },
  {
    id: 'regiao-serrana',
    name: 'Região Serrana',
    refCity: 'Petrópolis / Teresópolis',
    lat: -22.45,
    lon: -42.97,
    cities: [
      'Petrópolis', 'Teresópolis', 'Nova Friburgo', 'Cachoeiras de Macacu',
      'Bom Jardim', 'Cantagalo', 'Carmo', 'Cordeiro', 'Duas Barras',
      'Macuco', 'Santa Maria Madalena', 'São José do Vale do Rio Preto',
      'São Sebastião do Alto', 'Sumidouro', 'Trajano de Moraes'
    ]
  },
  {
    id: 'norte-fluminense',
    name: 'Norte Fluminense',
    refCity: 'Campos / Macaé',
    lat: -21.95,
    lon: -41.55,
    cities: [
      'Campos dos Goytacazes', 'Macaé', 'São João da Barra',
      'São Francisco de Itabapoana', 'Quissamã', 'Carapebus',
      'Conceição de Macabu', 'São Fidélis', 'Cardoso Moreira'
    ]
  },
  {
    id: 'noroeste-fluminense',
    name: 'Noroeste Fluminense',
    refCity: 'Itaperuna / Pádua',
    lat: -21.21,
    lon: -41.89,
    cities: [
      'Itaperuna', 'Santo Antônio de Pádua', 'Miracema',
      'Bom Jesus do Itabapoana', 'Itaocara', 'Cambuci', 'Porciúncula',
      'Natividade', 'Varre-Sai', 'Laje do Muriaé', 'Aperibé', 'Italva',
      'São José de Ubá'
    ]
  },
  {
    id: 'medio-paraiba',
    name: 'Centro-Sul e Médio Paraíba',
    refCity: 'Resende / Três Rios',
    lat: -22.45,
    lon: -44.05,
    cities: [
      'Resende', 'Itatiaia', 'Porto Real', 'Paraíba do Sul', 'Três Rios',
      'Areal', 'Comendador Levy Gasparian', 'Sapucaia', 'Paty do Alferes',
      'Bocaina de Minas'
    ]
  }
];

export function normalizeName(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase();
}

const REGION_BY_CITY_NORM = new Map();
for (const reg of RJ_REGIONS) {
  for (const city of reg.cities) {
    REGION_BY_CITY_NORM.set(normalizeName(city), reg.id);
  }
}

export function getRegionForMunicipio(municipio) {
  const id = REGION_BY_CITY_NORM.get(normalizeName(municipio));
  return RJ_REGIONS.find(r => r.id === id) || RJ_REGIONS[0];
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&#34;/g, '"')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function emptyBuckets() {
  return { lt1h: 0, h1_3: 0, h3_6: 0, h6_12: 0, h12_24: 0, h24_48: 0, gt48h: 0 };
}

function bucketForHours(hours) {
  const h = Number(hours) || 0;
  if (h < 1) return 'lt1h';
  if (h < 3) return 'h1_3';
  if (h < 6) return 'h3_6';
  if (h < 12) return 'h6_12';
  if (h < 24) return 'h12_24';
  if (h < 48) return 'h24_48';
  return 'gt48h';
}

function isScheduledType(tipo) {
  const t = normalizeName(tipo);
  return t.includes('programad') && !t.includes('nao programad');
}

// Parse "DD/MM/YYYY HH:mm:ss" (Brasilia UTC-3) into epoch ms
export function parseBrDateTimeMs(str) {
  const m = String(str || '').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const [, dd, mm, yyyy, hh, min, sec = '00'] = m;
  const iso = `${yyyy}-${mm}-${dd}T${hh}:${min}:${sec}-03:00`;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : null;
}

function wmoWeatherLabel(code) {
  const c = Number(code);
  if (c === 0) return 'Céu limpo';
  if (c === 1 || c === 2) return 'Parcialmente nublado';
  if (c === 3) return 'Nublado';
  if (c === 45 || c === 48) return 'Neblina';
  if (c >= 51 && c <= 57) return 'Garoa';
  if (c >= 61 && c <= 63) return 'Chuva';
  if (c === 65 || c === 67) return 'Chuva forte';
  if (c >= 80 && c <= 81) return 'Pancadas de chuva';
  if (c === 82) return 'Pancadas fortes';
  if (c >= 95) return 'Tempestade com raios';
  return 'Instável';
}

function computeHealthScore({ pct, crit6hRatio, overdueRatio, cliPerCrew, hasInmetAlert }) {
  let score = 100;
  score -= Math.min(45, (Number(pct) || 0) * 6.5);
  score -= Math.min(20, (Number(crit6hRatio) || 0) * 30);
  score -= Math.min(15, (Number(overdueRatio) || 0) * 25);
  score -= Math.min(12, Math.max(0, (Number(cliPerCrew) || 0) - 30) * 0.08);
  if (hasInmetAlert) score -= 8;
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const level = clamped >= 85 ? 'normal' : clamped >= 65 ? 'atencao' : clamped >= 40 ? 'alerta' : 'critico';
  const label = clamped >= 85 ? 'Estável' : clamped >= 65 ? 'Atenção' : clamped >= 40 ? 'Alerta' : 'Crítico';
  return { score: clamped, level, label };
}

function computeWeatherRisk(rainMm, gustKmh, code, maxRainProb6h, maxGust6h, hasInmetAlert) {
  const c = Number(code) || 0;
  if (c >= 95 || rainMm >= 10 || gustKmh >= 60 || maxGust6h >= 65) return 'critico';
  if (hasInmetAlert || rainMm >= 3 || gustKmh >= 40 || maxGust6h >= 48 || (maxRainProb6h >= 75 && c >= 61)) return 'alto';
  if (rainMm > 0.2 || gustKmh >= 28 || maxRainProb6h >= 55) return 'moderado';
  return 'baixo';
}

async function fetchWithRetry(url, options, retries = 2, timeoutMs = 15000) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) {
        if (res.status === 404) return null;
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

async function fetchMapPageData() {
  try {
    const res = await fetchWithRetry(ENEL_MAP_PAGE, { headers: HEADERS_HTML }, 1, 18000);
    if (!res) return null;
    const html = await res.text();
    const match = html.match(/id="faltaEnergiaTableData"\s+value="([^"]+)"/);
    if (!match) return null;
    const decoded = decodeHtmlEntities(match[1]);
    return JSON.parse(decoded);
  } catch (err) {
    console.warn('[enel-fetcher] Warning: failed to fetch mapa-falta-de-luz.html:', err.message);
    return null;
  }
}

async function fetchInmetAlerts() {
  try {
    const res = await fetchWithRetry(INMET_ALERTS_URL, { headers: HEADERS_JSON }, 1, 10000);
    if (!res) return { rjAlerts: [], nationalCount: 0, fetchedAt: new Date().toISOString() };
    const data = await res.json();
    const combined = [...(Array.isArray(data?.hoje) ? data.hoje : []), ...(Array.isArray(data?.futuro) ? data.futuro : [])];
    const seen = new Set();
    const rjAlerts = [];
    let nationalCount = 0;

    for (const a of combined) {
      const key = `${a.id_aviso || a.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      nationalCount++;

      const estados = String(a.estados || '');
      if (/rio de janeiro|\bRJ\b/i.test(estados)) {
        // Parse RJ cities from "Angra dos Reis - RJ (3300100),..."
        const munRaw = String(a.municipios || '');
        const rjCities = munRaw
          .split(',')
          .map(s => s.trim())
          .filter(s => /- RJ\b/i.test(s))
          .map(s => s.replace(/\s*-\s*RJ\s*\(\d+\)\s*$/i, '').trim())
          .filter(Boolean);

        rjAlerts.push({
          id: String(a.id_aviso || a.id),
          descricao: String(a.descricao || 'Alerta Meteorológico'),
          severidade: String(a.severidade || 'Atenção'),
          cor: String(a.aviso_cor || '#facc15'),
          inicio: `${String(a.data_inicio || '').slice(0, 10)} ${a.hora_inicio || ''}`.trim(),
          fim: `${String(a.data_fim || '').slice(0, 10)} ${a.hora_fim || ''}`.trim(),
          riscos: Array.isArray(a.riscos) ? a.riscos.slice(0, 2) : [],
          instrucoes: Array.isArray(a.instrucoes) ? a.instrucoes.slice(0, 2) : [],
          municipiosCount: rjCities.length,
          municipiosSample: rjCities.slice(0, 12),
          municipiosAll: rjCities.map(c => normalizeName(c))
        });
      }
    }
    return { rjAlerts, nationalCount, fetchedAt: new Date().toISOString() };
  } catch (err) {
    console.warn('[enel-fetcher] Warning: failed to fetch INMET alerts:', err.message);
    return { rjAlerts: [], nationalCount: 0, fetchedAt: null };
  }
}

async function fetchRegionalWeather() {
  try {
    const lats = RJ_REGIONS.map(r => r.lat).join(',');
    const lons = RJ_REGIONS.map(r => r.lon).join(',');
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
      `&current=temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m,wind_gusts_10m` +
      `&hourly=precipitation_probability,precipitation,wind_gusts_10m&forecast_days=1&timezone=America/Sao_Paulo`;

    const res = await fetchWithRetry(url, { headers: { Accept: 'application/json' } }, 1, 10000);
    if (!res) return new Map();
    const raw = await res.json();
    const list = Array.isArray(raw) ? raw : [raw];
    const byRegion = new Map();

    const nowHourStr = new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(0, 13).replace(' ', 'T');

    list.forEach((loc, idx) => {
      const reg = RJ_REGIONS[idx];
      if (!reg || !loc?.current) return;
      const cur = loc.current;
      const times = loc.hourly?.time || [];
      const probs = loc.hourly?.precipitation_probability || [];
      const gusts = loc.hourly?.wind_gusts_10m || [];
      const precs = loc.hourly?.precipitation || [];

      let startIdx = times.findIndex(t => t >= nowHourStr);
      if (startIdx < 0) startIdx = 0;
      const endIdx = Math.min(times.length, startIdx + 6);

      let maxRainProb6h = 0;
      let maxGust6h = Number(cur.wind_gusts_10m) || 0;
      let sumRain6h = 0;
      for (let i = startIdx; i < endIdx; i++) {
        maxRainProb6h = Math.max(maxRainProb6h, Number(probs[i]) || 0);
        maxGust6h = Math.max(maxGust6h, Number(gusts[i]) || 0);
        sumRain6h += Number(precs[i]) || 0;
      }

      byRegion.set(reg.id, {
        tempC: Number((Number(cur.temperature_2m) || 0).toFixed(1)),
        humidity: Math.round(Number(cur.relative_humidity_2m) || 0),
        rainMm: Number((Number(cur.precipitation) || Number(cur.rain) || 0).toFixed(1)),
        windKmh: Math.round(Number(cur.wind_speed_10m) || 0),
        gustKmh: Math.round(Number(cur.wind_gusts_10m) || 0),
        weatherCode: Number(cur.weather_code) || 0,
        weatherLabel: wmoWeatherLabel(cur.weather_code),
        maxRainProb6h: Math.round(maxRainProb6h),
        maxGust6h: Math.round(maxGust6h),
        sumRain6h: Number(sumRain6h.toFixed(1)),
        updatedAt: cur.time || ''
      });
    });

    return byRegion;
  } catch (err) {
    console.warn('[enel-fetcher] Warning: failed to fetch Open-Meteo weather:', err.message);
    return new Map();
  }
}

async function fetchMunicipioOccurrences(municipio, expectedItems) {
  const pageSize = 100;
  const items = [];
  let page = 1;
  let totalPages = Math.max(1, Math.ceil((expectedItems || 1) / pageSize));

  while (page <= totalPages && page <= 30) {
    const params = new URLSearchParams({
      site: 'pt',
      municipio,
      page: String(page),
      pageSize: String(pageSize),
      sortBy: 'totalAfetados',
      sortOrder: 'desc'
    });
    const res = await fetchWithRetry(`${ENEL_SERVLET}?${params.toString()}`, { headers: HEADERS_JSON }, 2, 15000);
    if (!res) break;
    const payload = await res.json();
    const rows = Array.isArray(payload?.data) ? payload.data : [];
    for (const row of rows) {
      items.push({
        n: String(row.numeroOcorrencia || '').trim(),
        m: String(row.municipio || municipio).trim(),
        b: String(row.bairro || 'Não informado').trim() || 'Não informado',
        a: Number(row.totalAfetados) || 0,
        d: Number((Number(row.duracaoOcorrencia) || 0).toFixed(2)),
        fx: String(row.faixaDuracaoOcorrencia || '').trim(),
        dt: String(row.dataHora || '').trim(),
        pr: String(row.previsao || '').trim(),
        c: String(row.causa || 'Não informada').trim() || 'Não informada',
        tp: String(row.tipo || 'Não Programado').trim() || 'Não Programado',
        st: String(row.status || 'Em análise').trim() || 'Em análise',
        chi: Number((Number(row.chi) || 0).toFixed(1))
      });
    }
    if (payload?.meta?.totalPages) {
      totalPages = Number(payload.meta.totalPages);
    }
    if (!payload?.meta?.hasNext || rows.length < pageSize) break;
    page++;
  }
  return items;
}

async function runPool(tasks, concurrency = 6) {
  const results = new Array(tasks.length);
  let cursor = 0;
  async function worker() {
    while (cursor < tasks.length) {
      const idx = cursor++;
      results[idx] = await tasks[idx]();
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

function loadGeoIbgeFallback() {
  try {
    const p = path.join(ROOT, 'public', 'geo', 'municipios.geojson');
    if (!fs.existsSync(p)) return new Map();
    const geo = JSON.parse(fs.readFileSync(p, 'utf8'));
    const map = new Map();
    for (const f of geo.features || []) {
      const nm = f.properties?.NM_MUN;
      const cd = f.properties?.CD_MUN;
      if (nm && cd) map.set(normalizeName(nm), { idMunicipio: String(cd), center: f.properties?.center || null });
    }
    return map;
  } catch {
    return new Map();
  }
}

export async function fetchEnelSnapshot() {
  const startedAt = Date.now();
  const collectedAt = new Date().toISOString();

  // 1. Fetch Enel servlet, Enel map page, INMET alerts, and Open-Meteo regional weather in parallel
  const [summaryRes, mapPageData, inmet, weatherByRegion] = await Promise.all([
    fetchWithRetry(`${ENEL_SERVLET}?site=pt`, { headers: HEADERS_JSON }, 2, 18000),
    fetchMapPageData(),
    fetchInmetAlerts(),
    fetchRegionalWeather()
  ]);

  if (!summaryRes) {
    throw new Error('Enel servlet returned empty/404 response');
  }
  const summaryPayload = await summaryRes.json();
  const rawMunicipios = Array.isArray(summaryPayload?.data) ? summaryPayload.data : [];
  const meta = summaryPayload?.meta || {};

  if (rawMunicipios.length === 0) {
    throw new Error('Enel servlet returned 0 municipalities (possible WAF/block or outage)');
  }

  // Build IBGE lookup from mapPageData + local GeoJSON
  const ibgeByNormName = new Map();
  const geoFallback = loadGeoIbgeFallback();
  for (const [k, v] of geoFallback.entries()) {
    ibgeByNormName.set(k, v);
  }
  if (Array.isArray(mapPageData?.MapaClientes)) {
    for (const mc of mapPageData.MapaClientes) {
      const key = normalizeName(mc.NomeMunicipio);
      const existing = ibgeByNormName.get(key) || {};
      ibgeByNormName.set(key, {
        ...existing,
        idMunicipio: String(mc.IdMunicipio || existing.idMunicipio || '')
      });
    }
  }

  // 2. Fetch detailed occurrences for all municipalities with totalItems > 0
  const activeMunicipios = rawMunicipios.filter(m => Number(m.totalItems) > 0);
  const fetchTasks = activeMunicipios.map(m => async () => {
    try {
      const list = await fetchMunicipioOccurrences(m.municipio, Number(m.totalItems));
      return { municipio: m.municipio, items: list, ok: true };
    } catch (err) {
      console.warn(`[enel-fetcher] Failed details for ${m.municipio}:`, err.message);
      return { municipio: m.municipio, items: [], ok: false };
    }
  });

  const detailResults = await runPool(fetchTasks, 6);
  const occurrencesByMun = new Map();
  const allOccurrences = [];
  let detailFailures = 0;

  for (const res of detailResults) {
    if (!res.ok) detailFailures++;
    occurrencesByMun.set(normalizeName(res.municipio), res.items);
    for (const item of res.items) {
      allOccurrences.push(item);
    }
  }

  // Reference "now" based on Enel's own timestamp (fallback to system clock) for overdue forecast detection
  const refNowMs = parseBrDateTimeMs(meta.lastUpdate) || Date.now();

  // 3. Aggregate globals, municipalities, regions, bairros, duration brackets, forecasts, field pipeline
  const globalBuckets = emptyBuckets();
  const causesMap = new Map();
  const statusMap = new Map();
  let totalClientesAtivos = 0;
  let totalClientesSemLuz = 0;
  let totalOcorrencias = 0;
  let totalEmergenciais = 0;
  let totalProgramadas = 0;
  let totalEquipesAtivasMun = 0;
  let totalEquipesBaseSum = 0;

  // Deep analytics accumulators
  let globalChi = 0;
  let globalDurSum = 0;
  let globalDurCount = 0;
  let globalMaxDur = 0;
  let longestOccurrence = null;
  let criticas6hCount = 0;
  let criticas6hClients = 0;
  let criticas24hCount = 0;
  let criticas24hClients = 0;
  let previsaoCom = 0;
  let previsaoSem = 0;
  let previsaoAtrasadas = 0;
  let previsaoAtrasadasClients = 0;
  let previsaoProx1h = 0;
  let previsaoProx3h = 0;
  let previsaoProx6h = 0;
  let previsaoMais6h = 0;

  const pipeline = {
    preparacao: { occ: 0, clients: 0 },
    deslocamento: { occ: 0, clients: 0 },
    execucao: { occ: 0, clients: 0 },
    outros: { occ: 0, clients: 0 }
  };

  // Regional aggregators
  const regionAggMap = new Map();
  for (const reg of RJ_REGIONS) {
    regionAggMap.set(reg.id, {
      id: reg.id,
      name: reg.name,
      refCity: reg.refCity,
      municipiosTotal: 0,
      municipiosComOcorrencia: 0,
      clientesTotais: 0,
      clientesSemLuz: 0,
      totalOcorrencias: 0,
      emergenciais: 0,
      programadas: 0,
      equipesAtivas: 0,
      chiTotal: 0,
      criticas6h: 0,
      atrasadas: 0,
      topCity: '',
      topCitySemLuz: 0
    });
  }

  // Build Regioes lookup by municipio name
  const regioesByMunNorm = new Map();
  const regioesRaw = Array.isArray(mapPageData?.Regioes) ? mapPageData.Regioes : [];
  for (const r of regioesRaw) {
    const key = normalizeName(r.municipio);
    if (!regioesByMunNorm.has(key)) regioesByMunNorm.set(key, []);
    const total =
      (Number(r.semLuz1h) || 0) +
      (Number(r.semLuz3h) || 0) +
      (Number(r.semLuz6h) || 0) +
      (Number(r.semLuz12h) || 0) +
      (Number(r.semLuz24h) || 0) +
      (Number(r.semLuz48h) || 0);
    regioesByMunNorm.get(key).push({
      idRegiao: String(r.idRegiao || ''),
      idMunicipio: String(r.idMunicipio || ''),
      municipio: String(r.municipio || ''),
      bairro: String(r.nomeRegiao || '').trim(),
      semLuz1h: Number(r.semLuz1h) || 0,
      semLuz3h: Number(r.semLuz3h) || 0,
      semLuz6h: Number(r.semLuz6h) || 0,
      semLuz12h: Number(r.semLuz12h) || 0,
      semLuz24h: Number(r.semLuz24h) || 0,
      semLuz48h: Number(r.semLuz48h) || 0,
      total
    });
  }

  const municipalities = [];
  const bairrosIndex = [];

  for (const raw of rawMunicipios) {
    const name = String(raw.municipio || '').trim();
    const norm = normalizeName(name);
    const geoInfo = ibgeByNormName.get(norm) || {};
    const idMunicipio = geoInfo.idMunicipio || '';
    const regionDef = getRegionForMunicipio(name);
    const regAgg = regionAggMap.get(regionDef.id);

    const clientesTotais = Number(raw.clientesTotais) || 0;
    const clientesSemLuz = Number(raw.clientesSemLuz) || 0;
    const totalItems = Number(raw.totalItems) || 0;
    const equipesAtivas = Number(raw.qtdEquipeEmAtividade) || 0;
    const equipesTotal = Number(raw.qtdEquipeTotal) || 0;
    const pct = clientesTotais > 0 ? Number(((clientesSemLuz / clientesTotais) * 100).toFixed(2)) : 0;

    const munOccs = occurrencesByMun.get(norm) || [];
    const munBuckets = emptyBuckets();
    let munEmerg = 0;
    let munProg = 0;
    let munChi = 0;
    let munDurSum = 0;
    let munMaxDur = 0;
    let munCrit6h = 0;
    let munCrit24h = 0;
    let munComPrev = 0;
    let munAtrasadas = 0;
    const munPipe = { preparacao: 0, deslocamento: 0, execucao: 0, outros: 0 };
    const bairroAgg = new Map();

    for (const occ of munOccs) {
      const bKey = bucketForHours(occ.d);
      munBuckets[bKey] += occ.a;
      globalBuckets[bKey] += occ.a;

      const scheduled = isScheduledType(occ.tp);
      if (scheduled) munProg++;
      else munEmerg++;

      munChi += occ.chi;
      globalChi += occ.chi;
      munDurSum += occ.d;
      globalDurSum += occ.d;
      globalDurCount++;

      if (occ.d > munMaxDur) munMaxDur = occ.d;
      if (occ.d > globalMaxDur) {
        globalMaxDur = occ.d;
        longestOccurrence = { n: occ.n, m: occ.m, b: occ.b, d: occ.d, a: occ.a, st: occ.st };
      }

      if (occ.d >= 6) {
        munCrit6h++;
        criticas6hCount++;
        criticas6hClients += occ.a;
      }
      if (occ.d >= 24) {
        munCrit24h++;
        criticas24hCount++;
        criticas24hClients += occ.a;
      }

      // Forecast analysis
      const prMs = parseBrDateTimeMs(occ.pr);
      if (prMs) {
        munComPrev++;
        previsaoCom++;
        const diffH = (prMs - refNowMs) / 3600000;
        if (diffH < -0.08) {
          occ.ov = 1; // overdue forecast flag!
          munAtrasadas++;
          previsaoAtrasadas++;
          previsaoAtrasadasClients += occ.a;
        } else if (diffH <= 1) {
          previsaoProx1h++;
        } else if (diffH <= 3) {
          previsaoProx3h++;
        } else if (diffH <= 6) {
          previsaoProx6h++;
        } else {
          previsaoMais6h++;
        }
      } else {
        previsaoSem++;
      }

      // Field status pipeline
      const stNorm = normalizeName(occ.st);
      if (stNorm.includes('execu')) {
        pipeline.execucao.occ++;
        pipeline.execucao.clients += occ.a;
        munPipe.execucao++;
      } else if (stNorm.includes('desloc')) {
        pipeline.deslocamento.occ++;
        pipeline.deslocamento.clients += occ.a;
        munPipe.deslocamento++;
      } else if (stNorm.includes('prepara')) {
        pipeline.preparacao.occ++;
        pipeline.preparacao.clients += occ.a;
        munPipe.preparacao++;
      } else {
        pipeline.outros.occ++;
        pipeline.outros.clients += occ.a;
        munPipe.outros++;
      }

      const cEntry = causesMap.get(occ.c) || { causa: occ.c, ocorrencias: 0, afetados: 0 };
      cEntry.ocorrencias++;
      cEntry.afetados += occ.a;
      causesMap.set(occ.c, cEntry);

      const sEntry = statusMap.get(occ.st) || { status: occ.st, ocorrencias: 0, afetados: 0 };
      sEntry.ocorrencias++;
      sEntry.afetados += occ.a;
      statusMap.set(occ.st, sEntry);

      const bNorm = normalizeName(occ.b);
      if (!bairroAgg.has(bNorm)) {
        bairroAgg.set(bNorm, {
          municipio: name,
          idMunicipio,
          regionId: regionDef.id,
          bairro: occ.b,
          afetados: 0,
          ocorrencias: 0,
          emergenciais: 0,
          programadas: 0,
          maxDuracao: 0,
          chi: 0,
          atrasadas: 0,
          previsao: '',
          buckets: emptyBuckets()
        });
      }
      const ba = bairroAgg.get(bNorm);
      ba.afetados += occ.a;
      ba.ocorrencias++;
      ba.chi = Number((ba.chi + occ.chi).toFixed(1));
      if (occ.ov) ba.atrasadas++;
      if (scheduled) ba.programadas++;
      else ba.emergenciais++;
      if (occ.d > ba.maxDuracao) ba.maxDuracao = occ.d;
      if (occ.pr && (!ba.previsao || occ.pr < ba.previsao)) ba.previsao = occ.pr;
      ba.buckets[bKey] += occ.a;
    }

    if (munOccs.length === 0 && totalItems > 0) {
      munEmerg = totalItems;
    }

    totalClientesAtivos += clientesTotais;
    totalClientesSemLuz += clientesSemLuz;
    totalOcorrencias += totalItems;
    totalEmergenciais += munEmerg;
    totalProgramadas += munProg;
    totalEquipesAtivasMun += equipesAtivas;
    totalEquipesBaseSum += equipesTotal;

    // Merge Regioes geo IDs into bairro summary
    const munRegioes = regioesByMunNorm.get(norm) || [];
    for (const reg of munRegioes) {
      const bNorm = normalizeName(reg.bairro);
      if (bairroAgg.has(bNorm)) {
        bairroAgg.get(bNorm).idRegiao = reg.idRegiao;
      } else if (reg.total > 0) {
        bairroAgg.set(bNorm, {
          municipio: name,
          idMunicipio: idMunicipio || reg.idMunicipio,
          regionId: regionDef.id,
          idRegiao: reg.idRegiao,
          bairro: reg.bairro,
          afetados: reg.total,
          ocorrencias: 0,
          emergenciais: 0,
          programadas: 0,
          maxDuracao: reg.semLuz48h > 0 ? 48 : reg.semLuz24h > 0 ? 24 : reg.semLuz12h > 0 ? 12 : reg.semLuz6h > 0 ? 6 : reg.semLuz3h > 0 ? 3 : 1,
          chi: 0,
          atrasadas: 0,
          previsao: '',
          buckets: {
            lt1h: reg.semLuz1h,
            h1_3: reg.semLuz3h,
            h3_6: reg.semLuz6h,
            h6_12: reg.semLuz12h,
            h12_24: reg.semLuz24h,
            h24_48: reg.semLuz48h,
            gt48h: 0
          }
        });
      }
    }

    const munBairros = Array.from(bairroAgg.values()).sort((a, b) => b.afetados - a.afetados || b.ocorrencias - a.ocorrencias);
    for (const b of munBairros) bairrosIndex.push(b);

    const avgDurH = munOccs.length > 0 ? Number((munDurSum / munOccs.length).toFixed(2)) : 0;
    const clientesPorEquipe = equipesAtivas > 0 ? Math.round(clientesSemLuz / equipesAtivas) : clientesSemLuz;
    const munHealth = computeHealthScore({
      pct,
      crit6hRatio: totalItems > 0 ? munCrit6h / totalItems : 0,
      overdueRatio: totalItems > 0 ? munAtrasadas / totalItems : 0,
      cliPerCrew: clientesPorEquipe,
      hasInmetAlert: false
    });

    // Roll up into RJ macro-region
    regAgg.municipiosTotal++;
    if (totalItems > 0 || clientesSemLuz > 0) regAgg.municipiosComOcorrencia++;
    regAgg.clientesTotais += clientesTotais;
    regAgg.clientesSemLuz += clientesSemLuz;
    regAgg.totalOcorrencias += totalItems;
    regAgg.emergenciais += munEmerg;
    regAgg.programadas += munProg;
    regAgg.equipesAtivas += equipesAtivas;
    regAgg.chiTotal = Number((regAgg.chiTotal + munChi).toFixed(1));
    regAgg.criticas6h += munCrit6h;
    regAgg.atrasadas += munAtrasadas;
    if (clientesSemLuz > regAgg.topCitySemLuz) {
      regAgg.topCitySemLuz = clientesSemLuz;
      regAgg.topCity = name;
    }

    municipalities.push({
      idMunicipio,
      municipio: name,
      regionId: regionDef.id,
      regionName: regionDef.name,
      clientesTotais,
      clientesSemLuz,
      pctInterrompidos: pct,
      totalOcorrencias: totalItems,
      emergenciais: munEmerg,
      programadas: munProg,
      equipesAtivas,
      equipesTotal,
      clientesPorEquipe,
      healthScore: munHealth.score,
      healthLevel: munHealth.level,
      chiTotal: Number(munChi.toFixed(1)),
      avgDuracaoH: avgDurH,
      maxDuracaoH: Number(munMaxDur.toFixed(2)),
      criticas6h: munCrit6h,
      criticas24h: munCrit24h,
      comPrevisao: munComPrev,
      atrasadas: munAtrasadas,
      pipeline: munPipe,
      topBairro: munBairros[0]?.bairro || '',
      topBairroAfetados: munBairros[0]?.afetados || 0,
      bairrosAfetados: munBairros.length,
      buckets: munBuckets,
      center: geoInfo.center || null
    });
  }

  municipalities.sort((a, b) => b.clientesSemLuz - a.clientesSemLuz || a.municipio.localeCompare(b.municipio, 'pt-BR'));
  bairrosIndex.sort((a, b) => b.afetados - a.afetados || b.ocorrencias - a.ocorrencias);
  allOccurrences.sort((a, b) => b.a - a.a || b.d - a.d);

  // Top 5 biggest single outages & Top 5 longest-running outages right now
  const biggestOutages = allOccurrences.slice(0, 5);
  const longestOutages = allOccurrences.slice().sort((a, b) => b.d - a.d || b.a - a.a).slice(0, 5);

  // Finalize macro-regions with weather + climate risk
  const hasRjInmet = (inmet.rjAlerts || []).length > 0;
  const regions = Array.from(regionAggMap.values()).map(r => {
    const w = weatherByRegion.get(r.id) || null;
    const pct = r.clientesTotais > 0 ? Number(((r.clientesSemLuz / r.clientesTotais) * 100).toFixed(2)) : 0;
    const risk = w
      ? computeWeatherRisk(w.rainMm, w.gustKmh, w.weatherCode, w.maxRainProb6h, w.maxGust6h, hasRjInmet)
      : 'baixo';
    return {
      ...r,
      pctInterrompidos: pct,
      clientesPorEquipe: r.equipesAtivas > 0 ? Math.round(r.clientesSemLuz / r.equipesAtivas) : r.clientesSemLuz,
      weather: w ? { ...w, risk } : null
    };
  }).sort((a, b) => b.clientesSemLuz - a.clientesSemLuz);

  const equipesGlobal = Number(meta.totalEquipes) || totalEquipesAtivasMun;
  const pctGlobal = totalClientesAtivos > 0 ? Number(((totalClientesSemLuz / totalClientesAtivos) * 100).toFixed(2)) : 0;
  const avgDurGlobal = globalDurCount > 0 ? Number((globalDurSum / globalDurCount).toFixed(2)) : 0;
  const globalHealth = computeHealthScore({
    pct: pctGlobal,
    crit6hRatio: globalDurCount > 0 ? criticas6hCount / globalDurCount : 0,
    overdueRatio: globalDurCount > 0 ? previsaoAtrasadas / globalDurCount : 0,
    cliPerCrew: equipesGlobal > 0 ? totalClientesSemLuz / equipesGlobal : 0,
    hasInmetAlert: hasRjInmet
  });

  const snapshot = {
    meta: {
      source: 'Enel Distribuição Rio + INMET + Open-Meteo',
      collectedAt,
      enelLastUpdate: String(meta.lastUpdate || ''),
      enelMapUpdate: String(mapPageData?.Operacao?.DataDaAtualizacao || ''),
      estagioOperacao: Number(meta.estagioOperacao ?? mapPageData?.Operacao?.EstagioOperacao ?? 0),
      totalMunicipios: municipalities.length,
      municipiosComOcorrencia: municipalities.filter(m => m.totalOcorrencias > 0 || m.clientesSemLuz > 0).length,
      detailFailures,
      durationMs: Date.now() - startedAt
    },
    summary: {
      equipesEmAtendimento: equipesGlobal,
      equipesSomaMunicipios: totalEquipesAtivasMun,
      clientesAtivos: totalClientesAtivos,
      clientesInterrompidos: totalClientesSemLuz,
      pctInterrompidos: pctGlobal,
      totalOcorrencias,
      ocorrenciasEmergenciais: totalEmergenciais,
      ocorrenciasProgramadas: totalProgramadas,
      pctEmergenciais: totalOcorrencias > 0 ? Number(((totalEmergenciais / totalOcorrencias) * 100).toFixed(2)) : 0,
      pctProgramadas: totalOcorrencias > 0 ? Number(((totalProgramadas / totalOcorrencias) * 100).toFixed(2)) : 0,
      clientesPorEquipe: equipesGlobal > 0 ? Math.round(totalClientesSemLuz / equipesGlobal) : 0,
      ocorrenciasPorEquipe: equipesGlobal > 0 ? Number((totalOcorrencias / equipesGlobal).toFixed(1)) : 0,
      health: globalHealth,
      chiTotal: Number(globalChi.toFixed(1)),
      avgDuracaoH: avgDurGlobal,
      maxDuracaoH: Number(globalMaxDur.toFixed(2)),
      longestOccurrence,
      criticas6h: { ocorrencias: criticas6hCount, clientes: criticas6hClients },
      criticas24h: { ocorrencias: criticas24hCount, clientes: criticas24hClients },
      previsoes: {
        comPrevisao: previsaoCom,
        semPrevisao: previsaoSem,
        pctComPrevisao: globalDurCount > 0 ? Number(((previsaoCom / globalDurCount) * 100).toFixed(1)) : 0,
        atrasadas: previsaoAtrasadas,
        atrasadasClientes: previsaoAtrasadasClients,
        prox1h: previsaoProx1h,
        prox3h: previsaoProx3h,
        prox6h: previsaoProx6h,
        mais6h: previsaoMais6h
      },
      pipeline,
      buckets: globalBuckets
    },
    weatherAlerts: inmet,
    highlights: {
      biggestOutages,
      longestOutages
    },
    regions,
    causes: Array.from(causesMap.values()).sort((a, b) => b.afetados - a.afetados),
    statuses: Array.from(statusMap.values()).sort((a, b) => b.ocorrencias - a.ocorrencias),
    municipalities,
    bairros: bairrosIndex,
    regioesGeo: regioesRaw.map(r => ({
      id: String(r.idRegiao || ''),
      m: String(r.idMunicipio || ''),
      b: String(r.nomeRegiao || '').trim(),
      b1: Number(r.semLuz1h) || 0,
      b3: Number(r.semLuz3h) || 0,
      b6: Number(r.semLuz6h) || 0,
      b12: Number(r.semLuz12h) || 0,
      b24: Number(r.semLuz24h) || 0,
      b48: Number(r.semLuz48h) || 0
    }))
  };

  return { snapshot, occurrences: allOccurrences };
}
