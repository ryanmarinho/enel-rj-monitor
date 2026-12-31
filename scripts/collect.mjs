import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchEnelSnapshot } from './enel-fetcher.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = process.env.ENEL_DATA_DIR
  ? path.resolve(process.env.ENEL_DATA_DIR)
  : path.join(ROOT, 'public', 'data');

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function computeTrends(points, snapshot) {
  if (!Array.isArray(points) || !points.length) {
    return { prevPointAt: null, deltaClientsPrev: 0, deltaOccPrev: 0, deltaClients1h: null, deltaOcc1h: null, munDeltaPrev: {} };
  }
  const nowMs = Date.parse(snapshot.meta.collectedAt);
  const prev = points[points.length - 1];
  const target1h = nowMs - 60 * 60 * 1000;
  let ref1h = null;
  let bestDiff = Infinity;
  for (const p of points) {
    const pt = Date.parse(p.t);
    const diff = Math.abs(pt - target1h);
    if (pt <= nowMs - 20 * 60 * 1000 && diff < bestDiff) {
      bestDiff = diff;
      ref1h = p;
    }
  }

  const munDeltaPrev = {};
  const worsening = [];
  const improving = [];
  for (const m of snapshot.municipalities) {
    const prevVal = prev.m?.[m.municipio]?.[0] ?? 0;
    const d = m.clientesSemLuz - prevVal;
    if (d !== 0) {
      munDeltaPrev[m.municipio] = d;
      const item = { municipio: m.municipio, delta: d, current: m.clientesSemLuz, pct: m.pctInterrompidos };
      if (d > 0) worsening.push(item);
      else improving.push(item);
    }
  }
  worsening.sort((a, b) => b.delta - a.delta);
  improving.sort((a, b) => a.delta - b.delta);

  let velocityPerHour = null;
  if (ref1h) {
    const dtH = (nowMs - Date.parse(ref1h.t)) / 3600000;
    if (dtH >= 0.25) {
      velocityPerHour = Math.round((snapshot.summary.clientesInterrompidos - (ref1h.ci || 0)) / dtH);
    }
  } else {
    const dtH = (nowMs - Date.parse(prev.t)) / 3600000;
    if (dtH >= 0.08) {
      velocityPerHour = Math.round((snapshot.summary.clientesInterrompidos - (prev.ci || 0)) / dtH);
    }
  }

  return {
    prevPointAt: prev.t,
    deltaClientsPrev: snapshot.summary.clientesInterrompidos - (prev.ci || 0),
    deltaOccPrev: snapshot.summary.totalOcorrencias - (prev.oc || 0),
    deltaClients1h: ref1h ? snapshot.summary.clientesInterrompidos - (ref1h.ci || 0) : null,
    deltaOcc1h: ref1h ? snapshot.summary.totalOcorrencias - (ref1h.oc || 0) : null,
    velocityPerHour,
    munDeltaPrev,
    worsening: worsening.slice(0, 6),
    improving: improving.slice(0, 6)
  };
}

