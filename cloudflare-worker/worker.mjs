/**
 * Monitor Enel RJ — Cloudflare Worker 24/7 (Cron Trigger 5 min + D1 SQLite Edge API)
 * Coleta oficial da Enel Distribuição Rio + INMET + Open-Meteo sem depender de PC local.
 */

const ENEL_SERVLET = 'https://www.enel.com.br/bin/enel/servlet/ocorrencias';
const ENEL_MAP_PAGE = 'https://www.enel.com.br/pt/Informativos/mapa-falta-de-luz.html';
const INMET_ALERTS_URL = 'https://apiprevmet3.inmet.gov.br/avisos/ativos';
const ONS_BALANCO_URL = 'https://integra.ons.org.br/api/energiaagora/GetBalancoEnergetico/null';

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

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, If-None-Match',
  'Access-Control-Expose-Headers': 'ETag, X-Edge-Cache'
};

// Static 65 Enel RJ municipality IBGE + centroid lookup
const GEO_CITY_META = {
  'angra dos reis': ['3300100', [-23.0328, -44.3655]],
  'aperibe': ['3300159', [-21.6531, -42.1308]],
  'araruama': ['3300209', [-22.7451, -42.2893]],
  'areal': ['3300225', [-22.2367, -43.1083]],
  'armacao dos buzios': ['3300233', [-22.7723, -41.8971]],
  'arraial do cabo': ['3300258', [-22.9391, -42.1284]],
  'bom jardim': ['3300506', [-22.2061, -42.3778]],
  'bom jesus do itabapoana': ['3300605', [-21.0906, -41.66]],
  'cabo frio': ['3300704', [-22.7367, -42.0361]],
  'cachoeiras de macacu': ['3300803', [-22.5209, -42.7368]],
  'cambuci': ['3300902', [-21.4838, -41.9149]],
  'carapebus': ['3300936', [-22.2041, -41.6548]],
  'campos dos goytacazes': ['3301009', [-21.65, -41.4314]],
  'cantagalo': ['3301108', [-21.8674, -42.3381]],
  'cardoso moreira': ['3301157', [-21.5367, -41.5085]],
  'carmo': ['3301207', [-21.8922, -42.5647]],
  'casimiro de abreu': ['3301306', [-22.4756, -42.1417]],
  'conceicao de macabu': ['3301405', [-22.1619, -41.8172]],
  'cordeiro': ['3301504', [-22.0611, -42.3387]],
  'duas barras': ['3301603', [-22.035, -42.4817]],
  'duque de caxias': ['3301702', [-22.6429, -43.3055]],
  'guapimirim': ['3301850', [-22.5898, -42.9641]],
  'iguaba grande': ['3301876', [-22.8289, -42.2153]],
  'itaborai': ['3301900', [-22.7559, -42.8829]],
  'italva': ['3302056', [-21.4566, -41.6662]],
  'itaocara': ['3302106', [-21.7287, -42.0869]],
  'itaperuna': ['3302205', [-21.2157, -41.8905]],
  'itatiaia': ['3302254', [-22.4432, -44.5708]],
  'laje do muriae': ['3302304', [-21.2514, -42.1338]],
  'macae': ['3302403', [-22.2827, -41.9746]],
  'macuco': ['3302452', [-22.0326, -42.2687]],
  'mage': ['3302502', [-22.6059, -43.1174]],
  'mangaratiba': ['3302601', [-22.9727, -43.9928]],
  'marica': ['3302700', [-22.9325, -42.8294]],
  'miracema': ['3303005', [-21.3899, -42.1532]],
  'natividade': ['3303104', [-21.0425, -41.9429]],
  'niteroi': ['3303302', [-22.9228, -43.0456]],
  'nova friburgo': ['3303401', [-22.3061, -42.4665]],
  'paraiba do sul': ['3303708', [-22.1864, -43.298]],
  'paraty': ['3303807', [-23.1416, -44.696]],
  'petropolis': ['3303906', [-22.388, -43.1776]],
  'porciuncula': ['3304102', [-20.896, -41.9633]],
  'porto real': ['3304110', [-22.4459, -44.3237]],
  'quissama': ['3304151', [-22.1106, -41.4258]],
  'resende': ['3304201', [-22.442, -44.522]],
  'rio bonito': ['3304300', [-22.737, -42.5945]],
  'rio das ostras': ['3304524', [-22.4697, -41.9406]],
  'santa maria madalena': ['3304607', [-21.9519, -41.921]],
  'santo antonio de padua': ['3304706', [-21.571, -42.1813]],
  'sao francisco de itabapoana': ['3304755', [-21.4537, -41.1354]],
  'sao fidelis': ['3304805', [-21.6713, -41.7546]],
  'sao goncalo': ['3304904', [-22.8217, -43.0007]],
  'sao joao da barra': ['3305000', [-21.7648, -41.088]],
  'sao jose de uba': ['3305133', [-21.3886, -41.937]],
  'sao jose do vale do rio preto': ['3305158', [-22.1745, -42.8963]],
  'sao pedro da aldeia': ['3305208', [-22.7813, -42.1394]],
  'sao sebastiao do alto': ['3305307', [-21.8766, -42.087]],
  'saquarema': ['3305505', [-22.8712, -42.5247]],
  'silva jardim': ['3305604', [-22.5688, -42.3952]],
  'sumidouro': ['3305703', [-22.118, -42.6542]],
  'tangua': ['3305752', [-22.7728, -42.7243]],
  'teresopolis': ['3305802', [-22.2979, -42.8787]],
  'trajano de moraes': ['3305901', [-22.1556, -42.1277]],
  'tres rios': ['3306008', [-22.12, -43.1069]],
  'varre sai': ['3306156', [-20.8938, -41.8272]]
};

const RJ_REGIONS = [
  { id: 'metropolitana-leste', name: 'Metropolitana Leste', refCity: 'Niterói / Maricá', lat: -22.90, lon: -42.98, cities: ['Niterói', 'São Gonçalo', 'Maricá', 'Itaboraí', 'Magé', 'Guapimirim', 'Tanguá', 'Rio Bonito', 'Duque de Caxias'] },
  { id: 'regiao-dos-lagos', name: 'Região dos Lagos', refCity: 'Cabo Frio / Araruama', lat: -22.88, lon: -42.15, cities: ['Araruama', 'Armação dos Búzios', 'Arraial do Cabo', 'Cabo Frio', 'Casimiro de Abreu', 'Iguaba Grande', 'Rio das Ostras', 'São Pedro da Aldeia', 'Saquarema', 'Silva Jardim'] },
  { id: 'costa-verde', name: 'Costa Verde', refCity: 'Angra dos Reis / Paraty', lat: -23.01, lon: -44.32, cities: ['Angra dos Reis', 'Paraty', 'Mangaratiba'] },
  { id: 'regiao-serrana', name: 'Região Serrana', refCity: 'Petrópolis / Teresópolis', lat: -22.45, lon: -42.97, cities: ['Petrópolis', 'Teresópolis', 'Nova Friburgo', 'Cachoeiras de Macacu', 'Bom Jardim', 'Cantagalo', 'Carmo', 'Cordeiro', 'Duas Barras', 'Macuco', 'Santa Maria Madalena', 'São José do Vale do Rio Preto', 'São Sebastião do Alto', 'Sumidouro', 'Trajano de Moraes'] },
  { id: 'norte-fluminense', name: 'Norte Fluminense', refCity: 'Campos / Macaé', lat: -21.95, lon: -41.55, cities: ['Campos dos Goytacazes', 'Macaé', 'São João da Barra', 'São Francisco de Itabapoana', 'Quissamã', 'Carapebus', 'Conceição de Macabu', 'São Fidélis', 'Cardoso Moreira'] },
  { id: 'noroeste-fluminense', name: 'Noroeste Fluminense', refCity: 'Itaperuna / Pádua', lat: -21.21, lon: -41.89, cities: ['Itaperuna', 'Santo Antônio de Pádua', 'Miracema', 'Bom Jesus do Itabapoana', 'Itaocara', 'Cambuci', 'Porciúncula', 'Natividade', 'Varre-Sai', 'Laje do Muriaé', 'Aperibé', 'Italva', 'São José de Ubá'] },
  { id: 'medio-paraiba', name: 'Centro-Sul e Médio Paraíba', refCity: 'Resende / Três Rios', lat: -22.45, lon: -44.05, cities: ['Resende', 'Itatiaia', 'Porto Real', 'Paraíba do Sul', 'Três Rios', 'Areal', 'Comendador Levy Gasparian', 'Sapucaia', 'Paty do Alferes', 'Bocaina de Minas'] }
];

function normalizeName(str) {
  return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();
}

const REGION_BY_CITY = new Map();
for (const reg of RJ_REGIONS) {
  for (const c of reg.cities) REGION_BY_CITY.set(normalizeName(c), reg);
}

function getRegion(municipio) {
  return REGION_BY_CITY.get(normalizeName(municipio)) || RJ_REGIONS[0];
}

