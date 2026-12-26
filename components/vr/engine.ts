/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shared engine for Sysol VR games (WebXR, built for Meta Quest 2).
 * Owns the 3D scene, the headset session, both hands (Touch controllers or bare hands),
 * in-headset menus, scoreboard, particles, and a mouse / touch preview for flat screens.
 *
 * Games work in "stage" space: the player stands at x=0, z=0 looking along -z, with eyes
 * at y=1.6 whatever their real height or direction, because the stage moves to fit them.
 */

import * as THREE from 'three';
import { sound } from '../../services/soundService';

export const EYE = 1.6;

export interface VRHand {
  side: 'left' | 'right';
  connected: boolean;
  /** Tracked fingers rather than a controller. */
  bare: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  /** Where the hand points. */
  dir: THREE.Vector3;
  /** Trigger, grip or pinch held. */
  grab: boolean;
  grabStart: boolean;
  grabEnd: boolean;
  pulse: (strength: number, ms: number) => void;
}

export interface VRHud {
  score: number;
  timeLeft: number;
  extra?: string;
}

export interface VRResult {
  title: string;
  subtitle: string;
  win: boolean;
  score: number;
}

export interface VRGame {
  /** Seconds in a round. */
  readonly duration: number;
  build(world: VRWorld): void;
  reset(): void;
  update(dt: number, playing: boolean): void;
  hud(): VRHud;
  isOver(): boolean;
  result(): Omit<VRResult, 'score'>;
  /** Preview only: where the pointer's hand is, given the pointer ray. */
  previewHand?(origin: THREE.Vector3, dir: THREE.Vector3, out: THREE.Vector3): void;
  previewCamera?: { z: number; pitch: number; pan: number };
}

export interface BoardButton {
  label: string;
  color: string;
  action: () => void;
}

export type VRPhase = 'lobby' | 'countdown' | 'play' | 'results';

interface Rig extends VRHand {
  ray: THREE.Group;
  grip: THREE.Group;
  joints: any;
  source: any;
  held: Set<string>;
  wasGrab: boolean;
  tapped: boolean;
  last: THREE.Vector3;
  line: THREE.Line;
  model: THREE.Group;
  dots: THREE.InstancedMesh;
  hover: number;
}

const FONT = 'Roboto, system-ui, sans-serif';
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const m1 = new THREE.Matrix4();

/** A flat sign drawn with canvas 2D. Redraws only when its key changes. */
export class Panel {
  mesh: THREE.Mesh;
  private canvas = document.createElement('canvas');
  private texture: THREE.CanvasTexture;
  private key = '';
  constructor(public w: number, public h: number, private px = 512) {
    this.canvas.width = Math.round(w * px);
    this.canvas.height = Math.round(h * px);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false, fog: false })
    );
  }
  draw(key: string, paint: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
    if (key === this.key) return;
    this.key = key;
    const c = this.canvas.getContext('2d')!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.scale(this.px, this.px); // paint in metres
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    paint(c, this.w, this.h);
    this.texture.needsUpdate = true;
  }
}

export function text(c: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color = '#fff', weight = 900, maxW?: number) {
  c.fillStyle = color;
  // Canvas fonts misbehave below 1px, so draw in millimetres
  c.save();
  c.scale(0.001, 0.001);
  c.font = `${weight} ${size * 1000}px ${FONT}`;
  c.fillText(s, x * 1000, y * 1000, maxW ? maxW * 1000 : undefined);
  c.restore();
}

function card(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fillStyle = fill;
  c.fill();
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = 0.008;
    c.stroke();
  }
}

