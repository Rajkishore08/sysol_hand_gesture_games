/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sysol Reactor Rescue: grab floating energy cells and plug them into the port with the
 * same colour and shape before the reactor overheats. Hurl unstable cells away.
 */

import * as THREE from 'three';
import { sound } from '../../services/soundService';
import { dotTexture, EYE, skyDome, VRGame, VRHand, VRWorld } from './engine';

interface Port {
  type: number;
  pos: THREE.Vector3;
  charge: number;
  fill: THREE.Mesh;
  ghost: THREE.Mesh;
  ring: THREE.Mesh;
}
interface Cell {
  type: number; // 0-3 match a port, 4 is unstable
  mesh: THREE.Group;
  vel: THREE.Vector3;
  home: THREE.Vector3;
  heldBy: VRHand | null;
  thrown: number; // seconds left in free flight after a throw
  from: THREE.Vector3;
  fuse: number;
  age: number;
  buzz: number;
}

const DURATION = 100;
const TYPES = [
  { color: 0x22d3ee, hex: '#67e8f9', geo: () => new THREE.BoxGeometry(0.088, 0.088, 0.088) },
  { color: 0xfacc15, hex: '#fde047', geo: () => new THREE.SphereGeometry(0.056, 16, 12) },
  { color: 0xa3e635, hex: '#bef264', geo: () => new THREE.ConeGeometry(0.062, 0.1, 4) },
  { color: 0xf472b6, hex: '#f9a8d4', geo: () => new THREE.TorusGeometry(0.044, 0.02, 10, 20) }
];
const UNSTABLE = 4;
const FUSE = 7;
const a = new THREE.Vector3();
const b = new THREE.Vector3();

export class ReactorRescue implements VRGame {
  readonly duration = DURATION;
  previewCamera = { z: 0.62, pitch: -0.2, pan: 0.05 };

  score = 0;
  timeLeft = DURATION;
  heat = 0;
  streak = 0;
  plugged = 0;
  dumped = 0;
  ports: Port[] = [];
  cells: Cell[] = [];
  private world!: VRWorld;
  private spawnIn = 0;
  private t = 0;
  private core!: THREE.Mesh;
  private rings: THREE.Mesh[] = [];
  private alarmAt = 0;
  private glow!: THREE.PointLight;

