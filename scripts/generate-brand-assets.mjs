import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

const ROOT = resolve(import.meta.dirname, '..');
const PUBLIC_DIR = join(ROOT, 'public');
const EXT_ICONS_DIR = join(ROOT, 'extension', 'icons');

// Canonical B03-R3.1 Sculpted Signature SVG paths (1024x1024 master coordinate grid)
const SYMBOL_MASTER_D =
  'M 194 136 L 584.69 136 L 226 888 L 194 888 Z ' +
  'M 637.87 136 L 755.63 136 C 803.37 136 830 162.63 830 210.37 L 830 283.68 A 14 14 0 0 1 816 297.68 L 612.75 297.68 C 603.76 297.68 598.75 302.69 598.75 311.68 L 598.75 394.98 C 598.75 403.96 603.76 408.98 612.75 408.98 L 765.12 408.98 A 14 14 0 0 1 779.12 422.98 L 779.12 540.86 A 14 14 0 0 1 765.12 554.86 L 612.75 554.86 C 603.76 554.86 598.75 559.88 598.75 568.86 L 598.75 888 L 279.18 888 Z';

const SYMBOL_FAVICON_D =
  'M 194 136 L 594.69 136 L 236 888 L 194 888 Z ' +
  'M 667.81 136 L 758.39 136 C 804.36 136 830 161.64 830 207.61 L 830 287.66 A 4 4 0 0 1 826 291.66 L 621.56 291.66 L 621.56 429.28 L 775.12 429.28 A 4 4 0 0 1 779.12 433.28 L 779.12 567.41 A 4 4 0 0 1 775.12 571.41 L 621.56 571.41 L 621.56 888 L 309.12 888 Z';

