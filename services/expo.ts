/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Expo / kiosk helpers: per-game leaderboards, player numbering,
 * activity tracking for the idle auto-return, and fullscreen.
 * Everything is stored in localStorage on the expo machine.
 */

export interface LeaderEntry {
  id: string;
  name: string;
  score: number;
  at: number;
}

const LB_PREFIX = 'sysol-lb-';
const PLAYER_KEY = 'sysol-player-counter';
const PLAYS_KEY = 'sysol-total-plays';
const PASS_KEY = 'sysol-pass-players';
const CURRENT_KEY = 'sysol-pass-current';
const LB_SIZE = 10;

/** Return to the portal after this long with no hand, mouse or touch activity. */
export const IDLE_RETURN_MS = 60_000;

export const GAME_NAMES: Record<string, string> = {
  fruitninja: 'Fruit Ninja AR',
  angrybirds: 'Angry Birds AR',
  starpilot: 'Star Pilot',
  skypop: 'Sky Pop',
  neonrally: 'Neon Rally',
  handduel: 'Hand Duel',
  mathcatch: 'Math Catch',
  signalrecall: 'Signal Recall',
  palmkeeper: 'Palm Keeper',
  skyarcher: 'Sky Archer VR',
  reactorrescue: 'Reactor Rescue VR'
};

/** Scores needed for 1, 2 and 3 stars. Tune these after watching real players. */
export const STAR_SCORES: Record<string, [number, number, number]> = {
  fruitninja: [400, 1000, 2000],
  angrybirds: [10000, 30000, 60000],
  starpilot: [500, 1500, 3000],
  skypop: [300, 700, 1300],
  neonrally: [300, 1000, 1500],
  handduel: [100, 600, 750],
  mathcatch: [500, 1200, 2200],
  signalrecall: [250, 700, 1350],
  palmkeeper: [1000, 3500, 7000],
  skyarcher: [1000, 2500, 5000],
  reactorrescue: [1000, 2500, 4500]
};
export const MAX_STARS = Object.keys(STAR_SCORES).length * 3;

export function starsFor(gameId: string, score: number) {
  return (STAR_SCORES[gameId] || []).filter((s) => score >= s).length;
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
export function onLeaderboardChange(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getLeaderboard(gameId: string): LeaderEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LB_PREFIX + gameId) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveLeaderboard(gameId: string, list: LeaderEntry[]) {
  localStorage.setItem(LB_PREFIX + gameId, JSON.stringify(list));
  notify();
}

export function nextPlayerName(): string {
  const n = Number(localStorage.getItem(PLAYER_KEY) || 0) + 1;
  localStorage.setItem(PLAYER_KEY, String(n));
  return `Player ${n}`;
}

export function getTotalPlays(): number {
  return Number(localStorage.getItem(PLAYS_KEY) || 0);
}

let lastAward: { id: string; name: string; gameId: string; before?: PassRecord } | null = null;

/**
 * Record a finished game. Returns the entry id and its 1-based rank,
 * or rank 0 if the score did not make the top 10.
 */
export function submitScore(gameId: string, score: number, name?: string): { id: string; rank: number; name: string } {
  localStorage.setItem(PLAYS_KEY, String(getTotalPlays() + 1));
  const current = getCurrentPlayer();
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  if (current && !name) {
    lastAward = { id, name: current, gameId, before: new Map(Object.entries(getPasses())).get(current) };
    awardStars(current, gameId, score);
  }
  if (score <= 0) {
    notify();
    return { id, rank: 0, name: name || current || '' };
  }
  const playerName = name || current || nextPlayerName();
  const list = getLeaderboard(gameId);
  list.push({ id, name: playerName, score, at: Date.now() });
  list.sort((a, b) => b.score - a.score || a.at - b.at);
  const trimmed = list.slice(0, LB_SIZE);
  saveLeaderboard(gameId, trimmed);
  const rank = trimmed.findIndex((e) => e.id === id) + 1;
  return { id, rank, name: playerName };
}

export function renameEntry(gameId: string, id: string, name: string) {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 16);
  if (!clean) return;
  const list = getLeaderboard(gameId);
  const e = list.find((x) => x.id === id);
  if (e && e.name !== clean) {
    // A different name means a different person was playing, e.g. the next in the queue. Give the
    // previous player back the stars they had, and start this player's own pass.
    if (lastAward?.id === id) restoreStars(lastAward);
    lastAward = null;
    setCurrentPlayer(clean);
    awardStars(clean, gameId, e.score);
    e.name = clean;
    saveLeaderboard(gameId, list);
  }
}

