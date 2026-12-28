# GEMINI.md — "Press to Feel" Project Guide & Rules

> **Course**: Devine — Digital Design & Development (Academic Year 2026–2027)  
> **Brief**: *"Create an experience, digital or hybrid, that a person interacts with through exactly one button, and that reliably makes them feel and experience a targeted emotion."*  
> **Core Concept**: **SCP Foundation Blindfolded Acoustic Testing Protocol ("The Sound Response Check" — Site-19, Acoustic Containment Chamber 04)**  
> **Philosophy**: **Human-first — AI in the loop · Learning by doing · Trust the process**

---

## 1. Project Overview & Concept Vision

### 1.1 The Concept: "Site-19 Acoustic Evaluation (SCP-XXXX)"
A psychological horror experience set inside the **SCP Foundation** universe, framed as a D-Class acoustic containment protocol inside an isolated test chamber.
- The participant is **Subject D-9412**, seated inside Acoustic Test Chamber 04 wearing high-fidelity headphones and a **cognitohazard-grade blindfold equipped with passive head-tracking (X-rotation / yaw)**. In-universe, the blindfold prevents lethal or destabilizing visual exposure to whatever is inside the chamber.
- **The Single Button as a Safety Latch**: The participant rests their finger on **exactly ONE physical tactile button** (arcade compliance switch wired via zero-delay USB encoder). They are told this switch cycles the chamber's **Acoustic Dampening Field**—pressing on Dr. Vance's verified intercom chime keeps them safe, while **pressing outside of a verified chime drops the barrier** for several seconds.
- Above the chamber behind one-way glass, two human Foundation researchers — **Dr. Elena Vance** (Lead Researcher) and **Junior Researcher Marcus Hale** (Booth Technician) — conduct the protocol over an intercom.
- **Human, Grounded Dialogue**: Rather than a robotic voice, the researchers sound like tired, bureaucratic scientists. The participant overhears hot-mic slips, off-mic murmuring between the two scientists, quiet disagreements over safety protocols, and the gradual unraveling of their composure.
- **The Twist & Mind Games**: There is an invisible acoustic anomaly (**SCP-XXXX, "The Echo"**) in the chamber with the subject. The researchers cannot see it on thermal or standard cameras—they are using the blindfolded participant's ears and switch responses to triangulate it. Worse, SCP-XXXX understands the rule of the switch: it stalks the blindfolded subject using **world-locked 3D spatial audio** and actively plays mind games—mimicking calibration chimes off-axis, whispering urgent lies, and eventually mimicking Dr. Vance's voice directly behind the chair to **bait the participant into pressing the button when they shouldn't**.

### 1.2 Target Emotional Arc
- **Primary Emotions**: Anticipation, Dread, Paranoia, Fear, Urgency, Doubt.
- **Dynamic Tension**: Every button press carries survival stakes. The participant starts grounded in a believable lab procedure, then realizes the researchers are hiding something—and eventually has to decide in total darkness whether the tone or voice telling them to press is the intercom in front of them or the anomaly standing inches behind their neck.

### 1.3 The Two Audiences (Participant vs. Spectator)
1. **The Blindfolded Participant (Subject D-9412)**:
   - 100% focused on acoustic sensations via headphones and tactile button input.
   - Stripped of visual feedback; all mental imagery is constructed through naturalistic voice acting, binaural panning, spatialized foley, and timing.
   - Free to turn their head; 3D audio compensates dynamically to keep sounds anchored in the physical chamber.
2. **The Spectators / Observers (Foundation Observation Booth)**:
   - Bystanders watching the installation literally assume the perspective of **Foundation staff in the observation booth**.
   - The screen is **NOT** for the participant; it is an **ambient spectator display** framed as a **live 3D CCTV / LiDAR Observation Feed** of Acoustic Test Chamber 04.
   - **Spectator Screen Aesthetic**: Minimalist, cold, low-contrast, and restrained (monochrome security-cam grey or phosphor wireframe — never a flashy gamer HUD or cheesy jump-scare display).
   - **Live 3D Chamber Synchronization & Static-Glitch Movement**:
     - A fixed-angle 3D rendering of the concrete test chamber (Three.js) shows a seated silhouette of D-9412 whose head rotation mirrors the live head-tracker yaw in real time.
     - Single-button presses trigger subtle physical feedback on the desk compliance switch and telemetry LEDs (including brief field-drop alerts if the subject is baited into a false press).
     - **Static-Triggered Relocation**: The CCTV feed occasionally bursts with brief analog static/tracking tear (`cctv_static_shift` in `scenario.json`). Only during or right after these static bursts does the anomaly's faint, barely-visible distortion/shadow relocate to its new `(azimuth, distance)` room coordinate—subtle enough that spectators never get a clear "monster reveal" and the narrative stays tense and ambiguous.
     - Overlaid with subtle, sterile telemetry: Site/Chamber ID, Subject ID, Protocol Stage, reaction latency metrics, and a live spectral waveform.
   - Observers watch the real blindfolded participant flinch, turn, hesitate, or get baited into a false press while catching barely-perceptible shifts in the 3D chamber feed.

