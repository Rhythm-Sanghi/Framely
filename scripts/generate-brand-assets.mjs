import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

const ROOT = resolve(import.meta.dirname, '..');
const PUBLIC_DIR = join(ROOT, 'public');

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
    raw[rowStart] = 0; // filter type 0 (None)
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blendPixel(buf, w, h, x, y, r, g, b, alpha) {
  if (x < 0 || y < 0 || x >= w || y >= h || alpha <= 0) return;
  const idx = (y * w + x) * 4;
  const a = Math.min(1, alpha);
  const inv = 1 - a;
  buf[idx] = Math.round(buf[idx] * inv + r * a);
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * a);
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * a);
  buf[idx + 3] = 255;
}

function fillRoundedRect(buf, w, h, rx, ry, rw, rh, radius, colorFn) {
  const x0 = Math.max(0, Math.floor(rx));
  const y0 = Math.max(0, Math.floor(ry));
  const x1 = Math.min(w - 1, Math.ceil(rx + rw));
  const y1 = Math.min(h - 1, Math.ceil(ry + rh));
  const rad = Math.min(radius, rw / 2, rh / 2);

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const cx = x < rx + rad ? rx + rad - x : x > rx + rw - rad ? x - (rx + rw - rad) : 0;
      const cy = y < ry + rad ? ry + rad - y : y > ry + rh - rad ? y - (ry + rh - rad) : 0;
      const dist = Math.hypot(cx, cy);
      if (dist <= rad + 0.7) {
        const cov = cx === 0 || cy === 0 ? 1 : Math.max(0, Math.min(1, rad + 0.7 - dist));
        const [r, g, b, a] = colorFn(x, y);
        blendPixel(buf, w, h, x, y, r, g, b, a * cov);
      }
    }
  }
}

function fillCircle(buf, w, h, cx, cy, r, cr, cg, cb, ca = 1) {
  const x0 = Math.max(0, Math.floor(cx - r - 1));
  const y0 = Math.max(0, Math.floor(cy - r - 1));
  const x1 = Math.min(w - 1, Math.ceil(cx + r + 1));
  const y1 = Math.min(h - 1, Math.ceil(cy + r + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= r + 0.7) {
        const cov = Math.max(0, Math.min(1, r + 0.7 - d));
        blendPixel(buf, w, h, x, y, cr, cg, cb, ca * cov);
      }
    }
  }
}

// Compact 5x7 crisp pixel font for social card headline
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
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10001', '10101', '11011', '10001'],
  X: ['10001', '01010', '00100', '00100', '00100', '01010', '10001'],
  Y: ['10001', '01010', '00100', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '%': ['11001', '11010', '00100', '00100', '01011', '10011', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
};

function drawBitmapText(buf, w, h, text, startX, startY, scale, r, g, b, alpha = 1) {
  let cursorX = startX;
  for (const ch of text.toUpperCase()) {
    const glyph = FONT_5X7[ch] || FONT_5X7[' '];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row][col] === '1') {
          fillRoundedRect(
            buf,
            w,
            h,
            cursorX + col * scale,
            startY + row * scale,
            scale,
            scale,
            0,
            () => [r, g, b, alpha]
          );
        }
      }
    }
    cursorX += 6 * scale;
  }
}

function generateAppIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = 9;
    buf[i + 1] = 9;
    buf[i + 2] = 11;
    buf[i + 3] = 255;
  }

  const rad = Math.round(size * 0.22);
  fillRoundedRect(buf, size, size, 0, 0, size, size, rad, (x, y) => {
    const t = (x + y) / (size * 2);
    return [
      Math.round(99 + (147 - 99) * t),
      Math.round(102 + (51 - 102) * t),
      Math.round(241 + (234 - 241) * t),
      1,
    ];
  });

  // Outer monitor bezel
  const bx = Math.round(size * 0.21);
  const by = Math.round(size * 0.28);
  const bw = Math.round(size * 0.58);
  const bh = Math.round(size * 0.39);
  const stroke = Math.max(4, Math.round(size * 0.062));
  fillRoundedRect(buf, size, size, bx, by, bw, bh, Math.round(size * 0.08), () => [255, 255, 255, 0.96]);
  fillRoundedRect(
    buf,
    size,
    size,
    bx + stroke,
    by + stroke,
    bw - stroke * 2,
    bh - stroke * 2,
    Math.round(size * 0.045),
    (x, y) => {
      const t = (x + y) / (size * 2);
      return [
        Math.round(99 + (147 - 99) * t),
        Math.round(102 + (51 - 102) * t),
        Math.round(241 + (234 - 241) * t),
        1,
      ];
    }
  );
  fillCircle(buf, size, size, size / 2, by + bh / 2, Math.round(size * 0.082), 255, 255, 255, 0.98);
  fillRoundedRect(
    buf,
    size,
    size,
    Math.round(size * 0.36),
    Math.round(size * 0.74),
    Math.round(size * 0.28),
    stroke,
    stroke / 2,
    () => [255, 255, 255, 0.96]
  );

  return encodePngRgba(size, size, buf);
}

