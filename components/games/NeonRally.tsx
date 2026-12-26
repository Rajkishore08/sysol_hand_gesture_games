/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sysol Neon Rally: a paddle duel against the Sysol AI.
 * Your hand moves the paddle; pinch as the ball arrives for a power smash.
 * Landscape screens play left↔right, portrait screens play bottom↔top.
 */

import React from 'react';
import GestureGameShell, { FrameInput, GestureGame, HudState } from '../gesture/GestureGameShell';
import { Fx, clamp, rand } from '../gesture/fx';
import { sound } from '../../services/soundService';

const ACCENT = '#a3e635';
const CPU_COLOR = '#f472b6';
const WIN_POINTS = 5;

class NeonRallyGame implements GestureGame {
  W = 800;
  H = 600;
  horizontal = true;
  // Field coordinates: d = depth (player → cpu), a = along the paddle.
  L = 800;
  S = 600;
  ball = { d: 0, a: 0, vd: 0, va: 0, smash: false };
  trail: { d: number; a: number; smash: boolean }[] = [];
  player = { a: 300, prevA: 300, vel: 0 };
  cpu = { a: 300, prevA: 300, vel: 0 };
  players: 1 | 2 = 1;
  /** Two-player: is the far player pinching? */
  farSmash = false;
  playerPts = 0;
  cpuPts = 0;
  score = 0;
  rally = 0;
  bestRally = 0;
  serveAt = 0;
  serveDir = 1;
  time = 0;
  over = false;
  fx = new Fx();
  message = '';
  messageUntil = 0;

  get paddleLen() { return Math.max(70, this.S * 0.2); }
  get margin() { return Math.max(28, this.L * 0.05); }
  get ballR() { return Math.max(8, Math.min(this.W, this.H) * 0.014); }
  get baseSpeed() { return this.L * 0.55; }

  safeTop = 0;
  inset = 0;

  layout(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.horizontal = W >= H * 0.9;
    // Upright screens: keep the AI's end of the court below the score panel.
    this.inset = this.horizontal ? 0 : this.safeTop;
    this.L = this.horizontal ? W : H - this.inset;
    this.S = this.horizontal ? H : W;
  }

  /** Field → screen. In portrait the player is at the bottom. */
  toScreen(d: number, a: number) {
    return this.horizontal ? { x: d, y: a } : { x: a, y: this.H - d };
  }

  reset(W: number, H: number) {
    this.layout(W, H);
    this.playerPts = this.cpuPts = this.score = this.rally = this.bestRally = 0;
    this.player = { a: this.S / 2, prevA: this.S / 2, vel: 0 };
    this.cpu = { a: this.S / 2, prevA: this.S / 2, vel: 0 };
    this.farSmash = false;
    this.over = false;
    this.fx.clear();
    this.time = 0;
    this.serveDir = 1;
    this.prepareServe(1.4);
    this.say(`First to ${WIN_POINTS} wins`, 2);
  }

  say(text: string, seconds: number) {
    this.message = text;
    this.messageUntil = this.time + seconds;
  }

  prepareServe(delay: number) {
    this.ball = { d: this.L / 2, a: this.S / 2, vd: 0, va: 0, smash: false };
    this.trail = [];
    this.serveAt = this.time + delay;
    this.rally = 0;
  }

  serve() {
    const angle = rand(-0.45, 0.45);
    const sp = this.baseSpeed;
    this.ball.vd = Math.cos(angle) * sp * this.serveDir;
    this.ball.va = Math.sin(angle) * sp;
    sound.playLaunch('normal');
  }

