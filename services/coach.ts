/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Browser side of the AI coach. The Gemini key lives on the server (api/coach.js).
 */

type CoachRequest =
  | { type: 'fruit'; level: number; score: number; target: number; lives: number }
  | { type: 'fortress'; image: string };

let unavailable = false;

/** Returns the coach's reply, or null when the coach isn't set up. Throws if a request fails. */
export async function askCoach(body: CoachRequest): Promise<string | null> {
  if (unavailable) return null;
  const res = await fetch('/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (res.status === 503 || res.status === 404) {
    unavailable = true;
    return null;
  }
  if (!res.ok) throw new Error(`Coach request failed (${res.status})`);
  return (await res.json()).text || null;
}
