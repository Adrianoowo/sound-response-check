# Project Checklist — The Sound Response Check

A living checklist for **Site-19 Acoustic Evaluation (`SCP-XXXX`)**, grounded in the current workspace state and [GEMINI.md](file:///c:/Users/adema/Documents/sound-response-check/GEMINI.md).

---

## 1. Scenario & Audio Finalization
> Current state: [scenario.json](file:///c:/Users/adema/Documents/sound-response-check/public/scenario.json) has 9 draft stages (`stage_01_intake_safety_latch` through `stage_07_the_severance`).

- [ ] **Review narrative & pacing**: Play through all 9 stages end-to-end in [the Editor](file:///c:/Users/adema/Documents/sound-response-check/src/editor/index.html) and check tension curve (anticipation → dread → paranoia → doubt).
- [ ] **Verify branching & timing**: Test `triggerZones`, `holdZones`, and timeout paths (`stage_01_nothing_pressed`, `stage_04a_barrier_drop` vs. `stage_04b_discipline_held`).
- [ ] **Finalize voice & foley**: Decide which Gemini TTS lines stay vs. get replaced by human voice recordings (Dr. Elena Vance, Marcus Hale, SCP-XXXX) and verify consistent room tone / intercom filtering.
- [ ] **Check 3D spatialization**: Verify `azimuth`, `elevation`, and `distance` cues with head-tracking active so world-locked sounds (especially behind-the-chair baits) read clearly.
- [ ] **Audio polish**: Check relative loudness/LUFS across stages, confirm zero clicks/pops on gain ramps, and lock final `public/scenario.json`.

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