function generateOgImage() {
  const W = 1200;
  const H = 630;
  const buf = Buffer.alloc(W * H * 4);

  // Obsidian aurora radial glow background
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      const d1 = Math.hypot((x - 240) / 560, (y - 120) / 380);
      const d2 = Math.hypot((x - 980) / 540, (y - 520) / 420);
      const g1 = Math.max(0, 1 - d1);
      const g2 = Math.max(0, 1 - d2);
      buf[idx] = Math.min(255, Math.round(9 + g1 * g1 * 76 + g2 * g2 * 110));
      buf[idx + 1] = Math.min(255, Math.round(9 + g1 * g1 * 68 + g2 * g2 * 36));
      buf[idx + 2] = Math.min(255, Math.round(13 + g1 * g1 * 185 + g2 * g2 * 170));
      buf[idx + 3] = 255;
    }
  }

  // Stylized macOS Sonoma showcase frame
  const fx = 96;
  const fy = 78;
  const fw = 1008;
  const fh = 474;
  fillRoundedRect(buf, W, H, fx - 4, fy + 16, fw + 8, fh + 8, 28, () => [0, 0, 0, 0.55]);
  fillRoundedRect(buf, W, H, fx, fy, fw, fh, 22, () => [22, 22, 28, 0.98]);
  fillRoundedRect(buf, W, H, fx + 2, fy + 2, fw - 4, 46, 20, () => [31, 31, 39, 1]);
  fillCircle(buf, W, H, fx + 28, fy + 25, 7, 255, 95, 87, 1);
  fillCircle(buf, W, H, fx + 52, fy + 25, 7, 254, 188, 46, 1);
  fillCircle(buf, W, H, fx + 76, fy + 25, 7, 40, 200, 64, 1);

  // Subtle studio border highlight
  fillRoundedRect(buf, W, H, fx + 44, fy + 94, 72, 72, 16, (x, y) => {
    const t = ((x - fx) + (y - fy)) / 140;
    return [Math.round(99 + 48 * t), Math.round(102 - 51 * t), Math.round(241 - 7 * t), 1];
  });
  fillCircle(buf, W, H, fx + 80, fy + 130, 14, 255, 255, 255, 0.95);

  drawBitmapText(buf, W, H, 'FRAMELY', fx + 142, fy + 104, 8, 255, 255, 255, 1);
  drawBitmapText(buf, W, H, '100% OFFLINE SCREEN STUDIO', fx + 46, fy + 206, 5, 199, 210, 254, 1);
  drawBitmapText(buf, W, H, 'ZERO UPLOADS . 60FPS WEBCODECS . FREE', fx + 46, fy + 276, 3, 161, 161, 170, 1);

  // Bottom glowing accent pill bar
  fillRoundedRect(buf, W, H, fx + 46, fy + 354, 340, 54, 27, (x) => {
    const t = Math.max(0, Math.min(1, (x - (fx + 46)) / 340));
    return [Math.round(79 + 68 * t), Math.round(70 - 19 * t), Math.round(229 + 5 * t), 1];
  });
  drawBitmapText(buf, W, H, 'FRAMELY.WORKS', fx + 99, fy + 370, 3, 255, 255, 255, 1);

  // Decorative timeline tracks preview strip on right inside card
  fillRoundedRect(buf, W, H, fx + 428, fy + 344, 520, 74, 14, () => [14, 14, 19, 1]);
  fillRoundedRect(buf, W, H, fx + 444, fy + 358, 210, 20, 6, () => [99, 102, 241, 0.78]);
  fillRoundedRect(buf, W, H, fx + 664, fy + 358, 120, 20, 6, () => [245, 158, 11, 0.78]);
  fillRoundedRect(buf, W, H, fx + 794, fy + 358, 138, 20, 6, () => [16, 185, 129, 0.75]);
  fillRoundedRect(buf, W, H, fx + 444, fy + 388, 488, 14, 7, () => [63, 63, 70, 0.85]);

  return encodePngRgba(W, H, buf);
}

const outputs = [
  ['og-image.png', generateOgImage()],
  ['icon-192.png', generateAppIcon(192)],
  ['icon-512.png', generateAppIcon(512)],
];

for (const [name, bytes] of outputs) {
  const dest = join(PUBLIC_DIR, name);
  mkdirSync(dirname(dest), { recursive: true });
  if (existsSync(dest) && readFileSync(dest).equals(Buffer.from(bytes))) {
    console.log(`Unchanged ${name} (${bytes.length} bytes)`);
    continue;
  }
  writeFileSync(dest, bytes);
  console.log(`Generated ${name} (${bytes.length} bytes)`);
}
