# The Sound Response Check

**Site-19 // Acoustic Containment Chamber 04** — A blindfolded, single-button psychological horror experience built with Web Audio API (3D HRTF binaural spatialization), passive head-tracking, and a live Three.js CCTV observation booth display.

> **Input:** Exactly **one button** (`Spacebar`, `Enter`, or a single USB arcade button).  
> **Head Tracking:** Optional — passive spatial audio anchoring only. If no phone tracker is connected, everything still works smoothly in fixed-head mode.

---

## Quick Install & Run (Copy & Paste)

Pick **one** of the two options below, open **Terminal** (macOS) or **PowerShell** (Windows), paste the command, and press **Enter**.

You do **not** need Node.js, Git, or admin rights preinstalled — the script handles setup automatically into `~/sound-response-check` (and updates cleanly when you re-run it).

### Option 1: Experience Only (Player + Optional Head Tracker)
Use this to **run and demo the actual experience** (no editor UI).

**macOS (Terminal):**
```bash
curl -fsSL https://raw.githubusercontent.com/Adrianoowo/sound-response-check/main/scripts/install.sh | bash -s -- player
```

**Windows (PowerShell):**
```powershell
$env:SRC_MODE="player"; irm "https://raw.githubusercontent.com/Adrianoowo/sound-response-check/main/scripts/install.ps1" | iex
```

### Option 2: Full Studio (Editor + Player + Tracker + Relay)
Use this to install **everything**, including the visual timeline / 360° spatial editor, Gemini TTS baking tools, scenario saving, player, and head-tracking relay.

**macOS (Terminal):**
```bash
curl -fsSL https://raw.githubusercontent.com/Adrianoowo/sound-response-check/main/scripts/install.sh | bash -s -- full
```

**Windows (PowerShell):**
```powershell
$env:SRC_MODE="full"; irm "https://raw.githubusercontent.com/Adrianoowo/sound-response-check/main/scripts/install.ps1" | iex
```

---

## What Happens When It Starts

- Your browser opens automatically to the app:
  - **Experience Only:** `https://localhost:4173/src/player/index.html`
  - **Full Studio:** `https://localhost:3000/src/editor/index.html` *(player is also available at `https://localhost:3000/src/player/index.html`)*
- **Browser security warning?** You will probably see *"Your connection is not private"* the first time. That is normal — the app uses a local self-signed HTTPS certificate so phone head-tracking works over Wi-Fi. Click **Advanced → Proceed to localhost**.
- **Put on headphones** and click **INITIALIZE AUDIO & FEED** (or press **Spacebar**).
- **To stop everything:** press **`Ctrl+C`** in the Terminal / PowerShell window (or close the window).

## Optional: Gemini TTS API Key (Full Studio Only)

The experience already ships with pre-baked audio files in `public/assets/audio/` so **no API key is needed** to run or demo it.  
If you want to generate new voice lines inside the Editor, either paste a Gemini API key into the TTS panel or create a `.env` file in the project folder:

```env
GEMINI_API_KEY=your_key_here
```

## Troubleshooting

- **Repository is private / download fails?**  
  The one-line URL commands require the GitHub repo to be **public**. If it is private, download the repo ZIP from GitHub (or `git clone` it with your account), unzip it, open Terminal / PowerShell inside that folder, and run:
  - macOS: `./scripts/install.sh player` (or `full`)
  - Windows: `.\scripts\install.ps1 -Mode player` (or `full`)
- **Running again later?** Just paste the same command again — it pulls the latest updates automatically (if installed via Git) and launches right away.
- **No sound?** Make sure headphones are selected as your system output, click inside the page once, and check your system volume.
