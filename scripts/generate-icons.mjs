import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpColor(c1, c2, t) {
  return [
    lerp(c1[0], c2[0], t),
    lerp(c1[1], c2[1], t),
    lerp(c1[2], c2[2], t),
    lerp(c1[3] ?? 255, c2[3] ?? 255, t),
  ];
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = clamp01(((px - ax) * dx + (py - ay) * dy) / lenSq);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function sdRoundedBox(px, py, cx, cy, halfW, halfH, radius) {
  const qx = Math.abs(px - cx) - halfW + radius;
  const qy = Math.abs(py - cy) - halfH + radius;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

function blendPixel(dst, src) {
  const sa = (src[3] / 255);
  if (sa <= 0) return dst;
  const da = (dst[3] / 255);
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return [0, 0, 0, 0];
  return [
    (src[0] * sa + dst[0] * da * (1 - sa)) / outA,
    (src[1] * sa + dst[1] * da * (1 - sa)) / outA,
    (src[2] * sa + dst[2] * da * (1 - sa)) / outA,
    outA * 255,
  ];
}

function renderVeyraIcon(size, mode = 'app') {
  const png = new PNG({ width: size, height: size });
  const aa = Math.max(1.0, size * 0.012);

  // Colors matching Color.kt & brand.properties
  const bgTop = mode === 'connected'
    ? [230, 248, 243, 255]
    : mode === 'tun'
      ? [232, 245, 255, 255]
      : [244, 248, 254, 255];
  const bgBot = mode === 'connected'
    ? [214, 240, 232, 255]
    : [226, 233, 245, 255];
  const rimCol = mode === 'tun'
    ? [21, 142, 114, 255]
    : mode === 'connected'
      ? [21, 142, 114, 210]
      : [181, 196, 220, 180];

  const blueTop = [36, 116, 255, 255];      // #2474FF
  const blueBot = [26, 95, 224, 255];       // #1A5FE0
  const emerald = [21, 142, 114, 255];      // #158E72

  const primaryTop = mode === 'connected' || mode === 'tun' ? [21, 142, 114, 255] : blueTop;
  const primaryBot = mode === 'connected' || mode === 'tun' ? [15, 115, 92, 255] : blueBot;
  const secondaryDot = mode === 'connected' || mode === 'tun' ? blueTop : emerald;

  // Logo geometry inside padded rounded box
  const pad = size * 0.04;
  const boxSize = size - pad * 2;
  const radius = boxSize * 0.24;

  // Coordinates mapped from AppLogo.kt inside inner logo box
  const inset = size * 0.12;
  const lw = size - inset * 2;
  const lh = size - inset * 2;

  const p1x = inset + lw * 0.18;
  const p1y = inset + lh * 0.22;
  const p2x = inset + lw * 0.48;
  const p2y = inset + lh * 0.78;
  const p3x = inset + lw * 0.78;
  const p3y = inset + lh * 0.22;
  const vRadius = lw * 0.078;

  const s1x = inset + lw * 0.34;
  const s1y = inset + lh * 0.50;
  const s2x = inset + lw * 0.64;
  const s2y = inset + lh * 0.36;
  const sRadius = lw * 0.046;

  const dotCx = inset + lw * 0.80;
  const dotCy = inset + lh * 0.20;
  const dotR = lw * 0.072;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      let col = [0, 0, 0, 0];

      // Background squircle
      const dBox = sdRoundedBox(px, py, size / 2, size / 2, boxSize / 2, boxSize / 2, radius);
      const boxAlpha = clamp01(0.5 - dBox / aa);
      if (boxAlpha > 0) {
        const gt = clamp01((px + py) / (size * 2));
        const bg = lerpColor(bgTop, bgBot, gt);
        bg[3] = bg[3] * boxAlpha;
        col = blendPixel(col, bg);

        // Rim / TUN ring
        const rimThick = mode === 'tun' ? Math.max(1.8, size * 0.075) : Math.max(1.0, size * 0.025);
        if (dBox > -rimThick && dBox < 0.5) {
          const rimFactor = clamp01((dBox + rimThick) / aa) * boxAlpha;
          col = blendPixel(col, [rimCol[0], rimCol[1], rimCol[2], rimCol[3] * rimFactor]);
        }
      }

      // Main V stroke
      const dV1 = distToSegment(px, py, p1x, p1y, p2x, p2y) - vRadius;
      const dV2 = distToSegment(px, py, p2x, p2y, p3x, p3y) - vRadius;
      const dV = Math.min(dV1, dV2);
      const vAlpha = clamp01(0.5 - dV / aa);
      if (vAlpha > 0) {
        const gt = clamp01((px + py) / (size * 2));
        const vc = lerpColor(primaryTop, primaryBot, gt);
        vc[3] = 255 * vAlpha;
        col = blendPixel(col, vc);
      }

      // Accent slash
      const dSlash = distToSegment(px, py, s1x, s1y, s2x, s2y) - sRadius;
      const slashAlpha = clamp01(0.5 - dSlash / aa);
      if (slashAlpha > 0) {
        col = blendPixel(col, [secondaryDot[0], secondaryDot[1], secondaryDot[2], 255 * slashAlpha]);
      }

      // Accent dot
      const dDot = Math.hypot(px - dotCx, py - dotCy) - dotR;
      const dotAlpha = clamp01(0.5 - dDot / aa);
      if (dotAlpha > 0) {
        col = blendPixel(col, [secondaryDot[0], secondaryDot[1], secondaryDot[2], 255 * dotAlpha]);
      }

      const idx = (y * size + x) * 4;
      png.data[idx] = Math.round(clamp01(col[0] / 255) * 255);
      png.data[idx + 1] = Math.round(clamp01(col[1] / 255) * 255);
      png.data[idx + 2] = Math.round(clamp01(col[2] / 255) * 255);
      png.data[idx + 3] = Math.round(clamp01(col[3] / 255) * 255);
    }
  }
  return PNG.sync.write(png);
}

