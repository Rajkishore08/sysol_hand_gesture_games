// Copies the pinned MediaPipe hand-tracking files into public/ so the site serves them
// itself. Runs before `dev` and `build`; the copy is git-ignored.
import { cpSync, mkdirSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const out = new URL('public/mediapipe/', root);
mkdirSync(out, { recursive: true });
for (const pkg of ['hands', 'drawing_utils']) {
  const from = new URL(`node_modules/@mediapipe/${pkg}/`, root);
  for (const file of readdirSync(from)) {
    if (/\.(js|wasm|data|tflite|binarypb)$/.test(file)) cpSync(new URL(file, from), new URL(file, out));
  }
}
