/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';

interface PalmExitOverlayProps {
  progress: number; // 0 to 100
  remainingSeconds: number;
}

export const PalmExitOverlay: React.FC<PalmExitOverlayProps> = ({ progress, remainingSeconds }) => {
  if (progress <= 0) return null;

  return (
    <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[100] flex flex-col items-center pointer-events-none animate-in fade-in zoom-in-90 duration-150">
      <div className="relative flex items-center justify-center">
        {/* Glow halo */}
        <div className="absolute inset-0 rounded-full bg-emerald-500/20 blur-xl animate-pulse" />

        {/* Circular Progress Ring */}
        <svg className="w-20 h-20 -rotate-90">
          <circle
            cx="40"
            cy="40"
            r="34"
            stroke="rgba(255,255,255,0.15)"
            strokeWidth="6"
            fill="rgba(18,20,26,0.92)"
          />
          <circle
            cx="40"
            cy="40"
            r="34"
            stroke="#10b981"
            strokeWidth="6"
            fill="transparent"
            strokeDasharray={2 * Math.PI * 34}
            strokeDashoffset={2 * Math.PI * 34 * (1 - progress / 100)}
            strokeLinecap="round"
            className="transition-all duration-75"
          />
        </svg>

        {/* Center Icon */}
        <span className="absolute text-2xl animate-bounce">🖐️</span>
      </div>

      <div className="mt-2.5 px-4 py-1.5 rounded-full bg-[#12141a]/95 backdrop-blur-md border border-emerald-400/40 text-center shadow-2xl flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
        <p className="text-xs font-black text-emerald-300 tracking-wider">
          RETURNING TO PORTAL IN {remainingSeconds}s
        </p>
      </div>
      <p className="text-[0.625rem] text-gray-400 mt-1 font-medium bg-black/60 px-2 py-0.5 rounded-full">
        Keep holding full open palm to exit
      </p>
    </div>
  );
};

export default PalmExitOverlay;
