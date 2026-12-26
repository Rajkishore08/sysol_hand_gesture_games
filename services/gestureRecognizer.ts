/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GestureType, Point } from '../types';

export interface Landmark {
  x: number;
  y: number;
  z?: number;
}

export interface GestureDetectionResult {
  /** Gesture smoothed over the last few camera frames. */
  gesture: GestureType;
  /** Gesture in this frame alone. */
  rawGesture: GestureType;
  confidence: number;
  handPos: Point;
  pinchDist: number;
  /** Thumb-to-index gap relative to palm length, so it works at any distance. */
  pinchRatio: number;
  /** Closed hand in this frame. */
  isFist: boolean;
  isIndexExtended: boolean;
  isMiddleExtended: boolean;
  isRingExtended: boolean;
  isPinkyExtended: boolean;
  isThumbExtended: boolean;
  indexTipPos: Point;
}

/** Finger joint indices, base to tip. */
const FINGERS = {
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20]
} as const;

/** Thumb-to-index gap, as a fraction of palm length, that counts as a pinch. */
const PINCH_RATIO = 0.4;

export class GestureClassifier {
  private lastTriggerTimes: Record<string, number> = {};
  private history: GestureType[] = [];
  private readonly historyLimit = 5;
  private lastLandmarks: Landmark[] | null = null;
  private lastGesture: GestureType = 'idle';

  /**
   * @param aspect camera frame width / height. Landmarks are normalised to the frame,
   *               so without it a hand looks squashed and distances are wrong.
   */
  public classify(
    landmarks: Landmark[],
    canvasWidth: number,
    canvasHeight: number,
    aspect = 16 / 9
  ): GestureDetectionResult {
    // True-proportion 3D points (MediaPipe's z uses the same scale as x). Depth matters:
    // a fist pointed at the camera is foreshortened and unreadable in 2D.
    const pts = landmarks.map((l) => ({ x: l.x * aspect, y: l.y, z: (l.z ?? 0) * aspect }));
    const d = (a: number, b: number) =>
      Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y, pts[a].z - pts[b].z);

    const palm = d(0, 9) || 1e-6;

    const readFinger = ([mcp, pip, dip, tip]: readonly number[]) => {
      // 1 = perfectly straight, about 0.3-0.5 = folded into the palm
      const straightness = d(mcp, tip) / (d(mcp, pip) + d(pip, dip) + d(dip, tip) || 1e-6);
      const reach = d(tip, 0);
      const extended = straightness > 0.8 && reach > d(pip, 0) * 1.08;
      return {
        extended,
        curled: !extended && (straightness < 0.72 || reach < d(pip, 0)),
        // Tip folded back to the palm, not just bent as it is in a pinch
        tucked: !extended && reach < d(mcp, 0) * 1.12
      };
    };
    const index = readFinger(FINGERS.index);
    const middle = readFinger(FINGERS.middle);
    const ring = readFinger(FINGERS.ring);
    const pinky = readFinger(FINGERS.pinky);
    const fingers = [index, middle, ring, pinky];

    const isIndexExtended = index.extended;
    const isMiddleExtended = middle.extended;
    const isRingExtended = ring.extended;
    const isPinkyExtended = pinky.extended;
    const isThumbExtended = d(4, 0) > d(2, 0) * 1.2;

    // Closed hand: index folded in, no finger out, and at most one finger only loosely curled.
    const isClosed =
      index.tucked && !fingers.some((f) => f.extended) && fingers.filter((f) => f.curled || f.tucked).length >= 3;

    // Thumbs up: the thumb stands well clear of the knuckles and above them. In a fist it rests
    // on the fingers. On sample photos clearance is about 0.9 palm for thumbs up, 0.2 for a fist.
    const thumbClear = Math.min(d(4, 5), d(4, 6), d(4, 7), d(4, 10)) / palm;
    const thumbAbove = (Math.min(pts[5].y, pts[6].y) - pts[4].y) / palm;
    const isThumbUp = isClosed && thumbClear > 0.55 && thumbAbove > 0.15;
    const isFist = isClosed && !isThumbUp;

    const thumbTip = landmarks[4];
    const indexTip = landmarks[8];
    const pinchDist = Math.hypot(indexTip.x - thumbTip.x, indexTip.y - thumbTip.y);
    const pinchRatio = Math.hypot(pts[8].x - pts[4].x, pts[8].y - pts[4].y) / palm;

    const handPos: Point = {
      x: ((indexTip.x + thumbTip.x) / 2) * canvasWidth,
      y: ((indexTip.y + thumbTip.y) / 2) * canvasHeight
    };
    const indexTipPos: Point = { x: indexTip.x * canvasWidth, y: indexTip.y * canvasHeight };

    let rawGesture: GestureType = 'idle';
    let confidence = 0.8;

    // Closed hand comes first: in a fist the thumb sits next to the index tip and looks like a pinch.
    if (isThumbUp) {
      rawGesture = 'thumbs_up';
      confidence = 0.9;
    } else if (isFist) {
      rawGesture = 'fist';
      confidence = 0.92;
    } else if (pinchRatio < PINCH_RATIO) {
      rawGesture = 'pinch';
      confidence = 1 - pinchRatio / PINCH_RATIO;
    } else if (isIndexExtended && isMiddleExtended && !isRingExtended && !isPinkyExtended) {
      rawGesture = 'peace';
      confidence = 0.95;
    } else if (isThumbExtended && isIndexExtended && isMiddleExtended && isRingExtended && isPinkyExtended) {
      rawGesture = 'open_palm';
      confidence = 0.95;
    } else if (isIndexExtended && !isMiddleExtended && !isRingExtended && !isPinkyExtended) {
      rawGesture = 'pointing';
      confidence = 0.85;
    }

    // Smooth over camera frames. The games draw faster than the camera delivers, so the
    // same landmarks can arrive several times; count each frame once.
    if (landmarks !== this.lastLandmarks) {
      this.lastLandmarks = landmarks;
      this.history.push(rawGesture);
      if (this.history.length > this.historyLimit) this.history.shift();
      const need = Math.ceil(this.historyLimit / 2);
      const winner = this.history.find((g) => this.history.filter((h) => h === g).length >= need);
      this.lastGesture = winner ?? rawGesture;
    }

    return {
      gesture: this.lastGesture,
      rawGesture,
      confidence,
      handPos,
      pinchDist,
      pinchRatio,
      isFist,
      isIndexExtended,
      isMiddleExtended,
      isRingExtended,
      isPinkyExtended,
      isThumbExtended,
      indexTipPos
    };
  }

  public canTrigger(actionKey: string, cooldownMs = 800): boolean {
    const now = performance.now();
    const last = this.lastTriggerTimes[actionKey] || 0;
    if (now - last >= cooldownMs) {
      this.lastTriggerTimes[actionKey] = now;
      return true;
    }
    return false;
  }
}