function updateHistoryFiles(outDir, snapshot) {
  const now = new Date(snapshot.meta.collectedAt);
  const ts = now.toISOString();

  const munMap = {};
  for (const m of snapshot.municipalities) {
    if (m.clientesSemLuz > 0 || m.totalOcorrencias > 0) {
      munMap[m.municipio] = [m.clientesSemLuz, m.totalOcorrencias, m.equipesAtivas];
    }
  }

  const point = {
    t: ts,
    u: snapshot.meta.enelLastUpdate,
    ci: snapshot.summary.clientesInterrompidos,
    oc: snapshot.summary.totalOcorrencias,
    em: snapshot.summary.ocorrenciasEmergenciais,
    pr: snapshot.summary.ocorrenciasProgramadas,
    eq: snapshot.summary.equipesEmAtendimento,
    chi: Math.round(snapshot.summary.chiTotal || 0),
    st: snapshot.meta.estagioOperacao,
    m: munMap
  };

  // 1. Rolling 48h history at 5-minute resolution
  const h24Path = path.join(outDir, 'history-24h.json');
  const h24 = readJsonSafe(h24Path, { updatedAt: ts, points: [] });
  const cutoff48h = now.getTime() - 48 * 60 * 60 * 1000;
  const prevPoints = (Array.isArray(h24.points) ? h24.points : []).filter(p => {
    const pt = Date.parse(p.t);
    return Number.isFinite(pt) && pt >= cutoff48h && Math.abs(now.getTime() - pt) > 60 * 1000;
  });

  const trends = computeTrends(prevPoints, snapshot);
  prevPoints.push(point);
  fs.writeFileSync(h24Path, JSON.stringify({ updatedAt: ts, points: prevPoints.slice(-600) }));

  // 2. Rolling 90-day hourly history
  const hDailyPath = path.join(outDir, 'history-daily.json');
  const hDaily = readJsonSafe(hDailyPath, { updatedAt: ts, hours: [] });
  const hourKey = ts.slice(0, 13);
  const cutoff90d = now.getTime() - 90 * 24 * 60 * 60 * 1000;
  const hours = (Array.isArray(hDaily.hours) ? hDaily.hours : []).filter(h => {
    const ht = Date.parse(`${h.h}:00:00.000Z`);
    return Number.isFinite(ht) && ht >= cutoff90d;
  });

  const existingHour = hours.find(h => h.h === hourKey);
  if (existingHour) {
    existingHour.ciMax = Math.max(existingHour.ciMax, point.ci);
    existingHour.ciLast = point.ci;
    existingHour.ocMax = Math.max(existingHour.ocMax, point.oc);
    existingHour.eqMax = Math.max(existingHour.eqMax, point.eq);
    existingHour.samples = (existingHour.samples || 1) + 1;
    existingHour.m = existingHour.m || {};
    for (const [k, v] of Object.entries(munMap)) {
      const prev = existingHour.m[k];
      if (!prev || v[0] > prev[0]) existingHour.m[k] = v;
    }
  } else {
    hours.push({
      h: hourKey,
      ciMax: point.ci,
      ciLast: point.ci,
      ocMax: point.oc,
      eqMax: point.eq,
      samples: 1,
      m: munMap
    });
  }
  fs.writeFileSync(hDailyPath, JSON.stringify({ updatedAt: ts, hours }));

  return trends;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log(`[collect] Fetching Enel RJ + INMET + Open-Meteo into ${OUT_DIR}...`);
  const { snapshot, occurrences } = await fetchEnelSnapshot();

  const trends = updateHistoryFiles(OUT_DIR, snapshot);
  snapshot.trends = trends;

  fs.writeFileSync(path.join(OUT_DIR, 'latest.json'), JSON.stringify(snapshot));
  fs.writeFileSync(
    path.join(OUT_DIR, 'occurrences.json'),
    JSON.stringify({
      collectedAt: snapshot.meta.collectedAt,
      enelLastUpdate: snapshot.meta.enelLastUpdate,
      total: occurrences.length,
      items: occurrences
    })
  );

  const s = snapshot.summary;
  console.log(
    `[collect] Done in ${snapshot.meta.durationMs}ms | Enel: ${snapshot.meta.enelLastUpdate} | ` +
    `Sem luz: ${s.clientesInterrompidos.toLocaleString('pt-BR')} (Δ ${trends.deltaClientsPrev >= 0 ? '+' : ''}${trends.deltaClientsPrev}) | ` +
    `Ocorr: ${s.totalOcorrencias} | CHI: ${Math.round(s.chiTotal).toLocaleString('pt-BR')} | ` +
    `Críticas >=6h: ${s.criticas6h.ocorrencias} | Atrasadas: ${s.previsoes.atrasadas} | ` +
    `Regiões: ${snapshot.regions.length} | INMET RJ: ${snapshot.weatherAlerts.rjAlerts.length}`
  );
}

main().catch(err => {
  console.error('[collect] ERROR:', err);
  process.exit(1);
});
