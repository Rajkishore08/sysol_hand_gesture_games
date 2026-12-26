/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useEffect, useState } from 'react';
import { Camera, Hand, Volume2, VolumeX } from 'lucide-react';
import { sound } from '../services/soundService';
import { startHandTracking } from '../services/handTracking';
import { GestureClassifier } from '../services/gestureRecognizer';
import { BRAND, BrandFooter, GenTechBadge, SysolLogo } from './brand/Brand';
import HallOfFame from './expo/HallOfFame';
import PlayerPass, { useScores } from './expo/PlayerPass';
import AttractScreen from './expo/AttractScreen';
import { getCurrentPlayer, getPlayerStars, markActivity, toggleFullscreen } from '../services/expo';
import { Maximize } from 'lucide-react';

export type SelectedGame =
  | 'fruitninja'
  | 'angrybirds'
  | 'starpilot'
  | 'skypop'
  | 'neonrally'
  | 'handduel'
  | 'mathcatch'
  | 'signalrecall'
  | 'palmkeeper'
  | 'skyarcher'
  | 'reactorrescue';

interface LandingPageProps {
  onSelectGame: (game: SelectedGame) => void;
}

interface GameCardInfo {
  id: SelectedGame;
  title: string;
  tagline: string;
  icon: string;
  badge: string;
  badgeColor: string;
  kind: 'camera' | 'vr';
}