export function clearAllLeaderboards() {
  Object.keys(localStorage)
    .filter((k) => k.startsWith(LB_PREFIX) || k.startsWith('sysol-best-'))
    .forEach((k) => localStorage.removeItem(k));
  localStorage.removeItem(PLAYER_KEY);
  localStorage.removeItem(PASS_KEY);
  localStorage.removeItem(CURRENT_KEY);
  localStorage.removeItem(PLAYS_KEY);
  notify();
}

// --- Player Pass ----------------------------------------------------------
// Type a name once, then every game adds stars to it. Most stars overall wins the day.
interface PassRecord {
  stars: Record<string, number>;
  at: number;
}

function getPasses(): Record<string, PassRecord> {
  try {
    const raw = JSON.parse(localStorage.getItem(PASS_KEY) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

export function getCurrentPlayer(): string {
  return localStorage.getItem(CURRENT_KEY) || '';
}

export function setCurrentPlayer(name: string) {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 16);
  if (clean === getCurrentPlayer()) return;
  if (clean) localStorage.setItem(CURRENT_KEY, clean);
  else localStorage.removeItem(CURRENT_KEY);
  notify();
}

function awardStars(name: string, gameId: string, score: number) {
  const n = starsFor(gameId, score);
  const all = new Map(Object.entries(getPasses()));
  const rec = all.get(name) ?? { stars: {}, at: Date.now() };
  if (n > (rec.stars[gameId] ?? 0)) {
    rec.stars[gameId] = n;
    rec.at = Date.now(); // on a tie, whoever got there first ranks higher
  }
  all.set(name, rec);
  localStorage.setItem(PASS_KEY, JSON.stringify(Object.fromEntries(all)));
}

/** Undo the stars from one game that turned out to be someone else's. */
function restoreStars(a: { name: string; gameId: string; before?: PassRecord }) {
  const all = new Map(Object.entries(getPasses()));
  if (a.before) all.set(a.name, a.before);
  else all.delete(a.name);
  localStorage.setItem(PASS_KEY, JSON.stringify(Object.fromEntries(all)));
}

export function getPlayerStars(name: string): Record<string, number> {
  return new Map(Object.entries(getPasses())).get(name)?.stars ?? {};
}

export function getChampions(count = 5): { name: string; stars: number; games: number }[] {
  return Object.entries(getPasses())
    .map(([name, r]) => ({ name, at: r.at, stars: Object.values(r.stars).reduce((s, n) => s + n, 0), games: Object.keys(r.stars).length }))
    .filter((c) => c.stars > 0)
    .sort((x, y) => y.stars - x.stars || x.at - y.at)
    .slice(0, count);
}

// --- Activity tracking (for idle auto-return) ---------------------------
let lastActivity = performance.now();
export function markActivity() {
  lastActivity = performance.now();
}
export function msSinceActivity() {
  return performance.now() - lastActivity;
}

// --- Fullscreen ----------------------------------------------------------
export function toggleFullscreen() {
  const doc = document as any;
  if (!document.fullscreenElement && !doc.webkitFullscreenElement) {
    const el = document.documentElement as any;
    (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)?.catch?.(() => {});
  } else {
    (document.exitFullscreen || doc.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
  }
}
