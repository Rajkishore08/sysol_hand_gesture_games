/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sysol Star Pilot: fly a starfighter with your index finger.
 * Auto-fire, 👌 pinch = Nova blast, ✊ fist = energy shield.
 */

import React from 'react';
import GestureGameShell, { FrameInput, GestureGame, HudState } from '../gesture/GestureGameShell';
import { Fx, clamp, rand } from '../gesture/fx';
import { sound } from '../../services/soundService';

type EnemyKind = 'rock' | 'drone';
type PowerKind = 'rapid' | 'life' | 'nova';

interface Enemy {
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  hp: number;
  maxHp: number;
  rot: number;
  spin: number;
  shape: number[];
  fireAt: number;
  phase: number;
  hitFlash: number;
}

interface Bullet { x: number; y: number; vx: number; vy: number; enemy: boolean }
interface Power { kind: PowerKind; x: number; y: number; vy: number; t: number }
interface Star { x: number; y: number; z: number }

const ACCENT = '#22d3ee';
const MAX_LIVES = 3;
const MISSION_SECONDS = 120;
const POWER_ICON: Record<PowerKind, string> = { rapid: '⚡', life: '❤️', nova: '💥' };

class StarPilotGame implements GestureGame {
  W = 800;
  H = 600;
  ship = { x: 400, y: 500, vx: 0 };
  lives = MAX_LIVES;
  score = 0;
  wave = 1;
  time = 0;
  novas = 2;
  shieldUntil = 0;
  shieldReadyAt = 0;
  invulnUntil = 0;
  rapidUntil = 0;
  fireCooldown = 0;
  spawnCooldown = 1;
  enemies: Enemy[] = [];
  bullets: Bullet[] = [];
  powers: Power[] = [];
  stars: Star[] = [];
  fx = new Fx();
  over = false;
  lastTap = 0;
  message = '';
  messageUntil = 0;

  reset(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.ship = { x: W / 2, y: H * 0.8, vx: 0 };
    this.lives = MAX_LIVES;
    this.score = 0;
    this.wave = 1;
    this.time = 0;
    this.novas = 2;
    this.shieldUntil = this.shieldReadyAt = this.invulnUntil = this.rapidUntil = 0;
    this.enemies = [];
    this.bullets = [];
    this.powers = [];
    this.fx.clear();
    this.over = false;
    this.stars = Array.from({ length: 140 }, () => ({ x: Math.random() * W, y: Math.random() * H, z: rand(0.2, 1) }));
    this.flashMessage('Wave 1: engage!', 2);
  }

  flashMessage(text: string, seconds: number) {
    this.message = text;
    this.messageUntil = this.time + seconds;
  }

  spawnEnemy() {
    const { W } = this;
    const droneChance = Math.min(0.45, 0.08 + this.wave * 0.05);
    if (Math.random() < droneChance) {
      this.enemies.push({
        kind: 'drone', x: rand(40, W - 40), y: -30, vx: 0, vy: rand(55, 85) + this.wave * 6,
        r: 18, hp: 2 + Math.floor(this.wave / 3), maxHp: 2 + Math.floor(this.wave / 3),
        rot: 0, spin: 0, shape: [], fireAt: this.time + rand(1, 2.2), phase: rand(0, Math.PI * 2), hitFlash: 0
      });
    } else {
      const r = rand(16, 42);
      const sides = 9;
      const hp = Math.ceil(r / 12) + Math.floor(this.wave / 4);
      this.enemies.push({
        kind: 'rock', x: rand(r, W - r), y: -r, vx: rand(-40, 40), vy: rand(70, 130) + this.wave * 10,
        r, hp, maxHp: hp, rot: rand(0, 6), spin: rand(-1.5, 1.5),
        shape: Array.from({ length: sides }, () => rand(0.72, 1.12)), fireAt: 0, phase: 0, hitFlash: 0
      });
    }
  }

  kill(e: Enemy, index: number) {
    this.enemies.splice(index, 1);
    const pts = e.kind === 'drone' ? 50 : Math.round(e.r) * 2;
    this.score += pts;
    this.fx.burst(e.x, e.y, e.kind === 'drone' ? '#f472b6' : '#fbbf24', e.kind === 'drone' ? 22 : 18, 260);
    this.fx.text(e.x, e.y, `+${pts}`, e.kind === 'drone' ? '#f9a8d4' : '#fde68a', 18);
    sound.playPop(1 + Math.floor(Math.random() * 3));
    if (Math.random() < 0.11) {
      const roll = Math.random();
      const kind: PowerKind = roll < 0.5 ? 'rapid' : roll < 0.78 ? 'nova' : 'life';
      this.powers.push({ kind, x: e.x, y: e.y, vy: 90, t: 0 });
    }
  }

