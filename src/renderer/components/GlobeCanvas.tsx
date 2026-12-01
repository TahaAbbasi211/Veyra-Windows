import React, { useEffect, useMemo, useRef, useState } from 'react';
import globeMaskUrl from '../assets/globe_mask.png';
import { CountryDetect } from '@shared/countryDetect';
import { drawCanvasFlag } from './CountryFlag';

interface DotCloud {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  count: number;
}

let cachedDotCloud: DotCloud | null = null;

function loadGlobeDotCloud(): Promise<DotCloud> {
  if (cachedDotCloud) return Promise.resolve(cachedDotCloud);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = img.width || 1440;
      const h = img.height || 720;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ x: new Float32Array(0), y: new Float32Array(0), z: new Float32Array(0), count: 0 });
        return;
      }
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, w, h).data;
      const stepDeg = 2.2;
      const xs: number[] = [];
      const ys: number[] = [];
      const zs: number[] = [];

      for (let lat = -86; lat <= 86; lat += stepDeg) {
        const phi = (lat * Math.PI) / 180;
        const cosPhi = Math.cos(phi);
        const sinPhi = Math.sin(phi);
        const lonStep = stepDeg / Math.max(cosPhi, 0.28);
        for (let lon = -180 + lonStep / 2; lon < 180; lon += lonStep) {
          const col = Math.min(w - 1, Math.max(0, Math.floor(((lon + 180) / 360) * w)));
          const row = Math.min(h - 1, Math.max(0, Math.floor(((90 - lat) / 180) * h)));
          const idx = (row * w + col) * 4;
          const lum = data[idx] + data[idx + 1] + data[idx + 2];
          if (lum > 383) {
            const lam = (lon * Math.PI) / 180;
            xs.push(cosPhi * Math.sin(lam));
            ys.push(sinPhi);
            zs.push(cosPhi * Math.cos(lam));
          }
        }
      }
      cachedDotCloud = {
        x: new Float32Array(xs),
        y: new Float32Array(ys),
        z: new Float32Array(zs),
        count: xs.length,
      };
      resolve(cachedDotCloud);
    };
    img.onerror = () => {
      resolve({ x: new Float32Array(0), y: new Float32Array(0), z: new Float32Array(0), count: 0 });
    };
    img.src = globeMaskUrl;
  });
}

function normalizeLon(lon: number): number {
  let v = (lon + 180) % 360;
  if (v < 0) v += 360;
  return v - 180;
}

