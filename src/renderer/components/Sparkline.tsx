import React from 'react';

export function Sparkline({
  values,
  color = 'var(--accent-idle)',
  height = 72,
}: {
  values: number[];
  color?: string;
  height?: number;
}) {
  const width = 320;
  const maxVal = Math.max(0.25, ...values);
  const usableH = height - 14;
  const bottom = height - 4;
  const step = values.length > 1 ? width / (values.length - 1) : width;

  const points = values.map((v, idx) => ({
    x: idx * step,
    y: bottom - Math.min(1, Math.max(0, v / maxVal)) * usableH,
  }));

  let linePath = '';
  let fillPath = '';
  if (points.length >= 2) {
    linePath = `M ${points[0].x} ${points[0].y}`;
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const midX = (prev.x + curr.x) / 2;
      linePath += ` C ${midX} ${prev.y}, ${midX} ${curr.y}, ${curr.x} ${curr.y}`;
    }
    fillPath = `${linePath} L ${points[points.length - 1].x} ${height} L ${points[0].x} ${height} Z`;
  }

  const last = points[points.length - 1];
  const gradId = color.includes('connected') || color.includes('success') ? 'spk-green' : 'spk-blue';
  const strokeHex = color.includes('connected') || color.includes('success') ? '#158E72' : '#2474FF';

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      style={{ width: '100%', height, display: 'block' }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeHex} stopOpacity="0.28" />
          <stop offset="100%" stopColor={strokeHex} stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1="0" y1={height * 0.35} x2={width} y2={height * 0.35} stroke="var(--card-border)" strokeWidth="1" />
      <line x1="0" y1={height * 0.7} x2={width} y2={height * 0.7} stroke="var(--card-border)" strokeWidth="1" />
      {points.length >= 2 && (
        <>
          <path d={fillPath} fill={`url(#${gradId})`} />
          <path d={linePath} fill="none" stroke={strokeHex} strokeWidth="2.2" strokeLinecap="round" />
          <circle cx={last.x} cy={last.y} r="5.5" fill={strokeHex} opacity="0.2" />
          <circle cx={last.x} cy={last.y} r="2.6" fill={strokeHex} />
        </>
      )}
    </svg>
  );
}