/** Pooled glowing particles. One draw call. */
class Sparks {
  points: THREE.Points;
  private n = 420;
  private pos = new Float32Array(this.n * 3);
  private col = new Float32Array(this.n * 3);
  private vel = new Float32Array(this.n * 3);
  private base = new Float32Array(this.n * 3);
  private life = new Float32Array(this.n);
  private next = 0;
  constructor() {
    const g = new THREE.BufferGeometry();
    this.pos.fill(-999);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(
      g,
      new THREE.PointsMaterial({ size: 0.09, map: dotTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    );
    this.points.frustumCulled = false;
  }
  burst(at: THREE.Vector3, color: string, count = 24, speed = 2) {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const k = this.next;
      this.next = (this.next + 1) % this.n;
      v1.randomDirection().multiplyScalar(speed * (0.3 + Math.random() * 0.7));
      this.pos.set([at.x, at.y, at.z], k * 3);
      this.vel.set([v1.x, v1.y, v1.z], k * 3);
      this.base.set([c.r, c.g, c.b], k * 3);
      this.life[k] = 0.5 + Math.random() * 0.5;
    }
  }
  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const a = Math.max(0, this.life[i]);
      for (let j = 0; j < 3; j++) {
        const k = i * 3 + j;
        this.pos[k] = this.life[i] <= 0 ? -999 : this.pos[k] + this.vel[k] * dt;
        this.vel[k] *= 1 - 1.5 * dt;
        this.col[k] = this.base[k] * Math.min(1, a * 2);
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}

let dot: THREE.CanvasTexture | null = null;
export function dotTexture() {
  if (dot) return dot;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  dot = new THREE.CanvasTexture(c);
  return dot;
}

export function skyDome(stops: [number, string][]) {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 0, 256);
  stops.forEach(([at, col]) => g.addColorStop(at, col));
  x.fillStyle = g;
  x.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.SphereGeometry(180, 24, 16), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, depthWrite: false }));
  m.renderOrder = -10;
  return m;
}

export class VRWorld {
  scene = new THREE.Scene();
  stage = new THREE.Group();
  camera = new THREE.PerspectiveCamera(70, 1, 0.05, 400);
  renderer: THREE.WebGLRenderer;
  sparks = new Sparks();
  phase: VRPhase = 'lobby';
  left: VRHand;
  right: VRHand;
  accent: string;
  time = 0;
  /** The headset's picture is in front of someone's eyes right now. */
  worn = false;

  onPhase?: (p: VRPhase) => void;
  onResult?: (r: VRResult) => void;
  onHud?: (h: VRHud) => void;
  onSession?: (active: boolean) => void;
  onExit?: () => void;
  /** Extra buttons for the in-headset lobby, e.g. left-handed mode. */
  lobbyButtons: () => BoardButton[] = () => [];

  private rigs: Rig[] = [];
  private last = 0;
  private countdownAt = 0;
  private lastCount = 0;
  private resultsAt = 0;
  private hudAt = 0;
  private recenterIn = -1;
  private ro: ResizeObserver;
  private pointer = { x: 0, y: 0, down: false, seen: false };
  private pointerRay = new THREE.Raycaster();
  private board = new THREE.Group();
  private boardPanel = new Panel(1.5, 0.95);
  private hudPanel = new Panel(1.5, 0.34);
  private countPanel = new Panel(0.7, 0.5);
  private buttons: { panel: Panel; def: BoardButton; index: number }[] = [];
  private popups: { panel: Panel; life: number }[] = [];
  private popupIndex = 0;
  private boardRay = new THREE.Raycaster();
  private disposed = false;

