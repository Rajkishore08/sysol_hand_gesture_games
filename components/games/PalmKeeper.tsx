/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sysol Palm Keeper: shots fly out of the screen toward you; block them with
 * your palms (both hands count). Survive the 90-second shoot-out.
 */

import React from 'react';
import GestureGameShell, { FrameInput, GestureGame, HudState, Pt } from '../gesture/GestureGameShell';
import { Fx, rand } from '../gesture/fx';
import { sound } from '../../services/soundService';

const ACCENT = '#34d399';
const ROUND_SECONDS = 90;
const MAX_LIVES = 5;

interface Shot {
  sx: number; // start (far) point
  sy: number;
  tx: number; // arrival point on the "glass"
  ty: number;
  curve: number;
  t: number; // 0..1 progress
  dur: number;
  golden: boolean;
  spin: number;
  done: boolean;
}

class PalmKeeperGame implements GestureGame {
  W = 800;
  H = 600;
  fx = new Fx();
  shots: Shot[] = [];
  score = 0;
  lives = MAX_LIVES;
  time = 0;
  timeLeft = ROUND_SECONDS;
  nextShotAt = 1;
  saves = 0;
  faced = 0;
  combo = 0;
  bestCombo = 0;
  over = false;
  message = '';
  messageUntil = 0;
  gloves: Pt[] = [];

  reset(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.fx.clear();
    this.shots = [];
    this.score = this.saves = this.faced = this.combo = this.bestCombo = 0;
    this.lives = MAX_LIVES;
    this.time = 0;
    this.timeLeft = ROUND_SECONDS;
    this.nextShotAt = 1.2;
    this.over = false;
    this.say('Block every shot with your palms!', 2);
  }

  say(t: string, s: number) {
    this.message = t;
    this.messageUntil = this.time + s;
  }

  get difficulty() {
    return Math.min(1, this.time / ROUND_SECONDS);
  }

  /** Radius of the ball when it reaches you. */
  get ballR() {
    return Math.max(26, Math.min(this.W, this.H) * 0.065);
  }

  spawn() {
    const d = this.difficulty;
    const { W, H } = this;
    const margin = this.ballR * 1.5;
    this.shots.push({
      sx: W / 2 + rand(-W * 0.08, W * 0.08),
      sy: H * 0.32,
      tx: rand(margin, W - margin),
      ty: rand(H * 0.25, H - margin),
      curve: Math.random() < 0.25 + d * 0.35 ? rand(-1, 1) * W * 0.18 : 0,
      t: 0,
      dur: Math.max(0.9, 2.1 - d * 1.1) * rand(0.9, 1.1),
      golden: Math.random() < 0.12,
      spin: rand(-8, 8),
      done: false
    });
    this.faced++;
    sound.playLaunch('normal');
  }