function shortestAngleDeg(target: number, current: number): number {
  let diff = (target - current) % 360;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

export function GlobeCanvas({
  countryCode,
  connected,
  connecting = false,
  isDark = false,
  size = 296,
}: {
  countryCode: string | null | undefined;
  connected: boolean;
  connecting?: boolean;
  isDark?: boolean;
  size?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cloud, setCloud] = useState<DotCloud | null>(cachedDotCloud);
  const country = useMemo(() => CountryDetect.byCode(countryCode), [countryCode]);

  const camRef = useRef({
    lon: country ? country.lon - 14 : 14,
    lat: country ? Math.min(46, Math.max(18, country.lat)) : 28,
    velLon: 0,
    dragging: false,
    lastX: 0,
    lastY: 0,
    sphereFraction: connected ? 0.94 : 0.86,
  });

  useEffect(() => {
    if (!cloud) {
      void loadGlobeDotCloud().then(setCloud);
    }
  }, [cloud]);

  useEffect(() => {
    if (!connected && country) {
      camRef.current.lon = normalizeLon(country.lon - 14);
      camRef.current.lat = Math.min(44, Math.max(20, country.lat));
    }
  }, [country, connected]);

  const countryVec = useMemo(() => {
    if (!country) return null;
    const phi = (country.lat * Math.PI) / 180;
    const lam = (country.lon * Math.PI) / 180;
    const cosPhi = Math.cos(phi);
    return [cosPhi * Math.sin(lam), Math.sin(phi), cosPhi * Math.cos(lam)] as const;
  }, [country]);

  const highlighted = useMemo(() => {
    if (!cloud) return new Uint8Array(0);
    const out = new Uint8Array(cloud.count);
    if (!countryVec) return out;
    const highlightCos = Math.cos((5.2 * Math.PI) / 180);
    for (let i = 0; i < cloud.count; i++) {
      const dot =
        cloud.x[i] * countryVec[0] +
        cloud.y[i] * countryVec[1] +
        cloud.z[i] * countryVec[2];
      if (dot >= highlightCos) out[i] = 1;
    }
    return out;
  }, [cloud, countryVec]);

  useEffect(() => {
    let animId = 0;
    let lastTs = 0;

    const draw = (ts: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (lastTs === 0) lastTs = ts;
      const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;

      const cam = camRef.current;
      const targetFraction = connected ? 0.94 : 0.86;
      cam.sphereFraction += (targetFraction - cam.sphereFraction) * (1 - Math.exp(-5 * dt));

      if (!cam.dragging) {
        if (Math.abs(cam.velLon) > 0.5) {
          cam.lon = normalizeLon(cam.lon + cam.velLon * dt);
          cam.velLon *= Math.exp(-4 * dt);
        } else {
          cam.velLon = 0;
        }
        if (connected && country) {
          const dLon = shortestAngleDeg(country.lon, cam.lon);
          const dLat = country.lat - cam.lat;
          const k = 1 - Math.exp(-4.8 * dt);
          cam.lon = normalizeLon(cam.lon + dLon * k);
          cam.lat += dLat * k;
        } else if (connecting && country) {
          const dLon = shortestAngleDeg(country.lon, cam.lon);
          const dLat = Math.min(52, Math.max(18, country.lat)) - cam.lat;
          const k = 1 - Math.exp(-2.6 * dt);
          cam.lon = normalizeLon(cam.lon + dLon * k);
          cam.lat += dLat * k;
        } else {
          cam.lon = normalizeLon(cam.lon - 11.5 * dt);
          const idleLat = country ? Math.min(44, Math.max(20, country.lat)) : 28;
          cam.lat += (idleLat - cam.lat) * (1 - Math.exp(-1.5 * dt));
        }
      }

      const dpr = window.devicePixelRatio || 1;
      const targetPx = Math.round(size * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const outerR = size / 2;
      const sphereR = outerR * cam.sphereFraction;
      const cx = size / 2;
      const cy = size / 2;

      // Subtle sphere drop shadow inside concave dish
      const dropGrad = ctx.createRadialGradient(
        cx + sphereR * 0.05,
        cy + sphereR * 0.07,
        sphereR * 0.2,
        cx + sphereR * 0.05,
        cy + sphereR * 0.07,
        sphereR * 1.07,
      );
      dropGrad.addColorStop(0, isDark ? 'rgba(9,13,20,0.45)' : 'rgba(181,196,220,0.42)');
      dropGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = dropGrad;
      ctx.beginPath();
      ctx.arc(cx + sphereR * 0.05, cy + sphereR * 0.07, sphereR * 1.07, 0, Math.PI * 2);
      ctx.fill();

      // 3D sphere shading
      const sphereColors = isDark
        ? ['#283751', '#1E2A40', '#151E30', '#0E1524']
        : ['#FFFFFF', '#F6F9FE', '#E6EEF8', '#D0DCEC'];
      const sphereGrad = ctx.createRadialGradient(
        cx - sphereR * 0.22,
        cy - sphereR * 0.24,
        sphereR * 0.05,
        cx - sphereR * 0.22,
        cy - sphereR * 0.24,
        sphereR * 1.42,
      );
      sphereGrad.addColorStop(0, sphereColors[0]);
      sphereGrad.addColorStop(0.45, sphereColors[1]);
      sphereGrad.addColorStop(0.78, sphereColors[2]);
      sphereGrad.addColorStop(1, sphereColors[3]);

      ctx.fillStyle = sphereGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, sphereR, 0, Math.PI * 2);
      ctx.fill();

      // Limb darkening
      const limbGrad = ctx.createRadialGradient(cx, cy, sphereR * 0.65, cx, cy, sphereR);
      limbGrad.addColorStop(0, 'rgba(0,0,0,0)');
      limbGrad.addColorStop(1, isDark ? 'rgba(6,10,18,0.27)' : 'rgba(108,134,176,0.16)');
      ctx.fillStyle = limbGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, sphereR, 0, Math.PI * 2);
      ctx.fill();

      const lonRad = (cam.lon * Math.PI) / 180;
      const latRad = (cam.lat * Math.PI) / 180;
      const cosLon = Math.cos(lonRad);
      const sinLon = Math.sin(lonRad);
      const cosLat = Math.cos(latRad);
      const sinLat = Math.sin(latRad);

      let pinX = 0;
      let pinY = 0;
      let pinZ = -1;
      if (countryVec) {
        const cx1 = countryVec[0] * cosLon - countryVec[2] * sinLon;
        const cz1 = countryVec[0] * sinLon + countryVec[2] * cosLon;
        const cy2 = countryVec[1] * cosLat - cz1 * sinLat;
        const cz2 = countryVec[1] * sinLat + cz1 * cosLat;
        pinX = cx + cx1 * sphereR * 0.965;
        pinY = cy - cy2 * sphereR * 0.965;
        pinZ = cz2;
      }

      // Emerald breathing aura around connected country
      if (connected && pinZ > 0.05) {
        const auraPulse = 0.5 + 0.5 * Math.sin(ts / 380);
        const glowRadius = sphereR * (0.28 + 0.05 * auraPulse);
        const fade = Math.min(1, Math.max(0, (pinZ - 0.05) / 0.25));
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, sphereR, 0, Math.PI * 2);
        ctx.clip();
        const aura = ctx.createRadialGradient(pinX, pinY, 0, pinX, pinY, glowRadius);
        aura.addColorStop(0, `rgba(21, 142, 114, ${(0.34 + 0.1 * auraPulse) * fade})`);
        aura.addColorStop(0.5, `rgba(21, 142, 114, ${0.14 * fade})`);
        aura.addColorStop(1, 'rgba(21, 142, 114, 0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(pinX, pinY, glowRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Land dots
      if (cloud && cloud.count > 0) {
        const baseDotR = sphereR / 106;
        const drawScale = sphereR * 0.965;
        const landRgb = isDark ? '138, 161, 196' : '114, 134, 166';
        const hiRgb = connected ? '21, 142, 114' : '36, 116, 255';

        for (let i = 0; i < cloud.count; i++) {
          const x0 = cloud.x[i];
          const y0 = cloud.y[i];
          const z0 = cloud.z[i];
          const x1 = x0 * cosLon - z0 * sinLon;
          const z1 = x0 * sinLon + z0 * cosLon;
          const z2 = y0 * sinLat + z1 * cosLat;
          if (z2 <= 0.03) continue;
          const y2 = y0 * cosLat - z1 * sinLat;

          const px = cx + x1 * drawScale;
          const py = cy - y2 * drawScale;
          const depthFactor = Math.min(1, Math.max(0, Math.pow(z2, 0.6)));
          const isHot = highlighted[i] === 1;
          const dotR = baseDotR * (0.58 + 0.56 * depthFactor) * (isHot ? 1.28 : 1);
          const alpha = isHot
            ? Math.min(1, 0.45 + 0.52 * depthFactor)
            : Math.min(0.9, Math.max(0.15, 0.18 + 0.72 * depthFactor));

          ctx.fillStyle = `rgba(${isHot ? hiRgb : landRgb}, ${alpha})`;
          ctx.beginPath();
          ctx.arc(px, py, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Country teardrop pin + label or flag
      if (country && pinZ > 0.08) {
        const pinAlpha = Math.min(1, Math.max(0, (pinZ - 0.08) / 0.22));
        const pinSize = sphereR * 0.092;
        const headCenterY = pinY - pinSize * 1.15;
        const headR = pinSize * 0.62;

        ctx.save();
        ctx.globalAlpha = pinAlpha;
        ctx.beginPath();
        ctx.moveTo(pinX, pinY);
        ctx.bezierCurveTo(
          pinX - headR * 0.95,
          pinY - pinSize * 0.55,
          pinX - headR * 1.05,
          headCenterY - headR * 0.15,
          pinX,
          headCenterY - headR,
        );
        ctx.bezierCurveTo(
          pinX + headR * 1.05,
          headCenterY - headR * 0.15,
          pinX + headR * 0.95,
          pinY - pinSize * 0.55,
          pinX,
          pinY,
        );
        ctx.closePath();
        ctx.fillStyle = connected ? '#158E72' : '#2474FF';
        ctx.fill();
        ctx.lineWidth = Math.max(1.2, pinSize * 0.14);
        ctx.strokeStyle = 'rgba(255,255,255,0.92)';
        ctx.stroke();

        ctx.fillStyle = 'rgba(255,255,255,0.96)';
        ctx.beginPath();
        ctx.arc(pinX, headCenterY + headR * 0.05, headR * 0.36, 0, Math.PI * 2);
        ctx.fill();

        if (connected) {
          const fw = sphereR * 0.19;
          const fh = fw * 0.7;
          const drewFlag = drawCanvasFlag(
            ctx,
            country.code,
            pinX + pinSize * 0.9,
            pinY - pinSize * 0.95,
            fw,
            fh,
          );
          if (!drewFlag) {
            const flag = CountryDetect.flagEmoji(country.code);
            if (flag) {
              ctx.font = `${Math.round(sphereR * 0.165)}px "Segoe UI Emoji", "Inter", sans-serif`;
              ctx.textAlign = 'left';
              ctx.textBaseline = 'alphabetic';
              ctx.fillText(flag, pinX + pinSize * 0.95, pinY - pinSize * 0.2);
            }
          }
        } else {
          const textPx = Math.round(sphereR * 0.098);
          const labelY = pinY + sphereR * 0.13;
          ctx.font = `700 ${textPx}px "Inter", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          ctx.lineJoin = 'round';
          ctx.lineWidth = 3.2;
          ctx.strokeStyle = isDark ? 'rgba(30,42,64,0.88)' : 'rgba(246,249,254,0.88)';
          ctx.strokeText(country.name, pinX, labelY);
          ctx.fillStyle = isDark ? '#AEC4E8' : '#1A5FE0';
          ctx.fillText(country.name, pinX, labelY);
        }
        ctx.restore();
      }

      ctx.restore();
      animId = requestAnimationFrame(draw);
    };

    animId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animId);
  }, [cloud, country, countryVec, highlighted, connected, connecting, isDark, size]);

  return (
    <div
      className="neu-inset-circle"
      style={{
        width: size,
        height: size,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'grab',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: size, height: size, borderRadius: 9999 }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          camRef.current.dragging = true;
          camRef.current.velLon = 0;
          camRef.current.lastX = e.clientX;
          camRef.current.lastY = e.clientY;
        }}
        onPointerMove={(e) => {
          if (!camRef.current.dragging) return;
          const dx = e.clientX - camRef.current.lastX;
          const dy = e.clientY - camRef.current.lastY;
          camRef.current.lastX = e.clientX;
          camRef.current.lastY = e.clientY;
          const dLon = -dx * 0.34;
          const dLat = dy * 0.3;
          camRef.current.lon = normalizeLon(camRef.current.lon + dLon);
          camRef.current.lat = Math.min(68, Math.max(-68, camRef.current.lat + dLat));
          camRef.current.velLon = Math.min(90, Math.max(-90, dLon * 24));
        }}
        onPointerUp={() => {
          camRef.current.dragging = false;
        }}
        onPointerCancel={() => {
          camRef.current.dragging = false;
        }}
      />
    </div>
  );
}
