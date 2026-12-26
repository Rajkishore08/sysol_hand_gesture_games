/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Page around a VR game: Enter VR on a headset, a mouse / touch preview everywhere else,
 * plus the results card. In the headset the engine draws its own menus.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Glasses, Play, RotateCcw, Timer, Volume2, VolumeX } from 'lucide-react';
import { sound } from '../../services/soundService';
import { getLeaderboard, markActivity, starsFor } from '../../services/expo';
import ScoreSubmission from '../expo/ScoreSubmission';
import { GenTechBadge, SysolMark } from '../brand/Brand';
import { VRGame, VRHud, VRPhase, VRResult, VRWorld } from './engine';

export interface VRInfo {
  gameId: string;
  title: string;
  tagline: string;
  icon: string;
  accent: string;
  /** How to play in the headset. */
  controls: { icon: string; label: string }[];
  /** How to play the flat preview. */
  preview: string;
  create: () => VRGame;
}

type Support = 'checking' | 'ready' | 'none';
const SHORT_CARD =
  '[@media(max-height:480px)]:max-w-3xl [@media(max-height:480px)]:p-4 [@media(max-height:480px)]:flex [@media(max-height:480px)]:items-center [@media(max-height:480px)]:gap-6';

export const VRStage: React.FC<{ info: VRInfo; onExitToPortal?: () => void }> = ({ info, onExitToPortal }) => {
  const box = useRef<HTMLDivElement>(null);
  const world = useRef<VRWorld | null>(null);
  const round = useRef(0);
  const exit = useRef(onExitToPortal);
  exit.current = onExitToPortal;
  const [support, setSupport] = useState<Support>('checking');
  const [phase, setPhase] = useState<VRPhase>('lobby');
  const [hud, setHud] = useState<VRHud>({ score: 0, timeLeft: 0 });
  const [over, setOver] = useState<(VRResult & { round: number }) | null>(null);
  const [inVR, setInVR] = useState(false);
  const [error, setError] = useState('');
  const [muted, setMuted] = useState(sound.getIsMuted());

  useEffect(() => {
    const xr = (navigator as any).xr;
    if (!xr) return setSupport('none');
    const check = () => xr.isSessionSupported('immersive-vr').then((ok: boolean) => setSupport(ok ? 'ready' : 'none'), () => setSupport('none'));
    check();
    xr.addEventListener?.('devicechange', check);
    return () => xr.removeEventListener?.('devicechange', check);
  }, []);

  useEffect(() => {
    let w: VRWorld;
    try {
      w = new VRWorld(box.current!, info.create(), {
        title: info.title,
        tagline: info.tagline,
        accent: info.accent,
        steps: info.controls.map((c) => `${c.icon}  ${c.label}`)
      });
    } catch (e) {
      console.warn(e);
      setError('3D graphics are not available in this browser.');
      return;
    }
    world.current = w;
    if ((import.meta as any).env?.DEV) (window as any).__sysolVR = w;
    w.onPhase = (p) => {
      setPhase(p);
      if (p !== 'results') setOver(null);
    };
    w.onHud = setHud;
    w.onResult = (r) => setOver({ ...r, round: ++round.current });
    w.onSession = setInVR;
    w.onExit = () => exit.current?.();
    // Someone wearing the headset counts as active, so the booth doesn't time them out
    const awake = window.setInterval(() => w.worn && markActivity(), 1000);
    return () => {
      window.clearInterval(awake);
      w.dispose();
      world.current = null;
    };
  }, [info]);

  // The score card below saves the score as it appears; then show the board in the headset.
  useEffect(() => {
    if (!over) return;
    const t = window.setTimeout(() => {
      const list = getLeaderboard(info.gameId);
      const newest = list.reduce((m, e) => Math.max(m, e.at), 0);
      world.current?.showResults(over, starsFor(info.gameId, over.score), list.map((e) => ({
        name: e.name, score: e.score, me: e.at === newest && e.score === over.score
      })));
    }, 150);
    return () => window.clearTimeout(t);
  }, [over, info.gameId]);

  const enter = async () => {
    setError('');
    try {
      await world.current?.enterVR();
    } catch (e) {
      console.warn('Could not start VR', e);
      setError('VR could not start. Allow VR when the browser asks, then try again.');
    }
  };

  const vrButton = (
    <button
      onClick={enter}
      className="px-7 py-3 rounded-full font-black text-base text-black flex items-center justify-center gap-2 shadow-xl"
      style={{ background: info.accent }}
    >
      <Glasses className="w-5 h-5" /> Enter VR
    </button>
  );

  return (
    <div ref={box} className="w-full h-full relative overflow-hidden bg-[#05070c] select-none">
      {/* Score */}
      {phase !== 'lobby' && (
        <div className="absolute top-2 sm:top-4 left-2 sm:left-5 z-30 flex flex-wrap items-center gap-2 pointer-events-none max-w-[70%]">
          <div className="flex items-center gap-2 bg-[#0b0f18]/85 backdrop-blur-md px-3 py-2 rounded-2xl border border-white/10">
            <SysolMark size={26} />
            <div>
              <p className="text-[0.5625rem] uppercase tracking-[0.2em] font-bold" style={{ color: info.accent }}>{info.title}</p>
              <p className="text-xl sm:text-2xl font-black leading-none text-white tabular-nums">{hud.score.toLocaleString()}</p>
            </div>
          </div>
          <div className="flex items-center gap-1 bg-[#0b0f18]/85 backdrop-blur-md px-2.5 py-1.5 rounded-full border border-white/10 text-xs font-bold text-white tabular-nums">
            <Timer className="w-3.5 h-3.5" /> {Math.ceil(hud.timeLeft)}s
          </div>
          {hud.extra && (
            <div className="bg-[#0b0f18]/85 backdrop-blur-md px-2.5 py-1.5 rounded-full border border-white/10 text-xs font-bold text-white">{hud.extra}</div>
          )}
        </div>
      )}
      <div className="absolute top-2 sm:top-4 right-2 sm:right-5 z-30 flex items-center gap-2">
        <GenTechBadge compact className="max-[479px]:hidden" />
        <button
          onClick={() => setMuted(sound.toggleMute())}
          className="p-2 rounded-full bg-[#0b0f18]/85 border border-white/10 text-slate-300 hover:bg-white/10"
          aria-label="Toggle sound"
          title="Toggle sound"
        >
          {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" style={{ color: info.accent }} />}
        </button>
      </div>

      {phase === 'countdown' && !inVR && (
        <p className="absolute bottom-10 inset-x-0 z-30 text-center text-white font-bold pointer-events-none px-4">{info.preview}</p>
      )}

      {/* Start card */}
      {phase === 'lobby' && !inVR && (
        <div className="absolute inset-0 z-40 flex justify-center bg-[#05070c]/60 backdrop-blur-[2px] p-3 sm:p-4 overflow-y-auto">
          <div className={`w-full max-w-lg rounded-3xl border border-white/15 bg-[#0b0f18]/95 p-4 sm:p-8 text-center shadow-2xl my-auto ${SHORT_CARD}`}>
            <div className="flex-1 min-w-0">
              <div className="text-4xl sm:text-6xl mb-2 [@media(max-height:480px)]:hidden">{info.icon}</div>
              <p className="text-[0.625rem] uppercase tracking-[0.3em] font-bold text-slate-400 mb-1">Virtual reality · Meta Quest</p>
              <h2 className="text-3xl sm:text-4xl font-black text-white mb-2">{info.title}</h2>
              <p className="text-sm sm:text-base text-slate-300 mb-4">{info.tagline}</p>
              <div className="grid grid-cols-2 gap-2 mb-4 [@media(max-height:480px)]:mb-0 text-left">
                {info.controls.map((c) => (
                  <div key={c.label} className="flex items-center gap-2 rounded-2xl bg-white/5 border border-white/10 px-3 py-2">
                    <span className="text-2xl">{c.icon}</span>
                    <span className="text-xs sm:text-sm text-slate-200 leading-tight">{c.label}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex flex-col items-center gap-3 [@media(max-height:480px)]:w-60 [@media(max-height:480px)]:shrink-0">
              {error && <p className="text-sm text-rose-300">{error}</p>}
              {support === 'ready' && vrButton}
              {support === 'none' && (
                <p className="text-xs sm:text-sm text-slate-300">
                  To play in VR, open <strong className="text-white break-all">{window.location.host}</strong> in the Quest's own browser.
                </p>
              )}
              <button
                onClick={() => world.current?.start()}
                className="px-5 py-2.5 rounded-full font-bold text-sm text-slate-100 bg-white/10 border border-white/15 hover:bg-white/20 flex items-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" /> Try it on this screen
              </button>
              <p className="text-[0.6875rem] text-slate-500">Clear a 2 m × 2 m space. You play standing or seated, without walking.</p>
            </div>
          </div>
        </div>
      )}

      {/* Results. Kept mounted in VR too, because it is what saves the score. */}
      {over && (
        <div className="absolute inset-0 z-40 flex justify-center bg-[#05070c]/70 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-[#0b0f18]/95 p-5 sm:p-6 text-center shadow-2xl my-auto">
            <p className="text-[0.625rem] uppercase tracking-[0.25em] font-bold mb-1" style={{ color: info.accent }}>{info.title}</p>
            <h2 className="text-3xl font-black text-white mb-1">{over.title}</h2>
            <p className="text-sm text-slate-400 mb-2">{over.subtitle}</p>
            <p className="text-5xl font-black text-white tabular-nums mb-2">{over.score.toLocaleString()}</p>
            <ScoreSubmission key={over.round} gameId={info.gameId} score={over.score} accent={info.accent} />
            <button
              onClick={() => world.current?.start()}
              className="mt-4 w-full px-4 py-3 rounded-full font-bold text-sm text-black flex items-center justify-center gap-2"
              style={{ background: info.accent }}
            >
              <RotateCcw className="w-4 h-4" /> Play again
            </button>
            <button
              onClick={() => onExitToPortal?.()}
              className="mt-2 w-full px-4 py-2.5 rounded-full font-bold text-sm text-slate-200 bg-white/5 border border-white/10 hover:bg-white/10"
            >
              Choose another game
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default VRStage;