function emptyBuckets() {
  return { lt1h: 0, h1_3: 0, h3_6: 0, h6_12: 0, h12_24: 0, h24_48: 0, gt48h: 0 };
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

function isScheduledType(tp) {
  const t = normalizeName(tp);
  return t.includes('programad') && !t.includes('nao programad');
}

function parseBrDateTimeMs(str) {
  const m = String(str || '').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const [, dd, mm, yyyy, hh, min, sec = '00'] = m;
  const ts = Date.parse(`${yyyy}-${mm}-${dd}T${hh}:${min}:${sec}-03:00`);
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

function computeWeatherRisk(rainMm, gustKmh, code, maxRainProb6h, maxGust6h, hasInmetAlert, maxCape12h = 0, apparentTempC = 0) {
  const c = Number(code) || 0;
  if (c >= 95 || rainMm >= 10 || gustKmh >= 60 || maxGust6h >= 65 || maxCape12h >= 2500) return 'critico';
  if (hasInmetAlert || rainMm >= 3 || gustKmh >= 40 || maxGust6h >= 48 || maxCape12h >= 1500 || apparentTempC >= 40 || (maxRainProb6h >= 75 && c >= 61)) return 'alto';
  if (rainMm > 0.2 || gustKmh >= 28 || maxRainProb6h >= 55 || maxCape12h >= 800 || apparentTempC >= 36) return 'moderado';
  return 'baixo';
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

async function fetchJsonDetailed(url, headers = {}, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    clearTimeout(t);
    const ct = res.headers.get('content-type') || '';
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return { ok: false, status: res.status, contentType: ct, snippet: txt.slice(0, 180) };
    }
    const data = await res.json();
    return { ok: true, status: res.status, data };
  } catch (err) {
    clearTimeout(t);
    return { ok: false, status: 0, error: String(err?.message || err) };
  }
}

async function fetchJsonSafe(url, headers = {}, timeoutMs = 10000) {
  const r = await fetchJsonDetailed(url, headers, timeoutMs);
  return r.ok ? r.data : null;
}

async function fetchMapPageData() {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(ENEL_MAP_PAGE, { headers: HEADERS_HTML, signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const html = await res.text();
    const anchor = 'id="faltaEnergiaTableData"';
    const idx = html.indexOf(anchor);
    if (idx < 0) return null;
    const valStart = html.indexOf('value="', idx);
    if (valStart < 0) return null;
    const valEnd = html.indexOf('"', valStart + 7);
    if (valEnd < 0) return null;
    const raw = html.slice(valStart + 7, valEnd)
      .replace(/&#34;|&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&amp;/g, '&');
    return JSON.parse(raw);
  } catch {
    clearTimeout(t);
    return null;
  }
}

async function getOrFetchInmet(env, prevSnap = null) {
  const now = Date.now();
  if (MEM.inmet && (now - MEM.inmet.fetchedAtMs) < 25 * 60 * 1000) {
    return MEM.inmet.data;
  }
  const prevAlerts = prevSnap?.weatherAlerts;
  if (prevAlerts?.fetchedAt && (now - Date.parse(prevAlerts.fetchedAt)) < 25 * 60 * 1000) {
    MEM.inmet = { data: prevAlerts, fetchedAtMs: Date.parse(prevAlerts.fetchedAt) || now };
    return prevAlerts;
  }

  const data = await fetchJsonSafe(INMET_ALERTS_URL, HEADERS_JSON, 9000);
  if (!data) {
    return prevAlerts || MEM.inmet?.data || { rjAlerts: [], nationalCount: 0, fetchedAt: null };
  }
  const combined = [...(Array.isArray(data?.hoje) ? data.hoje : []), ...(Array.isArray(data?.futuro) ? data.futuro : [])];
  const seen = new Set();
  const rjAlerts = [];
  let nationalCount = 0;

  for (const a of combined) {
    const key = String(a.id_aviso || a.id);
    if (seen.has(key)) continue;
    seen.add(key);
    nationalCount++;
    if (/rio de janeiro|\bRJ\b/i.test(String(a.estados || ''))) {
      const rjCities = String(a.municipios || '')
        .split(',')
        .map(s => s.trim())
        .filter(s => /- RJ\b/i.test(s))
        .map(s => s.replace(/\s*-\s*RJ\s*\(\d+\)\s*$/i, '').trim())
        .filter(Boolean);
      rjAlerts.push({
        id: key,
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
  const result = { rjAlerts, nationalCount, fetchedAt: new Date().toISOString() };
  MEM.inmet = { data: result, fetchedAtMs: now };
  return result;
}

async function getOrFetchOns(env, prevSnap = null) {
  const now = Date.now();
  if (MEM.ons && (now - MEM.ons.fetchedAtMs) < 10 * 60 * 1000) {
    return MEM.ons.data;
  }
  const prevOns = prevSnap?.onsGrid;
  if (prevOns?.fetchedAt && (now - Date.parse(prevOns.fetchedAt)) < 10 * 60 * 1000) {
    MEM.ons = { data: prevOns, fetchedAtMs: Date.parse(prevOns.fetchedAt) || now };
    return prevOns;
  }

  const raw = await fetchJsonSafe(ONS_BALANCO_URL, { Accept: 'application/json', 'User-Agent': HEADERS_JSON['User-Agent'] }, 7000);
  if (!raw?.sudesteECentroOeste) return prevOns || MEM.ons?.data || null;

  const se = raw.sudesteECentroOeste;
  const g = se.geracao || {};
  const sinCarga = (Number(se.cargaVerificada) || 0) +
    (Number(raw.sul?.cargaVerificada) || 0) +
    (Number(raw.nordeste?.cargaVerificada) || 0) +
    (Number(raw.norte?.cargaVerificada) || 0);
  const sinGer = (Number(g.total) || 0) +
    (Number(raw.sul?.geracao?.total) || 0) +
    (Number(raw.nordeste?.geracao?.total) || 0) +
    (Number(raw.norte?.geracao?.total) || 0);

  const result = {
    data: String(raw.Data || ''),
    fetchedAt: new Date().toISOString(),
    seco: {
      cargaMW: Math.round(Number(se.cargaVerificada) || 0),
      geracaoMW: Math.round(Number(g.total) || 0),
      hidraulicaMW: Math.round(Number(g.hidraulica) || 0),
      itaipuMW: Math.round((Number(g.itaipu50HzBrasil) || 0) + (Number(g.itaipu60Hz) || 0)),
      termicaMW: Math.round(Number(g.termica) || 0),
      nuclearMW: Math.round(Number(g.nuclear) || 0),
      eolicaMW: Math.round(Number(g.eolica) || 0),
      solarMW: Math.round((Number(g.solar) || 0) + (Number(g.mmgd) || 0)),
      importacaoMW: Math.round(Number(se.importacao) || 0),
      exportacaoMW: Math.round(Number(se.exportacao) || 0)
    },
    sin: {
      cargaTotalMW: Math.round(sinCarga),
      geracaoTotalMW: Math.round(sinGer)
    }
  };
  MEM.ons = { data: result, fetchedAtMs: now };
  return result;
}

async function fetchRegionalWeather() {
  const lats = RJ_REGIONS.map(r => r.lat).join(',');
  const lons = RJ_REGIONS.map(r => r.lon).join(',');
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
    `&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m,wind_gusts_10m` +
    `&hourly=temperature_2m,precipitation_probability,precipitation,wind_gusts_10m,cape,weather_code&forecast_days=2&timezone=America/Sao_Paulo`;
  const raw = await fetchJsonSafe(url, { Accept: 'application/json' }, 8000);
  const byRegion = new Map();
  if (!raw) return byRegion;
  const list = Array.isArray(raw) ? raw : [raw];
  const nowHour = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 13);

  list.forEach((loc, idx) => {
    const reg = RJ_REGIONS[idx];
    if (!reg || !loc?.current) return;
    const cur = loc.current;
    const times = loc.hourly?.time || [];
    const temps = loc.hourly?.temperature_2m || [];
    const probs = loc.hourly?.precipitation_probability || [];
    const gusts = loc.hourly?.wind_gusts_10m || [];
    const precs = loc.hourly?.precipitation || [];
    const capes = loc.hourly?.cape || [];
    const codes = loc.hourly?.weather_code || [];
    let sIdx = times.findIndex(t => t >= nowHour);
    if (sIdx < 0) sIdx = 0;
    const eIdx6 = Math.min(times.length, sIdx + 6);
    const eIdx12 = Math.min(times.length, sIdx + 12);
    let maxProb = 0, maxGust = Number(cur.wind_gusts_10m) || 0, sumRain = 0;
    let maxCape12h = 0, maxGust12h = maxGust, maxRainProb12h = 0;
    let peakRiskScore = -1, peakRiskHour = '';
    const hourly12 = [];

    for (let i = sIdx; i < eIdx12; i++) {
      const p = Math.round(Number(probs[i]) || 0);
      const g = Math.round(Number(gusts[i]) || 0);
      const pr = Number(precs[i]) || 0;
      const cp = Math.round(Number(capes[i]) || 0);
      const wc = Number(codes[i]) || 0;
      const hr = String(times[i] || '').slice(11, 13) + 'h';
      if (i < eIdx6) {
        maxProb = Math.max(maxProb, p);
        maxGust = Math.max(maxGust, g);
        sumRain += pr;
      }
      maxRainProb12h = Math.max(maxRainProb12h, p);
      maxGust12h = Math.max(maxGust12h, g);
      maxCape12h = Math.max(maxCape12h, cp);
      const riskScore = (wc >= 95 ? 80 : 0) + p * 0.5 + g * 1.1 + cp * 0.03 + pr * 6;
      if (riskScore > peakRiskScore) {
        peakRiskScore = riskScore;
        peakRiskHour = hr;
      }
      hourly12.push({
        h: hr,
        t: Number((Number(temps[i]) || 0).toFixed(0)),
        p,
        g,
        c: cp,
        w: wc
      });
    }
    byRegion.set(reg.id, {
      tempC: Number((Number(cur.temperature_2m) || 0).toFixed(1)),
      apparentTempC: Number((Number(cur.apparent_temperature ?? cur.temperature_2m) || 0).toFixed(1)),
      humidity: Math.round(Number(cur.relative_humidity_2m) || 0),
      rainMm: Number((Number(cur.precipitation) || Number(cur.rain) || 0).toFixed(1)),
      windKmh: Math.round(Number(cur.wind_speed_10m) || 0),
      gustKmh: Math.round(Number(cur.wind_gusts_10m) || 0),
      weatherCode: Number(cur.weather_code) || 0,
      weatherLabel: wmoWeatherLabel(cur.weather_code),
      maxRainProb6h: Math.round(maxProb),
      maxGust6h: Math.round(maxGust),
      sumRain6h: Number(sumRain.toFixed(1)),
      maxCape12h,
      maxGust12h,
      maxRainProb12h,
      peakRiskHour,
      hourly12,
      updatedAt: cur.time || ''
    });
  });
  return byRegion;
}

async function fetchMunicipioOccPage(municipio, page = 1) {
  const params = new URLSearchParams({
    site: 'pt',
    municipio,
    page: String(page),
    pageSize: '100',
    sortBy: 'totalAfetados',
    sortOrder: 'desc'
  });
  const payload = await fetchJsonSafe(`${ENEL_SERVLET}?${params.toString()}`, HEADERS_JSON, 10000);
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  return {
    rows: rows.map(row => {
      const tp = String(row.tipo || 'Não Programado').trim() || 'Não Programado';
      const pr = String(row.previsao || '').trim();
      const chi = Number((Number(row.chi) || 0).toFixed(1));
      const item = {
        n: String(row.numeroOcorrencia || '').trim(),
        m: String(row.municipio || municipio).trim(),
        b: String(row.bairro || 'Não informado').trim() || 'Não informado',
        a: Number(row.totalAfetados) || 0,
        d: Number((Number(row.duracaoOcorrencia) || 0).toFixed(2)),
        dt: String(row.dataHora || '').trim(),
        c: String(row.causa || 'Não informada').trim() || 'Não informada',
        st: String(row.status || 'Em análise').trim() || 'Em análise'
      };
      if (pr) item.pr = pr;
      if (isScheduledType(tp)) item.tp = tp;
      if (chi > 0) item.chi = chi;
      return item;
    }),
    hasNext: Boolean(payload?.meta?.hasNext)
  };
}

const WORKER_ORIGIN = 'https://enel-rj-monitor.ryanmarinho.workers.dev';
const GH_DATA_BASE = 'https://raw.githubusercontent.com/ryanmarinho/enel-rj-monitor/data';
const LEGACY_MUN_HISTORY_CUTOFF = '2027-01-03T00:00:00.000Z';

// Isolate-level warm cache for zero-downtime Edge fallback (also deduplicates concurrent scrapes)
const MEM = {
  latest: null,        // { snapshot, json, collectedAt, enelLastUpdate }
  occ: null,           // { payload, json, collectedAt, enelLastUpdate }
  health: null,        // health_meta object
  inmet: null,         // { data, fetchedAtMs }
  ons: null,           // { data, fetchedAtMs }
  livePoints: [],      // rolling live points { t, u, ci, oc, eq, m } while D1 is unavailable
  ghHistory24h: null,  // { points, fetchedAtMs }
  ghHistoryDaily: null,// { days, fetchedAtMs }
  d1BlockedUntil: 0    // 60s backoff after D1 quota error so we auto-recover immediately after 00:00 UTC
};
let inflightCollect = null;

function isD1QuotaError(err) {
  const msg = String(err?.message || err || '');
  return /exceeded|free tier|daily|blocked|quota|7500|limit|D1_ERROR/i.test(msg);
}

function noteD1Error(err) {
  if (isD1QuotaError(err)) {
    MEM.d1BlockedUntil = Date.now() + 60 * 1000;
    return true;
  }
  return false;
}

function isD1BlockedNow() {
  return Date.now() < MEM.d1BlockedUntil;
}

function nextUtcMidnightIso() {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0)).toISOString();
}

function buildHealthPayload(hm, edgeFallback = false) {
  const lastMs = hm?.lastCheckedAt
    ? Date.parse(hm.lastCheckedAt)
    : (hm?.collectedAt ? Date.parse(hm.collectedAt) : 0);
  const nextPollInMs = lastMs > 0 ? Math.max(0, 5 * 60 * 1000 - (Date.now() - lastMs)) : 0;
  return {
    ok: true,
    service: 'enel-rj-monitor',
    mode: edgeFallback ? 'cloudflare-edge-fallback' : 'cloudflare-d1',
    d1Optimization: 'v6.5-daily-buckets-edge-resilient',
    d1QuotaFallback: edgeFallback,
    ...(edgeFallback ? { d1ResetUtc: nextUtcMidnightIso() } : {}),
    cron: '*/5 * * * *',
    collectedAt: hm?.lastCheckedAt || hm?.collectedAt || null,
    enelLastUpdate: hm?.enelLastUpdate || '',
    nextPollInMs,
    snapshotCount: Number(hm?.snapshotCount || 0)
  };
}

function buildCompactMunMap(municipalities) {
  const map = {};
  for (const m of municipalities) {
    if (m.clientesSemLuz > 0 || m.totalOcorrencias > 0) {
      map[m.municipio] = [m.clientesSemLuz, m.totalOcorrencias, m.equipesAtivas];
    }
  }
  return map;
}

function recordMemLivePoint(collectedAt, enelLastUpdate, ci, oc, eq, compactMuns) {
  const pt = { t: collectedAt, u: enelLastUpdate, ci, oc, eq, m: compactMuns };
  const last = MEM.livePoints[MEM.livePoints.length - 1];
  if (last && enelLastUpdate && last.u === enelLastUpdate) {
    MEM.livePoints[MEM.livePoints.length - 1] = pt;
  } else {
    MEM.livePoints.push(pt);
    if (MEM.livePoints.length > 48) MEM.livePoints.shift();
  }
}

async function putEdgeCacheJson(path, bodyStr, sMaxAgeSec, browserMaxAgeSec, etag = '') {
  try {
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    if (!cache) return;
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${browserMaxAgeSec}, s-maxage=${sMaxAgeSec}`,
      ...CORS_HEADERS
    };
    if (etag) headers.ETag = etag;
    await cache.put(
      new Request(`${WORKER_ORIGIN}${path}`, { method: 'GET' }),
      new Response(bodyStr, { status: 200, headers })
    );
  } catch {}
}

async function purgeEdgeCache(onlyHealth = false) {
  try {
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    if (!cache) return;
    const urls = onlyHealth
      ? [`${WORKER_ORIGIN}/api/health`]
      : [
          `${WORKER_ORIGIN}/api/health`,
          `${WORKER_ORIGIN}/api/latest`,
          `${WORKER_ORIGIN}/api/occurrences`,
          `${WORKER_ORIGIN}/api/history?range=24h&spark=1`,
          `${WORKER_ORIGIN}/api/analytics?days=7`
        ];
    await Promise.all(urls.map(u => cache.delete(new Request(u, { method: 'GET' })).catch(() => {})));
  } catch {}
}

async function loadDailyMunBuckets(env, sinceIso) {
  const startDay = sinceIso.slice(0, 10);
  const endDay = new Date().toISOString().slice(0, 10);
  const res = await env.DB.prepare(
    'SELECT key, value FROM kv_store WHERE key >= ? AND key <= ? ORDER BY key ASC'
  ).bind(`muns_day_${startDay}`, `muns_day_${endDay}`).all();
  const entries = [];
  for (const row of res?.results || []) {
    try {
      const arr = JSON.parse(row.value);
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        if (Array.isArray(item) && item[0] >= sinceIso) {
          entries.push({ t: item[0], u: item[1] || '', m: item[2] || {} });
        }
      }
    } catch {}
  }
  return { entries, earliestAt: entries.length > 0 ? entries[0].t : null };
}

function runCollectSingleFlight(env, reason = 'cron') {
  if (inflightCollect) return inflightCollect;
  inflightCollect = collectAndPersist(env, reason).finally(() => {
    inflightCollect = null;
  });
  return inflightCollect;
}

function compactBuckets(b) {
  const out = {};
  for (const k in b) {
    if (b[k] > 0) out[k] = b[k];
  }
  return out;
}

async function serveEdgeCached(request, ctx, sMaxAgeSec, browserMaxAgeSec, producer) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(request.url, { method: 'GET' });
  const reqEtag = request.headers.get('If-None-Match');

  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const hitEtag = hit.headers.get('ETag');
        if (reqEtag && hitEtag && reqEtag === hitEtag) {
          return new Response(null, {
            status: 304,
            headers: {
              ETag: hitEtag,
              'Cache-Control': `public, max-age=${browserMaxAgeSec}, s-maxage=${sMaxAgeSec}`,
              'X-Edge-Cache': 'HIT-304',
              ...CORS_HEADERS
            }
          });
        }
        const cloned = new Response(hit.body, hit);
        cloned.headers.set('X-Edge-Cache', 'HIT');
        return cloned;
      }
    } catch {}
  }

  const fresh = await producer();
  if (!fresh || fresh.status !== 200) return fresh;

  const resHeaders = new Headers(fresh.headers);
  resHeaders.set('Cache-Control', `public, max-age=${browserMaxAgeSec}, s-maxage=${sMaxAgeSec}`);
  for (const [k, v] of Object.entries(CORS_HEADERS)) resHeaders.set(k, v);
  const bodyBuf = await fresh.arrayBuffer();
  const toStore = new Response(bodyBuf, { status: 200, headers: resHeaders });

  if (cache && ctx?.waitUntil) {
    ctx.waitUntil(cache.put(cacheKey, toStore.clone()).catch(() => {}));
  }

  const freshEtag = resHeaders.get('ETag');
  if (reqEtag && freshEtag && reqEtag === freshEtag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: freshEtag,
        'Cache-Control': `public, max-age=${browserMaxAgeSec}, s-maxage=${sMaxAgeSec}`,
        'X-Edge-Cache': 'MISS-304',
        ...CORS_HEADERS
      }
    });
  }
  const outHeaders = new Headers(resHeaders);
  outHeaders.set('X-Edge-Cache', 'MISS');
  return new Response(bodyBuf, { status: 200, headers: outHeaders });
}

async function collectAndPersist(env, reason = 'cron') {
  const startedAt = Date.now();
  const collectedAt = new Date().toISOString();
  let d1Unavailable = isD1BlockedNow();

  // 1. Cheap probe first: Enel summary + 1-row health_meta from kv_store (gracefully skips D1 if quota blocked)
  const [summaryRes, healthMetaRow] = await Promise.all([
    fetchJsonDetailed(`${ENEL_SERVLET}?site=pt`, HEADERS_JSON, 12000),
    d1Unavailable
      ? Promise.resolve(null)
      : env.DB.prepare("SELECT value FROM kv_store WHERE key = 'health_meta'").first().catch(err => {
          if (noteD1Error(err)) d1Unavailable = true;
          return null;
        })
  ]);

  const healthMeta = healthMetaRow?.value ? JSON.parse(healthMetaRow.value) : MEM.health;
  const summaryPayload = summaryRes.ok ? summaryRes.data : null;
  const rawMunicipios = Array.isArray(summaryPayload?.data) ? summaryPayload.data : [];
  const meta = summaryPayload?.meta || {};
  if (!rawMunicipios.length) {
    const diag = { status: summaryRes.status, contentType: summaryRes.contentType || '', error: summaryRes.error || '', snippet: summaryRes.snippet || '' };
    console.error(JSON.stringify({ event: 'collect_failed', reason, ...diag }));
    throw new Error(`Enel RJ API indisponível (HTTP ${diag.status}${diag.error ? ': ' + diag.error : ''})`);
  }

  const curEnelUpdate = String(meta.lastUpdate || '');

  // ULTRA-LEAN FAST PATH (v6.5): Enel publishes every ~15 min. When bulletin is unchanged:
  // - If D1 is healthy: touch ONLY tiny 200B health_meta (2 rows_written, 0 snapshot rewrite, keep Edge Cache HOT!).
  // - If D1 is quota-blocked AND warm snapshot is already in MEM: update Edge Cache /api/health with 0 upstream calls!
  if (!d1Unavailable && curEnelUpdate && healthMeta?.v65Ready && healthMeta.enelLastUpdate === curEnelUpdate) {
    const updatedMeta = { ...healthMeta, lastCheckedAt: collectedAt };
    MEM.health = updatedMeta;
    let fastFallback = false;
    try {
      await env.DB.prepare(
        "INSERT INTO kv_store (key, value, updated_at) VALUES ('health_meta', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at"
      ).bind(JSON.stringify(updatedMeta), collectedAt).run();
    } catch (err) {
      if (noteD1Error(err)) { d1Unavailable = true; fastFallback = true; }
      else throw err;
    }
    await putEdgeCacheJson('/api/health', JSON.stringify(buildHealthPayload(updatedMeta, fastFallback)), 30, 15);
    console.log(JSON.stringify({
      event: 'collect_unchanged_fast',
      reason,
      enelLastUpdate: curEnelUpdate,
      edgeFallback: fastFallback,
      durationMs: Date.now() - startedAt
    }));
    return { ok: true, unchanged: true, edgeFallback: fastFallback, checkedAt: collectedAt, enelLastUpdate: curEnelUpdate };
  }

  if (d1Unavailable && curEnelUpdate && MEM.latest?.enelLastUpdate === curEnelUpdate && (Date.now() - Date.parse(MEM.latest.collectedAt)) < 10 * 60 * 1000) {
    const updatedMeta = { ...(MEM.health || {}), collectedAt: MEM.latest.collectedAt, lastCheckedAt: collectedAt, enelLastUpdate: curEnelUpdate };
    MEM.health = updatedMeta;
    await Promise.all([
      putEdgeCacheJson('/api/health', JSON.stringify(buildHealthPayload(updatedMeta, true)), 30, 15),
      putEdgeCacheJson('/api/latest', MEM.latest.json, 300, 30, `W/"${MEM.latest.collectedAt}"`),
      MEM.occ ? putEdgeCacheJson('/api/occurrences', MEM.occ.json, 300, 30, `W/"${MEM.occ.collectedAt}"`) : Promise.resolve()
    ]);
    console.log(JSON.stringify({
      event: 'collect_edge_unchanged',
      reason,
      enelLastUpdate: curEnelUpdate,
      durationMs: Date.now() - startedAt
    }));
    return { ok: true, unchanged: true, edgeFallback: true, checkedAt: collectedAt, enelLastUpdate: curEnelUpdate };
  }

  // 2. New Enel bulletin detected (or cold Edge fallback): load previous snapshot/occurrences (1 query each if D1 healthy)
  let prevSnapObj = MEM.latest?.snapshot || null;
  let prevOccObj = MEM.occ?.payload || null;
  if (!d1Unavailable) {
    const [prevSnapRow, prevOccRow] = await Promise.all([
      env.DB.prepare("SELECT value FROM kv_store WHERE key = 'latest_snapshot'").first().catch(err => {
        if (noteD1Error(err)) d1Unavailable = true;
        return null;
      }),
      env.DB.prepare("SELECT value FROM kv_store WHERE key = 'occurrences_latest'").first().catch(err => {
        if (noteD1Error(err)) d1Unavailable = true;
        return null;
      })
    ]);
    if (prevSnapRow?.value) { try { prevSnapObj = JSON.parse(prevSnapRow.value); } catch {} }
    if (prevOccRow?.value) { try { prevOccObj = JSON.parse(prevOccRow.value); } catch {} }
  }

  const [mapPageData, inmet, weatherByRegion, onsGrid] = await Promise.all([
    fetchMapPageData(),
    getOrFetchInmet(env, prevSnapObj),
    fetchRegionalWeather(),
    getOrFetchOns(env, prevSnapObj)
  ]);

  // 2. Fetch detailed occurrences for top 34 municipalities (stays safely under Free Plan 50 subrequests!)
  const activeSorted = rawMunicipios
    .filter(m => Number(m.totalItems) > 0)
    .sort((a, b) => (Number(b.clientesSemLuz) || 0) - (Number(a.clientesSemLuz) || 0) || (Number(b.totalItems) || 0) - (Number(a.totalItems) || 0));

  const MAX_DETAIL_REQS = 34;
  const targets = activeSorted.slice(0, MAX_DETAIL_REQS);
  const occurrencesByMun = new Map();
  const allOccurrences = [];
  let detailReqs = 0;

  // Run in batches of 6
  for (let i = 0; i < targets.length; i += 6) {
    const batch = targets.slice(i, i + 6);
    const resList = await Promise.all(batch.map(async m => {
      detailReqs++;
      const p1 = await fetchMunicipioOccPage(m.municipio, 1);
      return { municipio: m.municipio, rows: p1.rows, hasNext: p1.hasNext };
    }));
    for (const r of resList) {
      occurrencesByMun.set(normalizeName(r.municipio), r.rows);
      for (const item of r.rows) allOccurrences.push(item);
    }
  }

  // Use up to 4 remaining subrequests for page 2 of any huge city (>100 open occurrences)
  const needsPage2 = targets.filter(m => Number(m.totalItems) > 100).slice(0, 4);
  if (needsPage2.length) {
    const p2List = await Promise.all(needsPage2.map(async m => {
      detailReqs++;
      const p2 = await fetchMunicipioOccPage(m.municipio, 2);
      return { municipio: m.municipio, rows: p2.rows };
    }));
    for (const r of p2List) {
      const k = normalizeName(r.municipio);
      const existing = occurrencesByMun.get(k) || [];
      occurrencesByMun.set(k, existing.concat(r.rows));
      for (const item of r.rows) allOccurrences.push(item);
    }
  }

  const refNowMs = parseBrDateTimeMs(meta.lastUpdate) || Date.now();
  const globalBuckets = emptyBuckets();
  const causesMap = new Map();
  const statusMap = new Map();
  let totalClientesAtivos = 0, totalClientesSemLuz = 0, totalOcorrencias = 0;
  let totalEmergenciais = 0, totalProgramadas = 0, totalEquipesAtivasMun = 0;
  let globalChi = 0, globalDurSum = 0, globalDurCount = 0, globalMaxDur = 0;
  let longestOccurrence = null;
  let criticas6hCount = 0, criticas6hClients = 0, criticas24hCount = 0, criticas24hClients = 0;
  let previsaoCom = 0, previsaoSem = 0, previsaoAtrasadas = 0, previsaoAtrasadasClients = 0;
  let previsaoProx1h = 0, previsaoProx3h = 0, previsaoProx6h = 0, previsaoMais6h = 0;

  const pipeline = {
    preparacao: { occ: 0, clients: 0 },
    deslocamento: { occ: 0, clients: 0 },
    execucao: { occ: 0, clients: 0 },
    outros: { occ: 0, clients: 0 }
  };

  const regionAggMap = new Map();
  for (const reg of RJ_REGIONS) {
    regionAggMap.set(reg.id, {
      id: reg.id, name: reg.name, refCity: reg.refCity,
      municipiosTotal: 0, municipiosComOcorrencia: 0,
      clientesTotais: 0, clientesSemLuz: 0, totalOcorrencias: 0,
      emergenciais: 0, programadas: 0, equipesAtivas: 0,
      chiTotal: 0, criticas6h: 0, atrasadas: 0, topCity: '', topCitySemLuz: 0
    });
  }

  const regioesByMunNorm = new Map();
  const regioesRaw = Array.isArray(mapPageData?.Regioes) ? mapPageData.Regioes : [];
  for (const r of regioesRaw) {
    const k = normalizeName(r.municipio);
    if (!regioesByMunNorm.has(k)) regioesByMunNorm.set(k, []);
    const total = (Number(r.semLuz1h) || 0) + (Number(r.semLuz3h) || 0) + (Number(r.semLuz6h) || 0) +
      (Number(r.semLuz12h) || 0) + (Number(r.semLuz24h) || 0) + (Number(r.semLuz48h) || 0);
    regioesByMunNorm.get(k).push({
      idRegiao: String(r.idRegiao || ''), idMunicipio: String(r.idMunicipio || ''),
      municipio: String(r.municipio || ''), bairro: String(r.nomeRegiao || '').trim(),
      semLuz1h: Number(r.semLuz1h) || 0, semLuz3h: Number(r.semLuz3h) || 0,
      semLuz6h: Number(r.semLuz6h) || 0, semLuz12h: Number(r.semLuz12h) || 0,
      semLuz24h: Number(r.semLuz24h) || 0, semLuz48h: Number(r.semLuz48h) || 0, total
    });
  }

  const mapIbgeByNorm = new Map();
  if (Array.isArray(mapPageData?.MapaClientes)) {
    for (const mc of mapPageData.MapaClientes) {
      mapIbgeByNorm.set(normalizeName(mc.NomeMunicipio), String(mc.IdMunicipio || ''));
    }
  }

  const municipalities = [];
  const bairrosIndex = [];

  for (const raw of rawMunicipios) {
    const name = String(raw.municipio || '').trim();
    const norm = normalizeName(name);
    const geo = GEO_CITY_META[norm] || ['', null];
    const idMunicipio = mapIbgeByNorm.get(norm) || geo[0] || '';
    const center = geo[1] || null;
    const regionDef = getRegion(name);
    const regAgg = regionAggMap.get(regionDef.id);

    const clientesTotais = Number(raw.clientesTotais) || 0;
    const clientesSemLuz = Number(raw.clientesSemLuz) || 0;
    const totalItems = Number(raw.totalItems) || 0;
    const equipesAtivas = Number(raw.qtdEquipeEmAtividade) || 0;
    const equipesTotal = Number(raw.qtdEquipeTotal) || 0;
    const pct = clientesTotais > 0 ? Number(((clientesSemLuz / clientesTotais) * 100).toFixed(2)) : 0;

    const munOccs = occurrencesByMun.get(norm) || [];
    const munBuckets = emptyBuckets();
    let munEmerg = 0, munProg = 0, munChi = 0, munDurSum = 0, munMaxDur = 0;
    let munCrit6h = 0, munCrit24h = 0, munComPrev = 0, munAtrasadas = 0;
    const munPipe = { preparacao: 0, deslocamento: 0, execucao: 0, outros: 0 };
    const bairroAgg = new Map();

    for (const occ of munOccs) {
      const bKey = bucketForHours(occ.d);
      munBuckets[bKey] += occ.a;
      globalBuckets[bKey] += occ.a;
      const scheduled = isScheduledType(occ.tp);
      if (scheduled) munProg++; else munEmerg++;
      munChi += (occ.chi || 0); globalChi += (occ.chi || 0);
      munDurSum += occ.d; globalDurSum += occ.d; globalDurCount++;
      if (occ.d > munMaxDur) munMaxDur = occ.d;
      if (occ.d > globalMaxDur) {
        globalMaxDur = occ.d;
        longestOccurrence = { n: occ.n, m: occ.m, b: occ.b, d: occ.d, a: occ.a, st: occ.st };
      }
      if (occ.d >= 6) { munCrit6h++; criticas6hCount++; criticas6hClients += occ.a; }
      if (occ.d >= 24) { munCrit24h++; criticas24hCount++; criticas24hClients += occ.a; }

      const prMs = parseBrDateTimeMs(occ.pr);
      if (prMs) {
        munComPrev++; previsaoCom++;
        const diffH = (prMs - refNowMs) / 3600000;
        if (diffH < -0.08) { occ.ov = 1; munAtrasadas++; previsaoAtrasadas++; previsaoAtrasadasClients += occ.a; }
        else if (diffH <= 1) previsaoProx1h++;
        else if (diffH <= 3) previsaoProx3h++;
        else if (diffH <= 6) previsaoProx6h++;
        else previsaoMais6h++;
      } else {
        previsaoSem++;
      }

      const stNorm = normalizeName(occ.st);
      if (stNorm.includes('execu')) { pipeline.execucao.occ++; pipeline.execucao.clients += occ.a; munPipe.execucao++; }
      else if (stNorm.includes('desloc')) { pipeline.deslocamento.occ++; pipeline.deslocamento.clients += occ.a; munPipe.deslocamento++; }
      else if (stNorm.includes('prepara')) { pipeline.preparacao.occ++; pipeline.preparacao.clients += occ.a; munPipe.preparacao++; }
      else { pipeline.outros.occ++; pipeline.outros.clients += occ.a; munPipe.outros++; }

      const cEntry = causesMap.get(occ.c) || { causa: occ.c, ocorrencias: 0, afetados: 0 };
      cEntry.ocorrencias++; cEntry.afetados += occ.a; causesMap.set(occ.c, cEntry);

      const sEntry = statusMap.get(occ.st) || { status: occ.st, ocorrencias: 0, afetados: 0 };
      sEntry.ocorrencias++; sEntry.afetados += occ.a; statusMap.set(occ.st, sEntry);

      const bNorm = normalizeName(occ.b);
      if (!bairroAgg.has(bNorm)) {
        bairroAgg.set(bNorm, {
          municipio: name, idMunicipio, regionId: regionDef.id, bairro: occ.b,
          afetados: 0, ocorrencias: 0, emergenciais: 0, programadas: 0,
          maxDuracao: 0, chi: 0, atrasadas: 0, previsao: '', buckets: emptyBuckets()
        });
      }
      const ba = bairroAgg.get(bNorm);
      ba.afetados += occ.a; ba.ocorrencias++;
      ba.chi = Number((ba.chi + (occ.chi || 0)).toFixed(1));
      if (occ.ov) ba.atrasadas++;
      if (scheduled) ba.programadas++; else ba.emergenciais++;
      if (occ.d > ba.maxDuracao) ba.maxDuracao = occ.d;
      if (occ.pr && (!ba.previsao || occ.pr < ba.previsao)) ba.previsao = occ.pr;
      ba.buckets[bKey] += occ.a;
    }

    if (munOccs.length === 0 && totalItems > 0) munEmerg = totalItems;

    totalClientesAtivos += clientesTotais;
    totalClientesSemLuz += clientesSemLuz;
    totalOcorrencias += totalItems;
    totalEmergenciais += munEmerg;
    totalProgramadas += munProg;
    totalEquipesAtivasMun += equipesAtivas;

    const munRegioes = regioesByMunNorm.get(norm) || [];
    for (const reg of munRegioes) {
      const bNorm = normalizeName(reg.bairro);
      if (bairroAgg.has(bNorm)) {
        bairroAgg.get(bNorm).idRegiao = reg.idRegiao;
      } else if (reg.total > 0) {
        bairroAgg.set(bNorm, {
          municipio: name, idMunicipio: idMunicipio || reg.idMunicipio,
          regionId: regionDef.id, idRegiao: reg.idRegiao, bairro: reg.bairro,
          afetados: reg.total, ocorrencias: 0, emergenciais: 0, programadas: 0,
          maxDuracao: reg.semLuz48h > 0 ? 48 : reg.semLuz24h > 0 ? 24 : reg.semLuz12h > 0 ? 12 : reg.semLuz6h > 0 ? 6 : reg.semLuz3h > 0 ? 3 : 1,
          chi: 0, atrasadas: 0, previsao: '',
          buckets: { lt1h: reg.semLuz1h, h1_3: reg.semLuz3h, h3_6: reg.semLuz6h, h6_12: reg.semLuz12h, h12_24: reg.semLuz24h, h24_48: reg.semLuz48h, gt48h: 0 }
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
    if (clientesSemLuz > regAgg.topCitySemLuz) { regAgg.topCitySemLuz = clientesSemLuz; regAgg.topCity = name; }

    municipalities.push({
      idMunicipio, municipio: name, regionId: regionDef.id, regionName: regionDef.name,
      clientesTotais, clientesSemLuz, pctInterrompidos: pct,
      totalOcorrencias: totalItems, emergenciais: munEmerg, programadas: munProg,
      equipesAtivas, equipesTotal, clientesPorEquipe,
      healthScore: munHealth.score, healthLevel: munHealth.level,
      chiTotal: Number(munChi.toFixed(1)), avgDuracaoH: avgDurH, maxDuracaoH: Number(munMaxDur.toFixed(2)),
      criticas6h: munCrit6h, criticas24h: munCrit24h, comPrevisao: munComPrev, atrasadas: munAtrasadas,
      pipeline: munPipe, topBairro: munBairros[0]?.bairro || '', topBairroAfetados: munBairros[0]?.afetados || 0,
      bairrosAfetados: munBairros.length, buckets: munBuckets, center
    });
  }

  municipalities.sort((a, b) => b.clientesSemLuz - a.clientesSemLuz || a.municipio.localeCompare(b.municipio, 'pt-BR'));
  bairrosIndex.sort((a, b) => b.afetados - a.afetados || b.ocorrencias - a.ocorrencias);
  allOccurrences.sort((a, b) => b.a - a.a || b.d - a.d);

  const biggestOutages = allOccurrences.slice(0, 5);
  const longestOutages = allOccurrences.slice().sort((a, b) => b.d - a.d || b.a - a.a).slice(0, 5);

  const hasRjInmet = (inmet.rjAlerts || []).length > 0;
  const regions = Array.from(regionAggMap.values()).map(r => {
    const w = weatherByRegion.get(r.id) || null;
    const pct = r.clientesTotais > 0 ? Number(((r.clientesSemLuz / r.clientesTotais) * 100).toFixed(2)) : 0;
    const risk = w ? computeWeatherRisk(w.rainMm, w.gustKmh, w.weatherCode, w.maxRainProb6h, w.maxGust6h, hasRjInmet, w.maxCape12h, w.apparentTempC) : 'baixo';
    return {
      ...r, pctInterrompidos: pct,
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

  // Occurrence-level live diff (NOVO / PIOROU tags + new vs resolved counts across Enel bulletins)
  let newOccCount = 0;
  let resolvedOccCount = 0;
  try {
    if (prevOccObj) {
      const prevItems = Array.isArray(prevOccObj?.items) ? prevOccObj.items : [];
      if (prevOccObj?.enelLastUpdate && prevOccObj.enelLastUpdate === curEnelUpdate) {
        // Same Enel bulletin: preserve previous nw/up flags & counts
        const prevFlags = new Map(prevItems.map(i => [i.n, i]));
        for (const item of allOccurrences) {
          const pf = prevFlags.get(item.n);
          if (pf?.nw) { item.nw = 1; newOccCount++; }
          if (pf?.up) item.up = pf.up;
        }
        resolvedOccCount = Number(prevOccObj.resolvedOccCount) || 0;
      } else if (prevItems.length > 0) {
        const prevMap = new Map(prevItems.map(i => [i.n, i.a]));
        const curIds = new Set();
        for (const item of allOccurrences) {
          curIds.add(item.n);
          if (!prevMap.has(item.n)) {
            item.nw = 1;
            newOccCount++;
          } else {
            const deltaA = item.a - (prevMap.get(item.n) || 0);
            if (deltaA >= 5) item.up = deltaA;
          }
        }
        for (const id of prevMap.keys()) {
          if (!curIds.has(id)) resolvedOccCount++;
        }
      }
    }
  } catch {}

  // Compute live trends vs previous DISTINCT Enel bulletin (uses prevSnapObj with 0 municipality_history queries!)
  const trends = await computeD1Trends(env, collectedAt, curEnelUpdate, totalClientesSemLuz, totalOcorrencias, municipalities, prevSnapObj, d1Unavailable);
  trends.newOccCount = newOccCount;
  trends.resolvedOccCount = resolvedOccCount;

  const snapshot = {
    meta: {
      source: 'Enel RJ + ONS + INMET + Open-Meteo (Cloudflare Edge 24/7)',
      collectedAt,
      enelLastUpdate: curEnelUpdate,
      enelMapUpdate: String(mapPageData?.Operacao?.DataDaAtualizacao || ''),
      estagioOperacao: Number(meta.estagioOperacao ?? mapPageData?.Operacao?.EstagioOperacao ?? 0),
      totalMunicipios: municipalities.length,
      municipiosComOcorrencia: municipalities.filter(m => m.totalOcorrencias > 0 || m.clientesSemLuz > 0).length,
      detailRequests: detailReqs,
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
        comPrevisao: previsaoCom, semPrevisao: previsaoSem,
        pctComPrevisao: globalDurCount > 0 ? Number(((previsaoCom / globalDurCount) * 100).toFixed(1)) : 0,
        atrasadas: previsaoAtrasadas, atrasadasClientes: previsaoAtrasadasClients,
        prox1h: previsaoProx1h, prox3h: previsaoProx3h, prox6h: previsaoProx6h, mais6h: previsaoMais6h
      },
      pipeline,
      buckets: globalBuckets
    },
    trends,
    onsGrid,
    weatherAlerts: inmet,
    highlights: { biggestOutages, longestOutages },
    regions,
    causes: Array.from(causesMap.values()).sort((a, b) => b.afetados - a.afetados),
    statuses: Array.from(statusMap.values()).sort((a, b) => b.ocorrencias - a.ocorrencias),
    municipalities,
    bairros: bairrosIndex.map(b => {
      const entry = {
        municipio: b.municipio,
        bairro: b.bairro,
        afetados: b.afetados,
        ocorrencias: b.ocorrencias,
        emergenciais: b.emergenciais,
        buckets: compactBuckets(b.buckets)
      };
      if (b.programadas > 0) entry.programadas = b.programadas;
      if (b.previsao) entry.previsao = b.previsao;
      return entry;
    }),
    regioesGeo: regioesRaw
      .map(r => {
        const t = (Number(r.semLuz1h) || 0) + (Number(r.semLuz3h) || 0) + (Number(r.semLuz6h) || 0) +
          (Number(r.semLuz12h) || 0) + (Number(r.semLuz24h) || 0) + (Number(r.semLuz48h) || 0);
        return t > 0 ? { id: String(r.idRegiao || ''), m: String(r.idMunicipio || ''), t } : null;
      })
      .filter(Boolean)
  };

  const occPayload = {
    collectedAt,
    enelLastUpdate: snapshot.meta.enelLastUpdate,
    newOccCount,
    resolvedOccCount,
    total: allOccurrences.length,
    items: allOccurrences
  };

  const snapJson = JSON.stringify(snapshot);
  const occJson = JSON.stringify(occPayload);
  const compactMuns = buildCompactMunMap(municipalities);

  // Always update isolate memory + live history ring immediately (zero-downtime even if D1 is blocked!)
  MEM.latest = { snapshot, json: snapJson, collectedAt, enelLastUpdate: snapshot.meta.enelLastUpdate };
  MEM.occ = { payload: occPayload, json: occJson, collectedAt, enelLastUpdate: snapshot.meta.enelLastUpdate };
  recordMemLivePoint(collectedAt, snapshot.meta.enelLastUpdate, totalClientesSemLuz, totalOcorrencias, equipesGlobal, compactMuns);

  let insertedNewSnap = false;
  let hist24Json = '';
  let analytics7dJson = '';
  let newHealthMeta = {
    collectedAt,
    lastCheckedAt: collectedAt,
    enelLastUpdate: snapshot.meta.enelLastUpdate,
    snapshotCount: Number(healthMeta?.snapshotCount || 0),
    lastPruneDay: healthMeta?.lastPruneDay || '',
    lastRelAt: Number(healthMeta?.lastRelAt || 0),
    v65Ready: true
  };

  if (!d1Unavailable) {
    try {
      // Check if bulletin is genuinely new (1 index lookup)
      const isDuplicateBulletin = Boolean(
        curEnelUpdate && (
          healthMeta?.enelLastUpdate === curEnelUpdate ||
          (await env.DB.prepare('SELECT id FROM snapshots WHERE enel_last_update = ? LIMIT 1').bind(curEnelUpdate).first())
        )
      );

      const batchStmts = [
        env.DB.prepare(
          "INSERT INTO kv_store (key, value, updated_at) VALUES ('latest_snapshot', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at"
        ).bind(snapJson, collectedAt),
        env.DB.prepare(
          "INSERT INTO kv_store (key, value, updated_at) VALUES ('occurrences_latest', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at"
        ).bind(occJson, collectedAt)
      ];

      // ULTRA-LOW-WRITE v6.5: Instead of 50+ multi-indexed rows in municipality_history (~208 rows_written),
      // append into ONE compact daily kv_store row `muns_day_YYYY-MM-DD` (ONLY 2 rows_written — 104x fewer writes!!).
      const todayUtc = collectedAt.slice(0, 10);
      if (!isDuplicateBulletin) {
        batchStmts.push(
          env.DB.prepare(`
            INSERT INTO snapshots (
              collected_at, enel_last_update, estagio_operacao, equipes,
              clientes_ativos, clientes_interrompidos, pct_interrompidos,
              total_ocorrencias, emergenciais, programadas
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).bind(
            collectedAt, snapshot.meta.enelLastUpdate, snapshot.meta.estagioOperacao,
            equipesGlobal, totalClientesAtivos, totalClientesSemLuz, pctGlobal,
            totalOcorrencias, totalEmergenciais, totalProgramadas
          )
        );
        insertedNewSnap = true;

        const dayKey = `muns_day_${todayUtc}`;
        const existingDayRow = await env.DB.prepare('SELECT value FROM kv_store WHERE key = ?').bind(dayKey).first();
        let dayArr = [];
        if (existingDayRow?.value) {
          try {
            const parsed = JSON.parse(existingDayRow.value);
            if (Array.isArray(parsed)) dayArr = parsed;
          } catch {}
        }
        const entry = [collectedAt, snapshot.meta.enelLastUpdate, compactMuns];
        if (dayArr.length > 0 && snapshot.meta.enelLastUpdate && dayArr[dayArr.length - 1][1] === snapshot.meta.enelLastUpdate) {
          dayArr[dayArr.length - 1] = entry;
        } else {
          dayArr.push(entry);
          if (dayArr.length > 200) dayArr = dayArr.slice(-200);
        }
        batchStmts.push(
          env.DB.prepare(
            'INSERT INTO kv_store (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at'
          ).bind(dayKey, JSON.stringify(dayArr), collectedAt)
        );
      }

      // Prune data older than 90 days ONLY ONCE PER DAY (only snapshots + 1 old muns_day_* key; never mass-delete legacy municipality_history!)
      let lastPruneDay = healthMeta?.lastPruneDay || '';
      if (lastPruneDay !== todayUtc) {
        const cutoff90d = new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString();
        const cutoffDayKey = `muns_day_${cutoff90d.slice(0, 10)}`;
        batchStmts.push(env.DB.prepare('DELETE FROM snapshots WHERE collected_at < ?').bind(cutoff90d));
        batchStmts.push(env.DB.prepare("DELETE FROM kv_store WHERE key >= 'muns_day_' AND key < ?").bind(cutoffDayKey));
        lastPruneDay = todayUtc;
      }

      await env.DB.batch(batchStmts);

      // Precompute hot read payloads into kv_store so user GETs read 1 single row (or 0 on Edge Cache!)
      const prevSnapCount = Number(healthMeta?.snapshotCount || 0);
      let snapshotCount = prevSnapCount > 0 ? prevSnapCount + (insertedNewSnap ? 1 : 0) : 0;
      if (!snapshotCount) {
        const cntRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM snapshots').first();
        snapshotCount = Number(cntRow?.cnt || 0);
      }

      let lastRelAt = Number(healthMeta?.lastRelAt || 0);
      const refreshReliability = !lastRelAt || (Date.now() - lastRelAt) >= 3 * 3600 * 1000;

      const [hist24, analytics7d] = await Promise.all([
        queryD1History(env, '24h', '', true),
        queryD1Analytics(env, 7, '', refreshReliability)
      ]);
      if (refreshReliability) lastRelAt = Date.now();

      hist24Json = JSON.stringify(hist24);
      analytics7dJson = JSON.stringify(analytics7d);
      newHealthMeta = {
        collectedAt,
        lastCheckedAt: collectedAt,
        enelLastUpdate: snapshot.meta.enelLastUpdate,
        snapshotCount,
        lastPruneDay,
        lastRelAt,
        v65Ready: true
      };

      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO kv_store (key, value, updated_at) VALUES ('health_meta', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at"
        ).bind(JSON.stringify(newHealthMeta), collectedAt),
        env.DB.prepare(
          "INSERT INTO kv_store (key, value, updated_at) VALUES ('history_24h_spark', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at"
        ).bind(hist24Json, collectedAt),
        env.DB.prepare(
          "INSERT INTO kv_store (key, value, updated_at) VALUES ('analytics_global_7d', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at"
        ).bind(analytics7dJson, collectedAt)
      ]);
    } catch (err) {
      if (noteD1Error(err)) {
        d1Unavailable = true;
        console.warn(JSON.stringify({ event: 'd1_quota_fallback_activated', reason, error: err.message }));
      } else {
        throw err;
      }
    }
  }

  MEM.health = newHealthMeta;
  const etag = `W/"${collectedAt}"`;

  // Seed Edge Cache directly so visitors immediately get 3ms HITs (and 100% live data even if D1 is quota-blocked!)
  const seedTasks = [
    putEdgeCacheJson('/api/latest', snapJson, 300, 30, etag),
    putEdgeCacheJson('/api/occurrences', occJson, 300, 30, etag),
    putEdgeCacheJson('/api/health', JSON.stringify(buildHealthPayload(newHealthMeta, d1Unavailable)), 30, 15)
  ];
  if (hist24Json) seedTasks.push(putEdgeCacheJson('/api/history?range=24h&spark=1', hist24Json, 300, 45));
  if (analytics7dJson) seedTasks.push(putEdgeCacheJson('/api/analytics?days=7', analytics7dJson, 300, 60));
  await Promise.all(seedTasks);

  console.log(JSON.stringify({
    event: d1Unavailable ? 'collect_edge_fallback' : 'collect_ok',
    reason,
    enelLastUpdate: snapshot.meta.enelLastUpdate,
    insertedNewSnap,
    edgeFallback: d1Unavailable,
    semLuz: totalClientesSemLuz,
    ocorrencias: totalOcorrencias,
    equipes: equipesGlobal,
    detailReqs,
    durationMs: Date.now() - startedAt
  }));

  return {
    ok: true,
    edgeFallback: d1Unavailable,
    checkedAt: collectedAt,
    enelLastUpdate: snapshot.meta.enelLastUpdate,
    snapshot
  };
}

