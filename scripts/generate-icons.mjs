import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICONS_DIR = path.resolve(__dirname, '..', 'public', 'icons');
fs.mkdirSync(ICONS_DIR, { recursive: true });

// Write crisp vector SVG icon
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0B3B8C"/>
      <stop offset="100%" stop-color="#1D63DC"/>
    </linearGradient>
    <linearGradient id="bolt" x1="0" y1="0" x2="0.6" y2="1">
      <stop offset="0%" stop-color="#FFE066"/>
      <stop offset="100%" stop-color="#FF9F1C"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)"/>
  <circle cx="256" cy="256" r="184" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="14"/>
  <path d="M286 92L152 280h94l-26 140 140-196h-96l22-132z" fill="url(#bolt)" stroke="#FFFFFF" stroke-width="10" stroke-linejoin="round"/>
</svg>`;
fs.writeFileSync(path.join(ICONS_DIR, 'icon.svg'), svg);

// Pure Node PNG generator for Android PWA installability (192x192 & 512x512)
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const body = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function generatePngIcon(size, outFile) {
  const boltPoly = [
    [286 / 512, 92 / 512],
    [152 / 512, 280 / 512],
    [246 / 512, 280 / 512],
    [220 / 512, 420 / 512],
    [360 / 512, 224 / 512],
    [264 / 512, 224 / 512]
  ];

  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowOff = y * (size * 4 + 1);
    raw[rowOff] = 0; // filter none
    const ny = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size;
      const px = rowOff + 1 + x * 4;

      // Gradient blue background
      const t = (nx + ny) * 0.5;
      let r = Math.round(11 + (29 - 11) * t);
      let g = Math.round(59 + (99 - 59) * t);
      let b = Math.round(140 + (220 - 140) * t);
      let a = 255;

      // Subtle ring
      const dx = nx - 0.5, dy = ny - 0.5;
      const dist = Math.hypot(dx, dy);
      if (Math.abs(dist - 0.36) < 0.015) {
        r = Math.min(255, r + 35);
        g = Math.min(255, g + 40);
        b = Math.min(255, b + 35);
      }

      // Lightning bolt
      if (pointInPoly(nx, ny, boltPoly)) {
        const bt = Math.min(1, Math.max(0, (ny - 0.18) / 0.65));
        r = 255;
        g = Math.round(224 + (159 - 224) * bt);
        b = Math.round(102 + (28 - 102) * bt);
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw, { level: 9 });
  const png = Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
  fs.writeFileSync(outFile, png);
}

generatePngIcon(192, path.join(ICONS_DIR, 'icon-192.png'));
generatePngIcon(512, path.join(ICONS_DIR, 'icon-512.png'));
console.log('Generated icon.svg, icon-192.png, icon-512.png');