// Canonical outlined Inter Medium wordmark (`framely`, viewBox 0 0 1000.4 358.15)
const WORDMARK_D =
  'M 62.44 125.16 L 98.57 125.16 L 98.57 151.04 L 62.44 151.04 L 62.44 286.75 L 30.64 286.75 L 30.64 151.04 L 0 151.04 L 0 125.16 L 30.64 125.16 L 30.64 106.66 Q 30.64 91.63 37.36 81.52 Q 44.08 71.40 55.07 66.34 Q 66.05 61.28 78.77 61.28 L 78.77 61.28 Q 88.45 61.28 95.32 62.87 Q 102.18 64.46 105.36 65.62 L 105.36 65.62 L 97.99 91.34 Q 95.68 90.62 92.28 89.83 Q 88.89 89.03 83.83 89.03 L 83.83 89.03 Q 72.56 89.03 67.5 94.67 Q 62.44 100.30 62.44 111 L 62.44 111 L 62.44 125.16 Z ' +
  'M 148.66 286.75 L 116.87 286.75 L 116.87 125.16 L 147.65 125.16 L 147.65 151.18 L 149.39 151.18 Q 153.87 137.88 165 130.37 Q 176.12 122.85 190.29 122.85 L 190.29 122.85 Q 193.32 122.85 197.23 123.07 Q 201.13 123.29 203.73 123.72 L 203.73 123.72 L 203.73 154.07 Q 202 153.49 197.08 152.91 Q 192.17 152.34 187.11 152.34 L 187.11 152.34 Q 176.12 152.34 167.31 156.96 Q 158.49 161.59 153.58 169.75 Q 148.66 177.92 148.66 188.61 L 148.66 188.61 L 148.66 286.75 Z ' +
  'M 266.05 290.36 L 266.05 290.36 Q 250.73 290.36 238.3 284.65 Q 225.87 278.95 218.65 267.96 Q 211.42 256.98 211.42 241.08 L 211.42 241.08 Q 211.42 227.35 216.7 218.53 Q 221.97 209.71 231.01 204.51 Q 240.04 199.31 251.1 196.71 Q 262.15 194.11 273.57 192.80 L 273.57 192.80 Q 287.88 191.07 296.84 189.99 Q 305.8 188.90 310.06 186.37 Q 314.33 183.84 314.33 178.21 L 314.33 178.21 L 314.33 177.34 Q 314.33 168.23 310.86 162.02 Q 307.39 155.80 300.52 152.41 Q 293.66 149.01 283.4 149.01 L 283.4 149.01 Q 272.85 149.01 265.26 152.26 Q 257.67 155.52 252.97 160.57 Q 248.28 165.63 245.96 171.13 L 245.96 171.13 L 216.05 163.32 Q 221.54 148.87 231.8 140.05 Q 242.06 131.23 255.36 127.19 Q 268.66 123.14 282.82 123.14 L 282.82 123.14 Q 292.65 123.14 303.63 125.45 Q 314.62 127.77 324.3 133.84 Q 333.98 139.91 340.05 150.89 Q 346.12 161.88 346.12 179.51 L 346.12 179.51 L 346.12 286.75 L 315.34 286.75 L 315.34 264.64 L 313.75 264.64 Q 310.57 270.85 304.36 276.78 Q 298.14 282.70 288.67 286.53 Q 279.21 290.36 266.05 290.36 Z M 273.14 264.78 L 273.14 264.78 Q 286.14 264.78 295.39 259.72 Q 304.64 254.66 309.56 246.28 Q 314.47 237.90 314.47 228.50 L 314.47 228.50 L 314.47 207.84 Q 312.74 209.57 307.9 210.94 Q 303.05 212.32 296.84 213.40 Q 290.62 214.48 284.84 215.21 Q 279.06 215.93 275.3 216.36 L 275.3 216.36 Q 266.34 217.52 258.9 220.27 Q 251.46 223.01 247.05 228.07 Q 242.64 233.13 242.64 241.51 L 242.64 241.51 Q 242.64 249.17 246.61 254.38 Q 250.59 259.58 257.38 262.18 Q 264.18 264.78 273.14 264.78 Z ' +
  'M 412.46 286.75 L 380.66 286.75 L 380.66 125.16 L 410.87 125.16 L 411.59 155.23 Q 414.77 146.41 419.98 140.05 L 419.98 140.05 Q 427.2 131.23 436.89 126.83 Q 446.57 122.42 457.12 122.42 L 457.12 122.42 Q 474.75 122.42 485.59 133.26 L 485.59 133.26 Q 494.26 142.07 498.46 156.24 L 498.46 156.24 Q 501.64 147.71 507.13 141.21 L 507.13 141.21 Q 514.93 131.96 525.99 127.19 Q 537.05 122.42 549.62 122.42 L 549.62 122.42 Q 563.93 122.42 575.56 128.63 Q 587.2 134.85 593.99 147.13 Q 600.78 159.42 600.78 177.77 L 600.78 177.77 L 600.78 286.75 L 568.99 286.75 L 568.99 180.95 Q 568.99 164.77 559.95 157.54 Q 550.92 150.31 538.64 150.31 L 538.64 150.31 Q 528.66 150.31 521.44 154.50 Q 514.21 158.70 510.31 166.14 Q 506.41 173.58 506.41 183.27 L 506.41 183.27 L 506.41 286.75 L 475.04 286.75 L 475.04 178.93 Q 475.04 165.92 466.73 158.12 Q 458.42 150.31 445.56 150.31 L 445.56 150.31 Q 436.74 150.31 429.15 154.43 Q 421.57 158.55 417.01 166.57 Q 412.46 174.59 412.46 186.30 L 412.46 186.30 L 412.46 286.75 Z ' +
  'M 703.85 290.07 L 703.85 290.07 Q 680 290.07 662.66 279.81 Q 645.31 269.55 635.99 250.91 Q 626.67 232.26 626.67 207.11 L 626.67 207.11 Q 626.67 182.25 635.85 163.32 Q 645.02 144.39 661.79 133.76 Q 678.56 123.14 701.1 123.14 L 701.1 123.14 Q 714.98 123.14 727.84 127.69 Q 740.7 132.25 750.97 141.93 Q 761.23 151.61 767.23 167.01 Q 773.22 182.40 773.22 204.37 L 773.22 204.37 L 773.22 215.64 L 658.61 215.64 Q 659.19 230.24 664.39 240.50 L 664.39 240.50 Q 670.03 252.06 680.29 257.92 Q 690.55 263.77 704.14 263.77 L 704.14 263.77 Q 713.1 263.77 720.33 261.24 Q 727.55 258.71 732.83 253.58 Q 738.1 248.45 740.85 240.93 L 740.85 240.93 L 770.77 248.02 Q 766.86 260.45 757.69 269.98 Q 748.51 279.52 734.85 284.80 Q 721.19 290.07 703.85 290.07 Z M 658.76 191.94 L 658.76 191.94 L 741.72 191.94 Q 740.7 181.82 737.38 173.44 L 737.38 173.44 Q 732.76 162.16 723.72 155.80 Q 714.69 149.45 701.1 149.45 L 701.1 149.45 Q 687.66 149.45 678.12 155.95 Q 668.58 162.45 663.67 173.00 L 663.67 173.00 Q 659.48 181.82 658.76 191.94 Z ' +
  'M 798.67 71.40 L 830.47 71.40 L 830.47 286.75 L 798.67 286.75 L 798.67 71.40 Z ' +
  'M 856.01 344.85 L 856.01 344.85 L 863.82 318.98 L 867.43 319.85 Q 875.67 322.02 882.24 321.00 Q 888.82 319.99 893.66 314.86 Q 898.5 309.73 901.39 299.32 L 901.39 299.32 L 904.86 287.47 L 843.44 125.16 L 877.84 125.16 L 909.78 216.94 Q 915.13 232.26 918.74 247.44 L 918.74 247.44 Q 920.04 253.36 921.48 259.29 L 921.48 259.29 Q 923.07 253.36 924.66 247.29 L 924.66 247.29 Q 928.42 232.12 933.77 216.94 L 933.77 216.94 L 966.29 125.16 L 1000.4 125.16 L 930.16 309.15 Q 925.24 322.16 918.09 330.83 Q 910.93 339.50 901.11 343.91 Q 891.28 348.32 878.27 348.32 L 878.27 348.32 Q 870.75 348.32 864.83 347.24 Q 858.9 346.15 856.01 344.85 Z';

