/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Camera + MediaPipe Hands for every screen. Loads the tracker on demand from our own
 * site, works with any camera shape, and keeps games running when there is no camera.
 */

import type { Landmark } from './gestureRecognizer';

interface Options {
  maxHands?: number;
  confidence?: number;
  onResults: (results: any) => void;
  onReady?: () => void;
  onError?: (err: unknown) => void;
  /** Keep calling onResults with an empty frame when there is no camera, for games driven by it. */
  framesWithoutCamera?: boolean;
}

const BASE = '/mediapipe/';
const EMPTY_FRAME = { image: null, multiHandLandmarks: [], multiHandedness: [] };
const scripts = new Map<string, Promise<void>>();

function loadScript(file: string) {
  let p = scripts.get(file);
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const el = document.createElement('script');
      el.src = BASE + file;
      el.onload = () => resolve();
      el.onerror = () => {
        scripts.delete(file);
        el.remove();
        reject(new Error(`Could not load ${file}`));
      };
      document.head.appendChild(el);
    });
    scripts.set(file, p);
  }
  return p;
}

/** Starts tracking and returns a function that stops it and releases the camera. */
export function startHandTracking(video: HTMLVideoElement, opts: Options): () => void {
  let stopped = false;
  let stream: MediaStream | null = null;
  let hands: any = null;
  let raf = 0;
  let idleTimer = 0;
  let sending = false;

  const stopIdle = () => {
    window.clearInterval(idleTimer);
    idleTimer = 0;
  };
  const startIdle = () => {
    if (!opts.framesWithoutCamera || idleTimer || stopped) return;
    idleTimer = window.setInterval(() => opts.onResults(EMPTY_FRAME), 33);
  };
  // Someone who ignores the permission prompt can still play by touch.
  const patience = window.setTimeout(startIdle, 12000);

  const fail = (err: unknown) => {
    if (stopped) return;
    console.warn('Hand tracking unavailable:', err);
    window.clearTimeout(patience);
    opts.onError?.(err);
    startIdle();
  };

  (async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera needs HTTPS and a supported browser');
      const scriptsReady = Promise.all([loadScript('hands.js'), loadScript('drawing_utils.js')]);
      scriptsReady.catch(() => {});
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      if (stopped) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = media;
      media.getVideoTracks()[0]?.addEventListener('ended', () => fail(new Error('Camera disconnected')));
      video.muted = true;
      video.playsInline = true;
      video.srcObject = media;
      await video.play();
      await scriptsReady;
      if (stopped) return;

      hands = new (window as any).Hands({ locateFile: (file: string) => BASE + file });
      hands.setOptions({
        maxNumHands: opts.maxHands ?? 1,
        modelComplexity: 1,
        minDetectionConfidence: opts.confidence ?? 0.55,
        minTrackingConfidence: opts.confidence ?? 0.55
      });
      hands.onResults((results: any) => {
        if (stopped) return;
        window.clearTimeout(patience);
        stopIdle();
        opts.onResults(results);
      });
      opts.onReady?.();

      let lastTime = -1;
      const tick = async () => {
        if (stopped) return;
        raf = requestAnimationFrame(tick);
        if (sending || video.readyState < 2 || video.currentTime === lastTime) return;
        lastTime = video.currentTime;
        sending = true;
        try {
          await hands.send({ image: video });
        } catch (err) {
          cancelAnimationFrame(raf);
          fail(err);
          return;
        } finally {
          sending = false;
          if (stopped) closeHands();
        }
      };
      raf = requestAnimationFrame(tick);
    } catch (err) {
      stream?.getTracks().forEach((t) => t.stop());
      fail(err);
    }
  })();

  // Closing the tracker while it is processing a frame crashes it, so wait for that frame.
  const closeHands = () => {
    const h = hands;
    hands = null;
    try {
      h?.close();
    } catch {}
  };

  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    window.clearTimeout(patience);
    stopIdle();
    stream?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
    if (!sending) closeHands();
  };
}

export interface CoverView {
  /** Part of the camera frame that is visible, in frame pixels. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** The same landmarks, normalised to the visible part. */
  map: (lm: Landmark[]) => Landmark[];
}

/** Fill the screen without stretching: crop the camera frame to the screen's shape. */
export function coverView(frameW: number, frameH: number, screenW: number, screenH: number): CoverView {
  const scale = Math.max(screenW / frameW, screenH / frameH) || 1;
  const sw = screenW / scale;
  const sh = screenH / scale;
  const sx = (frameW - sw) / 2;
  const sy = (frameH - sh) / 2;
  return {
    sx, sy, sw, sh,
    map: (lm) =>
      lm.map((p) => ({
        x: (p.x * frameW - sx) / sw,
        y: (p.y * frameH - sy) / sh,
        z: ((p.z ?? 0) * frameW) / sw
      }))
  };
}

/** Drawing size for a container: real size up to a laptop screen, zoomed beyond that. */
export function worldSize(el: HTMLElement) {
  const zoom = Math.max(1, Math.min(el.clientWidth / 1500, el.clientHeight / 850));
  return { width: Math.round(el.clientWidth / zoom), height: Math.round(el.clientHeight / zoom) };
}
