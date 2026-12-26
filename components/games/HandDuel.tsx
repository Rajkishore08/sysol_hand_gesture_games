/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sysol Hand Duel: rock-paper-scissors against an AI that learns your habits.
 * ✊ rock · 🖐️ paper · ✌️ scissors. First to 3 round wins takes the match.
 */

import React from 'react';
import GestureGameShell, { FrameInput, GestureGame, HudState } from '../gesture/GestureGameShell';
import { Fx } from '../gesture/fx';
import { GestureType } from '../../types';
import { sound } from '../../services/soundService';

type Move = 'rock' | 'paper' | 'scissors';
type Phase = 'ready' | 'countdown' | 'capture' | 'reveal';

const ACCENT = '#fbbf24';
const WIN_ROUNDS = 3;
const MOVES: Move[] = ['rock', 'paper', 'scissors'];
const EMOJI: Record<Move, string> = { rock: '✊', paper: '🖐️', scissors: '✌️' };
const BEATS: Record<Move, Move> = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
const COUNTER: Record<Move, Move> = { rock: 'paper', paper: 'scissors', scissors: 'rock' };
const BEAT_SECONDS = 0.55;
const CHANT = ['ROCK', 'PAPER', 'SCISSORS', 'SHOOT!'];

function gestureToMove(g: GestureType | undefined): Move | null {
  if (g === 'fist' || g === 'thumbs_up') return 'rock';
  if (g === 'open_palm') return 'paper';
  if (g === 'peace') return 'scissors';
  return null;
}

class HandDuelGame implements GestureGame {
  W = 800;
  H = 600;
  phase: Phase = 'ready';
  phaseAt = 0;
  time = 0;
  playerWins = 0;
  cpuWins = 0;
  round = 1;
  score = 0;
  streak = 0;
  history: Move[] = [];
  votes: Record<Move, number> = { rock: 0, paper: 0, scissors: 0 };
  pickedByTap: Move | null = null;
  playerMove: Move | null = null;
  cpuMove: Move | null = null;
  outcome: 'win' | 'lose' | 'draw' | 'none' = 'none';
  readyHold = 0;
  over = false;
  fx = new Fx();
  lastBeat = -1;

  reset(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.phase = 'ready';
    this.phaseAt = this.time;
    this.playerWins = this.cpuWins = this.score = this.streak = 0;
    this.round = 1;
    this.history = [];
    this.playerMove = this.cpuMove = null;
    this.outcome = 'none';
    this.readyHold = 0;
    this.over = false;
    this.fx.clear();
  }

  setPhase(p: Phase) {
    this.phase = p;
    this.phaseAt = this.time;
    this.lastBeat = -1;
  }

  /** AI: mostly random, but leans on your favourite recent move and on "repeat after a win". */
  chooseCpuMove(): Move {
    const recent = this.history.slice(-6);
    if (recent.length >= 2 && Math.random() < 0.45) {
      const counts: Record<Move, number> = { rock: 0, paper: 0, scissors: 0 };
      recent.forEach((m, i) => (counts[m] += 1 + i * 0.3));
      if (this.outcome === 'win' && this.playerMove) counts[this.playerMove] += 1.5;
      const fav = MOVES.reduce((a, b) => (counts[a] >= counts[b] ? a : b));
      return COUNTER[fav];
    }
    return MOVES[Math.floor(Math.random() * 3)];
  }

  buttonRects() {
    const size = Math.min(92, this.W / 5);
    const gap = 16;
    const total = size * 3 + gap * 2;
    const x0 = (this.W - total) / 2;
    const y = this.H - size - 70;
    return MOVES.map((m, i) => ({ move: m, x: x0 + i * (size + gap), y, w: size, h: size }));
  }

