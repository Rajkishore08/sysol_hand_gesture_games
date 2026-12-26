/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sysol Sky Pop: pop rising balloons with your fingertips (both hands count).
 * Gold = bonus, ❄ = freeze, ⏱ = extra time, ✖ spiked balloons cost a life.
 */

import React from 'react';
import GestureGameShell, { FrameInput, GestureGame, HudState, Pt } from '../gesture/GestureGameShell';
import { Fx, drawCursor, rand } from '../gesture/fx';
import { sound } from '../../services/soundService';

type BalloonKind = 'normal' | 'gold' | 'spike' | 'ice' | 'clock';

interface Balloon {
  kind: BalloonKind;
  x: number;
  baseX: number;
  y: number;
  r: number;
  vy: number;
  sway: number;
  phase: number;
  color: string;
}

const ACCENT = '#f472b6';
const ROUND_SECONDS = 60;
const MAX_LIVES = 3;
const COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6'];

class SkyPopGame implements GestureGame {
  W = 800;
  H = 600;
  balloons: Balloon[] = [];
  fx = new Fx();
  score = 0;
  lives = MAX_LIVES;
  timeLeft = ROUND_SECONDS;
  elapsed = 0;
  spawnIn = 0;
  freezeUntil = 0;
  combo = 0;
  lastPopAt = -10;
  bestCombo = 0;
  popped = 0;
  over = false;
  message = '';
  messageUntil = 0;
  trails: Pt[][] = [[], []];

  reset(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.balloons = [];
    this.fx.clear();
    this.score = 0;
    this.lives = MAX_LIVES;
    this.timeLeft = ROUND_SECONDS;
    this.elapsed = 0;
    this.spawnIn = 0.3;
    this.freezeUntil = 0;
    this.combo = 0;
    this.lastPopAt = -10;
    this.bestCombo = 0;
    this.popped = 0;
    this.over = false;
    this.trails = [[], []];
    this.say('Pop them all! Avoid ✖ spikes', 2.2);
  }

  say(text: string, seconds: number) {
    this.message = text;
    this.messageUntil = this.elapsed + seconds;
  }

  spawn() {
    const roll = Math.random();
    const progress = this.elapsed / ROUND_SECONDS;
    let kind: BalloonKind = 'normal';
    if (roll < 0.1 + progress * 0.08) kind = 'spike';
    else if (roll < 0.17 + progress * 0.08) kind = 'gold';
    else if (roll < 0.2 + progress * 0.08) kind = 'ice';
    else if (roll < 0.225 + progress * 0.08) kind = 'clock';
    const scale = Math.min(this.W, this.H) / 700;
    const r = (kind === 'gold' ? 26 : rand(32, 44)) * Math.max(0.75, scale);
    const x = rand(r + 10, this.W - r - 10);
    this.balloons.push({
      kind,
      x,
      baseX: x,
      y: this.H + r + 30,
      r,
      vy: (kind === 'gold' ? rand(190, 240) : rand(90, 150)) * (1 + progress * 0.9) * Math.max(0.8, this.H / 750),
      sway: rand(12, 34),
      phase: rand(0, Math.PI * 2),
      color: kind === 'gold' ? '#facc15' : kind === 'spike' ? '#1f2937' : kind === 'ice' ? '#7dd3fc' : kind === 'clock' ? '#34d399' : COLORS[Math.floor(Math.random() * COLORS.length)]
    });
  }

