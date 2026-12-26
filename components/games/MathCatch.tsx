/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sysol Math Catch: a sum appears, answer orbs drift down, hover your
 * fingertip on the right one until its ring fills. Gets harder as you streak.
 */

import React from 'react';
import GestureGameShell, { FrameInput, GestureGame, HudState, Pt } from '../gesture/GestureGameShell';
import { Fx, drawCursor, rand } from '../gesture/fx';
import { sound } from '../../services/soundService';

const ACCENT = '#38bdf8';
const ROUND_SECONDS = 75;
const MAX_LIVES = 3;
const DWELL = 0.35; // seconds a fingertip must rest on an orb to choose it
const ORB_COLORS = ['#6366f1', '#0ea5e9', '#14b8a6', '#a855f7'];

interface Question {
  text: string;
  answer: number;
  level: number;
}

interface Orb {
  value: number;
  x: number;
  y: number;
  vy: number;
  r: number;
  color: string;
  dwell: number;
  wrong: boolean;
  phase: number;
}

const ri = (a: number, b: number) => Math.floor(rand(a, b + 1));

function makeQuestion(level: number): Question {
  const kind = Math.random();
  if (level === 1) {
    if (kind < 0.55) {
      const a = ri(2, 15), b = ri(2, 15);
      return { text: `${a} + ${b}`, answer: a + b, level };
    }
    const a = ri(8, 20), b = ri(1, a - 1);
    return { text: `${a} − ${b}`, answer: a - b, level };
  }
  if (level === 2) {
    if (kind < 0.35) {
      const a = ri(12, 60), b = ri(11, 39);
      return { text: `${a} + ${b}`, answer: a + b, level };
    }
    if (kind < 0.6) {
      const a = ri(30, 99), b = ri(11, a - 5);
      return { text: `${a} − ${b}`, answer: a - b, level };
    }
    const a = ri(2, 6), b = ri(2, 10);
    return { text: `${a} × ${b}`, answer: a * b, level };
  }
  if (kind < 0.45) {
    const a = ri(3, 12), b = ri(3, 12);
    return { text: `${a} × ${b}`, answer: a * b, level };
  }
  if (kind < 0.75) {
    const b = ri(2, 12), ans = ri(2, 12);
    return { text: `${b * ans} ÷ ${b}`, answer: ans, level };
  }
  if (kind < 0.9) {
    const a = ri(4, 15);
    return { text: `${a}²`, answer: a * a, level };
  }
  const a = ri(2, 9), b = ri(2, 9), c = ri(2, 20);
  return { text: `${a} × ${b} + ${c}`, answer: a * b + c, level };
}

function distractors(answer: number): number[] {
  const set = new Set<number>([answer]);
  const candidates = [answer + 1, answer - 1, answer + 2, answer - 2, answer + 10, answer - 10, answer + ri(3, 6), answer - ri(3, 6)];
  if (answer > 9) {
    const s = String(answer);
    const swapped = Number(s.split('').reverse().join(''));
    if (swapped !== answer) candidates.unshift(swapped);
  }
  for (const c of candidates.sort(() => Math.random() - 0.5)) {
    if (c >= 0 && !set.has(c)) set.add(c);
    if (set.size === 4) break;
  }
  return [...set];
}

class MathCatchGame implements GestureGame {
  W = 800;
  H = 600;
  fx = new Fx();
  orbs: Orb[] = [];
  q: Question = makeQuestion(1);
  qStart = 0;
  score = 0;
  lives = MAX_LIVES;
  timeLeft = ROUND_SECONDS;
  time = 0;
  streak = 0;
  bestStreak = 0;
  correct = 0;
  answered = 0;
  over = false;
  pauseUntil = 0;
  message = '';
  messageUntil = 0;

  cardH() {
    return Math.min(this.W, this.H) * 0.15;
  }
  safeTop = 0;
  /** Keep the question card clear of the score panel. */
  cardY() {
    // On narrow screens the score HUD spans the top-left, so drop the card below it.
    const top = this.W < 900 ? this.safeTop + 14 : 14;
    return Math.max(this.H * 0.16, top + this.cardH() / 2);
  }

  get level() {
    return this.correct < 5 ? 1 : this.correct < 12 ? 2 : 3;
  }

  reset(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.fx.clear();
    this.score = this.correct = this.answered = this.streak = this.bestStreak = 0;
    this.lives = MAX_LIVES;
    this.timeLeft = ROUND_SECONDS;
    this.time = 0;
    this.over = false;
    this.pauseUntil = 0;
    this.next();
  }

