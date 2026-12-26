/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sysol product branding + GenTech corporate branding.
 * Edit BRAND below to change names, taglines and colours everywhere.
 */

import React from 'react';

export const BRAND = {
  product: 'Sysol',
  productLine: 'Sysol Gesture Arcade',
  productTagline: 'Touch-free AR games, driven by your hands',
  version: 'v3.0',
  corporate: 'GenTech',
  corporateFull: 'GenTech Corporation',
  corporateTagline: 'Engineering intelligent experiences',
  year: new Date().getFullYear(),
  colors: {
    sysolCyan: '#22d3ee',
    sysolIndigo: '#6366f1',
    sysolViolet: '#a855f7',
    gentechSteel: '#94a3b8',
    gentechBlue: '#3b82f6',
    ink: '#0a0d14'
  }
} as const;

/** Sysol mark: a hexagon with an orbiting "S" swoosh. */
export const SysolMark: React.FC<{ size?: number; className?: string }> = ({ size = 40, className = '' }) => (
  <svg style={{ width: `${size / 16}rem`, height: `${size / 16}rem` }} viewBox="0 0 48 48" className={className} aria-label="Sysol logo" role="img">
    <defs>
      <linearGradient id="sysol-grad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor={BRAND.colors.sysolCyan} />
        <stop offset="55%" stopColor={BRAND.colors.sysolIndigo} />
        <stop offset="100%" stopColor={BRAND.colors.sysolViolet} />
      </linearGradient>
    </defs>
    <path
      d="M24 2 L43 13 L43 35 L24 46 L5 35 L5 13 Z"
      fill={BRAND.colors.ink}
      stroke="url(#sysol-grad)"
      strokeWidth="2.5"
      strokeLinejoin="round"
    />
    <path
      d="M32 15.5 C29.5 13.5 18 12.5 17 18.5 C16 24 31.5 22.5 31 29 C30.5 35 19 34.5 15.5 32"
      fill="none"
      stroke="url(#sysol-grad)"
      strokeWidth="4"
      strokeLinecap="round"
    />
    <circle cx="33.5" cy="15" r="2.6" fill={BRAND.colors.sysolCyan} />
  </svg>
);

/** Sysol wordmark: mark + "SYSOL" + optional sub-label. */
export const SysolLogo: React.FC<{ size?: number; subtitle?: string; className?: string }> = ({
  size = 40,
  subtitle,
  className = ''
}) => (
  <div className={`flex items-center gap-3 ${className}`}>
    <SysolMark size={size} />
    <div className="leading-none">
      <div
        className="font-black tracking-[0.18em] text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-indigo-300 to-violet-300"
        style={{ fontSize: `${(size * 0.55) / 16}rem` }}
      >
        SYSOL
      </div>
      {subtitle && (
        <div className="text-[0.625rem] font-semibold tracking-[0.25em] uppercase text-slate-400 mt-1">{subtitle}</div>
      )}
    </div>
  </div>
);

/** GenTech corporate mark: stacked chevrons in a rounded square. */
export const GenTechMark: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <svg style={{ width: `${size / 16}rem`, height: `${size / 16}rem` }} viewBox="0 0 24 24" aria-label="GenTech logo" role="img">
    <rect x="1" y="1" width="22" height="22" rx="6" fill="#0f172a" stroke={BRAND.colors.gentechSteel} strokeWidth="1.5" />
    <path d="M7 9 L12 6 L17 9" fill="none" stroke={BRAND.colors.gentechBlue} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7 13 L12 10 L17 13" fill="none" stroke={BRAND.colors.gentechSteel} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M7 17 L12 14 L17 17" fill="none" stroke="#e2e8f0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** "a GenTech product" badge used in headers / HUDs. */
export const GenTechBadge: React.FC<{ compact?: boolean; className?: string }> = ({ compact = false, className = '' }) => (
  <div
    className={`inline-flex items-center gap-1.5 rounded-full border border-slate-500/30 bg-slate-900/70 backdrop-blur-md ${
      compact ? 'px-2 py-0.5' : 'px-3 py-1'
    } ${className}`}
  >
    <GenTechMark size={compact ? 14 : 18} />
    <span className={`${compact ? 'text-[0.5625rem]' : 'text-[0.625rem]'} font-semibold tracking-[0.15em] uppercase text-slate-300`}>
      {compact ? BRAND.corporate : <>a <strong className="text-white">{BRAND.corporate}</strong> product</>}
    </span>
  </div>
);

/** Full corporate footer line. */
export const BrandFooter: React.FC = () => (
  <footer className="relative z-10 py-6 border-t border-white/10 text-center text-xs text-slate-500 flex flex-col items-center gap-3">
    <div className="flex items-center gap-3">
      <SysolMark size={22} />
      <span className="text-slate-600">×</span>
      <GenTechMark size={20} />
    </div>
    <p>
      <span className="text-slate-300 font-semibold">{BRAND.productLine}</span> · {BRAND.productTagline}
    </p>
    <p>
      © {BRAND.year} {BRAND.corporateFull} · {BRAND.corporateTagline} · Built with MediaPipe Hands & Google Gemini
    </p>
  </footer>
);
