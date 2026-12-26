/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * When the booth is empty, the portal turns into a rolling show of the games
 * and top scores. Any hand, touch, mouse or key brings the menu back.
 */

import React, { useEffect, useState } from 'react';
import { getChampions, getLeaderboard, msSinceActivity, setCurrentPlayer } from '../../services/expo';
import { GenTechBadge, SysolLogo } from '../brand/Brand';

const SHOW_AFTER_MS = 45_000;
const SLIDE_MS = 4500;

export const AttractScreen: React.FC<{ games: { id: string; title: string; tagline: string; icon: string }[] }> = ({ games }) => {
  const [on, setOn] = useState(false);
  const [slide, setSlide] = useState(0);

  useEffect(() => {
    const t = window.setInterval(() => {
      const idle = msSinceActivity() > SHOW_AFTER_MS;
      setOn((was) => {
        // Don't blank the menu while someone is typing their name
        const show = idle && (was || document.activeElement?.tagName !== 'INPUT');
        if (show && !was) setCurrentPlayer('');
        return show;
      });
    }, 250);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setSlide((s) => (s + 1) % games.length), SLIDE_MS);
    return () => window.clearInterval(t);
  }, [on, games.length]);

  if (!on) return null;
  const g = games[slide];
  const best = getLeaderboard(g.id)[0];
  const champion = getChampions(1)[0];

  return (
    <div className="fixed inset-0 z-[150] bg-[#0a0d14] flex flex-col items-center justify-between p-6 sm:p-10 text-center overflow-hidden">
      <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_50%_40%,rgba(99,102,241,0.28),transparent_60%)]" />
      <div className="relative w-full flex items-center justify-between">
        <SysolLogo size={40} subtitle="Gesture Arcade" />
        <GenTechBadge className="max-[479px]:hidden" />
      </div>
      <div key={g.id} className="relative animate-ping-once">
        <div className="text-[clamp(4.5rem,26vmin,18rem)] leading-none">{g.icon}</div>
        <h2 className="text-[clamp(2rem,9vmin,6rem)] font-black text-white leading-tight mt-2">{g.title}</h2>
        <p className="text-[clamp(1rem,3vmin,1.9rem)] text-slate-300 max-w-3xl mx-auto [@media(max-height:480px)]:hidden">{g.tagline}</p>
        {best && (
          <p className="mt-3 text-[clamp(1rem,3vmin,1.7rem)] font-black text-amber-300">
            Beat {best.name}: {best.score.toLocaleString()}
          </p>
        )}
      </div>
      <div className="relative">
        <p className="text-[clamp(1.4rem,5.5vmin,3.6rem)] font-black text-white animate-pulse">✋ Wave to play</p>
        {champion && <p className="mt-1 text-sm sm:text-base text-slate-300">👑 Champion: {champion.name} with ★ {champion.stars}</p>}
      </div>
    </div>
  );
};

export default AttractScreen;