async function computeD1Trends(env, collectedAt, curEnelUpdate, curClients, curOcc, municipalities, prevSnapObj = null, d1Unavailable = false) {
  const empty = {
    prevPointAt: null, prevEnelUpdate: '', deltaClientsPrev: 0, deltaOccPrev: 0,
    deltaClients1h: null, deltaOcc1h: null, velocityPerHour: null, etaHours: null,
    newOccCount: 0, resolvedOccCount: 0, munDeltaPrev: {}, worsening: [], improving: []
  };
  try {
    // Fast path 1: same bulletin as prevSnapObj -> reuse its trends directly (0 D1 reads!)
    if (prevSnapObj?.meta?.enelLastUpdate && prevSnapObj.meta.enelLastUpdate === curEnelUpdate && prevSnapObj.trends?.prevPointAt) {
      return { ...prevSnapObj.trends };
    }

    let prev = null;
    let prevMap = new Map();

    // Fast path 2: prevSnapObj is a DIFFERENT Enel bulletin -> use its municipalities directly (0 municipality_history reads!)
    if (prevSnapObj?.meta?.enelLastUpdate && prevSnapObj.meta.enelLastUpdate !== curEnelUpdate && Array.isArray(prevSnapObj.municipalities)) {
      prev = {
        collected_at: prevSnapObj.meta.collectedAt,
        enel_last_update: prevSnapObj.meta.enelLastUpdate,
        clientes_interrompidos: Number(prevSnapObj.summary?.clientesInterrompidos || 0),
        total_ocorrencias: Number(prevSnapObj.summary?.totalOcorrencias || 0)
      };
      for (const pm of prevSnapObj.municipalities) {
        prevMap.set(pm.municipio, Number(pm.clientesSemLuz || 0));
      }
    } else if (!d1Unavailable) {
      prev = curEnelUpdate
        ? await env.DB.prepare('SELECT id, collected_at, enel_last_update, clientes_interrompidos, total_ocorrencias FROM snapshots WHERE enel_last_update != ? ORDER BY id DESC LIMIT 1').bind(curEnelUpdate).first()
        : null;
      if (!prev) {
        prev = await env.DB.prepare('SELECT id, collected_at, enel_last_update, clientes_interrompidos, total_ocorrencias FROM snapshots ORDER BY id DESC LIMIT 1').first();
      }
      if (!prev) return empty;
      // Try daily bucket first (1 row read), fallback to legacy municipality_history only if pre-cutoff
      const dayKey = `muns_day_${String(prev.collected_at || '').slice(0, 10)}`;
      const dayRow = await env.DB.prepare('SELECT value FROM kv_store WHERE key = ?').bind(dayKey).first().catch(() => null);
      let foundInBucket = false;
      if (dayRow?.value) {
        try {
          const arr = JSON.parse(dayRow.value);
          const match = Array.isArray(arr) ? arr.slice().reverse().find(e => e[1] === prev.enel_last_update || e[0] === prev.collected_at) : null;
          if (match?.[2]) {
            for (const [k, v] of Object.entries(match[2])) prevMap.set(k, Number(v?.[0] || 0));
            foundInBucket = true;
          }
        } catch {}
      }
      if (!foundInBucket && prev.id) {
        const prevMunsRes = await env.DB.prepare('SELECT municipio, clientes_sem_luz FROM municipality_history WHERE snapshot_id = ?').bind(prev.id).all();
        for (const r of prevMunsRes?.results || []) prevMap.set(r.municipio, r.clientes_sem_luz);
      }
    }

    if (!prev) return empty;

    const cutoff1h = new Date(Date.parse(collectedAt) - 55 * 60 * 1000).toISOString();
    let ref1h = null;
    if (!d1Unavailable) {
      ref1h = await env.DB.prepare(
        'SELECT collected_at, clientes_interrompidos, total_ocorrencias FROM snapshots WHERE collected_at <= ? ORDER BY collected_at DESC LIMIT 1'
      ).bind(cutoff1h).first().catch(() => null);
    } else if (MEM.livePoints.length > 0) {
      const m1h = MEM.livePoints.slice().reverse().find(p => p.t <= cutoff1h);
      if (m1h) ref1h = { collected_at: m1h.t, clientes_interrompidos: m1h.ci, total_ocorrencias: m1h.oc };
    }

    const munDeltaPrev = {};
    const worsening = [];
    const improving = [];
    for (const m of municipalities) {
      const d = m.clientesSemLuz - (prevMap.get(m.municipio) || 0);
      if (d !== 0) {
        munDeltaPrev[m.municipio] = d;
        const item = { municipio: m.municipio, delta: d, current: m.clientesSemLuz, pct: m.pctInterrompidos };
        if (d > 0) worsening.push(item); else improving.push(item);
      }
    }
    worsening.sort((a, b) => b.delta - a.delta);
    improving.sort((a, b) => a.delta - b.delta);

    let velocityPerHour = null;
    if (ref1h) {
      const dtH = (Date.parse(collectedAt) - Date.parse(ref1h.collected_at)) / 3600000;
      if (dtH >= 0.25) velocityPerHour = Math.round((curClients - (ref1h.clientes_interrompidos || 0)) / dtH);
    } else {
      const dtH = (Date.parse(collectedAt) - Date.parse(prev.collected_at)) / 3600000;
      if (dtH >= 0.08) velocityPerHour = Math.round((curClients - (prev.clientes_interrompidos || 0)) / dtH);
    }

    // Smart ETA to reach normal baseline (~1,500 clients across 3.1M) when actively recovering
    let etaHours = null;
    if (velocityPerHour !== null && velocityPerHour <= -150 && curClients > 1500) {
      etaHours = Number(Math.min(48, Math.max(0.2, (curClients - 1500) / Math.abs(velocityPerHour))).toFixed(1));
    }

    return {
      prevPointAt: prev.collected_at,
      prevEnelUpdate: prev.enel_last_update || '',
      deltaClientsPrev: curClients - (prev.clientes_interrompidos || 0),
      deltaOccPrev: curOcc - (prev.total_ocorrencias || 0),
      deltaClients1h: ref1h ? curClients - (ref1h.clientes_interrompidos || 0) : null,
      deltaOcc1h: ref1h ? curOcc - (ref1h.total_ocorrencias || 0) : null,
      velocityPerHour,
      etaHours,
      newOccCount: 0,
      resolvedOccCount: 0,
      munDeltaPrev,
      worsening: worsening.slice(0, 6),
      improving: improving.slice(0, 6)
    };
  } catch {
    return empty;
  }
}

