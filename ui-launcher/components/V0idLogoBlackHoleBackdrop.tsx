import React from 'react';

const V0idLogoBlackHoleBackdrop = React.memo(function V0idLogoBlackHoleBackdrop() {
  return (
    <div
      className="absolute inset-0 flex items-center justify-center pointer-events-none select-none overflow-hidden"
      style={{ zIndex: 0, contain: 'strict', transform: 'translateZ(0)' }}
    >
      {/* Pure CSS radial atmosphere (zero GPU blur pass) */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle 540px at 50% 50%, rgba(245,158,11,0.22) 0%, rgba(234,88,12,0.09) 42%, transparent 72%)'
        }}
      />

      {/* Lightweight vector Black Hole (no feGaussianBlur / no 180px drop-shadow) */}
      <svg
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-[960px] h-[960px] max-w-[110vw] max-h-[100vh]"
      >
        <defs>
          <radialGradient id="bg-bh-halo" cx="50%" cy="50%" r="50%">
            <stop offset="42%" stopColor="#f59e0b" stopOpacity="0.28" />
            <stop offset="68%" stopColor="#ea580c" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>

          <linearGradient id="bg-bh-plasma" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="22%" stopColor="#818cf8" />
            <stop offset="46%" stopColor="#ffffff" />
            <stop offset="56%" stopColor="#fbbf24" />
            <stop offset="76%" stopColor="#f59e0b" />
            <stop offset="92%" stopColor="#ef4444" />
            <stop offset="100%" stopColor="#f59e0b" />
          </linearGradient>

          <radialGradient id="bg-bh-singularity" cx="50%" cy="50%" r="50%">
            <stop offset="80%" stopColor="#000000" />
            <stop offset="91%" stopColor="#020205" />
            <stop offset="96%" stopColor="#f59e0b" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="1" />
          </radialGradient>

          <linearGradient id="bg-bh-lens-upper" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.28" />
            <stop offset="25%" stopColor="#f59e0b" stopOpacity="0.85" />
            <stop offset="50%" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="75%" stopColor="#f59e0b" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#ef4444" stopOpacity="0.28" />
          </linearGradient>
        </defs>

        <circle cx="50" cy="50" r="49" fill="url(#bg-bh-halo)" />

        {/* 1. Upper Gravitational Lensing Arc */}
        <path
          d="M 12 50 C 14 24, 86 24, 88 50 C 76 34, 24 34, 12 50 Z"
          fill="url(#bg-bh-lens-upper)"
          opacity="0.9"
        />

        {/* 2. Back Half of Accretion Disk (soft aura + sharp ring) */}
        <ellipse
          cx="50"
          cy="50"
          rx="46"
          ry="13"
          fill="none"
          stroke="url(#bg-bh-plasma)"
          strokeWidth="6.5"
          opacity="0.22"
        />
        <ellipse
          cx="50"
          cy="50"
          rx="46"
          ry="13"
          fill="none"
          stroke="url(#bg-bh-plasma)"
          strokeWidth="3.2"
          opacity="0.85"
        />

        {/* 3. Central Event Horizon */}
        <circle cx="50" cy="50" r="23" fill="url(#bg-bh-singularity)" />

        {/* Thin Photon Ring */}
        <circle cx="50" cy="50" r="23.5" fill="none" stroke="#f59e0b" strokeWidth="1.8" opacity="0.28" />
        <circle cx="50" cy="50" r="23.4" fill="none" stroke="#ffffff" strokeWidth="0.7" opacity="0.95" />

        {/* 4. Front Half of Accretion Disk */}
        <path
          d="M 4 50 C 4 64, 96 64, 96 50 C 86 58, 14 58, 4 50 Z"
          fill="url(#bg-bh-plasma)"
          opacity="0.95"
        />

        {/* 5. Lower Gravitational Lensing Arc */}
        <path
          d="M 22 53 C 24 66, 76 66, 78 53 C 70 60, 30 60, 22 53 Z"
          fill="url(#bg-bh-lens-upper)"
          opacity="0.65"
        />

        <text
          x="50"
          y="49"
          textAnchor="middle"
          dominantBaseline="central"
          fill="rgba(251, 191, 36, 0.85)"
          fontSize="3.2"
          fontFamily="monospace"
          fontWeight="bold"
          letterSpacing="0.4"
        >
          V0ID OS
        </text>
        <text
          x="50"
          y="53.5"
          textAnchor="middle"
          dominantBaseline="central"
          fill="rgba(156, 163, 175, 0.7)"
          fontSize="2"
          fontFamily="monospace"
          letterSpacing="0.2"
        >
          SINGULARITY
        </text>
      </svg>
    </div>
  );
});

export default V0idLogoBlackHoleBackdrop;
