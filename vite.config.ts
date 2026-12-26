import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Serves api/coach.js during `npm run dev`, as Vercel does in production. */
const localApi = (): Plugin => ({
  name: 'local-api',
  configureServer(server) {
    server.middlewares.use('/api/coach', async (req, res) => {
      if (req.method !== 'POST') {
        res.statusCode = 405;
        return res.end();
      }
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      // @ts-ignore plain JS function
      const { POST } = await import('./api/coach.js');
      const out: Response = await POST(
        new Request('http://localhost/api/coach', {
          method: 'POST',
          headers: { host: req.headers.host ?? '', origin: req.headers.origin ?? '', 'x-forwarded-host': req.headers.host ?? '' },
          body: Buffer.concat(chunks)
        })
      );
      res.statusCode = out.status;
      res.setHeader('content-type', 'application/json');
      res.end(await out.text());
    });
  }
});

/**
 * Writes sw.js, a small service worker, so the arcade keeps working when expo Wi-Fi drops.
 * App files are stored on the first visit; hand-tracking files and fonts when first used.
 */
const offline = (): Plugin => ({
  name: 'offline',
  apply: 'build',
  generateBundle(_opts, bundle) {
    const files = ['/', '/favicon.svg', ...Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f)).map((f) => '/' + f)];
    const version = createHash('sha256').update(files.join()).digest('hex').slice(0, 10);
    this.emitFile({
      type: 'asset',
      fileName: 'sw.js',
      source: readFileSync('./scripts/sw.template.js', 'utf8')
        .replace('__VERSION__', JSON.stringify(version))
        .replace('__FILES__', JSON.stringify(files))
    });
  }
});

export default defineConfig(({ command, mode }) => {
  // Server-side only. Never add keys to `define`: that publishes them in the browser bundle.
  if (command === 'serve') {
    const env = loadEnv(mode, '.', '');
    process.env.GEMINI_API_KEY ||= env.GEMINI_API_KEY || env.API_KEY || '';
    process.env.GEMINI_MODEL ||= env.GEMINI_MODEL || '';
  }
  return {
    server: { port: 3000, host: '0.0.0.0' },
    plugins: [react(), localApi(), offline()],
    build: { chunkSizeWarningLimit: 800 }, // three.js, loaded only for the VR games,
    resolve: { alias: { '@': path.resolve(__dirname, '.') } }
  };
});
