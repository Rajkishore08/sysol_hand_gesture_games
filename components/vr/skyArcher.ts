/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sysol Sky Archer: stand on a floating platform, draw a light bow and shatter
 * drifting sky crystals. 90 seconds. Pull further for faster, flatter shots.
 */

import * as THREE from 'three';
import { sound } from '../../services/soundService';
import { dotTexture, EYE, skyDome, VRGame, VRHand, VRWorld } from './engine';

type Kind = 'crystal' | 'swift' | 'nova';
interface Target {
  kind: Kind;
  mesh: THREE.Group;
  r: number;
  yaw: number;
  y: number;
  dist: number;
  drift: number;
  phase: number;
  age: number;
  life: number;
}
interface Arrow {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  age: number;
  live: boolean;
}

const DURATION = 90;
const GRAVITY = 5;
const MAX_DRAW = 0.45;
const REST = 0.14; // string distance behind the bow at rest
const KINDS: Record<Kind, { r: number; pts: number; color: number; hex: string; life: number }> = {
  crystal: { r: 0.42, pts: 100, color: 0x22d3ee, hex: '#67e8f9', life: 11 },
  swift: { r: 0.3, pts: 250, color: 0xfacc15, hex: '#fde047', life: 7 },
  nova: { r: 0.46, pts: 150, color: 0xc084fc, hex: '#d8b4fe', life: 10 }
};

const a = new THREE.Vector3();
const b = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);

export class SkyArcher implements VRGame {
  readonly duration = DURATION;
  previewCamera = { z: 0, pitch: 0.12, pan: 0.45 };
  leftHanded = false;

  score = 0;
  timeLeft = DURATION;
  streak = 0;
  bestStreak = 0;
  shots = 0;
  hits = 0;
  draw = 0;
  drawing = false;
  targets: Target[] = [];
  arrows: Arrow[] = [];
  aim = new THREE.Vector3(0, 0, -1);
  private world!: VRWorld;
  private bow = new THREE.Group();
  private string!: THREE.Line;
  private nocked!: THREE.Object3D;
  private guide!: THREE.Points;
  private spawnIn = 0;
  private lastTick = 0;
  private islands: THREE.Object3D[] = [];
  private t = 0;

  get multiplier() {
    return Math.min(5, 1 + Math.floor(this.streak / 3));
  }

