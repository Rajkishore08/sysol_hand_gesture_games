/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Trophy,
  RotateCcw,
  Volume2,
  VolumeX,
  HelpCircle,
  Heart,
  Zap,
  Sparkles,
  AlertTriangle,
  Shield,
  ChevronRight,
  Loader2,
  BrainCircuit,
  Swords,
  Flame,
  CheckCircle2,
  Star,
  Timer
} from 'lucide-react';
import { sound } from '../services/soundService';
import { coverView, startHandTracking, worldSize } from '../services/handTracking';
import { askCoach } from '../services/coach';
import { GestureClassifier, GestureDetectionResult } from '../services/gestureRecognizer';
import { GestureType, Point } from '../types';
import PalmExitOverlay from './PalmExitOverlay';
import ScoreSubmission from './expo/ScoreSubmission';
import { markActivity } from '../services/expo';

export type FruitType =
  | 'watermelon'
  | 'apple'
  | 'banana'
  | 'orange'
  | 'strawberry'
  | 'pineapple'
  | 'dragonfruit'
  | 'frenzy'
  | 'bomb';

export interface FruitConfig {
  label: string;
  radius: number;
  points: number;
  color: string;
  insideColor: string;
  rindColor?: string;
  seedColor?: string;
  icon: string;
}

export const FRUIT_CONFIGS: Record<FruitType, FruitConfig> = {
  watermelon: {
    label: 'Watermelon',
    radius: 38,
    points: 10,
    color: '#2e7d32',
    insideColor: '#e53935',
    rindColor: '#81c784',
    seedColor: '#212121',
    icon: '🍉'
  },
  apple: {
    label: 'Ruby Apple',
    radius: 32,
    points: 10,
    color: '#d32f2f',
    insideColor: '#fff9c4',
    seedColor: '#5d4037',
    icon: '🍎'
  },
  banana: {
    label: 'Banana',
    radius: 28,
    points: 15,
    color: '#fbc02d',
    insideColor: '#fffde7',
    seedColor: '#8d6e63',
    icon: '🍌'
  },
  orange: {
    label: 'Sweet Orange',
    radius: 32,
    points: 15,
    color: '#f57c00',
    insideColor: '#ffe0b2',
    seedColor: '#fff',
    icon: '🍊'
  },
  strawberry: {
    label: 'Berry',
    radius: 26,
    points: 20,
    color: '#e91e63',
    insideColor: '#f8bbd0',
    seedColor: '#ffeb3b',
    icon: '🍓'
  },
  pineapple: {
    label: 'Golden Pineapple',
    radius: 36,
    points: 25,
    color: '#ffa000',
    insideColor: '#fff59d',
    seedColor: '#689f38',
    icon: '🍍'
  },
  dragonfruit: {
    label: 'Dragonfruit',
    radius: 35,
    points: 35,
    color: '#c2185b',
    insideColor: '#f5f5f5',
    seedColor: '#212121',
    icon: '🐲'
  },
  frenzy: {
    label: 'Frenzy Fruit',
    radius: 36,
    points: 100,
    color: '#ffd700',
    insideColor: '#ffffff',
    seedColor: '#ffb300',
    icon: '🌟'
  },
  bomb: {
    label: 'Dangerous Bomb',
    radius: 34,
    points: 0,
    color: '#212121',
    insideColor: '#b71c1c',
    seedColor: '#ff5722',
    icon: '💣'
  }
};

export interface FruitHalf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  rotSpeed: number;
  type: FruitType;
  radius: number;
  halfSide: 'left' | 'right';
  sliceAngle: number;
  alpha: number;
}

export interface ActiveFruit {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  type: FruitType;
  rotation: number;
  rotSpeed: number;
  sliced: boolean;
  spawnTime: number;
  fuseSparkTimer?: number;
}

export interface JuiceSplat {
  x: number;
  y: number;
  radius: number;
  color: string;
  alpha: number;
  droplets: Array<{ dx: number; dy: number; r: number }>;
}

export interface BladePoint {
  x: number;
  y: number;
  time: number;
}

export interface FruitParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

export interface FloatingNotification {
  id: string;
  text: string;
  x: number;
  y: number;
  vy: number;
  color: string;
  alpha: number;
  scale: number;
}

export type BladeTheme = 'cyan' | 'fire' | 'sakura' | 'gold';

const BLADE_THEMES: Record<BladeTheme, { name: string; color: string; glow: string; particleColor: string }> = {
  cyan: {
    name: 'Thunder Katana',
    color: '#00e5ff',
    glow: 'rgba(0, 229, 255, 0.8)',
    particleColor: '#80d8ff'
  },
  fire: {
    name: 'Blazing Dragon',
    color: '#ff5722',
    glow: 'rgba(255, 87, 34, 0.8)',
    particleColor: '#ffeb3b'
  },
  sakura: {
    name: 'Sakura Blossom',
    color: '#f48fb1',
    glow: 'rgba(244, 143, 177, 0.8)',
    particleColor: '#fce4ec'
  },
  gold: {
    name: 'Golden Shogun',
    color: '#ffd700',
    glow: 'rgba(255, 215, 0, 0.8)',
    particleColor: '#fff9c4'
  }
};

export interface LevelConfig {
  levelNumber: number;
  name: string;
  targetScore: number;
  allowedFruits: FruitType[];
  bombChance: number; // 0.0 to 1.0
  spawnInterval: number; // ms between tosses
  minFruitsPerWave: number;
  maxFruitsPerWave: number;
  gravity: number;
  tossSpeedY: number;
  description: string;
}

export const MAX_LIVES = 15;
export const ROUND_TIME_LIMIT = 60; // 1 minute countdown per level

const LEVEL_CONFIGS: LevelConfig[] = [
  {
    levelNumber: 1,
    name: 'Novice Dojo',
    targetScore: 1000,
    allowedFruits: ['watermelon', 'apple', 'banana', 'orange'],
    bombChance: 0.0,
    spawnInterval: 2200,
    minFruitsPerWave: 1,
    maxFruitsPerWave: 2,
    gravity: 0.32,
    tossSpeedY: 15.5,
    description: '1-minute trial! Slices juicy watermelons and apples with 15 lives. No bombs!'
  },
  {
    levelNumber: 2,
    name: 'Bamboo Orchard',
    targetScore: 2200,
    allowedFruits: ['watermelon', 'apple', 'banana', 'orange', 'strawberry', 'pineapple'],
    bombChance: 0.16,
    spawnInterval: 2000,
    minFruitsPerWave: 2,
    maxFruitsPerWave: 3,
    gravity: 0.35,
    tossSpeedY: 16.5,
    description: 'Strawberries & pineapples appear. Beware of the occasional bomb!'
  },
  {
    levelNumber: 3,
    name: 'Midnight Pagoda',
    targetScore: 3800,
    allowedFruits: ['watermelon', 'apple', 'banana', 'orange', 'strawberry', 'pineapple', 'dragonfruit'],
    bombChance: 0.26,
    spawnInterval: 1750,
    minFruitsPerWave: 2,
    maxFruitsPerWave: 4,
    gravity: 0.38,
    tossSpeedY: 17.5,
    description: 'Exotic dragonfruits & fast multi-toss waves in 60s. Avoid bombs!'
  },
  {
    levelNumber: 4,
    name: 'Volcanic Temple',
    targetScore: 5500,
    allowedFruits: ['watermelon', 'apple', 'banana', 'orange', 'strawberry', 'pineapple', 'dragonfruit', 'frenzy'],
    bombChance: 0.34,
    spawnInterval: 1550,
    minFruitsPerWave: 3,
    maxFruitsPerWave: 4,
    gravity: 0.40,
    tossSpeedY: 18.0,
    description: 'Golden Frenzy Fruits spawn! Double bombs require precision cuts.'
  },
  {
    levelNumber: 5,
    name: 'Master Shogun Trial',
    targetScore: 7800,
    allowedFruits: ['watermelon', 'apple', 'banana', 'orange', 'strawberry', 'pineapple', 'dragonfruit', 'frenzy'],
    bombChance: 0.42,
    spawnInterval: 1350,
    minFruitsPerWave: 3,
    maxFruitsPerWave: 5,
    gravity: 0.42,
    tossSpeedY: 19.0,
    description: 'The ultimate 1-minute ninja barrage! Fast waves, golden blitz & combo mastery!'
  }
];

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export interface FruitNinjaProps {
  onExitToPortal?: () => void;
}

