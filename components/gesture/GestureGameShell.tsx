/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shared engine for Sysol gesture games.
 * Owns the webcam, MediaPipe Hands, the render loop, mouse/touch fallback,
 * the how-to-play intro + countdown, the 5-second open-palm exit, HUD,
 * results screen with leaderboard, and activity tracking for kiosk idle-return.
 * A game only implements the GestureGame interface.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Heart, Loader2, RotateCcw, Trophy, Volume2, VolumeX, Timer, CameraOff, Play } from 'lucide-react';
import { GestureClassifier } from '../../services/gestureRecognizer';
import { GestureType } from '../../types';
import { sound } from '../../services/soundService';
import { coverView, startHandTracking } from '../../services/handTracking';
import { getLeaderboard, markActivity } from '../../services/expo';
import PalmExitOverlay from '../PalmExitOverlay';
import ScoreSubmission from '../expo/ScoreSubmission';
import { GenTechBadge, SysolMark } from '../brand/Brand';

export interface Pt {
  x: number;
  y: number;
}

export interface TrackedHand {
  /** 21 landmarks in canvas pixels, already mirrored so they match what the player sees. */
  landmarks: Pt[];
  /** Smoothed index fingertip. */
  index: Pt;
  /** Smoothed palm centre (middle-finger knuckle). */
  palm: Pt;
  gesture: GestureType;
  pinching: boolean;
  pinchStart: boolean;
  /** Wrist→middle knuckle distance in px; useful for scale-invariant thresholds. */
  handSize: number;
}

export interface FrameInput {
  hands: TrackedHand[];
  primary: TrackedHand | null;
  /** Unified aim point: primary hand's index tip, or the mouse / touch point. */
  cursor: Pt | null;
  /** Pinch held, or mouse / touch held. */
  action: boolean;
  /** Pinch or press began this frame. */
  actionStart: boolean;
  /** A click / tap landed this frame (pointer only). */
  tap: Pt | null;
  usingPointer: boolean;
}

export interface HudState {
  score: number;
  lives?: number;
  maxLives?: number;
  level?: string | number;
  timeLeft?: number;
  message?: string;
  extra?: string;
}

export interface GameResult {
  title: string;
  subtitle?: string;
  win?: boolean;
  /** Friendly match between two people: don't put it on the leaderboard. */
  unranked?: boolean;
}

export interface GestureGame {
  reset(W: number, H: number): void;
  update(ctx: CanvasRenderingContext2D, W: number, H: number, dt: number, now: number, input: FrameInput): void;
  hud(): HudState;
  isOver(): boolean;
  result?(): GameResult;
  /** Set by the shell when a round is started with one or two people. */
  players?: 1 | 2;
  /** Set by the shell: bottom edge of the score panel, for games that draw near the top. */
  safeTop?: number;
  /** Return false to stop the open-palm exit (e.g. when open palm is a move in the game). */
  allowPalmExit?(): boolean;
}

export interface ControlHint {
  icon: string;
  label: string;
}

interface ShellProps {
  gameId: string;
  title: string;
  /** One-line goal shown on the intro screen. */
  tagline: string;
  icon: string;
  accent: string; // hex
  controls: ControlHint[];
  createGame: () => GestureGame;
  onExitToPortal?: () => void;
  maxHands?: 1 | 2;
  /** Offer a two-person match: two raised hands start it. */
  twoPlayer?: boolean;
  /** How dark the webcam feed is drawn, 0 (clear) … 1 (black). */
  videoDim?: number;
}

type Phase = 'intro' | 'countdown' | 'play';

const PALM_EXIT_MS = 5000;
const THUMBS_RESTART_MS = 800;
const RESULTS_LOCK_MS = 2000; // ignore thumbs-up right after game over so players see their score
const HAND_RAISE_MS = 1200;
const TWO_PLAYER_RAISE_MS = 2500; // time for the second person to put their hand up
const COUNTDOWN_MS = 3000;
const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const topScore = (gameId: string) => getLeaderboard(gameId)[0]?.score ?? 0;