// Canonical tokens (Obsidian #0C0C0E, Periwinkle #596FC9, Porcelain #F7F7F5, Graphite #242429, Titanium #A8A8B3)
const COL_OBSIDIAN = [12, 12, 14];
const COL_GRAPHITE = [36, 36, 41];
const COL_PERIWINKLE = [89, 111, 201];
const COL_PORCELAIN = [247, 247, 245];
const COL_TITANIUM = [168, 168, 179];
const COL_WHITE = [255, 255, 255];

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIco(pngBuffers) {
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  const entries = [];
  let offset = 6 + count * 16;
  for (const { size, png } of pngBuffers) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }
  return Buffer.concat([header, ...entries, ...pngBuffers.map((p) => p.png)]);
}

function blendPixelOver(buf, w, h, x, y, r, g, b, alpha) {
  if (x < 0 || y < 0 || x >= w || y >= h || alpha <= 0) return;
  const idx = (y * w + x) * 4;
  const sa = Math.min(1, alpha);
  const da = buf[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * sa + buf[idx] * da * (1 - sa)) / outA);
  buf[idx + 1] = Math.round((g * sa + buf[idx + 1] * da * (1 - sa)) / outA);
  buf[idx + 2] = Math.round((b * sa + buf[idx + 2] * da * (1 - sa)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function fillRoundedRect(buf, w, h, rx, ry, rw, rh, radius, rgb, alpha = 1) {
  const x0 = Math.max(0, Math.floor(rx));
  const y0 = Math.max(0, Math.floor(ry));
  const x1 = Math.min(w - 1, Math.ceil(rx + rw));
  const y1 = Math.min(h - 1, Math.ceil(ry + rh));
  const rad = Math.min(radius, rw / 2, rh / 2);
  const [cr, cg, cb] = rgb;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const dx = px < rx + rad ? rx + rad - px : px > rx + rw - rad ? px - (rx + rw - rad) : 0;
      const dy = py < ry + rad ? ry + rad - py : py > ry + rh - rad ? py - (ry + rh - rad) : 0;
      const dist = Math.hypot(dx, dy);
      if (dist <= rad + 0.5) {
        const cov = dx === 0 || dy === 0
          ? Math.max(0, Math.min(1, Math.min(px - rx, rx + rw - px, py - ry, ry + rh - py) + 0.5))
          : Math.max(0, Math.min(1, rad + 0.5 - dist));
        blendPixelOver(buf, w, h, x, y, cr, cg, cb, alpha * cov);
      }
    }
  }
}

