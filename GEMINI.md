# GEMINI.md — "Press to Feel" Project Guide & Rules

> **Course**: Devine — Digital Design & Development (Academic Year 2026–2027)  
> **Brief**: *"Create an experience, digital or hybrid, that a person interacts with through exactly one button, and that reliably makes them feel and experience a targeted emotion."*  
> **Core Concept**: **Blindfolded Audiometric Horror Experience ("The Sound Response Check")**  
> **Philosophy**: **Human-first — AI in the loop · Learning by doing · Trust the process**

---

## 1. Project Overview & Concept Vision

### 1.1 The Concept: "The Hearing Test"
A psychological horror experience masquerading as a routine clinical audio calibration or standardized hearing evaluation. 
- The participant sits wearing high-fidelity headphones and a **blindfold equipped with head-tracking (X-rotation / yaw)**, depriving them of visual references and heightening auditory acuity and physical vulnerability.
- The participant rests their finger on **exactly ONE physical tactile button** (arcade button wired via zero-delay USB encoder).
- Through voice prompts and audio cues, the subject is instructed to respond to sounds by pressing the button.
- As the subject naturally shifts or turns their head in reaction to sounds in the room, **world-locked 3D spatial audio** keeps whispers and diagnostic beeps anchored to fixed physical room coordinates, creating an uncanny sensation that sound sources exist physically in the room around them.
- The experience begins completely clinical, sterile, and predictable, but gradually degenerates into uncanny, psychological, and visceral terror.

### 1.2 Target Emotional Arc
- **Primary Emotions**: Anticipation, Dread, Paranoia, Fear, Urgency, Doubt.
- **Dynamic Tension**: The participant never knows whether the next sound will be a soft diagnostic beep, silence, an intimate spatialized whisper in one ear, or an abrupt auditory shock. The physical hesitation before pressing the button drives the psychological experience.

### 1.3 The Two Audiences (Participant vs. Spectator)
1. **The Blindfolded Participant (Core Subject)**:
   - 100% focused on acoustic sensations via headphones and tactile button input.
   - Stripped of visual feedback; all mental imagery is constructed through sound design, binaural panning, and timing.
   - Free to turn their head; 3D audio compensates dynamically to keep sounds anchored in the room space.
2. **The Spectators / Observers (The Audience)**:
   - Bystanders watching the installation in the physical space.
   - The screen is **NOT** for the participant; it is an **ambient spectator display**.
   - **Spectator Screen Aesthetic**: Minimalist, cold, and mysterious. Displays only subtle diagnostics such as the current **sound test stage/index**, reaction latency metrics, and a **pulsating spectral visualizer** reacting in real-time to the audio feed.
   - Observers watch the blindfolded subject react, flinch, turn their head, hesitate, or panic, amplifying the voyeuristic drama of the installation.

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
        PLAYER -->|Spectral Canvas Visualizer| SCREEN[Spectator Monitor]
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
    - `BiquadFilterNode` for low-pass/band-pass muffled audio effects and degradation.
    - Sub-bass rumble generators (30–60Hz) for somatic visceral tension.
    - Smooth gain ramping (`exponentialRampToValueAtTime`) to completely prevent popping/clicks.
  - Sample-based layers: Pre-recorded voice lines, binaural whispering, foley breathing/movement.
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
The experience timeline is driven by an editable JSON schema exported from the Editor:
```json
{
  "version": "1.0",
  "title": "Clinical Audiometric Baseline Test",
  "stages": [
    {
      "id": "stage_01_calibration",
      "name": "Standard Calibration",
      "instructionVoice": "assets/audio/voice/voice_calib_01.mp3",
      "cues": [
        { "time": 3.5, "type": "sine", "frequency": 1000, "duration": 0.8, "azimuth": 0, "elevation": 0 },
        { "time": 7.0, "type": "sine", "frequency": 4000, "duration": 0.8, "azimuth": 90, "elevation": 0 },
        { "time": 11.2, "type": "sine", "frequency": 500, "duration": 0.8, "azimuth": -90, "elevation": 0 }
      ],
      "timeoutSeconds": 15,
      "requireResponse": true
    },
    {
      "id": "stage_02_uncanny_whisper",
      "name": "Spatial Anomaly",
      "cues": [
        { "time": 2.0, "type": "sample", "file": "assets/audio/foley/whisper_behind.mp3", "azimuth": 180, "elevation": 10 }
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
│   │   │   └── SpatialPanner.js # HRTF 3D positioning & AudioListener yaw rotation
│   │   ├── tracking/
│   │   │   └── TrackerClient.js # WebSocket client reading head yaw angles
│   │   └── input/
│   │       └── SingleButton.js  # Button press handler (keyboard Spacebar / USB encoder)
│   ├── player/                  # Production experience & spectator screen runtime
│   │   ├── index.html           # Spectator display entry point
│   │   ├── player.js            # Scenario executor & state machine
│   │   ├── style.css            # Dark minimalist laboratory styling
│   │   └── visualizer/
│   │       └── SpectatorView.js # Canvas audio waveform & test stage display
│   ├── editor/                  # Visual timeline & spatial sequencer tool
│   │   ├── index.html           # Editor UI entry point
│   │   ├── editor.js            # Visual timeline, 360° radar sequencer, JSON export
│   │   └── editor.css           # Editor UI styling
│   └── tracker/                 # Mobile web client for prototype head-tracking
│       ├── index.html           # Mobile gyroscope calibration & streaming UI
│       └── tracker.js           # DeviceOrientationEvent to WebSocket streamer
└── .github/
    └── workflows/
        └── deploy.yml           # Automated GitHub Pages build & deploy
```

---

*Remember: In total darkness, every decibel matters. Keep the button simple; make the audio unforgettable.*