  say(t: string, s: number) {
    this.message = t;
    this.messageUntil = this.time + s;
  }

  next() {
    const prevLevel = this.q?.level ?? 1;
    this.q = makeQuestion(this.level);
    if (this.q.level > prevLevel) {
      this.say(`Level ${this.q.level}! ${this.q.level === 2 ? 'Bigger sums and times tables' : 'Multiply, divide and squares'}`, 2);
      sound.playComboJingle(5);
    }
    this.qStart = this.time;
    const values = distractors(this.q.answer).sort(() => Math.random() - 0.5);
    const n = values.length;
    const r = Math.max(34, Math.min(58, this.W / (n * 3.2)));
    const lane = (this.W * 0.8) / n;
    const startY = this.cardY() + this.cardH() / 2 + r + 24;
    const speed = (26 + this.q.level * 12) * Math.max(0.8, this.H / 750);
    this.orbs = values.map((v, i) => ({
      value: v,
      x: this.W * 0.1 + lane * (i + 0.5),
      y: startY + rand(-12, 12),
      vy: speed * rand(0.85, 1.15),
      r,
      color: ORB_COLORS[i % ORB_COLORS.length],
      dwell: 0,
      wrong: false,
      phase: rand(0, 6)
    }));
  }

  choose(o: Orb) {
    this.answered++;
    if (o.value === this.q.answer) {
      this.correct++;
      this.streak++;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      const speedBonus = Math.max(0, Math.round(60 - (this.time - this.qStart) * 8));
      const pts = 50 * this.q.level + speedBonus + Math.min(10, this.streak) * 10;
      this.score += pts;
      this.fx.burst(o.x, o.y, '#4ade80', 30, 320);
      this.fx.text(o.x, o.y - o.r - 10, `✓ +${pts}`, '#86efac', 26);
      sound.playPop(Math.min(6, this.streak));
      if (this.streak % 5 === 0) {
        sound.playComboJingle(this.streak);
        this.say(`🔥 ${this.streak} in a row!`, 1.4);
      }
      this.pauseUntil = this.time + 0.45;
      this.orbs = this.orbs.filter((x) => x === o);
      o.vy = 0;
    } else {
      o.wrong = true;
      this.streak = 0;
      this.lives--;
      this.fx.burst(o.x, o.y, '#f87171', 24, 260);
      this.fx.text(o.x, o.y - o.r - 10, `✗ ${this.q.text} = ${this.q.answer}`, '#fca5a5', 22);
      this.fx.shake = 12;
      sound.playStrike();
      if (this.lives <= 0) this.over = true;
      else {
        this.pauseUntil = this.time + 1.1;
        this.orbs = this.orbs.filter((x) => x === o || x.value === this.q.answer);
        this.orbs.forEach((x) => (x.vy = 0));
      }
    }
  }

  update(ctx: CanvasRenderingContext2D, W: number, H: number, dt: number, now: number, input: FrameInput) {
    this.W = W;
    this.H = H;
    this.time += dt;
    if (dt > 0 && !this.over) {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.over = true;
      }
    }

    const pointers: Pt[] = input.hands.map((h) => h.index);
    const waiting = this.pauseUntil > 0;
    if (waiting && this.time >= this.pauseUntil) {
      this.pauseUntil = 0;
      this.next();
    }

    if (dt > 0 && !this.over && !waiting) {
      let missed = false;
      for (const o of this.orbs) {
        o.phase += dt * 2;
        o.y += o.vy * dt;
        if (o.y - o.r > H) missed = true;
        // fingertip dwell
        const touching = pointers.some((p) => Math.hypot(p.x - o.x, p.y - o.y) < o.r + 6);
        o.dwell = touching ? o.dwell + dt : Math.max(0, o.dwell - dt * 2);
        if (o.dwell >= DWELL) {
          this.choose(o);
          break;
        }
        if (input.tap && Math.hypot(input.tap.x - o.x, input.tap.y - o.y) < o.r + 8) {
          this.choose(o);
          break;
        }
      }
      if (missed && !this.pauseUntil) {
        this.streak = 0;
        this.lives--;
        this.say(`Too slow! ${this.q.text} = ${this.q.answer}`, 1.6);
        sound.playStrike();
        if (this.lives <= 0) this.over = true;
        else this.next();
      }
    }

    // --- Draw
    ctx.save();
    this.fx.applyShake(ctx, dt);
    const big = Math.min(W, H);

