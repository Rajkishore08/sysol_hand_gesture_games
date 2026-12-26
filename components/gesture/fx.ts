/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Tiny particle / floating-text helpers shared by Sysol gesture games.
 */

export interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  gravity: number;
}

export interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  size: number;
}

export class Fx {
  sparks: Spark[] = [];
  texts: FloatText[] = [];
  shake = 0;
  flash = 0;

  burst(x: number, y: number, color: string, count = 16, speed = 240, gravity = 0) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.65);
      const max = 0.45 + Math.random() * 0.45;
      this.sparks.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: max,
        max,
        size: 2 + Math.random() * 3,
        color,
        gravity
      });
    }
  }

  text(x: number, y: number, text: string, color = '#fff', size = 22) {
    this.texts.push({ x, y, text, color, life: 1, size });
  }

  clear() {
    this.sparks = [];
    this.texts = [];
    this.shake = 0;
    this.flash = 0;
  }

  /** Apply camera shake; call before drawing the world, inside ctx.save(). */
  applyShake(ctx: CanvasRenderingContext2D, dt: number) {
    if (this.shake > 0.3) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
      this.shake *= Math.pow(0.02, dt);
    } else {
      this.shake = 0;
    }
  }

  draw(ctx: CanvasRenderingContext2D, dt: number, W: number, H: number) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.pow(0.4, dt);
      p.vy *= Math.pow(0.4, dt);
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt * 1.1;
      if (t.life <= 0) {
        this.texts.splice(i, 1);
        continue;
      }
      t.y -= 50 * dt;
      ctx.globalAlpha = Math.min(1, t.life * 1.5);
      ctx.font = `900 ${t.size}px Roboto, system-ui, sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.restore();

    if (this.flash > 0.01) {
      ctx.fillStyle = `rgba(255,255,255,${this.flash})`;
      ctx.fillRect(0, 0, W, H);
      this.flash *= Math.pow(0.005, dt);
    }
  }
}

export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Draw a glowing crosshair cursor at the aim point. */
export function drawCursor(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, active: boolean, now: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, active ? 10 : 16, 0, Math.PI * 2);
  ctx.stroke();
  ctx.rotate(now / 600);
  ctx.setLineDash([5, 7]);
  ctx.beginPath();
  ctx.arc(0, 0, active ? 18 : 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