  build(world: VRWorld) {
    this.world = world;
    const s = world.stage;
    s.add(skyDome([[0, '#0b1030'], [0.42, '#312e81'], [0.55, '#be4b8a'], [0.62, '#f59e6b'], [0.75, '#3b2a63'], [1, '#0f1030']]));

    const stars = new Float32Array(900);
    for (let i = 0; i < 300; i++) {
      a.randomDirection();
      a.y = Math.abs(a.y) * 0.9 + 0.1;
      a.normalize().multiplyScalar(150).toArray(stars, i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(stars, 3));
    s.add(new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.4, map: dotTexture(), transparent: true, depthWrite: false, color: 0xe0e7ff })));

    // Platform under the player
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.2, 0.18, 32), new THREE.MeshLambertMaterial({ color: 0x334155 }));
    deck.position.y = -0.1;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.03, 6, 48), new THREE.MeshBasicMaterial({ color: world.accent }));
    rim.rotation.x = Math.PI / 2;
    const rock = new THREE.Mesh(new THREE.ConeGeometry(1.2, 2.4, 9), new THREE.MeshLambertMaterial({ color: 0x475569, flatShading: true }));
    rock.position.y = -1.4;
    rock.rotation.x = Math.PI;
    s.add(deck, rim, rock);

    // Floating islands give a sense of depth
    const rockMat = new THREE.MeshLambertMaterial({ color: 0x57456f, flatShading: true });
    const grassMat = new THREE.MeshLambertMaterial({ color: 0x2f9e7a, flatShading: true });
    for (let i = 0; i < 11; i++) {
      const g = new THREE.Group();
      const size = 1.5 + Math.random() * 4;
      const under = new THREE.Mesh(new THREE.ConeGeometry(size, size * 1.6, 7), rockMat);
      under.rotation.x = Math.PI;
      under.position.y = -size * 0.8;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(size * 1.02, size, size * 0.18, 7), grassMat);
      g.add(under, top);
      const ang = (i / 11) * Math.PI * 2 + 0.3;
      const d = 26 + Math.random() * 26;
      g.position.set(Math.sin(ang) * d, -5 + Math.random() * 7, -Math.cos(ang) * d);
      s.add(g);
      this.islands.push(g);
    }

    this.buildBow();
    world.lobbyButtons = () => [
      {
        label: this.leftHanded ? 'Left-handed' : 'Right-handed',
        color: '#c4b5fd',
        action: () => {
          this.leftHanded = !this.leftHanded;
          world.showLobby();
        }
      }
    ];
  }

  private buildBow() {
    // Limbs bend towards the archer: the bow faces -z, the string sits at +z
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.52, REST), new THREE.Vector3(0, 0.36, 0.02), new THREE.Vector3(0, 0.12, -0.02),
      new THREE.Vector3(0, -0.12, -0.02), new THREE.Vector3(0, -0.36, 0.02), new THREE.Vector3(0, -0.52, REST)
    ]);
    const limb = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.013, 7), new THREE.MeshLambertMaterial({ color: 0xf8fafc, emissive: 0x4338ca }));
    const grip = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.1, 4, 8), new THREE.MeshLambertMaterial({ color: 0x1e293b }));
    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.52, REST), new THREE.Vector3(0, 0, REST), new THREE.Vector3(0, -0.52, REST)]);
    this.string = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: 0x67e8f9 }));
    this.string.frustumCulled = false;
    this.nocked = this.makeArrow();
    this.bow.add(limb, grip, this.string, this.nocked);
    this.world.stage.add(this.bow);

    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 3), 3));
    this.guide = new THREE.Points(gg, new THREE.PointsMaterial({ size: 0.13, map: dotTexture(), color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false }));
    this.guide.frustumCulled = false;
    this.world.stage.add(this.guide);
  }

  /** An arrow whose tail is at the origin and tip points along -z. */
  private makeArrow() {
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.68, 6), new THREE.MeshBasicMaterial({ color: 0xe0f2fe }));
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = -0.34;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.07, 6), new THREE.MeshBasicMaterial({ color: 0x22d3ee }));
    tip.rotation.x = -Math.PI / 2;
    tip.position.z = -0.7;
    const fin = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.1), new THREE.MeshBasicMaterial({ color: 0xf472b6, side: THREE.DoubleSide }));
    fin.rotation.x = Math.PI / 2;
    fin.position.z = -0.06;
    g.add(shaft, tip, fin);
    return g;
  }

  private makeTarget(kind: Kind): THREE.Group {
    const k = KINDS[kind];
    const g = new THREE.Group();
    const geo = kind === 'nova' ? new THREE.IcosahedronGeometry(k.r * 0.8, 1) : new THREE.OctahedronGeometry(k.r * (kind === 'swift' ? 1 : 0.95), 0);
    const gem = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: k.color, emissive: k.color, emissiveIntensity: 0.45, flatShading: true }));
    if (kind !== 'nova') gem.scale.y = 1.25;
    const halo = new THREE.Mesh(new THREE.TorusGeometry(k.r * 1.25, 0.02, 6, 28), new THREE.MeshBasicMaterial({ color: k.color, transparent: true, opacity: 0.7 }));
    halo.name = 'halo';
    g.add(gem, halo);
    return g;
  }

  reset() {
    this.score = this.streak = this.bestStreak = this.shots = this.hits = 0;
    this.timeLeft = DURATION;
    this.drawing = false;
    this.draw = 0;
    this.targets.forEach((x) => this.world.stage.remove(x.mesh));
    this.arrows.forEach((x) => this.world.stage.remove(x.mesh));
    this.targets = [];
    this.arrows = [];
    this.spawnIn = 0;
    for (let i = 0; i < 3; i++) this.spawn('crystal');
  }

  spawn(force?: Kind) {
    const p = 1 - this.timeLeft / DURATION;
    const roll = Math.random();
    const kind: Kind = force ?? (roll < 0.14 + p * 0.1 ? 'swift' : roll < 0.3 + p * 0.1 ? 'nova' : 'crystal');
    // Everything stays in front, so nobody has to spin round with a cable or a crowd near
    const spread = this.world.presenting ? 0.85 : 0.5;
    let yaw = 0;
    for (let i = 0; i < 6; i++) {
      yaw = (Math.random() * 2 - 1) * spread;
      if (!this.targets.some((o) => Math.abs(o.yaw - yaw) < 0.16)) break;
    }
    const mesh = this.makeTarget(kind);
    this.world.stage.add(mesh);
    this.targets.push({
      kind, mesh, r: KINDS[kind].r, yaw,
      y: EYE - 0.3 + Math.random() * 3.4,
      dist: 6.5 + Math.random() * (4 + p * 5),
      drift: (Math.random() < 0.5 ? -1 : 1) * (kind === 'swift' ? 0.22 : 0.04 + p * 0.07),
      phase: Math.random() * 6, age: 0, life: KINDS[kind].life
    });
  }

  private shatter(t: Target, chain: boolean) {
    const k = KINDS[t.kind];
    const pts = k.pts * (chain ? 1 : this.multiplier);
    this.score += pts;
    this.world.sparks.burst(t.mesh.position, k.hex, t.kind === 'nova' ? 60 : 34, t.kind === 'nova' ? 7 : 4);
    this.world.popup(t.mesh.position, !chain && this.multiplier > 1 ? `+${pts} x${this.multiplier}` : `+${pts}`, k.hex);
    this.world.stage.remove(t.mesh);
    this.targets.splice(this.targets.indexOf(t), 1);
    if (t.kind === 'nova') {
      sound.playBombExplosion();
      const at = t.mesh.position.clone();
      this.targets.filter((o) => o.mesh.position.distanceTo(at) < 4.5).forEach((o) => this.targets.includes(o) && this.shatter(o, true));
    } else sound.playGlassShatter();
  }

  private fire(from: THREE.Vector3, dir: THREE.Vector3, power: number) {
    const mesh = this.makeArrow();
    mesh.position.copy(from);
    this.world.stage.add(mesh);
    this.arrows.push({ mesh, vel: dir.clone().multiplyScalar(14 + power * 24), age: 0, live: true });
    this.shots++;
    sound.playSwish(0.6 + power);
  }

  private orientBow(at: THREE.Vector3, dir: THREE.Vector3) {
    this.bow.position.copy(at);
    // Bow's -z along dir, limbs as upright as the aim allows
    b.copy(at).sub(dir);
    this.bow.matrixAutoUpdate = true;
    const m = new THREE.Matrix4().lookAt(b, at, up);
    this.bow.quaternion.setFromRotationMatrix(m);
  }

  update(dt: number, playing: boolean) {
    this.t += dt;
    this.islands.forEach((g, i) => (g.position.y += Math.sin(this.t * 0.4 + i) * dt * 0.12));
    this.updateBow(dt, playing);
    const show = !this.world.menuOpen;
    this.bow.visible = this.bow.visible && show;
    this.targets.forEach((o) => (o.mesh.visible = show));
    if (dt === 0) return;

    if (playing) {
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      this.spawnIn -= dt;
      const p = 1 - this.timeLeft / DURATION;
      if (this.targets.length < 5 + Math.floor(p * 4) && this.spawnIn <= 0) {
        this.spawn();
        this.spawnIn = 0.9 - p * 0.45;
      }
    }

    for (const t of [...this.targets]) {
      if (playing) {
        t.age += dt;
        t.yaw += t.drift * dt;
        if (Math.abs(t.yaw) > (this.world.presenting ? 0.95 : 0.55)) t.drift = -Math.abs(t.drift) * Math.sign(t.yaw);
      }
      const bob = Math.sin(this.t * 1.3 + t.phase) * 0.25;
      t.mesh.position.set(Math.sin(t.yaw) * t.dist, t.y + bob, -Math.cos(t.yaw) * t.dist);
      t.mesh.children[0].rotation.y += dt * 1.2;
      t.mesh.children[1].lookAt(this.world.stage.localToWorld(a.set(0, EYE, 0)));
      const left = t.life - t.age;
      t.mesh.scale.setScalar(Math.min(1, t.age * 3 + (playing ? 0 : 1), Math.max(0.01, left)));
      if (left <= 0) {
        this.world.stage.remove(t.mesh);
        this.targets.splice(this.targets.indexOf(t), 1);
      }
    }

    for (const ar of [...this.arrows]) {
      ar.age += dt;
      a.copy(ar.mesh.position);
      ar.vel.y -= GRAVITY * dt;
      ar.mesh.position.addScaledVector(ar.vel, dt);
      b.copy(ar.mesh.position).sub(ar.vel);
      ar.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(b, ar.mesh.position, up));
      if (ar.live && playing) {
        // Sweep the whole step from tail to tip, so fast arrows can't skip through a crystal
        const tip = ar.mesh.position.clone().addScaledVector(b.copy(ar.vel).normalize(), 0.7);
        const seg = new THREE.Line3(a.clone(), tip);
        const hit = this.targets.find((t) => seg.closestPointToPoint(t.mesh.position, true, b).distanceTo(t.mesh.position) < t.r + 0.14);
        if (hit) {
          ar.live = false;
          this.hits++;
          this.streak++;
          this.bestStreak = Math.max(this.bestStreak, this.streak);
          this.world.left.pulse(0.6, 60);
          this.world.right.pulse(0.6, 60);
          this.shatter(hit, false);
          if (this.streak % 3 === 0 && this.streak <= 12) sound.playComboJingle(this.streak);
        }
      }
      if (!ar.live || ar.age > 3.2) {
        if (ar.live && playing) this.streak = 0;
        this.world.stage.remove(ar.mesh);
        this.arrows.splice(this.arrows.indexOf(ar), 1);
      }
    }
  }

  private updateBow(dt: number, playing: boolean) {
    const w = this.world;
    let bowHand: VRHand;
    let stringHand: VRHand;
    if (w.presenting) {
      bowHand = this.leftHanded ? w.right : w.left;
      stringHand = this.leftHanded ? w.left : w.right;
      this.bow.visible = bowHand.connected;
      const gap = stringHand.pos.distanceTo(bowHand.pos);
      if (!this.drawing && playing && stringHand.connected && stringHand.grabStart && gap < 0.42) {
        this.drawing = true;
        this.lastTick = 0;
        stringHand.pulse(0.4, 30);
      }
      if (this.drawing) {
        this.draw = Math.max(0, Math.min(1, (gap - REST) / MAX_DRAW));
        a.copy(bowHand.pos).sub(stringHand.pos);
        if (a.length() > 0.12) this.aim.copy(a.normalize());
        const tick = Math.floor(this.draw * 10);
        if (tick !== this.lastTick) {
          this.lastTick = tick;
          stringHand.pulse(0.1 + this.draw * 0.4, 14);
          sound.playStretch(this.draw);
        }
      } else this.aim.lerp(bowHand.dir, Math.min(1, dt * 18 + 0.01)).normalize();
      this.orientBow(bowHand.pos, this.aim);
    } else {
      // Preview: hold to draw, release to shoot, aim with the pointer
      stringHand = w.right;
      this.bow.visible = true;
      this.aim.copy(stringHand.dir);
      if (playing && stringHand.grabStart) this.drawing = true;
      if (this.drawing) this.draw = Math.min(1, this.draw + dt * 1.6);
      a.set(0, EYE, 0).addScaledVector(this.aim, 0.75).addScaledVector(up, -0.16);
      a.x += 0.08;
      // The bow sits beside the eye, so aim at what the pointer is on, plus the arrow's drop
      const range = 9;
      const flight = range / (14 + (this.drawing ? this.draw : 1) * 24);
      this.aim.multiplyScalar(range).add(b.set(0, EYE + 0.5 * GRAVITY * flight * flight, 0)).sub(a).normalize();
      this.orientBow(a, this.aim);
    }
    if (!playing) {
      this.drawing = false;
      this.draw = 0;
    }

    const pull = REST + (this.drawing ? this.draw * MAX_DRAW : 0);
    const pos = this.string.geometry.attributes.position as THREE.BufferAttribute;
    pos.setZ(1, pull);
    pos.needsUpdate = true;
    this.nocked.position.z = pull;
    this.nocked.visible = this.drawing || !playing;

    this.guide.visible = this.drawing && this.draw > 0.15;
    if (this.guide.visible) {
      const speed = 14 + this.draw * 24;
      const g = this.guide.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < 16; i++) {
        const tt = ((i + 2) * 0.75) / speed;
        g.setXYZ(i, this.bow.position.x + this.aim.x * speed * tt, this.bow.position.y + this.aim.y * speed * tt - 0.5 * GRAVITY * tt * tt, this.bow.position.z + this.aim.z * speed * tt);
      }
      g.needsUpdate = true;
    }

    if (this.drawing && (stringHand.grabEnd || (!stringHand.grab && !stringHand.connected))) {
      this.drawing = false;
      if (this.draw > 0.15) {
        this.fire(this.bow.position, this.aim, this.draw);
        stringHand.pulse(0.9, 50);
      }
      this.draw = 0;
    }
  }

  hud() {
    return {
      score: this.score,
      timeLeft: this.timeLeft,
      extra: this.multiplier > 1 ? `${this.streak} in a row · x${this.multiplier}` : this.streak ? `${this.streak} in a row` : undefined
    };
  }

  isOver() {
    return this.timeLeft <= 0;
  }

  result() {
    const pct = this.shots ? Math.min(100, Math.round((this.hits / this.shots) * 100)) : 0;
    return {
      title: pct >= 60 && this.hits >= 10 ? 'Sharpshooter!' : "Time's Up!",
      subtitle: `${this.hits} hits from ${this.shots} arrows (${pct}%) · best run ${this.bestStreak}`,
      win: this.hits >= 5
    };
  }
}