function jsonResponse(data, status = 200, cacheSeconds = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheSeconds > 0 ? `public, max-age=${cacheSeconds}` : 'no-store',
      ...CORS_HEADERS
    }
  });
}

async function queryD1History(env, range, municipio, includeSparkMap = false) {
  const rangeMsMap = { '6h': 6 * 3600e3, '24h': 24 * 3600e3, '48h': 48 * 3600e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3 };
  const since = new Date(Date.now() - (rangeMsMap[range] || rangeMsMap['24h'])).toISOString();

  if (municipio) {
    const norm = normalizeName(municipio);
    const buckets = await loadDailyMunBuckets(env, since);
    const rawPts = [];

    // Only read legacy municipality_history for dates before v6.5 daily buckets took over
    if (since < LEGACY_MUN_HISTORY_CUTOFF) {
      const legacyUpper = buckets.earliestAt && buckets.earliestAt < LEGACY_MUN_HISTORY_CUTOFF
        ? buckets.earliestAt
        : LEGACY_MUN_HISTORY_CUTOFF;
      const legacyRes = await env.DB.prepare(`
        SELECT collected_at AS t, clientes_sem_luz AS ci, total_ocorrencias AS oc, equipes_ativas AS eq
        FROM municipality_history WHERE municipio_norm = ? AND collected_at >= ? AND collected_at < ?
        ORDER BY collected_at ASC
      `).bind(norm, since, legacyUpper).all();
      for (const r of legacyRes.results || []) {
        rawPts.push({ t: r.t, ci: Number(r.ci || 0), oc: Number(r.oc || 0), eq: Number(r.eq || 0) });
      }
    }

    for (const e of buckets.entries) {
      let val = e.m[municipio];
      if (!val) {
        for (const [k, v] of Object.entries(e.m)) {
          if (normalizeName(k) === norm) { val = v; break; }
        }
      }
      if (val) {
        rawPts.push({ t: e.t, ci: Number(val[0] || 0), oc: Number(val[1] || 0), eq: Number(val[2] || 0) });
      }
    }

    rawPts.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));

    if (range === '7d' || range === '30d') {
      const byHour = new Map();
      for (const p of rawPts) {
        const hk = p.t.slice(0, 13) + ':00:00.000Z';
        const cur = byHour.get(hk);
        if (!cur) byHour.set(hk, { t: hk, ci: p.ci, oc: p.oc, eq: p.eq });
        else {
          if (p.ci > cur.ci) cur.ci = p.ci;
          if (p.oc > cur.oc) cur.oc = p.oc;
          if (p.eq > cur.eq) cur.eq = p.eq;
        }
      }
      return { range, municipio, resolution: 'hourly', points: Array.from(byHour.values()) };
    }
    return { range, municipio, resolution: '5min', points: rawPts };
  }

  if (range === '7d' || range === '30d') {
    const res = await env.DB.prepare(`
      SELECT substr(collected_at, 1, 13) || ':00:00.000Z' AS t,
             MAX(clientes_interrompidos) AS ci, MAX(total_ocorrencias) AS oc, MAX(equipes) AS eq
      FROM snapshots WHERE collected_at >= ?
      GROUP BY substr(collected_at, 1, 13) ORDER BY t ASC
    `).bind(since).all();
    return { range, municipio: null, resolution: 'hourly', points: res.results || [] };
  }

  const res = await env.DB.prepare(`
    SELECT id, collected_at AS t, enel_last_update AS u,
           clientes_interrompidos AS ci, total_ocorrencias AS oc, equipes AS eq
    FROM snapshots WHERE collected_at >= ? ORDER BY collected_at ASC
  `).bind(since).all();
  const points = res.results || [];

  // Sample up to 24 evenly-spaced snapshots across the FULL time window for true 24h Favorites sparklines
  if (includeSparkMap && points.length > 0) {
    const buckets = await loadDailyMunBuckets(env, since);
    const bucketByTime = new Map();
    const bucketByUpdate = new Map();
    for (const e of buckets.entries) {
      const compact = {};
      for (const [city, arr] of Object.entries(e.m)) compact[city] = [Number(arr?.[0] || 0)];
      bucketByTime.set(e.t, compact);
      if (e.u) bucketByUpdate.set(e.u, compact);
    }

    const sampleCount = Math.min(24, points.length);
    const sampledIndices = [];
    for (let i = 0; i < sampleCount; i++) {
      const idx = sampleCount === 1 ? points.length - 1 : Math.round((i * (points.length - 1)) / (sampleCount - 1));
      if (!sampledIndices.includes(idx)) sampledIndices.push(idx);
    }

    const missingLegacyIds = [];
    for (const idx of sampledIndices) {
      const p = points[idx];
      const m = bucketByTime.get(p.t) || (p.u ? bucketByUpdate.get(p.u) : null);
      if (m) p.m = m;
      else if (p.t < LEGACY_MUN_HISTORY_CUTOFF) missingLegacyIds.push(p.id);
    }

    if (missingLegacyIds.length > 0) {
      const ph = missingLegacyIds.map(() => '?').join(',');
      const mRes = await env.DB.prepare(
        `SELECT snapshot_id, municipio, clientes_sem_luz FROM municipality_history WHERE snapshot_id IN (${ph})`
      ).bind(...missingLegacyIds).all();
      const bySnap = new Map();
      for (const r of mRes.results || []) {
        if (!bySnap.has(r.snapshot_id)) bySnap.set(r.snapshot_id, {});
        bySnap.get(r.snapshot_id)[r.municipio] = [r.clientes_sem_luz];
      }
      for (const idx of sampledIndices) {
        const p = points[idx];
        if (!p.m && bySnap.has(p.id)) p.m = bySnap.get(p.id);
      }
    }
  }
  for (const p of points) delete p.id;

  return { range, municipio: null, resolution: '5min', points };
}