  nova() {
    if (this.novas <= 0) {
      this.flashMessage('No Nova charges left', 1.2);
      return;
    }
    this.novas--;
    this.fx.flash = 0.6;
    this.fx.shake = 18;
    sound.playBombExplosion();
    const R = Math.max(this.W, this.H) * 0.45;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (Math.hypot(e.x - this.ship.x, e.y - this.ship.y) < R + e.r) this.kill(e, i);
    }
    this.bullets = this.bullets.filter((b) => !b.enemy);
    this.fx.burst(this.ship.x, this.ship.y, '#67e8f9', 60, 600);
  }

  hitShip() {
    if (this.time < this.invulnUntil || this.time < this.shieldUntil) return;
    this.lives--;
    this.invulnUntil = this.time + 1.8;
    this.fx.shake = 22;
    this.fx.flash = 0.35;
    this.fx.burst(this.ship.x, this.ship.y, '#f87171', 40, 380);
    sound.playStrike();
    if (this.lives <= 0) {
      this.over = true;
      sound.playBombExplosion();
    }
  }

  update(ctx: CanvasRenderingContext2D, W: number, H: number, dt: number, now: number, input: FrameInput) {
    if (W !== this.W || H !== this.H) {
      this.W = W;
      this.H = H;
    }
    this.time += dt;
    if (!this.over && this.time >= MISSION_SECONDS) {
      this.over = true;
      this.score += this.lives * 500;
    }
    const t = this.time;

    // --- Controls
    if (input.cursor && dt > 0) {
      const tx = clamp(input.cursor.x, 20, W - 20);
      const ty = clamp(input.cursor.y, H * 0.25, H - 30);
      const nx = this.ship.x + (tx - this.ship.x) * Math.min(1, dt * 14);
      this.ship.vx = (nx - this.ship.x) / dt;
      this.ship.x = nx;
      this.ship.y += (ty - this.ship.y) * Math.min(1, dt * 14);
    }
    if (!this.over && dt > 0) {
      if (input.primary?.pinchStart) this.nova();
      if (input.tap && input.usingPointer) {
        if (now - this.lastTap < 320) this.nova();
        this.lastTap = now;
      }
      if (input.primary?.gesture === 'fist' && t >= this.shieldReadyAt) {
        this.shieldUntil = t + 2.5;
        this.shieldReadyAt = t + 9;
        sound.playShieldDeflect();
        this.flashMessage('🛡️ Shield up', 1.2);
      }
    }

    // --- Waves & spawning
    const newWave = 1 + Math.floor(t / 22);
    if (newWave !== this.wave) {
      this.wave = newWave;
      this.novas = Math.min(5, this.novas + 1);
      this.flashMessage(`Wave ${newWave}! +1 Nova`, 2);
      sound.playComboJingle(newWave);
    }
    this.spawnCooldown -= dt;
    if (this.spawnCooldown <= 0 && dt > 0) {
      this.spawnEnemy();
      this.spawnCooldown = Math.max(0.28, 1.15 - this.wave * 0.09) * rand(0.6, 1.3);
    }

    // --- Auto-fire
    this.fireCooldown -= dt;
    if (this.fireCooldown <= 0 && dt > 0 && !this.over) {
      const rapid = t < this.rapidUntil;
      this.fireCooldown = rapid ? 0.075 : 0.17;
      const spread = this.wave >= 4 || rapid ? [-0.12, 0, 0.12] : this.wave >= 2 ? [-0.06, 0.06] : [0];
      for (const s of spread) {
        this.bullets.push({ x: this.ship.x, y: this.ship.y - 20, vx: Math.sin(s) * 720, vy: -Math.cos(s) * 720, enemy: false });
      }
    }

    // --- Simulation
    for (const b of this.bullets) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
    this.bullets = this.bullets.filter((b) => b.y > -20 && b.y < H + 20 && b.x > -20 && b.x < W + 20);

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.hitFlash = Math.max(0, e.hitFlash - dt * 6);
      if (e.kind === 'drone') {
        e.phase += dt * 2.2;
        e.x += Math.cos(e.phase) * 120 * dt;
        e.y += e.vy * dt;
        if (t >= e.fireAt && e.y > 0 && e.y < H * 0.7) {
          e.fireAt = t + rand(1.4, 2.4) - Math.min(0.8, this.wave * 0.06);
          const a = Math.atan2(this.ship.y - e.y, this.ship.x - e.x);
          const sp = 240 + this.wave * 12;
          this.bullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, enemy: true });
        }
      } else {
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.rot += e.spin * dt;
        if (e.x < e.r || e.x > W - e.r) e.vx *= -1;
      }
      if (e.y - e.r > H) {
        this.enemies.splice(i, 1);
        continue;
      }
      // Ship collision
      if (!this.over && Math.hypot(e.x - this.ship.x, e.y - this.ship.y) < e.r + 14) {
        if (t < this.shieldUntil) {
          this.kill(e, i);
          continue;
        }
        this.hitShip();
        this.enemies.splice(i, 1);
        this.fx.burst(e.x, e.y, '#fbbf24', 14, 200);
        continue;
      }
      // Bullet collision
      for (let j = this.bullets.length - 1; j >= 0; j--) {
        const b = this.bullets[j];
        if (b.enemy) continue;
        if (Math.hypot(b.x - e.x, b.y - e.y) < e.r + 4) {
          this.bullets.splice(j, 1);
          e.hp--;
          e.hitFlash = 1;
          this.fx.burst(b.x, b.y, '#a5f3fc', 4, 120);
          if (e.hp <= 0) {
            this.kill(e, i);
            break;
          }
        }
      }
    }

    // Enemy bullets vs ship
    for (let j = this.bullets.length - 1; j >= 0; j--) {
      const b = this.bullets[j];
      if (!b.enemy || this.over) continue;
      const d = Math.hypot(b.x - this.ship.x, b.y - this.ship.y);
      if (t < this.shieldUntil && d < 38) {
        this.bullets.splice(j, 1);
        this.fx.burst(b.x, b.y, '#67e8f9', 6, 140);
      } else if (d < 12) {
        this.bullets.splice(j, 1);
        this.hitShip();
      }
    }

    // Power-ups
    for (let i = this.powers.length - 1; i >= 0; i--) {
      const p = this.powers[i];
      p.t += dt;
      p.y += p.vy * dt;
      if (p.y > H + 30) {
        this.powers.splice(i, 1);
        continue;
      }
      if (Math.hypot(p.x - this.ship.x, p.y - this.ship.y) < 36) {
        this.powers.splice(i, 1);
        if (p.kind === 'rapid') {
          this.rapidUntil = t + 6;
          this.flashMessage('⚡ Rapid fire!', 1.5);
        } else if (p.kind === 'life') {
          this.lives = Math.min(MAX_LIVES, this.lives + 1);
          this.flashMessage('❤️ Hull repaired', 1.5);
        } else {
          this.novas = Math.min(5, this.novas + 1);
          this.flashMessage('💥 +1 Nova', 1.5);
        }
        sound.playFrenzy();
        this.fx.burst(p.x, p.y, '#fde047', 20, 200);
      }
    }

    // --- Draw
    ctx.save();
    this.fx.applyShake(ctx, dt);

    // Starfield
    for (const s of this.stars) {
      s.y += (40 + s.z * 220 + this.wave * 8) * dt;
      if (s.y > H) {
        s.y = -2;
        s.x = Math.random() * W;
      }
      ctx.fillStyle = `rgba(200,230,255,${0.25 + s.z * 0.6})`;
      ctx.fillRect(s.x, s.y, s.z * 2.2, s.z * 2.2 + s.z * 6);
    }

    // Enemies
    for (const e of this.enemies) {
      ctx.save();
      ctx.translate(e.x, e.y);
      if (e.kind === 'rock') {
        ctx.rotate(e.rot);
        ctx.beginPath();
        e.shape.forEach((k, idx) => {
          const a = (idx / e.shape.length) * Math.PI * 2;
          const px = Math.cos(a) * e.r * k;
          const py = Math.sin(a) * e.r * k;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fillStyle = e.hitFlash > 0 ? '#fff' : '#57534e';
        ctx.fill();
        ctx.strokeStyle = '#a8a29e';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath();
        ctx.arc(e.r * 0.25, -e.r * 0.2, e.r * 0.22, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.shadowColor = '#f472b6';
        ctx.shadowBlur = 16;
        ctx.fillStyle = e.hitFlash > 0 ? '#fff' : '#be185d';
        ctx.beginPath();
        ctx.moveTo(0, e.r);
        ctx.lineTo(e.r, -e.r * 0.4);
        ctx.lineTo(e.r * 0.4, -e.r * 0.8);
        ctx.lineTo(-e.r * 0.4, -e.r * 0.8);
        ctx.lineTo(-e.r, -e.r * 0.4);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fdf2f8';
        ctx.beginPath();
        ctx.arc(0, -e.r * 0.1, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      if (e.hp < e.maxHp) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(e.x - e.r, e.y - e.r - 10, e.r * 2, 4);
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(e.x - e.r, e.y - e.r - 10, (e.r * 2 * e.hp) / e.maxHp, 4);
      }
    }

    // Bullets
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const b of this.bullets) {
      if (b.enemy) {
        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.arc(b.x, b.y, 5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = t < this.rapidUntil ? '#fde047' : '#67e8f9';
        ctx.fillRect(b.x - 1.5, b.y - 9, 3, 16);
      }
    }
    ctx.restore();

    // Power-ups
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of this.powers) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(1 + Math.sin(p.t * 6) * 0.1, 1 + Math.sin(p.t * 6) * 0.1);
      ctx.fillStyle = 'rgba(253,224,71,0.18)';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = '18px system-ui';
      ctx.fillText(POWER_ICON[p.kind], 0, 1);
      ctx.restore();
    }

    // Ship
    if (!this.over) {
      const blink = t < this.invulnUntil && Math.floor(t * 12) % 2 === 0;
      if (!blink) {
        ctx.save();
        ctx.translate(this.ship.x, this.ship.y);
        ctx.rotate(clamp(this.ship.vx / 2500, -0.35, 0.35));
        // engine flame
        ctx.fillStyle = `rgba(251,146,60,${0.6 + Math.random() * 0.4})`;
        ctx.beginPath();
        ctx.moveTo(-7, 14);
        ctx.lineTo(0, 26 + Math.random() * 12);
        ctx.lineTo(7, 14);
        ctx.fill();
        ctx.shadowColor = ACCENT;
        ctx.shadowBlur = 18;
        const g = ctx.createLinearGradient(0, -22, 0, 16);
        g.addColorStop(0, '#e0f2fe');
        g.addColorStop(1, '#6366f1');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, -24);
        ctx.lineTo(16, 14);
        ctx.lineTo(5, 9);
        ctx.lineTo(0, 16);
        ctx.lineTo(-5, 9);
        ctx.lineTo(-16, 14);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#0e7490';
        ctx.beginPath();
        ctx.ellipse(0, -6, 4, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (t < this.shieldUntil) {
        ctx.save();
        ctx.strokeStyle = `rgba(103,232,249,${0.5 + Math.sin(t * 20) * 0.25})`;
        ctx.lineWidth = 3;
        ctx.shadowColor = ACCENT;
        ctx.shadowBlur = 20;
        ctx.beginPath();
        ctx.arc(this.ship.x, this.ship.y, 36, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    this.fx.draw(ctx, dt, W, H);
    ctx.restore();

    // Nova / shield meters (bottom-left)
    ctx.save();
    ctx.font = '700 12px Roboto, system-ui';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const baseY = H - 26;
    ctx.fillStyle = 'rgba(11,15,24,0.8)';
    ctx.fillRect(12, baseY - 16, 210, 32);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('NOVA', 22, baseY);
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i < this.novas ? '#67e8f9' : 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.arc(70 + i * 14, baseY, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    const shieldPct = t >= this.shieldReadyAt ? 1 : 1 - (this.shieldReadyAt - t) / 9;
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('🛡️', 146, baseY);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(166, baseY - 3, 46, 6);
    ctx.fillStyle = shieldPct >= 1 ? '#4ade80' : '#64748b';
    ctx.fillRect(166, baseY - 3, 46 * clamp(shieldPct, 0, 1), 6);
    ctx.restore();
  }

  hud(): HudState {
    return {
      score: this.score,
      lives: this.lives,
      maxLives: MAX_LIVES,
      level: this.wave,
      timeLeft: Math.max(0, MISSION_SECONDS - this.time),
      message: this.time < this.messageUntil ? this.message : undefined
    };
  }

  isOver() {
    return this.over;
  }

  result() {
    const survived = this.lives > 0;
    return survived
      ? { title: 'Mission Complete!', subtitle: `Survived all ${this.wave} waves · +${this.lives * 500} hull bonus`, win: true }
      : { title: 'Ship Down', subtitle: `You reached wave ${this.wave}`, win: false };
  }
}

const StarPilot: React.FC<{ onExitToPortal?: () => void }> = ({ onExitToPortal }) => (
  <GestureGameShell
    gameId="starpilot"
    title="Star Pilot"
    accent={ACCENT}
    tagline="Fly through asteroid storms and blast drone swarms. Survive the 2-minute mission!"
    icon="🚀"
    onExitToPortal={onExitToPortal}
    createGame={() => new StarPilotGame()}
    controls={[
      { icon: '☝️', label: 'Steer with index finger' },
      { icon: '👌', label: 'Pinch: Nova blast' },
      { icon: '✊', label: 'Fist: energy shield' },
      { icon: '🖱️', label: 'Mouse: double-click Nova' }
    ]}
  />
);

export default StarPilot;
