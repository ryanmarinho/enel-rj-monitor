import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const ENEL_SERVLET = 'https://www.enel.com.br/bin/enel/servlet/ocorrencias';
const ENEL_MAP_PAGE = 'https://www.enel.com.br/pt/Informativos/mapa-falta-de-luz.html';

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

export function normalizeName(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase();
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

  // 1. Fetch servlet summary + map page in parallel
  const [summaryRes, mapPageData] = await Promise.all([
    fetchWithRetry(`${ENEL_SERVLET}?site=pt`, { headers: HEADERS_JSON }, 2, 18000),
    fetchMapPageData()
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

  // 3. Aggregate globals, municipalities, bairros, duration brackets, causes, statuses
  const globalBuckets = emptyBuckets();
  const causesMap = new Map();
  const statusMap = new Map();
  let totalClientesAtivos = 0;
  let totalClientesSemLuz = 0;
  let totalOcorrencias = 0;
  let totalEmergenciais = 0;
  let totalProgramadas = 0;
  let totalEquipesAtivasMun = 0;

  // Build Regioes lookup by municipio IBGE / name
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
    const bairroAgg = new Map();

    for (const occ of munOccs) {
      const bKey = bucketForHours(occ.d);
      munBuckets[bKey] += occ.a;
      globalBuckets[bKey] += occ.a;

      const scheduled = isScheduledType(occ.tp);
      if (scheduled) munProg++;
      else munEmerg++;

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
          bairro: occ.b,
          afetados: 0,
          ocorrencias: 0,
          emergenciais: 0,
          programadas: 0,
          maxDuracao: 0,
          previsao: '',
          buckets: emptyBuckets()
        });
      }
      const ba = bairroAgg.get(bNorm);
      ba.afetados += occ.a;
      ba.ocorrencias++;
      if (scheduled) ba.programadas++;
      else ba.emergenciais++;
      if (occ.d > ba.maxDuracao) ba.maxDuracao = occ.d;
      if (occ.pr && (!ba.previsao || occ.pr < ba.previsao)) ba.previsao = occ.pr;
      ba.buckets[bKey] += occ.a;
    }

    // If occurrence details failed for this municipality, treat totalItems as emergency estimate
    if (munOccs.length === 0 && totalItems > 0) {
      munEmerg = totalItems;
    }

    totalClientesAtivos += clientesTotais;
    totalClientesSemLuz += clientesSemLuz;
    totalOcorrencias += totalItems;
    totalEmergenciais += munEmerg;
    totalProgramadas += munProg;
    totalEquipesAtivasMun += equipesAtivas;

    // Merge Regioes geo IDs into bairro summary where matching
    const munRegioes = regioesByMunNorm.get(norm) || [];
    for (const reg of munRegioes) {
      const bNorm = normalizeName(reg.bairro);
      if (bairroAgg.has(bNorm)) {
        bairroAgg.get(bNorm).idRegiao = reg.idRegiao;
      } else if (reg.total > 0) {
        bairroAgg.set(bNorm, {
          municipio: name,
          idMunicipio: idMunicipio || reg.idMunicipio,
          idRegiao: reg.idRegiao,
          bairro: reg.bairro,
          afetados: reg.total,
          ocorrencias: 0,
          emergenciais: 0,
          programadas: 0,
          maxDuracao: reg.semLuz48h > 0 ? 48 : reg.semLuz24h > 0 ? 24 : reg.semLuz12h > 0 ? 12 : reg.semLuz6h > 0 ? 6 : reg.semLuz3h > 0 ? 3 : 1,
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
    for (const b of munBairros) {
      bairrosIndex.push(b);
    }

    municipalities.push({
      idMunicipio,
      municipio: name,
      clientesTotais,
      clientesSemLuz,
      pctInterrompidos: pct,
      totalOcorrencias: totalItems,
      emergenciais: munEmerg,
      programadas: munProg,
      equipesAtivas,
      equipesTotal,
      bairrosAfetados: munBairros.length,
      buckets: munBuckets,
      center: geoInfo.center || null
    });
  }

  municipalities.sort((a, b) => b.clientesSemLuz - a.clientesSemLuz || a.municipio.localeCompare(b.municipio, 'pt-BR'));
  bairrosIndex.sort((a, b) => b.afetados - a.afetados || b.ocorrencias - a.ocorrencias);
  allOccurrences.sort((a, b) => b.a - a.a || b.d - a.d);

  const pctGlobal = totalClientesAtivos > 0 ? Number(((totalClientesSemLuz / totalClientesAtivos) * 100).toFixed(2)) : 0;

  const snapshot = {
    meta: {
      source: 'Enel Distribuição Rio (API Oficial)',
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
      equipesEmAtendimento: Number(meta.totalEquipes) || totalEquipesAtivasMun,
      clientesAtivos: totalClientesAtivos,
      clientesInterrompidos: totalClientesSemLuz,
      pctInterrompidos: pctGlobal,
      totalOcorrencias,
      ocorrenciasEmergenciais: totalEmergenciais,
      ocorrenciasProgramadas: totalProgramadas,
      pctEmergenciais: totalOcorrencias > 0 ? Number(((totalEmergenciais / totalOcorrencias) * 100).toFixed(2)) : 0,
      pctProgramadas: totalOcorrencias > 0 ? Number(((totalProgramadas / totalOcorrencias) * 100).toFixed(2)) : 0,
      buckets: globalBuckets
    },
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