async function queryD1Analytics(env, days = 7, municipio = '', recomputeReliability = true) {
  const safeDays = Math.max(1, Math.min(90, Number(days) || 7));
  const since = new Date(Date.now() - safeDays * 86400e3).toISOString();
  const munNorm = municipio ? normalizeName(municipio) : '';

  // Reuse cached global cityReliability & bulletinFeed for per-city requests or when skipping 3h reliability scan!
  let cachedGlobal = null;
  if (munNorm || !recomputeReliability) {
    try {
      const row = await env.DB.prepare("SELECT value FROM kv_store WHERE key = 'analytics_global_7d'").first();
      if (row?.value) cachedGlobal = JSON.parse(row.value);
    } catch {}
  }

  const shouldQueryReliability = !munNorm && (recomputeReliability || !cachedGlobal?.cityReliability?.length);
  const shouldQueryBulletins = !munNorm || !cachedGlobal?.bulletinFeed?.length;
  const needBuckets = Boolean(munNorm || shouldQueryReliability);

  const buckets = needBuckets ? await loadDailyMunBuckets(env, since) : { entries: [], earliestAt: null };
  const needLegacyMuns = needBuckets && since < LEGACY_MUN_HISTORY_CUTOFF;
  const legacyUpper = buckets.earliestAt && buckets.earliestAt < LEGACY_MUN_HISTORY_CUTOFF
    ? buckets.earliestAt
    : LEGACY_MUN_HISTORY_CUTOFF;

  const [hourlyRes, legacyRelRes, bulletinsRes, metaRes, latestSnap] = await Promise.all([
    munNorm
      ? (needLegacyMuns
          ? env.DB.prepare(`
              SELECT CAST(strftime('%H', datetime(collected_at, '-3 hours')) AS INTEGER) AS hr,
                     SUM(clientes_sem_luz) AS sum_ci,
                     MAX(clientes_sem_luz) AS max_ci,
                     COUNT(*) AS samples
              FROM municipality_history
              WHERE municipio_norm = ? AND collected_at >= ? AND collected_at < ?
              GROUP BY hr ORDER BY hr ASC
            `).bind(munNorm, since, legacyUpper).all()
          : Promise.resolve({ results: [] }))
      : env.DB.prepare(`
          SELECT CAST(strftime('%H', datetime(collected_at, '-3 hours')) AS INTEGER) AS hr,
                 SUM(clientes_interrompidos) AS sum_ci,
                 MAX(clientes_interrompidos) AS max_ci,
                 COUNT(*) AS samples
          FROM snapshots
          WHERE collected_at >= ?
          GROUP BY hr ORDER BY hr ASC
        `).bind(since).all(),
    shouldQueryReliability && needLegacyMuns
      ? env.DB.prepare(`
          SELECT municipio,
                 SUM(clientes_sem_luz) AS sum_ci,
                 MAX(clientes_sem_luz) AS peak_ci,
                 SUM(CASE WHEN clientes_sem_luz >= 100 THEN 1 ELSE 0 END) AS crit_samples,
                 COUNT(*) AS samples
          FROM municipality_history
          WHERE collected_at >= ? AND collected_at < ?
          GROUP BY municipio
        `).bind(since, legacyUpper).all()
      : Promise.resolve(null),
    shouldQueryBulletins
      ? env.DB.prepare(`
          SELECT enel_last_update AS u,
                 collected_at AS t,
                 clientes_interrompidos AS ci,
                 total_ocorrencias AS oc,
                 equipes AS eq
          FROM snapshots
          WHERE enel_last_update != ''
          ORDER BY id DESC
          LIMIT 14
        `).all()
      : Promise.resolve(null),
    !munNorm || !cachedGlobal?.stats
      ? env.DB.prepare(`
          SELECT COUNT(*) AS cnt, MIN(collected_at) AS first_at, MAX(collected_at) AS last_at
          FROM snapshots WHERE collected_at >= ?
        `).bind(since).first()
      : Promise.resolve(null),
    munNorm
      ? Promise.resolve(null)
      : env.DB.prepare('SELECT clientes_interrompidos AS cur FROM snapshots ORDER BY id DESC LIMIT 1').first()
  ]);

  const byHr = new Map();
  for (const r of hourlyRes?.results || []) {
    byHr.set(Number(r.hr), {
      sumCi: Number(r.sum_ci || 0),
      maxCi: Number(r.max_ci || 0),
      samples: Number(r.samples || 0)
    });
  }

  let latestMunCur = Number(latestSnap?.cur || 0);
  if (munNorm) {
    let foundLatestBucket = false;
    for (const e of buckets.entries) {
      let val = e.m[municipio];
      if (!val) {
        for (const [k, v] of Object.entries(e.m)) {
          if (normalizeName(k) === munNorm) { val = v; break; }
        }
      }
      if (!val) continue;
      const ci = Number(val[0] || 0);
      latestMunCur = ci;
      foundLatestBucket = true;
      const hr = new Date(Date.parse(e.t) - 3 * 3600e3).getUTCHours();
      const slot = byHr.get(hr) || { sumCi: 0, maxCi: 0, samples: 0 };
      slot.sumCi += ci;
      if (ci > slot.maxCi) slot.maxCi = ci;
      slot.samples++;
      byHr.set(hr, slot);
    }
    if (!foundLatestBucket && needLegacyMuns) {
      const legLast = await env.DB.prepare(
        'SELECT clientes_sem_luz AS cur FROM municipality_history WHERE municipio_norm = ? ORDER BY collected_at DESC LIMIT 1'
      ).bind(munNorm).first().catch(() => null);
      latestMunCur = Number(legLast?.cur || 0);
    }
  }

  const hourlyProfile = [];
  let worstHour = null;
  let bestHour = null;
  for (let h = 0; h < 24; h++) {
    const slot = byHr.get(h);
    const samples = Number(slot?.samples || 0);
    const entry = {
      hour: h,
      label: `${String(h).padStart(2, '0')}h`,
      avgClients: samples > 0 ? Math.round(slot.sumCi / samples) : 0,
      maxClients: Number(slot?.maxCi || 0),
      samples
    };
    hourlyProfile.push(entry);
    if (entry.samples > 0) {
      if (!worstHour || entry.avgClients > worstHour.avgClients) worstHour = entry;
      if (!bestHour || entry.avgClients < bestHour.avgClients) bestHour = entry;
    }
  }

  const nowBrtHour = new Date(Date.now() - 3 * 3600e3).getUTCHours();
  const curHrSlot = hourlyProfile[nowBrtHour];
  const curVal = munNorm ? latestMunCur : Number(latestSnap?.cur || 0);
  let anomaly = null;
  if (curHrSlot && curHrSlot.samples >= 2 && curHrSlot.avgClients > 0) {
    const pct = Math.round(((curVal - curHrSlot.avgClients) / curHrSlot.avgClients) * 100);
    const ratio = Number((curVal / curHrSlot.avgClients).toFixed(2));
    const level = ratio >= 1.5 ? 'critico' : ratio >= 1.18 ? 'acima' : ratio <= 0.82 ? 'abaixo' : 'normal';
    anomaly = { hourLabel: curHrSlot.label, current: curVal, hourAvg: curHrSlot.avgClients, vsNormalPct: pct, ratio, level };
  }

  const statsObj = metaRes
    ? {
        totalSnapshots: Number(metaRes.cnt || 0),
        spanHours: metaRes.first_at && metaRes.last_at
          ? Number(((Date.parse(metaRes.last_at) - Date.parse(metaRes.first_at)) / 3600e3).toFixed(1))
          : 0,
        firstAt: metaRes.first_at || null,
        lastAt: metaRes.last_at || null
      }
    : (cachedGlobal?.stats || { totalSnapshots: 0, spanHours: 0, firstAt: null, lastAt: null });

  const totalSnapCount = Math.max(1, statsObj.totalSnapshots || 1);
  const hoursPerSample = statsObj.spanHours > 0 ? Math.min(1, Math.max(0.08, statsObj.spanHours / totalSnapCount)) : 0.25;

  let cityReliability = cachedGlobal?.cityReliability || [];
  if (shouldQueryReliability) {
    const aggMap = new Map();
    for (const r of legacyRelRes?.results || []) {
      aggMap.set(r.municipio, {
        municipio: r.municipio,
        sumCi: Number(r.sum_ci || 0),
        peakCi: Number(r.peak_ci || 0),
        critSamples: Number(r.crit_samples || 0),
        samples: Number(r.samples || 0)
      });
    }
    for (const e of buckets.entries) {
      for (const [city, val] of Object.entries(e.m)) {
        const ci = Number(val?.[0] || 0);
        const cur = aggMap.get(city) || { municipio: city, sumCi: 0, peakCi: 0, critSamples: 0, samples: 0 };
        cur.sumCi += ci;
        if (ci > cur.peakCi) cur.peakCi = ci;
        if (ci >= 100) cur.critSamples++;
        cur.samples++;
        aggMap.set(city, cur);
      }
    }
    cityReliability = Array.from(aggMap.values())
      .map(r => {
        const avgClients = r.samples > 0 ? Math.round(r.sumCi / r.samples) : 0;
        const hoursCrit = Number((r.critSamples * hoursPerSample).toFixed(1));
        const reliabilityPct = Number((100 - Math.min(100, (r.critSamples / totalSnapCount) * 100)).toFixed(1));
        return {
          municipio: r.municipio,
          avgClients,
          peakClients: r.peakCi,
          hoursCrit100: hoursCrit,
          reliabilityPct,
          samples: r.samples
        };
      })
      .sort((a, b) => b.avgClients - a.avgClients || b.peakClients - a.peakClients)
      .slice(0, 12);
  }

  let bulletinFeed = cachedGlobal?.bulletinFeed || [];
  if (bulletinsRes) {
    const rawBulletins = (bulletinsRes.results || []).slice().reverse();
    const built = [];
    for (let i = 0; i < rawBulletins.length; i++) {
      const b = rawBulletins[i];
      const prev = i > 0 ? rawBulletins[i - 1] : null;
      built.push({
        enelLastUpdate: b.u,
        collectedAt: b.t,
        clients: Number(b.ci || 0),
        occ: Number(b.oc || 0),
        crews: Number(b.eq || 0),
        deltaClients: prev ? Number(b.ci || 0) - Number(prev.ci || 0) : 0
      });
    }
    bulletinFeed = built.reverse().slice(0, 12);
  }

  return {
    days: safeDays,
    municipio: municipio || null,
    stats: statsObj,
    hourlyProfile,
    worstHour,
    bestHour,
    anomaly,
    cityReliability,
    bulletinFeed
  };
}

