# FigJam Process Log — Spectator Visuals & CCTV Iteration Log

> **Target FigJam Board**: `https://www.figma.com/board/MPwhdzIL0O3OYgbrcI043c/studio-1-process-documentation?node-id=0-1`
> **Section Name**: `Spectator Visuals & CCTV Iteration Log — Build Pass`
> **Note**: Figma MCP write access was not signed in during this session, so this file mirrors the exact columns and sticky-note structure to copy/paste onto the board alongside the captured PNGs in `docs/process-screenshots/`.

---

## Column 1 — Goal & Midway Feedback Response

- **Why the participant stays blindfolded**
  - The brief requires **exactly one physical button** and total sensory reliance on audio.
  - All direct prompts, timing cues, and tension remain 100% sonic inside the headphones.
  - Zero on-screen instructions, menus, or controls are shown to Subject D-9412.

- **How the spectator screen answers "more visual" feedback**
  - Instead of breaking the blindfold rule, spectators watch from the **Site-19 Observation Booth** perspective.
  - Built as a restrained, cold monochrome **3D CCTV / LiDAR feed** (`CAM-04 // CHAMBER 04`) synced live to head-tracker yaw, single-button presses, active spatial cue coordinates, and live audio RMS/FFT energy.
  - Kept deliberately sterile—no neon colors, no gamer HUD, no cartoon jump-scare monster reveal.

---

## Column 2 — Architecture & Tool Choices

- **`ChamberScene.js` (Three.js + Single-Pass Post Shader)**
  - Low-poly concrete chamber (`6.4m × 3.6m × 6.4m`) using procedural canvas textures (concrete panel seams/grime, floor drain grate, ribbed acoustic foam panels)—zero external image downloads.
  - Fixed elevated corner CCTV camera with restrained micro-drift (disabled under `prefers-reduced-motion: reduce`).
  - Articulated D-9412 silhouette with separate `headGroup` pivoted at neck so yaw turns (`-degToRad(yaw)`) match `AudioManager.setListenerYaw` and `SpatialPanner.js` coordinates.
  - Single-pass fullscreen GLSL post-processing shader for barrel lens distortion, monochrome/cold phosphor grade, faint scanlines, animated sensor grain, rolling sync bar, and horizontal slice tearing.
  - Includes a 2D Canvas schematic fallback if WebGL fails or loses context.

- **Static-Synced Anomaly Relocation (SCP-XXXX)**
  - Built from 3 crossed vertical shader planes + faint wireframe shell (ambiguous scanline distortion, never a solid creature).
  - `queueAnomalyRelocation()` triggers a CCTV static burst and **only commits the new `(azimuth, distance)` coordinates once the static tear reaches peak interference (`progress >= 0.38`)**.

- **`SpectatorView.js` + `style.css` + `index.html`**
  - Monospace telemetry strip pinned cleanly at the bottom (92px fixed grid row) with dirty-checked DOM updates to avoid per-frame layout thrash.
  - Combined oscilloscope waveform + vertical FFT spectrum canvas + peak dBFS meter driven from `AudioManager.analyser`.
  - Muted red/amber reserved strictly for `REC`, `MIC LIVE`, `FALSE TRIGGER`, and `BARRIER COMPROMISED`.

- **Player Runtime & `window.__STUDIO_DEBUG__` Hooks (`player.js`)**
  - Executes `scenario.json` stages, cues, `triggerZones`, `holdZones`, and `visualEvent` hooks.
  - No visible debug buttons in production UI; lightweight `window.__STUDIO_DEBUG__` console API enables repeatable visual testing and clean screencaptures.

---

## Column 3 — Actual Challenges, Bugs & Fixes

- **Mismatches Found Between `GEMINI.md` and Actual Repo**
  - `three` was referenced in `GEMINI.md` for `ChamberScene.js`, but was **not installed** in `package.json` → installed `three` only (no other heavy dependencies added).
  - `src/player/` only contained a 16-line placeholder `index.html`; `player.js`, `style.css`, `SpectatorView.js`, and `ChamberScene.js` did not exist yet.
  - `GEMINI.md` mentioned WebSocket relay port `8080`, while `server/relay-server.js`, `TrackerClient.js`, `editor.js`, and `vite.config.js` actually use **`8765`** (plus Vite HTTPS proxy `/ws`). Player now resolves `?ws=`, `wss://<host>/ws` (on HTTPS), or `ws://localhost:8765` (on HTTP).
  - `public/scenario.json` contains extra `visualEvent` names beyond the prompt list (`barrier_drop_amber`, `containment_red`, `intercom_dead`, `anomaly_point_blank`), plus `holdZones` and `trigger` cues—all wired cleanly into `player.js`.
  - `GEMINI.md` references `src/player/visualizer/` and Vite `dist/player`, while `vite.config.js` outputs to `dist/src/player/index.html`, `dist/src/editor/index.html`, and `dist/src/tracker/index.html`.
  - Playwright was not installed in Python/Node, so headless screenshot verification used local Chrome (`--headless=new --use-angle=swiftshader`) driven by a scratch Node CDP script.

