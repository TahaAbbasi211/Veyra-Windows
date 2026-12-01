import React from 'react';

type FlagDrawFn = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void;

function hStripes(colors: string[]): FlagDrawFn {
  return (ctx, x, y, w, h) => {
    const sh = h / colors.length;
    colors.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(x, y + i * sh, w, sh + 0.4);
    });
  };
}

function vStripes(colors: string[]): FlagDrawFn {
  return (ctx, x, y, w, h) => {
    const sw = w / colors.length;
    colors.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(x + i * sw, y, sw + 0.4, h);
    });
  };
}

function nordicCross(bg: string, cross: string): FlagDrawFn {
  return (ctx, x, y, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = cross;
    ctx.fillRect(x + w * 0.28, y, w * 0.16, h);
    ctx.fillRect(x, y + h * 0.39, w, h * 0.22);
  };
}

const CANVAS_FLAGS: Record<string, FlagDrawFn> = {
  SE: nordicCross('#006AA7', '#FECC02'),
  FI: nordicCross('#FFFFFF', '#002F6C'),
  DE: hStripes(['#111111', '#DD0000', '#FFCE00']),
  NL: hStripes(['#AE1C28', '#FFFFFF', '#21468B']),
  FR: vStripes(['#0055A4', '#FFFFFF', '#EF4135']),
  IT: vStripes(['#009246', '#FFFFFF', '#CE2B37']),
  RO: vStripes(['#002B7F', '#FCD116', '#CE1126']),
  RU: hStripes(['#FFFFFF', '#0039A6', '#D52B1E']),
  UA: hStripes(['#0057B7', '#FFD700']),
  PL: hStripes(['#FFFFFF', '#DC143C']),
  AT: hStripes(['#ED2939', '#FFFFFF', '#ED2939']),
  HU: hStripes(['#CE2939', '#FFFFFF', '#477050']),
  BG: hStripes(['#FFFFFF', '#00966E', '#D62612']),
  LT: hStripes(['#FDB913', '#006A44', '#C1272D']),
  LV: hStripes(['#9E3039', '#FFFFFF', '#9E3039']),
  EE: hStripes(['#0072CE', '#111111', '#FFFFFF']),
  AM: hStripes(['#D90012', '#0033A0', '#F2A800']),
  AZ: hStripes(['#00B5E2', '#EF3340', '#509E2F']),
  IR: hStripes(['#239F40', '#FFFFFF', '#DA0000']),
  IN: hStripes(['#FF9933', '#FFFFFF', '#138808']),
  ES: (ctx, x, y, w, h) => {
    ctx.fillStyle = '#AA151B';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#F1BF00';
    ctx.fillRect(x, y + h * 0.25, w, h * 0.5);
  },
  JP: (ctx, x, y, w, h) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#BC002D';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, h * 0.28, 0, Math.PI * 2);
    ctx.fill();
  },
  CH: (ctx, x, y, w, h) => {
    ctx.fillStyle = '#D52B1E';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x + w * 0.42, y + h * 0.2, w * 0.16, h * 0.6);
    ctx.fillRect(x + w * 0.28, y + h * 0.38, w * 0.44, h * 0.24);
  },
  TR: (ctx, x, y, w, h) => {
    ctx.fillStyle = '#E30A17';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(x + w * 0.38, y + h * 0.5, h * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#E30A17';
    ctx.beginPath();
    ctx.arc(x + w * 0.44, y + h * 0.5, h * 0.19, 0, Math.PI * 2);
    ctx.fill();
  },
  AE: (ctx, x, y, w, h) => {
    hStripes(['#00732F', '#FFFFFF', '#111111'])(ctx, x, y, w, h);
    ctx.fillStyle = '#FF0000';
    ctx.fillRect(x, y, w * 0.26, h);
  },
  US: (ctx, x, y, w, h) => {
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#B22234' : '#FFFFFF';
      ctx.fillRect(x, y + (i * h) / 7, w, h / 7 + 0.4);
    }
    ctx.fillStyle = '#3C3B6E';
    ctx.fillRect(x, y, w * 0.44, h * 0.54);
  },
  GB: (ctx, x, y, w, h) => {
    ctx.fillStyle = '#012169';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = h * 0.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y + h);
    ctx.moveTo(x + w, y);
    ctx.lineTo(x, y + h);
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x + w * 0.4, y, w * 0.2, h);
    ctx.fillRect(x, y + h * 0.36, w, h * 0.28);
    ctx.fillStyle = '#C8102E';
    ctx.fillRect(x + w * 0.44, y, w * 0.12, h);
    ctx.fillRect(x, y + h * 0.41, w, h * 0.18);
  },
  CA: (ctx, x, y, w, h) => {
    ctx.fillStyle = '#FF0000';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x + w * 0.25, y, w * 0.5, h);
    ctx.fillStyle = '#FF0000';
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + h * 0.5, h * 0.18, 0, Math.PI * 2);
    ctx.fill();
  },
  SG: (ctx, x, y, w, h) => {
    hStripes(['#EF3340', '#FFFFFF'])(ctx, x, y, w, h);
  },
  KR: (ctx, x, y, w, h) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#CD2E3A';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, h * 0.24, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#0047A0';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, h * 0.24, 0, Math.PI);
    ctx.fill();
  },
  HK: (ctx, x, y, w, h) => {
    ctx.fillStyle = '#DE2910';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, h * 0.22, 0, Math.PI * 2);
    ctx.fill();
  },
  BR: (ctx, x, y, w, h) => {
    ctx.fillStyle = '#009C3B';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#FFDF00';
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y + h * 0.14);
    ctx.lineTo(x + w * 0.86, y + h / 2);
    ctx.lineTo(x + w / 2, y + h * 0.86);
    ctx.lineTo(x + w * 0.14, y + h / 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#002776';
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, h * 0.18, 0, Math.PI * 2);
    ctx.fill();
  },
  AU: (ctx, x, y, w, h) => {
    ctx.fillStyle = '#00008B';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x + w * 0.18, y, w * 0.08, h * 0.5);
    ctx.fillRect(x, y + h * 0.2, w * 0.44, h * 0.1);
  },
  CZ: (ctx, x, y, w, h) => {
    hStripes(['#FFFFFF', '#D7141A'])(ctx, x, y, w, h);
    ctx.fillStyle = '#11457E';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w * 0.48, y + h / 2);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fill();
  },
  GE: (ctx, x, y, w, h) => nordicCross('#FFFFFF', '#FF0000')(ctx, x, y, w, h),
};