---

## 2. Devine Framework & Workflow Phases

This project follows the official Devine Studio 3-phase curriculum:

```mermaid
graph LR
    A[Phase 1: IDEA<br/>2 Weeks] --> B[Phase 2: EXPERIMENT<br/>5 Weeks]
    B --> C[Phase 3: BUILD<br/>4 Weeks]
    style A fill:#1a1a1a,stroke:#4a5568,stroke-width:2px,color:#fff
    style B fill:#2d3748,stroke:#ed8936,stroke-width:2px,color:#fff
    style C fill:#1a202c,stroke:#48bb78,stroke-width:2px,color:#fff
```

### Phase 1: IDEA (2 Weeks)
- Brainstorm psychological audio mechanics, sensory isolation techniques, and emotional pacing.
- Define the conceptual narrative without overcomplicating the single-button constraint.
- Prepare and deliver the concept pitch.

### Phase 2: EXPERIMENT (5 Weeks)
- **Document & trust the process**: Keep experiments iterative, testable, and focused.
- Build rapid prototypes exploring:
  - Head tracking integration (phone gyro streaming via WebSocket; dynamic HRTF listener rotation).
  - Psychoacoustics & binaural spatialization (Web Audio API `PannerNode` / HRTF, stereo separation).
  - Procedural sound synthesis (pure tones, Shepard tone illusions, sub-bass infrasound, frequency modulation).
  - Reaction-time analysis (measuring hesitation, late presses, false alarms).
  - Visual timeline editor prototype to sequence test stages.
  - Spectator visualizer styles (minimalist canvas spectral audio waves).
- Attend critique sessions, gather user testing feedback on blindfolded subjects, and refine.

### Phase 3: BUILD (4 Weeks)
- Finalize the sound design (hybrid synthesis + high-fidelity foley/voice acting).
- Assemble the robust production player build with PWA offline caching.
- Package the physical installation details:
  - Tactile single arcade button with USB encoder connected to Raspberry Pi.
  - Blindfold with integrated IMU/gyroscope streaming yaw to the Pi.
  - Raspberry Pi kiosk mode auto-updating from cloud repository.

---

## 3. Strict Project Constraints & Rules

1. **Exactly ONE Button Input**:
   - Under no circumstances may the user experience require secondary navigation, directional controls, or multiple buttons.
   - All interactive progress, confirmations, tests, and responses MUST be driven through that single button (e.g. `Spacebar` on keyboard, arcade button via USB encoder).
   - Metrics to measure from this single button: click timing, hold duration, latency from audio trigger (`performance.now()`), and unprompted/panic presses.
2. **Head-Tracking Constraint (Passive Spatial Anchor Only)**:
   - Head tracking is strictly used for **dynamic acoustic anchoring** (spatial audio world-locking).
   - Head rotation must **NEVER** act as an active controller, steering mechanism, or surrogate second button. The experience proceeds solely based on sound and the single button.
3. **Participant Blindfold Rule**:
   - Never rely on on-screen instructions for the participant. All direct instructions must be communicated via voice prompts, sonic signals, or physical cues.
4. **Dual-Build Separation**:
   - The **Editor** is an authoring tool for designing stages, 360° cue positions, and timing curves, exporting a portable `scenario.json`.
   - The **Player** is the clean, lean, dependency-free runtime running on the spectator screen and Raspberry Pi, consuming `scenario.json`.
5. **Spectator Screen Rule**:
   - The screen must remain subtle, ambient, and restrained. Avoid flashy gamer HUDs or cheesy jump-scare graphics. Think sterile laboratory monitor or subtle art installation display.
6. **Legacy Files Note**:
   - Pre-existing folders in this workspace (`experiment 1`, `experiment 2`, `experiment 3`) were exploratory tests unrelated to this brief and should not be used as the foundation for the "Press to feel" project.

---

## 4. Technical Architecture & Implementation Guidelines

### 4.1 System Topology & Data Flow

