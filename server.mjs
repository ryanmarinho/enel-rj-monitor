import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { fetchEnelSnapshot, normalizeName } from './scripts/enel-fetcher.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const PUBLIC_DATA_DIR = path.join(PUBLIC_DIR, 'data');
const DB_PATH = path.join(DATA_DIR, 'enel-monitor.db');

const PORT = Number(process.env.PORT || 3847);
const HOST = process.env.HOST || '0.0.0.0';
const POLL_INTERVAL_MS = Number(process.env.POLL_INTERVAL_MS || 5 * 60 * 1000);

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_DATA_DIR, { recursive: true });

// Initialize SQLite database (built-in Node.js node:sqlite)
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;

  CREATE TABLE IF NOT EXISTS snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    collected_at TEXT NOT NULL,
    enel_last_update TEXT,
    estagio_operacao INTEGER DEFAULT 0,
    equipes INTEGER DEFAULT 0,
    clientes_ativos INTEGER DEFAULT 0,
    clientes_interrompidos INTEGER DEFAULT 0,
    pct_interrompidos REAL DEFAULT 0,
    total_ocorrencias INTEGER DEFAULT 0,
    emergenciais INTEGER DEFAULT 0,
    programadas INTEGER DEFAULT 0,
    buckets_json TEXT,
    payload_json TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_snapshots_collected ON snapshots(collected_at);

  CREATE TABLE IF NOT EXISTS municipality_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    snapshot_id INTEGER NOT NULL,
    collected_at TEXT NOT NULL,
    id_municipio TEXT,
    municipio TEXT NOT NULL,
    municipio_norm TEXT NOT NULL,
    clientes_sem_luz INTEGER DEFAULT 0,
    total_ocorrencias INTEGER DEFAULT 0,
    emergenciais INTEGER DEFAULT 0,
    programadas INTEGER DEFAULT 0,
    equipes_ativas INTEGER DEFAULT 0,
    pct_interrompidos REAL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_mun_hist_norm_time ON municipality_history(municipio_norm, collected_at);
  CREATE INDEX IF NOT EXISTS idx_mun_hist_time ON municipality_history(collected_at);

  CREATE TABLE IF NOT EXISTS kv_store (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS diary_entries (
    id TEXT PRIMARY KEY,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    municipio TEXT NOT NULL,
    bairro TEXT DEFAULT '',
    protocol TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    enel_affected INTEGER DEFAULT 0,
    enel_cause TEXT DEFAULT '',
    enel_occurrence_num TEXT DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_diary_started ON diary_entries(started_at DESC);

  CREATE TABLE IF NOT EXISTS favorites (
    id TEXT PRIMARY KEY,
    municipio TEXT NOT NULL,
    bairro TEXT DEFAULT '',
    alert_enabled INTEGER DEFAULT 1,
    created_at TEXT NOT NULL
  );
`);

let latestSnapshot = null;
let latestOccurrences = { collectedAt: null, enelLastUpdate: '', total: 0, items: [] };
let lastPollAt = 0;
let pollInFlight = null;
let lastPollError = null;

function loadInitialState() {
  const row = db.prepare('SELECT payload_json, collected_at FROM snapshots ORDER BY id DESC LIMIT 1').get();
  if (row) {
    try {
      latestSnapshot = JSON.parse(row.payload_json);
      lastPollAt = Date.parse(row.collected_at) || 0;
    } catch {}
  }
  const occRow = db.prepare("SELECT value FROM kv_store WHERE key = 'occurrences_latest'").get();
  if (occRow) {
    try {
      latestOccurrences = JSON.parse(occRow.value);
    } catch {}
  }

  // Fallback seed from static public/data if DB is empty
  if (!latestSnapshot) {
    const latestFile = path.join(PUBLIC_DATA_DIR, 'latest.json');
    const occFile = path.join(PUBLIC_DATA_DIR, 'occurrences.json');
    if (fs.existsSync(latestFile)) {
      try {
        const snap = JSON.parse(fs.readFileSync(latestFile, 'utf8'));
        const occ = fs.existsSync(occFile)
          ? JSON.parse(fs.readFileSync(occFile, 'utf8'))
          : { collectedAt: snap.meta?.collectedAt, enelLastUpdate: snap.meta?.enelLastUpdate, total: 0, items: [] };
        persistSnapshot(snap, occ.items || []);
        lastPollAt = Date.parse(snap.meta?.collectedAt) || 0;
        console.log('[server] Seeded SQLite database from existing public/data snapshot.');
      } catch (err) {
        console.warn('[server] Could not seed from public/data:', err.message);
      }
    }
  }
}

function computeSqliteTrends(snapshot) {
  try {
    const prev = db.prepare('SELECT collected_at, clientes_interrompidos, total_ocorrencias, id FROM snapshots ORDER BY id DESC LIMIT 1').get();
    if (!prev) {
      return { prevPointAt: null, deltaClientsPrev: 0, deltaOccPrev: 0, deltaClients1h: null, deltaOcc1h: null, munDeltaPrev: {} };
    }
    const cutoff1h = new Date(Date.parse(snapshot.meta.collectedAt) - 55 * 60 * 1000).toISOString();
    const ref1h = db.prepare('SELECT collected_at, clientes_interrompidos, total_ocorrencias FROM snapshots WHERE collected_at <= ? ORDER BY collected_at DESC LIMIT 1').get(cutoff1h);
    const prevMuns = db.prepare('SELECT municipio, clientes_sem_luz FROM municipality_history WHERE snapshot_id = ?').all(prev.id);
    const prevMunMap = new Map(prevMuns.map(r => [r.municipio, r.clientes_sem_luz]));
    const munDeltaPrev = {};
    const worsening = [];
    const improving = [];
    for (const m of snapshot.municipalities) {
      const d = m.clientesSemLuz - (prevMunMap.get(m.municipio) || 0);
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
      const dtH = (Date.parse(snapshot.meta.collectedAt) - Date.parse(ref1h.collected_at || cutoff1h)) / 3600000;
      if (dtH >= 0.25) velocityPerHour = Math.round((snapshot.summary.clientesInterrompidos - (ref1h.clientes_interrompidos || 0)) / dtH);
    } else {
      const dtH = (Date.parse(snapshot.meta.collectedAt) - Date.parse(prev.collected_at)) / 3600000;
      if (dtH >= 0.08) velocityPerHour = Math.round((snapshot.summary.clientesInterrompidos - (prev.clientes_interrompidos || 0)) / dtH);
    }
    return {
      prevPointAt: prev.collected_at,
      deltaClientsPrev: snapshot.summary.clientesInterrompidos - (prev.clientes_interrompidos || 0),
      deltaOccPrev: snapshot.summary.totalOcorrencias - (prev.total_ocorrencias || 0),
      deltaClients1h: ref1h ? snapshot.summary.clientesInterrompidos - (ref1h.clientes_interrompidos || 0) : null,
      deltaOcc1h: ref1h ? snapshot.summary.totalOcorrencias - (ref1h.total_ocorrencias || 0) : null,
      velocityPerHour,
      munDeltaPrev,
      worsening: worsening.slice(0, 6),
      improving: improving.slice(0, 6)
    };
  } catch {
    return { prevPointAt: null, deltaClientsPrev: 0, deltaOccPrev: 0, deltaClients1h: null, deltaOcc1h: null, munDeltaPrev: {} };
  }
}

function persistSnapshot(snapshot, occurrences) {
  if (!snapshot.trends) {
    snapshot.trends = computeSqliteTrends(snapshot);
  }
  const collectedAt = snapshot.meta.collectedAt;
  const s = snapshot.summary;
  const payloadStr = JSON.stringify(snapshot);
  const occPayload = {
    collectedAt,
    enelLastUpdate: snapshot.meta.enelLastUpdate,
    total: occurrences.length,
    items: occurrences
  };
  const occStr = JSON.stringify(occPayload);

  db.exec('BEGIN');
  try {
    const insertSnap = db.prepare(`
      INSERT INTO snapshots (
        collected_at, enel_last_update, estagio_operacao, equipes,
        clientes_ativos, clientes_interrompidos, pct_interrompidos,
        total_ocorrencias, emergenciais, programadas, buckets_json, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const result = insertSnap.run(
      collectedAt,
      snapshot.meta.enelLastUpdate || '',
      snapshot.meta.estagioOperacao || 0,
      s.equipesEmAtendimento || 0,
      s.clientesAtivos || 0,
      s.clientesInterrompidos || 0,
      s.pctInterrompidos || 0,
      s.totalOcorrencias || 0,
      s.ocorrenciasEmergenciais || 0,
      s.ocorrenciasProgramadas || 0,
      JSON.stringify(s.buckets || {}),
      payloadStr
    );
    const snapId = Number(result.lastInsertRowid);

    const insertMun = db.prepare(`
      INSERT INTO municipality_history (
        snapshot_id, collected_at, id_municipio, municipio, municipio_norm,
        clientes_sem_luz, total_ocorrencias, emergenciais, programadas,
        equipes_ativas, pct_interrompidos
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const m of snapshot.municipalities) {
      insertMun.run(
        snapId,
        collectedAt,
        m.idMunicipio || '',
        m.municipio,
        normalizeName(m.municipio),
        m.clientesSemLuz || 0,
        m.totalOcorrencias || 0,
        m.emergenciais || 0,
        m.programadas || 0,
        m.equipesAtivas || 0,
        m.pctInterrompidos || 0
      );
    }

    db.prepare(`
      INSERT INTO kv_store (key, value, updated_at) VALUES ('occurrences_latest', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(occStr, collectedAt);

    // Prune snapshots older than 90 days to keep DB compact
    const cutoff90d = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare('DELETE FROM snapshots WHERE collected_at < ?').run(cutoff90d);
    db.prepare('DELETE FROM municipality_history WHERE collected_at < ?').run(cutoff90d);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  latestSnapshot = snapshot;
  latestOccurrences = occPayload;
  lastPollAt = Date.now();
}

async function runCollection(reason = 'scheduled') {
  if (pollInFlight) return pollInFlight;
  pollInFlight = (async () => {
    try {
      console.log(`[poll:${reason}] Coletando dados ao vivo da Enel RJ...`);
      const { snapshot, occurrences } = await fetchEnelSnapshot();
      persistSnapshot(snapshot, occurrences);
      lastPollError = null;
      console.log(
        `[poll:${reason}] OK (${snapshot.meta.durationMs}ms) | Enel ${snapshot.meta.enelLastUpdate} | ` +
        `Sem luz: ${snapshot.summary.clientesInterrompidos.toLocaleString('pt-BR')} | Ocorrências: ${snapshot.summary.totalOcorrencias}`
      );
      return { ok: true, snapshot };
    } catch (err) {
      lastPollError = err.message;
      console.error(`[poll:${reason}] Falha na coleta:`, err.message);
      return { ok: false, error: err.message };
    } finally {
      pollInFlight = null;
    }
  })();
  return pollInFlight;
}

function getLanUrls() {
  const ifaces = os.networkInterfaces();
  const urls = [];
  for (const list of Object.values(ifaces)) {
    for (const info of list || []) {
      if (info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.')) {
        urls.push(`http://${info.address}:${PORT}`);
      }
    }
  }
  return urls;
}

function sendJson(req, res, statusCode, data) {
  const body = JSON.stringify(data);
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*'
  };
  if (acceptEnc.includes('gzip') && body.length > 1024) {
    headers['Content-Encoding'] = 'gzip';
    res.writeHead(statusCode, headers);
    res.end(zlib.gzipSync(body));
  } else {
    res.writeHead(statusCode, headers);
    res.end(body);
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

function serveStatic(req, res, pathname) {
  const safePath = path.normalize(pathname === '/' ? '/index.html' : pathname).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const contentType = MIME[ext] || 'application/octet-stream';
  const isGeo = pathname.startsWith('/geo/');
  const isData = pathname.startsWith('/data/');
  const cacheControl = isGeo
    ? 'public, max-age=86400'
    : isData
      ? 'no-store'
      : 'public, max-age=60';

  const raw = fs.readFileSync(fullPath);
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  const compressible = /\.(html|css|js|mjs|json|geojson|svg|webmanifest)$/.test(ext);

  if (compressible && acceptEnc.includes('gzip') && raw.length > 1024) {
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Encoding': 'gzip',
      'Cache-Control': cacheControl
    });
    res.end(zlib.gzipSync(raw));
  } else {
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl
    });
    res.end(raw);
  }
}

function queryHistory(range, municipio) {
  const now = Date.now();
  const rangeMsMap = {
    '6h': 6 * 60 * 60 * 1000,
    '24h': 24 * 60 * 60 * 1000,
    '48h': 48 * 60 * 60 * 1000,
    '7d': 7 * 24 * 60 * 60 * 1000,
    '30d': 30 * 24 * 60 * 60 * 1000
  };
  const ms = rangeMsMap[range] || rangeMsMap['24h'];
  const since = new Date(now - ms).toISOString();

  if (municipio) {
    const norm = normalizeName(municipio);
    if (range === '7d' || range === '30d') {
      const rows = db.prepare(`
        SELECT substr(collected_at, 1, 13) || ':00:00.000Z' AS t,
               MAX(clientes_sem_luz) AS ci,
               MAX(total_ocorrencias) AS oc,
               MAX(emergenciais) AS em,
               MAX(programadas) AS pr,
               MAX(equipes_ativas) AS eq
        FROM municipality_history
        WHERE municipio_norm = ? AND collected_at >= ?
        GROUP BY substr(collected_at, 1, 13)
        ORDER BY t ASC
      `).all(norm, since);
      return { range, municipio, resolution: 'hourly', points: rows };
    }
    const rows = db.prepare(`
      SELECT collected_at AS t,
             clientes_sem_luz AS ci,
             total_ocorrencias AS oc,
             emergenciais AS em,
             programadas AS pr,
             equipes_ativas AS eq
      FROM municipality_history
      WHERE municipio_norm = ? AND collected_at >= ?
      ORDER BY collected_at ASC
    `).all(norm, since);
    return { range, municipio, resolution: '5min', points: rows };
  }

  if (range === '7d' || range === '30d') {
    const rows = db.prepare(`
      SELECT substr(collected_at, 1, 13) || ':00:00.000Z' AS t,
             MAX(clientes_interrompidos) AS ci,
             MAX(total_ocorrencias) AS oc,
             MAX(emergenciais) AS em,
             MAX(programadas) AS pr,
             MAX(equipes) AS eq
      FROM snapshots
      WHERE collected_at >= ?
      GROUP BY substr(collected_at, 1, 13)
      ORDER BY t ASC
    `).all(since);
    return { range, municipio: null, resolution: 'hourly', points: rows };
  }

  const rows = db.prepare(`
    SELECT collected_at AS t,
           enel_last_update AS u,
           clientes_interrompidos AS ci,
           total_ocorrencias AS oc,
           emergenciais AS em,
           programadas AS pr,
           equipes AS eq
    FROM snapshots
    WHERE collected_at >= ?
    ORDER BY collected_at ASC
  `).all(since);
  return { range, municipio: null, resolution: '5min', points: rows };
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end();
    return;
  }

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM snapshots').get();
      const nextPollInMs = Math.max(0, POLL_INTERVAL_MS - (Date.now() - lastPollAt));
      return sendJson(req, res, 200, {
        ok: true,
        mode: 'local-sqlite',
        collectedAt: latestSnapshot?.meta?.collectedAt || null,
        enelLastUpdate: latestSnapshot?.meta?.enelLastUpdate || '',
        pollIntervalMs: POLL_INTERVAL_MS,
        nextPollInMs,
        pollInFlight: Boolean(pollInFlight),
        lastPollError,
        snapshotCount: Number(countRow?.cnt || 0),
        lanUrls: getLanUrls()
      });
    }

    if (pathname === '/api/latest' && req.method === 'GET') {
      if (!latestSnapshot) {
        await runCollection('initial');
      }
      if (!latestSnapshot) {
        return sendJson(req, res, 503, { error: 'Dados ainda não disponíveis', detail: lastPollError });
      }
      return sendJson(req, res, 200, latestSnapshot);
    }

    if (pathname === '/api/occurrences' && req.method === 'GET') {
      const mun = urlObj.searchParams.get('municipio') || '';
      const bairro = urlObj.searchParams.get('bairro') || '';
      const tipo = urlObj.searchParams.get('tipo') || '';
      const q = urlObj.searchParams.get('q') || '';

      let items = latestOccurrences.items || [];
      if (mun) {
        const mNorm = normalizeName(mun);
        items = items.filter(i => normalizeName(i.m) === mNorm);
      }
      if (bairro) {
        const bNorm = normalizeName(bairro);
        items = items.filter(i => normalizeName(i.b).includes(bNorm));
      }
      if (tipo === 'emergencial') {
        items = items.filter(i => !normalizeName(i.tp).includes('programad') || normalizeName(i.tp).includes('nao programad'));
      } else if (tipo === 'programada') {
        items = items.filter(i => normalizeName(i.tp).includes('programad') && !normalizeName(i.tp).includes('nao programad'));
      }
      if (q) {
        const qNorm = normalizeName(q);
        items = items.filter(i =>
          normalizeName(i.m).includes(qNorm) ||
          normalizeName(i.b).includes(qNorm) ||
          normalizeName(i.n).includes(qNorm) ||
          normalizeName(i.c).includes(qNorm)
        );
      }
      return sendJson(req, res, 200, {
        collectedAt: latestOccurrences.collectedAt,
        enelLastUpdate: latestOccurrences.enelLastUpdate,
        total: items.length,
        items
      });
    }

    if (pathname === '/api/history' && req.method === 'GET') {
      const range = urlObj.searchParams.get('range') || '24h';
      const municipio = urlObj.searchParams.get('municipio') || '';
      return sendJson(req, res, 200, queryHistory(range, municipio));
    }

    if (pathname === '/api/refresh' && req.method === 'POST') {
      const result = await runCollection('manual');
      return sendJson(req, res, result.ok ? 200 : 502, result);
    }

    // Diary endpoints (persistent personal home outage journal)
    if (pathname === '/api/diary' && req.method === 'GET') {
      const rows = db.prepare('SELECT * FROM diary_entries ORDER BY started_at DESC LIMIT 500').all();
      return sendJson(req, res, 200, { entries: rows });
    }

    if (pathname === '/api/diary' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const id = body.id || crypto.randomUUID();
      const now = new Date().toISOString();
      const startedAt = body.started_at || now;
      const endedAt = body.ended_at || null;
      const municipio = String(body.municipio || 'Não informado').trim();
      const bairro = String(body.bairro || '').trim();
      const protocol = String(body.protocol || '').trim();
      const notes = String(body.notes || '').trim();
      const enelAffected = Number(body.enel_affected) || 0;
      const enelCause = String(body.enel_cause || '').trim();
      const enelOcc = String(body.enel_occurrence_num || '').trim();

      db.prepare(`
        INSERT INTO diary_entries (
          id, started_at, ended_at, municipio, bairro, protocol, notes,
          enel_affected, enel_cause, enel_occurrence_num, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          started_at = excluded.started_at,
          ended_at = excluded.ended_at,
          municipio = excluded.municipio,
          bairro = excluded.bairro,
          protocol = excluded.protocol,
          notes = excluded.notes
      `).run(id, startedAt, endedAt, municipio, bairro, protocol, notes, enelAffected, enelCause, enelOcc, now);

      const entry = db.prepare('SELECT * FROM diary_entries WHERE id = ?').get(id);
      return sendJson(req, res, 201, { entry });
    }

    if (pathname.startsWith('/api/diary/') && req.method === 'PATCH') {
      const id = decodeURIComponent(pathname.slice('/api/diary/'.length));
      const body = await readJsonBody(req);
      const existing = db.prepare('SELECT * FROM diary_entries WHERE id = ?').get(id);
      if (!existing) return sendJson(req, res, 404, { error: 'Registro não encontrado' });

      const endedAt = body.ended_at !== undefined ? body.ended_at : existing.ended_at;
      const protocol = body.protocol !== undefined ? String(body.protocol) : existing.protocol;
      const notes = body.notes !== undefined ? String(body.notes) : existing.notes;
      db.prepare('UPDATE diary_entries SET ended_at = ?, protocol = ?, notes = ? WHERE id = ?')
        .run(endedAt, protocol, notes, id);
      const entry = db.prepare('SELECT * FROM diary_entries WHERE id = ?').get(id);
      return sendJson(req, res, 200, { entry });
    }

    if (pathname.startsWith('/api/diary/') && req.method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/diary/'.length));
      db.prepare('DELETE FROM diary_entries WHERE id = ?').run(id);
      return sendJson(req, res, 200, { deleted: id });
    }

    // Favorites endpoints
    if (pathname === '/api/favorites' && req.method === 'GET') {
      const rows = db.prepare('SELECT * FROM favorites ORDER BY created_at ASC').all();
      return sendJson(req, res, 200, { favorites: rows });
    }

    if (pathname === '/api/favorites' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const municipio = String(body.municipio || '').trim();
      const bairro = String(body.bairro || '').trim();
      if (!municipio) return sendJson(req, res, 400, { error: 'municipio obrigatório' });
      const id = body.id || `${normalizeName(municipio)}::${normalizeName(bairro)}`;
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO favorites (id, municipio, bairro, alert_enabled, created_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET alert_enabled = excluded.alert_enabled
      `).run(id, municipio, bairro, body.alert_enabled === false ? 0 : 1, now);
      const fav = db.prepare('SELECT * FROM favorites WHERE id = ?').get(id);
      return sendJson(req, res, 201, { favorite: fav });
    }

    if (pathname.startsWith('/api/favorites/') && req.method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/favorites/'.length));
      db.prepare('DELETE FROM favorites WHERE id = ?').run(id);
      return sendJson(req, res, 200, { deleted: id });
    }

    // Static assets
    return serveStatic(req, res, pathname);
  } catch (err) {
    console.error('[server] Error handling', pathname, err);
    return sendJson(req, res, 500, { error: err.message });
  }
});

loadInitialState();

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('==============================================================');
  console.log('  ⚡ ENEL RJ MONITOR — Servidor Local + SQLite Ativo');
  console.log('==============================================================');
  console.log(`  PC (local):     http://localhost:${PORT}`);
  for (const u of getLanUrls()) {
    console.log(`  Android (Wi-Fi): ${u}`);
  }
  console.log(`  Banco SQLite:   ${DB_PATH}`);
  console.log(`  Atualização:    automática a cada ${Math.round(POLL_INTERVAL_MS / 60000)} minutos`);
  console.log('==============================================================');
  console.log('');

  // Poll immediately if stale (> 4 min) or missing
  if (!latestSnapshot || (Date.now() - lastPollAt) > 4 * 60 * 1000) {
    runCollection('startup');
  }
  setInterval(() => runCollection('scheduled'), POLL_INTERVAL_MS);
});