  pop(b: Balloon, idx: number) {
    this.balloons.splice(idx, 1);
    if (b.kind === 'spike') {
      this.lives--;
      this.combo = 0;
      this.fx.shake = 18;
      this.fx.flash = 0.3;
      this.fx.burst(b.x, b.y, '#f87171', 26, 300);
      this.fx.text(b.x, b.y, 'OUCH!', '#f87171', 26);
      sound.playStrike();
      if (this.lives <= 0) this.over = true;
      return;
    }
    const sinceLast = this.elapsed - this.lastPopAt;
    this.combo = sinceLast < 0.7 ? this.combo + 1 : 1;
    this.lastPopAt = this.elapsed;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.popped++;
    const mult = Math.min(5, 1 + Math.floor(this.combo / 3));
    let pts = 10;
    if (b.kind === 'gold') pts = 50;
    if (b.kind === 'ice') {
      this.freezeUntil = this.elapsed + 3;
      this.say('❄ Freeze! 3 seconds', 1.5);
      sound.playSlowMo();
    }
    if (b.kind === 'clock') {
      this.timeLeft += 5;
      this.fx.text(b.x, b.y - 30, '+5s', '#6ee7b7', 24);
      sound.playFrenzy();
    }
    pts *= mult;
    this.score += pts;
    this.fx.burst(b.x, b.y, b.color, 22, 280, 300);
    this.fx.text(b.x, b.y, mult > 1 ? `+${pts} x${mult}` : `+${pts}`, b.kind === 'gold' ? '#fde047' : '#fff', mult > 1 ? 24 : 20);
    sound.playPop(Math.min(6, this.combo));
    if (this.combo > 0 && this.combo % 5 === 0) {
      sound.playComboJingle(this.combo);
      this.say(`🔥 ${this.combo} combo!`, 1.2);
    }
  }

  update(ctx: CanvasRenderingContext2D, W: number, H: number, dt: number, now: number, input: FrameInput) {
    this.W = W;
    this.H = H;
    this.elapsed += dt;
    if (dt > 0) {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.over = true;
      }
    }
    const frozen = this.elapsed < this.freezeUntil;

    // Spawning
    this.spawnIn -= dt;
    if (this.spawnIn <= 0 && dt > 0) {
      this.spawn();
      const progress = this.elapsed / ROUND_SECONDS;
      this.spawnIn = rand(0.35, 0.75) * (1 - progress * 0.5);
      if (Math.random() < 0.15 + progress * 0.25) this.spawn();
    }

    // Poppers: every visible index fingertip, or the pointer.
    const poppers: Pt[] = input.hands.map((h) => h.index);
    if (!input.hands.length && input.cursor && (input.action || !matchMediaCoarse())) poppers.push(input.cursor);

    // Move + collide
    for (let i = this.balloons.length - 1; i >= 0; i--) {
      const b = this.balloons[i];
      const speed = frozen ? 0.15 : 1;
      b.y -= b.vy * dt * speed;
      b.phase += dt * 1.6 * speed;
      b.x = b.baseX + Math.sin(b.phase) * b.sway;
      if (b.y < -b.r * 3) {
        this.balloons.splice(i, 1);
        continue;
      }
      if (dt > 0 && !this.over) {
        for (const p of poppers) {
          const dx = p.x - b.x;
          const dy = p.y - b.y;
          if ((dx * dx) / (b.r * b.r) + (dy * dy) / (b.r * 1.15 * b.r * 1.15) < 1) {
            this.pop(b, i);
            break;
          }
        }
      }
    }

    // --- Draw
    ctx.save();
    this.fx.applyShake(ctx, dt);