const GAMES: GameCardInfo[] = [
  { id: 'fruitninja', title: 'Fruit Ninja AR', tagline: 'Slash flying fruit with your fingertip and dodge the bombs.', icon: '🍉', badge: 'ACTION', badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', kind: 'camera' },
  { id: 'angrybirds', title: 'Angry Birds AR', tagline: 'Pinch, pull and let go to knock down the fortress.', icon: '🎯', badge: 'AIM', badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/30', kind: 'camera' },
  { id: 'starpilot', title: 'Star Pilot', tagline: 'Steer a starfighter with one finger. Pinch to unleash a Nova.', icon: '🚀', badge: 'ACTION', badgeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30', kind: 'camera' },
  { id: 'skypop', title: 'Sky Pop', tagline: 'Pop rising balloons with both hands before time runs out.', icon: '🎈', badge: 'TWO HANDS', badgeColor: 'bg-pink-500/20 text-pink-300 border-pink-500/30', kind: 'camera' },
  { id: 'palmkeeper', title: 'Palm Keeper', tagline: 'You are the goalkeeper. Block every shot with your palms.', icon: '🧤', badge: 'FULL BODY', badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', kind: 'camera' },
  { id: 'neonrally', title: 'Neon Rally', tagline: 'Your hand is the paddle. Play the AI or a friend.', icon: '🏓', badge: '1–2 PLAYERS', badgeColor: 'bg-lime-500/20 text-lime-300 border-lime-500/30', kind: 'camera' },
  { id: 'mathcatch', title: 'Math Catch', tagline: 'Solve the sum and touch the right answer before it falls.', icon: '🧮', badge: 'MATHS', badgeColor: 'bg-sky-500/20 text-sky-300 border-sky-500/30', kind: 'camera' },
  { id: 'signalrecall', title: 'Signal Recall', tagline: 'Remember the hand signs and copy them back in order.', icon: '🧠', badge: 'MEMORY', badgeColor: 'bg-purple-500/20 text-purple-300 border-purple-500/30', kind: 'camera' },
  { id: 'handduel', title: 'Hand Duel', tagline: 'Rock, paper, scissors against an AI that learns your habits.', icon: '✊', badge: 'VS AI', badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/30', kind: 'camera' },
  { id: 'skyarcher', title: 'Sky Archer VR', tagline: 'Draw a light bow and shatter crystals from a platform in the sky.', icon: '🏹', badge: 'META QUEST', badgeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30', kind: 'vr' },
  { id: 'reactorrescue', title: 'Reactor Rescue VR', tagline: 'Grab energy cells with your hands and save the reactor.', icon: '⚛️', badge: 'META QUEST', badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', kind: 'vr' }
];

const SECTIONS: { kind: GameCardInfo['kind']; title: string; note: string }[] = [
  { kind: 'camera', title: 'Hand gesture games', note: 'Played with your camera' },
  { kind: 'vr', title: 'Virtual reality', note: 'For Meta Quest, or try them on this screen' }
];

export const LandingPage: React.FC<LandingPageProps> = ({ onSelectGame }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  useScores(); // refresh stars when a score, name or player changes
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraFailed, setCameraFailed] = useState<boolean>(false);
  const [handDetected, setHandDetected] = useState<boolean>(false);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [detectedGesture, setDetectedGesture] = useState<string>('idle');
  const [hoveredGame, setHoveredGame] = useState<SelectedGame | null>(null);
  const [hoverProgress, setHoverProgress] = useState<number>(0);
  const [isMuted, setIsMuted] = useState<boolean>(false);

  // References for gesture tracking & selection timer
  const cardElementsRef = useRef<{ [key in SelectedGame]?: HTMLElement | null }>({});
  const hoverStartTimeRef = useRef<{ game: SelectedGame; time: number } | null>(null);
  const lastTriggerTimeRef = useRef<number>(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Initialize MediaPipe Hands for Game Selection
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const classifier = new GestureClassifier();

    return startHandTracking(video, {
      confidence: 0.65,
      onReady: () => setCameraActive(true),
      onError: () => {
        setCameraActive(false);
        setCameraFailed(true);
      },
      onResults: (results: any) => {
          if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
            setHandDetected(true);
            markActivity();
            const lm = results.multiHandLandmarks[0];

            // Mirrored X for natural interaction
            const screenX = (1 - lm[8].x) * window.innerWidth;
            const screenY = lm[8].y * window.innerHeight;
            setCursorPos({ x: screenX, y: screenY });

            // Hand scrolling: point near the top / bottom edge to scroll the game list.
            const scroller = scrollRef.current;
            if (scroller) {
              const edge = window.innerHeight * 0.14;
              if (screenY > window.innerHeight - edge) scroller.scrollBy({ top: 14 });
              else if (screenY < edge && screenY > 0) scroller.scrollBy({ top: -14 });
            }

            // Same classifier as the games, so signs behave identically everywhere
            const { gesture } = classifier.classify(
              lm,
              window.innerWidth,
              window.innerHeight,
              results.image?.height ? results.image.width / results.image.height : undefined
            );
            const isPinch = gesture === 'pinch';
            const isFist = gesture === 'fist';
            const isThumbsUp = gesture === 'thumbs_up';

            setDetectedGesture(gesture);

            // Test if hand cursor intersects any game card
            let currentHover: SelectedGame | null = null;
            for (const g of GAMES) {
              const el = cardElementsRef.current[g.id];
              if (el) {
                const rect = el.getBoundingClientRect();
                if (
                  screenX >= rect.left &&
                  screenX <= rect.right &&
                  screenY >= rect.top &&
                  screenY <= rect.bottom
                ) {
                  currentHover = g.id;
                  break;
                }
              }
            }

            setHoveredGame(currentHover);

            const now = performance.now();
            if (currentHover) {
              // Instant trigger if player makes pinch, fist, or thumbs_up over card!
              if (
                (isPinch || isFist || isThumbsUp) &&
                now - lastTriggerTimeRef.current > 1500
              ) {
                lastTriggerTimeRef.current = now;
                sound.playVictory();
                onSelectGame(currentHover);
                return;
              }

              // Otherwise charge by hovering over card
              if (!hoverStartTimeRef.current || hoverStartTimeRef.current.game !== currentHover) {
                hoverStartTimeRef.current = { game: currentHover, time: now };
                sound.playSwish(0.8);
                setHoverProgress(0);
              } else {
                const elapsed = now - hoverStartTimeRef.current.time;
                const chargeDuration = 1200; // 1.2s hover
                const pct = Math.min(100, Math.round((elapsed / chargeDuration) * 100));
                setHoverProgress(pct);

                if (pct >= 100 && now - lastTriggerTimeRef.current > 1500) {
                  lastTriggerTimeRef.current = now;
                  sound.playVictory();
                  onSelectGame(currentHover);
                }
              }
            } else {
              hoverStartTimeRef.current = null;
              setHoverProgress(0);
            }
          } else {
            setHandDetected(false);
            setCursorPos(null);
            setHoveredGame(null);
            setHoverProgress(0);
            setDetectedGesture('idle');
          }
      }
    });
  }, [onSelectGame]);

  const toggleSound = () => {
    const muted = sound.toggleMute();
    setIsMuted(muted);
  };

  const currentPlayer = getCurrentPlayer();
  const passStars = getPlayerStars(currentPlayer);

  return (
    <div ref={scrollRef} className="w-full h-full relative overflow-y-auto overflow-x-hidden bg-[#0a0d14] text-white select-none">
      {/* Background Hidden Video for tracking */}
      <video ref={videoRef} className="hidden" playsInline muted />

      {/* Cybernetic Ambient Glow Background */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-32 -left-32 w-96 h-96 rounded-full bg-cyan-500/10 blur-3xl animate-pulse" />
        <div className="absolute top-1/3 -right-32 w-[30rem] h-[30rem] rounded-full bg-violet-500/10 blur-3xl" />
        <div className="absolute -bottom-32 left-1/3 w-[32rem] h-[32rem] rounded-full bg-indigo-500/10 blur-3xl" />
        <div className="absolute inset-0 bg-[radial-gradient(#ffffff08_1px,transparent_1px)] [background-size:24px_24px] opacity-40" />
      </div>

      {/* FLOATING AR HAND CURSOR */}
      {cursorPos && (
        <div
          className="fixed pointer-events-none z-[100] -translate-x-1/2 -translate-y-1/2 transition-transform duration-75"
          style={{ left: `${cursorPos.x}px`, top: `${cursorPos.y}px` }}
        >
          <div className="relative flex items-center justify-center">
            {/* Outer Reticle Ring */}
            <div
              className={`w-12 h-12 rounded-full border-2 border-dashed ${
                hoveredGame ? 'border-cyan-400 animate-spin' : 'border-cyan-400'
              } transition-colors duration-200`}
            />

            {/* Inner Core Dot */}
            <div
              className={`absolute w-3.5 h-3.5 rounded-full ${
                hoveredGame ? 'bg-cyan-400 shadow-[0_0_12px_#22d3ee]' : 'bg-cyan-400 shadow-[0_0_10px_#22d3ee]'
              }`}
            />

            {/* Hover Progress Ring */}
            {hoverProgress > 0 && (
              <svg className="absolute w-16 h-16 -rotate-90">
                <circle
                  cx="32"
                  cy="32"
                  r="28"
                  stroke="#34d399"
                  strokeWidth="3.5"
                  fill="transparent"
                  strokeDasharray={2 * Math.PI * 28}
                  strokeDashoffset={2 * Math.PI * 28 * (1 - hoverProgress / 100)}
                  strokeLinecap="round"
                />
              </svg>
            )}

            {/* Gesture Badge */}
            <div className="absolute -bottom-8 whitespace-nowrap px-2 py-0.5 rounded-full bg-black/80 backdrop-blur-md border border-white/20 text-[0.625rem] font-bold tracking-wider text-cyan-300 shadow-lg">
              {detectedGesture === 'thumbs_up'
                ? '👍 CONFIRM'
                : detectedGesture === 'pinch'
                ? '👌 PINCH SELECT'
                : detectedGesture === 'fist'
                ? '✊ FIST SELECT'
                : '🖐️ POINT / HOVER'}
            </div>
          </div>
        </div>
      )}

      {/* TOP HEADER BAR */}
      <header className="relative z-20 flex items-center justify-between px-3 sm:px-8 py-3 sm:py-5 border-b border-white/10 backdrop-blur-md bg-black/30">
        <div className="flex items-center gap-3">
          <h1 className="sr-only">{BRAND.productLine}</h1>
          <SysolLogo size={40} subtitle="Gesture Arcade" />
          <span className="hidden sm:inline-block px-2 py-0.5 rounded-full bg-white/10 text-[0.625rem] font-semibold text-slate-300">
            {BRAND.version}
          </span>
          <GenTechBadge className="hidden md:inline-flex ml-2" />
        </div>

        {/* CONTROLS & CAMERA STATUS */}
        <div className="flex items-center gap-2 sm:gap-4">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs">
            <Camera className={`w-3.5 h-3.5 ${cameraActive ? 'text-cyan-400 animate-pulse' : 'text-gray-400'}`} />
            <span className="font-medium text-gray-300 text-[0.6875rem] max-[379px]:hidden">
              {cameraActive
                ? handDetected
                  ? 'Hand Tracked'
                  : 'Searching Hand...'
                : cameraFailed
                ? 'Tap to play'
                : 'Connecting Camera...'}
            </span>
          </div>

          <button
            onClick={toggleFullscreen}
            className={`p-2 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 transition-colors ${
              document.fullscreenEnabled || (document as any).webkitFullscreenEnabled ? '' : 'hidden' /* iPhone has no fullscreen */
            }`}
            title="Toggle fullscreen (kiosk mode)"
            aria-label="Toggle fullscreen"
          >
            <Maximize className="w-4 h-4" />
          </button>
          <button
            onClick={toggleSound}
            className="p-2 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 transition-colors"
            title="Toggle Sound"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4 text-cyan-400" />}
          </button>
        </div>
      </header>

      {/* HERO SECTION */}
      <main className="relative z-10 max-w-7xl mx-auto px-3 sm:px-6 py-6 sm:py-12 flex flex-col items-center text-center">
        <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white mb-2 sm:mb-3 leading-tight">
          Play {GAMES.length} games with{' '}
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-indigo-300 to-violet-300">
            nothing but your hands
          </span>
        </h2>
        <p className="text-sm sm:text-base text-slate-300 max-w-2xl mb-6 sm:mb-8">
          {cameraFailed
            ? 'Tap a game to play. Allow the camera to use your hands.'
            : 'Point at a game and hold, or pinch 👌 to start it. Point at the top or bottom edge to scroll.'}
        </p>

        <PlayerPass />

        {SECTIONS.map((section) => (
          <section key={section.kind} className="w-full mb-8 sm:mb-10 text-left">
            <div className="flex flex-wrap items-baseline gap-x-3 mb-3">
              <h3 className="text-xl sm:text-2xl font-black text-white">{section.title}</h3>
              <p className="text-xs sm:text-sm text-slate-400">{section.note}</p>
            </div>
            <div className={`grid gap-3 sm:gap-4 grid-cols-1 min-[480px]:grid-cols-2 ${section.kind === 'vr' ? '' : 'lg:grid-cols-3'}`}>
              {GAMES.filter((g) => g.kind === section.kind).map((game) => {
                const isHovered = hoveredGame === game.id;
                const earned = passStars[game.id] ?? 0;
                return (
                  <button
                    key={game.id}
                    type="button"
                    ref={(el) => {
                      cardElementsRef.current[game.id] = el;
                    }}
                    onClick={() => {
                      sound.playVictory();
                      onSelectGame(game.id);
                    }}
                    className={`relative overflow-hidden rounded-3xl p-4 sm:p-5 flex items-center gap-4 text-left border transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
                      isHovered
                        ? 'border-cyan-300 bg-white/15 scale-[1.02] shadow-2xl shadow-cyan-500/20'
                        : 'border-white/10 bg-white/5 hover:border-white/30 hover:bg-white/10'
                    }`}
                  >
                    {isHovered && (
                      <span className="absolute inset-y-0 left-0 bg-cyan-400/25 pointer-events-none" style={{ width: `${hoverProgress}%` }} />
                    )}
                    <span className="relative text-4xl sm:text-5xl shrink-0">{game.icon}</span>
                    <span className="relative min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2 mb-1">
                        <span className={`px-2 py-0.5 rounded-full text-[0.625rem] font-extrabold tracking-wider border whitespace-nowrap ${game.badgeColor}`}>
                          {game.badge}
                        </span>
                        {currentPlayer && (
                          <span className="text-sm leading-none whitespace-nowrap" role="img" aria-label={`${earned} of 3 stars`}>
                            {[0, 1, 2].map((i) => (
                              <span key={i} className={i < earned ? 'text-amber-400' : 'text-slate-600'}>★</span>
                            ))}
                          </span>
                        )}
                      </span>
                      <span className="block text-lg sm:text-xl font-black text-white leading-tight">{game.title}</span>
                      <span className="block text-xs sm:text-sm text-slate-300 leading-snug mt-0.5">{game.tagline}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}

        <HallOfFame order={GAMES.map((g) => ({ id: g.id, icon: g.icon }))} />

        {/* GESTURE QUICK REFERENCE GUIDE BAR */}
        <div className="w-full bg-white/5 border border-white/10 rounded-2xl p-5 backdrop-blur-md text-left">
          <div className="flex items-center gap-2 mb-3">
            <Hand className="w-4 h-4 text-cyan-400" />
            <h4 className="text-xs uppercase tracking-wider font-extrabold text-white">
              Optical Gesture Controls Quick Reference
            </h4>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-2.5 rounded-xl bg-black/30 border border-white/5">
              <span className="text-lg">☝️</span>
              <p className="font-bold text-white mt-1">Air Point & Hover</p>
              <p className="text-[0.625rem] text-gray-400">Move hand to aim or hover over games to charge launch</p>
            </div>
            <div className="p-2.5 rounded-xl bg-black/30 border border-white/5">
              <span className="text-lg">👌</span>
              <p className="font-bold text-cyan-400 mt-1">Pinch & Pull</p>
              <p className="text-[0.625rem] text-gray-400">Pinch index & thumb to pull slingshot or instant-select game</p>
            </div>
            <div className="p-2.5 rounded-xl bg-black/30 border border-white/5">
              <span className="text-lg">🗡️</span>
              <p className="font-bold text-cyan-400 mt-1">Katana Swipe</p>
              <p className="text-[0.625rem] text-gray-400">Rapidly slash index finger across fruits to slice combos</p>
            </div>
            <div className="p-2.5 rounded-xl bg-black/30 border border-white/5">
              <span className="text-lg">👍</span>
              <p className="font-bold text-amber-400 mt-1">Thumbs Up</p>
              <p className="text-[0.625rem] text-gray-400">Trigger Next Level or Restart Game on game over</p>
            </div>
          </div>
        </div>
      </main>

      <AttractScreen games={GAMES} />

      {/* FOOTER */}
      <BrandFooter />
    </div>
  );
};

export default LandingPage;
