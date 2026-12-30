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
> Current state: [src/player/index.html](file:///c:/Users/adema/Documents/sound-response-check/src/player/index.html) is still a placeholder; `player.js` and the spectator visualizer modules are not yet built.

- [ ] **Explore different visual directions**: Prototype 2–3 distinct visual concepts (e.g., monochrome CCTV/LiDAR 3D chamber, ultra-minimalist oscilloscope/telemetry terminal, or reactive acoustic field projection) while keeping the screen cold, restrained, and non-distracting.
- [ ] **Review & pick direction**: Gather feedback on the visual prototypes and lock the final visual concept.
- [ ] **Finalize visual styling**: Refine typography, contrast, static/glitch transitions (`cctv_static_shift`), and subtle state indicators (safe vs. barrier-drop) without turning it into a flashy gamer HUD.
- [ ] **Build Player runtime**: Implement `player.js` and the chosen visual module(s) wired to:
  - [ ] [TrackerClient.js](file:///c:/Users/adema/Documents/sound-response-check/src/shared/tracking/TrackerClient.js) (live head yaw)
  - [ ] [SingleButton.js](file:///c:/Users/adema/Documents/sound-response-check/src/shared/input/SingleButton.js) (button press/release & reaction latency)
  - [ ] [AudioManager.js](file:///c:/Users/adema/Documents/sound-response-check/src/shared/audio/AudioManager.js) (analyser / waveform data)
  - [ ] `scenario.json` (`visualEvent` hooks & spatial cue coordinates)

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
- [ ] **Production build & offline support**: Verify `vite build` output (`dist/player`) and PWA/offline caching.
- [ ] **Kiosk / Raspberry Pi setup**: Test auto-launch in Chromium kiosk mode + local WebSocket relay ([relay-server.js](file:///c:/Users/adema/Documents/sound-response-check/server/relay-server.js) / [relay_server.py](file:///c:/Users/adema/Documents/sound-response-check/server/relay_server.py)).
- [ ] **Full dress rehearsal**: Test the complete physical setup (chair, blindfold, headphones, button pedestal, spectator monitor) in the target lighting/room environment.
