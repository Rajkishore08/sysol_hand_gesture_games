# Sysol Gesture Arcade

**A GenTech product.** Touch-free augmented-reality games you play with your hands through any laptop or phone camera. Hand tracking runs in the browser with **Google MediaPipe Hands**; **Google Gemini** acts as an in-game AI coach in some games.

---

## 🎮 Games

| | Game | How you play |
|---|---|---|
| 🍉 | **Fruit Ninja AR** | Slash with your index finger to slice fruit and avoid bombs. Jutsu power-ups with ✌️ ✊ 🖐️. |
| 🎯 | **Angry Birds AR** | 👌 Pinch and pull to aim the slingshot and knock down fortresses. |
| 🚀 | **Star Pilot** *(new)* | Your index finger steers a starfighter with auto-fire. 👌 pinch = Nova blast, ✊ fist = shield. 2-minute mission. |
| 🎈 | **Sky Pop** *(new)* | Pop rising balloons with your fingertips; both hands are tracked. Gold, ❄ freeze and ⏱ +5s balloons; avoid ✖ spikes. 60-second rounds. |
| 🏓 | **Neon Rally** *(new)* | Your hand is the paddle in a duel against the Sysol AI. 👌 pinch on contact to smash. First to 5. |
| 🧤 | **Palm Keeper** *(new)* | Be the goalkeeper: block shots flying out of the screen with your palms (both hands). 90-second shoot-out. |
| 🧮 | **Math Catch** *(new)* | Solve the sum, rest your fingertip on the right answer orb. Three difficulty levels, streak bonuses. |
| 🧠 | **Signal Recall** *(new)* | Memory game: watch a sequence of hand signs (✊ 🖐️ ✌️ ☝️ 👍) and repeat it. One more sign each round. |
| ✊ | **Hand Duel** *(new)* | Rock-paper-scissors against an AI that learns your habits. Throw ✊ 🖐️ ✌️ on "SHOOT!". First to 3. |

### 🥽 Virtual reality (Meta Quest)

| | Game | How you play |
|---|---|---|
| 🏹 | **Sky Archer VR** | One hand holds a bow, the other grabs the string (trigger or pinch). Pull back, aim, let go. Purple crystals chain-explode. Left-handed option in the headset menu. 90 seconds. |
| ⚛️ | **Reactor Rescue VR** | Grab floating cells and plug them into the port with the same colour and shape before the core overheats. Throw spiky red cells away. 100 seconds. |