export function hasFlagRenderer(code: string | null | undefined): boolean {
  if (!code) return false;
  return Boolean(CANVAS_FLAGS[code.toUpperCase()]);
}

export function drawCanvasFlag(
  ctx: CanvasRenderingContext2D,
  code: string,
  x: number,
  y: number,
  w: number,
  h: number,
): boolean {
  const fn = CANVAS_FLAGS[code.toUpperCase()];
  if (!fn) return false;
  const r = Math.min(3.5, h * 0.22);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.clip();
  fn(ctx, x, y, w, h);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(15, 26, 48, 0.18)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.stroke();
  ctx.restore();
  return true;
}

export function CountryFlag({
  code,
  width = 24,
  height = 17,
}: {
  code: string;
  width?: number;
  height?: number;
}) {
  const upper = code.toUpperCase();
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const supported = Boolean(CANVAS_FLAGS[upper]);

  React.useEffect(() => {
    const c = canvasRef.current;
    if (!c || !supported) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = width * dpr;
    c.height = height * dpr;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);
    drawCanvasFlag(ctx, upper, 0, 0, width, height);
  }, [upper, width, height, supported]);

  if (!supported) return null;
  return (
    <canvas
      ref={canvasRef}
      style={{ width, height, display: 'block', borderRadius: 3.5 }}
      aria-label={upper}
    />
  );
}