// Edge Fallback history & analytics (used ONLY when D1 is temporarily quota-blocked)
async function loadGhHistoryPoints() {
  const now = Date.now();
  if (MEM.ghHistory24h && (now - MEM.ghHistory24h.fetchedAtMs) < 15 * 60 * 1000) {
    return MEM.ghHistory24h.points;
  }
  const raw = await fetchJsonSafe(`${GH_DATA_BASE}/history-24h.json`, { Accept: 'application/json' }, 5000);
  const pts = Array.isArray(raw?.points) ? raw.points : [];
  if (pts.length > 0) MEM.ghHistory24h = { points: pts, fetchedAtMs: now };
  return pts;
}

async function getCombinedFallbackPoints() {
  const ghPts = await loadGhHistoryPoints();
  const byKey = new Map();
  for (const p of ghPts) {
    if (!p?.t) continue;
    byKey.set(p.u || p.t, { t: p.t, u: p.u || '', ci: Number(p.ci || 0), oc: Number(p.oc || 0), eq: Number(p.eq || 0), m: p.m || {} });
  }
  for (const p of MEM.livePoints) {
    byKey.set(p.u || p.t, p);
  }
  return Array.from(byKey.values()).sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
}

async function loadFallbackHistory(range, municipio, includeSparkMap = false) {
  const rangeMsMap = { '6h': 6 * 3600e3, '24h': 24 * 3600e3, '48h': 48 * 3600e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3 };
  const since = new Date(Date.now() - (rangeMsMap[range] || rangeMsMap['24h'])).toISOString();
  const all = (await getCombinedFallbackPoints()).filter(p => p.t >= since);

  if (municipio) {
    const norm = normalizeName(municipio);
    const pts = [];
    for (const p of all) {
      let val = p.m?.[municipio];
      if (!val && p.m) {
        for (const [k, v] of Object.entries(p.m)) {
          if (normalizeName(k) === norm) { val = v; break; }
        }
      }
      if (val) pts.push({ t: p.t, ci: Number(val[0] || 0), oc: Number(val[1] || 0), eq: Number(val[2] || 0) });
    }
    return { range, municipio, resolution: '5min', edgeFallback: true, points: pts };
  }

  const pts = all.map(p => {
    const out = { t: p.t, u: p.u, ci: p.ci, oc: p.oc, eq: p.eq };
    if (includeSparkMap && p.m) {
      const m = {};
      for (const [k, v] of Object.entries(p.m)) m[k] = [Number(v?.[0] || 0)];
      out.m = m;
    }
    return out;
  });
  return { range, municipio: null, resolution: '5min', edgeFallback: true, points: pts };
}