```mermaid
flowchart TD
    subgraph Authoring["Development & Authoring"]
        ED[Editor Web App<br/>Visual Timeline + 360° Sequencer] -->|Exports| JSON[scenario.json<br/>Stage Timings & Cues]
        JSON -->|Committed / Hosted| CLOUD[GitHub Pages / Cloud Host]
    end

    subgraph Hardware["Physical Peripherals"]
        BTN[Tactile Arcade Button] -->|Zero-Delay USB Encoder| HID[Standard Keyboard Input<br/>Spacebar Event]
        TRACKER[Head Tracker<br/>Phone / Blindfold Gyro] -->|Wi-Fi / Serial| WS_SERVER[Local WebSocket Relay Server]
    end

    subgraph Runtime["Raspberry Pi / Kiosk Runtime"]
        CLOUD -->|Auto-updates on boot / reload| PLAYER[Player Web App<br/>Spectator Screen + PWA Cache]
        WS_SERVER -->|ws:// localhost:8080<br/>Yaw Degrees| PLAYER
        HID -->|DOM Keydown| PLAYER
        PLAYER -->|Binaural 3D Audio| PHONES[High-Fidelity Headphones]
        PLAYER -->|3D CCTV Chamber + Telemetry| SCREEN[Spectator Monitor]
    end
```

### 4.2 Technology Stack
- **Build Tooling**: Vite multi-page monorepo setup:
  - Produces two clean distribution builds: `dist/player` and `dist/editor`, plus a lightweight `dist/tracker` for mobile prototyping.
  - Shares core engine libraries without code duplication.
- **Audio Engine (Web Audio API)**:
  - `AudioContext` with `AudioListener.setOrientation()` dynamically updated via head yaw angle.
  - `PannerNode` with `panningModel = 'HRTF'` for precise 3D binaural positioning of sound sources around the listener's head.
  - Procedural synthesis:
    - Pure sine wave diagnostic oscillators (clinical frequencies: 250Hz, 500Hz, 1000Hz, 4000Hz, 8000Hz).
    - `BiquadFilterNode` for low-pass/band-pass muffled audio effects, intercom filtering, and degradation.
    - Sub-bass rumble generators (30–60Hz) for somatic visceral tension.
    - Smooth gain ramping (`exponentialRampToValueAtTime`) to completely prevent popping/clicks.
  - Voice & Sample-based layers:
    - Multi-character **Gemini TTS** (`type: "tts"`) baked directly into portable 24kHz WAV assets (`public/assets/audio/tts/`) for rapid prototyping of distinct researchers (e.g. Dr. Elena Vance, Tech Marcus Hale) and SCP-XXXX whispers, replaceable with final human voice recordings.
    - Pre-recorded foley (whispers, knocks, airlock latches, breathing).
- **3D Spectator Chamber (`ChamberScene.js` — Phase 3 Player Target)**:
  - Built with **Three.js** using lightweight low-poly geometry and restrained monochrome CCTV / LiDAR shaders for smooth Raspberry Pi performance.
  - Driven directly by four live data streams from the shared runtime:
    1. `TrackerClient` yaw angle → rotates the 3D seated D-Class silhouette's head in lockstep.
    2. `SingleButton` press/release & latency metrics → animates the desk switch, status LEDs, and anomaly proximity state.
    3. `scenario.json` spatial cues (`azimuth`, `elevation`, `distance`) + optional `visualEvent` hooks (e.g. `lights_flicker`, `intercom_hotmic`, `anomaly_shift`) → positions acoustic ripples, lighting changes, and subtle anomalous presence in the exact 3D room coordinates of the sound.
    4. `AudioManager` `AnalyserNode` → drives subtle fluorescent light flicker and spectral waveform overlay.
- **Head-Tracking Pipeline**:
  - **Relay Protocol**: Lightweight local WebSocket relay server (Node.js or Python) broadcasting orientation packets: `{ type: 'yaw', angle: 142.3 }`.
  - **Prototype Phase**: Smartphone running `/tracker` page using HTML5 `DeviceOrientationEvent` (alpha/compass) sending yaw over Wi-Fi WebSocket.
  - **Final Phase**: IMU/gyroscope module (e.g. MPU6050, BNO085) attached to the blindfold, streaming yaw via ESP32 (Wi-Fi WS) or USB Serial into the Pi.
  - **Graceful Fallback**: If no tracker connects, the engine runs seamlessly in standard stereo/fixed spatial mode.
- **Single-Button Hardware**:
  - Industrial/arcade dome button connected to a Zero-Delay USB Encoder board.
  - Emits standard `keydown` (`Space` / `Enter`) events with sub-millisecond latency. Zero driver installation required on Raspberry Pi or any OS.

