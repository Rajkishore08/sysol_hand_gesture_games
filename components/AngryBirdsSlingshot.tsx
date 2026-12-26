/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { sound } from '../services/soundService';
import { coverView, startHandTracking, worldSize } from '../services/handTracking';
import { askCoach } from '../services/coach';
import { GestureClassifier, GestureDetectionResult } from '../services/gestureRecognizer';
import { Point, Particle, FloatingText, DebugInfo, GestureType } from '../types';
import { 
  Loader2, 
  Trophy, 
  BrainCircuit, 
  RotateCcw, 
  Eye, 
  Terminal, 
  HelpCircle,
  CheckCircle2,
  ChevronRight,
  Volume2, 
  VolumeX, 
  Sparkles, 
  Hand, 
  Monitor,
  Star,
  Gauge
} from 'lucide-react';
import PalmExitOverlay from './PalmExitOverlay';
import ScoreSubmission from './expo/ScoreSubmission';
import { markActivity } from '../services/expo';

export type BirdType = 'red' | 'bomb' | 'split' | 'speed' | 'terence';
export type MaterialType = 'wood' | 'stone' | 'glass' | 'tnt';

export interface Block {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  vx: number;
  vy: number;
  vAngle: number;
  hp: number;
  maxHp: number;
  material: MaterialType;
  color: string;
  borderColor: string;
  isAwake: boolean;
}

export interface Pig {
  id: string;
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  hp: number;
  alive: boolean;
  isKing?: boolean;
}

export interface FlyingBird {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  type: BirdType;
  active: boolean;
  startTime: number;
  hasSplit?: boolean;
}

const GRAVITY = 0.38;
const MAX_DRAG = 145;
// Thumb-to-index gap relative to palm length, so it works at any distance and screen shape
const PINCH_GRAB_DIST = 0.4;
const PINCH_HOLD_DIST = 0.55;
const MIN_FIRE_DRAG = 25;

const getGroundOffset = (height: number): number => {
  return height < 550 ? 50 : 70;
};

// Dynamic responsive positioning: Moves pole to comfortable mid-left area across desktop, tablet, and mobile
const getSlingshotPos = (width: number, height: number): Point => {
  const groundOffset = getGroundOffset(height);
  const groundY = height - groundOffset;

  let xRatio = 0.34;
  let poleHeight = 150;

  if (width < 600) {
    // Mobile phones: compact offset leaving room for fortress on right half
    xRatio = 0.25;
    poleHeight = height < 500 ? 75 : 100;
  } else if (width < 1024) {
    // Tablets: well-balanced mid-left positioning
    xRatio = 0.29;
    poleHeight = height < 650 ? 110 : 130;
  }

  const sx = Math.max(75, Math.min(Math.round(width * xRatio), 450));
  const sy = Math.max(90, groundY - poleHeight);
  return { x: sx, y: sy };
};

const BIRD_CONFIG: Record<BirdType, { label: string, color: string, icon: string, desc: string, power: number, radius: number }> = {
  red:     { label: 'Red Leader',   color: '#e53935', icon: '🔴', desc: 'Heavy, balanced kinetic impact', power: 1.0, radius: 18 },
  speed:   { label: 'Yellow Chuck', color: '#fbc02d', icon: '⚡', desc: 'Aerodynamic speed piercer', power: 1.6, radius: 17 },
  bomb:    { label: 'Black Bomb',   color: '#212121', icon: '💣', desc: 'Explodes on impact, blasting blocks', power: 2.5, radius: 24 },
  split:   { label: 'Blue Triple',  color: '#039be5', icon: '✌️', desc: 'Splits into 3 birds for wide demolition', power: 1.2, radius: 14 },
  terence: { label: 'Big Terence',  color: '#b71c1c', icon: '🪨', desc: 'Massive boulder bird, plows through stone', power: 3.2, radius: 28 }
};

const GESTURE_LABELS: Record<GestureType, { label: string, icon: string, hint: string }> = {
  idle: { label: 'Ready', icon: '🖐️', hint: 'Pinch & pull slingshot to aim; use gestures for powers' },
  pinch: { label: 'Pinch & Pull', icon: '👌', hint: 'Aim slingshot along parabolic trajectory arc' },
  fist: { label: 'Bomb Bird', icon: '✊', hint: 'Arm Black Bomb Bird for explosive blast' },
  peace: { label: 'Triple Split', icon: '✌️', hint: 'Arm Blue Triple Bird to demolish wide structures' },
  thumbs_up: { label: 'Next Level', icon: '👍', hint: 'Show 👍 Thumbs Up to trigger Next Level' },
  open_palm: { label: 'Structural Scan', icon: '🖐️', hint: 'Gemini 3 Flash identifies building weak-points' },
  pointing: { label: 'Air Pointing', icon: '☝️', hint: 'Point to select levels or reset targets' }
};

export interface AngryBirdsSlingshotProps {
  onExitToPortal?: () => void;
}