- **Real Visual Bugs Caught & Fixed During Screenshot Review**
  1. **Scene rendered almost pitch black (Three.js r155+ linear RenderTarget)**: Rendering into `THREE.WebGLRenderTarget` stores **linear** light values without automatic sRGB encoding, and physically-based `SpotLight` decay made the chamber walls disappear. **Fix**: added linear-to-sRGB transfer (`pow(col, 1/2.2)`) inside `CCTV_POST_FRAG`, tuned `SpotLight` decay (`0.9`) / fill lights / albedo values, and softened scanline amplitude (`0.045 → 0.024`).
  2. **Bottom telemetry bar clipped off**: `.audio-canvas-wrap` (`flex: 1` inside a CSS grid cell without `min-height: 0`) expanded past the `92px` footer height, clipping `stageName`, `stageId`, and the compliance metrics. **Fix**: added `grid-template-rows: 92px; overflow: hidden;` on `.telemetry-bar`, `min-height: 0` on `.tele-section`, and `position: absolute; inset: 0;` on `#audioHudCanvas`.

---

## Column 4 — Visual Receipts (Screenshots)

Drag these PNGs from `docs/process-screenshots/` directly into this FigJam section with the captions below:

1. **`01-init-standby.png`** — Minimalist observation-booth terminal initialization overlay (`INITIALIZE AUDIO & FEED`) over the live 3D CCTV chamber (WebGL audio-policy gate, no participant prompts).
   ![Standby Overlay](./process-screenshots/01-init-standby.png)

2. **`02-default-sterile-cctv.png`** — Default sterile monochrome CCTV feed of Acoustic Containment Chamber 04 with volumetric fluorescent cone, floor drain/reference rings, seated D-9412 silhouette, and SCP-XXXX faintly visible in the rear corner.
   ![Default Sterile CCTV](./process-screenshots/02-default-sterile-cctv.png)

3. **`03-active-audio-hotmic.png`** — Live oscilloscope waveform + FFT spectrum + peak dBFS meter (`-4.7 dB`), `CH-A INTERCOM` + blinking red `MIC LIVE` state, and 3D spatial acoustic ripples anchored to cue coordinates.
   ![Active Audio and Hot Mic](./process-screenshots/03-active-audio-hotmic.png)

4. **`04-head-yaw-rotation.png`** — Head-tracker yaw rotation simulated at `+48.0°` (`TRACKER: LIVE [+48.0°]`); D-9412's blindfolded head and headphones turn right to mirror passive spatial anchoring.
   ![Head Yaw Rotation](./process-screenshots/04-head-yaw-rotation.png)

5. **`05-static-tear-relocation.png`** — Analog static / tracking-tear glitch mid-relocation (`SIGNAL DEGRADED // TRACKING LOSS`): horizontal slice tearing, rolling VHS sync bar, and burst noise masking SCP-XXXX's move.
   ![Static Tear Relocation](./process-screenshots/05-static-tear-relocation.png)

6. **`06-false-trigger-barrier-drop.png`** — Post-static snapback on a false press (`BARRIER DROP // FALSE TRIGGER`): SCP-XXXX now directly behind the chair, desk compliance switch glowing muted amber (`SWITCH: DEPRESSED`, `HOLD: 609 ms`, `FALSE TRG: 1`, `BARRIER COMPROMISED`).
   ![False Trigger Barrier Drop](./process-screenshots/06-false-trigger-barrier-drop.png)

---

## Pass 3 — Final Polish (Audio Crackling Fix + Legible Max CCTV Decay)

- **`AudioManager.js` — Head-turn crackling fix**
  - Moved constant listener axes (`forwardY = 0`, `upX = 0`, `upY = 1`, `upZ = 0`) initialization into `init()` so they are set once instead of re-scheduled on every yaw packet.
  - Added `< 0.3°` sensor jitter deadband (with `-180°/+180°` wraparound handling).
  - Cancelled pending automation on `forwardX`/`forwardZ` (`cancelAndHoldAtTime` with `cancelScheduledValues` + anchor fallback) before calling `setTargetAtTime(..., now, 0.025)`.
  - Verified with automated Node AudioParam mock assertions (`withHold=true` & `withHold=false`).

- **`ChamberScene.js` — Max degradation tuning (before/after)**
  - Capped max `degradation` at `0.78` (`MAX_DEGRADATION`) so `SIGNAL: FAILING` (`>= 0.72`) stays damaged and eerie without dissolving into unreadable snow.
  - Raised minimum low-res render target width from `160px` to `224px` (`340px -> 224px`), softened `staticAmp`/`coarseGrain`, salt-and-pepper specks, tear shift, sync-bar snow, and macro-block dropouts, and nudged anomaly opacity (`0.34 -> 0.40`) & edge rim brightness.
  - Preserved before-tuning captures (`08-before-tuning.png`, `09-before-tuning.png`) alongside refreshed tuned shots (`07-abysmal-cctv-early.png`, `08-abysmal-cctv-degraded.png`, `09-abysmal-cctv-glitch.png`).

---

## Column 5 — My Takeaways (EDIT ME)

- **`[FILL IN YOUR OWN WORDS]` — What I learned**
  - *(Rewrite honestly before the jury — e.g., what surprised you about designing for blindfolded listeners + spectators at the same time, or lighting 3D CCTV scenes in Three.js.)*

- **`[FILL IN YOUR OWN WORDS]` — What I would do differently**
  - *(Rewrite honestly before the jury — e.g., testing with live Raspberry Pi hardware earlier, tuning audio cues before shaders, or structuring `scenario.json` events first.)*

- **`[FILL IN YOUR OWN WORDS]` — What I take to Studio 2**
  - *(Rewrite honestly before the jury — e.g., habits, prototyping speed, testing with real users, or debugging tools you want to carry forward.)*