  tappedMove(input: FrameInput): Move | null {
    if (!input.tap) return null;
    for (const b of this.buttonRects()) {
      if (input.tap.x >= b.x && input.tap.x <= b.x + b.w && input.tap.y >= b.y && input.tap.y <= b.y + b.h) return b.move;
    }
    return null;
  }

  update(ctx: CanvasRenderingContext2D, W: number, H: number, dt: number, now: number, input: FrameInput) {
    this.W = W;
    this.H = H;
    this.time += dt;
    const since = this.time - this.phaseAt;
    const live = gestureToMove(input.primary?.gesture);
    const tapped = dt > 0 ? this.tappedMove(input) : null;

    if (dt > 0 && !this.over) {
      if (this.phase === 'ready') {
        // Start with a held fist, or by tapping any move button.
        if (live === 'rock') this.readyHold += dt;
        else this.readyHold = Math.max(0, this.readyHold - dt * 2);
        if (this.readyHold > 0.6 || tapped || (input.tap && !input.primary)) {
          this.readyHold = 0;
          this.pickedByTap = tapped;
          this.votes = { rock: 0, paper: 0, scissors: 0 };
          this.setPhase('countdown');
        }
      } else if (this.phase === 'countdown') {
        const beat = Math.floor(since / BEAT_SECONDS);
        if (beat !== this.lastBeat && beat < 4) {
          this.lastBeat = beat;
          if (beat < 3) sound.playGestureActivate('fist');
          else sound.playSwish(1.4);
        }
        if (tapped) this.pickedByTap = tapped;
        if (beat >= 3) {
          this.votes = { rock: 0, paper: 0, scissors: 0 };
          this.setPhase('capture');
        }
      } else if (this.phase === 'capture') {
        if (live) this.votes[live] += dt;
        if (tapped) this.pickedByTap = tapped;
        if (since > 0.55) this.resolve();
      } else if (this.phase === 'reveal') {
        if (since > 2.1) {
          if (this.playerWins >= WIN_ROUNDS || this.cpuWins >= WIN_ROUNDS) {
            this.over = true;
          } else {
            this.pickedByTap = null;
            this.setPhase('countdown');
          }
        }
      }
    }

    this.draw(ctx, W, H, dt, now, live, input);
  }

  resolve() {
    const voted = MOVES.reduce((a, b) => (this.votes[a] >= this.votes[b] ? a : b));
    const player: Move | null = this.pickedByTap ?? (this.votes[voted] > 0.08 ? voted : null);
    this.cpuMove = this.chooseCpuMove();
    this.playerMove = player;
    if (!player) {
      this.outcome = 'none';
      sound.playStrike();
    } else {
      this.history.push(player);
      if (player === this.cpuMove) {
        this.outcome = 'draw';
        sound.playBounce();
      } else if (BEATS[player] === this.cpuMove) {
        this.outcome = 'win';
        this.playerWins++;
        this.streak++;
        const pts = 100 + (this.streak - 1) * 50;
        this.score += pts;
        this.fx.burst(this.W * 0.3, this.H * 0.45, ACCENT, 40, 380, 200);
        this.fx.text(this.W * 0.3, this.H * 0.28, `+${pts}`, '#fde68a', 30);
        sound.playComboJingle(this.streak + 2);
      } else {
        this.outcome = 'lose';
        this.cpuWins++;
        this.streak = 0;
        this.fx.burst(this.W * 0.7, this.H * 0.45, '#f472b6', 30, 300, 200);
        this.fx.shake = 10;
        sound.playStrike();
      }
      if (this.outcome !== 'draw') this.round++;
      if (this.playerWins >= WIN_ROUNDS) this.score += 300;
    }
    this.setPhase('reveal');
  }