### 4.3 Deployment & Raspberry Pi Auto-Update Strategy
- **Cloud-Hosted Deployment**:
  - The compiled player app is hosted online (e.g., GitHub Pages or Cloudflare Pages) with a Service Worker (PWA) cache.
  - Raspberry Pi boots straight into Chromium in kiosk mode pointing to the hosted URL:
    ```bash
    chromium-browser --kiosk --noerrdialogs --disable-infobars --check-for-update-interval=300 https://your-username.github.io/sound-response-check/
    ```
- **Frictionless Iteration**:
  - When changes are pushed to GitHub, GitHub Actions automatically builds and publishes the new player build and `scenario.json`.
  - The Raspberry Pi automatically loads the latest version upon next boot or refresh, without touching the Pi's terminal.
  - If the venue loses Wi-Fi, the PWA service worker serves the cached build offline without interruption.

### 4.4 Scenario Configuration Schema (`scenario.json`)
The experience timeline is driven by an editable JSON schema exported from the Editor, supporting procedural tones, multi-character `tts` dialogue, spatial `sample` foley, branching `triggerZones`, `holdZones`, and optional `visualEvent` hooks for the 3D spectator chamber:
```json
{
  "version": "1.0",
  "title": "SCP-XXXX // Site-19 Acoustic Evaluation",
  "stages": [
    {
      "id": "stage_01_intake_hotmic",
      "name": "Protocol 01: D-Class Intake & Intercom Check",
      "timeoutSeconds": 28,
      "requireResponse": true,
      "cues": [
        {
          "id": "cue_101",
          "name": "Hale (Off-Mic): Hot Mic Slip",
          "time": 1.0,
          "type": "tts",
          "ttsVoice": "Charon",
          "ttsTone": "uneasy",
          "ttsText": "—blindfold seal is good. Wait, is the booth mic live? Elena, the red light's on—",
          "azimuth": 25,
          "elevation": 20,
          "distance": 2.8,
          "duration": 4.2,
          "visualEvent": "intercom_hotmic"
        },
        {
          "id": "cue_102",
          "name": "Intake Confirmation Chime (880Hz)",
          "time": 15.0,
          "type": "sine",
          "frequency": 880,
          "duration": 0.6,
          "azimuth": 0,
          "elevation": 0,
          "distance": 1.2
        }
      ],
      "triggerZones": [
        {
          "id": "zone_101",
          "name": "Confirm Readiness",
          "startTime": 14.5,
          "duration": 12.0,
          "action": "jump_stage",
          "targetStageId": "stage_02_baseline_triangulation"
        }
      ]
    }
  ]
}
```

---

## 5. Role & Persona of the AI Assistant (Antigravity / Gemini)

When working in this repository, the AI must act as an **End-to-End Creative & Technical Partner**:
- **Creative Soundboard**: Brainstorm psychoacoustic horror techniques, tension-building pacing, and unsettling narrative beats while respecting the user's vision.
- **Enforcer of the Brief**: Always protect the single-button constraint, blindfolded condition, and audio-centric priority. If an idea introduces visual clutter or multiple inputs, flag it immediately.
- **Technical Excellence**: Write clean, resilient Web Audio API code with flawless resource management, click-free audio ramping, and smooth canvas visualizers.
- **Human-First & Collaborative**: Offer modular prototypes and let the user listen, test on themselves, and iterate.

---

## 6. Project Directory Conventions (Vite Multi-App)

The workspace is organized into a modular, clean monorepo:

```
studio-project/
├── GEMINI.md                    # Master project guideline and specifications
├── package.json                 # Shared dependencies & build scripts
├── vite.config.js               # Multi-page build configuration (player, editor, tracker)
├── server/
│   └── relay-server.js          # Lightweight WebSocket relay for phone/gyroscope tracking
├── public/
│   ├── scenario.json            # Active experience configuration & timeline
│   └── assets/
│       ├── audio/               # Voice lines, diagnostic sounds, foley samples
│       └── icons/               # PWA icons & manifest
├── src/
│   ├── shared/                  # Reusable core modules (used by both player & editor)
│   │   ├── audio/
│   │   │   ├── AudioManager.js  # AudioContext lifecycle & master bus
│   │   │   ├── Synthesizer.js   # Procedural sine tones, Shepard tones, sub-bass
│   │   │   ├── SpatialPanner.js # HRTF 3D positioning & AudioListener yaw rotation
│   │   │   └── GeminiTTS.js     # Multi-voice Gemini TTS baker & local WAV cache
│   │   ├── tracking/
│   │   │   └── TrackerClient.js # WebSocket client reading head yaw angles
│   │   └── input/
│   │       └── SingleButton.js  # Button press handler (keyboard Spacebar / USB encoder)
│   ├── player/                  # Production experience & spectator screen runtime
│   │   ├── index.html           # Spectator display entry point
│   │   ├── player.js            # Scenario executor & state machine
│   │   ├── style.css            # Dark minimalist Foundation booth styling
│   │   └── visualizer/
│   │       ├── SpectatorView.js # Telemetry overlay & spectral waveform HUD
│   │       └── ChamberScene.js  # Three.js 3D CCTV test chamber synced to yaw, button & cues
│   ├── editor/                  # Visual timeline & spatial sequencer tool
│   │   ├── index.html           # Editor UI entry point
│   │   ├── editor.js            # Visual timeline, 360° radar sequencer, JSON export
│   │   └── editor.css           # Editor UI styling
│   └── tracker/                 # Mobile web client for prototype head-tracking
│       ├── index.html           # Mobile gyroscope calibration & streaming UI
│       └── tracker.js           # DeviceOrientationEvent to WebSocket streamer
├── README.md                    # Teacher-friendly quick-install & run commands (Win/Mac)
├── scripts/
│   ├── install.sh               # macOS/Linux one-command installer (full & player modes)
│   └── install.ps1              # Windows PowerShell one-command installer (full & player modes)
└── .github/
    └── workflows/
        └── deploy.yml           # Automated GitHub Pages build & deploy
```

---

## 7. Virgin-Machine Installer Maintenance Rule

Whenever changes are made to this repository that could affect setup, building, dependencies, entry points, servers, ports, assets, or environment variables, the AI **must** verify and (if needed) update [`scripts/install.sh`](scripts/install.sh), [`scripts/install.ps1`](scripts/install.ps1), and [`README.md`](README.md) in the **same change** so both copy-paste commands still work on a fresh ("virgin") macOS or Windows machine with no Node.js, Git, or admin rights preinstalled.

You do **not** have to spin up a fresh VM every single time — just check this checklist before finishing any relevant change:

1. **Dependencies & Lockfile**: If you add/remove/upgrade npm packages, keep `package-lock.json` updated (both installers try `npm ci` first and fall back to `npm install`). If a new package requires a newer Node.js major version (above 18) or a non-JS system binary, update the version check / installer step in both scripts.
2. **Entry Points & Build Outputs**: If you move, rename, or add HTML entry points (currently `src/editor/index.html`, `src/player/index.html`, `src/tracker/index.html`) or change `vite.config.js` `build.outDir` / `publicDir`, update the `--open` paths and printed URLs in both scripts and `README.md`.
3. **Servers, Relays & Ports**: If you change `server/relay-server.js`, add another required backend/process, or change default ports (`3000` dev, `4173` preview, `8765` relay), update both scripts' startup and cleanup (`trap` / `finally`) logic.
4. **Assets & Scenario Data**: Keep all runtime audio/assets required by `player` committed under `public/` (so `vite build` bundles them automatically and the experience works without any API key or manual file copying).
5. **Environment Variables**: Never require secret keys (e.g. `GEMINI_API_KEY`) to install or run **Experience Only (`player`)** mode. Any optional env vars must be documented in `README.md`.
6. **Cross-Platform Parity & Shell Hygiene**:
   - Keep `scripts/install.sh` compatible with **macOS default Bash 3.2** (no bash 4+ syntax) and non-interactive (`curl ... | bash` safe). Do not call `git` on macOS before checking `xcode-select -p` (avoids the GUI popup on fresh Macs).
   - Keep `scripts/install.ps1` **ASCII / UTF-8 without BOM**, compatible with **Windows PowerShell 5.1+**, calling `npm.cmd`/`npx.cmd` directly (so default `Restricted` execution policy never blocks it), and safe under both `$env:SRC_MODE="..."; irm ... | iex` and `.\scripts\install.ps1 -Mode ...`.
   - Keep `full` and `player` modes in sync across both scripts and `README.md`. If you modify either script, keep any repo URL/branch references matching the repository's actual default branch and name.
7. **Quick Sanity Check**: After touching `scripts/install.sh` or `package.json`, run `bash -n scripts/install.sh` and `npm run build` whenever feasible to catch syntax or bundling breaks early.

---

*Remember: In total darkness, every decibel matters. Keep the button simple; make the audio unforgettable.*