async function buildFallbackAnalytics(days = 7, municipio = '') {
  const safeDays = Math.max(1, Math.min(90, Number(days) || 7));
  const munNorm = municipio ? normalizeName(municipio) : '';
  const all = await getCombinedFallbackPoints();

  const byHr = new Map();
  const relMap = new Map();
  let curVal = 0;

  for (const p of all) {
    const hr = new Date(Date.parse(p.t) - 3 * 3600e3).getUTCHours();
    let val = p.ci;
    if (munNorm) {
      let found = p.m?.[municipio];
      if (!found && p.m) {
        for (const [k, v] of Object.entries(p.m)) {
          if (normalizeName(k) === munNorm) { found = v; break; }
        }
      }
      val = found ? Number(found[0] || 0) : 0;
    }
    curVal = val;
    const slot = byHr.get(hr) || { sumCi: 0, maxCi: 0, samples: 0 };
    slot.sumCi += val;
    if (val > slot.maxCi) slot.maxCi = val;
    slot.samples++;
    byHr.set(hr, slot);

    if (!munNorm && p.m) {
      for (const [city, arr] of Object.entries(p.m)) {
        const ci = Number(arr?.[0] || 0);
        const r = relMap.get(city) || { municipio: city, sumCi: 0, peakCi: 0, critSamples: 0, samples: 0 };
        r.sumCi += ci;
        if (ci > r.peakCi) r.peakCi = ci;
        if (ci >= 100) r.critSamples++;
        r.samples++;
        relMap.set(city, r);
      }
    }
  }

  const hourlyProfile = [];
  let worstHour = null;
  let bestHour = null;
  for (let h = 0; h < 24; h++) {
    const slot = byHr.get(h);
    const samples = Number(slot?.samples || 0);
    const entry = {
      hour: h,
      label: `${String(h).padStart(2, '0')}h`,
      avgClients: samples > 0 ? Math.round(slot.sumCi / samples) : 0,
      maxClients: Number(slot?.maxCi || 0),
      samples
    };
    hourlyProfile.push(entry);
    if (entry.samples > 0) {
      if (!worstHour || entry.avgClients > worstHour.avgClients) worstHour = entry;
      if (!bestHour || entry.avgClients < bestHour.avgClients) bestHour = entry;
    }
  }

  const nowBrtHour = new Date(Date.now() - 3 * 3600e3).getUTCHours();
  const curHrSlot = hourlyProfile[nowBrtHour];
  let anomaly = null;
  if (curHrSlot && curHrSlot.samples >= 2 && curHrSlot.avgClients > 0) {
    const pct = Math.round(((curVal - curHrSlot.avgClients) / curHrSlot.avgClients) * 100);
    const ratio = Number((curVal / curHrSlot.avgClients).toFixed(2));
    const level = ratio >= 1.5 ? 'critico' : ratio >= 1.18 ? 'acima' : ratio <= 0.82 ? 'abaixo' : 'normal';
    anomaly = { hourLabel: curHrSlot.label, current: curVal, hourAvg: curHrSlot.avgClients, vsNormalPct: pct, ratio, level };
  }

  const firstAt = all[0]?.t || null;
  const lastAt = all[all.length - 1]?.t || null;
  const spanHours = firstAt && lastAt ? Number(((Date.parse(lastAt) - Date.parse(firstAt)) / 3600e3).toFixed(1)) : 0;
  const totalSnapCount = Math.max(1, all.length);
  const hoursPerSample = spanHours > 0 ? Math.min(1, Math.max(0.08, spanHours / totalSnapCount)) : 0.25;

  const cityReliability = Array.from(relMap.values())
    .map(r => ({
      municipio: r.municipio,
      avgClients: r.samples > 0 ? Math.round(r.sumCi / r.samples) : 0,
      peakClients: r.peakCi,
      hoursCrit100: Number((r.critSamples * hoursPerSample).toFixed(1)),
      reliabilityPct: Number((100 - Math.min(100, (r.critSamples / totalSnapCount) * 100)).toFixed(1)),
      samples: r.samples
    }))
    .sort((a, b) => b.avgClients - a.avgClients || b.peakClients - a.peakClients)
    .slice(0, 12);

  const recent = all.slice(-14);
  const bulletinFeed = [];
  for (let i = 0; i < recent.length; i++) {
    const b = recent[i];
    const prev = i > 0 ? recent[i - 1] : null;
    bulletinFeed.push({
      enelLastUpdate: b.u,
      collectedAt: b.t,
      clients: b.ci,
      occ: b.oc,
      crews: b.eq,
      deltaClients: prev ? b.ci - prev.ci : 0
    });
  }

  return {
    days: safeDays,
    municipio: municipio || null,
    edgeFallback: true,
    stats: { totalSnapshots: all.length, spanHours, firstAt, lastAt },
    hourlyProfile,
    worstHour,
    bestHour,
    anomaly,
    cityReliability,
    bulletinFeed: bulletinFeed.reverse().slice(0, 12)
  };
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      runCollectSingleFlight(env, `cron:${controller.cron}`).catch(err => {
        console.error(JSON.stringify({ event: 'cron_error', cron: controller.cron, error: err.message }));
      })
    );
  },

  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;

    try {
      if ((pathname === '/' || pathname === '/api/health') && request.method === 'GET') {
        return serveEdgeCached(request, ctx, 30, 15, async () => {
          if (!isD1BlockedNow()) {
            try {
              const hmRow = await env.DB.prepare("SELECT value FROM kv_store WHERE key = 'health_meta'").first();
              let hm = hmRow?.value ? JSON.parse(hmRow.value) : null;
              if (!hm) {
                const latestRow = await env.DB.prepare('SELECT collected_at, enel_last_update FROM snapshots ORDER BY id DESC LIMIT 1').first();
                hm = { collectedAt: latestRow?.collected_at || null, lastCheckedAt: latestRow?.collected_at || null, enelLastUpdate: latestRow?.enel_last_update || '', snapshotCount: 0 };
              }
              MEM.health = hm;
              return jsonResponse(buildHealthPayload(hm, false), 200, 30);
            } catch (err) {
              if (!noteD1Error(err)) throw err;
            }
          }
          return jsonResponse(buildHealthPayload(MEM.health, true), 200, 30);
        });
      }

      if (pathname === '/api/latest' && request.method === 'GET') {
        return serveEdgeCached(request, ctx, 300, 30, async () => {
          if (!isD1BlockedNow()) {
            try {
              const row = await env.DB.prepare("SELECT value, updated_at FROM kv_store WHERE key = 'latest_snapshot'").first();
              if (row?.value) {
                // If D1 snapshot is older than 25m, verify Cron heartbeat (catches write-only quota blocks!)
                const ageMs = Date.now() - Date.parse(row.updated_at || 0);
                let d1WriteStale = false;
                if (ageMs > 25 * 60 * 1000) {
                  const hmRow = await env.DB.prepare("SELECT value FROM kv_store WHERE key = 'health_meta'").first().catch(() => null);
                  const hm = hmRow?.value ? JSON.parse(hmRow.value) : null;
                  const lastCheckMs = Date.parse(hm?.lastCheckedAt || hm?.collectedAt || row.updated_at || 0);
                  if (Date.now() - lastCheckMs > 12 * 60 * 1000) d1WriteStale = true;
                }
                if (!d1WriteStale) {
                  const etag = `W/"${row.updated_at}"`;
                  return new Response(row.value, {
                    status: 200,
                    headers: { 'Content-Type': 'application/json; charset=utf-8', ETag: etag, ...CORS_HEADERS }
                  });
                }
              }
            } catch (err) {
              if (!noteD1Error(err)) throw err;
            }
          }
          // Edge Fallback: serve warm isolate snapshot if < 5 min old, else live-scrape straight from Enel RJ + ONS + INMET + Open-Meteo!
          if (MEM.latest && (Date.now() - Date.parse(MEM.latest.collectedAt)) < 5 * 60 * 1000) {
            return new Response(MEM.latest.json, {
              status: 200,
              headers: { 'Content-Type': 'application/json; charset=utf-8', ETag: `W/"${MEM.latest.collectedAt}"`, ...CORS_HEADERS }
            });
          }
          const fresh = await runCollectSingleFlight(env, 'live-edge-fallback');
          const bodyStr = MEM.latest?.json || JSON.stringify(fresh.snapshot);
          const ts = MEM.latest?.collectedAt || new Date().toISOString();
          return new Response(bodyStr, {
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=utf-8', ETag: `W/"${ts}"`, ...CORS_HEADERS }
          });
        });
      }

      if (pathname === '/api/occurrences' && request.method === 'GET') {
        const mun = url.searchParams.get('municipio') || '';
        const bairro = url.searchParams.get('bairro') || '';
        const tipo = url.searchParams.get('tipo') || '';
        const q = url.searchParams.get('q') || '';
        if (!mun && !bairro && !tipo && !q) {
          return serveEdgeCached(request, ctx, 300, 30, async () => {
            if (!isD1BlockedNow()) {
              try {
                const row = await env.DB.prepare("SELECT value, updated_at FROM kv_store WHERE key = 'occurrences_latest'").first();
                if (row?.value) {
                  const etag = `W/"${row.updated_at}"`;
                  return new Response(row.value, {
                    status: 200,
                    headers: { 'Content-Type': 'application/json; charset=utf-8', ETag: etag, ...CORS_HEADERS }
                  });
                }
              } catch (err) {
                if (!noteD1Error(err)) throw err;
              }
            }
            if (!MEM.occ || (Date.now() - Date.parse(MEM.occ.collectedAt)) >= 5 * 60 * 1000) {
              await runCollectSingleFlight(env, 'occ-edge-fallback');
            }
            if (MEM.occ) {
              return new Response(MEM.occ.json, {
                status: 200,
                headers: { 'Content-Type': 'application/json; charset=utf-8', ETag: `W/"${MEM.occ.collectedAt}"`, ...CORS_HEADERS }
              });
            }
            return jsonResponse({ total: 0, items: [] }, 200, 30);
          });
        }
        let parsed = null;
        if (!isD1BlockedNow()) {
          try {
            const row = await env.DB.prepare("SELECT value FROM kv_store WHERE key = 'occurrences_latest'").first();
            if (row?.value) parsed = JSON.parse(row.value);
          } catch (err) {
            if (!noteD1Error(err)) throw err;
          }
        }
        if (!parsed) {
          if (!MEM.occ) await runCollectSingleFlight(env, 'occ-filter-fallback');
          parsed = MEM.occ?.payload || { total: 0, items: [] };
        }
        let items = parsed.items || [];
        if (mun) items = items.filter(i => normalizeName(i.m) === normalizeName(mun));
        if (bairro) items = items.filter(i => normalizeName(i.b).includes(normalizeName(bairro)));
        if (tipo === 'emergencial') items = items.filter(i => !isScheduledType(i.tp));
        if (tipo === 'programada') items = items.filter(i => isScheduledType(i.tp));
        if (q) {
          const qn = normalizeName(q);
          items = items.filter(i => normalizeName(i.m).includes(qn) || normalizeName(i.b).includes(qn) || normalizeName(i.n).includes(qn));
        }
        return jsonResponse({ collectedAt: parsed.collectedAt, enelLastUpdate: parsed.enelLastUpdate, total: items.length, items });
      }

      if (pathname === '/api/history' && request.method === 'GET') {
        const range = url.searchParams.get('range') || '24h';
        const municipio = url.searchParams.get('municipio') || '';
        const spark = url.searchParams.get('spark') === '1';
        return serveEdgeCached(request, ctx, 300, 45, async () => {
          if (!isD1BlockedNow()) {
            try {
              if (range === '24h' && !municipio && spark) {
                const cached = await env.DB.prepare("SELECT value FROM kv_store WHERE key = 'history_24h_spark'").first();
                if (cached?.value) {
                  return new Response(cached.value, {
                    status: 200,
                    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS }
                  });
                }
              }
              const data = await queryD1History(env, range, municipio, spark);
              return jsonResponse(data, 200, 45);
            } catch (err) {
              if (!noteD1Error(err)) throw err;
            }
          }
          const fb = await loadFallbackHistory(range, municipio, spark);
          return jsonResponse(fb, 200, 45);
        });
      }

      if (pathname === '/api/analytics' && request.method === 'GET') {
        const days = url.searchParams.get('days') || '7';
        const municipio = url.searchParams.get('municipio') || '';
        return serveEdgeCached(request, ctx, 300, 60, async () => {
          if (!isD1BlockedNow()) {
            try {
              if ((days === '7' || !days) && !municipio) {
                const cached = await env.DB.prepare("SELECT value FROM kv_store WHERE key = 'analytics_global_7d'").first();
                if (cached?.value) {
                  return new Response(cached.value, {
                    status: 200,
                    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS }
                  });
                }
              }
              const data = await queryD1Analytics(env, days, municipio, false);
              return jsonResponse(data, 200, 60);
            } catch (err) {
              if (!noteD1Error(err)) throw err;
            }
          }
          const fb = await buildFallbackAnalytics(days, municipio);
          return jsonResponse(fb, 200, 60);
        });
      }

      if (pathname === '/api/refresh' && request.method === 'POST') {
        // Cooldown guard using 1-row kv_store health_meta (or MEM.health in fallback mode!)
        let hm = MEM.health;
        if (!isD1BlockedNow()) {
          try {
            const hmRow = await env.DB.prepare("SELECT value FROM kv_store WHERE key = 'health_meta'").first();
            if (hmRow?.value) hm = JSON.parse(hmRow.value);
          } catch (err) {
            noteD1Error(err);
          }
        }
        const lastCheckIso = hm?.lastCheckedAt || hm?.collectedAt || null;
        const ageMs = lastCheckIso ? (Date.now() - Date.parse(lastCheckIso)) : Infinity;
        if (ageMs < 45 * 1000 && (hm?.v65Ready || isD1BlockedNow())) {
          return jsonResponse({ ok: true, throttled: true, edgeFallback: isD1BlockedNow(), ageSec: Math.round(ageMs / 1000), checkedAt: lastCheckIso, enelLastUpdate: hm?.enelLastUpdate || '' });
        }
        const res = await runCollectSingleFlight(env, 'manual');
        return jsonResponse(res);
      }

      // Cloud-synced Personal Outage Diary (shared across PC & Android; preserves localStorage cleanly during D1 fallback!)
      if (pathname === '/api/diary' && request.method === 'GET') {
        if (!isD1BlockedNow()) {
          try {
            const res = await env.DB.prepare('SELECT * FROM diary_entries ORDER BY started_at DESC LIMIT 500').all();
            return jsonResponse({ entries: res.results || [] });
          } catch (err) {
            if (!noteD1Error(err)) throw err;
          }
        }
        return jsonResponse({ ok: true, edgeFallback: true, entries: null });
      }

      if (pathname === '/api/diary' && request.method === 'POST') {
        const body = await request.json();
        const id = body.id || crypto.randomUUID();
        const now = new Date().toISOString();
        if (!isD1BlockedNow()) {
          try {
            await env.DB.prepare(`
              INSERT INTO diary_entries (
                id, started_at, ended_at, municipio, bairro, protocol, notes,
                enel_affected, enel_cause, enel_occurrence_num, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                started_at=excluded.started_at, ended_at=excluded.ended_at,
                municipio=excluded.municipio, bairro=excluded.bairro,
                protocol=excluded.protocol, notes=excluded.notes
            `).bind(
              id, body.started_at || now, body.ended_at || null,
              String(body.municipio || 'Não informado').trim(),
              String(body.bairro || '').trim(),
              String(body.protocol || '').trim(),
              String(body.notes || '').trim(),
              Number(body.enel_affected) || 0,
              String(body.enel_cause || '').trim(),
              String(body.enel_occurrence_num || '').trim(),
              body.created_at || now
            ).run();
            const entry = await env.DB.prepare('SELECT * FROM diary_entries WHERE id = ?').bind(id).first();
            return jsonResponse({ entry }, 201);
          } catch (err) {
            if (!noteD1Error(err)) throw err;
          }
        }
        return jsonResponse({ ok: true, edgeFallback: true, localOnly: true, entry: { ...body, id } }, 202);
      }

      if (pathname.startsWith('/api/diary/') && request.method === 'PATCH') {
        const id = decodeURIComponent(pathname.slice('/api/diary/'.length));
        const body = await request.json();
        if (!isD1BlockedNow()) {
          try {
            const existing = await env.DB.prepare('SELECT * FROM diary_entries WHERE id = ?').bind(id).first();
            if (!existing) return jsonResponse({ error: 'Registro não encontrado' }, 404);
            const endedAt = body.ended_at !== undefined ? body.ended_at : existing.ended_at;
            const protocol = body.protocol !== undefined ? String(body.protocol) : existing.protocol;
            const notes = body.notes !== undefined ? String(body.notes) : existing.notes;
            await env.DB.prepare('UPDATE diary_entries SET ended_at = ?, protocol = ?, notes = ? WHERE id = ?')
              .bind(endedAt, protocol, notes, id).run();
            const entry = await env.DB.prepare('SELECT * FROM diary_entries WHERE id = ?').bind(id).first();
            return jsonResponse({ entry });
          } catch (err) {
            if (!noteD1Error(err)) throw err;
          }
        }
        return jsonResponse({ ok: true, edgeFallback: true, localOnly: true }, 202);
      }

      if (pathname.startsWith('/api/diary/') && request.method === 'DELETE') {
        const id = decodeURIComponent(pathname.slice('/api/diary/'.length));
        if (!isD1BlockedNow()) {
          try {
            await env.DB.prepare('DELETE FROM diary_entries WHERE id = ?').bind(id).run();
            return jsonResponse({ deleted: id });
          } catch (err) {
            if (!noteD1Error(err)) throw err;
          }
        }
        return jsonResponse({ ok: true, edgeFallback: true, localOnly: true, deleted: id }, 202);
      }

      // Cloud-synced Favorites (shared across PC & Android; preserves localStorage cleanly during D1 fallback!)
      if (pathname === '/api/favorites' && request.method === 'GET') {
        if (!isD1BlockedNow()) {
          try {
            const res = await env.DB.prepare('SELECT * FROM favorites ORDER BY created_at ASC').all();
            return jsonResponse({ favorites: res.results || [] });
          } catch (err) {
            if (!noteD1Error(err)) throw err;
          }
        }
        return jsonResponse({ ok: true, edgeFallback: true, favorites: null });
      }

      if (pathname === '/api/favorites' && request.method === 'POST') {
        const body = await request.json();
        const municipio = String(body.municipio || '').trim();
        const bairro = String(body.bairro || '').trim();
        if (!municipio) return jsonResponse({ error: 'municipio obrigatório' }, 400);
        const id = body.id || `${normalizeName(municipio)}::${normalizeName(bairro)}`;
        const now = new Date().toISOString();
        if (!isD1BlockedNow()) {
          try {
            await env.DB.prepare(`
              INSERT INTO favorites (id, municipio, bairro, alert_enabled, created_at)
              VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET alert_enabled=excluded.alert_enabled
            `).bind(id, municipio, bairro, body.alert_enabled === false ? 0 : 1, now).run();
            const favorite = await env.DB.prepare('SELECT * FROM favorites WHERE id = ?').bind(id).first();
            return jsonResponse({ favorite }, 201);
          } catch (err) {
            if (!noteD1Error(err)) throw err;
          }
        }
        return jsonResponse({ ok: true, edgeFallback: true, localOnly: true, favorite: { id, municipio, bairro, alert_enabled: body.alert_enabled === false ? 0 : 1, created_at: now } }, 202);
      }

      if (pathname.startsWith('/api/favorites/') && request.method === 'DELETE') {
        const id = decodeURIComponent(pathname.slice('/api/favorites/'.length));
        if (!isD1BlockedNow()) {
          try {
            await env.DB.prepare('DELETE FROM favorites WHERE id = ?').bind(id).run();
            return jsonResponse({ deleted: id });
          } catch (err) {
            if (!noteD1Error(err)) throw err;
          }
        }
        return jsonResponse({ ok: true, edgeFallback: true, localOnly: true, deleted: id }, 202);
      }

      return jsonResponse({ error: 'Not Found' }, 404);
    } catch (err) {
      console.error(JSON.stringify({ event: 'request_error', pathname, error: err.message }));
      return jsonResponse({ error: err.message }, 500);
    }
  }
};