  pointTo(player: boolean) {
    const pos = this.toScreen(this.ball.d, this.ball.a);
    this.fx.burst(pos.x, pos.y, player ? ACCENT : CPU_COLOR, 40, 420);
    this.fx.shake = 14;
    if (player) {
      this.playerPts++;
      this.score += 100 + this.rally * 5;
      this.say(`${this.players === 2 ? 'Player 1 scores' : 'Point!'} ${this.playerPts} – ${this.cpuPts}`, 1.4);
      sound.playComboJingle(this.playerPts + 2);
      this.serveDir = -1;
    } else {
      this.cpuPts++;
      this.say(`${this.players === 2 ? 'Player 2' : 'CPU'} scores ${this.playerPts} – ${this.cpuPts}`, 1.4);
      if (this.players === 2) sound.playComboJingle(this.cpuPts + 2);
      else sound.playStrike();
      this.serveDir = 1;
    }
    if (this.playerPts >= WIN_POINTS || this.cpuPts >= WIN_POINTS) {
      this.over = true;
      if (this.playerPts > this.cpuPts) this.score += 500;
      return;
    }
    this.prepareServe(1.2);
  }

  update(ctx: CanvasRenderingContext2D, W: number, H: number, dt: number, now: number, input: FrameInput) {
    if (W !== this.W || H !== this.H || (!this.horizontal && Math.abs(this.safeTop - this.inset) > 8)) {
      const oldS = this.S;
      const oldL = this.L;
      this.layout(W, H);
      this.ball.d *= this.L / oldL;
      this.ball.a *= this.S / oldS;
    }
    this.time += dt;
    const half = this.paddleLen / 2;
    const r = this.ballR;

    // --- Player paddle
    // Two players: each hand belongs to the half of the screen it is in.
    const near = (h: { palm: { x: number; y: number } }) =>
      this.horizontal ? h.palm.x < this.W / 2 : h.palm.y > this.inset + (this.H - this.inset) / 2;
    const mine = this.players === 2 ? input.hands.find(near) : undefined;
    const theirs = this.players === 2 ? input.hands.find((h) => !near(h)) : undefined;
    const cursor = this.players === 2 && input.hands.length ? mine?.index : input.cursor;
    if (cursor) {
      const target = this.horizontal ? cursor.y : cursor.x;
      this.player.a += (target - this.player.a) * Math.min(1, dt * 20);
    }
    this.player.a = clamp(this.player.a, half, this.S - half);
    this.player.vel = dt > 0 ? (this.player.a - this.player.prevA) / dt : 0;
    this.player.prevA = this.player.a;
    const smashing = this.players === 2 && input.hands.length ? !!mine?.pinching : input.action;

    // --- CPU paddle: tracks a slightly wrong prediction, gets sharper as it falls behind.
    const skill = 0.55 + Math.min(0.35, (this.playerPts - this.cpuPts) * 0.06 + this.playerPts * 0.03);
    const cpuSpeed = this.S * (0.75 + skill * 0.9);
    let cpuTarget = this.S / 2;
    if (this.ball.vd > 0) {
      const tHit = (this.L - this.margin - this.ball.d) / this.ball.vd;
      let pa = this.ball.a + this.ball.va * tHit;
      const span = this.S;
      pa = ((pa % (2 * span)) + 2 * span) % (2 * span);
      if (pa > span) pa = 2 * span - pa;
      cpuTarget = pa + Math.sin(this.time * 1.7) * half * (1.1 - skill);
    }
    if (this.players === 2) {
      if (theirs) this.cpu.a += ((this.horizontal ? theirs.index.y : theirs.index.x) - this.cpu.a) * Math.min(1, dt * 20);
      this.farSmash = !!theirs?.pinching;
    } else {
      const diff = cpuTarget - this.cpu.a;
      this.cpu.a += clamp(diff, -cpuSpeed * dt, cpuSpeed * dt);
    }
    this.cpu.a = clamp(this.cpu.a, half, this.S - half);
    this.cpu.vel = dt > 0 && this.players === 2 ? (this.cpu.a - this.cpu.prevA) / dt : 0;
    this.cpu.prevA = this.cpu.a;

    // --- Ball
    if (dt > 0 && !this.over) {
      if (this.ball.vd === 0 && this.time >= this.serveAt) this.serve();
      const steps = 3;
      for (let s = 0; s < steps; s++) {
        const h = dt / steps;
        this.ball.d += this.ball.vd * h;
        this.ball.a += this.ball.va * h;
        if (this.ball.a < r) { this.ball.a = r; this.ball.va = Math.abs(this.ball.va); sound.playBounce(); }
        if (this.ball.a > this.S - r) { this.ball.a = this.S - r; this.ball.va = -Math.abs(this.ball.va); sound.playBounce(); }

        // player paddle
        const pd = this.margin;
        if (this.ball.vd < 0 && this.ball.d - r <= pd + 7 && this.ball.d > pd - 14) {
          const off = (this.ball.a - this.player.a) / half;
          if (Math.abs(off) <= 1.15) {
            this.ball.d = pd + 7 + r;
            this.hit(off, this.player.vel, smashing, 1);
          }
        }
        // cpu paddle
        const cd = this.L - this.margin;
        if (this.ball.vd > 0 && this.ball.d + r >= cd - 7 && this.ball.d < cd + 14) {
          const off = (this.ball.a - this.cpu.a) / half;
          if (Math.abs(off) <= 1.1) {
            this.ball.d = cd - 7 - r;
            this.hit(off, this.cpu.vel, this.farSmash, -1);
          }
        }
        if (this.ball.d < -r * 2) { this.pointTo(false); break; }
        if (this.ball.d > this.L + r * 2) { this.pointTo(true); break; }
      }
      this.trail.push({ d: this.ball.d, a: this.ball.a, smash: this.ball.smash });
      if (this.trail.length > 14) this.trail.shift();
    }

    // --- Draw
    ctx.save();
    this.fx.applyShake(ctx, dt);

    // court
    ctx.save();
    ctx.strokeStyle = 'rgba(163,230,53,0.25)';
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 14]);
    const m1 = this.toScreen(this.L / 2, 0);
    const m2 = this.toScreen(this.L / 2, this.S);
    ctx.beginPath();
    ctx.moveTo(m1.x, m1.y);
    ctx.lineTo(m2.x, m2.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.strokeRect(4, 4, W - 8, H - 8);
    ctx.restore();

    // big score digits
    ctx.save();
    ctx.font = `900 ${Math.min(W, H) * 0.16}px Roboto, system-ui`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ps = this.toScreen(this.L * 0.28, this.S / 2);
    const cs = this.toScreen(this.L * 0.72, this.S / 2);
    ctx.fillStyle = 'rgba(163,230,53,0.16)';
    ctx.fillText(String(this.playerPts), ps.x, ps.y);
    ctx.fillStyle = 'rgba(244,114,182,0.16)';
    ctx.fillText(String(this.cpuPts), cs.x, cs.y);
    ctx.font = '700 12px Roboto, system-ui';
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillText(this.players === 2 ? 'PLAYER 1' : 'YOU', ps.x, ps.y + Math.min(W, H) * 0.11);
    ctx.fillText(this.players === 2 ? 'PLAYER 2' : 'SYSOL AI', cs.x, cs.y + Math.min(W, H) * 0.11);
    ctx.restore();

    // paddles
    this.drawPaddle(ctx, this.margin, this.player.a, ACCENT, smashing);
    this.drawPaddle(ctx, this.L - this.margin, this.cpu.a, CPU_COLOR, this.farSmash);

    // trail + ball
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    this.trail.forEach((p, i) => {
      const s = this.toScreen(p.d, p.a);
      ctx.fillStyle = p.smash ? `rgba(251,146,60,${(i / this.trail.length) * 0.6})` : `rgba(236,252,203,${(i / this.trail.length) * 0.4})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r * (i / this.trail.length), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
    const bs = this.toScreen(this.ball.d, this.ball.a);
    ctx.save();
    ctx.shadowColor = this.ball.smash ? '#fb923c' : '#ecfccb';
    ctx.shadowBlur = 22;
    ctx.fillStyle = this.ball.smash ? '#fdba74' : '#f7fee7';
    ctx.beginPath();
    ctx.arc(bs.x, bs.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // serve countdown
    if (this.ball.vd === 0 && !this.over) {
      const left = Math.max(0, this.serveAt - this.time);
      ctx.save();
      ctx.font = '900 28px Roboto, system-ui';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillText(left > 0 ? String(Math.ceil(left)) : '', bs.x, bs.y - 30);
      ctx.restore();
    }

    this.fx.draw(ctx, dt, W, H);
    ctx.restore();
  }

  hit(offset: number, paddleVel: number, smash: boolean, dir: 1 | -1) {
    this.rally++;
    this.bestRally = Math.max(this.bestRally, this.rally);
    const speed = Math.min(this.L * 1.6, Math.hypot(this.ball.vd, this.ball.va) * 1.05 + 10);
    const angle = clamp(offset, -1, 1) * 0.85 + clamp(paddleVel / (this.S * 6), -0.3, 0.3);
    const boost = smash ? 1.35 : 1;
    this.ball.vd = Math.cos(angle) * speed * boost * dir;
    this.ball.va = Math.sin(angle) * speed * boost;
    this.ball.smash = smash;
    const pos = this.toScreen(this.ball.d, this.ball.a);
    if (dir === 1) {
      this.score += smash ? 25 : 10;
      if (smash) {
        this.fx.text(pos.x, pos.y, 'SMASH!', '#fb923c', 24);
        this.fx.shake = 10;
        sound.playBombExplosion();
      } else {
        sound.playBounce();
      }
      if (this.rally % 6 === 0) this.say(`Rally x${this.rally}!`, 1);
    } else {
      sound.playBounce();
    }
    this.fx.burst(pos.x, pos.y, dir === 1 ? ACCENT : CPU_COLOR, smash ? 26 : 10, smash ? 360 : 180);
  }

  drawPaddle(ctx: CanvasRenderingContext2D, d: number, a: number, color: string, glow: boolean) {
    const half = this.paddleLen / 2;
    const thick = 12;
    const p1 = this.toScreen(d, a - half);
    const p2 = this.toScreen(d, a + half);
    ctx.save();
    ctx.shadowColor = glow ? '#fb923c' : color;
    ctx.shadowBlur = glow ? 30 : 16;
    ctx.strokeStyle = glow ? '#fdba74' : color;
    ctx.lineWidth = thick;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.restore();
  }

  hud(): HudState {
    return {
      score: this.score,
      level: this.players === 2 ? `P1 ${this.playerPts} – ${this.cpuPts} P2` : `You ${this.playerPts} – ${this.cpuPts} AI`,
      extra: this.rally > 1 ? `Rally ${this.rally}` : undefined,
      message: this.time < this.messageUntil ? this.message : undefined
    };
  }

  isOver() {
    return this.over;
  }

  result() {
    const win = this.playerPts > this.cpuPts;
    if (this.players === 2)
      return {
        title: `Player ${win ? 1 : 2} Wins!`,
        subtitle: `Final ${this.playerPts} – ${this.cpuPts} · longest rally ${this.bestRally}`,
        win: true,
        unranked: true
      };
    return {
      title: win ? 'You Win!' : 'AI Wins',
      subtitle: `Final ${this.playerPts} – ${this.cpuPts} · longest rally ${this.bestRally}`,
      win
    };
  }
}

const NeonRally: React.FC<{ onExitToPortal?: () => void }> = ({ onExitToPortal }) => (
  <GestureGameShell
    gameId="neonrally"
    title="Neon Rally"
    accent={ACCENT}
    maxHands={2}
    twoPlayer
    tagline="Beat the Sysol AI, or a friend, in a glowing paddle duel. First to 5 points wins."
    icon="🏓"
    onExitToPortal={onExitToPortal}
    createGame={() => new NeonRallyGame()}
    controls={[
      { icon: '☝️', label: 'Move hand to slide paddle' },
      { icon: '👌', label: 'Pinch on contact: smash' },
      { icon: '↗️', label: 'Hit with the edge to angle' },
      { icon: '🖱️', label: 'Mouse: hold button to smash' }
    ]}
  />
);

export default NeonRally;