const AngryBirdsSlingshot: React.FC<AngryBirdsSlingshotProps> = ({ onExitToPortal }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameContainerRef = useRef<HTMLDivElement>(null);

  // Slingshot State Refs
  const anchorPos = useRef<Point>({ x: 280, y: 0 });
  const pullPos = useRef<Point>({ x: 280, y: 0 });
  const isPinching = useRef<boolean>(false);
  const isTouchDragging = useRef<boolean>(false);
  const currentBirdType = useRef<BirdType>('red');
  const birdsRemaining = useRef<number>(4);
  const flyingBirds = useRef<FlyingBird[]>([]);
  const blocks = useRef<Block[]>([]);
  const pigs = useRef<Pig[]>([]);
  const totalPigsInLevel = useRef<number>(0);
  const particles = useRef<Particle[]>([]);
  const floatingTexts = useRef<FloatingText[]>([]);
  const screenShake = useRef<{ intensity: number }>({ intensity: 0 });
  const classifierRef = useRef<GestureClassifier>(new GestureClassifier());
  const palmHoldStartRef = useRef<number | null>(null);
  const isAiThinkingRef = useRef<boolean>(false);
  const captureRequestRef = useRef<boolean>(false);
  const aiAimPointRef = useRef<Point | null>(null);

  const levelRef = useRef<number>(1);
  const levelClearedRef = useRef<boolean>(false);
  const gameOverRef = useRef<boolean>(false);
  const hasShotFired = useRef<boolean>(false);
  const nextLevelRef = useRef<() => void>(() => {});
  const pinchStartTime = useRef<number>(0);
  const lostHandFrames = useRef<number>(0);

  // React State
  const [loading, setLoading] = useState(true);
  const [score, setScore] = useState(0);
  const [level, setLevel] = useState(1);
  const [palmExitProgress, setPalmExitProgress] = useState(0);
  const [palmExitRemaining, setPalmExitRemaining] = useState(5);
  const [levelCleared, setLevelCleared] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [selectedBird, setSelectedBird] = useState<BirdType>('red');
  const [birdsLeft, setBirdsLeft] = useState(4);
  const [currentGesture, setCurrentGesture] = useState<GestureType>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [showGestureGuide, setShowGestureGuide] = useState(false);
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [aiHint, setAiHint] = useState<string>("Analyzing fortress architecture...");
  const [aiRationale, setAiRationale] = useState<string | null>(null);
  const [debugInfo, setDebugInfo] = useState<DebugInfo | null>(null);
  const [stars, setStars] = useState(3);
  const [pullPowerPct, setPullPowerPct] = useState(0);

  useEffect(() => {
    currentBirdType.current = selectedBird;
  }, [selectedBird]);

  const addFloatingText = (text: string, x: number, y: number, color = '#ffffff', scale = 1.0) => {
    floatingTexts.current.push({
      id: `${Date.now()}-${Math.random()}`,
      text,
      x,
      y,
      vy: -1.6,
      color,
      alpha: 1.0,
      scale
    });
  };

  const createDebris = (x: number, y: number, color: string, count = 12, speed = 8) => {
    for (let i = 0; i < count; i++) {
      particles.current.push({
        x,
        y,
        vx: (Math.random() - 0.5) * speed,
        vy: (Math.random() - 0.7) * speed,
        life: 1.0,
        color
      });
    }
  };

  // --- 4 EXPANDED HANDCRAFTED LEVELS ---
  const loadLevel = useCallback((lvl: number, canvasWidth: number, canvasHeight: number) => {
    const groundOffset = getGroundOffset(canvasHeight);
    const groundY = canvasHeight - groundOffset;

    // Responsive scaling: scales structures cleanly on mobile (<600px) and tablet (<1024px)
    const s = Math.max(0.52, Math.min(1.0, Math.min(canvasWidth / 1120, canvasHeight / 680)));
    
    // Position fortress centered in right half, keeping margins safe on phone, tablet & desktop
    const fortressX = canvasWidth < 600
      ? Math.round(canvasWidth * 0.75)
      : canvasWidth < 1024
        ? Math.round(canvasWidth * 0.74)
        : Math.max(canvasWidth * 0.65, Math.min(canvasWidth * 0.78, canvasWidth - 140));

    const mkB = (id: string, dx: number, dy: number, w: number, h: number, hp: number, material: MaterialType, color: string, borderColor: string): Block => ({
      id,
      x: Math.round(fortressX + dx * s),
      y: Math.round(groundY - dy * s),
      w: Math.round(w * s),
      h: Math.round(h * s),
      angle: 0, vx: 0, vy: 0, vAngle: 0,
      hp, maxHp: hp, material, color, borderColor, isAwake: false
    });

    const mkP = (id: string, dx: number, dy: number, radius: number, hp: number, isKing?: boolean): Pig => ({
      id,
      x: Math.round(fortressX + dx * s),
      y: Math.round(groundY - dy * s),
      radius: Math.round(radius * s),
      vx: 0, vy: 0, hp, alive: true, isKing
    });

    flyingBirds.current = [];
    particles.current = [];
    floatingTexts.current = [];
    const birdAllowance = lvl >= 3 ? 5 : 4;
    birdsRemaining.current = birdAllowance;
    setBirdsLeft(birdAllowance);
    hasShotFired.current = false;
    levelClearedRef.current = false;
    gameOverRef.current = false;
    setLevelCleared(false);
    setGameOver(false);
    aiAimPointRef.current = null;
    levelRef.current = lvl;
    setLevel(lvl);

    if (lvl === 1) {
      // LEVEL 1: The Wooden Watchtower (9 blocks, 2 pigs)
      blocks.current = [
        mkB('b1', -55, 40, 22, 80, 60, 'wood', '#8d6e63', '#5d4037'),
        mkB('b2', 55, 40, 22, 80, 60, 'wood', '#8d6e63', '#5d4037'),
        mkB('b3', 0, 88, 145, 16, 55, 'wood', '#a1887f', '#5d4037'),
        mkB('b4', -35, 134, 18, 76, 50, 'wood', '#8d6e63', '#5d4037'),
        mkB('b5', 35, 134, 18, 76, 50, 'wood', '#8d6e63', '#5d4037'),
        mkB('b6', 0, 180, 110, 16, 45, 'glass', 'rgba(128, 222, 234, 0.75)', '#26c6da'),
        mkB('b7', 0, 208, 30, 40, 40, 'wood', '#8d6e63', '#5d4037'),
      ];

      pigs.current = [
        mkP('p1', 0, 20, 20, 30),
        mkP('p2', 0, 116, 18, 25)
      ];
    } else if (lvl === 2) {
      // LEVEL 2: The TNT Citadel (14 blocks, 3 pigs)
      blocks.current = [
        mkB('b1', -80, 45, 26, 90, 140, 'stone', '#78909c', '#455a64'),
        mkB('tnt1', 0, 20, 40, 40, 15, 'tnt', '#e53935', '#b71c1c'),
        mkB('b2', 80, 45, 26, 90, 140, 'stone', '#78909c', '#455a64'),
        mkB('b3', 0, 98, 200, 18, 120, 'stone', '#90a4ae', '#455a64'),
        mkB('b4', -55, 145, 20, 76, 55, 'wood', '#8d6e63', '#5d4037'),
        mkB('b5', 55, 145, 20, 76, 55, 'wood', '#8d6e63', '#5d4037'),
        mkB('b6', 0, 190, 150, 16, 50, 'wood', '#a1887f', '#5d4037'),
        mkB('b7', -25, 225, 16, 54, 25, 'glass', 'rgba(128, 222, 234, 0.75)', '#26c6da'),
        mkB('b8', 25, 225, 16, 54, 25, 'glass', 'rgba(128, 222, 234, 0.75)', '#26c6da'),
        mkB('b9', 0, 258, 80, 12, 35, 'wood', '#8d6e63', '#5d4037'),
      ];

      pigs.current = [
        mkP('p1', -45, 20, 18, 30),
        mkP('p2', 45, 20, 18, 30),
        mkP('p3', 0, 124, 22, 40)
      ];
    } else if (lvl === 3) {
      // LEVEL 3: The Ice & Stone Bastion (18 blocks, 4 pigs)
      blocks.current = [
        mkB('b1', -100, 50, 26, 100, 150, 'stone', '#78909c', '#455a64'),
        mkB('tnt1', -50, 20, 38, 38, 15, 'tnt', '#e53935', '#b71c1c'),
        mkB('b2', 0, 50, 26, 100, 150, 'stone', '#78909c', '#455a64'),
        mkB('tnt2', 50, 20, 38, 38, 15, 'tnt', '#e53935', '#b71c1c'),
        mkB('b3', 100, 50, 26, 100, 150, 'stone', '#78909c', '#455a64'),
        mkB('b4', 0, 108, 235, 18, 130, 'stone', '#90a4ae', '#455a64'),
        mkB('b5', -65, 150, 18, 66, 25, 'glass', 'rgba(128, 222, 234, 0.75)', '#26c6da'),
        mkB('b6', 65, 150, 18, 66, 25, 'glass', 'rgba(128, 222, 234, 0.75)', '#26c6da'),
        mkB('b7', 0, 190, 170, 16, 50, 'wood', '#a1887f', '#5d4037'),
        mkB('b8', -35, 228, 16, 60, 25, 'glass', 'rgba(128, 222, 234, 0.75)', '#26c6da'),
        mkB('b9', 35, 228, 16, 60, 25, 'glass', 'rgba(128, 222, 234, 0.75)', '#26c6da'),
        mkB('b10', 0, 264, 100, 12, 35, 'wood', '#8d6e63', '#5d4037'),
      ];

      pigs.current = [
        mkP('p1', -50, 55, 18, 25),
        mkP('p2', 50, 55, 18, 25),
        mkP('p3', 0, 134, 20, 35),
        mkP('p4', 0, 212, 22, 45, true)
      ];
    } else {
      // LEVEL 4: Fortress Overlord Mega Castle (24 blocks, 5 pigs, King Pig)
      blocks.current = [
        mkB('b1', -110, 55, 26, 110, 160, 'stone', '#78909c', '#455a64'),
        mkB('tnt1', -60, 20, 40, 40, 15, 'tnt', '#e53935', '#b71c1c'),
        mkB('b2', -10, 55, 26, 110, 160, 'stone', '#78909c', '#455a64'),
        mkB('tnt2', 40, 20, 40, 40, 15, 'tnt', '#e53935', '#b71c1c'),
        mkB('b3', 90, 55, 26, 110, 160, 'stone', '#78909c', '#455a64'),
        mkB('tnt3', 140, 20, 40, 40, 15, 'tnt', '#e53935', '#b71c1c'),
        mkB('b4', 190, 55, 26, 110, 160, 'stone', '#78909c', '#455a64'),
        mkB('b5', 40, 118, 330, 18, 140, 'stone', '#90a4ae', '#455a64'),
        mkB('b6', -70, 165, 20, 76, 60, 'wood', '#8d6e63', '#5d4037'),
        mkB('b7', 10, 165, 20, 76, 60, 'wood', '#8d6e63', '#5d4037'),
        mkB('b8', 90, 165, 20, 76, 60, 'wood', '#8d6e63', '#5d4037'),
        mkB('b9', 170, 165, 20, 76, 60, 'wood', '#8d6e63', '#5d4037'),
        mkB('b10', 50, 210, 270, 16, 65, 'wood', '#a1887f', '#5d4037'),
        mkB('b11', -20, 250, 16, 64, 30, 'glass', 'rgba(128, 222, 234, 0.75)', '#26c6da'),
        mkB('b12', 120, 250, 16, 64, 30, 'glass', 'rgba(128, 222, 234, 0.75)', '#26c6da'),
        mkB('b13', 50, 290, 170, 16, 50, 'wood', '#8d6e63', '#5d4037'),
        mkB('b14', 50, 325, 50, 54, 45, 'stone', '#78909c', '#455a64'),
      ];

      pigs.current = [
        mkP('p1', -60, 60, 18, 30),
        mkP('p2', 40, 60, 18, 30),
        mkP('p3', 140, 60, 18, 30),
        mkP('p4', -30, 150, 20, 35),
        mkP('p5', 50, 245, 26, 80, true)
      ];
    }

    totalPigsInLevel.current = pigs.current.length;

    setTimeout(() => {
      captureRequestRef.current = true;
    }, 1200);
  }, []);

  // --- TNT DETONATION ---
  const triggerTntBlast = (tntX: number, tntY: number) => {
    sound.playBombExplosion();
    screenShake.current.intensity = 24;

    createDebris(tntX, tntY, '#ff5722', 40, 22);
    createDebris(tntX, tntY, '#ffeb3b', 30, 16);
    createDebris(tntX, tntY, '#212121', 15, 10);

    const blastRadius = 155;

    blocks.current.forEach(b => {
      const dist = Math.hypot(b.x - tntX, b.y - tntY);
      if (dist < blastRadius && dist > 1) {
        b.isAwake = true;
        const force = (1 - dist / blastRadius) * 24;
        const angle = Math.atan2(b.y - tntY, b.x - tntX);
        b.vx += Math.cos(angle) * force;
        b.vy += Math.sin(angle) * force - 6;
        b.vAngle += (Math.random() - 0.5) * 0.45;
        b.hp -= 85;
      }
    });

    pigs.current.forEach(p => {
      if (!p.alive) return;
      const dist = Math.hypot(p.x - tntX, p.y - tntY);
      if (dist < blastRadius) {
        p.alive = false;
        sound.playPigPop();
        createDebris(p.x, p.y, '#66bb6a', 20, 12);
        setScore(prev => prev + 5000);
        addFloatingText('+5000 PIG CLEARED!', p.x, p.y - 20, '#66bb6a', 1.4);
      }
    });

    addFloatingText('💥 TNT BLAST!', tntX, tntY - 40, '#ff9800', 1.5);
  };

  // --- GEMINI 3 FLASH STRUCTURAL SCAN ---
  const performAiStructuralAnalysis = async (screenshotBase64: string) => {
    isAiThinkingRef.current = true;
    setIsAiThinking(true);
    setAiHint('Gemini 3 Flash calculating fortress structural keystone...');
    setAiRationale(null);

    const startTime = performance.now();
    const debug: DebugInfo = {
      latency: 0,
      screenshotBase64,
      promptContext: 'Analyzing fortress stability and target pigs',
      rawResponse: '',
      timestamp: new Date().toLocaleTimeString()
    };

    try {
      const reply = await askCoach({
        type: 'fortress',
        image: screenshotBase64.replace(/^data:image\/(png|jpeg|jpg);base64,/, '')
      });
      if (!reply) {
        setAiHint('Aim for the foundation pillars to topple the fortress!');
        return;
      }

      debug.latency = Math.round(performance.now() - startTime);
      const text = reply;
      debug.rawResponse = text;

      const firstBrace = text.indexOf('{');
      const lastBrace = text.lastIndexOf('}');
      const jsonStr = firstBrace !== -1 ? text.substring(firstBrace, lastBrace + 1) : '{}';

      const parsed = JSON.parse(jsonStr);
      debug.parsedResponse = parsed;

      setDebugInfo(debug);
      setAiHint(parsed.message || 'Strike the foundation pillars!');
      setAiRationale(parsed.rationale || null);

      if (parsed.recommendedBird && BIRD_CONFIG[parsed.recommendedBird as BirdType]) {
        setSelectedBird(parsed.recommendedBird as BirdType);
        currentBirdType.current = parsed.recommendedBird as BirdType;
      }

      if (typeof parsed.targetNormalizedX === 'number' && typeof parsed.targetNormalizedY === 'number') {
        const cWidth = canvasRef.current?.width || 1000;
        const cHeight = canvasRef.current?.height || 700;
        aiAimPointRef.current = {
          x: parsed.targetNormalizedX * cWidth,
          y: parsed.targetNormalizedY * cHeight
        };
      }
    } catch (err: any) {
      console.warn('Gemini Analysis error:', err);
      setAiHint('Aim for the base pillars to topple the fortress!');
      debug.error = err.message;
      setDebugInfo(debug);
    } finally {
      isAiThinkingRef.current = false;
      setIsAiThinking(false);
    }
  };

  // --- DRAWING HELPERS ---
  const drawBird = (ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, type: BirdType) => {
    ctx.save();
    const config = BIRD_CONFIG[type];

    if (type === 'bomb') {
      const grad = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.3, radius * 0.1, x, y, radius);
      grad.addColorStop(0, '#616161');
      grad.addColorStop(0.5, '#212121');
      grad.addColorStop(1, '#000000');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#ffa000';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y - radius, 5, 0, Math.PI);
      ctx.stroke();

      ctx.fillStyle = '#ffeb3b';
      ctx.beginPath();
      ctx.arc(x + 5, y - radius - 3, 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'speed') {
      ctx.fillStyle = '#fbc02d';
      ctx.beginPath();
      ctx.moveTo(x + radius * 1.3, y);
      ctx.lineTo(x - radius * 0.8, y - radius * 0.9);
      ctx.lineTo(x - radius * 0.8, y + radius * 0.9);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#f57f17';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (type === 'terence') {
      // Big Terence Boulder Bird
      const grad = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.3, radius * 0.1, x, y, radius);
      grad.addColorStop(0, '#ef5350');
      grad.addColorStop(0.4, '#b71c1c');
      grad.addColorStop(1, '#4a0000');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#212121';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Battle scars
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - radius * 0.4, y - radius * 0.2);
      ctx.lineTo(x - radius * 0.1, y + radius * 0.3);
      ctx.stroke();
    } else {
      const grad = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.3, radius * 0.1, x, y, radius);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.25, config.color);
      grad.addColorStop(1, type === 'red' ? '#b71c1c' : '#01579b');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Eyes
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x + radius * 0.35, y - radius * 0.2, radius * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(x + radius * 0.45, y - radius * 0.2, radius * 0.11, 0, Math.PI * 2);
    ctx.fill();

    // Eyebrows
    ctx.strokeStyle = '#212121';
    ctx.lineWidth = type === 'terence' ? 3.5 : 2.5;
    ctx.beginPath();
    ctx.moveTo(x + radius * 0.05, y - radius * 0.45);
    ctx.lineTo(x + radius * 0.65, y - radius * 0.28);
    ctx.stroke();

    // Beak
    ctx.fillStyle = '#ff9800';
    ctx.beginPath();
    ctx.moveTo(x + radius * 0.4, y - radius * 0.05);
    ctx.lineTo(x + radius * 0.9, y + radius * 0.1);
    ctx.lineTo(x + radius * 0.4, y + radius * 0.25);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  };

  const drawPig = (ctx: CanvasRenderingContext2D, p: Pig) => {
    ctx.save();
    const x = p.x;
    const y = p.y;
    const r = p.radius;

    const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    grad.addColorStop(0, '#a5d6a7');
    grad.addColorStop(0.3, '#66bb6a');
    grad.addColorStop(1, '#2e7d32');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    [-r * 0.6, r * 0.6].forEach(offset => {
      ctx.fillStyle = '#4caf50';
      ctx.beginPath();
      ctx.arc(x + offset, y - r * 0.7, r * 0.3, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.fillStyle = '#81c784';
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.1, r * 0.45, r * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#388e3c';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#1b5e20';
    [-r * 0.18, r * 0.18].forEach(offset => {
      ctx.beginPath();
      ctx.arc(x + offset, y + r * 0.1, r * 0.09, 0, Math.PI * 2);
      ctx.fill();
    });

    [-r * 0.35, r * 0.35].forEach(offset => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x + offset, y - r * 0.25, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.arc(x + offset - 2, y - r * 0.25, r * 0.1, 0, Math.PI * 2);
      ctx.fill();
    });

    if (p.isKing) {
      ctx.fillStyle = '#ffd54f';
      ctx.beginPath();
      ctx.moveTo(x - r * 0.6, y - r * 0.9);
      ctx.lineTo(x - r * 0.3, y - r * 1.35);
      ctx.lineTo(x, y - r * 0.95);
      ctx.lineTo(x + r * 0.3, y - r * 1.35);
      ctx.lineTo(x + r * 0.6, y - r * 0.9);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#f57f17';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.restore();
  };

  const drawBlock = (ctx: CanvasRenderingContext2D, b: Block) => {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle);

    const halfW = b.w / 2;
    const halfH = b.h / 2;

    ctx.fillStyle = b.color;
    ctx.fillRect(-halfW, -halfH, b.w, b.h);

    ctx.strokeStyle = b.borderColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(-halfW, -halfH, b.w, b.h);

    if (b.material === 'tnt') {
      ctx.fillStyle = '#ffeb3b';
      ctx.save();
      ctx.scale(-1, 1); // Counteract canvas CSS scaleX(-1)
      ctx.font = 'bold 13px sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TNT', 0, 0);
      ctx.restore();
    } else if (b.material === 'wood') {
      ctx.strokeStyle = 'rgba(0,0,0,0.15)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-halfW + 4, 0);
      ctx.lineTo(halfW - 4, 0);
      ctx.stroke();
    } else if (b.material === 'glass') {
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-halfW + 4, -halfH + 4);
      ctx.lineTo(halfW - 4, halfH - 4);
      ctx.stroke();
    }

    if (b.hp < b.maxHp) {
      const damageRatio = 1 - b.hp / b.maxHp;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-halfW * damageRatio, -halfH * damageRatio);
      ctx.lineTo(0, 0);
      ctx.lineTo(halfW * damageRatio, halfH * damageRatio * 0.6);
      ctx.stroke();
    }

    ctx.restore();
  };

  // --- INITIALIZE GAME ONCE ---
  useEffect(() => {
    if (!videoRef.current || !canvasRef.current || !gameContainerRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const container = gameContainerRef.current;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const { width, height } = worldSize(container);
    canvas.width = width;
    canvas.height = height;

    anchorPos.current = getSlingshotPos(canvas.width, canvas.height);
    pullPos.current = { ...anchorPos.current };

    loadLevel(levelRef.current, canvas.width, canvas.height);

    const onResults = (results: any) => {
      setLoading(false);

      const { width, height } = worldSize(container);
      if (canvas.width !== width || canvas.height !== height) {
        const oldW = canvas.width;
        const oldGround = canvas.height - getGroundOffset(canvas.height);
        canvas.width = width;
        canvas.height = height;
        anchorPos.current = getSlingshotPos(canvas.width, canvas.height);
        if (hasShotFired.current) {
          // Level in progress: keep its damage and slide it to the new ground and width.
          const dy = canvas.height - getGroundOffset(canvas.height) - oldGround;
          const dx = (canvas.width - oldW) * 0.72;
          [...blocks.current, ...pigs.current].forEach((o) => {
            o.x += dx;
            o.y += dy;
          });
        }
        if (!isPinching.current && flyingBirds.current.length === 0) {
          pullPos.current = { ...anchorPos.current };
        }
        if (!hasShotFired.current && flyingBirds.current.length === 0) {
          loadLevel(levelRef.current, canvas.width, canvas.height);
        }
      }

      ctx.save();
      let shakeX = 0;
      let shakeY = 0;
      if (screenShake.current.intensity > 0.1) {
        shakeX = (Math.random() - 0.5) * screenShake.current.intensity;
        shakeY = (Math.random() - 0.5) * screenShake.current.intensity;
        screenShake.current.intensity *= 0.88;
      }
      ctx.translate(shakeX, shakeY);

      ctx.clearRect(-20, -20, canvas.width + 40, canvas.height + 40);

      const view = results.image ? coverView(results.image.width, results.image.height, canvas.width, canvas.height) : null;
      if (view) ctx.drawImage(results.image, view.sx, view.sy, view.sw, view.sh, 0, 0, canvas.width, canvas.height);
      ctx.fillStyle = 'rgba(18, 18, 18, 0.84)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const groundOffset = getGroundOffset(canvas.height);
      const groundY = canvas.height - groundOffset;

      // Ground Line
      ctx.fillStyle = '#263238';
      ctx.fillRect(0, groundY, canvas.width, groundOffset);
      ctx.fillStyle = '#37474f';
      ctx.fillRect(0, groundY, canvas.width, 6);

      // --- MediaPipe Hand Tracking ---
      let detectedResult: GestureDetectionResult | null = null;
      let handPos: Point | null = null;
      let pinchDist = 1.0;

      if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        markActivity();
        const landmarks = view ? view.map(results.multiHandLandmarks[0]) : results.multiHandLandmarks[0];
        detectedResult = classifierRef.current.classify(
          landmarks,
          canvas.width,
          canvas.height,
          canvas.width / canvas.height
        );
        handPos = detectedResult.handPos;
        pinchDist = detectedResult.pinchRatio;

        if (detectedResult.gesture !== currentGesture) {
          setCurrentGesture(detectedResult.gesture);
        }

        if (window.drawConnectors && window.drawLandmarks) {
          const gestureGlow = 
            detectedResult.gesture === 'fist' ? '#ff5722' :
            detectedResult.gesture === 'peace' ? '#039be5' :
            detectedResult.gesture === 'thumbs_up' ? '#fbc02d' :
            detectedResult.gesture === 'open_palm' ? '#66bb6a' : '#90caf9';

          window.drawConnectors(ctx, landmarks, window.HAND_CONNECTIONS, { color: gestureGlow, lineWidth: 2 });
          window.drawLandmarks(ctx, landmarks, { color: '#ffffff', lineWidth: 1, radius: 2.5 });
        }

        ctx.beginPath();
        ctx.arc(handPos.x, handPos.y, 22, 0, Math.PI * 2);
        ctx.strokeStyle = isPinching.current || pinchDist < PINCH_GRAB_DIST ? '#66bb6a' : '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        const classifier = classifierRef.current;

        // Position notification directly below the hand gesture (or above slingshot if no hand)
        const getGesturePos = () => {
          if (handPos) {
            const y = handPos.y < canvas.height - 100 ? handPos.y + 40 : handPos.y - 50;
            return { x: handPos.x, y };
          }
          return { x: anchorPos.current.x, y: anchorPos.current.y - 70 };
        };

        // Fist -> Bomb Bird
        if (detectedResult.gesture === 'fist' && !isPinching.current && classifier.canTrigger('fist', 700)) {
          setSelectedBird('bomb');
          currentBirdType.current = 'bomb';
          sound.playGestureActivate('fist');
          const pos = getGesturePos();
          addFloatingText('💣 BOMB BIRD ARMED!', pos.x, pos.y, '#ff5722', 1.3);
        }
        // Peace -> Triple Split Bird
        else if (detectedResult.gesture === 'peace' && classifier.canTrigger('peace', 700)) {
          setSelectedBird('split');
          currentBirdType.current = 'split';
          sound.playGestureActivate('peace');
          const pos = getGesturePos();
          addFloatingText('✌️ TRIPLE SPLIT ARMED!', pos.x, pos.y, '#039be5', 1.3);
        }
        // Thumbs Up -> Next Level (only once the level is cleared, so it can't be used to skip levels)
        else if (detectedResult.gesture === 'thumbs_up' && levelClearedRef.current && classifier.canTrigger('thumbs_up', 1400)) {
          sound.playGestureActivate('thumbs_up');
          const pos = getGesturePos();
          const targetLvl = levelRef.current >= 4 ? 1 : levelRef.current + 1;
          addFloatingText(`👍 ADVANCING TO LEVEL ${targetLvl}!`, pos.x, pos.y, '#ffd54f', 1.4);
          nextLevelRef.current();
        }
        // Open Palm -> 5-Second Exit to Portal + Scan
        if (detectedResult.gesture === 'open_palm') {
          if (!palmHoldStartRef.current) {
            palmHoldStartRef.current = performance.now();
          }
          const holdElapsed = performance.now() - palmHoldStartRef.current;
          const pct = Math.min(100, (holdElapsed / 5000) * 100);
          const rem = Math.max(0, Math.ceil((5000 - holdElapsed) / 1000));
          setPalmExitProgress(pct);
          setPalmExitRemaining(rem);

          if (holdElapsed >= 5000) {
            palmHoldStartRef.current = null;
            setPalmExitProgress(0);
            sound.playVictory();
            onExitToPortal?.();
            return;
          }

          if (classifier.canTrigger('open_palm', 3000)) {
            if (!isAiThinkingRef.current) {
              sound.playGestureActivate('open_palm');
              captureRequestRef.current = true;
              const pos = getGesturePos();
              addFloatingText('🖐️ GEMINI WEAK-POINT SCAN!', pos.x, pos.y, '#66bb6a', 1.3);
            }
          }
        } else {
          if (palmHoldStartRef.current) {
            palmHoldStartRef.current = null;
            setPalmExitProgress(0);
          }
        }
      } else {
        if (palmHoldStartRef.current) {
          palmHoldStartRef.current = null;
          setPalmExitProgress(0);
        }
      }

      // --- SLINGSHOT CONTROLS ---
      const canShoot = birdsRemaining.current > 0 && flyingBirds.current.length === 0 && !levelClearedRef.current && !gameOverRef.current;

      if (canShoot) {
        if (!isTouchDragging.current && handPos) {
          lostHandFrames.current = 0;

          // 1. Not currently pinching: easily grab when pinching near the bird or slingshot
          if (!isPinching.current) {
            const dToPull = Math.hypot(handPos.x - pullPos.current.x, handPos.y - pullPos.current.y);
            const dToAnchor = Math.hypot(handPos.x - anchorPos.current.x, handPos.y - anchorPos.current.y);
            if (pinchDist < PINCH_GRAB_DIST && !detectedResult?.isFist && (dToPull < 85 || dToAnchor < 85)) {
              isPinching.current = true;
              pinchStartTime.current = performance.now();
            }
          }

          // 2. Currently pinching: drag while pinch is held, release to fire
          if (isPinching.current) {
            const currentMaxDrag = Math.min(MAX_DRAG, Math.max(65, Math.round(canvas.width * 0.24)));
            const currentMinFire = Math.min(MIN_FIRE_DRAG, Math.round(currentMaxDrag * 0.25));

            if (pinchDist < PINCH_HOLD_DIST) {
              pullPos.current = { x: handPos.x, y: handPos.y };
              const dragDx = pullPos.current.x - anchorPos.current.x;
              const dragDy = pullPos.current.y - anchorPos.current.y;
              const dragDist = Math.hypot(dragDx, dragDy);

              if (dragDist > currentMaxDrag) {
                const angle = Math.atan2(dragDy, dragDx);
                pullPos.current.x = anchorPos.current.x + Math.cos(angle) * currentMaxDrag;
                pullPos.current.y = anchorPos.current.y + Math.sin(angle) * currentMaxDrag;
              }

              const pPct = Math.round(Math.min(100, (dragDist / currentMaxDrag) * 100));
              setPullPowerPct(pPct);

              if (dragDist > 20) {
                sound.playStretch(dragDist / currentMaxDrag);
              }
            } else {
              // User opened fingers: immediately release and trigger!
              const dx = anchorPos.current.x - pullPos.current.x;
              const dy = anchorPos.current.y - pullPos.current.y;
              const stretchDist = Math.hypot(dx, dy);

              isPinching.current = false;
              setPullPowerPct(0);

              // Easy and responsive to trigger across screen sizes
              if (stretchDist >= currentMinFire) {
                const power = stretchDist * 0.165;
                const angle = Math.atan2(dy, dx);
                const birdType = currentBirdType.current;
                const birdRadius = Math.round(BIRD_CONFIG[birdType].radius * Math.max(0.72, Math.min(1.0, canvas.width / 1100)));

                sound.playBirdChirp(birdType);
                hasShotFired.current = true;

                flyingBirds.current.push({
                  x: anchorPos.current.x,
                  y: anchorPos.current.y,
                  vx: Math.cos(angle) * power,
                  vy: Math.sin(angle) * power,
                  radius: birdRadius,
                  type: birdType,
                  active: true,
                  startTime: performance.now()
                });

                birdsRemaining.current -= 1;
                setBirdsLeft(birdsRemaining.current);
                pullPos.current = { ...anchorPos.current };
              } else {
                // Not dragged far enough: snap back cleanly
                pullPos.current = { ...anchorPos.current };
              }
            }
          }
        } else if (!isTouchDragging.current) {
          // Hand tracking briefly dropped: debounce before cancelling
          if (isPinching.current) {
            lostHandFrames.current += 1;
            if (lostHandFrames.current > 4) {
              isPinching.current = false;
              setPullPowerPct(0);
              pullPos.current = { ...anchorPos.current };
            }
          }
        }
      } else if (isPinching.current) {
        isPinching.current = false;
        setPullPowerPct(0);
        pullPos.current = { ...anchorPos.current };
      }

      if (flyingBirds.current.length === 0 && !isPinching.current) {
        pullPos.current.x += (anchorPos.current.x - pullPos.current.x) * 0.2;
        pullPos.current.y += (anchorPos.current.y - pullPos.current.y) * 0.2;
      }

      // --- PARABOLIC TRAJECTORY PREDICTION GUIDE ---
      if (isPinching.current && flyingBirds.current.length === 0) {
        const dx = anchorPos.current.x - pullPos.current.x;
        const dy = anchorPos.current.y - pullPos.current.y;
        const stretchDist = Math.hypot(dx, dy);

        if (stretchDist > 25) {
          const power = stretchDist * 0.165;
          const angle = Math.atan2(dy, dx);
          let simX = anchorPos.current.x;
          let simY = anchorPos.current.y;
          let simVx = Math.cos(angle) * power;
          let simVy = Math.sin(angle) * power;

          ctx.save();
          ctx.beginPath();
          ctx.moveTo(simX, simY);

          for (let step = 0; step < 55; step++) {
            simX += simVx;
            simY += simVy;
            simVy += GRAVITY;

            if (simY >= groundY) break;

            if (step % 2 === 0) {
              ctx.lineTo(simX, simY);
            }
          }

          ctx.strokeStyle = BIRD_CONFIG[currentBirdType.current].color;
          ctx.lineWidth = 3;
          ctx.setLineDash([5, 5]);
          ctx.shadowColor = BIRD_CONFIG[currentBirdType.current].color;
          ctx.shadowBlur = 8;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(simX, simY, 14, 0, Math.PI * 2);
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
          ctx.restore();
        }
      }

      // --- GEMINI AI WEAK-POINT TARGET RETICLE ---
      if (aiAimPointRef.current && !levelClearedRef.current) {
        const targetPt = aiAimPointRef.current;
        const time = performance.now() * 0.005;
        const pulse = Math.sin(time) * 4;

        ctx.save();
        ctx.strokeStyle = '#66bb6a';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(targetPt.x, targetPt.y, 24 + pulse, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(targetPt.x - 30, targetPt.y);
        ctx.lineTo(targetPt.x + 30, targetPt.y);
        ctx.moveTo(targetPt.x, targetPt.y - 30);
        ctx.lineTo(targetPt.x, targetPt.y + 30);
        ctx.stroke();

        ctx.fillStyle = '#66bb6a';
        ctx.save();
        ctx.translate(targetPt.x, targetPt.y - 32);
        ctx.scale(-1, 1); // Counteract canvas CSS scaleX(-1)
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('WEAK POINT', 0, 0);
        ctx.restore();
        ctx.restore();
      }

      // --- SLINGSHOT STAND & BANDS ---
      const perchX = anchorPos.current.x;
      const perchY = anchorPos.current.y;

      ctx.fillStyle = '#5d4037';
      ctx.fillRect(perchX - 8, perchY + 20, 16, groundY - (perchY + 20));
      ctx.beginPath();
      ctx.moveTo(perchX - 25, perchY - 20);
      ctx.lineTo(perchX - 8, perchY + 20);
      ctx.lineTo(perchX + 8, perchY + 20);
      ctx.lineTo(perchX + 25, perchY - 20);
      ctx.lineWidth = 14;
      ctx.strokeStyle = '#6d4c41';
      ctx.lineCap = 'round';
      ctx.stroke();

      if (flyingBirds.current.length === 0) {
        ctx.beginPath();
        ctx.moveTo(perchX - 22, perchY - 20);
        ctx.lineTo(pullPos.current.x, pullPos.current.y);
        ctx.lineWidth = 5;
        ctx.strokeStyle = isPinching.current ? '#ffb300' : '#424242';
        ctx.stroke();
      }

      if (flyingBirds.current.length === 0 && birdsRemaining.current > 0 && !levelClearedRef.current) {
        const perchedRadius = Math.round(BIRD_CONFIG[currentBirdType.current].radius * Math.max(0.72, Math.min(1.0, canvas.width / 1100)));
        drawBird(ctx, pullPos.current.x, pullPos.current.y, perchedRadius, currentBirdType.current);
      }

      if (flyingBirds.current.length === 0) {
        ctx.beginPath();
        ctx.moveTo(pullPos.current.x, pullPos.current.y);
        ctx.lineTo(perchX + 22, perchY - 20);
        ctx.lineWidth = 5;
        ctx.strokeStyle = isPinching.current ? '#ffb300' : '#424242';
        ctx.stroke();
      }

      // --- FLYING BIRDS SIMULATION ---
      for (let i = flyingBirds.current.length - 1; i >= 0; i--) {
        const b = flyingBirds.current[i];
        if (!b.active) continue;

        b.x += b.vx;
        b.y += b.vy;
        b.vy += GRAVITY;

        if (Math.random() > 0.4) {
          particles.current.push({
            x: b.x,
            y: b.y,
            vx: (Math.random() - 0.5) * 1.5,
            vy: (Math.random() - 0.5) * 1.5,
            life: 0.6,
            color: 'rgba(255,255,255,0.4)'
          });
        }

        // Blue Bird Split
        if (b.type === 'split' && !b.hasSplit && b.vx > 2 && performance.now() - b.startTime > 280) {
          b.hasSplit = true;
          sound.playBirdChirp('split');

          flyingBirds.current.push({
            x: b.x,
            y: b.y - 15,
            vx: b.vx * 0.95,
            vy: b.vy - 3.5,
            radius: 14,
            type: 'split',
            active: true,
            startTime: performance.now(),
            hasSplit: true
          });

          flyingBirds.current.push({
            x: b.x,
            y: b.y + 15,
            vx: b.vx * 0.95,
            vy: b.vy + 3.0,
            radius: 14,
            type: 'split',
            active: true,
            startTime: performance.now(),
            hasSplit: true
          });
        }

        // Ground Collision
        if (b.y >= groundY - b.radius) {
          b.y = groundY - b.radius;
          b.vy *= -0.25;
          b.vx *= 0.6;
          if (b.type === 'bomb') {
            triggerTntBlast(b.x, b.y);
            b.active = false;
          }
        }

        // Block Collisions
        blocks.current.forEach(blk => {
          const halfW = blk.w / 2;
          const halfH = blk.h / 2;
          const closeX = Math.max(blk.x - halfW, Math.min(b.x, blk.x + halfW));
          const closeY = Math.max(blk.y - halfH, Math.min(b.y, blk.y + halfH));
          const dist = Math.hypot(b.x - closeX, b.y - closeY);

          if (dist < b.radius) {
            blk.isAwake = true;
            const impactSpeed = Math.hypot(b.vx, b.vy);
            const damage = impactSpeed * 12 * BIRD_CONFIG[b.type].power;
            blk.hp -= damage;

            blk.vx += b.vx * 0.45;
            blk.vy += b.vy * 0.45 - 1.5;
            blk.vAngle += (Math.random() - 0.5) * 0.2;

            if (blk.material === 'wood') sound.playWoodBreak();
            else if (blk.material === 'stone') sound.playStoneHit();
            else if (blk.material === 'glass') sound.playGlassShatter();

            createDebris(closeX, closeY, blk.color, 8, 8);

            if (b.type === 'bomb') {
              triggerTntBlast(b.x, b.y);
              b.active = false;
            } else if (b.type === 'terence') {
              // Big Terence plows through blocks without slowing down as much!
              b.vx *= 0.75;
              b.vy *= 0.75;
            } else {
              b.vx *= 0.35;
              b.vy *= 0.35;
            }
          }
        });

        // Direct Pig Hits
        pigs.current.forEach(p => {
          if (!p.alive) return;
          const dist = Math.hypot(b.x - p.x, b.y - p.y);
          if (dist < b.radius + p.radius) {
            p.alive = false;
            sound.playPigPop();
            createDebris(p.x, p.y, '#66bb6a', 20, 12);
            setScore(prev => prev + 5000);
            addFloatingText('+5000 PIG DEFEATED!', p.x, p.y - 25, '#66bb6a', 1.4);

            if (b.type === 'bomb') {
              triggerTntBlast(b.x, b.y);
              b.active = false;
            }
          }
        });

        if (Math.hypot(b.vx, b.vy) < 0.6 || performance.now() - b.startTime > 4500) {
          b.active = false;
        }

        if (b.active) {
          drawBird(ctx, b.x, b.y, b.radius, b.type);
        } else {
          flyingBirds.current.splice(i, 1);
        }
      }

      // --- STRUCTURAL INTEGRITY & SUPPORT CHECK ---
      // A block is supported if it touches the ground OR is directly supported by another supported block.
      // Any block without support MUST be awake and subjected to gravity so floating structures collapse!
      const supportedBlockIds = new Set<string>();

      // Pass 1: Find blocks resting on the ground
      blocks.current.forEach(b => {
        const bottomY = b.y + b.h / 2;
        if (bottomY >= groundY - 6) {
          supportedBlockIds.add(b.id);
        }
      });

      // Pass 2: Iteratively find blocks resting on supported blocks (up to 10 levels of stacking)
      let newlySupported = true;
      let iterations = 0;
      while (newlySupported && iterations < 10) {
        newlySupported = false;
        iterations++;
        blocks.current.forEach(b => {
          if (!supportedBlockIds.has(b.id)) {
            const bBottom = b.y + b.h / 2;
            const bLeft = b.x - b.w / 2;
            const bRight = b.x + b.w / 2;

            for (const sup of blocks.current) {
              if (supportedBlockIds.has(sup.id)) {
                const supTop = sup.y - sup.h / 2;
                const supLeft = sup.x - sup.w / 2;
                const supRight = sup.x + sup.w / 2;

                // Vertical gap between b's bottom and sup's top
                const vertGap = Math.abs(bBottom - supTop);
                // Horizontal overlap
                const overlap = Math.min(bRight, supRight) - Math.max(bLeft, supLeft);

                // If b is resting on sup with significant horizontal overlap and within ~10px vertically
                if (vertGap < 10 && overlap > Math.min(b.w, sup.w) * 0.2) {
                  supportedBlockIds.add(b.id);
                  newlySupported = true;
                  break;
                }
              }
            }
          }
        });
      }

      // Any block that is NOT supported must wake up immediately and fall!
      blocks.current.forEach(b => {
        if (!supportedBlockIds.has(b.id)) {
          b.isAwake = true;
          if (b.vAngle === 0) {
            b.vAngle = (Math.random() - 0.5) * 0.04;
          }
        }
      });

      // --- BLOCKS PHYSICS & DESTRUCTION ---
      for (let i = blocks.current.length - 1; i >= 0; i--) {
        const blk = blocks.current[i];

        if (blk.isAwake) {
          blk.x += blk.vx;
          blk.y += blk.vy;
          blk.angle += blk.vAngle;

          blk.vy += 0.38; // realistic downward gravitational acceleration
          blk.vx *= 0.96;
          blk.vAngle *= 0.93;

          const halfH = blk.h / 2;
          const halfW = blk.w / 2;

          // Ground collision
          if (blk.y + halfH >= groundY) {
            blk.y = groundY - halfH;
            blk.vy *= -0.22;
            blk.vx *= 0.75;
            blk.vAngle *= 0.65;
            if (Math.abs(blk.vy) < 0.4) blk.vy = 0;
          }

          // Collisions with other blocks
          blocks.current.forEach(other => {
            if (other.id !== blk.id) {
              const oHalfW = other.w / 2;
              const oHalfH = other.h / 2;

              const dx = blk.x - other.x;
              const dy = blk.y - other.y;
              const minDx = halfW + oHalfW;
              const minDy = halfH + oHalfH;

              if (Math.abs(dx) < minDx && Math.abs(dy) < minDy) {
                other.isAwake = true;
                const overlapX = minDx - Math.abs(dx);
                const overlapY = minDy - Math.abs(dy);

                if (overlapY < overlapX) {
                  // Vertical collision
                  if (dy > 0) {
                    blk.y += overlapY * 0.4;
                    other.y -= overlapY * 0.4;
                  } else {
                    blk.y -= overlapY * 0.4;
                    other.y += overlapY * 0.4;
                    const relSpeed = Math.abs(blk.vy - other.vy);
                    if (relSpeed > 4.5) {
                      other.hp -= relSpeed * 4;
                      blk.hp -= relSpeed * 2;
                    }
                  }
                  const avgVy = (blk.vy + other.vy) * 0.4;
                  blk.vy = avgVy * 0.5;
                  other.vy = avgVy;
                } else {
                  // Horizontal collision
                  if (dx > 0) {
                    blk.x += overlapX * 0.4;
                    other.x -= overlapX * 0.4;
                  } else {
                    blk.x -= overlapX * 0.4;
                    other.x += overlapX * 0.4;
                  }
                  const avgVx = (blk.vx + other.vx) * 0.5;
                  blk.vx = avgVx * 0.6;
                  other.vx = avgVx * 0.6;
                  blk.vAngle += (Math.random() - 0.5) * 0.04;
                  other.vAngle += (Math.random() - 0.5) * 0.04;
                }
              }
            }
          });

          // Block-on-Pig crushing
          pigs.current.forEach(p => {
            if (!p.alive) return;
            const dist = Math.hypot(blk.x - p.x, blk.y - p.y);
            const speed = Math.hypot(blk.vx, blk.vy);
            if (dist < p.radius + 18 && speed > 2.2) {
              p.alive = false;
              sound.playPigPop();
              createDebris(p.x, p.y, '#66bb6a', 15, 10);
              setScore(prev => prev + 5000);
              addFloatingText('+5000 CRUSHED!', p.x, p.y - 20, '#66bb6a', 1.3);
            }
          });
        }

        if (blk.hp <= 0) {
          const destroyedX = blk.x;
          const destroyedY = blk.y;
          const destroyedW = blk.w;

          if (blk.material === 'tnt') {
            triggerTntBlast(blk.x, blk.y);
          } else {
            createDebris(blk.x, blk.y, blk.color, 16, 12);
            setScore(prev => prev + 1000);
          }

          // Cascade wake-up for all blocks positioned above or directly adjacent
          blocks.current.forEach(other => {
            if (other.id !== blk.id) {
              const dx = Math.abs(other.x - destroyedX);
              if (other.y < destroyedY + 15 && dx < Math.max(destroyedW * 1.3, other.w * 1.3)) {
                other.isAwake = true;
                other.vy += 0.8;
                other.vAngle += (Math.random() - 0.5) * 0.08;
              }
            }
          });

          pigs.current.forEach(p => {
            if (p.alive && p.y < destroyedY + 15 && Math.abs(p.x - destroyedX) < destroyedW * 1.2) {
              p.vy = (p.vy || 0) + 1.5;
            }
          });

          blocks.current.splice(i, 1);
        } else {
          drawBlock(ctx, blk);
        }
      }

      // --- PIG PHYSICS, GRAVITY & DRAW ---
      pigs.current.forEach(p => {
        if (!p.alive) return;

        // Check if pig is resting on ground
        let pigSupported = false;
        if (p.y + p.radius >= groundY - 3) {
          pigSupported = true;
          p.y = groundY - p.radius;
          p.vy = 0;
          p.vx = (p.vx || 0) * 0.8;
        } else {
          // Check if pig is resting on any solid block
          for (const blk of blocks.current) {
            const blkTop = blk.y - blk.h / 2;
            const blkLeft = blk.x - blk.w / 2;
            const blkRight = blk.x + blk.w / 2;

            if (p.x >= blkLeft - p.radius * 0.5 && p.x <= blkRight + p.radius * 0.5) {
              const gap = (p.y + p.radius) - blkTop;
              if (gap >= -4 && gap <= 10) {
                if (supportedBlockIds.has(blk.id) && !blk.isAwake) {
                  pigSupported = true;
                  p.y = blkTop - p.radius;
                  p.vy = 0;
                  p.vx = 0;
                  break;
                } else if (blk.isAwake) {
                  // Block beneath is falling/tumbling
                  p.y = blkTop - p.radius;
                  p.vy = blk.vy;
                  p.vx = (p.vx || 0) + blk.vx * 0.3;
                  pigSupported = true;
                  break;
                }
              }
            }
          }
        }

        // If pig has no support underneath, fall under gravity!
        if (!pigSupported) {
          p.vy = (p.vy || 0) + 0.38;
          p.y += p.vy;
          p.x += (p.vx || 0);
          p.vx = (p.vx || 0) * 0.95;

          // Impact on ground
          if (p.y + p.radius >= groundY) {
            p.y = groundY - p.radius;
            // Pop if plunged from great height
            if (p.vy > 9.0) {
              p.alive = false;
              sound.playPigPop();
              createDebris(p.x, p.y, '#66bb6a', 20, 12);
              setScore(prev => prev + 5000);
              addFloatingText('+5000 FALL IMPACT!', p.x, p.y - 20, '#66bb6a', 1.4);
            } else {
              p.vy *= -0.22;
              p.vx = (p.vx || 0) * 0.7;
            }
          }
        }

        drawPig(ctx, p);
      });

      // --- PARTICLES ---
      for (let i = particles.current.length - 1; i >= 0; i--) {
        const p = particles.current[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 0.03;
        if (p.life <= 0) {
          particles.current.splice(i, 1);
        } else {
          ctx.save();
          ctx.globalAlpha = p.life;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(1, 4 * p.life), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // --- FLOATING TEXTS ---
      for (let i = floatingTexts.current.length - 1; i >= 0; i--) {
        const ft = floatingTexts.current[i];
        ft.y += ft.vy;
        ft.alpha -= 0.02;
        if (ft.alpha <= 0) {
          floatingTexts.current.splice(i, 1);
        } else {
          ctx.save();
          ctx.translate(ft.x, ft.y);
          ctx.scale(-1, 1); // Invert X-axis to counteract CSS transform: scaleX(-1) on canvas
          ctx.globalAlpha = ft.alpha;
          ctx.font = `bold ${Math.round(18 * ft.scale)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = ft.color;
          ctx.shadowColor = 'rgba(0,0,0,0.85)';
          ctx.shadowBlur = 6;
          ctx.fillText(ft.text, 0, 0);
          ctx.restore();
        }
      }

      // --- CHECK LEVEL WIN OR LOSS ---
      if (totalPigsInLevel.current > 0 && !levelClearedRef.current && !gameOverRef.current) {
        const livingPigs = pigs.current.filter(p => p.alive);

        if (livingPigs.length === 0) {
          levelClearedRef.current = true;
          setLevelCleared(true);
          sound.playVictoryFanfare();
          
          // Star Calculation (3 stars for 2+ birds saved, 2 stars for 1 bird saved, 1 star otherwise)
          const birdsSaved = birdsRemaining.current;
          const starsEarned = birdsSaved >= 2 ? 3 : birdsSaved === 1 ? 2 : 1;
          setStars(starsEarned);

          const bonus = birdsSaved * 10000;
          if (bonus > 0) {
            setScore(prev => prev + bonus);
            addFloatingText(`+${bonus} BIRD BONUS!`, canvas.width / 2, canvas.height / 2 - 80, '#66bb6a', 1.5);
          }
          addFloatingText('🎉 FORTRESS DEMOLISHED! LEVEL CLEARED!', canvas.width / 2, canvas.height / 2 - 40, '#ffd54f', 1.6);
        }
        else if (birdsRemaining.current === 0 && flyingBirds.current.length === 0 && hasShotFired.current) {
          const movingBlocks = blocks.current.some(b => b.isAwake && Math.hypot(b.vx, b.vy) > 0.8);
          if (!movingBlocks) {
            gameOverRef.current = true;
            setGameOver(true);
            addFloatingText('OUT OF BIRDS! TRY AGAIN', canvas.width / 2, canvas.height / 2 - 40, '#ef5350', 1.4);
          }
        }
      }

      ctx.restore();

      // AI Screenshot Capture
      if (captureRequestRef.current) {
        captureRequestRef.current = false;
        const offscreen = document.createElement('canvas');
        const targetW = 480;
        const scale = Math.min(1, targetW / canvas.width);
        offscreen.width = canvas.width * scale;
        offscreen.height = canvas.height * scale;
        const oCtx = offscreen.getContext('2d');
        if (oCtx) {
          oCtx.drawImage(canvas, 0, 0, offscreen.width, offscreen.height);
          const screenshot = offscreen.toDataURL('image/jpeg', 0.6);
          setTimeout(() => performAiStructuralAnalysis(screenshot), 0);
        }
      }
    };

    return startHandTracking(video, { confidence: 0.5, framesWithoutCamera: true, onResults });
  }, [loadLevel]);

  const toggleMute = () => {
    const m = sound.toggleMute();
    setIsMuted(m);
  };

  const switchLevel = (lvlNum: number) => {
    if (canvasRef.current) {
      loadLevel(lvlNum, canvasRef.current.width, canvasRef.current.height);
    }
  };

  const nextLevel = () => {
    const nxt = levelRef.current >= 4 ? 1 : levelRef.current + 1;
    switchLevel(nxt);
  };
  nextLevelRef.current = nextLevel;

  const resetCurrentLevel = () => {
    switchLevel(levelRef.current);
  };

  // Expo: after a game over, "Try Again" starts a fresh scored run from level 1.
  const [runId, setRunId] = useState(0);
  const startNewRun = () => {
    setScore(0);
    setRunId((r) => r + 1);
    switchLevel(1);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canShoot = birdsRemaining.current > 0 && flyingBirds.current.length === 0 && !levelClearedRef.current && !gameOverRef.current;
    if (!canShoot) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    // Canvas has CSS transform: scaleX(-1) applied for webcam mirroring
    const visualX = e.clientX - rect.left;
    const x = (rect.width - visualX) * (canvas.width / rect.width);
    const y = (e.clientY - rect.top) * (canvas.height / rect.height);

    const dToAnchor = Math.hypot(x - anchorPos.current.x, y - anchorPos.current.y);
    const dToPull = Math.hypot(x - pullPos.current.x, y - pullPos.current.y);

    const grabRadius = canvas.width < 600 ? 90 : 110;
    if (dToAnchor < grabRadius || dToPull < grabRadius) {
      isTouchDragging.current = true;
      isPinching.current = true;
      try {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
      } catch (err) {}
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTouchDragging.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const visualX = e.clientX - rect.left;
    const x = (rect.width - visualX) * (canvas.width / rect.width);
    const y = (e.clientY - rect.top) * (canvas.height / rect.height);

    pullPos.current = { x, y };
    const dragDx = pullPos.current.x - anchorPos.current.x;
    const dragDy = pullPos.current.y - anchorPos.current.y;
    const dragDist = Math.hypot(dragDx, dragDy);

    const currentMaxDrag = Math.min(MAX_DRAG, Math.max(65, Math.round(canvas.width * 0.24)));
    if (dragDist > currentMaxDrag) {
      const angle = Math.atan2(dragDy, dragDx);
      pullPos.current.x = anchorPos.current.x + Math.cos(angle) * currentMaxDrag;
      pullPos.current.y = anchorPos.current.y + Math.sin(angle) * currentMaxDrag;
    }

    const pPct = Math.round(Math.min(100, (dragDist / currentMaxDrag) * 100));
    setPullPowerPct(pPct);

    if (dragDist > 20) {
      sound.playStretch(dragDist / currentMaxDrag);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTouchDragging.current) return;
    isTouchDragging.current = false;
    isPinching.current = false;
    setPullPowerPct(0);
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch (err) {}

    const dx = anchorPos.current.x - pullPos.current.x;
    const dy = anchorPos.current.y - pullPos.current.y;
    const stretchDist = Math.hypot(dx, dy);

    const currentMaxDrag = Math.min(MAX_DRAG, Math.max(65, Math.round((canvasRef.current?.width || 800) * 0.24)));
    const currentMinFire = Math.min(MIN_FIRE_DRAG, Math.round(currentMaxDrag * 0.25));

    if (stretchDist >= currentMinFire) {
      const power = stretchDist * 0.165;
      const angle = Math.atan2(dy, dx);
      const birdType = currentBirdType.current;
      const birdRadius = Math.round(BIRD_CONFIG[birdType].radius * Math.max(0.72, Math.min(1.0, (canvasRef.current?.width || 1100) / 1100)));

      sound.playBirdChirp(birdType);
      hasShotFired.current = true;

      flyingBirds.current.push({
        x: anchorPos.current.x,
        y: anchorPos.current.y,
        vx: Math.cos(angle) * power,
        vy: Math.sin(angle) * power,
        radius: birdRadius,
        type: birdType,
        active: true,
        startTime: performance.now()
      });

      birdsRemaining.current -= 1;
      setBirdsLeft(birdsRemaining.current);
      pullPos.current = { ...anchorPos.current };
    } else {
      pullPos.current = { ...anchorPos.current };
    }
  };

  return (
    <div className="flex w-full h-full bg-[#121212] overflow-hidden font-roboto text-[#e3e3e3] select-none">
      {/* LEFT: Game Canvas */}
      <div ref={gameContainerRef} className="flex-1 relative h-full overflow-hidden">
        <video ref={videoRef} className="absolute hidden" playsInline />
        <canvas 
          ref={canvasRef} 
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute inset-0 w-full h-full touch-none cursor-grab active:cursor-grabbing" 
        />

        {/* Loading */}
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#121212] z-50">
            <div className="flex flex-col items-center">
              <Loader2 className="w-12 h-12 text-[#fbc02d] animate-spin mb-4" />
              <p className="text-[#e3e3e3] text-lg font-medium">Initializing Physics & Vision...</p>
            </div>
          </div>
        )}

        {/* TOP-LEFT HUD: SCORE & BIRDS */}
        <PalmExitOverlay progress={palmExitProgress} remainingSeconds={palmExitRemaining} />

        {/* TOP BAR: score on the left, controls on the right, stacked when space is tight */}
        <div className="absolute inset-x-0 top-0 z-40 p-2 sm:p-4 flex flex-wrap items-start justify-between gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 pointer-events-auto">
          <div className="bg-[#1e1e1e]/90 backdrop-blur-md px-3 sm:px-4 py-2 sm:py-2.5 rounded-[20px] sm:rounded-[24px] border border-[#444746] shadow-2xl flex items-center gap-2.5 sm:gap-3">
            <div className="bg-[#fbc02d]/20 p-1.5 sm:p-2 rounded-full">
              <Trophy className="w-4 h-4 text-[#fbc02d]" />
            </div>
            <div>
              <p className="text-[0.5625rem] sm:text-[0.625rem] text-[#c4c7c5] uppercase tracking-wider font-semibold">Lvl {level}</p>
              <p className="text-base sm:text-xl font-bold text-white leading-none">{score.toLocaleString()}</p>
            </div>
          </div>

          <div className="bg-[#1e1e1e]/90 backdrop-blur-md px-3 py-2 rounded-full border border-[#444746] flex items-center gap-1.5 text-xs font-bold text-white shadow-xl">
            <span className="hidden sm:inline text-gray-400">Birds:</span>
            <div className="flex gap-1">
              {Array.from({ length: birdsLeft }).map((_, idx) => (
                <span key={idx} className="text-sm">{BIRD_CONFIG[selectedBird].icon}</span>
              ))}
            </div>
          </div>
        </div>

        {/* TOP-RIGHT CONTROLS & LEVEL SELECTOR */}
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
          {/* Level Selector Pills */}
          <div className="flex items-center gap-1 bg-[#1e1e1e]/90 backdrop-blur-md p-1 rounded-full border border-[#444746] shadow-xl">
            <span className="text-[0.625rem] uppercase font-bold text-gray-400 px-1.5 hidden lg:inline">Lvls:</span>
            {[1, 2, 3, 4].map(lvlNum => (
              <button
                key={lvlNum}
                onClick={() => switchLevel(lvlNum)}
                className={`px-2.5 py-1 rounded-full text-xs font-bold transition-all ${
                  level === lvlNum 
                    ? 'bg-[#fbc02d] text-black shadow-md scale-105' 
                    : 'text-gray-400 hover:text-white hover:bg-[#333]'
                }`}
              >
                {lvlNum}
              </button>
            ))}
          </div>

          <button
            onClick={resetCurrentLevel}
            className="bg-[#1e1e1e]/90 backdrop-blur-md p-2 sm:p-2.5 rounded-full border border-[#444746] hover:bg-[#2e2e2e] transition shadow-lg text-[#c4c7c5] hover:text-white"
            title="Restart Level"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            onClick={toggleMute}
            className="bg-[#1e1e1e]/90 backdrop-blur-md p-2 sm:p-2.5 rounded-full border border-[#444746] hover:bg-[#2e2e2e] transition shadow-lg text-[#c4c7c5] hover:text-white"
            title={isMuted ? 'Unmute' : 'Mute'}
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-[#ef5350]" /> : <Volume2 className="w-4 h-4 text-[#66bb6a]" />}
          </button>

          <button
            onClick={() => setShowGestureGuide(!showGestureGuide)}
            className="bg-[#1e1e1e]/90 backdrop-blur-md px-3 py-2 rounded-full border border-[#444746] hover:bg-[#2e2e2e] transition shadow-lg text-[#c4c7c5] hover:text-white flex items-center gap-1.5 text-xs font-semibold"
          >
            <HelpCircle className="w-4 h-4 text-[#fbc02d]" />
            <span className="hidden lg:inline">Gestures</span>
          </button>
        </div>
        </div>

        {/* SLINGSHOT PULL POWER GAUGE OVERLAY */}
        {pullPowerPct > 0 && (
          <div 
            className="absolute z-40 pointer-events-none flex flex-col items-center gap-1"
            style={{ 
              left: `${canvasRef.current ? (1 - anchorPos.current.x / canvasRef.current.width) * 100 : 66}%`, 
              bottom: `${canvasRef.current ? (1 - (anchorPos.current.y - 45) / canvasRef.current.height) * 100 : 30}%`, 
              transform: 'translateX(-50%)' 
            }}
          >
            <div className="bg-[#1e1e1e]/90 backdrop-blur-md px-3 py-1 rounded-full border border-[#fbc02d] flex items-center gap-1.5 shadow-lg">
              <Gauge className="w-3.5 h-3.5 text-[#fbc02d]" />
              <span className="text-xs font-bold text-white font-mono">{pullPowerPct}% POWER</span>
            </div>
            <div className="w-24 h-2 bg-[#333] rounded-full overflow-hidden border border-white/20">
              <div 
                className="h-full bg-gradient-to-r from-[#66bb6a] via-[#fbc02d] to-[#e53935] transition-all"
                style={{ width: `${pullPowerPct}%` }}
              />
            </div>
          </div>
        )}

        {/* COMPACT BOTTOM-LEFT HUD: BIRD ROSTER ARSENAL */}
        <div className="absolute bottom-2 left-2 sm:bottom-3 sm:left-6 z-40 max-w-[calc(100%-1rem)] overflow-x-auto no-scrollbar">
          <div className="bg-[#1e1e1e]/85 backdrop-blur-md px-2.5 py-1 sm:px-3.5 sm:py-1.5 rounded-full border border-[#444746]/70 shadow-lg flex items-center gap-1 sm:gap-1.5">
            <span className="text-[0.5625rem] sm:text-[0.625rem] font-bold uppercase tracking-wider text-gray-400 pl-1 pr-0.5">Birds:</span>
            {(['red', 'speed', 'bomb', 'split', 'terence'] as BirdType[]).map(type => {
              const isSel = selectedBird === type;
              const cfg = BIRD_CONFIG[type];
              return (
                <button
                  key={type}
                  onClick={() => setSelectedBird(type)}
                  className={`px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full flex items-center gap-1 font-bold text-[0.625rem] sm:text-[0.6875rem] transition-all ${
                    isSel 
                      ? 'bg-white text-black shadow-md scale-105' 
                      : 'bg-[#2a2a2a]/90 text-[#c4c7c5] hover:bg-[#383838] hover:text-white'
                  }`}
                  title={`${cfg.label}: ${cfg.desc}`}
                >
                  <span className="text-xs sm:text-sm">{cfg.icon}</span>
                  <span className="hidden md:inline">{cfg.label.split(' ')[0]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* LEVEL CLEARED OVERLAY WITH STARS */}
        {levelCleared && (
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm z-50 flex flex-col items-center justify-center p-3">
            <div className="bg-[#1e1e1e] p-5 sm:p-8 rounded-3xl border border-[#444746] shadow-2xl text-center max-w-sm w-full max-h-full overflow-y-auto animate-in fade-in zoom-in duration-300">
              {/* Star Rating Display */}
              <div className="flex justify-center gap-2 mb-3">
                {[1, 2, 3].map(s => (
                  <Star 
                    key={s} 
                    className={`w-9 h-9 ${s <= stars ? 'text-[#ffd54f] fill-[#ffd54f] animate-bounce' : 'text-gray-600'}`} 
                  />
                ))}
              </div>
              <h2 className="text-2xl font-bold text-white mb-1">Level {level} Demolished!</h2>
              <p className="text-xs text-[#66bb6a] font-bold mb-4 font-mono">
                {stars === 3 ? '⭐⭐⭐ 3 STARS - MASTER DEMOLITION!' : stars === 2 ? '⭐⭐ 2 STARS - GREAT SHOT!' : '⭐ 1 STAR - CLEARED!'}
              </p>
              <p className="text-xs text-[#9e9e9e] mb-6">Target pigs cleared! Unused birds awarded bonus points!</p>
              
              <div className="flex justify-center gap-3">
                <button
                  onClick={resetCurrentLevel}
                  className="px-5 py-2.5 rounded-full bg-[#333] hover:bg-[#444] text-white font-bold text-xs flex items-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" /> Replay
                </button>
                <button
                  onClick={nextLevel}
                  className="px-6 py-2.5 rounded-full bg-[#fbc02d] hover:bg-[#f9a825] text-black font-extrabold text-xs flex items-center gap-2 shadow-lg"
                >
                  <span className="text-sm">👍</span>
                  <span>{level >= 4 ? 'Loop to Level 1' : 'Next Level'}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Hand Gesture Hint to Advance */}
              <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-center gap-1.5 text-xs text-[#fbc02d] font-semibold animate-pulse">
                <span>👍</span>
                <span>Show Thumbs Up to Camera to Advance!</span>
              </div>
            </div>
          </div>
        )}

        {/* GAME OVER OVERLAY */}
        {gameOver && (
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm z-50 flex flex-col items-center justify-center p-3">
            <div className="bg-[#1e1e1e] p-5 sm:p-8 rounded-3xl border border-[#444746] shadow-2xl text-center max-w-sm w-full max-h-full overflow-y-auto animate-in fade-in zoom-in duration-300">
              <span className="text-5xl mb-2 block">🐷</span>
              <h2 className="text-2xl font-bold text-white mb-1">Pigs Survived!</h2>
              <p className="text-xs text-[#9e9e9e] mb-3">Out of birds on level {level}. Tip: the ✊ bomb bird breaks stone!</p>
              <p className="text-4xl font-black text-white tabular-nums mb-4">{score.toLocaleString()}</p>
              <ScoreSubmission key={runId} gameId="angrybirds" score={score} accent="#fbc02d" />
              <div className="flex justify-center gap-3 mt-4">
                <button
                  onClick={startNewRun}
                  className="px-6 py-2.5 rounded-full bg-[#ef5350] hover:bg-[#e53935] text-white font-extrabold text-xs flex items-center gap-2 shadow-lg"
                >
                  <RotateCcw className="w-4 h-4" /> New Game
                </button>
              </div>
            </div>
          </div>
        )}

        {/* GESTURE GUIDE MODAL */}
        {showGestureGuide && (
          <div className="absolute top-2 bottom-2 left-2 right-2 sm:right-auto sm:w-[22rem] h-fit max-h-[calc(100%-1rem)] overflow-y-auto z-50 bg-[#1e1e1e]/95 backdrop-blur-md p-5 rounded-2xl border border-[#444746] shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#333] mb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#fbc02d]" />
                <h3 className="font-bold text-sm text-white">Demolition Gestures</h3>
              </div>
              <button onClick={() => setShowGestureGuide(false)} className="text-gray-400 hover:text-white text-xs font-bold">✕</button>
            </div>
            <div className="space-y-3 text-xs">
              <div className="flex items-start gap-2.5">
                <span className="text-xl">👌</span>
                <div>
                  <p className="font-bold text-white">Pinch & Pull</p>
                  <p className="text-gray-400">Grab the bird in the left slingshot, drag back along the parabolic arc, release to shoot.</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-xl">✊</span>
                <div>
                  <p className="font-bold text-[#ff5722]">Closed Fist (Bomb Bird)</p>
                  <p className="text-gray-400">Arms the explosive Black Bomb Bird that blows structures apart on impact.</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-xl">✌️</span>
                <div>
                  <p className="font-bold text-[#039be5]">Peace Sign (Triple Split)</p>
                  <p className="text-gray-400">Arms the Blue Triple Bird that splits mid-air into 3 projectiles.</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-xl">👍</span>
                <div>
                  <p className="font-bold text-[#fbc02d]">Thumbs Up (Next Level Trigger)</p>
                  <p className="text-gray-400">Shows thumbs up to immediately trigger and advance to the next level.</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="text-xl">🖐️</span>
                <div>
                  <p className="font-bold text-[#66bb6a]">Open Palm (AI Weak-Point Scan)</p>
                  <p className="text-gray-400">Prompts Gemini 3 Flash to locate the structural keystone of the fortress.</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AngryBirdsSlingshot;