function strokeRoundedRect(buf, w, h, rx, ry, rw, rh, radius, thickness, rgb, alpha = 1) {
  const x0 = Math.max(0, Math.floor(rx - 1));
  const y0 = Math.max(0, Math.floor(ry - 1));
  const x1 = Math.min(w - 1, Math.ceil(rx + rw + 1));
  const y1 = Math.min(h - 1, Math.ceil(ry + rh + 1));
  const rad = Math.min(radius, rw / 2, rh / 2);
  const [cr, cg, cb] = rgb;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const cx = Math.max(rx + rad, Math.min(rx + rw - rad, px));
      const cy = Math.max(ry + rad, Math.min(ry + rh - rad, py));
      const dx = Math.abs(px - cx);
      const dy = Math.abs(py - cy);
      let sdf;
      if (px >= rx + rad && px <= rx + rw - rad && (py < ry + rad || py > ry + rh - rad)) {
        sdf = py < ry + rh / 2 ? ry - py : py - (ry + rh);
      } else if (py >= ry + rad && py <= ry + rh - rad && (px < rx + rad || px > rx + rw - rad)) {
        sdf = px < rx + rw / 2 ? rx - px : px - (rx + rw);
      } else if (px > rx + rad && px < rx + rw - rad && py > ry + rad && py < ry + rh - rad) {
        sdf = -Math.min(px - rx, rx + rw - px, py - ry, ry + rh - py);
      } else {
        sdf = Math.hypot(dx, dy) - rad;
      }
      if (sdf <= 0.5 && sdf >= -thickness - 0.5) {
        const covOuter = Math.max(0, Math.min(1, 0.5 - sdf));
        const covInner = Math.max(0, Math.min(1, sdf + thickness + 0.5));
        const cov = Math.min(covOuter, covInner);
        if (cov > 0) blendPixelOver(buf, w, h, x, y, cr, cg, cb, alpha * cov);
      }
    }
  }
}

