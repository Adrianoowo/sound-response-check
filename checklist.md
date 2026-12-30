# Project Checklist — The Sound Response Check

A living checklist for **Site-19 Acoustic Evaluation (`SCP-XXXX`)**, grounded in the current workspace state and [GEMINI.md](file:///c:/Users/adema/Documents/sound-response-check/GEMINI.md).

---

## 1. Scenario & Audio Finalization
> Current state: [scenario.json](file:///c:/Users/adema/Documents/sound-response-check/public/scenario.json) is finalized with **12 branching stages** (`stage_01_intake_safety_latch` through dual endings `stage_07a_severance_baited` / `stage_07b_severance_resisted`), 20 procedural horror foley WAVs (`public/assets/audio/foley/`), and 20 mastered/intercom-filtered TTS voice clips (`public/assets/audio/processed/`).

- [x] **Review narrative & pacing**: Full 12-stage psychological horror arc (~3.5–4 min) with classical conditioning, negative space silence, looming roughness, off-mic booth panic, and dual endings.
- [x] **Verify branching & timing**: Verified `triggerZones`, `holdZones` (with real `stage_05a_lock_failed` consequence), early-panic branch (`stage_02a_early_panic`), zero dangling/unreachable stages, zero overlapping TTS, and zero false-trigger onset gaps.
- [x] **Finalize voice & foley**: Synthesized 20 custom chamber foley & psychoacoustic assets and mastered all 20 Gemini TTS clips (intercom speaker curve, booth glass muffling, bone-dry proximity whispers, hard mid-word cutoff on `cue_601`, hollow phantom echo on `cue_702`). Original `public/assets/audio/tts/*.wav` preserved untouched.
- [x] **Check 3D spatialization**: Verified `azimuth`, `elevation`, and `distance` positioning across all stages (front ceiling intercom at `0°/+25°`, booth off-mic at `+25°/+20°`, anomaly stalking `165°–180°` / `-155°–-172°`).
- [x] **Audio polish**: Level-matched every voice clip factoring in `SpatialPanner` inverse-distance rolloff, silenced all `type: "trigger"` debug chirps (`gain: 0`), added background audio preloading in `Synthesizer.js`/`player.js`, and locked `public/scenario.json`.

---

## 2. Spectator Visuals & Player Runtime
> Current state: Built and verified — [src/player/index.html](file:///c:/Users/adema/Documents/sound-response-check/src/player/index.html), [player.js](file:///c:/Users/adema/Documents/sound-response-check/src/player/player.js), [style.css](file:///c:/Users/adema/Documents/sound-response-check/src/player/style.css), [ChamberScene.js](file:///c:/Users/adema/Documents/sound-response-check/src/player/visualizer/ChamberScene.js), and [SpectatorView.js](file:///c:/Users/adema/Documents/sound-response-check/src/player/visualizer/SpectatorView.js) run the full Three.js monochrome CCTV observation booth feed with Pass 3 legibility tuning and crackling-free listener yaw smoothing.

- [x] **Explore different visual directions**: Explored Blender blockout, AI-assisted room pass, Affinity CCTV mockups, and live 3D Three.js CCTV/LiDAR booth direction (documented on FigJam).
- [x] **Review & pick direction**: Locked sterile monochrome CCTV observation-booth feed (`CAM-04 // CHAMBER 04`) with low-res post-shader and static-synced anomaly relocation.
- [x] **Finalize visual styling**: Refined typography, contrast, static/glitch transitions (`cctv_static_shift`), capped max degradation (`0.78`) so D-9412 and SCP-XXXX remain faintly legible on `FAILING` / `FIELD DROP`, and restrained amber/red status indicators.
- [x] **Build Player runtime**: Implemented `player.js`, `ChamberScene.js`, `SpectatorView.js`, and `style.css` wired to:
  - [x] [TrackerClient.js](file:///c:/Users/adema/Documents/sound-response-check/src/shared/tracking/TrackerClient.js) (live head yaw)
  - [x] [SingleButton.js](file:///c:/Users/adema/Documents/sound-response-check/src/shared/input/SingleButton.js) (button press/release & reaction latency)
  - [x] [AudioManager.js](file:///c:/Users/adema/Documents/sound-response-check/src/shared/audio/AudioManager.js) (analyser / waveform data + crackling-free yaw updates)
  - [x] `scenario.json` (`visualEvent` hooks & spatial cue coordinates)

---

## 3. Physical Button & Pedestal Build
> Current state: Physical button acquired; casing/pedestal not yet designed or built.

- [ ] **Measure hardware**: Record exact dimensions of the button housing, mounting hole diameter, switch depth, and zero-delay USB encoder PCB.
- [ ] **Design the pedestal / casing**:
  - [ ] Ergonomics for a **blindfolded** user (easy to locate by touch, comfortable hand rest, unmistakable single-button affordance).
  - [ ] Weight / non-slip base so it doesn't slide or tip during panic presses.
  - [ ] Internal cavity for the USB encoder + strain-relieved USB cable exit.
  - [ ] Aesthetic fit (industrial / SCP Foundation containment hardware feel).
- [ ] **Prototype & fabricate**: Build a quick cardboard/foamcore mockup to test hand feel, then fabricate the final casing (3D print, laser-cut, wood, or metal).
- [ ] **Assemble & wire**: Mount button, connect to USB encoder, secure wiring, and test `Space` / `Enter` HID input with [SingleButton.js](file:///c:/Users/adema/Documents/sound-response-check/src/shared/input/SingleButton.js).
- [ ] **Blindfold & head-tracker hardware**: Finalize how the head-tracker (phone or IMU) mounts comfortably and securely to the blindfold without cable tug.

---

## 4. Playtesting with Other People
- [ ] **Solo technical dry run**: Verify full loop (audio + head tracker + physical button + spectator visuals) runs start-to-finish without crashes or audio dropouts.
- [ ] **Prepare playtest protocol**:
  - [ ] Short intake script (explain the blindfold + single-button safety latch rule *without* spoiling the twist).
  - [ ] Observation sheet (note flinches, head turns, hesitations, false presses, and spectator reactions).
- [ ] **Run blindfolded playtests** (aim for 3–5+ testers):
  - [ ] Check if testers understand when to press vs. hold back.
  - [ ] Check if the bait moments actually fool or unnerve them.
  - [ ] Check physical comfort (headphones, blindfold, button pedestal height/feel).
  - [ ] Check spectator comprehension (do observers understand what's happening from the screen alone?).
- [ ] **Iterate from feedback**: Adjust cue timings, voice clarity, bait difficulty, or visual cues based on playtest notes.

---

## 5. Final Packaging & Installation Prep
- [x] **Production build & offline support**: Verified clean `vite build` output (`dist/src/player/index.html`, `dist/src/editor/index.html`, `dist/src/tracker/index.html`) with pre-baked audio assets bundled under `dist/assets/audio/`.
- [ ] **Kiosk / Raspberry Pi setup**: Test auto-launch in Chromium kiosk mode + local WebSocket relay ([relay-server.js](file:///c:/Users/adema/Documents/sound-response-check/server/relay-server.js) / [relay_server.py](file:///c:/Users/adema/Documents/sound-response-check/server/relay_server.py)).
- [ ] **Full dress rehearsal**: Test the complete physical setup (chair, blindfold, headphones, button pedestal, spectator monitor) in the target lighting/room environment.
