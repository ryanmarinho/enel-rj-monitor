import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const GEO_DIR = path.join(ROOT, 'public', 'geo');
const BAIRROS_DIR = path.join(GEO_DIR, 'bairros');

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'application/json, */*'
};

function sqSegDist(p, p1, p2) {
  let x = p1[0], y = p1[1];
  let dx = p2[0] - x, dy = p2[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) { x = p2[0]; y = p2[1]; }
    else if (t > 0) { x += dx * t; y += dy * t; }
  }
  dx = p[0] - x; dy = p[1] - y;
  return dx * dx + dy * dy;
}

function simplifyDPStep(points, first, last, sqTol, simplified) {
  let maxSqDist = sqTol;
  let index = 0;
  for (let i = first + 1; i < last; i++) {
    const sqDist = sqSegDist(points[i], points[first], points[last]);
    if (sqDist > maxSqDist) {
      index = i;
      maxSqDist = sqDist;
    }
  }
  if (maxSqDist > sqTol) {
    if (index - first > 1) simplifyDPStep(points, first, index, sqTol, simplified);
    simplified.push(points[index]);
    if (last - index > 1) simplifyDPStep(points, index, last, sqTol, simplified);
  }
}

function simplifyRing(ring, tol, decimals) {
  if (!Array.isArray(ring) || ring.length <= 4) {
    return ring.map(([x, y]) => [Number(x.toFixed(decimals)), Number(y.toFixed(decimals))]);
  }
  const sqTol = tol * tol;
  const simplified = [ring[0]];
  simplifyDPStep(ring, 0, ring.length - 1, sqTol, simplified);
  simplified.push(ring[ring.length - 1]);

  const rounded = [];
  for (const pt of simplified) {
    const rx = Number(pt[0].toFixed(decimals));
    const ry = Number(pt[1].toFixed(decimals));
    const prev = rounded[rounded.length - 1];
    if (!prev || prev[0] !== rx || prev[1] !== ry) {
      rounded.push([rx, ry]);
    }
  }
  if (rounded.length < 4) {
    return ring.slice(0, Math.min(ring.length, 5)).map(([x, y]) => [Number(x.toFixed(decimals)), Number(y.toFixed(decimals))]);
  }
  const first = rounded[0];
  const last = rounded[rounded.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    rounded.push([first[0], first[1]]);
  }
  return rounded;
}

function simplifyGeometry(geom, tol, decimals) {
  if (!geom) return geom;
  if (geom.type === 'Polygon') {
    return {
      type: 'Polygon',
      coordinates: geom.coordinates.map(r => simplifyRing(r, tol, decimals))
    };
  }
  if (geom.type === 'MultiPolygon') {
    return {
      type: 'MultiPolygon',
      coordinates: geom.coordinates.map(poly => poly.map(r => simplifyRing(r, tol, decimals)))
    };
  }
  return geom;
}

function computeBBoxCenter(geom) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const visit = (c) => {
    if (typeof c[0] === 'number') {
      if (c[0] < minX) minX = c[0];
      if (c[0] > maxX) maxX = c[0];
      if (c[1] < minY) minY = c[1];
      if (c[1] > maxY) maxY = c[1];
    } else {
      for (const child of c) visit(child);
    }
  };
  if (geom?.coordinates) visit(geom.coordinates);
  if (!Number.isFinite(minX)) return null;
  return [Number(((minY + maxY) / 2).toFixed(4)), Number(((minX + maxX) / 2).toFixed(4))];
}

async function main() {
  fs.mkdirSync(BAIRROS_DIR, { recursive: true });

  console.log('Downloading Enel RJ municipios.geojson...');
  const munRes = await fetch('https://www.enel.com.br/content/dam/enel-br/pt/falta_de_energia_map_municipios.geojson', { headers: HEADERS });
  if (!munRes.ok) throw new Error(`municipios download failed: ${munRes.status}`);
  const munGeo = await munRes.json();

  const munCompact = {
    type: 'FeatureCollection',
    features: munGeo.features.map(f => {
      const p = f.properties || {};
      const cdMun = String(p.CD_MUN ?? p.cd_mun ?? '').trim();
      const nmMun = String(p.NM_MUN ?? p.nm_mun ?? '').trim();
      const geom = simplifyGeometry(f.geometry, 0.0005, 4);
      const center = computeBBoxCenter(geom);
      return {
        type: 'Feature',
        properties: { CD_MUN: cdMun, NM_MUN: nmMun, center },
        geometry: geom
      };
    })
  };

  const munPath = path.join(GEO_DIR, 'municipios.geojson');
  fs.writeFileSync(munPath, JSON.stringify(munCompact));
  console.log(`Saved municipios.geojson: ${munCompact.features.length} features, ${(fs.statSync(munPath).size / 1024).toFixed(1)} KB`);

  console.log('Downloading Enel RJ bairros.geojson (18 MB)...');
  const baiRes = await fetch('https://www.enel.com.br/content/dam/enel-br/pt/falta_de_energia_map_bairros.geojson', { headers: HEADERS });
  if (!baiRes.ok) throw new Error(`bairros download failed: ${baiRes.status}`);
  const baiGeo = await baiRes.json();

  const byMun = new Map();
  let totalBairros = 0;

  for (const f of baiGeo.features) {
    const p = f.properties || {};
    const cdMun = String(p.CD_MUN ?? '').trim();
    const cdLoc = String(p.CD_LOCALIDADE ?? '').trim();
    const nmLoc = String(p.NM_LOCALIDADE ?? '').trim();
    const nmMun = String(p.NM_MUN ?? '').trim();
    if (!cdMun) continue;
    const geom = simplifyGeometry(f.geometry, 0.00025, 4);
    const feat = {
      type: 'Feature',
      properties: {
        CD_MUN: cdMun,
        NM_MUN: nmMun,
        CD_LOCALIDADE: cdLoc,
        NM_LOCALIDADE: nmLoc
      },
      geometry: geom
    };
    if (!byMun.has(cdMun)) byMun.set(cdMun, []);
    byMun.get(cdMun).push(feat);
    totalBairros++;
  }

  let totalBytes = 0;
  const index = {};
  for (const [cdMun, features] of byMun.entries()) {
    const outPath = path.join(BAIRROS_DIR, `${cdMun}.geojson`);
    const payload = JSON.stringify({ type: 'FeatureCollection', features });
    fs.writeFileSync(outPath, payload);
    totalBytes += Buffer.byteLength(payload);
    index[cdMun] = features.length;
  }

  fs.writeFileSync(path.join(GEO_DIR, 'bairros-index.json'), JSON.stringify(index));
  console.log(`Split ${totalBairros} bairros across ${byMun.size} municipalities. Total size: ${(totalBytes / 1024).toFixed(1)} KB (was 18,340 KB!)`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