// Parse SVG path d (supports M, L, Q, C, A, Z) into closed polyline polygons
function flattenSvgPath(d) {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)/g) ?? [];
  const polygons = [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let poly = [];

  const isCmd = (tok) => /^[a-zA-Z]$/.test(tok);
  const num = () => parseFloat(tokens[i++]);

  let cmd = '';
  while (i < tokens.length) {
    if (isCmd(tokens[i])) cmd = tokens[i++];
    switch (cmd) {
      case 'M': {
        if (poly.length >= 2) polygons.push(poly);
        cx = num();
        cy = num();
        sx = cx;
        sy = cy;
        poly = [[cx, cy]];
        cmd = 'L';
        break;
      }
      case 'L': {
        cx = num();
        cy = num();
        poly.push([cx, cy]);
        break;
      }
      case 'Q': {
        const x1 = num();
        const y1 = num();
        const x2 = num();
        const y2 = num();
        const steps = 14;
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const u = 1 - t;
          poly.push([
            u * u * cx + 2 * u * t * x1 + t * t * x2,
            u * u * cy + 2 * u * t * y1 + t * t * y2,
          ]);
        }
        cx = x2;
        cy = y2;
        break;
      }
      case 'C': {
        const x1 = num();
        const y1 = num();
        const x2 = num();
        const y2 = num();
        const x3 = num();
        const y3 = num();
        const steps = 18;
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const u = 1 - t;
          poly.push([
            u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
            u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
          ]);
        }
        cx = x3;
        cy = y3;
        break;
      }
      case 'A': {
        let rx = Math.abs(num());
        let ry = Math.abs(num());
        const rotDeg = num();
        const largeArc = num() !== 0;
        const sweep = num() !== 0;
        const x2 = num();
        const y2 = num();
        if (rx === 0 || ry === 0) {
          cx = x2;
          cy = y2;
          poly.push([cx, cy]);
          break;
        }
        const phi = (rotDeg * Math.PI) / 180;
        const cosP = Math.cos(phi);
        const sinP = Math.sin(phi);
        const dx2 = (cx - x2) / 2;
        const dy2 = (cy - y2) / 2;
        const x1p = cosP * dx2 + sinP * dy2;
        const y1p = -sinP * dx2 + cosP * dy2;
        const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
        if (lambda > 1) {
          const sr = Math.sqrt(lambda);
          rx *= sr;
          ry *= sr;
        }
        const rx2 = rx * rx;
        const ry2 = ry * ry;
        const sign = largeArc === sweep ? -1 : 1;
        const sq = Math.max(
          0,
          (rx2 * ry2 - rx2 * y1p * y1p - ry2 * x1p * x1p) / (rx2 * y1p * y1p + ry2 * x1p * x1p)
        );
        const coef = sign * Math.sqrt(sq);
        const cxp = coef * ((rx * y1p) / ry);
        const cyp = coef * -((ry * x1p) / rx);
        const centerX = cosP * cxp - sinP * cyp + (cx + x2) / 2;
        const centerY = sinP * cxp + cosP * cyp + (cy + y2) / 2;
        const angle = (ux, uy, vx, vy) => {
          const dot = ux * vx + uy * vy;
          const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
          const a = Math.acos(Math.max(-1, Math.min(1, dot / len)));
          return ux * vy - uy * vx < 0 ? -a : a;
        };
        const t1 = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
        let dt = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
        if (!sweep && dt > 0) dt -= Math.PI * 2;
        if (sweep && dt < 0) dt += Math.PI * 2;
        const steps = Math.max(8, Math.ceil((Math.abs(dt) / (Math.PI / 2)) * 12));
        for (let s = 1; s <= steps; s++) {
          const theta = t1 + (dt * s) / steps;
          const ex = rx * Math.cos(theta);
          const ey = ry * Math.sin(theta);
          poly.push([cosP * ex - sinP * ey + centerX, sinP * ex + cosP * ey + centerY]);
        }
        cx = x2;
        cy = y2;
        break;
      }
      case 'Z':
      case 'z': {
        if (poly.length >= 2) polygons.push(poly);
        cx = sx;
        cy = sy;
        poly = [];
        break;
      }
      default:
        i++;
        break;
    }
  }
  if (poly.length >= 2) polygons.push(poly);
  return polygons;
}

// Supersampled scanline nonzero-winding rasterizer for vector paths
function fillPathTransformed(buf, w, h, d, scale, tx, ty, rgb, alpha = 1, ss = 4) {
  const polys = flattenSvgPath(d).map((pts) => pts.map(([x, y]) => [x * scale + tx, y * scale + ty]));
  let minY = h;
  let maxY = 0;
  let minX = w;
  let maxX = 0;
  for (const pts of polys) {
    for (const [x, y] of pts) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(h - 1, Math.ceil(maxY));
  const xStart = Math.max(0, Math.floor(minX));
  const xEnd = Math.min(w - 1, Math.ceil(maxX));
  if (xStart > xEnd || yStart > yEnd) return;

  const edges = [];
  for (const pts of polys) {
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      if (y1 === y2) continue;
      edges.push(y1 < y2 ? { y0: y1, y1: y2, x0: x1, dx: (x2 - x1) / (y2 - y1), dir: 1 } : { y0: y2, y1: y1, x0: x2, dx: (x1 - x2) / (y1 - y2), dir: -1 });
    }
  }

  const rowWidth = xEnd - xStart + 1;
  const counts = new Float32Array(rowWidth);
  const [cr, cg, cb] = rgb;
  const invSamples = 1 / (ss * ss);

  for (let y = yStart; y <= yEnd; y++) {
    counts.fill(0);
    for (let sy = 0; sy < ss; sy++) {
      const scanY = y + (sy + 0.5) / ss;
      const xs = [];
      for (let e = 0; e < edges.length; e++) {
        const ed = edges[e];
        if (scanY >= ed.y0 && scanY < ed.y1) {
          xs.push([ed.x0 + (scanY - ed.y0) * ed.dx, ed.dir]);
        }
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a[0] - b[0]);

      let winding = 0;
      for (let k = 0; k < xs.length - 1; k++) {
        winding += xs[k][1];
        if (winding !== 0) {
          const rx0 = Math.max(xStart, Math.floor(xs[k][0]));
          const rx1 = Math.min(xEnd, Math.floor(xs[k + 1][0]));
          for (let px = rx0; px <= rx1; px++) {
            const left = Math.max(px, xs[k][0]);
            const right = Math.min(px + 1, xs[k + 1][0]);
            if (right > left) counts[px - xStart] += (right - left) * ss;
          }
        }
      }
    }
    for (let px = xStart; px <= xEnd; px++) {
      const cov = Math.min(1, counts[px - xStart] * invSamples);
      if (cov > 0) blendPixelOver(buf, w, h, px, y, cr, cg, cb, alpha * cov);
    }
  }
}

