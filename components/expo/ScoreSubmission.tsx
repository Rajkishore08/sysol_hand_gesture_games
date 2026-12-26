/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Drop-in results block for any game: records the score once on mount,
 * shows the player's rank, lets them type a name, and lists the top 5.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Trophy } from 'lucide-react';
import { getLeaderboard, LeaderEntry, renameEntry, STAR_SCORES, starsFor, submitScore } from '../../services/expo';

interface Props {
  gameId: string;
  score: number;
  accent?: string;
  compact?: boolean;
}

const MEDALS = ['🥇', '🥈', '🥉'];

export const ScoreSubmission: React.FC<Props> = ({ gameId, score, accent = '#22d3ee', compact = false }) => {
  const submitted = useRef<{ id: string; rank: number; name: string } | null>(null);
  const [board, setBoard] = useState<LeaderEntry[]>([]);
  const [name, setName] = useState('');
  const [rank, setRank] = useState(0);

  useEffect(() => {
    if (!submitted.current) {
      submitted.current = submitScore(gameId, score);
      setRank(submitted.current.rank);
      setName(submitted.current.name);
    }
    setBoard(getLeaderboard(gameId));
  }, [gameId, score]);

  const commitName = () => {
    if (!submitted.current || !submitted.current.rank) return;
    renameEntry(gameId, submitted.current.id, name);
    setBoard(getLeaderboard(gameId));
  };

  const myId = submitted.current?.id;
  const top = board.slice(0, compact ? 3 : 5);
  const stars = starsFor(gameId, score);
  const next = STAR_SCORES[gameId]?.[stars];

  return (
    <div className="w-full text-left">
      <div className="text-center mb-3">
        <p className="text-3xl leading-none tracking-widest" role="img" aria-label={`${stars} of 3 stars`}>
          {[0, 1, 2].map((i) => (
            <span key={i} className={i < stars ? 'text-amber-400' : 'text-slate-700'}>★</span>
          ))}
        </p>
        <p className="text-[0.6875rem] text-slate-400 mt-1">
          {next ? `${next.toLocaleString()} points for ${stars + 1} star${stars ? 's' : ''}` : 'All three stars. Try another game!'}
        </p>
      </div>
      {rank > 0 ? (
        <div className="rounded-2xl border p-3 mb-3" style={{ borderColor: `${accent}66`, background: `${accent}14` }}>
          <p className="text-sm font-black text-white flex items-center gap-2">
            <Trophy className="w-4 h-4" style={{ color: accent }} />
            {rank <= 3 ? `${MEDALS[rank - 1]} You're #${rank} on the leaderboard!` : `You placed #${rank} today`}
          </p>
          <div className="mt-2 flex gap-2">
            <input
              value={name}
              maxLength={16}
              onChange={(e) => setName(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                e.stopPropagation();
              }}
              placeholder="Type your name"
              aria-label="Your name for the leaderboard"
              className="flex-1 min-w-0 rounded-full bg-black/40 border border-white/15 px-3 py-1.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-white/40"
            />
            <button
              onClick={commitName}
              className="px-3 py-1.5 rounded-full text-xs font-bold text-black"
              style={{ background: accent }}
            >
              Save
            </button>
          </div>
        </div>
      ) : (
        <p className="text-xs text-slate-400 mb-3 text-center">
          {score > 0 ? 'Not in the top 10 this time. Have another go!' : 'Score some points to get on the leaderboard!'}
        </p>
      )}

      {top.length > 0 && (
        <div className="rounded-2xl bg-white/5 border border-white/10 p-2.5">
          <p className="text-[0.625rem] uppercase tracking-[0.2em] font-bold text-slate-400 mb-1.5 px-1">Leaderboard</p>
          {top.map((e, i) => (
            <div
              key={e.id}
              className={`flex items-center justify-between px-2 py-1 rounded-lg text-sm ${
                e.id === myId ? 'bg-white/10 text-white font-bold' : 'text-slate-300'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="w-6 text-center">{MEDALS[i] || `${i + 1}.`}</span>
                <span className="truncate">{e.name}</span>
              </span>
              <span className="tabular-nums font-bold">{e.score.toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ScoreSubmission;