  draw(ctx: CanvasRenderingContext2D, W: number, H: number, dt: number, now: number, live: Move | null, input: FrameInput) {
    const since = this.time - this.phaseAt;
    const big = Math.min(W, H);
    ctx.save();
    this.fx.applyShake(ctx, dt);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Arena split
    const leftG = ctx.createLinearGradient(0, 0, W / 2, 0);
    leftG.addColorStop(0, 'rgba(251,191,36,0.14)');
    leftG.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = leftG;
    ctx.fillRect(0, 0, W / 2, H);
    const rightG = ctx.createLinearGradient(W, 0, W / 2, 0);
    rightG.addColorStop(0, 'rgba(244,114,182,0.14)');
    rightG.addColorStop(1, 'rgba(244,114,182,0)');
    ctx.fillStyle = rightG;
    ctx.fillRect(W / 2, 0, W / 2, H);

    ctx.font = `700 ${Math.max(11, big * 0.02)}px Roboto, system-ui`;
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('YOU', W * 0.3, H * 0.2);
    ctx.fillText('SYSOL AI', W * 0.7, H * 0.2);

    // Round pips
    for (let i = 0; i < WIN_ROUNDS; i++) {
      ctx.fillStyle = i < this.playerWins ? ACCENT : 'rgba(255,255,255,0.15)';
      ctx.beginPath();
      ctx.arc(W * 0.3 + (i - 1) * 22, H * 0.2 + 22, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = i < this.cpuWins ? '#f472b6' : 'rgba(255,255,255,0.15)';
      ctx.beginPath();
      ctx.arc(W * 0.7 + (i - 1) * 22, H * 0.2 + 22, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    const handSize = big * 0.2;
    ctx.font = `${handSize}px system-ui`;
    ctx.fillStyle = '#fff';

    if (this.phase === 'ready') {
      const pulse = 1 + Math.sin(now / 300) * 0.06;
      ctx.save();
      ctx.translate(W / 2, H * 0.45);
      ctx.scale(pulse, pulse);
      ctx.fillText('✊', 0, 0);
      ctx.restore();
      ctx.font = `900 ${big * 0.05}px Roboto, system-ui`;
      ctx.fillStyle = '#fff';
      ctx.fillText(this.round === 1 ? 'Hold a fist to start the duel' : 'Hold a fist for the next round', W / 2, H * 0.62);
      if (this.readyHold > 0) {
        ctx.strokeStyle = ACCENT;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(W / 2, H * 0.45, handSize * 0.75, -Math.PI / 2, -Math.PI / 2 + (this.readyHold / 0.6) * Math.PI * 2);
        ctx.stroke();
      }
    } else if (this.phase === 'countdown' || this.phase === 'capture') {
      const beat = this.phase === 'capture' ? 3 : Math.min(3, Math.floor(since / BEAT_SECONDS));
      const local = this.phase === 'capture' ? 1 : (since % BEAT_SECONDS) / BEAT_SECONDS;
      const bob = Math.sin(local * Math.PI) * big * 0.05;
      ctx.fillText(this.phase === 'capture' && live ? EMOJI[live] : '✊', W * 0.3, H * 0.45 - bob);
      ctx.fillText('✊', W * 0.7, H * 0.45 - bob);
      ctx.save();
      ctx.font = `900 ${big * (beat === 3 ? 0.11 : 0.08)}px Roboto, system-ui`;
      ctx.fillStyle = beat === 3 ? ACCENT : '#fff';
      ctx.shadowColor = ACCENT;
      ctx.shadowBlur = beat === 3 ? 30 : 0;
      ctx.fillText(CHANT[beat], W / 2, H * 0.72);
      ctx.restore();
    } else if (this.phase === 'reveal') {
      const pop = Math.min(1, since * 5);
      ctx.save();
      ctx.translate(W * 0.3, H * 0.45);
      ctx.scale(pop, pop);
      ctx.fillText(this.playerMove ? EMOJI[this.playerMove] : '❔', 0, 0);
      ctx.restore();
      ctx.save();
      ctx.translate(W * 0.7, H * 0.45);
      ctx.scale(pop, pop);
      ctx.fillText(this.cpuMove ? EMOJI[this.cpuMove] : '', 0, 0);
      ctx.restore();
      const label =
        this.outcome === 'win' ? 'YOU WIN THE ROUND' : this.outcome === 'lose' ? 'AI TAKES IT' : this.outcome === 'draw' ? 'DRAW: GO AGAIN' : 'NO MOVE SEEN: GO AGAIN';
      ctx.font = `900 ${big * 0.06}px Roboto, system-ui`;
      ctx.fillStyle = this.outcome === 'win' ? ACCENT : this.outcome === 'lose' ? '#f472b6' : '#e2e8f0';
      ctx.fillText(label, W / 2, H * 0.72);
      if (this.playerMove && this.cpuMove && this.outcome !== 'draw') {
        const [w, l] = this.outcome === 'win' ? [this.playerMove, this.cpuMove] : [this.cpuMove, this.playerMove];
        ctx.font = `600 ${big * 0.028}px Roboto, system-ui`;
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.fillText(`${cap(w)} beats ${l}`, W / 2, H * 0.72 + big * 0.06);
      }
    }

    if (this.phase !== 'ready') {
      ctx.font = `900 ${big * 0.05}px Roboto, system-ui`;
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillText('VS', W / 2, H * 0.45);
    }

    // Move buttons (tap / click) + live gesture highlight
    for (const b of this.buttonRects()) {
      const active = (this.pickedByTap === b.move) || (live === b.move && !input.usingPointer);
      ctx.save();
      ctx.fillStyle = active ? 'rgba(251,191,36,0.25)' : 'rgba(11,15,24,0.75)';
      ctx.strokeStyle = active ? ACCENT : 'rgba(255,255,255,0.15)';
      ctx.lineWidth = 2;
      roundRect(ctx, b.x, b.y, b.w, b.h, 18);
      ctx.fill();
      ctx.stroke();
      ctx.font = `${b.w * 0.5}px system-ui`;
      ctx.fillStyle = '#fff';
      ctx.fillText(EMOJI[b.move], b.x + b.w / 2, b.y + b.h / 2 - 6);
      ctx.font = `700 ${Math.max(9, b.w * 0.12)}px Roboto, system-ui`;
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillText(b.move.toUpperCase(), b.x + b.w / 2, b.y + b.h - 12);
      ctx.restore();
    }

    this.fx.draw(ctx, dt, W, H);
    ctx.restore();
  }

  hud(): HudState {
    return {
      score: this.score,
      level: `Round ${this.round}`,
      extra: `You ${this.playerWins} – ${this.cpuWins} AI${this.streak > 1 ? ` · 🔥${this.streak}` : ''}`
    };
  }

  isOver() {
    return this.over;
  }

  /** Open palm is "paper" here, so the exit gesture only works on the results screen. */
  allowPalmExit() {
    return false;
  }

  result() {
    const win = this.playerWins > this.cpuWins;
    return {
      title: win ? 'Duel Won!' : 'AI Wins the Duel',
      subtitle: `Rounds ${this.playerWins} – ${this.cpuWins}`,
      win
    };
  }
}

function cap(s: string) {
  return s[0].toUpperCase() + s.slice(1);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const HandDuel: React.FC<{ onExitToPortal?: () => void }> = ({ onExitToPortal }) => (
  <GestureGameShell
    gameId="handduel"
    title="Hand Duel"
    accent={ACCENT}
    tagline="Rock, paper, scissors against an AI that learns your habits. First to 3 wins."
    icon="✊"
    videoDim={0.6}
    onExitToPortal={onExitToPortal}
    createGame={() => new HandDuelGame()}
    controls={[
      { icon: '✊', label: 'Rock (hold to start)' },
      { icon: '🖐️', label: 'Paper' },
      { icon: '✌️', label: 'Scissors' },
      { icon: '👆', label: 'Or tap a move button' }
    ]}
  />
);

export default HandDuel;