function buildIcoFromPngs(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);

  const dir = Buffer.alloc(16 * frames.length);
  let offset = 6 + dir.length;

  frames.forEach((frame, i) => {
    const entryOffset = i * 16;
    dir.writeUInt8(frame.size >= 256 ? 0 : frame.size, entryOffset + 0);
    dir.writeUInt8(frame.size >= 256 ? 0 : frame.size, entryOffset + 1);
    dir.writeUInt8(0, entryOffset + 2);
    dir.writeUInt8(0, entryOffset + 3);
    dir.writeUInt16LE(1, entryOffset + 4);
    dir.writeUInt16LE(32, entryOffset + 6);
    dir.writeUInt32LE(frame.buffer.length, entryOffset + 8);
    dir.writeUInt32LE(offset, entryOffset + 12);
    offset += frame.buffer.length;
  });

  return Buffer.concat([header, dir, ...frames.map((f) => f.buffer)]);
}

function main() {
  fs.mkdirSync(path.join(root, 'build'), { recursive: true });
  fs.mkdirSync(path.join(root, 'resources/icons'), { recursive: true });

  const app256 = renderVeyraIcon(256, 'app');
  fs.writeFileSync(path.join(root, 'build/icon.png'), app256);

  const icoSizes = [16, 24, 32, 48, 64, 128, 256];
  const frames = icoSizes.map((s) => ({ size: s, buffer: renderVeyraIcon(s, 'app') }));
  fs.writeFileSync(path.join(root, 'build/icon.ico'), buildIcoFromPngs(frames));

  fs.writeFileSync(path.join(root, 'resources/icons/tray-idle.png'), renderVeyraIcon(32, 'app'));
  fs.writeFileSync(path.join(root, 'resources/icons/tray-connected.png'), renderVeyraIcon(32, 'connected'));
  fs.writeFileSync(path.join(root, 'resources/icons/tray-tun.png'), renderVeyraIcon(32, 'tun'));

  console.log('Generated build/icon.ico, build/icon.png, and tray icons.');
}

main();