**To play on a Quest 2:** put on the headset, open its **Browser**, go to your deployed `https://` address, choose a VR game and press **Enter VR**. Nothing to install. Touch controllers and bare hands both work (turn on hand tracking in the Quest's settings). The game fits itself to the player's height and direction when a round starts, so students can sit or stand.

VR needs HTTPS, so use the deployed site rather than a `http://` address on your network. On a laptop or phone both games have a flat preview.

Scores are saved in the browser where they are played, so the headset and the laptop have separate leaderboards.

### Gestures that work everywhere
- **Point** at a game card on the portal to charge and launch it; point at the top or bottom edge to scroll.
- **👌 Pinch / 👍 thumbs up** over a card to launch it instantly.
- **🖐️ Hold an open palm still for 5 seconds** to return to the portal.
- **👍 Hold thumbs up** on a results screen to play again.
- No camera? Every game also works with mouse or touch.

## 🏟️ Expo / kiosk mode

Built for a booth where a queue of students take turns:

- **Player Pass:** type a name once on the menu and collect up to 3 stars in every game. Most stars overall leads the champions board. Star targets are in `STAR_SCORES` in `services/expo.ts`.
- **Two-player Neon Rally:** raise two hands on the start card to play a friend, one on each side of the screen.
- **Attract screen:** after 45 s with nobody around, the menu shows the games and scores to beat until someone waves.
- **Works offline:** after one visit the arcade opens without internet. Play one camera game while online first, so the hand-tracking files are stored too.

- **How-to-play card + "raise your hand to start"** before every new game, then a 3-2-1 countdown. Nobody needs instructions from staff.
- **Short sessions:** every game ends in roughly 1–2 minutes (timed rounds, first-to-N matches or lives).
- **Leaderboards:** each finished game records a score as "Player N"; players can type their name on the results screen. The portal shows a **Hall of Fame** (top 3 per game) and a play counter.
- **Idle auto-return:** after 60 s with no hand, mouse or touch activity, a game shows a 10 s warning and returns to the menu.
- **Fullscreen** button on the portal header (⛶). In Chrome you can also launch with `--kiosk`.
- **Reset scores** (Hall of Fame → "Reset scores", tap twice) to start a fresh day.

Scores are stored in this browser's `localStorage`, so they stay on the expo machine.

### Booth setup tips
- Use Chrome on a laptop with a webcam, or plug in an external webcam facing the play area. Players should stand 1–2 m from the camera.
- Light the players from the front; avoid a bright window behind them.
- Allow camera access once; Chrome remembers it for `localhost`. Run `npm run build && npm run preview` for a production build.

---

## 🚀 Getting started

```bash
npm install
```

Create a `.env` file (optional, only for the Gemini coach; used by the server function, never sent to the browser):

```env
GEMINI_API_KEY=your_google_gemini_api_key
```

```bash
npm run dev
```

Open `http://localhost:3000` and allow camera access.

---

## 🧱 Project layout

```
App.tsx                         game switcher + routing
components/LandingPage.tsx      Sysol portal with gesture-driven game selection
components/brand/Brand.tsx      Sysol + GenTech logos, names, colours (edit BRAND here)
components/gesture/
  GestureGameShell.tsx          shared engine: camera, hand tracking, HUD, exit, game over
  fx.ts                         particles, floating text, cursor helpers
components/vr/                   VR engine, Sky Archer, Reactor Rescue (three.js + WebXR)
components/games/               Star Pilot, Sky Pop, Neon Rally, Hand Duel
components/FruitNinja.tsx …     original games
services/                       camera + hand tracking, gesture classifier, sound, scores, coach client
api/coach.js                    server function that talks to Gemini
```

### Adding a new gesture game
Implement the `GestureGame` interface (`reset`, `update`, `hud`, `isOver`, optional `result` / `allowPalmExit`) and wrap it in `<GestureGameShell>`. The shell gives you mirrored hand landmarks, a smoothed fingertip cursor, pinch detection, the classified gesture and mouse/touch fallback each frame. Then add it to `NAV` in `App.tsx` and `GAMES` in `LandingPage.tsx`.

---

## 🌐 Deploy to Vercel

1. In Vercel choose **Add New → Project** and import this repository. `vercel.json` already sets the framework, build and output; leave the defaults.
2. Optional: under **Environment Variables** add `GEMINI_API_KEY` to turn on the AI coach in Fruit Ninja and Angry Birds. Without it those games use built-in tips.
3. Deploy, open the site and allow the camera. Cameras only work over HTTPS, which Vercel provides.

How it fits together:
- `api/coach.js` is a server function that calls Gemini. The key stays on the server and is never in the browser code. It only answers this site's own pages and limits each visitor to about 20 requests a minute. That limit is best effort, so also set a quota on the key in Google AI Studio.
- Hand-tracking files are pinned in `package-lock.json` and copied into the site at build time (`scripts/copy-mediapipe.mjs`), so there is no CDN to go down.
- Each game loads only when it is opened.

## 📱 Screen sizes

Phones (upright and sideways), tablets, laptops and large displays are supported. Game worlds are drawn at a consistent size and zoomed to the screen, the camera picture is cropped rather than stretched, and interface text grows on large displays.

## 🛠️ Tech stack
React 19 · TypeScript · Vite · MediaPipe Hands · Google Gemini (server function) · Tailwind CSS · Web Audio API

---

## 🙏 Credits

Based on an original slingshot prototype by [nilebluelabs](https://github.com/nilebluelabs).

© Sysol · GenTech Corporation
