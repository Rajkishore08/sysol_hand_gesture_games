/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sysol Signal Recall: watch a sequence of hand signs, then repeat it.
 * Each round adds one more sign. Two mistakes and the run ends.
 */

import React from 'react';
import GestureGameShell, { FrameInput, GestureGame, HudState } from '../gesture/GestureGameShell';
import { Fx } from '../gesture/fx';
import { GestureType } from '../../types';
import { sound } from '../../services/soundService';

type Sign = 'fist' | 'open_palm' | 'peace' | 'pointing' | 'thumbs_up';
type Phase = 'show' | 'input' | 'success' | 'fail';

const ACCENT = '#c084fc';
const MAX_LIVES = 2;
const SIGNS: Sign[] = ['fist', 'open_palm', 'peace', 'pointing', 'thumbs_up'];
const EMOJI: Record<Sign, string> = { fist: '✊', open_palm: '🖐️', peace: '✌️', pointing: '☝️', thumbs_up: '👍' };
const LABEL: Record<Sign, string> = { fist: 'FIST', open_palm: 'PALM', peace: 'PEACE', pointing: 'POINT', thumbs_up: 'THUMB' };
const COLOR: Record<Sign, string> = { fist: '#f97316', open_palm: '#22d3ee', peace: '#a3e635', pointing: '#f472b6', thumbs_up: '#facc15' };
const HOLD = 0.35; // seconds a sign must be held to register
const STEP_TIMEOUT = 7;

class SignalRecallGame implements GestureGame {
  W = 800;
  H = 600;
  fx = new Fx();
  seq: Sign[] = [];
  phase: Phase = 'show';
  phaseAt = 0;
  time = 0;
  step = 0;
  score = 0;
  lives = MAX_LIVES;
  over = false;
  holdSign: Sign | null = null;
  holdTime = 0;
  needRelease = false;
  lastShown = -1;
  flashSign: Sign | null = null;
  flashUntil = 0;
  best = 0;

  get showStep() {
    return Math.max(0.55, 0.95 - this.seq.length * 0.04);
  }

  reset(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.fx.clear();
    this.seq = [];
    this.score = 0;
    this.lives = MAX_LIVES;
    this.over = false;
    this.time = 0;
    this.best = 0;
    this.extend();
    this.extend();
    this.startShow();
  }

  extend() {
    let s: Sign;
    do {
      s = SIGNS[Math.floor(Math.random() * SIGNS.length)];
    } while (this.seq.length && s === this.seq[this.seq.length - 1] && Math.random() < 0.7);
    this.seq.push(s);
  }

  setPhase(p: Phase) {
    this.phase = p;
    this.phaseAt = this.time;
  }

  startShow() {
    this.setPhase('show');
    this.lastShown = -1;
    this.step = 0;
  }

  register(sign: Sign) {
    this.flashSign = sign;
    this.flashUntil = this.time + 0.35;
    if (sign === this.seq[this.step]) {
      sound.playPop(1 + (this.step % 6));
      this.fx.burst(this.slotX(this.step), this.H * 0.62, COLOR[sign], 14, 200);
      this.step++;
      this.phaseAt = this.time; // reset step timeout
      if (this.step >= this.seq.length) {
        const pts = this.seq.length * 50;
        this.score += pts;
        this.best = Math.max(this.best, this.seq.length);
        this.fx.text(this.W / 2, this.H * 0.45, `Sequence of ${this.seq.length}! +${pts}`, '#e9d5ff', 28);
        sound.playComboJingle(this.seq.length);
        this.setPhase('success');
      }
    } else {
      this.miss();
    }
  }

  miss() {
    this.lives--;
    this.fx.shake = 12;
    sound.playStrike();
    if (this.lives <= 0) {
      this.over = true;
    }
    this.setPhase('fail');
  }

  slotX(i: number) {
    const n = this.seq.length;
    const gap = Math.min(80, (this.W * 0.9) / n);
    return this.W / 2 + (i - (n - 1) / 2) * gap;
  }