const FruitNinja: React.FC<FruitNinjaProps> = ({ onExitToPortal }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameContainerRef = useRef<HTMLDivElement>(null);

  // Gameplay Refs
  const fruitsRef = useRef<ActiveFruit[]>([]);
  const fruitHalvesRef = useRef<FruitHalf[]>([]);
  const splatsRef = useRef<JuiceSplat[]>([]);
  const particlesRef = useRef<FruitParticle[]>([]);
  const floatingTextsRef = useRef<FloatingNotification[]>([]);
  const bladeTrailRef = useRef<BladePoint[]>([]);

  const isTouchDraggingRef = useRef<boolean>(false);
  const lastTouchPosRef = useRef<Point | null>(null);

  const scoreRef = useRef<number>(0);
  const livesRef = useRef<number>(MAX_LIVES);
  const levelRef = useRef<number>(1);
  const isGameOverRef = useRef<boolean>(false);
  const isLevelClearedRef = useRef<boolean>(false);
  const roundStartTimeRef = useRef<number>(performance.now());
  const lastReportedTimeRef = useRef<number>(ROUND_TIME_LIMIT);
  const hasStartedTimerRef = useRef<boolean>(false);

  // Combo tracking
  const recentSliceTimesRef = useRef<number[]>([]);
  const currentComboRef = useRef<number>(0);

  // Power-up States
  const slowMoUntilRef = useRef<number>(0);
  const shieldActiveRef = useRef<boolean>(false);
  const nextWaveSpawnTimeRef = useRef<number>(0);

  const screenShakeRef = useRef<{ x: number; y: number; intensity: number }>({ x: 0, y: 0, intensity: 0 });
  const flashAlphaRef = useRef<number>(0);

  // Gesture Classifier Ref
  const classifierRef = useRef<GestureClassifier>(new GestureClassifier());
  const nextLevelRef = useRef<() => void>(() => {});
  const restartCurrentLevelRef = useRef<() => void>(() => {});
  const palmHoldStartRef = useRef<number | null>(null);

  // React UI States
  const [loading, setLoading] = useState<boolean>(true);
  const [score, setScore] = useState<number>(0);
  const [lives, setLives] = useState<number>(MAX_LIVES);
  const [level, setLevel] = useState<number>(1);
  const [timeLeft, setTimeLeft] = useState<number>(ROUND_TIME_LIMIT);
  const [isGameOver, setIsGameOver] = useState<boolean>(false);
  const [gameOverReason, setGameOverReason] = useState<'lives' | 'timeout'>('lives');
  const [isLevelCleared, setIsLevelCleared] = useState<boolean>(false);
  const [palmExitProgress, setPalmExitProgress] = useState<number>(0);
  const [palmExitRemaining, setPalmExitRemaining] = useState<number>(5);
  const [stars, setStars] = useState<number>(3);
  const [isMuted, setIsMuted] = useState<boolean>(sound.getIsMuted());
  const [currentGesture, setCurrentGesture] = useState<GestureType>('idle');
  const [showGuide, setShowGuide] = useState<boolean>(false);
  // Expo: each 60s round is one leaderboard entry.
  const [roundId, setRoundId] = useState(0);
  const roundEndAtRef = useRef<number>(0);
  useEffect(() => {
    if (isGameOver || isLevelCleared) roundEndAtRef.current = performance.now();
  }, [isGameOver, isLevelCleared]);
  const [bladeTheme, setBladeTheme] = useState<BladeTheme>('cyan');
  const [aiSenseiAdvice, setAiSenseiAdvice] = useState<string>('Welcome, young Ninja! Extend your finger to slice the fruits and avoid the black bombs!');
  const [aiSenseiThinking, setAiSenseiThinking] = useState<boolean>(false);

  const activeLevelConfig = LEVEL_CONFIGS[level - 1] || LEVEL_CONFIGS[0];

  const addFloatingText = (text: string, x: number, y: number, color = '#ffd54f', scale = 1.0) => {
    floatingTextsRef.current.push({
      id: Math.random().toString(),
      text,
      x,
      y,
      vy: -2.2,
      color,
      alpha: 1.0,
      scale
    });
  };

  const createSparks = (x: number, y: number, color = '#ffeb3b', count = 12) => {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 2 + Math.random() * 6;
      particlesRef.current.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 2 + Math.random() * 3,
        color,
        alpha: 1.0,
        life: 0,
        maxLife: 18 + Math.random() * 12
      });
    }
  };

  const createJuiceSplat = (x: number, y: number, color: string) => {
    const droplets: Array<{ dx: number; dy: number; r: number }> = [];
    const count = 5 + Math.floor(Math.random() * 6);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 15 + Math.random() * 45;
      droplets.push({
        dx: Math.cos(a) * d,
        dy: Math.sin(a) * d,
        r: 3 + Math.random() * 8
      });
    }

    splatsRef.current.push({
      x,
      y,
      radius: 22 + Math.random() * 18,
      color,
      alpha: 0.65,
      droplets
    });

    if (splatsRef.current.length > 20) {
      splatsRef.current.shift();
    }
  };

  // AI Sensei Advice from Gemini
  const consultAiSensei = useCallback(async (currentScore: number, lvl: number, misses: number) => {
    setAiSenseiThinking(true);
    try {
      const reply = await askCoach({
        type: 'fruit',
        level: lvl,
        score: currentScore,
        target: LEVEL_CONFIGS[lvl - 1]?.targetScore ?? 0,
        lives: MAX_LIVES - misses
      });
      if (reply) {
        setAiSenseiAdvice(reply);
      }
    } catch (err) {
      // Fallback wisdom
      const fallbacks = [
        'A steady hand slices true! Watch the angle of the blade!',
        'Flow like water through the fruit orchard, but beware the black sparks!',
        'Strike with courage! Multi-fruit slashes yield supreme honor!',
        'Breathe deeply. Let the blade follow the arc of the falling melons!'
      ];
      setAiSenseiAdvice(fallbacks[Math.floor(Math.random() * fallbacks.length)]);
    } finally {
      setAiSenseiThinking(false);
    }
  }, []);

  // Spawn a wave of fruits
  const spawnFruitWave = (canvasWidth: number, canvasHeight: number) => {
    if (isGameOverRef.current || isLevelClearedRef.current) return;
    const cfg = LEVEL_CONFIGS[levelRef.current - 1] || LEVEL_CONFIGS[0];

    const count =
      cfg.minFruitsPerWave +
      Math.floor(Math.random() * (cfg.maxFruitsPerWave - cfg.minFruitsPerWave + 1));

    // Choose spawn margin safe for screen width
    const minX = Math.max(70, canvasWidth * 0.15);
    const maxX = Math.min(canvasWidth - 70, canvasWidth * 0.85);

    // Should a bomb spawn in this wave?
    const hasBomb = Math.random() < cfg.bombChance;
    const bombIndex = hasBomb ? Math.floor(Math.random() * count) : -1;

    for (let i = 0; i < count; i++) {
      const isBomb = i === bombIndex;
      let fruitType: FruitType;

      if (isBomb) {
        fruitType = 'bomb';
      } else {
        const fruitPool = cfg.allowedFruits.filter((f) => f !== 'bomb');
        fruitType = fruitPool[Math.floor(Math.random() * fruitPool.length)];
      }

      const spawnX = minX + Math.random() * (maxX - minX);
      const spawnY = canvasHeight + 25 + i * 30;

      // Dynamic parabolic velocity: guarantees fruits fly high up to 10% - 22% from the top of the canvas
      const targetApexY = canvasHeight * (0.10 + Math.random() * 0.12);
      const deltaY = spawnY - targetApexY;
      const g = cfg.gravity;
      const calculatedVy = Math.sqrt(2 * g * Math.max(140, deltaY));
      const vy = -calculatedVy;

      // Parabolic horizontal velocity towards the central playfield with natural dispersion
      const centerTargetX = canvasWidth * 0.25 + Math.random() * (canvasWidth * 0.5);
      const timeToApex = calculatedVy / g;
      const vx = (centerTargetX - spawnX) / timeToApex;

      const fCfg = FRUIT_CONFIGS[fruitType];
      fruitsRef.current.push({
        id: Math.random().toString(),
        x: spawnX,
        y: spawnY,
        vx,
        vy,
        radius: fCfg.radius * (canvasWidth < 600 ? 0.85 : 1.0),
        type: fruitType,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.12,
        sliced: false,
        spawnTime: performance.now(),
        fuseSparkTimer: 0
      });
    }
  };

  // Slice Fruit Execution
  const sliceFruit = (fruit: ActiveFruit, sliceAngle: number, cutX: number, cutY: number) => {
    fruit.sliced = true;
    const cfg = FRUIT_CONFIGS[fruit.type];

    if (fruit.type === 'bomb') {
      // Check Shogun Shield
      if (shieldActiveRef.current) {
        shieldActiveRef.current = false;
        sound.playShieldDeflect();
        createSparks(fruit.x, fruit.y, '#00e5ff', 25);
        addFloatingText('🛡️ SHIELD DEFLECTED BOMB!', fruit.x, fruit.y - 20, '#00e5ff', 1.3);
        return;
      }

      // Detonate Bomb!
      sound.playBombExplosion();
      screenShakeRef.current.intensity = 35;
      flashAlphaRef.current = 0.9;
      createSparks(fruit.x, fruit.y, '#ff5722', 45);
      createSparks(fruit.x, fruit.y, '#ffeb3b', 30);
      addFloatingText('💥 BOMB DETONATED! -1 LIFE', fruit.x, fruit.y - 30, '#ef5350', 1.4);

      const newLives = livesRef.current - 1;
      livesRef.current = newLives;
      setLives(newLives);

      if (newLives <= 0) {
        isGameOverRef.current = true;
        setIsGameOver(true);
        setGameOverReason('lives');
        sound.playStrike();
        addFloatingText('💀 SHOGUN TRIAL FAILED', cutX, cutY, '#ef5350', 1.6);
      }
      return;
    }

    // Normal or Frenzy Fruit Sliced!
    sound.playFruitSlice(fruit.type);
    createJuiceSplat(fruit.x, fruit.y, cfg.insideColor);
    createSparks(fruit.x, fruit.y, cfg.insideColor, 18);

    // Track combo window
    const now = performance.now();
    recentSliceTimesRef.current.push(now);
    // Keep slices within 280ms
    recentSliceTimesRef.current = recentSliceTimesRef.current.filter((t) => now - t <= 280);
    const comboCount = recentSliceTimesRef.current.length;

    let pointsEarned = cfg.points;
    if (comboCount >= 2) {
      const comboBonus = comboCount * 25;
      pointsEarned += comboBonus;
      currentComboRef.current = comboCount;
      sound.playComboJingle(comboCount);
      addFloatingText(
        `⚡ ${comboCount}x COMBO! +${pointsEarned}`,
        fruit.x,
        fruit.y - 35,
        '#00e5ff',
        1.25
      );
    } else {
      addFloatingText(`+${pointsEarned}`, fruit.x, fruit.y - 25, '#ffd54f', 1.1);
    }

    // Frenzy Fruit special bonus: 4-sec slow-motion frenzy
    if (fruit.type === 'frenzy') {
      slowMoUntilRef.current = now + 4500;
      sound.playFrenzy();
      addFloatingText('🌟 FRUIT FRENZY SLOW-MO!', cutX, cutY - 50, '#ffd700', 1.5);
    }

    const newScore = scoreRef.current + pointsEarned;
    scoreRef.current = newScore;
    setScore(newScore);

    // Split into 2 halves that fly apart along slice perpendicular
    const perpX = -Math.sin(sliceAngle);
    const perpY = Math.cos(sliceAngle);

    fruitHalvesRef.current.push({
      x: fruit.x,
      y: fruit.y,
      vx: fruit.vx + perpX * 4.5,
      vy: fruit.vy + perpY * 4.5 - 2,
      rotation: fruit.rotation,
      rotSpeed: 0.14,
      type: fruit.type,
      radius: fruit.radius,
      halfSide: 'left',
      sliceAngle,
      alpha: 1.0
    });

    fruitHalvesRef.current.push({
      x: fruit.x,
      y: fruit.y,
      vx: fruit.vx - perpX * 4.5,
      vy: fruit.vy - perpY * 4.5 - 2,
      rotation: fruit.rotation,
      rotSpeed: -0.14,
      type: fruit.type,
      radius: fruit.radius,
      halfSide: 'right',
      sliceAngle,
      alpha: 1.0
    });

    // Check level clear target
    const currentLvlCfg = LEVEL_CONFIGS[levelRef.current - 1] || LEVEL_CONFIGS[0];
    if (newScore >= currentLvlCfg.targetScore && !isLevelClearedRef.current) {
      isLevelClearedRef.current = true;
      setIsLevelCleared(true);
      sound.playVictoryFanfare();
      const calculatedStars = livesRef.current >= 12 ? 3 : livesRef.current >= 7 ? 2 : 1;
      setStars(calculatedStars);
      addFloatingText(`🏆 LEVEL ${levelRef.current} CLEARED!`, cutX, cutY - 70, '#ffd54f', 1.8);
      consultAiSensei(newScore, levelRef.current, MAX_LIVES - livesRef.current);
    }
  };

  // Perform continuous line-segment slice test
  const checkBladeSlice = (p1: Point, p2: Point) => {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const speed = Math.hypot(dx, dy);

    // Require swift swipe motion
    if (speed < 7) return;

    sound.playSwish(speed / 40);
    const sliceAngle = Math.atan2(dy, dx);

    fruitsRef.current.forEach((fruit) => {
      if (fruit.sliced) return;
      const d = distToSegment(fruit.x, fruit.y, p1.x, p1.y, p2.x, p2.y);
      if (d <= fruit.radius) {
        sliceFruit(fruit, sliceAngle, (p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
      }
    });
  };

  // Switch Level
  const switchLevel = (lvlNum: number) => {
    setRoundId((r) => r + 1);
    levelRef.current = lvlNum;
    setLevel(lvlNum);
    scoreRef.current = 0;
    setScore(0);
    livesRef.current = MAX_LIVES;
    setLives(MAX_LIVES);
    isGameOverRef.current = false;
    setIsGameOver(false);
    setGameOverReason('lives');
    isLevelClearedRef.current = false;
    setIsLevelCleared(false);
    roundStartTimeRef.current = performance.now();
    lastReportedTimeRef.current = ROUND_TIME_LIMIT;
    setTimeLeft(ROUND_TIME_LIMIT);
    fruitsRef.current = [];
    fruitHalvesRef.current = [];
    splatsRef.current = [];
    particlesRef.current = [];
    floatingTextsRef.current = [];
    shieldActiveRef.current = false;
    slowMoUntilRef.current = 0;
    nextWaveSpawnTimeRef.current = performance.now() + 1000;

    consultAiSensei(0, lvlNum, 0);
  };

  const nextLevel = () => {
    const nxt = levelRef.current >= 5 ? 1 : levelRef.current + 1;
    switchLevel(nxt);
  };
  nextLevelRef.current = nextLevel;

  const restartCurrentLevel = () => {
    switchLevel(levelRef.current);
  };
  restartCurrentLevelRef.current = restartCurrentLevel;

  // Main Canvas Render & MediaPipe Loop
  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const container = gameContainerRef.current;
    if (!video || !canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = worldSize(container);
    canvas.width = width;
    canvas.height = height;
    nextWaveSpawnTimeRef.current = performance.now() + 1000;

    const onResults = (results: any) => {
      setLoading(false);
      if (!hasStartedTimerRef.current) {
        hasStartedTimerRef.current = true;
        roundStartTimeRef.current = performance.now();
        lastReportedTimeRef.current = ROUND_TIME_LIMIT;
        setTimeLeft(ROUND_TIME_LIMIT);
      }

      const { width, height } = worldSize(container);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      const now = performance.now();
      const isSlowMo = now < slowMoUntilRef.current;
      const timeScale = isSlowMo ? 0.38 : 1.0;

      // Screen Shake
      ctx.save();
      let shakeX = 0;
      let shakeY = 0;
      if (screenShakeRef.current.intensity > 0.1) {
        shakeX = (Math.random() - 0.5) * screenShakeRef.current.intensity;
        shakeY = (Math.random() - 0.5) * screenShakeRef.current.intensity;
        screenShakeRef.current.intensity *= 0.88;
      }
      ctx.translate(shakeX, shakeY);

      ctx.clearRect(-20, -20, canvas.width + 40, canvas.height + 40);

      // Draw Webcam Feed with Dojo Ambient Vignette
      const view = results.image ? coverView(results.image.width, results.image.height, canvas.width, canvas.height) : null;
      if (view) {
        ctx.drawImage(results.image, view.sx, view.sy, view.sw, view.sh, 0, 0, canvas.width, canvas.height);
      }
      ctx.fillStyle = 'rgba(18, 18, 18, 0.84)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Slow-Mo Cyan Vignette Tint
      if (isSlowMo) {
        ctx.fillStyle = 'rgba(0, 229, 255, 0.12)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      // 1. Draw Accumulated Juice Splatters on Dojo Wall
      splatsRef.current.forEach((splat) => {
        if (splat.alpha <= 0.02) return;
        ctx.save();
        ctx.globalAlpha = splat.alpha;
        ctx.fillStyle = splat.color;
        ctx.beginPath();
        ctx.arc(splat.x, splat.y, splat.radius, 0, Math.PI * 2);
        ctx.fill();

        splat.droplets.forEach((d) => {
          ctx.beginPath();
          ctx.arc(splat.x + d.dx, splat.y + d.dy, d.r, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();
        splat.alpha *= 0.9995; // Gently fade over time
      });

      // 1.5. 1-Minute Round Timer Countdown Check
      if (!isGameOverRef.current && !isLevelClearedRef.current) {
        const elapsedSec = (now - roundStartTimeRef.current) / 1000;
        const remaining = Math.max(0, Math.ceil(ROUND_TIME_LIMIT - elapsedSec));
        if (remaining !== lastReportedTimeRef.current) {
          lastReportedTimeRef.current = remaining;
          setTimeLeft(remaining);
        }
        if (remaining <= 0) {
          isGameOverRef.current = true;
          setIsGameOver(true);
          setGameOverReason('timeout');
          sound.playStrike();
          addFloatingText("⏰ TIME'S UP!", canvas.width / 2, canvas.height / 2, '#ef5350', 1.8);
        }
      }

      // 2. Spawn Fruit Waves
      if (now >= nextWaveSpawnTimeRef.current && !isGameOverRef.current && !isLevelClearedRef.current) {
        spawnFruitWave(canvas.width, canvas.height);
        const lvlCfg = LEVEL_CONFIGS[levelRef.current - 1] || LEVEL_CONFIGS[0];
        nextWaveSpawnTimeRef.current = now + lvlCfg.spawnInterval;
      }

      // 3. Process Hand Landmarks from Webcam
      let handTip: Point | null = null;
      let detectedResult: GestureDetectionResult | null = null;

      if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        markActivity();
        const landmarks = view ? view.map(results.multiHandLandmarks[0]) : results.multiHandLandmarks[0];
        detectedResult = classifierRef.current.classify(
          landmarks,
          canvas.width,
          canvas.height,
          canvas.width / canvas.height
        );

        // Blade follows index finger tip or hand center
        handTip = detectedResult.indexTipPos || detectedResult.handPos;

        if (detectedResult.gesture !== currentGesture) {
          setCurrentGesture(detectedResult.gesture);
        }

        // 5-Second Full Open Palm Portal Exit Check
        if (detectedResult.gesture === 'open_palm') {
          if (!palmHoldStartRef.current) {
            palmHoldStartRef.current = now;
          }
          const holdElapsed = now - palmHoldStartRef.current;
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

          // Single trigger for Fruit Storm Jutsu if held
          if (classifierRef.current.canTrigger('open_palm', 3500)) {
            sound.playFrenzy();
            spawnFruitWave(canvas.width, canvas.height);
            spawnFruitWave(canvas.width, canvas.height);
            addFloatingText('🖐️ FRUIT STORM FRENZY!', handTip.x, handTip.y, '#66bb6a', 1.5);
          }
        } else {
          if (palmHoldStartRef.current) {
            palmHoldStartRef.current = null;
            setPalmExitProgress(0);
          }
        }

        if (detectedResult.gesture === 'peace' && classifierRef.current.canTrigger('peace', 1200)) {
          // Freeze Time
          slowMoUntilRef.current = now + 4000;
          sound.playSlowMo();
          addFloatingText('✌️ FREEZE TIME ACTIVATED!', handTip.x, handTip.y, '#00e5ff', 1.4);
        } else if (detectedResult.gesture === 'fist' && classifierRef.current.canTrigger('fist', 1400)) {
          // Shogun Shield
          shieldActiveRef.current = true;
          sound.playShieldDeflect();
          addFloatingText('✊ SHOGUN SHIELD ARMED!', handTip.x, handTip.y, '#ffd700', 1.4);
        } else if (
          detectedResult.gesture === 'thumbs_up' &&
          performance.now() - roundEndAtRef.current > 2000 && // let players read their score first
          classifierRef.current.canTrigger('thumbs_up', 1200)
        ) {
          if (isLevelClearedRef.current) {
            nextLevelRef.current();
          } else if (isGameOverRef.current) {
            restartCurrentLevelRef.current();
          }
        }
      } else {
        if (palmHoldStartRef.current) {
          palmHoldStartRef.current = null;
          setPalmExitProgress(0);
        }
      }

      // 4. Update Blade Trail (from webcam hand or touch swipe)
      const activePoint = isTouchDraggingRef.current ? lastTouchPosRef.current : handTip;

      if (activePoint) {
        bladeTrailRef.current.push({ x: activePoint.x, y: activePoint.y, time: now });

        // Check Slicing against line segment between last 2 points
        if (bladeTrailRef.current.length >= 2) {
          const p1 = bladeTrailRef.current[bladeTrailRef.current.length - 2];
          const p2 = bladeTrailRef.current[bladeTrailRef.current.length - 1];
          checkBladeSlice(p1, p2);
        }
      }

      // Prune blade trail older than 160ms
      bladeTrailRef.current = bladeTrailRef.current.filter((p) => now - p.time < 160);

      // 5. Draw Katana Blade Trail
      if (bladeTrailRef.current.length >= 2) {
        const theme = BLADE_THEMES[bladeTheme];
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        for (let i = 1; i < bladeTrailRef.current.length; i++) {
          const pPrev = bladeTrailRef.current[i - 1];
          const pCurr = bladeTrailRef.current[i];
          const progress = i / bladeTrailRef.current.length;

          // Glowing Outer Blade Aura
          ctx.beginPath();
          ctx.moveTo(pPrev.x, pPrev.y);
          ctx.lineTo(pCurr.x, pCurr.y);
          ctx.strokeStyle = theme.glow;
          ctx.lineWidth = progress * 16;
          ctx.stroke();

          // Intense Core Katana Edge
          ctx.beginPath();
          ctx.moveTo(pPrev.x, pPrev.y);
          ctx.lineTo(pCurr.x, pCurr.y);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = progress * 6;
          ctx.stroke();

          // Spark particle on blade tip
          if (Math.random() < 0.35) {
            particlesRef.current.push({
              x: pCurr.x,
              y: pCurr.y,
              vx: (Math.random() - 0.5) * 4,
              vy: (Math.random() - 0.5) * 4,
              size: 2 + Math.random() * 3,
              color: theme.particleColor,
              alpha: 1.0,
              life: 0,
              maxLife: 15
            });
          }
        }
        ctx.restore();
      }

      // 6. Update & Draw Active Airborne Fruits
      const currentLvlCfg = LEVEL_CONFIGS[levelRef.current - 1] || LEVEL_CONFIGS[0];
      const gravity = currentLvlCfg.gravity * timeScale;

      for (let i = fruitsRef.current.length - 1; i >= 0; i--) {
        const fruit = fruitsRef.current[i];
        if (fruit.sliced) {
          fruitsRef.current.splice(i, 1);
          continue;
        }

        fruit.x += fruit.vx * timeScale;
        fruit.y += fruit.vy * timeScale;
        fruit.vy += gravity;
        fruit.rotation += fruit.rotSpeed * timeScale;

        // Draw Fruit
        drawWholeFruit(ctx, fruit);

        // Missed fruit fell below screen
        if (fruit.y > canvas.height + 60 && fruit.vy > 0) {
          fruitsRef.current.splice(i, 1);

          // If missed an unsliced edible fruit (not a bomb), lose 1 life or add strike!
          if (fruit.type !== 'bomb' && fruit.type !== 'frenzy' && !isGameOverRef.current && !isLevelClearedRef.current) {
            sound.playStrike();
            addFloatingText('❌ MISSED!', fruit.x, canvas.height - 40, '#ef5350', 1.2);
            const newLives = livesRef.current - 1;
            livesRef.current = newLives;
            setLives(newLives);

            if (newLives <= 0) {
              isGameOverRef.current = true;
              setIsGameOver(true);
              setGameOverReason('lives');
              sound.playStrike();
              addFloatingText('💀 SHOGUN TRIAL FAILED', canvas.width / 2, canvas.height / 2, '#ef5350', 1.6);
            }
          }
        }
      }

      // 7. Update & Draw Split Fruit Halves
      for (let i = fruitHalvesRef.current.length - 1; i >= 0; i--) {
        const half = fruitHalvesRef.current[i];
        half.x += half.vx * timeScale;
        half.y += half.vy * timeScale;
        half.vy += gravity * 1.1;
        half.rotation += half.rotSpeed * timeScale;
        half.alpha *= 0.99;

        drawFruitHalf(ctx, half);

        if (half.y > canvas.height + 70 || half.alpha <= 0.05) {
          fruitHalvesRef.current.splice(i, 1);
        }
      }

      // 8. Update & Draw Particles (Sparks & Pulp)
      for (let i = particlesRef.current.length - 1; i >= 0; i--) {
        const p = particlesRef.current[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.2;
        p.life += 1;
        p.alpha = 1 - p.life / p.maxLife;

        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        if (p.life >= p.maxLife) {
          particlesRef.current.splice(i, 1);
        }
      }

      // 9. Floating Combo & Score Notifications
      for (let i = floatingTextsRef.current.length - 1; i >= 0; i--) {
        const ft = floatingTextsRef.current[i];
        ft.y += ft.vy;
        ft.alpha -= 0.022;

        ctx.save();
        ctx.globalAlpha = Math.max(0, ft.alpha);
        ctx.translate(ft.x, ft.y);
        ctx.scale(-1, 1); // Counteract canvas CSS scaleX(-1) mirror effect
        ctx.font = `bold ${Math.round(20 * ft.scale)}px sans-serif`;
        ctx.fillStyle = ft.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = '#000000';
        ctx.shadowBlur = 6;
        ctx.fillText(ft.text, 0, 0);
        ctx.restore();

        if (ft.alpha <= 0) {
          floatingTextsRef.current.splice(i, 1);
        }
      }

      // 10. Flash Screen Effect (Bomb explosion / critical slice)
      if (flashAlphaRef.current > 0.01) {
        ctx.fillStyle = `rgba(255, 255, 255, ${flashAlphaRef.current})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        flashAlphaRef.current *= 0.82;
      }

      ctx.restore();
    };

    return startHandTracking(video, { confidence: 0.5, framesWithoutCamera: true, onResults });
  }, [consultAiSensei]);

  // Touch & Pointer Slicing Controls (for Mobile & Tablet)
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    isTouchDraggingRef.current = true;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const visualX = e.clientX - rect.left;
    const x = (rect.width - visualX) * (canvas.width / rect.width);
    const y = (e.clientY - rect.top) * (canvas.height / rect.height);

    lastTouchPosRef.current = { x, y };
    bladeTrailRef.current = [{ x, y, time: performance.now() }];
    try {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTouchDraggingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const visualX = e.clientX - rect.left;
    const x = (rect.width - visualX) * (canvas.width / rect.width);
    const y = (e.clientY - rect.top) * (canvas.height / rect.height);

    lastTouchPosRef.current = { x, y };
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    isTouchDraggingRef.current = false;
    lastTouchPosRef.current = null;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  };

  const toggleMute = () => {
    const m = sound.toggleMute();
    setIsMuted(m);
  };

  // Helper Drawing Functions
  const drawWholeFruit = (ctx: CanvasRenderingContext2D, fruit: ActiveFruit) => {
    const cfg = FRUIT_CONFIGS[fruit.type];
    ctx.save();
    ctx.translate(fruit.x, fruit.y);
    ctx.rotate(fruit.rotation);

    if (fruit.type === 'bomb') {
      // Draw Bomb
      // Body
      const grad = ctx.createRadialGradient(-fruit.radius * 0.3, -fruit.radius * 0.3, 3, 0, 0, fruit.radius);
      grad.addColorStop(0, '#616161');
      grad.addColorStop(0.6, '#212121');
      grad.addColorStop(1, '#000000');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, fruit.radius, 0, Math.PI * 2);
      ctx.fill();

      // Hazard Skull / Warning Icon
      ctx.fillStyle = '#ff5722';
      ctx.save();
      ctx.scale(-1, 1);
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('💣', 0, 0);
      ctx.restore();

      // Brass Fuse Neck
      ctx.fillStyle = '#ffb300';
      ctx.fillRect(-4, -fruit.radius - 6, 8, 7);

      // Sparkling Burning Fuse
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, -fruit.radius - 6);
      ctx.quadraticCurveTo(8, -fruit.radius - 16, 4, -fruit.radius - 22);
      ctx.stroke();

      // Spark Sparks
      ctx.fillStyle = '#ffeb3b';
      ctx.beginPath();
      ctx.arc(4 + (Math.random() - 0.5) * 4, -fruit.radius - 22 + (Math.random() - 0.5) * 4, 3 + Math.random() * 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (fruit.type === 'watermelon') {
      // Striped Green Rind
      ctx.fillStyle = cfg.color;
      ctx.beginPath();
      ctx.arc(0, 0, fruit.radius, 0, Math.PI * 2);
      ctx.fill();

      // Stripes
      ctx.strokeStyle = '#1b5e20';
      ctx.lineWidth = 3.5;
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 3) {
        ctx.beginPath();
        ctx.arc(0, 0, fruit.radius - 2, a, a + Math.PI / 6);
        ctx.stroke();
      }
    } else if (fruit.type === 'frenzy') {
      // Pulsing Golden Celestial Star
      const glowGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, fruit.radius * 1.3);
      glowGrad.addColorStop(0, '#ffffff');
      glowGrad.addColorStop(0.4, '#ffd700');
      glowGrad.addColorStop(1, 'rgba(255, 215, 0, 0)');
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(0, 0, fruit.radius * 1.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffd700';
      ctx.beginPath();
      ctx.arc(0, 0, fruit.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.scale(-1, 1);
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🌟', 0, 0);
      ctx.restore();
    } else {
      // Normal Colored Fruits with Highlights
      const grad = ctx.createRadialGradient(-fruit.radius * 0.3, -fruit.radius * 0.3, 3, 0, 0, fruit.radius);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.3, cfg.color);
      grad.addColorStop(1, cfg.color);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, fruit.radius, 0, Math.PI * 2);
      ctx.fill();

      // Subtle Fruit Emoji Indicator
      ctx.save();
      ctx.scale(-1, 1);
      ctx.font = `${Math.round(fruit.radius * 0.9)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cfg.icon, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  };

  const drawFruitHalf = (ctx: CanvasRenderingContext2D, half: FruitHalf) => {
    const cfg = FRUIT_CONFIGS[half.type];
    ctx.save();
    ctx.globalAlpha = Math.max(0, half.alpha);
    ctx.translate(half.x, half.y);
    ctx.rotate(half.rotation);

    const isLeft = half.halfSide === 'left';
    const startAngle = isLeft ? Math.PI / 2 : -Math.PI / 2;
    const endAngle = isLeft ? (3 * Math.PI) / 2 : Math.PI / 2;

    // Outer Rind / Shell
    ctx.fillStyle = cfg.color;
    ctx.beginPath();
    ctx.arc(0, 0, half.radius, startAngle, endAngle);
    ctx.closePath();
    ctx.fill();

    // Juicy Inner Pulp Core
    ctx.fillStyle = cfg.insideColor;
    ctx.beginPath();
    ctx.arc(0, 0, half.radius * 0.82, startAngle, endAngle);
    ctx.closePath();
    ctx.fill();

    // Seeds in cut surface
    if (cfg.seedColor) {
      ctx.fillStyle = cfg.seedColor;
      for (let s = -half.radius * 0.5; s <= half.radius * 0.5; s += half.radius * 0.35) {
        ctx.beginPath();
        ctx.arc(isLeft ? -4 : 4, s, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  };

  return (
    <div className="flex w-full h-full bg-[#121212] overflow-hidden font-roboto text-[#e3e3e3] select-none">
      {/* Game Canvas Container */}
      <div ref={gameContainerRef} className="flex-1 relative h-full overflow-hidden">
        <video ref={videoRef} className="absolute hidden" playsInline />
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute inset-0 w-full h-full touch-none cursor-crosshair active:cursor-crosshair"
        />

        {/* Loading Spinner */}
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#121212] z-50">
            <div className="flex flex-col items-center">
              <Loader2 className="w-12 h-12 text-[#ff5722] animate-spin mb-4" />
              <p className="text-[#e3e3e3] text-lg font-medium">Entering Fruit Ninja Dojo...</p>
            </div>
          </div>
        )}

        {/* TOP-LEFT HUD: SCORE & LEVEL */}
        <PalmExitOverlay progress={palmExitProgress} remainingSeconds={palmExitRemaining} />

        {/* TOP BAR: score on the left, controls on the right, stacked when space is tight */}
        <div className="absolute inset-x-0 top-0 z-40 p-2 sm:p-4 flex flex-wrap items-start justify-between gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 pointer-events-auto">
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            <div className="bg-[#1e1e1e]/90 backdrop-blur-md px-3 sm:px-5 py-2 sm:py-3 rounded-[24px] sm:rounded-[28px] border border-[#ff5722]/60 shadow-2xl flex items-center gap-2.5 sm:gap-4">
              <div className="bg-[#ff5722]/20 p-2 sm:p-2.5 rounded-full">
                <Trophy className="w-4 h-4 sm:w-5 sm:h-5 text-[#ff5722]" />
              </div>
              <div>
                <p className="text-[0.5625rem] sm:text-[0.625rem] text-[#c4c7c5] uppercase tracking-wider font-semibold">
                  Level {level} Score
                </p>
                <p className="text-lg sm:text-2xl font-bold text-white leading-none">
                  {score.toLocaleString()}
                  <span className="text-xs text-gray-400 font-normal ml-1.5">
                    / {activeLevelConfig.targetScore.toLocaleString()}
                  </span>
                </p>
              </div>
            </div>

            {/* 1-MINUTE TIMER */}
            <div
              className={`bg-[#1e1e1e]/90 backdrop-blur-md px-3 sm:px-4 py-2 sm:py-2.5 rounded-full border flex items-center gap-1.5 sm:gap-2 shadow-xl ${
                timeLeft <= 10
                  ? 'border-red-500/80 bg-red-950/40 text-red-400 animate-pulse'
                  : 'border-[#444746] text-white'
              }`}
            >
              <Timer className={`w-4 h-4 sm:w-5 sm:h-5 ${timeLeft <= 10 ? 'text-red-400 animate-spin' : 'text-[#00e5ff]'}`} />
              <div>
                <p className="text-[0.5625rem] sm:text-[0.625rem] text-[#c4c7c5] uppercase tracking-wider font-semibold hidden sm:block">
                  Time
                </p>
                <p className={`text-base sm:text-xl font-mono font-bold leading-none ${timeLeft <= 10 ? 'text-red-400' : 'text-[#00e5ff]'}`}>
                  {Math.floor(timeLeft / 60)}:{String(timeLeft % 60).padStart(2, '0')}
                </p>
              </div>
            </div>

            {/* 15 LIVES BADGE */}
            <div
              className={`bg-[#1e1e1e]/90 backdrop-blur-md px-3 sm:px-4 py-2 sm:py-2.5 rounded-full border flex items-center gap-1.5 sm:gap-2 shadow-xl ${
                lives <= 3
                  ? 'border-red-500/80 bg-red-950/40 text-red-400 animate-pulse'
                  : 'border-[#444746] text-white'
              }`}
            >
              <Heart
                className={`w-4 h-4 sm:w-5 sm:h-5 text-[#e53935] fill-[#e53935] ${
                  lives <= 3 ? 'animate-bounce' : 'animate-pulse'
                }`}
              />
              <div>
                <p className="text-[0.5625rem] sm:text-[0.625rem] text-[#c4c7c5] uppercase tracking-wider font-semibold hidden sm:block">
                  Lives
                </p>
                <p className="text-base sm:text-xl font-bold leading-none text-white">
                  <span className={lives <= 3 ? 'text-red-400' : 'text-emerald-400'}>{lives}</span>
                  <span className="text-xs text-gray-400 font-normal ml-1">/ {MAX_LIVES}</span>
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* TOP-RIGHT CONTROLS & LEVEL SELECTOR */}
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
          {/* LEVEL SELECTOR PILLS (LEVELS 1-5) */}
          <div className="flex items-center gap-1 bg-[#1e1e1e]/90 backdrop-blur-md p-1 rounded-full border border-[#444746] shadow-xl">
            <span className="text-[0.625rem] uppercase font-bold text-gray-400 px-1.5 hidden lg:inline">Lvls:</span>
            {[1, 2, 3, 4, 5].map((lvlNum) => (
              <button
                key={lvlNum}
                onClick={() => switchLevel(lvlNum)}
                className={`px-2.5 py-1 rounded-full text-xs font-bold transition-all ${
                  level === lvlNum
                    ? 'bg-[#ff5722] text-white shadow-md scale-105'
                    : 'text-gray-400 hover:text-white hover:bg-[#333]'
                }`}
              >
                {lvlNum}
              </button>
            ))}
          </div>

          {/* Restart Button */}
          <button
            onClick={restartCurrentLevel}
            className="bg-[#1e1e1e]/90 backdrop-blur-md p-2 sm:p-2.5 rounded-full border border-[#444746] hover:bg-[#2e2e2e] transition shadow-lg text-[#c4c7c5] hover:text-white"
            title="Restart Level"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          {/* Mute Button */}
          <button
            onClick={toggleMute}
            className="bg-[#1e1e1e]/90 backdrop-blur-md p-2 sm:p-2.5 rounded-full border border-[#444746] hover:bg-[#2e2e2e] transition shadow-lg text-[#c4c7c5] hover:text-white"
            title={isMuted ? 'Unmute Audio' : 'Mute Audio'}
          >
            {isMuted ? (
              <VolumeX className="w-4 h-4 text-[#ef5350]" />
            ) : (
              <Volume2 className="w-4 h-4 text-[#66bb6a]" />
            )}
          </button>

          {/* Guide Button */}
          <button
            onClick={() => setShowGuide(!showGuide)}
            className="bg-[#1e1e1e]/90 backdrop-blur-md px-3 py-2 rounded-full border border-[#444746] hover:bg-[#2e2e2e] transition shadow-lg text-[#c4c7c5] hover:text-white flex items-center gap-1.5 text-xs font-semibold"
          >
            <HelpCircle className="w-4 h-4 text-[#ff5722]" />
            <span className="hidden lg:inline">Gestures</span>
          </button>
        </div>
        </div>

        {/* BOTTOM BLADE THEME SELECTOR */}
        <div className="absolute bottom-2 left-2 sm:bottom-3 sm:left-6 z-40 max-w-[calc(100%-1rem)] overflow-x-auto no-scrollbar">
          <div className="bg-[#1e1e1e]/85 backdrop-blur-md px-2.5 py-1 sm:px-3.5 sm:py-1.5 rounded-full border border-[#444746]/70 shadow-lg flex items-center gap-1 sm:gap-1.5">
            <span className="text-[0.5625rem] sm:text-[0.625rem] font-bold uppercase tracking-wider text-gray-400 pl-1 pr-0.5">
              Blade:
            </span>
            {(['cyan', 'fire', 'sakura', 'gold'] as BladeTheme[]).map((themeKey) => {
              const isSel = bladeTheme === themeKey;
              const theme = BLADE_THEMES[themeKey];
              return (
                <button
                  key={themeKey}
                  onClick={() => setBladeTheme(themeKey)}
                  className={`px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full flex items-center gap-1 font-bold text-[0.625rem] sm:text-[0.6875rem] transition-all ${
                    isSel
                      ? 'bg-white text-black shadow-md scale-105'
                      : 'bg-[#2a2a2a]/90 text-[#c4c7c5] hover:bg-[#383838] hover:text-white'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full inline-block"
                    style={{ backgroundColor: theme.color }}
                  />
                  <span>{theme.name.split(' ')[0]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* LEVEL CLEARED MODAL */}
        {isLevelCleared && (
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm z-50 flex flex-col items-center justify-center p-4">
            <div className="bg-[#1e1e1e] p-5 sm:p-8 rounded-3xl border border-[#ff5722] shadow-2xl text-center max-w-sm w-full max-h-full overflow-y-auto animate-in fade-in zoom-in duration-300">
              <div className="flex justify-center gap-2 mb-3">
                {[1, 2, 3].map((s) => (
                  <Star
                    key={s}
                    className={`w-9 h-9 ${
                      s <= stars
                        ? 'text-[#ffd54f] fill-[#ffd54f] animate-bounce'
                        : 'text-gray-600'
                    }`}
                  />
                ))}
              </div>
              <h2 className="text-2xl font-bold text-white mb-1">
                Level {level} Mastered!
              </h2>
              <p className="text-xs text-[#66bb6a] font-bold mb-4 font-mono">
                {stars === 3
                  ? '⭐⭐⭐ 3 STARS - SHOGUN SLICE MASTER!'
                  : stars === 2
                  ? '⭐⭐ 2 STARS - GREAT DISCIPLINE!'
                  : '⭐ 1 STAR - LEVEL CLEARED!'}
              </p>
              <p className="text-3xl font-black text-white tabular-nums mb-3">{score.toLocaleString()}</p>
              <div className="mb-4">
                <ScoreSubmission key={roundId} gameId="fruitninja" score={score} accent="#ff5722" />
              </div>

              <div className="flex justify-center gap-3">
                <button
                  onClick={restartCurrentLevel}
                  className="px-5 py-2.5 rounded-full bg-[#333] hover:bg-[#444] text-white font-bold text-xs flex items-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" /> Replay
                </button>
                <button
                  onClick={nextLevel}
                  className="px-6 py-2.5 rounded-full bg-[#ff5722] hover:bg-[#f4511e] text-white font-extrabold text-xs flex items-center gap-2 shadow-lg"
                >
                  <span className="text-sm">👍</span>
                  <span>{level >= 5 ? 'Loop to Level 1' : 'Next Level'}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-center gap-1.5 text-xs text-[#ffd54f] font-semibold animate-pulse">
                <span>👍</span>
                <span>Show Thumbs Up to Camera to Advance!</span>
              </div>
            </div>
          </div>
        )}

        {/* GAME OVER MODAL */}
        {isGameOver && (
          <div className="absolute inset-0 bg-black/75 backdrop-blur-md z-50 flex flex-col items-center justify-center p-4">
            <div className="bg-[#1e1e1e] p-5 sm:p-8 rounded-3xl border border-[#ef5350] shadow-2xl text-center max-w-sm w-full max-h-full overflow-y-auto animate-in fade-in zoom-in duration-300">
              <div className="text-4xl mb-3">{gameOverReason === 'timeout' ? '⏰' : '💀'}</div>
              <h2 className="text-2xl font-bold text-[#ef5350] mb-1">
                {gameOverReason === 'timeout' ? "Time's Up!" : 'Trial Ended!'}
              </h2>
              <p className="text-xs text-[#9e9e9e] mb-4">
                {gameOverReason === 'timeout'
                  ? 'The 1-minute round timer expired before reaching target score!'
                  : 'You ran out of 15 lives or struck a deadly bomb!'}
              </p>
              <div className="bg-[#2a2a2a] p-3 rounded-2xl mb-4">
                <p className="text-[0.625rem] uppercase font-bold text-gray-400">
                  Final Score
                </p>
                <p className="text-3xl font-extrabold text-white">
                  {score.toLocaleString()}
                </p>
              </div>
              <div className="mb-4">
                <ScoreSubmission key={roundId} gameId="fruitninja" score={score} accent="#ff5722" />
              </div>
              <div className="flex items-center justify-center gap-2 mb-4 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold">
                <span className="animate-bounce">👍</span>
                <span>Show Thumbs-Up to Restart</span>
              </div>
              <button
                onClick={restartCurrentLevel}
                className="w-full py-3 rounded-full bg-[#ff5722] hover:bg-[#f4511e] text-white font-extrabold text-sm shadow-xl flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Try Again</span>
              </button>
            </div>
          </div>
        )}

        {/* GESTURE GUIDE MODAL */}
        {showGuide && (
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-[#1e1e1e] border border-[#444746] rounded-3xl p-4 sm:p-6 max-w-md w-full max-h-full overflow-y-auto shadow-2xl">
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-[#333]">
                <div className="flex items-center gap-2">
                  <Swords className="w-5 h-5 text-[#ff5722]" />
                  <h3 className="font-bold text-base text-white">
                    Fruit Ninja Hand Slicing Guide
                  </h3>
                </div>
                <button
                  onClick={() => setShowGuide(false)}
                  className="p-1 rounded-full hover:bg-[#333] text-gray-400 hover:text-white"
                >
                  ✕
                </button>
              </div>

              <div className="flex flex-col gap-3.5 text-xs">
                <div className="flex items-start gap-2.5">
                  <span className="text-xl">☝️</span>
                  <div>
                    <p className="font-bold text-[#00e5ff]">
                      Katana Slash (Index Finger / Swipe)
                    </p>
                    <p className="text-gray-400">
                      Swipe your hand or finger swiftly across fruits to cut them into halves.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <span className="text-xl">💣</span>
                  <div>
                    <p className="font-bold text-[#ef5350]">Avoid Bombs!</p>
                    <p className="text-gray-400">
                      Do not slice black bombs! Hitting a bomb detonates and takes 1 life.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <span className="text-xl">✌️</span>
                  <div>
                    <p className="font-bold text-[#00e5ff]">
                      Peace Sign (Freeze Time)
                    </p>
                    <p className="text-gray-400">
                      Slows down all fruits and bombs by 60% for 4 seconds for easy multi-combos.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <span className="text-xl">✊</span>
                  <div>
                    <p className="font-bold text-[#ffd700]">
                      Closed Fist (Shogun Shield)
                    </p>
                    <p className="text-gray-400">
                      Arms an energy shield that deflects the next bomb collision safely.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <span className="text-xl">🖐️</span>
                  <div>
                    <p className="font-bold text-[#66bb6a]">
                      Open Palm (Fruit Storm)
                    </p>
                    <p className="text-gray-400">
                      Summons an instant fountain barrage of juicy fruits onto the screen!
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <span className="text-xl">👍</span>
                  <div>
                    <p className="font-bold text-[#fbc02d]">
                      Thumbs Up (Advance Level)
                    </p>
                    <p className="text-gray-400">
                      Show thumbs up to immediately advance when a level is cleared.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default FruitNinja;
