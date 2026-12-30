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

function updateHistoryFiles(outDir, snapshot) {
  const now = new Date(snapshot.meta.collectedAt);
  const ts = now.toISOString();

  // Compact per-municipality map (only non-zero municipalities to keep history super lightweight!)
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
    st: snapshot.meta.estagioOperacao,
    m: munMap
  };

  // 1. Rolling 48h history at 5-minute resolution (max 576 points)
  const h24Path = path.join(outDir, 'history-24h.json');
  const h24 = readJsonSafe(h24Path, { updatedAt: ts, points: [] });
  const cutoff48h = now.getTime() - 48 * 60 * 60 * 1000;
  const filtered48h = (Array.isArray(h24.points) ? h24.points : []).filter(p => {
    const pt = Date.parse(p.t);
    return Number.isFinite(pt) && pt >= cutoff48h && Math.abs(now.getTime() - pt) > 60 * 1000;
  });
  filtered48h.push(point);
  fs.writeFileSync(h24Path, JSON.stringify({ updatedAt: ts, points: filtered48h.slice(-600) }));

  // 2. Rolling 90-day hourly history (1 entry per hour, keeps peak & latest per hour)
  const hDailyPath = path.join(outDir, 'history-daily.json');
  const hDaily = readJsonSafe(hDailyPath, { updatedAt: ts, hours: [] });
  const hourKey = ts.slice(0, 13); // YYYY-MM-DDTHH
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
    // Merge peak per municipality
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
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log(`[collect] Fetching Enel RJ live data into ${OUT_DIR}...`);
  const { snapshot, occurrences } = await fetchEnelSnapshot();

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
  updateHistoryFiles(OUT_DIR, snapshot);

  console.log(
    `[collect] Done in ${snapshot.meta.durationMs}ms | Enel: ${snapshot.meta.enelLastUpdate} | ` +
    `Sem luz: ${snapshot.summary.clientesInterrompidos.toLocaleString('pt-BR')} | ` +
    `Ocorrências: ${snapshot.summary.totalOcorrencias} (Emerg: ${snapshot.summary.ocorrenciasEmergenciais}, Prog: ${snapshot.summary.ocorrenciasProgramadas}) | ` +
    `Equipes: ${snapshot.summary.equipesEmAtendimento}`
  );
}

main().catch(err => {
  console.error('[collect] ERROR:', err);
  process.exit(1);
});