  build(world: VRWorld) {
    this.world = world;
    const s = world.stage;
    s.add(skyDome([[0, '#05070f'], [0.5, '#101a35'], [1, '#05070f']]));

    // Room: floor, pillars, and the reactor core behind the console
    const floor = new THREE.Mesh(new THREE.CircleGeometry(7, 40), new THREE.MeshLambertMaterial({ color: 0x1e293b }));
    floor.rotation.x = -Math.PI / 2;
    const grid = new THREE.PolarGridHelper(7, 16, 7, 48, 0x22d3ee, 0x334155);
    grid.position.y = 0.005;
    s.add(floor, grid);
    const pillar = new THREE.MeshLambertMaterial({ color: 0x334155 });
    const strip = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2 + 0.31;
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 5, 0.5), pillar);
      p.position.set(Math.sin(ang) * 6.5, 2.5, -Math.cos(ang) * 6.5);
      p.lookAt(0, 2.5, 0);
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 4.4, 0.02), strip);
      l.position.z = 0.26;
      p.add(l);
      s.add(p);
    }
    this.core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 2), new THREE.MeshLambertMaterial({ color: 0x22d3ee, emissive: 0x22d3ee, emissiveIntensity: 0.8, flatShading: true }));
    this.core.position.set(0, 2.1, -4.2);
    s.add(this.core);
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(1.15 + i * 0.28, 0.035, 8, 48), new THREE.MeshLambertMaterial({ color: 0x94a3b8 }));
      r.position.copy(this.core.position);
      s.add(r);
      this.rings.push(r);
    }
    this.glow = new THREE.PointLight(0x22d3ee, 12, 12);
    this.glow.position.copy(this.core.position);
    s.add(this.glow);

    // Console: a curved desk with four ports, all within a small reach
    const desk = new THREE.MeshLambertMaterial({ color: 0x475569 });
    TYPES.forEach((ty, i) => {
      const ang = THREE.MathUtils.degToRad(-51 + i * 34);
      const pos = new THREE.Vector3(Math.sin(ang) * 0.58, EYE - 0.46, -Math.cos(ang) * 0.58);
      const g = new THREE.Group();
      g.position.copy(pos);
      g.rotation.y = -ang;
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.05, 0.26), desk);
      plate.position.y = -0.07;
      plate.rotation.x = 0.35;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.07, 1.02, 8), desk);
      leg.position.y = -0.6;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.012, 8, 28), new THREE.MeshBasicMaterial({ color: ty.color }));
      ring.rotation.x = Math.PI / 2 + 0.35;
      ring.position.y = -0.03;
      const ghost = new THREE.Mesh(ty.geo(), new THREE.MeshBasicMaterial({ color: ty.color, transparent: true, opacity: 0.35, wireframe: true }));
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.035, 0.012), new THREE.MeshBasicMaterial({ color: 0x0f172a }));
      back.position.set(0, 0.0, -0.17);
      const fill = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.027, 0.016), new THREE.MeshBasicMaterial({ color: ty.color }));
      fill.position.copy(back.position);
      g.add(plate, leg, ring, ghost, back, fill);
      s.add(g);
      this.ports.push({ type: i, pos, charge: 1, fill, ghost, ring });
    });
  }

  private makeCell(type: number) {
    const g = new THREE.Group();
    if (type === UNSTABLE) {
      const mat = new THREE.MeshLambertMaterial({ color: 0x1f2937, emissive: 0xef4444, emissiveIntensity: 0.6, flatShading: true });
      g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.05, 0), mat));
      const spike = new THREE.ConeGeometry(0.014, 0.05, 4);
      const red = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      for (let i = 0; i < 8; i++) {
        const m = new THREE.Mesh(spike, red);
        a.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1).normalize();
        m.position.copy(a).multiplyScalar(0.062);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), a);
        g.add(m);
      }
    } else {
      const ty = TYPES[type];
      g.add(new THREE.Mesh(ty.geo(), new THREE.MeshLambertMaterial({ color: ty.color, emissive: ty.color, emissiveIntensity: 0.45 })));
    }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: type === UNSTABLE ? 0xef4444 : TYPES[type].color, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(0.26);
    g.add(glow);
    return g;
  }

  reset() {
    this.cells.forEach((c) => this.world.stage.remove(c.mesh));
    this.cells = [];
    this.score = this.heat = this.streak = this.plugged = this.dumped = 0;
    this.timeLeft = DURATION;
    this.spawnIn = 0;
    this.alarmAt = 0;
    this.ports.forEach((p, i) => (p.charge = 0.7 + i * 0.08));
    for (let i = 0; i < 4; i++) this.spawn(i);
  }

  spawn(force?: number) {
    const p = 1 - this.timeLeft / DURATION;
    let type = force ?? -1;
    if (type < 0) {
      const unstable = this.cells.filter((c) => c.type === UNSTABLE).length;
      if (this.timeLeft < DURATION - 12 && unstable < (p > 0.6 ? 2 : 1) && Math.random() < 0.18 + p * 0.12) type = UNSTABLE;
      else {
        // Always supply what the reactor needs most
        const need = this.ports.map((o) => ({ type: o.type, v: o.charge + this.cells.filter((c) => c.type === o.type).length * 0.6 + Math.random() * 0.25 }));
        type = need.sort((x, y) => x.v - y.v)[0].type;
      }
    }
    // Hover spots: an arc within arm's reach, between chest and eye height
    let home = new THREE.Vector3();
    for (let i = 0; i < 12; i++) {
      const ang = (Math.random() * 2 - 1) * 0.85;
      const r = 0.52 + Math.random() * 0.14;
      home = new THREE.Vector3(Math.sin(ang) * r, EYE - 0.18 + Math.random() * 0.3, -Math.cos(ang) * r);
      if (!this.cells.some((c) => c.home.distanceTo(home) < 0.2)) break;
    }
    const mesh = this.makeCell(type);
    mesh.position.set(Math.sign(home.x || 1) * 1.9, 2.1, -1.8);
    this.world.stage.add(mesh);
    this.cells.push({ type, mesh, vel: new THREE.Vector3(), home, heldBy: null, thrown: 0, from: new THREE.Vector3(), fuse: FUSE, age: 0, buzz: 0 });
  }

  private remove(c: Cell) {
    this.world.stage.remove(c.mesh);
    this.cells.splice(this.cells.indexOf(c), 1);
  }

  private plug(c: Cell, port: Port, thrown: boolean) {
    this.streak++;
    this.plugged++;
    const urgent = port.charge < 0.3 ? 50 : 0;
    const pts = 100 + urgent + (thrown ? 75 : 0) + Math.min(10, this.streak - 1) * 10;
    this.score += pts;
    port.charge = Math.min(1, port.charge + 0.5);
    this.heat = Math.max(0, this.heat - 4);
    c.heldBy?.pulse(0.9, 70);
    this.world.sparks.burst(port.pos, TYPES[port.type].hex, 26, 1.1);
    this.world.popup(a.copy(port.pos).add(b.set(0, 0.2, 0)), thrown ? `TRICK +${pts}` : `+${pts}`, TYPES[port.type].hex);
    sound.playPop(Math.min(6, this.streak));
    if (this.streak % 5 === 0) sound.playComboJingle(this.streak);
    this.remove(c);
  }

  /** Flat distance in the preview, where the pointer has no depth. */
  private near(p: THREE.Vector3, q: THREE.Vector3) {
    return this.world.presenting ? p.distanceTo(q) : Math.hypot(p.x - q.x, p.y - q.y);
  }

  previewHand(origin: THREE.Vector3, dir: THREE.Vector3, out: THREE.Vector3) {
    // Slide over a sheet at arm's length
    const k = dir.z < -0.05 ? (-0.5 - origin.z) / dir.z : 1;
    out.copy(origin).addScaledVector(dir, k);
  }

  update(dt: number, playing: boolean) {
    this.t += dt;
    this.cells.forEach((c) => (c.mesh.visible = !this.world.menuOpen));
    const hot = this.heat / 100;
    const pulse = 1 + Math.sin(this.t * (2 + hot * 9)) * (0.03 + hot * 0.06);
    this.core.scale.setScalar(pulse);
    this.core.rotation.y += dt * 0.4;
    const mat = this.core.material as THREE.MeshLambertMaterial;
    mat.color.setHSL(0.52 * (1 - hot), 0.9, 0.55);
    mat.emissive.copy(mat.color);
    this.glow.color.copy(mat.color);
    this.rings.forEach((r, i) => r.rotation.set(this.t * (0.3 + i * 0.2), this.t * (0.5 - i * 0.15), 0));

    const p = 1 - this.timeLeft / DURATION;
    for (const port of this.ports) {
      if (playing) {
        port.charge = Math.max(0, port.charge - dt / (26 - p * 12));
        if (port.charge === 0) this.heat += dt * 3.2;
      }
      port.fill.scale.x = Math.max(0.001, port.charge);
      const low = port.charge < 0.3;
      (port.fill.material as THREE.MeshBasicMaterial).color.setHex(low && Math.sin(this.t * 12) > 0 ? 0xef4444 : TYPES[port.type].color);
      port.ring.scale.setScalar(low ? 1 + Math.sin(this.t * 12) * 0.08 : 1);
      port.ghost.rotation.y += dt;
    }
    if (dt === 0) return;

    if (playing) {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      this.heat = Math.min(100, this.heat);
      this.spawnIn -= dt;
      if (this.spawnIn <= 0 && this.cells.length < 7) {
        this.spawn();
        this.spawnIn = 1.7 - p * 0.75;
      }
      if (this.heat > 60 && this.t - this.alarmAt > 1.6) {
        this.alarmAt = this.t;
        sound.playGestureActivate('fist');
      }
      this.grabbing(this.world.left);
      this.grabbing(this.world.right);
    }

    for (const c of [...this.cells]) {
      c.age += dt;
      c.buzz = Math.max(0, c.buzz - dt);
      c.mesh.children[0].rotation.y += dt * 1.5;
      c.mesh.children[0].rotation.x += dt * 0.6;
      const m = c.mesh.position;

      if (c.heldBy) {
        m.lerp(c.heldBy.pos, Math.min(1, dt * 30));
        if (!c.heldBy.connected && playing) c.heldBy = null; // tracking lost: it floats back
        else if (c.type !== UNSTABLE) {
          const port = this.ports.find((o) => this.near(m, o.pos) < 0.13);
          if (port?.type === c.type) {
            this.plug(c, port, false);
            continue;
          }
          if (port && c.buzz === 0) {
            c.buzz = 0.8;
            this.streak = 0;
            c.heldBy.pulse(0.5, 160);
            sound.playStoneHit();
            this.world.popup(a.copy(port.pos).add(b.set(0, 0.2, 0)), 'Wrong port', '#fca5a5', 0.8);
          }
        }
      } else if (c.thrown > 0) {
        c.thrown -= dt;
        const before = a.copy(m);
        m.addScaledVector(c.vel, dt);
        if (c.type !== UNSTABLE) {
          const seg = new THREE.Line3(before.clone(), m.clone());
          const port = this.ports.find((o) => o.type === c.type && this.near(seg.closestPointToPoint(o.pos, true, b), o.pos) < 0.17);
          if (port && playing) {
            this.plug(c, port, true);
            continue;
          }
        } else if (c.vel.length() * (2 - c.thrown) > 1.3 || Math.hypot(m.x, m.z) > 1.7) {
          this.score += 150;
          this.dumped++;
          this.world.sparks.burst(m, '#fb923c', 50, 4);
          this.world.popup(m, 'Safe! +150', '#fdba74');
          sound.playBombExplosion();
          this.remove(c);
          continue;
        }
      } else {
        // Drift to a hover spot
        a.copy(c.home);
        a.y += Math.sin(this.t * 1.6 + c.home.x * 9) * 0.015;
        m.lerp(a, Math.min(1, dt * 2.6));
      }

      if (c.type === UNSTABLE && playing) {
        c.fuse -= dt;
        const blink = 0.5 + 0.5 * Math.sin(this.t * (6 + (FUSE - c.fuse) * 4));
        c.mesh.children[c.mesh.children.length - 1].scale.setScalar(0.2 + blink * 0.25);
        if (c.fuse <= 0) {
          this.heat = Math.min(100, this.heat + 16);
          this.streak = 0;
          this.world.sparks.burst(m, '#ef4444', 60, 2.5);
          this.world.popup(m, 'Overload!', '#f87171');
          this.world.left.pulse(1, 200);
          this.world.right.pulse(1, 200);
          sound.playBombExplosion();
          this.remove(c);
        }
      }
    }
  }

  private grabbing(h: VRHand) {
    const held = this.cells.find((c) => c.heldBy === h);
    if (held && (h.grabEnd || !h.grab)) {
      held.heldBy = null;
      const speed = h.vel.length();
      if (speed > 0.55) {
        held.thrown = 2;
        held.from.copy(held.mesh.position);
        held.vel.copy(h.vel).multiplyScalar(1.5);
        sound.playSwish(Math.min(1.4, speed / 2));
      }
      return;
    }
    if (held || !h.connected || !h.grabStart) return;
    // Closest cell in reach; otherwise pull in the one being pointed at, for shorter arms
    const free = this.cells.filter((c) => !c.heldBy);
    const reach = this.world.presenting ? 0.17 : 0.11;
    let best = free.filter((c) => this.near(c.mesh.position, h.pos) < reach).sort((x, y) => this.near(x.mesh.position, h.pos) - this.near(y.mesh.position, h.pos))[0];
    if (!best && this.world.presenting) {
      best = free
        .map((c) => ({ c, ang: a.copy(c.mesh.position).sub(h.pos).angleTo(h.dir), d: c.mesh.position.distanceTo(h.pos) }))
        .filter((o) => o.ang < 0.3 && o.d < 1.1)
        .sort((x, y) => x.ang - y.ang)[0]?.c;
    }
    if (best) {
      best.heldBy = h;
      best.thrown = 0;
      h.pulse(0.5, 30);
      sound.playGestureActivate('peace');
    }
  }

  hud() {
    return {
      score: this.score,
      timeLeft: this.timeLeft,
      extra: `Core heat ${Math.round(this.heat)}%${this.streak > 2 ? ` · ${this.streak} in a row` : ''}`
    };
  }

  isOver() {
    return this.timeLeft <= 0 || this.heat >= 100;
  }

  result() {
    const saved = this.heat < 100;
    return {
      title: saved ? 'Reactor Saved!' : 'Core Overheated',
      subtitle: `${this.plugged} cells plugged in · ${this.dumped} unstable cells dumped`,
      win: saved
    };
  }
}
