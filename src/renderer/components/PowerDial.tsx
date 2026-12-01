import React from 'react';
import { Check, Power } from 'lucide-react';
import type { VpnPhase } from '@shared/types';

export function PowerDial({
  phase,
  onClick,
  size = 92,
}: {
  phase: VpnPhase;
  onClick: () => void;
  size?: number;
}) {
  const connected = phase === 'CONNECTED';
  const busy = phase === 'CONNECTING' || phase === 'DISCONNECTING';
  const isError = phase === 'ERROR';
  const accent = connected ? 'var(--accent-connected)' : isError ? 'var(--danger)' : 'var(--accent-idle)';

  const ticks = Array.from({ length: 16 }, (_, i) => {
    const angle = (i * 22.5 * Math.PI) / 180;
    const cx = 50;
    const cy = 50;
    const rIn = 33.5;
    const rOut = 42.5;
    return {
      x1: cx + Math.cos(angle) * rIn,
      y1: cy + Math.sin(angle) * rIn,
      x2: cx + Math.cos(angle) * rOut,
      y2: cy + Math.sin(angle) * rOut,
    };
  });

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (!busy) onClick();
      }}
      disabled={busy}
      aria-label={connected ? 'Disconnect VPN' : 'Connect VPN'}
      className="neu-raised-circle"
      style={{
        position: 'relative',
        width: size,
        height: size,
        border: 'none',
        cursor: busy ? 'wait' : 'pointer',
        padding: 0,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        {connected ? (
          <>
            <circle cx="50" cy="50" r="45" fill="rgba(21, 142, 114, 0.14)" />
            <circle cx="50" cy="50" r="39" fill="none" stroke="#158E72" strokeWidth="5.2" />
          </>
        ) : busy ? (
          <>
            <circle cx="50" cy="50" r="39" fill="none" stroke="var(--surface-inset)" strokeWidth="5" />
            <g style={{ transformOrigin: '50px 50px', animation: 'veyra-spin 1.2s linear infinite' }}>
              <path
                d="M50 11 A39 39 0 0 1 86 35"
                fill="none"
                stroke="#2474FF"
                strokeWidth="5"
                strokeLinecap="round"
              />
            </g>
          </>
        ) : (
          <>
            <circle cx="50" cy="50" r="38" fill="none" stroke="var(--surface-inset)" strokeWidth="8.5" />
            {ticks.map((tk, idx) => (
              <line
                key={idx}
                x1={tk.x1}
                y1={tk.y1}
                x2={tk.x2}
                y2={tk.y2}
                stroke="var(--shadow-dark)"
                strokeWidth="1.4"
                strokeLinecap="round"
                opacity="0.7"
              />
            ))}
          </>
        )}
      </svg>

      <div
        className="neu-raised-circle"
        style={{
          width: size * 0.61,
          height: size * 0.61,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: accent,
          position: 'relative',
          zIndex: 1,
        }}
      >
        {connected ? <Check size={size * 0.29} strokeWidth={2.6} /> : <Power size={size * 0.28} strokeWidth={2.3} />}
      </div>
    </button>
  );
}
