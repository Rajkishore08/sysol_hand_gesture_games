/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Portal "Hall of Fame": top 3 per game, total plays, and a two-tap
 * staff reset for starting a fresh expo day.
 */

import React, { useEffect, useState } from 'react';
import { Trophy, RotateCcw } from 'lucide-react';
import { clearAllLeaderboards, GAME_NAMES, getLeaderboard, getTotalPlays, onLeaderboardChange } from '../../services/expo';

const MEDALS = ['🥇', '🥈', '🥉'];

export const HallOfFame: React.FC<{ order: { id: string; icon: string }[] }> = ({ order }) => {
  const [, setTick] = useState(0);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => onLeaderboardChange(() => setTick((t) => t + 1)), []);
  useEffect(() => {
    if (!confirming) return;
    const t = window.setTimeout(() => setConfirming(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirming]);

  const plays = getTotalPlays();

  return (
    <section className="w-full mb-12 text-left" aria-labelledby="hof-title">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <h3 id="hof-title" className="text-2xl font-black text-white flex items-center gap-2">
            <Trophy className="w-6 h-6 text-amber-400" /> Hall of Fame
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            {plays > 0 ? `${plays.toLocaleString()} games played on this station` : 'Be the first name on the board!'}
          </p>
        </div>
        <button
          onClick={() => {
            if (confirming) {
              clearAllLeaderboards();
              setConfirming(false);
            } else setConfirming(true);
          }}
          className={`text-[0.6875rem] px-3 py-1.5 rounded-full border flex items-center gap-1.5 transition-colors ${
            confirming ? 'border-rose-400 bg-rose-500/20 text-rose-200' : 'border-white/10 text-slate-500 hover:text-slate-300'
          }`}
          title="Staff: clear all scores for a new session"
        >
          <RotateCcw className="w-3 h-3" />
          {confirming ? 'Tap again to clear all scores' : 'Reset scores'}
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {order.map(({ id, icon }) => {
          const top = getLeaderboard(id).slice(0, 3);
          return (
            <div key={id} className="rounded-2xl bg-white/5 border border-white/10 p-3 backdrop-blur-md">
              <p className="text-sm font-bold text-white mb-2 flex items-center gap-2">
                <span className="text-lg">{icon}</span> {GAME_NAMES[id] ?? id}
              </p>
              {top.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">No scores yet</p>
              ) : (
                top.map((e, i) => (
                  <div key={e.id} className="flex items-center justify-between text-xs py-0.5">
                    <span className="flex items-center gap-1.5 min-w-0 text-slate-300">
                      <span>{MEDALS[i]}</span>
                      <span className="truncate">{e.name}</span>
                    </span>
                    <span className="font-bold tabular-nums text-white">{e.score.toLocaleString()}</span>
                  </div>
                ))
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default HallOfFame;