  constructor(
    private container: HTMLElement,
    private game: VRGame,
    private info: { title: string; tagline: string; accent: string; steps: string[] }
  ) {
    this.accent = info.accent;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');
    const el = this.renderer.domElement;
    el.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;transform:none;touch-action:none;display:block';
    container.prepend(el);

    this.scene.add(this.stage, new THREE.HemisphereLight(0xdbeafe, 0x312e81, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(2, 5, 3);
    this.stage.add(sun, this.sparks.points, this.board, this.hudPanel.mesh, this.countPanel.mesh);

    for (let i = 0; i < 2; i++) this.rigs.push(this.makeRig(i));
    this.left = this.rigs[0];
    this.right = this.rigs[1];
    for (let i = 0; i < 8; i++) {
      const panel = new Panel(0.8, 0.22, 320);
      panel.mesh.visible = false;
      panel.mesh.renderOrder = 5;
      this.stage.add(panel.mesh);
      this.popups.push({ panel, life: 0 });
    }

    this.board.position.set(0, EYE + 0.05, -1.7);
    this.board.add(this.boardPanel.mesh);
    this.hudPanel.mesh.position.set(0, EYE + 1.05, -3);
    this.hudPanel.mesh.scale.setScalar(1.4);
    this.countPanel.mesh.position.set(0, EYE, -2);
    this.countPanel.mesh.renderOrder = 6;

    game.build(this);
    game.reset();
    this.showLobby();

    this.ro = new ResizeObserver(this.resize);
    this.ro.observe(container);
    this.resize();
    el.addEventListener('pointermove', this.onPointer);
    el.addEventListener('pointerdown', this.onPointer);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.renderer.xr.addEventListener('sessionstart', this.sessionStart);
    this.renderer.xr.addEventListener('sessionend', this.sessionEnd);
    this.renderer.setAnimationLoop(this.frame);
  }

  /** A menu is up in the headset: games hide anything that could float in front of it. */
  get menuOpen() {
    return this.presenting && (this.phase === 'lobby' || this.phase === 'results');
  }

  get presenting() {
    return this.renderer.xr.isPresenting;
  }

  // --- Session ------------------------------------------------------------
  async enterVR() {
    const xr = (navigator as any).xr;
    const session = await xr.requestSession('immersive-vr', {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['hand-tracking']
    });
    if (this.disposed) {
      session.end();
      return;
    }
    await this.renderer.xr.setSession(session);
    this.renderer.xr.setFoveation(1);
  }

  exitVR() {
    this.renderer.xr.getSession()?.end().catch(() => {});
  }

  private sessionStart = () => {
    this.game.reset();
    this.setPhase('lobby');
    this.showLobby();
    this.recenterIn = 12; // give head tracking a moment to settle
    this.onSession?.(true);
  };

  private sessionEnd = () => {
    this.stage.position.set(0, 0, 0);
    this.stage.rotation.set(0, 0, 0);
    this.worn = false;
    this.rigs.forEach((r) => {
      r.held.clear();
      r.connected = false;
      r.model.visible = r.dots.visible = r.line.visible = false;
    });
    this.resize();
    // A half-played round can't carry on flat, so go back to the start; results stay.
    if (this.phase !== 'results') {
      this.game.reset();
      this.setPhase('lobby');
      this.showLobby();
    }
    this.onSession?.(false);
  };

  /** Move the stage so the player is at its centre, facing its front, at the right height. */
  recenter() {
    if (!this.presenting) return;
    const cam = this.renderer.xr.getCamera();
    cam.getWorldPosition(v1);
    cam.getWorldDirection(v2);
    if (!Number.isFinite(v1.x) || v1.lengthSq() === 0) return;
    this.stage.position.set(v1.x, Math.max(0.7, v1.y) - EYE, v1.z);
    this.stage.rotation.set(0, Math.atan2(-v2.x, -v2.z), 0);
    this.stage.updateMatrixWorld(true);
  }

  // --- Round flow ---------------------------------------------------------
  private setPhase(p: VRPhase) {
    this.phase = p;
    this.onPhase?.(p);
  }

  start = () => {
    if (this.phase === 'countdown' || this.phase === 'play') return;
    this.recenter();
    this.game.reset();
    this.board.visible = false;
    this.setButtons([]);
    this.countdownAt = this.time;
    this.lastCount = 4;
    this.setPhase('countdown');
  };

  private finish() {
    const r: VRResult = { ...this.game.result(), score: this.game.hud().score };
    this.resultsAt = this.time;
    this.setPhase('results');
    if (r.win) sound.playVictoryFanfare();
    else sound.playStrike();
    this.onResult?.(r);
  }

  /** In-headset results; `rows` is the leaderboard after the score was saved. */
  showResults(r: VRResult, stars: number, rows: { name: string; score: number; me: boolean }[]) {
    this.board.visible = true;
    this.boardPanel.draw(`results-${this.time}`, (c, w, h) => {
      card(c, 0.01, 0.01, w - 0.02, h - 0.02, 0.06, 'rgba(8,12,24,0.94)', this.accent);
      text(c, r.title, 0.42, 0.13, 0.08, '#fff', 900, 0.74);
      text(c, r.score.toLocaleString(), 0.42, 0.33, 0.17, this.accent);
      text(c, '★'.repeat(stars) + '☆'.repeat(3 - stars), 0.42, 0.52, 0.12, '#fbbf24');
      text(c, r.subtitle, 0.42, 0.66, 0.036, '#cbd5e1', 500, 0.74);
      text(c, 'TOP PLAYERS', 1.13, 0.12, 0.036, '#94a3b8', 700);
      rows.slice(0, 5).forEach((e, i) => {
        const y = 0.22 + i * 0.1;
        if (e.me) card(c, 0.85, y - 0.045, 0.57, 0.09, 0.02, 'rgba(255,255,255,0.14)');
        c.textAlign = 'left';
        text(c, `${i + 1}. ${e.name}`, 0.87, y, 0.042, e.me ? '#fff' : '#cbd5e1', 700, 0.34);
        c.textAlign = 'right';
        text(c, e.score.toLocaleString(), 1.4, y, 0.042, '#fff', 700, 0.2);
        c.textAlign = 'center';
      });
    });
    this.setButtons([
      { label: 'Play again', color: this.accent, action: this.start },
      { label: 'Exit VR', color: '#94a3b8', action: () => { this.exitVR(); this.onExit?.(); } }
    ]);
  }

  showLobby() {
    this.board.visible = true;
    this.boardPanel.draw(`lobby-${this.time}`, (c, w, h) => {
      card(c, 0.01, 0.01, w - 0.02, h - 0.02, 0.06, 'rgba(8,12,24,0.94)', this.accent);
      text(c, 'SYSOL VR · BY GENTECH', w / 2, 0.1, 0.034, '#94a3b8', 700);
      text(c, this.info.title, w / 2, 0.21, 0.11);
      text(c, this.info.tagline, w / 2, 0.33, 0.042, '#cbd5e1', 500, w - 0.16);
      this.info.steps.forEach((s, i) => {
        const y = 0.45 + i * 0.105;
        card(c, 0.09, y - 0.043, w - 0.18, 0.088, 0.025, 'rgba(255,255,255,0.07)');
        text(c, s, w / 2, y, 0.042, '#fff', 700, w - 0.24);
      });
    });
    this.setButtons([{ label: 'Start', color: this.accent, action: this.start }, ...this.lobbyButtons()]);
  }

  private setButtons(defs: BoardButton[]) {
    this.buttons.forEach((b) => {
      this.board.remove(b.panel.mesh);
      disposeObject(b.panel.mesh);
    });
    const w = 0.52;
    this.buttons = defs.map((def, index) => {
      const panel = new Panel(w, 0.17, 420);
      panel.mesh.position.set((index - (defs.length - 1) / 2) * (w + 0.05), -0.6, 0.02);
      this.board.add(panel.mesh);
      return { panel, def, index };
    });
    this.rigs.forEach((r) => (r.hover = -1));
    this.paintButtons();
  }

  private paintButtons() {
    this.buttons.forEach((b) => {
      const hot = this.rigs.some((r) => r.hover === b.index);
      b.panel.draw(`${b.def.label}-${hot}`, (c, w, h) => {
        card(c, 0.01, 0.01, w - 0.02, h - 0.02, 0.07, hot ? '#ffffff' : b.def.color);
        text(c, b.def.label, w / 2, h / 2 + 0.004, 0.062, '#05070c', 900, w - 0.08);
      });
      b.panel.mesh.scale.setScalar(hot ? 1.08 : 1);
    });
  }

  /** Floating score text at a point in the stage. */
  popup(at: THREE.Vector3, message: string, color = '#fff', size = 1) {
    const p = this.popups[this.popupIndex];
    this.popupIndex = (this.popupIndex + 1) % this.popups.length;
    p.life = 1.1;
    p.panel.draw(`${message}-${color}`, (c, w, h) => {
      c.shadowColor = 'rgba(0,0,0,0.9)';
      c.shadowBlur = 12;
      text(c, message, w / 2, h / 2, 0.12, color, 900, w);
      c.shadowBlur = 0;
    });
    const m = p.panel.mesh;
    m.visible = true;
    m.position.copy(at);
    // Same apparent size near or far
    m.scale.setScalar(Math.max(0.28, at.distanceTo(v1.set(0, EYE, 0)) * 0.3) * size);
  }

  // --- Hands --------------------------------------------------------------
  private makeRig(i: number): Rig {
    const xr = this.renderer.xr;
    const ray = xr.getController(i);
    const grip = xr.getControllerGrip(i);
    const joints = xr.getHand(i);
    this.scene.add(ray, grip, joints);

    // Simple controller body, so nothing has to be downloaded
    const model = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 0.07, 4, 10), new THREE.MeshLambertMaterial({ color: 0xe2e8f0 }));
    body.rotation.x = Math.PI / 2;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.005, 6, 20), new THREE.MeshBasicMaterial({ color: this.accent }));
    ring.position.z = -0.055;
    model.add(body, ring);
    model.visible = false;
    grip.add(model);

    const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshLambertMaterial({ color: 0xbae6fd, emissive: 0x155e75 }), 25);
    dots.frustumCulled = false;
    dots.visible = false;
    this.scene.add(dots);

    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
      new THREE.LineBasicMaterial({ color: this.accent, transparent: true, opacity: 0.8 })
    );
    line.visible = false;
    ray.add(line);

    const rig: Rig = {
      side: i === 0 ? 'left' : 'right',
      connected: false, bare: false,
      pos: new THREE.Vector3(i ? 0.25 : -0.25, 1.2, -0.3), vel: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1),
      grab: false, grabStart: false, grabEnd: false,
      ray, grip, joints, source: null, held: new Set(), wasGrab: false, tapped: false, last: new THREE.Vector3(),
      line, model, dots, hover: -1,
      pulse: (strength, ms) => {
        try {
          rig.source?.gamepad?.hapticActuators?.[0]?.pulse?.(strength, ms);
        } catch {}
      }
    };
    const on = (name: string, fn: (e: any) => void) => (ray as any).addEventListener(name, fn);
    on('connected', (e) => {
      if (e.data.targetRayMode !== 'tracked-pointer') return;
      rig.source = e.data;
      rig.connected = true;
      rig.bare = !!e.data.hand;
      rig.held.clear();
      if (e.data.handedness === 'left' || e.data.handedness === 'right') rig.side = e.data.handedness;
      this.assignSides();
    });
    on('disconnected', () => {
      rig.connected = false;
      rig.source = null;
      rig.held.clear();
      model.visible = dots.visible = line.visible = false;
    });
    on('selectstart', () => { rig.held.add('trigger'); rig.tapped = true; });
    on('selectend', () => rig.held.delete('trigger'));
    on('squeezestart', () => { rig.held.add('grip'); rig.tapped = true; });
    on('squeezeend', () => rig.held.delete('grip'));
    return rig;
  }

  private assignSides() {
    const [a, b] = this.rigs;
    const leftRig = a.connected && a.side === 'left' ? a : b.connected && b.side === 'left' ? b : a.connected && a.side === 'right' ? b : a;
    this.left = leftRig;
    this.right = leftRig === a ? b : a;
  }

  private updateHands(dt: number) {
    this.stage.updateMatrixWorld();
    this.stage.getWorldQuaternion(q1).invert();
    for (const r of this.rigs) {
      if (this.presenting) {
        if (r.connected) {
          let world = r.grip.visible ? r.grip.getWorldPosition(v1) : r.ray.getWorldPosition(v1);
          const j = r.joints.joints;
          if (r.bare && j?.['index-finger-tip'] && j['thumb-tip']) {
            world = j['index-finger-tip'].getWorldPosition(v1).add(j['thumb-tip'].getWorldPosition(v2)).multiplyScalar(0.5);
          }
          r.pos.copy(this.stage.worldToLocal(world));
          r.ray.getWorldDirection(r.dir).negate().applyQuaternion(q1);
        }
      } else if (r === this.right) {
        const ray = this.pointerRay.ray;
        this.pointerRay.setFromCamera(v2.set(this.pointer.x, this.pointer.y, 0) as any, this.camera);
        r.dir.copy(ray.direction);
        if (this.game.previewHand) this.game.previewHand(ray.origin, ray.direction, r.pos);
        else r.pos.copy(ray.origin).addScaledVector(ray.direction, 0.6);
        r.connected = this.pointer.seen;
        if (this.pointer.down) r.held.add('pointer');
        else r.held.delete('pointer');
      } else r.connected = false;

      if (dt > 0) {
        v1.copy(r.pos).sub(r.last).divideScalar(dt);
        // Tracking jumps aren't throws
        if (v1.length() < 12) r.vel.lerp(v1, Math.min(1, dt * 22));
        r.last.copy(r.pos);
      }
      // A quick tap can start and end between frames; still count it once
      r.grab = r.held.size > 0 || r.tapped;
      r.tapped = false;
      r.grabStart = r.grab && !r.wasGrab;
      r.grabEnd = !r.grab && r.wasGrab;
      r.wasGrab = r.grab;

      if (this.presenting) this.drawHand(r);
    }
  }

  private drawHand(r: Rig) {
    r.model.visible = r.connected && !r.bare;
    r.dots.visible = r.connected && r.bare;
    if (r.dots.visible) {
      let i = 0;
      for (const joint of Object.values(r.joints.joints || {}) as any[]) {
        const s = joint.visible ? joint.jointRadius || 0.008 : 0;
        m1.makeScale(s, s, s).setPosition(joint.getWorldPosition(v1));
        r.dots.setMatrixAt(i++, m1);
        if (i === 25) break;
      }
      r.dots.count = i;
      r.dots.instanceMatrix.needsUpdate = true;
    }
  }

  /** Point-and-press menus in the headset. */
  private updateBoard() {
    const active = this.presenting && this.board.visible && this.buttons.length > 0;
    let changed = false;
    let pressed: BoardButton | null = null;
    for (const r of this.rigs) {
      r.line.visible = active && r.connected;
      let hover = -1;
      if (active && r.connected) {
        r.ray.getWorldPosition(v1);
        r.ray.getWorldDirection(v2).negate();
        this.boardRay.set(v1, v2);
        const hit = this.boardRay.intersectObjects([this.boardPanel.mesh, ...this.buttons.map((b) => b.panel.mesh)], false)[0];
        r.line.scale.z = hit ? hit.distance : 3;
        hover = hit ? this.buttons.findIndex((b) => b.panel.mesh === hit.object) : -1;
      }
      if (hover !== r.hover) {
        r.hover = hover;
        changed = true;
        if (hover >= 0) r.pulse(0.3, 20);
      }
      const locked = this.phase === 'results' && this.time - this.resultsAt < 1.2;
      if (active && hover >= 0 && r.grabStart && !locked) pressed = this.buttons[hover].def;
    }
    if (changed) this.paintButtons();
    if (pressed) {
      sound.playGestureActivate('thumbs_up');
      pressed.action();
    }
  }

  // --- Loop ---------------------------------------------------------------
  private frame = (now: number) => {
    const raw = (now - this.last) / 1000;
    this.last = now;
    const session = this.renderer.xr.getSession() as any;
    this.worn = this.presenting && session?.visibilityState === 'visible';
    // The Quest menu is open or the headset is off: freeze the round
    const frozen = this.presenting && !this.worn;
    const dt = frozen ? 0 : Math.max(0, Math.min(0.05, raw));
    this.time += dt;

    if (this.presenting && this.recenterIn >= 0 && this.worn) {
      if (this.recenterIn === 0) this.recenter();
      this.recenterIn--;
    }
    if (!this.presenting) this.updatePreviewCamera(dt);
    this.updateHands(dt);
    this.updateBoard();

    if (this.phase === 'countdown') {
      const n = Math.ceil(3 - (this.time - this.countdownAt));
      if (n !== this.lastCount) {
        this.lastCount = n;
        if (n > 0) {
          sound.playGestureActivate('fist');
          this.countPanel.draw(String(n), (c, w, h) => text(c, String(n), w / 2, h / 2, 0.42, this.accent));
        } else {
          sound.playSwish(1.4);
          this.setPhase('play');
        }
      }
    }
    this.countPanel.mesh.visible = this.phase === 'countdown';

    this.game.update(dt, this.phase === 'play');
    if (this.phase === 'play' && this.game.isOver()) this.finish();

    this.sparks.update(dt);
    for (const p of this.popups) {
      if (p.life <= 0) continue;
      p.life -= dt;
      const m = p.panel.mesh;
      m.position.y += dt * 0.35 * m.scale.x;
      m.lookAt(this.stage.localToWorld(v1.set(0, EYE, 0)));
      (m.material as THREE.MeshBasicMaterial).opacity = Math.min(1, p.life * 2);
      if (p.life <= 0) m.visible = false;
    }

    const h = this.game.hud();
    this.hudPanel.mesh.visible = this.presenting && this.phase !== 'lobby' && this.phase !== 'results';
    if (this.hudPanel.mesh.visible) {
      const secs = Math.ceil(h.timeLeft);
      this.hudPanel.draw(`${h.score}-${secs}-${h.extra}`, (c, w, hh) => {
        card(c, 0.01, 0.01, w - 0.02, hh - 0.02, 0.06, 'rgba(8,12,24,0.8)', this.accent);
        text(c, h.score.toLocaleString(), 0.4, 0.13, 0.13);
        text(c, `${secs}s`, 1.1, 0.13, 0.13, secs <= 10 ? '#fb7185' : this.accent);
        if (h.extra) text(c, h.extra, w / 2, 0.27, 0.05, '#fde68a', 700, w - 0.1);
      });
    }
    if (now - this.hudAt > 100) {
      this.hudAt = now;
      this.onHud?.(h);
    }
    this.board.visible = this.board.visible && this.phase !== 'countdown' && this.phase !== 'play';
    this.boardPanel.mesh.visible = this.presenting; // flat screens use the page's own cards
    this.buttons.forEach((b) => (b.panel.mesh.visible = this.presenting));

    this.renderer.render(this.scene, this.camera);
  };

  // --- Flat-screen preview --------------------------------------------------
  private updatePreviewCamera(dt: number) {
    const p = this.game.previewCamera ?? { z: 0, pitch: 0, pan: 0.4 };
    const yaw = -this.pointer.x * p.pan;
    this.camera.position.set(0, EYE, p.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y += (yaw - this.camera.rotation.y) * Math.min(1, dt * 5);
    this.camera.rotation.x = p.pitch + this.pointer.y * p.pan * 0.3;
    this.camera.rotation.z = 0;
    this.camera.updateMatrixWorld();
  }

  private onPointer = (e: PointerEvent) => {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    this.pointer.y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    this.pointer.seen = true;
    if (e.type === 'pointerdown') this.pointer.down = true;
  };
  private onPointerUp = () => {
    this.pointer.down = false;
  };

  private resize = () => {
    if (this.presenting) return;
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Always show at least 75° across, so nothing is cut off on upright phones
    const minAcross = THREE.MathUtils.degToRad(75);
    const vertical = 2 * Math.atan(Math.tan(minAcross / 2) / this.camera.aspect);
    this.camera.fov = Math.min(105, Math.max(62, THREE.MathUtils.radToDeg(vertical)));
    this.camera.updateProjectionMatrix();
  };

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.renderer.xr.removeEventListener('sessionstart', this.sessionStart);
    this.renderer.xr.removeEventListener('sessionend', this.sessionEnd);
    this.exitVR();
    this.ro.disconnect();
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    disposeObject(this.scene);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

export function disposeObject(root: THREE.Object3D) {
  root.traverse((o: any) => {
    o.geometry?.dispose?.();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    mats.forEach((m: any) => {
      if (m.map && m.map !== dot) m.map.dispose();
      m.dispose();
    });
  });
}