    // Question card
    const cardW = W < 900 ? W * 0.9 : Math.min(W * (W < 1250 ? 0.4 : 0.48), 520);
    const cardH = this.cardH();
    const cx = W / 2;
    const cy = this.cardY();
    ctx.save();
    ctx.fillStyle = 'rgba(11,15,24,0.85)';
    ctx.strokeStyle = 'rgba(56,189,248,0.5)';
    ctx.lineWidth = 2;
    roundRect(ctx, cx - cardW / 2, cy - cardH / 2, cardW, cardH, 24);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.font = `900 ${cardH * 0.5}px Roboto, system-ui`;
    ctx.fillText(`${this.q.text} = ?`, cx, cy + 2);
    ctx.font = `700 ${Math.max(10, cardH * 0.13)}px Roboto, system-ui`;
    ctx.fillStyle = 'rgba(125,211,252,0.8)';
    ctx.fillText(`LEVEL ${this.q.level}`, cx, cy - cardH / 2 + 14);
    ctx.restore();

    // Orbs
    for (const o of this.orbs) {
      const bob = Math.sin(o.phase) * 4;
      ctx.save();
      ctx.translate(o.x, o.y + bob);
      const isAnswer = waiting && o.value === this.q.answer;
      const g = ctx.createRadialGradient(-o.r * 0.3, -o.r * 0.35, o.r * 0.1, 0, 0, o.r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.25, o.wrong ? '#ef4444' : isAnswer ? '#22c55e' : o.color);
      g.addColorStop(1, o.wrong ? '#7f1d1d' : isAnswer ? '#14532d' : '#1e1b4b');
      ctx.fillStyle = g;
      ctx.shadowColor = o.wrong ? '#ef4444' : isAnswer ? '#22c55e' : o.color;
      ctx.shadowBlur = 20;
      ctx.beginPath();
      ctx.arc(0, 0, o.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      if (o.dwell > 0) {
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, o.r + 8, -Math.PI / 2, -Math.PI / 2 + (o.dwell / DWELL) * Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = String(o.value);
      ctx.font = `900 ${o.r * (label.length > 2 ? 0.62 : 0.8)}px Roboto, system-ui`;
      ctx.fillText(label, 0, 2);
      ctx.restore();
    }

    // Danger line
    ctx.strokeStyle = 'rgba(248,113,113,0.25)';
    ctx.setLineDash([10, 10]);
    ctx.beginPath();
    ctx.moveTo(0, H - 4);
    ctx.lineTo(W, H - 4);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const p of pointers) drawCursor(ctx, p.x, p.y, ACCENT, false, now);
    if (!input.hands.length && input.cursor && input.usingPointer) drawCursor(ctx, input.cursor.x, input.cursor.y, ACCENT, false, now);

    this.fx.draw(ctx, dt, W, H);
    ctx.restore();
  }

  hud(): HudState {
    return {
      score: this.score,
      lives: this.lives,
      maxLives: MAX_LIVES,
      timeLeft: this.timeLeft,
      level: `Level ${this.q.level}`,
      extra: this.streak > 1 ? `🔥 ${this.streak}` : undefined,
      message: this.time < this.messageUntil ? this.message : undefined
    };
  }

  isOver() {
    return this.over;
  }

  result() {
    const acc = this.answered ? Math.round((this.correct / this.answered) * 100) : 0;
    return {
      title: this.lives > 0 ? "Time's Up!" : 'Out of Lives',
      subtitle: `${this.correct} correct · ${acc}% accuracy · best streak ${this.bestStreak}`,
      win: this.lives > 0 && this.correct >= 10
    };
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const MathCatch: React.FC<{ onExitToPortal?: () => void }> = ({ onExitToPortal }) => (
  <GestureGameShell
    gameId="mathcatch"
    title="Math Catch"
    tagline="Solve the sum and touch the right answer before it falls. Streaks score big!"
    icon="🧮"
    accent={ACCENT}
    maxHands={2}
    videoDim={0.65}
    onExitToPortal={onExitToPortal}
    createGame={() => new MathCatchGame()}
    controls={[
      { icon: '☝️', label: 'Rest fingertip on the answer' },
      { icon: '⭕', label: 'Hold until the ring fills' },
      { icon: '🔥', label: 'Fast + streaks = bonus points' },
      { icon: '👆', label: 'Or tap the answer' }
    ]}
  />
);

export default MathCatch;