  pos(s: Shot) {
    // ease-in so the ball rushes at you near the end
    const e = s.t * s.t;
    const bend = Math.sin(s.t * Math.PI) * s.curve;
    return { x: s.sx + (s.tx - s.sx) * e + bend, y: s.sy + (s.ty - s.sy) * e, r: 6 + (this.ballR - 6) * e };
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
        this.score += this.lives * 200;
      }
    }

    // Gloves: every visible palm, or the pointer.
    // Glove centre sits between the knuckles and the wrist, i.e. the middle of the palm.
    this.gloves = input.hands.map((h) => ({
      x: h.palm.x * 0.7 + h.landmarks[0].x * 0.3,
      y: h.palm.y * 0.7 + h.landmarks[0].y * 0.3
    }));
    const gloveR = input.hands.length ? Math.max(40, input.hands[0].handSize * 0.95) : 48;
    if (!input.hands.length && input.cursor && input.usingPointer) this.gloves.push(input.cursor);

    if (dt > 0 && !this.over) {
      if (this.time >= this.nextShotAt) {
        this.spawn();
        const d = this.difficulty;
        if (d > 0.45 && Math.random() < d * 0.35) this.spawn(); // double shots later on
        this.nextShotAt = this.time + Math.max(0.8, 2.0 - d * 1.2) * rand(0.85, 1.15);
      }
      for (const s of this.shots) {
        if (s.done) continue;
        s.t += dt / s.dur;
        const p = this.pos(s);
        // Can be blocked in the last 30% of the flight.
        if (s.t > 0.7) {
          const hit = this.gloves.some((g) => Math.hypot(g.x - p.x, g.y - p.y) < gloveR + p.r * 0.6);
          if (hit) {
            s.done = true;
            this.saves++;
            this.combo++;
            this.bestCombo = Math.max(this.bestCombo, this.combo);
            const mult = Math.min(4, 1 + Math.floor(this.combo / 4));
            const pts = (s.golden ? 250 : 100) * mult;
            this.score += pts;
            this.fx.burst(p.x, p.y, s.golden ? '#fde047' : '#6ee7b7', 30, 380);
            this.fx.text(p.x, p.y - p.r, mult > 1 ? `SAVE! +${pts} x${mult}` : `SAVE! +${pts}`, s.golden ? '#fde047' : '#a7f3d0', 24);
            sound.playShieldDeflect();
            if (this.combo % 5 === 0) {
              sound.playComboJingle(this.combo);
              this.say(`🧤 ${this.combo} saves in a row!`, 1.3);
            }
            continue;
          }
        }
        if (s.t >= 1) {
          s.done = true;
          this.lives--;
          this.combo = 0;
          this.fx.flash = 0.35;
          this.fx.shake = 20;
          this.fx.burst(p.x, p.y, '#f87171', 36, 420);
          this.fx.text(p.x, p.y, 'GOAL!', '#fca5a5', 34);
          sound.playBombExplosion();
          if (this.lives <= 0) this.over = true;
        }
      }
      this.shots = this.shots.filter((s) => !s.done);
    }

    // --- Draw
    ctx.save();
    this.fx.applyShake(ctx, dt);
    const horizon = H * 0.32;

    // Distant pitch + goal mouth
    const pitch = ctx.createLinearGradient(0, horizon, 0, H);
    pitch.addColorStop(0, 'rgba(16,185,129,0.05)');
    pitch.addColorStop(1, 'rgba(16,185,129,0.18)');
    ctx.fillStyle = pitch;
    ctx.fillRect(0, horizon, W, H - horizon);
    ctx.strokeStyle = 'rgba(167,243,208,0.18)';
    ctx.lineWidth = 1.5;
    for (let i = -6; i <= 6; i++) {
      ctx.beginPath();
      ctx.moveTo(W / 2 + i * W * 0.02, horizon);
      ctx.lineTo(W / 2 + i * W * 0.22, H);
      ctx.stroke();
    }
    // Striker spot
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.ellipse(W / 2, horizon + 4, 28, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    // Your goal frame (screen edge)
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(6, H);
    ctx.lineTo(6, 6);
    ctx.lineTo(W - 6, 6);
    ctx.lineTo(W - 6, H);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 34) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }

    // Shots: target marker + ball
    const sorted = [...this.shots].sort((a, b) => a.t - b.t);
    for (const s of sorted) {
      const p = this.pos(s);
      const warn = Math.min(1, s.t * 1.6);
      ctx.save();
      ctx.strokeStyle = s.golden ? `rgba(253,224,71,${0.25 + warn * 0.5})` : `rgba(248,113,113,${0.2 + warn * 0.5})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.arc(s.tx, s.ty, this.ballR * (1.5 - warn * 0.4), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(s.t * s.spin);
      ctx.shadowColor = s.golden ? '#fde047' : '#fff';
      ctx.shadowBlur = 18 * s.t;
      ctx.fillStyle = s.golden ? '#facc15' : '#f8fafc';
      ctx.beginPath();
      ctx.arc(0, 0, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = s.golden ? '#a16207' : '#1e293b';
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * p.r * 0.55, Math.sin(a) * p.r * 0.55, p.r * 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(0, 0, p.r * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Gloves
    for (const g of this.gloves) {
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 4;
      ctx.shadowColor = ACCENT;
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(g.x, g.y, gloveR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(52,211,153,0.12)';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.font = `${gloveR * 1.1}px system-ui`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🧤', g.x, g.y + 2);
      ctx.restore();
    }

    this.fx.draw(ctx, dt, W, H);
    ctx.restore();
  }

  hud(): HudState {
    return {
      score: this.score,
      lives: this.lives,
      maxLives: MAX_LIVES,
      timeLeft: this.timeLeft,
      extra: `🧤 ${this.saves} saves`,
      message: this.time < this.messageUntil ? this.message : undefined
    };
  }

  isOver() {
    return this.over;
  }

  /** Keepers hold open palms all the time, so palm-exit only works on the results screen. */
  allowPalmExit() {
    return false;
  }

  result() {
    const pct = this.faced ? Math.round((this.saves / this.faced) * 100) : 0;
    const survived = this.lives > 0;
    return {
      title: survived ? 'Clean Sheet Hero!' : 'Too Many Goals',
      subtitle: `${this.saves} saves from ${this.faced} shots (${pct}%) · best streak ${this.bestCombo}`,
      win: survived
    };
  }
}

const PalmKeeper: React.FC<{ onExitToPortal?: () => void }> = ({ onExitToPortal }) => (
  <GestureGameShell
    gameId="palmkeeper"
    title="Palm Keeper"
    tagline="You're the goalkeeper! Block every shot with your palms for 90 seconds."
    icon="🧤"
    accent={ACCENT}
    maxHands={2}
    videoDim={0.5}
    onExitToPortal={onExitToPortal}
    createGame={() => new PalmKeeperGame()}
    controls={[
      { icon: '🖐️', label: 'Palms are your gloves' },
      { icon: '🎯', label: 'Red ring = where it lands' },
      { icon: '🙌', label: 'Use both hands' },
      { icon: '⭐', label: 'Gold balls = 250 pts' }
    ]}
  />
);

export default PalmKeeper;
