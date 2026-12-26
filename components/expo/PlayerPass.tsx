/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Portal strip: who is playing, their stars, and the overall champions.
 */

import React, { useEffect, useState } from 'react';
import { Crown, UserRound } from 'lucide-react';
import { getChampions, getCurrentPlayer, getPlayerStars, MAX_STARS, onLeaderboardChange, setCurrentPlayer } from '../../services/expo';

export function useScores() {
  const [, tick] = useState(0);
  useEffect(() => {
    const off = onLeaderboardChange(() => tick((t) => t + 1));
    return off;
  }, []);
}

export const PlayerPass: React.FC = () => {
  useScores();
  const [name, setName] = useState('');
  const current = getCurrentPlayer();
  const stars = Object.values(getPlayerStars(current)).reduce((s, n) => s + n, 0);
  const champions = getChampions(5);

  return (
    <section aria-label="Player Pass" className="w-full grid grid-cols-1 gap-3 lg:grid-cols-2 mb-6 sm:mb-8 text-left">
      <div className="min-w-0 rounded-3xl border border-cyan-400/30 bg-cyan-400/5 p-4 flex flex-col justify-center gap-2">
        {current ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <p className="text-lg font-black text-white truncate flex items-center gap-2 min-w-0">
                <UserRound className="w-5 h-5 text-cyan-300 shrink-0" />
                <span className="truncate">{current}</span>
              </p>
              <button
                onClick={() => setCurrentPlayer('')}
                className="shrink-0 text-xs font-bold px-3 py-2 rounded-full bg-white/10 border border-white/15 text-slate-200 hover:bg-white/20"
              >
                Next player
              </button>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex-1 h-2.5 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-400 transition-all" style={{ width: `${(stars / MAX_STARS) * 100}%` }} />
              </div>
              <span className="text-sm font-black text-amber-300 tabular-nums">★ {stars} / {MAX_STARS}</span>
            </div>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setCurrentPlayer(name);
              setName('');
            }}
          >
            <label htmlFor="pass-name" className="text-sm font-black text-white">
              Collect stars in every game to become champion
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="pass-name"
                value={name}
                maxLength={16}
                autoComplete="off"
                onChange={(e) => setName(e.target.value)}
                placeholder="Your first name"
                className="flex-1 min-w-0 rounded-full bg-black/40 border border-white/15 px-4 py-2 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <button type="submit" className="px-5 py-2 rounded-full text-sm font-black text-black bg-cyan-400 hover:bg-cyan-300">
                Join
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="min-w-0 rounded-3xl border border-amber-400/30 bg-amber-400/5 p-4">
        <p className="text-sm font-black text-white flex items-center gap-2 mb-1.5">
          <Crown className="w-5 h-5 text-amber-300" /> Overall champions
        </p>
        {champions.length === 0 ? (
          <p className="text-xs text-slate-400">No stars yet. Be the first on the board!</p>
        ) : (
          <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-x-5 gap-y-0.5 text-sm">
            {champions.map((c, i) => (
              <li key={c.name} className="flex items-center justify-between gap-2 min-w-0">
                <span className={`truncate ${c.name === current ? 'text-white font-black' : 'text-slate-300'}`}>
                  {['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`} {c.name}
                </span>
                <span className="font-bold text-amber-300 tabular-nums shrink-0">★ {c.stars}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
};

export default PlayerPass;
