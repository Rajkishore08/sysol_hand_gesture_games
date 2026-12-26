/**
 * AI coach endpoint (Vercel Function). The Gemini key stays on the server: set
 * GEMINI_API_KEY in the Vercel project. Without it the games use built-in tips.
 * Prompts are built here so the endpoint can't be used as a general AI proxy.
 */

const MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
const MAX_BODY = 1_500_000;
const LIMIT = 20; // requests per minute per visitor (best effort, per server instance)
const hits = new Map();

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  });

const int = (v, min, max) => Math.min(max, Math.max(min, Math.round(Number(v)) || 0));

function overLimit(ip) {
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > LIMIT;
}

function buildRequest(body) {
  if (body.type === 'fruit') {
    return {
      contents: [{ parts: [{ text: `You are a wise, energetic Japanese sword sensei coaching a fruit slicing game.
Player status: level ${int(body.level, 1, 5)}, score ${int(body.score, 0, 1e7)} of target ${int(body.target, 0, 1e7)}, lives left ${int(body.lives, 0, 99)}.
Reply with ONE short, charismatic sentence (under 16 words): a tactical tip or encouragement, suitable for school students. Use fruit and katana metaphors.` }] }]
    };
  }
  if (body.type === 'fortress' && typeof body.image === 'string' && /^[A-Za-z0-9+/=]+$/.test(body.image)) {
    return {
      contents: [{ parts: [
        { text: `You are a ballistic demolition expert coaching a slingshot game. The screenshot shows a fortress with targets (green pigs), TNT crates and blocks (wood, stone, glass).
Find the weakest support that causes the largest collapse, consider TNT near pigs, and recommend a bird.
Return RAW JSON only:
{"message":"short directive","rationale":"one concise sentence","recommendedBird":"red|bomb|split|speed|terence","targetNormalizedX":0.5-0.9,"targetNormalizedY":0.2-0.9}` },
        { inlineData: { mimeType: 'image/jpeg', data: body.image } }
      ] }],
      generationConfig: { maxOutputTokens: 1024, temperature: 0.3, responseMimeType: 'application/json' }
    };
  }
  return null;
}

export async function POST(request) {
  const key = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!key) return json(503, { error: 'AI coach is not configured' });

  // Only this site's own pages may call it.
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');
  let originHost = '';
  try {
    originHost = new URL(origin).host;
  } catch {}
  if (!originHost || originHost !== host) return json(403, { error: 'Forbidden' });

  const ip = (request.headers.get('x-forwarded-for') || 'local').split(',')[0].trim();
  if (overLimit(ip)) return json(429, { error: 'Too many requests' });

  let payload;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json(413, { error: 'Request too large' });
    payload = buildRequest(JSON.parse(raw));
  } catch {}
  if (!payload) return json(400, { error: 'Bad request' });

  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(9000)
    });
    if (!res.ok) {
      console.error('Gemini responded', res.status, (await res.text()).slice(0, 300));
      return json(502, { error: 'AI coach unavailable' });
    }
    const data = await res.json();
    const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
    return json(200, { text });
  } catch (err) {
    console.error('Gemini request failed', err?.name);
    return json(502, { error: 'AI coach unavailable' });
  }
}