  buttons() {
    const size = Math.min(78, this.W / 7);
    const gap = 12;
    const total = SIGNS.length * size + (SIGNS.length - 1) * gap;
    const x0 = (this.W - total) / 2;
    return SIGNS.map((s, i) => ({ sign: s, x: x0 + i * (size + gap), y: this.H - size - 24, w: size, h: size }));
  }

  update(ctx: CanvasRenderingContext2D, W: number, H: number, dt: number, now: number, input: FrameInput) {
    this.W = W;
    this.H = H;
    this.time += dt;
    const since = this.time - this.phaseAt;
    const g: GestureType | undefined = input.primary?.gesture;
    const live: Sign | null = g && (SIGNS as string[]).includes(g) ? (g as Sign) : null;

    if (dt > 0 && !this.over) {
      if (this.phase === 'show') {
        const idx = Math.floor(since / this.showStep);
        if (idx !== this.lastShown && idx < this.seq.length) {
          this.lastShown = idx;
          sound.playGestureActivate(this.seq[idx]);
        }
        if (idx >= this.seq.length) {
          this.setPhase('input');
          this.step = 0;
          this.needRelease = live !== null;
          this.holdSign = null;
          this.holdTime = 0;
        }
      } else if (this.phase === 'input') {
        // Gesture input: hold a sign; after it registers you must change pose before the next one.
        if (this.needRelease) {
          if (live !== this.holdSign) this.needRelease = false;
        } else if (live) {
          if (live === this.holdSign) this.holdTime += dt;
          else {
            this.holdSign = live;
            this.holdTime = 0;
          }
          if (this.holdTime >= HOLD) {
            this.needRelease = true;
            this.register(live);
          }
        } else {
          this.holdSign = null;
          this.holdTime = 0;
        }
        // Tap input
        if (input.tap && this.phase === 'input') {
          for (const b of this.buttons()) {
            if (input.tap.x >= b.x && input.tap.x <= b.x + b.w && input.tap.y >= b.y && input.tap.y <= b.y + b.h) {
              this.register(b.sign);
              break;
            }
          }
        }
        if (this.phase === 'input' && this.time - this.phaseAt > STEP_TIMEOUT) this.miss();
      } else if (this.phase === 'success' && since > 1.2) {
        this.extend();
        this.startShow();
      } else if (this.phase === 'fail' && since > 1.6) {
        this.startShow(); // replay the same sequence
      }
    }

    // --- Draw
    ctx.save();
    this.fx.applyShake(ctx, dt);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const big = Math.min(W, H);

    // Title line
    ctx.font = `900 ${big * 0.05}px Roboto, system-ui`;
    const headline =
      this.phase === 'show' ? 'WATCH…' : this.phase === 'input' ? 'YOUR TURN' : this.phase === 'success' ? 'PERFECT!' : this.over ? 'GAME OVER' : 'OOPS! WATCH AGAIN';
    ctx.fillStyle = this.phase === 'input' ? ACCENT : this.phase === 'fail' ? '#f87171' : this.phase === 'success' ? '#86efac' : '#fff';
    ctx.fillText(headline, W / 2, H * 0.2);

    // Big centre sign
    let centre: Sign | null = null;
    if (this.phase === 'show') {
      const idx = Math.floor((this.time - this.phaseAt) / this.showStep);
      const local = ((this.time - this.phaseAt) % this.showStep) / this.showStep;
      if (idx < this.seq.length && local < 0.8) centre = this.seq[idx];
    } else if (this.phase === 'input' && this.time < this.flashUntil) {
      centre = this.flashSign;
    } else if (this.phase === 'input' && live) {
      centre = live;
    }
    if (centre) {
      ctx.save();
      ctx.translate(W / 2, H * 0.4);
      ctx.fillStyle = COLOR[centre] + '33';
      ctx.beginPath();
      ctx.arc(0, 0, big * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `${big * 0.16}px system-ui`;
      ctx.fillStyle = '#fff';
      ctx.fillText(EMOJI[centre], 0, 4);
      if (this.phase === 'input' && this.holdSign && !this.needRelease) {
        ctx.strokeStyle = COLOR[this.holdSign];
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, big * 0.14, -Math.PI / 2, -Math.PI / 2 + Math.min(1, this.holdTime / HOLD) * Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Sequence slots
    for (let i = 0; i < this.seq.length; i++) {
      const x = this.slotX(i);
      const y = H * 0.62;
      const r = Math.min(30, ((W * 0.9) / this.seq.length) * 0.4);
      const done = (this.phase === 'input' || this.phase === 'success') && i < this.step;
      const revealed = done || this.phase === 'success' || (this.phase === 'fail');
      const shownNow = this.phase === 'show' && i <= this.lastShown;
      ctx.fillStyle = done ? COLOR[this.seq[i]] + '55' : 'rgba(255,255,255,0.06)';
      ctx.strokeStyle = this.phase === 'input' && i === this.step ? ACCENT : 'rgba(255,255,255,0.18)';
      ctx.lineWidth = this.phase === 'input' && i === this.step ? 3 : 1.5;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (revealed || shownNow) {
        ctx.font = `${r * 1.05}px system-ui`;
        ctx.fillStyle = '#fff';
        ctx.fillText(EMOJI[this.seq[i]], x, y + 2);
      } else {
        ctx.font = `700 ${r * 0.6}px Roboto, system-ui`;
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillText(String(i + 1), x, y + 1);
      }
    }

    // Step timer bar
    if (this.phase === 'input') {
      const pct = Math.max(0, 1 - (this.time - this.phaseAt) / STEP_TIMEOUT);
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fillRect(W * 0.3, H * 0.7, W * 0.4, 5);
      ctx.fillStyle = pct < 0.3 ? '#f87171' : ACCENT;
      ctx.fillRect(W * 0.3, H * 0.7, W * 0.4 * pct, 5);
    }

    // Sign buttons (reference + tap input)
    for (const b of this.buttons()) {
      const active = live === b.sign && this.phase === 'input';
      ctx.save();
      ctx.fillStyle = active ? COLOR[b.sign] + '40' : 'rgba(11,15,24,0.75)';
      ctx.strokeStyle = active ? COLOR[b.sign] : 'rgba(255,255,255,0.15)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect?.(b.x, b.y, b.w, b.h, 16);
      if (!ctx.roundRect) ctx.rect(b.x, b.y, b.w, b.h);
      ctx.fill();
      ctx.stroke();
      ctx.font = `${b.w * 0.45}px system-ui`;
      ctx.fillStyle = '#fff';
      ctx.fillText(EMOJI[b.sign], b.x + b.w / 2, b.y + b.h / 2 - 7);
      ctx.font = `700 ${Math.max(9, b.w * 0.13)}px Roboto, system-ui`;
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillText(LABEL[b.sign], b.x + b.w / 2, b.y + b.h - 11);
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
      level: `Length ${this.seq.length}`
    };
  }

  isOver() {
    return this.over && this.time - this.phaseAt > 1.2;
  }

  /** Open palm is one of the signs, so exiting by palm only works on the results screen. */
  allowPalmExit() {
    return false;
  }

  result() {
    return {
      title: this.best >= 7 ? 'Memory Master!' : 'Signal Lost',
      subtitle: `Longest sequence remembered: ${this.best}`,
      win: this.best >= 7
    };
  }
}

const SignalRecall: React.FC<{ onExitToPortal?: () => void }> = ({ onExitToPortal }) => (
  <GestureGameShell
    gameId="signalrecall"
    title="Signal Recall"
    tagline="Watch the hand signs, then repeat them in order. Each round adds one more!"
    icon="🧠"
    accent={ACCENT}
    videoDim={0.6}
    onExitToPortal={onExitToPortal}
    createGame={() => new SignalRecallGame()}
    controls={[
      { icon: '👀', label: 'Watch the sequence' },
      { icon: '✊', label: 'Hold each sign until it registers' },
      { icon: '🔄', label: 'Change pose between signs' },
      { icon: '👆', label: 'Or tap the sign buttons' }
    ]}
  />
);

export default SignalRecall;