function generateAppIcon(size, opts = {}) {
  const { maskable = false, periwinkleTile = false, transparentCorners = true } = opts;
  const buf = Buffer.alloc(size * size * 4);
  if (!transparentCorners || maskable) {
    const bg = periwinkleTile ? COL_PERIWINKLE : COL_OBSIDIAN;
    for (let i = 0; i < buf.length; i += 4) {
      buf[i] = bg[0];
      buf[i + 1] = bg[1];
      buf[i + 2] = bg[2];
      buf[i + 3] = 255;
    }
  }

  if (!maskable) {
    const rad = Math.round(size * 0.225);
    const tileRgb = periwinkleTile ? COL_PERIWINKLE : COL_OBSIDIAN;
    fillRoundedRect(buf, size, size, 0, 0, size, size, rad, tileRgb, 1);
    if (!periwinkleTile && size >= 48) {
      strokeRoundedRect(buf, size, size, 1, 1, size - 2, size - 2, rad - 1, Math.max(1, size * 0.006), COL_GRAPHITE, 1);
    }
  }

  // Optical occupancy: 60% height for standard Obsidian icon, 52% within maskable safe zone, 87% favicon tile
  const useFavicon = periwinkleTile || size <= 48;
  const pathD = useFavicon ? SYMBOL_FAVICON_D : SYMBOL_MASTER_D;
  const scale = periwinkleTile
    ? (size * 0.87149) / 1024
    : maskable
      ? (size * 0.68) / 1024
      : (size * 0.816) / 1024;
  const tx = (size - 1024 * scale) / 2;
  const ty = (size - 1024 * scale) / 2;
  const markRgb = periwinkleTile ? COL_WHITE : COL_PERIWINKLE;
  fillPathTransformed(buf, size, size, pathD, scale, tx, ty, markRgb, 1, size <= 48 ? 8 : 4);

  return encodePngRgba(size, size, buf);
}

// Lightweight crisp 5x7 UI micro-label bitmap helper for secondary uppercase pill captions
const FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10001', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  W: ['10001', '10001', '10001', '10001', '10101', '11011', '10001'],
  Y: ['10001', '01010', '00100', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '4': ['00110', '01010', '10010', '11111', '00010', '00010', '00010'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '%': ['11001', '11010', '00100', '00100', '01011', '10011', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
};

function drawBitmapText(buf, w, h, text, startX, startY, scale, rgb, alpha = 1) {
  let cursorX = startX;
  for (const ch of text.toUpperCase()) {
    const glyph = FONT_5X7[ch] || FONT_5X7[' '];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row][col] === '1') {
          fillRoundedRect(buf, w, h, cursorX + col * scale, startY + row * scale, scale, scale, 0, rgb, alpha);
        }
      }
    }
    cursorX += 6 * scale;
  }
}

