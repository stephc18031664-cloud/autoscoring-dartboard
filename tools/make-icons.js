#!/usr/bin/env node
/**
 * Génère les icônes PNG de la PWA (aucune dépendance).
 * Usage : node tools/make-icons.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT_DIR = path.join(__dirname, '..', 'assets', 'icons');

/* ----------------------------- PNG ----------------------------- */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/* ----------------------------- Dessin ----------------------------- */

function mix(a, b, t) { return a + (b - a) * t; }

function drawBoard(size) {
  const SS = 2; // supersampling
  const W = size * SS;
  const cx = W / 2;
  const cy = W / 2;
  const R = W * 0.40;

  const out = Buffer.alloc(size * size * 4);

  const BLACK = [26, 26, 30];
  const CREAM = [232, 220, 192];
  const RED = [200, 16, 46];
  const GREEN = [15, 122, 61];
  const BG_TOP = [22, 34, 58];
  const BG_BOTTOM = [8, 11, 19];

  const ratios = {
    innerBull: 6.35 / 170,
    outerBull: 15.9 / 170,
    tripleInner: 99 / 170,
    tripleOuter: 107 / 170,
    doubleInner: 162 / 170,
    doubleOuter: 1
  };

  const acc = new Float64Array(size * size * 4);

  for (let sy = 0; sy < W; sy++) {
    for (let sx = 0; sx < W; sx++) {
      const dx = sx + 0.5 - cx;
      const dy = sy + 0.5 - cy;
      const r = Math.sqrt(dx * dx + dy * dy);
      let color;

      if (r > R * 1.02) {
        const t = (sy / W);
        color = [mix(BG_TOP[0], BG_BOTTOM[0], t), mix(BG_TOP[1], BG_BOTTOM[1], t), mix(BG_TOP[2], BG_BOTTOM[2], t)];
      } else if (r > R) {
        color = [10, 14, 22];
      } else {
        const norm = r / R;
        let a = Math.atan2(dx, -dy) * 180 / Math.PI;
        if (a < 0) a += 360;
        const index = Math.floor(((a % 360) + 9) % 360 / 18) % 20;
        const even = index % 2 === 0;

        if (norm <= ratios.innerBull) color = RED;
        else if (norm <= ratios.outerBull) color = GREEN;
        else if (norm >= ratios.tripleInner && norm <= ratios.tripleOuter) color = even ? RED : GREEN;
        else if (norm >= ratios.doubleInner && norm <= ratios.doubleOuter) color = even ? RED : GREEN;
        else color = even ? BLACK : CREAM;
      }

      const px = (Math.floor(sy / SS) * size + Math.floor(sx / SS)) * 4;
      acc[px] += color[0];
      acc[px + 1] += color[1];
      acc[px + 2] += color[2];
      acc[px + 3] += 255;
    }
  }

  const n = SS * SS;
  for (let i = 0; i < size * size; i++) {
    out[i * 4] = Math.round(acc[i * 4] / n);
    out[i * 4 + 1] = Math.round(acc[i * 4 + 1] / n);
    out[i * 4 + 2] = Math.round(acc[i * 4 + 2] / n);
    out[i * 4 + 3] = 255;
  }
  return out;
}

fs.mkdirSync(OUT_DIR, { recursive: true });

for (const size of [180, 192, 512]) {
  const rgba = drawBoard(size);
  const png = encodePNG(size, size, rgba);
  const file = path.join(OUT_DIR, `icon-${size}.png`);
  fs.writeFileSync(file, png);
  console.log('écrit', file, png.length + ' octets');
}