export const GestureGameShell: React.FC<ShellProps> = ({
  gameId,
  title,
  tagline,
  icon,
  accent,
  controls,
  createGame,
  onExitToPortal,
  maxHands = 1,
  twoPlayer = false,
  videoDim = 0.72
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const gameRef = useRef<GestureGame | null>(null);
  if (!gameRef.current) gameRef.current = createGame();
  // Dev-only handle for debugging game state from the browser console.
  if ((import.meta as any).env?.DEV) (window as any).__sysolGame = gameRef.current;
  // Game-world size. Worlds are drawn at a similar size everywhere and zoomed to the screen,
  // so ships, balls and text stay in proportion from phones to expo TVs.
  const sizeRef = useRef({ w: 800, h: 600, zoom: 1 });
  const hudRef = useRef<HTMLDivElement>(null);

  // Latest raw landmarks from MediaPipe, consumed by the render loop.
  const rawHandsRef = useRef<{ lm: { x: number; y: number }[]; handed: string }[]>([]);
  const classifiersRef = useRef<GestureClassifier[]>([new GestureClassifier(), new GestureClassifier()]);
  const smoothRef = useRef<{ index: Pt; palm: Pt; pinching: boolean }[]>([]);
  const pointerRef = useRef<{ x: number; y: number; down: boolean; tap: Pt | null; active: boolean }>({
    x: 0, y: 0, down: false, tap: null, active: false
  });
  const prevActionRef = useRef(false);
  const palmStartRef = useRef<number | null>(null);
  const palmAnchorRef = useRef<Pt | null>(null);
  const thumbsStartRef = useRef<number | null>(null);
  const overAtRef = useRef<number | null>(null);
  const raiseStartRef = useRef<number | null>(null);
  const twoHandsSinceRef = useRef<number | null>(null);
  const [handsUp, setHandsUp] = useState(0);
  const countdownStartRef = useRef<number>(0);
  const onExitRef = useRef(onExitToPortal);
  onExitRef.current = onExitToPortal;

  const [loading, setLoading] = useState(true);
  const loadingRef = useRef(true);
  loadingRef.current = loading;
  const [phase, setPhaseState] = useState<Phase>('intro');
  const phaseRef = useRef<Phase>('intro');
  const setPhase = (p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  };
  const [raiseProgress, setRaiseProgress] = useState(0);
  const [countdown, setCountdown] = useState(3);
  const [cameraError, setCameraError] = useState(false);
  const [hud, setHud] = useState<HudState>({ score: 0 });
  const [over, setOver] = useState<(GameResult & { score: number; round: number }) | null>(null);
  const roundRef = useRef(0);
  const [best, setBest] = useState<number>(() => topScore(gameId));
  const [palmProgress, setPalmProgress] = useState(0);
  const [restartProgress, setRestartProgress] = useState(0);
  const [muted, setMuted] = useState(sound.getIsMuted());
  // The controls card is shown for the first seconds of play, then tucks away so it never covers the game.
  const [showControls, setShowControls] = useState(false);
  useEffect(() => {
    if (phase !== 'play') return;
    // Too big for phones; there the "? Controls" button opens it.
    setShowControls(window.innerWidth >= 640 && window.innerHeight > 480);
    const t = window.setTimeout(() => setShowControls(false), 7000);
    return () => window.clearTimeout(t);
  }, [phase, over]);

  const beginCountdown = (players?: 1 | 2) => {
    if (phaseRef.current === 'countdown') return;
    if (players && gameRef.current) {
      gameRef.current.players = players;
      gameRef.current.reset(sizeRef.current.w, sizeRef.current.h);
    }
    countdownStartRef.current = performance.now();
    setCountdown(3);
    setPhase('countdown');
    sound.playGestureActivate('thumbs_up');
  };

  const restart = () => {
    if (!gameRef.current) return;
    gameRef.current.reset(sizeRef.current.w, sizeRef.current.h);
    overAtRef.current = null;
    thumbsStartRef.current = null;
    setRestartProgress(0);
    setOver(null);
    setBest(topScore(gameId));
    beginCountdown();
  };
  const restartRef = useRef(restart);
  restartRef.current = restart;
  const beginRef = useRef(beginCountdown);
  beginRef.current = beginCountdown;

  // --- MediaPipe camera ---------------------------------------------------
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    // If the camera never answers, let the player use mouse / touch.
    const fallbackTimer = window.setTimeout(() => setLoading(false), 7000);
    const stop = startHandTracking(video, {
      maxHands,
      onError: () => {
        rawHandsRef.current = [];
        setCameraError(true);
        setLoading(false);
      },
      onResults: (results: any) => {
        setLoading(false);
        const list = results.multiHandLandmarks || [];
        const handed = results.multiHandedness || [];
        rawHandsRef.current = list.map((lm: any, i: number) => ({ lm, handed: handed[i]?.label || '' }));
        if (list.length) markActivity();
      }
    });
    return () => {
      window.clearTimeout(fallbackTimer);
      stop();
    };
  }, [maxHands]);

  // --- Render loop -------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = container.clientWidth;
      const h = container.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      const zoom = Math.max(0.6, Math.min(3, Math.min(w, h) / 760));
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      sizeRef.current = { w: w / zoom, h: h / zoom, zoom };
    };
    const fitSafeTop = () => {
      const hud = hudRef.current;
      if (hud) gameRef.current!.safeTop = (hud.offsetTop + hud.offsetHeight) / sizeRef.current.zoom;
    };
    fit();
    fitSafeTop();
    gameRef.current!.reset(sizeRef.current.w, sizeRef.current.h);

    const ro = new ResizeObserver(fit);
    ro.observe(container);

    let raf = 0;
    let last = performance.now();
    let lastHudPush = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { w: W, h: H } = sizeRef.current;
      const game = gameRef.current!;

      // 1. Webcam background (mirrored), dimmed.
      ctx.save();
      ctx.fillStyle = '#05070c';
      ctx.fillRect(0, 0, W, H);
      const video = videoRef.current;
      const view = video?.videoWidth ? coverView(video.videoWidth, video.videoHeight, W, H) : null;
      if (video && view && video.readyState >= 2) {
        ctx.translate(W, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, view.sx, view.sy, view.sw, view.sh, 0, 0, W, H);
      }
      ctx.restore();
      ctx.fillStyle = `rgba(5,7,12,${videoDim})`;
      ctx.fillRect(0, 0, W, H);

      // 2. Build hand input.
      const raw = rawHandsRef.current;
      // The tracker can list two hands in either order from frame to frame; keep each in its slot.
      const was = smoothRef.current;
      if (raw.length === 2 && was.length === 2) {
        const at = (h: (typeof raw)[0]) => {
          const p = (view ? view.map([h.lm[9]]) : [h.lm[9]])[0];
          return { x: (1 - p.x) * W, y: p.y * H };
        };
        const [a, b] = raw.map(at);
        const d = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);
        if (d(a, was[1].palm) + d(b, was[0].palm) < d(a, was[0].palm) + d(b, was[1].palm)) raw.reverse();
      }
      const videoAspect = video?.videoWidth ? video.videoWidth / video.videoHeight : 16 / 9;
      const hands: TrackedHand[] = raw.map((h, i) => {
        const pts = (view ? view.map(h.lm) : h.lm).map((p) => ({ x: (1 - p.x) * W, y: p.y * H }));
        const result = classifiersRef.current[i].classify(h.lm, W, H, videoAspect);
        const handSize = Math.hypot(pts[0].x - pts[9].x, pts[0].y - pts[9].y) || 1;
        const prev = smoothRef.current[i];
        const wasPinching = prev?.pinching ?? false;
        // Starting needs a steady pinch, so closing into a fist doesn't fire one on the way.
        const pinching = wasPinching ? result.pinchRatio < 0.55 && !result.isFist : result.gesture === 'pinch' && result.rawGesture === 'pinch';
        const index = prev ? { x: lerp(prev.index.x, pts[8].x, 0.55), y: lerp(prev.index.y, pts[8].y, 0.55) } : pts[8];
        const palm = prev ? { x: lerp(prev.palm.x, pts[9].x, 0.45), y: lerp(prev.palm.y, pts[9].y, 0.45) } : pts[9];
        smoothRef.current[i] = { index, palm, pinching };
        return { landmarks: pts, index, palm, gesture: result.gesture, pinching, pinchStart: pinching && !wasPinching, handSize };
      });
      smoothRef.current.length = hands.length;

      const ptr = pointerRef.current;
      const primary = hands[0] || null;
      const usingPointer = !primary && ptr.active;
      const cursor = primary ? primary.index : ptr.active ? { x: ptr.x, y: ptr.y } : null;
      const action = primary ? primary.pinching : ptr.down;
      const playing = phaseRef.current === 'play' && !loadingRef.current;
      const input: FrameInput = {
        hands,
        primary,
        cursor,
        action,
        actionStart: action && !prevActionRef.current,
        tap: playing ? ptr.tap : null,
        usingPointer
      };
      prevActionRef.current = action;
      ptr.tap = null;

      // 3. Intro: raise a hand (held ~1s) to start; then a 3-2-1 countdown.
      if (phaseRef.current === 'intro' && !loadingRef.current) {
        if (primary) {
          if (!raiseStartRef.current) raiseStartRef.current = now;
          const pct = Math.min(100, ((now - raiseStartRef.current) / (twoPlayer ? TWO_PLAYER_RAISE_MS : HAND_RAISE_MS)) * 100);
          setRaiseProgress(pct);
          if (hands.length < 2) twoHandsSinceRef.current = null;
          else twoHandsSinceRef.current ??= now;
          setHandsUp(hands.length);
          if (pct >= 100) {
            raiseStartRef.current = null;
            setRaiseProgress(0);
            beginRef.current(twoPlayer && twoHandsSinceRef.current && now - twoHandsSinceRef.current > 400 ? 2 : 1);
          }
        } else if (raiseStartRef.current) {
          raiseStartRef.current = null;
          setRaiseProgress(0);
        }
      }
      if (phaseRef.current === 'countdown') {
        const left = COUNTDOWN_MS - (now - countdownStartRef.current);
        const n = Math.ceil(left / 1000);
        setCountdown(n);
        if (left <= 0) {
          setPhase('play');
          roundRef.current++;
          sound.playSwish(1.4);
        }
      }

      // 4. Game. Frozen (dt = 0) while loading, in the intro/countdown, or after game over.
      const isOver = game.isOver();
      ctx.save();
      game.update(ctx, W, H, isOver || !playing ? 0 : dt, now, input);
      ctx.restore();

      // 5. Hand skeleton overlay.
      for (const hand of hands) {
        ctx.save();
        ctx.strokeStyle = 'rgba(148, 230, 255, 0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (const [a, b] of HAND_CONNECTIONS) {
          ctx.moveTo(hand.landmarks[a].x, hand.landmarks[a].y);
          ctx.lineTo(hand.landmarks[b].x, hand.landmarks[b].y);
        }
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        for (const p of hand.landmarks) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 6. Palm-exit (palm must be held still) + thumbs-up restart.
      const allowExit = game.allowPalmExit ? game.allowPalmExit() : true;
      if (primary && primary.gesture === 'open_palm' && (allowExit || isOver) && phaseRef.current !== 'intro') {
        const anchor = palmAnchorRef.current;
        if (!palmStartRef.current || !anchor || Math.hypot(primary.palm.x - anchor.x, primary.palm.y - anchor.y) > primary.handSize * 0.6) {
          palmStartRef.current = now;
          palmAnchorRef.current = { ...primary.palm };
          setPalmProgress(0);
        }
        const held = now - palmStartRef.current;
        if (held > 600) setPalmProgress(Math.min(100, (held / PALM_EXIT_MS) * 100));
        if (held >= PALM_EXIT_MS) {
          palmStartRef.current = null;
          setPalmProgress(0);
          sound.playVictory();
          onExitRef.current?.();
        }
      } else if (palmStartRef.current) {
        palmStartRef.current = null;
        setPalmProgress(0);
      }

      if (isOver) {
        if (overAtRef.current === null) {
          overAtRef.current = now;
          const res = game.result ? game.result() : { title: 'Game Over' };
          setOver({ ...res, score: game.hud().score, round: roundRef.current });
          if (res.win) sound.playVictoryFanfare();
          else sound.playStrike();
        }
        if (primary && primary.gesture === 'thumbs_up' && now - overAtRef.current > RESULTS_LOCK_MS) {
          if (!thumbsStartRef.current) thumbsStartRef.current = now;
          const held = now - thumbsStartRef.current;
          setRestartProgress(Math.min(100, (held / THUMBS_RESTART_MS) * 100));
          if (held >= THUMBS_RESTART_MS) restartRef.current();
        } else if (thumbsStartRef.current) {
          thumbsStartRef.current = null;
          setRestartProgress(0);
        }
      }

      if (now - lastHudPush > 100) {
        lastHudPush = now;
        fitSafeTop();
        setHud({ ...game.hud() });
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [gameId, videoDim, twoPlayer]);

  // --- Pointer fallback (mouse / touch) ----------------------------------
  const toLocal = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const { zoom } = sizeRef.current;
    return { x: (e.clientX - rect.left) / zoom, y: (e.clientY - rect.top) / zoom };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    Object.assign(pointerRef.current, toLocal(e), { active: true });
    markActivity();
  };
  const onPointerDown = (e: React.PointerEvent) => {
    const p = toLocal(e);
    Object.assign(pointerRef.current, p, { down: true, active: true, tap: p });
    markActivity();
    try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch {}
  };
  const onPointerUp = () => {
    pointerRef.current.down = false;
    if (window.matchMedia?.('(pointer: coarse)').matches) pointerRef.current.active = false;
  };

  const toggleMute = () => setMuted(sound.toggleMute());

  return (
    <div ref={containerRef} className="w-full h-full relative overflow-hidden bg-[#05070c] select-none touch-none">
      <video ref={videoRef} className="hidden" playsInline muted />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 block"
        style={{ transform: 'none' }}
        onPointerMove={onPointerMove}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => {
          pointerRef.current.active = false;
          pointerRef.current.down = false;
        }}
      />

      {/* HUD: left */}
      <div ref={hudRef} className="absolute top-2 sm:top-4 left-2 sm:left-5 z-30 flex flex-col gap-1.5 sm:gap-2 pointer-events-none max-w-[60%]">
        <div className="flex items-center gap-2 bg-[#0b0f18]/85 backdrop-blur-md px-3 py-2 rounded-2xl border border-white/10 shadow-xl">
          <SysolMark size={26} />
          <div>
            <p className="text-[0.5625rem] uppercase tracking-[0.2em] font-bold" style={{ color: accent }}>{title}</p>
            <p className="text-xl sm:text-2xl font-black leading-none text-white tabular-nums">{hud.score.toLocaleString()}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {hud.lives !== undefined && (
            <div className="flex items-center gap-1 bg-[#0b0f18]/85 backdrop-blur-md px-2.5 py-1.5 rounded-full border border-white/10">
              {Array.from({ length: hud.maxLives ?? hud.lives }).map((_, i) => (
                <Heart key={i} className={`w-3.5 h-3.5 ${i < hud.lives! ? 'text-rose-500 fill-rose-500' : 'text-slate-600'}`} />
              ))}
            </div>
          )}
          {hud.timeLeft !== undefined && (
            <div
              className={`flex items-center gap-1 bg-[#0b0f18]/85 backdrop-blur-md px-2.5 py-1.5 rounded-full border text-xs font-bold tabular-nums ${
                hud.timeLeft <= 10 ? 'border-rose-500/60 text-rose-300 animate-pulse' : 'border-white/10 text-white'
              }`}
            >
              <Timer className="w-3.5 h-3.5" /> {Math.ceil(hud.timeLeft)}s
            </div>
          )}
          {hud.level !== undefined && (
            <div className="bg-[#0b0f18]/85 backdrop-blur-md px-2.5 py-1.5 rounded-full border border-white/10 text-xs font-bold text-white">
              {typeof hud.level === 'number' ? `Wave ${hud.level}` : hud.level}
            </div>
          )}
          {hud.extra && (
            <div className="bg-[#0b0f18]/85 backdrop-blur-md px-2.5 py-1.5 rounded-full border border-white/10 text-xs font-bold text-white">
              {hud.extra}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-[0.625rem] text-slate-400 bg-black/40 rounded-full px-2 py-0.5 w-fit [@media(max-height:480px)]:hidden">
          <Trophy className="w-3 h-3 text-amber-400" /> Top score {best.toLocaleString()}
        </div>
        {!loading && cameraError && phase !== 'play' && (
          <div className="flex items-center gap-1.5 text-[0.625rem] text-amber-200 bg-amber-500/15 border border-amber-500/40 rounded-full px-2 py-0.5 w-fit">
            <CameraOff className="w-3 h-3" /> No camera: mouse / touch mode
          </div>
        )}
      </div>

      {/* HUD: right */}
      <div className="absolute top-2 sm:top-4 right-2 sm:right-5 z-30 flex flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          <GenTechBadge compact className="max-[379px]:hidden" />
          <button
            onClick={toggleMute}
            className="p-2 rounded-full bg-[#0b0f18]/85 border border-white/10 text-slate-300 hover:bg-white/10"
            title="Toggle sound"
            aria-label="Toggle sound"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" style={{ color: accent }} />}
          </button>
        </div>
        {phase === 'play' && !over && (
          <button
            onClick={() => setShowControls((v) => !v)}
            className="px-2.5 py-1 rounded-full bg-[#0b0f18]/85 border border-white/10 text-[0.6875rem] font-bold text-slate-300 hover:bg-white/10"
          >
            {showControls ? 'Hide controls' : '? Controls'}
          </button>
        )}
        {phase === 'play' && showControls && (
          <div className="flex flex-col gap-1 bg-[#0b0f18]/80 backdrop-blur-md rounded-2xl border border-white/10 p-2.5 pointer-events-none">
            {controls.map((c) => (
              <div key={c.label} className="flex items-center gap-2 text-[0.6875rem] text-slate-300">
                <span className="text-base w-5 text-center">{c.icon}</span>
                <span>{c.label}</span>
              </div>
            ))}
            <div className="flex items-center gap-2 text-[0.6875rem] text-slate-500 border-t border-white/10 pt-1 mt-0.5">
              <span className="text-base w-5 text-center">🖐️</span>
              <span>Hold still 5s to exit</span>
            </div>
          </div>
        )}
      </div>

      {/* Centre message */}
      {hud.message && phase === 'play' && !over && (
        <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-30 pointer-events-none px-4 py-2 rounded-2xl bg-[#0b0f18]/85 border border-white/15 text-sm font-bold text-white text-center shadow-xl w-max max-w-[92%]">
          {hud.message}
        </div>
      )}

      <PalmExitOverlay progress={palmProgress} remainingSeconds={Math.max(1, Math.ceil(((100 - palmProgress) / 100) * (PALM_EXIT_MS / 1000)))} />

      {/* Loading */}
      {loading && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#05070c]/90 text-white gap-3">
          <SysolMark size={64} className="animate-pulse" />
          <div className="flex items-center gap-2 text-sm text-slate-300">
            <Loader2 className="w-4 h-4 animate-spin" style={{ color: accent }} /> Starting camera & hand tracking…
          </div>
          <p className="text-xs text-slate-500">Allow camera access when your browser asks</p>
        </div>
      )}

      {/* Intro: how to play */}
      {!loading && phase === 'intro' && (
        <div className="absolute inset-0 z-40 flex justify-center bg-[#05070c]/75 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-3xl border border-white/15 bg-[#0b0f18]/95 p-4 sm:p-8 text-center shadow-2xl my-auto [@media(max-height:480px)]:max-w-3xl [@media(max-height:480px)]:p-4 [@media(max-height:480px)]:flex [@media(max-height:480px)]:items-center [@media(max-height:480px)]:gap-6">
            <div className="flex-1 min-w-0">
            <div className="text-4xl sm:text-6xl mb-2 [@media(max-height:480px)]:hidden">{icon}</div>
            <p className="text-[0.625rem] uppercase tracking-[0.3em] font-bold text-slate-400 mb-1">How to play</p>
            <h2 className="text-3xl sm:text-4xl font-black text-white mb-2">{title}</h2>
            <p className="text-sm sm:text-base text-slate-300 mb-5">{tagline}</p>
            <div className="grid grid-cols-2 gap-2 mb-4 sm:mb-6 [@media(max-height:480px)]:mb-0 text-left">
              {controls.map((c) => (
                <div key={c.label} className="flex items-center gap-2 rounded-2xl bg-white/5 border border-white/10 px-3 py-2.5">
                  <span className="text-2xl">{c.icon}</span>
                  <span className="text-xs sm:text-sm text-slate-200 leading-tight">{c.label}</span>
                </div>
              ))}
            </div>
            </div>
            <div className="flex flex-col items-center gap-3 [@media(max-height:480px)]:w-52 [@media(max-height:480px)]:shrink-0">
              <div className={`relative w-24 h-24 items-center justify-center ${cameraError ? 'hidden' : 'flex'}`}>
                <svg className="absolute inset-0 -rotate-90" viewBox="0 0 96 96">
                  <circle cx="48" cy="48" r="42" stroke="rgba(255,255,255,0.12)" strokeWidth="6" fill="none" />
                  <circle
                    cx="48" cy="48" r="42" stroke={accent} strokeWidth="6" fill="none" strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 42}
                    strokeDashoffset={2 * Math.PI * 42 * (1 - raiseProgress / 100)}
                  />
                </svg>
                <span className={`text-4xl ${raiseProgress > 0 ? '' : 'animate-bounce'}`}>✋</span>
              </div>
              <p className="text-base font-bold text-white">
                {cameraError ? 'No camera found: tap Start to play with touch / mouse' : twoPlayer
                  ? handsUp === 2
                    ? 'Two hands: 2-player match!'
                    : 'One hand: play the AI. Two hands: play a friend'
                  : 'Raise your hand to start'}
              </p>
              <button
                onClick={() => beginCountdown(1)}
                className="px-6 py-2.5 rounded-full font-bold text-sm text-black flex items-center gap-2"
                style={{ background: accent }}
              >
                <Play className="w-4 h-4 fill-current" /> Start
              </button>
              {twoPlayer && !cameraError && (
                <button
                  onClick={() => beginCountdown(2)}
                  className="px-5 py-2 rounded-full font-bold text-sm text-slate-100 bg-white/10 border border-white/15 hover:bg-white/20"
                >
                  🙌 2 players
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Countdown */}
      {!loading && phase === 'countdown' && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center pointer-events-none">
          <div
            key={countdown}
            className="text-[clamp(5rem,38vmin,24rem)] font-black leading-none animate-ping-once"
            style={{ color: accent, textShadow: `0 0 40px ${accent}` }}
          >
            {countdown > 0 ? countdown : 'GO!'}
          </div>
          <p className="text-white/80 font-bold mt-2">Get ready…</p>
        </div>
      )}


      {/* Results */}
      {over && (
        <div className="absolute inset-0 z-40 flex justify-center bg-[#05070c]/70 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-[#0b0f18]/95 p-5 sm:p-6 text-center shadow-2xl my-auto">
            <p className="text-[0.625rem] uppercase tracking-[0.25em] font-bold mb-1" style={{ color: accent }}>{title}</p>
            <h2 className="text-3xl font-black text-white mb-1">{over.title}</h2>
            {over.subtitle && <p className="text-sm text-slate-400 mb-3">{over.subtitle}</p>}
            {!over.unranked && <p className="text-5xl font-black text-white tabular-nums mb-2">{over.score.toLocaleString()}</p>}
            {!over.unranked && <ScoreSubmission key={over.round} gameId={gameId} score={over.score} accent={accent} />}
            <button
              onClick={restart}
              className="relative mt-4 w-full overflow-hidden px-4 py-3 rounded-full font-bold text-sm text-black flex items-center justify-center gap-2"
              style={{ background: accent }}
            >
              <span className="absolute inset-y-0 left-0 bg-white/40 transition-all duration-75" style={{ width: `${restartProgress}%` }} />
              <RotateCcw className="w-4 h-4 relative" />
              <span className="relative">Play again</span>
            </button>
            <button
              onClick={() => onExitToPortal?.()}
              className="mt-2 w-full px-4 py-2.5 rounded-full font-bold text-sm text-slate-200 bg-white/5 border border-white/10 hover:bg-white/10"
            >
              Choose another game
            </button>
            <p className="text-[0.6875rem] text-slate-500 mt-3">Hold 👍 to replay · hold 🖐️ still to exit</p>
          </div>
        </div>
      )}
    </div>
  );
};

export default GestureGameShell;