    // soft sky gradient tint over the video
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, frozen ? 'rgba(125,211,252,0.18)' : 'rgba(99,102,241,0.12)');
    sky.addColorStop(1, 'rgba(236,72,153,0.08)');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    for (const b of this.balloons) this.drawBalloon(ctx, b);

    // fingertip trails
    input.hands.forEach((h, i) => {
      const tr = this.trails[i] || (this.trails[i] = []);
      tr.push({ ...h.index });
      if (tr.length > 10) tr.shift();
    });
    for (let i = input.hands.length; i < this.trails.length; i++) this.trails[i] = [];
    ctx.save();
    ctx.lineCap = 'round';
    for (const tr of this.trails) {
      for (let k = 1; k < tr.length; k++) {
        ctx.strokeStyle = `rgba(244,114,182,${k / tr.length})`;
        ctx.lineWidth = (k / tr.length) * 10;
        ctx.beginPath();
        ctx.moveTo(tr[k - 1].x, tr[k - 1].y);
        ctx.lineTo(tr[k].x, tr[k].y);
        ctx.stroke();
      }
    }
    ctx.restore();
    for (const p of poppers) drawCursor(ctx, p.x, p.y, ACCENT, false, now);

    this.fx.draw(ctx, dt, W, H);
    ctx.restore();

    if (frozen) {
      ctx.save();
      ctx.strokeStyle = 'rgba(186,230,253,0.6)';
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, W - 10, H - 10);
      ctx.restore();
    }
  }

  drawBalloon(ctx: CanvasRenderingContext2D, b: Balloon) {
    const { x, y, r } = b;
    ctx.save();
    // string
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y + r * 1.15);
    ctx.quadraticCurveTo(x + Math.sin(b.phase * 2) * 10, y + r * 1.8, x, y + r * 2.5);
    ctx.stroke();
    // body
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.1, x, y, r * 1.2);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.18, b.color);
    g.addColorStop(1, shade(b.color, -0.45));
    ctx.fillStyle = g;
    if (b.kind === 'gold') {
      ctx.shadowColor = '#fde047';
      ctx.shadowBlur = 24;
    }
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    // knot
    ctx.fillStyle = shade(b.color, -0.3);
    ctx.beginPath();
    ctx.moveTo(x - 6, y + r * 1.22);
    ctx.lineTo(x + 6, y + r * 1.22);
    ctx.lineTo(x, y + r * 1.1);
    ctx.fill();
    // spikes
    if (b.kind === 'spike') {
      ctx.fillStyle = '#ef4444';
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a - 0.12) * r * 0.95, y + Math.sin(a - 0.12) * r * 1.1);
        ctx.lineTo(x + Math.cos(a) * r * 1.3, y + Math.sin(a) * r * 1.45);
        ctx.lineTo(x + Math.cos(a + 0.12) * r * 0.95, y + Math.sin(a + 0.12) * r * 1.1);
        ctx.fill();
      }
    }
    // icon
    const icon = b.kind === 'spike' ? '✖' : b.kind === 'ice' ? '❄' : b.kind === 'clock' ? '⏱' : b.kind === 'gold' ? '★' : '';
    if (icon) {
      ctx.fillStyle = b.kind === 'spike' ? '#f87171' : '#fff';
      ctx.font = `900 ${r * 0.9}px system-ui`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(icon, x, y + 2);
    }
    ctx.restore();
  }

  hud(): HudState {
    return {
      score: this.score,
      lives: this.lives,
      maxLives: MAX_LIVES,
      timeLeft: this.timeLeft,
      extra: this.combo > 1 ? `Combo x${this.combo}` : undefined,
      message: this.elapsed < this.messageUntil ? this.message : undefined
    };
  }

  isOver() {
    return this.over;
  }

  /** Open hands are normal while popping, so palm-exit only works on the results screen. */
  allowPalmExit() {
    return false;
  }

  result() {
    const survived = this.lives > 0;
    return {
      title: survived ? "Time's Up!" : 'Popped Out',
      subtitle: `${this.popped} balloons popped · best combo x${this.bestCombo}`,
      win: survived
    };
  }
}

function matchMediaCoarse() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
}

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + (amt < 0 ? c * amt : (255 - c) * amt))));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `rgb(${r},${g},${b})`;
}

const SkyPop: React.FC<{ onExitToPortal?: () => void }> = ({ onExitToPortal }) => (
  <GestureGameShell
    gameId="skypop"
    title="Sky Pop"
    accent={ACCENT}
    tagline="Pop as many balloons as you can in 60 seconds. Use both hands!"
    icon="🎈"
    maxHands={2}
    videoDim={0.55}
    onExitToPortal={onExitToPortal}
    createGame={() => new SkyPopGame()}
    controls={[
      { icon: '☝️', label: 'Touch balloons with fingertips' },
      { icon: '🙌', label: 'Both hands count' },
      { icon: '★', label: 'Gold = 50 pts · ⏱ = +5s' },
      { icon: '✖', label: 'Spiked = lose a life' }
    ]}
  />
);

export default SkyPop;