function generateOgImage() {
  const W = 1200;
  const H = 630;
  const buf = Buffer.alloc(W * H * 4);

  // Restrained Obsidian studio canvas with subtle single Periwinkle upper-right ambient falloff
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      const dist = Math.hypot((x - 980) / 560, (y - 110) / 420);
      const glow = Math.max(0, 1 - dist);
      const g2 = glow * glow;
      buf[idx] = Math.round(COL_OBSIDIAN[0] + g2 * 22);
      buf[idx + 1] = Math.round(COL_OBSIDIAN[1] + g2 * 28);
      buf[idx + 2] = Math.round(COL_OBSIDIAN[2] + g2 * 56);
      buf[idx + 3] = 255;
    }
  }

  // Framing border & clean editorial split card
  const fx = 72;
  const fy = 66;
  const fw = 1056;
  const fh = 498;
  fillRoundedRect(buf, W, H, fx, fy, fw, fh, 24, [18, 18, 22], 0.96);
  strokeRoundedRect(buf, W, H, fx, fy, fw, fh, 24, 1.5, COL_GRAPHITE, 1);

  // Canonical B03-R3.1 Standard Lockup centered at upper-left focal anchor
  const lockupScale = 0.44;
  fillPathTransformed(buf, W, H, SYMBOL_MASTER_D, 0.53341 * lockupScale, fx + 72 - 39.48 * lockupScale, fy + 114 - 24.11 * lockupScale, COL_PERIWINKLE, 1, 4);
  fillPathTransformed(buf, W, H, WORDMARK_D, lockupScale, fx + 72 + 495.25 * lockupScale, fy + 114 + 69.93 * lockupScale, COL_PORCELAIN, 1, 4);

  // Precision divider & structured capability pills
  fillRoundedRect(buf, W, H, fx + 72, fy + 332, 180, 2, 1, COL_PERIWINKLE, 0.85);
  drawBitmapText(buf, W, H, 'LOCAL-FIRST SCREEN STUDIO', fx + 72, fy + 356, 3, COL_PORCELAIN, 0.95);
  drawBitmapText(buf, W, H, '100% CLIENT-SIDE . 4K60 MP4 . ZERO WATERMARKS', fx + 72, fy + 394, 2.2, COL_TITANIUM, 0.9);

  // Domain pill
  fillRoundedRect(buf, W, H, fx + 72, fy + 432, 232, 34, 17, COL_PERIWINKLE, 1);
  drawBitmapText(buf, W, H, 'FRAMELY.WORKS', fx + 104, fy + 442, 2.2, COL_WHITE, 1);

  // Right-side sculptural monogram emblem watermark
  fillPathTransformed(buf, W, H, SYMBOL_MASTER_D, 0.34, fx + fw - 336, fy + 108, COL_PERIWINKLE, 0.14, 3);
  strokeRoundedRect(buf, W, H, fx + fw - 320, fy + 76, 250, 346, 16, 1.2, COL_GRAPHITE, 0.9);

  return encodePngRgba(W, H, buf);
}

const favicon16 = generateAppIcon(16, { periwinkleTile: true, transparentCorners: true });
const favicon32 = generateAppIcon(32, { periwinkleTile: true, transparentCorners: true });
const favicon48 = generateAppIcon(48, { periwinkleTile: true, transparentCorners: true });

const outputs = [
  [join(PUBLIC_DIR, 'og-image.png'), generateOgImage()],
  [join(PUBLIC_DIR, 'icon-192.png'), generateAppIcon(192)],
  [join(PUBLIC_DIR, 'icon-512.png'), generateAppIcon(512)],
  [join(PUBLIC_DIR, 'icon-maskable-192.png'), generateAppIcon(192, { maskable: true })],
  [join(PUBLIC_DIR, 'icon-maskable-512.png'), generateAppIcon(512, { maskable: true })],
  [join(PUBLIC_DIR, 'apple-touch-icon.png'), generateAppIcon(180, { transparentCorners: false })],
  [
    join(PUBLIC_DIR, 'favicon.ico'),
    encodeIco([
      { size: 16, png: favicon16 },
      { size: 32, png: favicon32 },
      { size: 48, png: favicon48 },
    ]),
  ],
  [join(EXT_ICONS_DIR, 'icon-16.png'), favicon16],
  [join(EXT_ICONS_DIR, 'icon-48.png'), favicon48],
  [join(EXT_ICONS_DIR, 'icon-128.png'), generateAppIcon(128)],
];

for (const [dest, bytes] of outputs) {
  mkdirSync(dirname(dest), { recursive: true });
  const label = dest.replace(`${ROOT}\\`, '').replace(`${ROOT}/`, '').replace(/\\/g, '/');
  if (existsSync(dest) && readFileSync(dest).equals(Buffer.from(bytes))) {
    console.log(`Unchanged ${label} (${bytes.length} bytes)`);
    continue;
  }
  writeFileSync(dest, bytes);
  console.log(`Generated ${label} (${bytes.length} bytes)`);
}
