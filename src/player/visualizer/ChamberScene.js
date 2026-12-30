/**
 * ChamberScene.js — Three.js 3D CCTV Observation Feed for Acoustic Test Chamber 04
 * Part of "The Sound Response Check" (Site-19 // SCP-XXXX)
 *
 * Lightweight, low-poly monochrome security-cam / LiDAR rendering with:
 * - Procedural canvas textures (concrete seams/grime, floor drain, acoustic foam ribs)
 * - Articulated D-9412 seated silhouette (head yaw mirrors TrackerClient)
 * - Desk compliance switch box with LED reacting to SingleButton & alert states
 * - Spatial acoustic ripples anchored to exact (azimuth, elevation, distance) coords
 * - Ambiguous SCP-XXXX distortion that ONLY relocates during/after static tear bursts
 * - Single-pass CCTV post-processing shader (barrel lens, monochrome/phosphor grade,
 *   scanlines, animated sensor grain, rolling sync bar, horizontal slice tearing)
 * - Graceful 2D Canvas schematic fallback if WebGL is unavailable or lost
 */

import * as THREE from 'three';

const ROOM = {
  width: 6.4,
  height: 3.6,
  depth: 6.4,
  halfW: 3.2,
  halfD: 3.2,
  headY: 1.24,
  neckY: 1.15
};

const CLAMP_BOUNDS = {
  x: 2.9,
  yMin: 0.22,
  yMax: 3.28,
  z: 2.9
};

/**
 * Match SpatialPanner.js polar coordinate convention:
 * azimuthDeg: 0 = front (-Z), +90 = right (+X), -90 = left (-X), ±180 = rear (+Z)
 * elevationDeg: 0 = ear level, +90 = up (+Y), -90 = down (-Y)
 */
function polarToRoom(azimuthDeg = 0, elevationDeg = 0, distanceMeters = 1.6, clamp = true) {
  const azRad = (azimuthDeg * Math.PI) / 180;
  const elRad = (elevationDeg * Math.PI) / 180;
  const d = Math.max(0.25, distanceMeters);

  let x = d * Math.sin(azRad) * Math.cos(elRad);
  let y = ROOM.headY + d * Math.sin(elRad);
  let z = -d * Math.cos(azRad) * Math.cos(elRad);

  if (clamp) {
    x = Math.max(-CLAMP_BOUNDS.x, Math.min(CLAMP_BOUNDS.x, x));
    y = Math.max(CLAMP_BOUNDS.yMin, Math.min(CLAMP_BOUNDS.yMax, y));
    z = Math.max(-CLAMP_BOUNDS.z, Math.min(CLAMP_BOUNDS.z, z));
  }

  return new THREE.Vector3(x, y, z);
}

function createConcreteTexture(size = 512, seed = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Deterministic PRNG for repeatable sterile grime
  let s = seed * 16807 % 2147483647;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };

  ctx.fillStyle = '#4c5254';
  ctx.fillRect(0, 0, size, size);

  // Subtle mottling blobs
  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 24 + rand() * 88;
    const v = 64 + Math.floor(rand() * 26);
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, `rgba(${v}, ${v + 2}, ${v + 3}, 0.22)`);
    g.addColorStop(1, `rgba(${v}, ${v + 2}, ${v + 3}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Fine mineral grain
  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bright = rand() > 0.5 ? 210 : 25;
    const alpha = 0.03 + rand() * 0.07;
    ctx.fillStyle = `rgba(${bright},${bright},${bright},${alpha})`;
    ctx.fillRect(x, y, 1 + (rand() > 0.8 ? 1 : 0), 1);
  }

  // Poured concrete panel seams
  ctx.strokeStyle = 'rgba(22, 26, 28, 0.55)';
  ctx.lineWidth = 2;
  const step = size / 2;
  for (let p = step; p < size; p += step) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Form-tie holes
  ctx.fillStyle = 'rgba(20, 23, 25, 0.65)';
  const offsets = [step * 0.2, step * 0.8, step * 1.2, step * 1.8];
  for (const ox of offsets) {
    for (const oy of offsets) {
      ctx.beginPath();
      ctx.arc(ox, oy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Faint vertical water/dust streaks from top seam
  for (let i = 0; i < 18; i++) {
    const x = rand() * size;
    const h = 40 + rand() * 140;
    const g = ctx.createLinearGradient(x, 0, x, h);
    g.addColorStop(0, 'rgba(20, 22, 24, 0.22)');
    g.addColorStop(1, 'rgba(20, 22, 24, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 2 + rand() * 6, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFloorTexture(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  let s = 4219;
  const rand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };

  ctx.fillStyle = '#3b4042';
  ctx.fillRect(0, 0, size, size);

  // Subtle speckle wear
  for (let i = 0; i < 2800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = rand() > 0.5 ? 190 : 18;
    ctx.fillStyle = `rgba(${v},${v},${v},${0.025 + rand() * 0.055})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  // Concrete floor grid seams (4x4 slabs)
  ctx.strokeStyle = 'rgba(18, 21, 23, 0.65)';
  ctx.lineWidth = 2;
  const cell = size / 4;
  for (let i = 0; i <= 4; i++) {
    const p = i * cell;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Subtle safety boundary line around center chair pad
  ctx.strokeStyle = 'rgba(130, 140, 142, 0.25)';
  ctx.lineWidth = 2;
  ctx.strokeRect(cell * 1.15, cell * 1.15, cell * 1.7, cell * 1.7);

  // Centered metal floor drain grate
  const cx = size / 2;
  const cy = size * 0.72;
  const dw = 44;
  ctx.fillStyle = '#1f2325';
  ctx.fillRect(cx - dw / 2, cy - dw / 2, dw, dw);
  ctx.strokeStyle = '#60686b';
  ctx.lineWidth = 2;
  ctx.strokeRect(cx - dw / 2, cy - dw / 2, dw, dw);
  ctx.fillStyle = '#0d0f10';
  for (let y = cy - dw / 2 + 6; y < cy + dw / 2 - 4; y += 7) {
    ctx.fillRect(cx - dw / 2 + 5, y, dw - 10, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFoamTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#202426';
  ctx.fillRect(0, 0, size, size);

  const ribs = 16;
  const step = size / ribs;
  for (let i = 0; i < ribs; i++) {
    const x = i * step;
    const g = ctx.createLinearGradient(x, 0, x + step, 0);
    g.addColorStop(0, '#16191b');
    g.addColorStop(0.5, '#343a3d');
    g.addColorStop(1, '#16191b');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, step, size);
  }

  ctx.strokeStyle = 'rgba(12, 14, 15, 0.7)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, size - 3, size - 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const CCTV_POST_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const CCTV_POST_FRAG = /* glsl */ `
  precision mediump float;
  uniform sampler2D tDiffuse;
  uniform float uTime;
  uniform vec2 uResolution;
  uniform vec2 uLowRes;
  uniform float uGlitch;
  uniform float uDegrade;
  uniform float uSyncBarY;
  uniform float uHumBarY;
  uniform float uLumaDrop;
  uniform float uAlertTint;
  uniform vec3 uAlertColor;
  uniform float uFrameHoldAge;

  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise1d(float x) {
    float i = floor(x);
    float f = fract(x);
    return mix(hash(vec2(i, 3.1)), hash(vec2(i + 1.0, 3.1)), f * f * (3.0 - 2.0 * f));
  }

  vec2 barrelDistort(vec2 uv, float amount) {
    vec2 centered = uv * 2.0 - 1.0;
    float r2 = dot(centered, centered);
    centered *= 1.0 + amount * r2;
    return centered * 0.5 + 0.5;
  }

  void main() {
    float d = clamp(uDegrade, 0.0, 1.0);
    float g = clamp(uGlitch, 0.0, 1.0);

    // Stronger cheap wide-angle security lens barrel warp
    vec2 uv = barrelDistort(vUv, 0.068 + d * 0.028);

    // Choppy live static tick (~18Hz boiling noise even when video frame is frozen)
    float noiseTick = floor(uTime * 18.0);
    float jitterY = (hash(vec2(noiseTick, 7.3)) - 0.5) * (0.003 + 0.006 * d + 0.018 * g);
    uv.y += jitterY;

    // Interlace combing (odd/even lines shift apart)
    float rowIndex = floor(uv.y * 220.0);
    float isOdd = mod(rowIndex, 2.0);
    float combShift = (isOdd - 0.5) * (0.0022 + 0.0045 * d + 0.012 * g);
    uv.x += combShift;

    // Persistent subtle horizontal wobble from dying sync crystal
    float wobble = sin(uv.y * 42.0 + uTime * (6.0 + d * 10.0)) * (0.0018 + d * 0.0048);
    uv.x += wobble;

    // Horizontal slice tearing (subtly during degradation, sharper on glitches)
    float tearAmt = g + max(0.0, d - 0.35) * 0.38;
    if (tearAmt > 0.04) {
      float band = floor(uv.y * 24.0 + noiseTick * 0.65);
      float bandRand = hash(vec2(band, noiseTick));
      if (bandRand > mix(0.95, 0.44, clamp(tearAmt, 0.0, 1.0))) {
        float shift = (hash(vec2(band, noiseTick + 19.0)) - 0.5) * (0.030 + 0.090 * tearAmt);
        uv.x += shift;
      }
      float syncDist = abs(uv.y - uSyncBarY);
      if (syncDist < 0.12) {
        float pull = 1.0 - syncDist / 0.12;
        uv.x += sin(uv.y * 92.0 + uTime * 34.0) * 0.032 * pull * clamp(tearAmt, 0.0, 1.0);
      }
    }

    // Clamp outside warped cheap-lens border
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      gl_FragColor = vec4(0.015, 0.018, 0.019, 1.0);
      return;
    }

    // Blocky cheap compression pixelation on top of low-res render target
    vec2 grid = mix(vec2(340.0, 192.0), vec2(236.0, 132.0), d);
    vec2 blockUv = (floor(uv * grid) + 0.5) / grid;
    vec2 sampleUv = mix(uv, blockUv, 0.42 + d * 0.24);

    // Heavy horizontal analog smear & composite ringing ghost echo
    float px = 1.0 / max(uLowRes.x, 120.0);
    float sep = px * (0.95 + d * 1.1 + g * 2.6);
    vec3 cCenter = texture2D(tDiffuse, sampleUv).rgb;
    vec3 cLeft = texture2D(tDiffuse, clamp(sampleUv - vec2(sep, 0.0), 0.0, 1.0)).rgb;
    vec3 cRight = texture2D(tDiffuse, clamp(sampleUv + vec2(sep * 0.7, 0.0), 0.0, 1.0)).rgb;
    vec3 cGhost = texture2D(tDiffuse, clamp(sampleUv - vec2(px * (3.8 + d * 2.5), 0.0), 0.0, 1.0)).rgb;
    vec3 col = cCenter * 0.48 + cLeft * 0.24 + cRight * 0.14 + cGhost * 0.14;

    // Cheap chroma bleed error (barely desaturated muddy greenish/grey security feed)
    float rBleed = texture2D(tDiffuse, clamp(sampleUv + vec2(px * (1.2 + d * 1.4), 0.0), 0.0, 1.0)).r;
    col.r = mix(col.r, rBleed, 0.32 + d * 0.25);

    // Linear-to-sRGB transfer (WebGLRenderTarget stores linear light in Three.js r155+)
    col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));

    // Sickly cold monochrome security-cam tint (preserves strong LED hues faintly)
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 mono = vec3(luma) * vec3(0.92, 0.99, 0.95);
    float chroma = length(col - vec3(luma));
    float keepColor = smoothstep(0.09, 0.38, chroma) * (0.58 - d * 0.18);
    vec3 graded = mix(mono, col, max(0.18, keepColor));

    // Terrible dynamic range: milky lifted blacks, harsh blown fluorescent highlights, murky fog
    graded = (graded - 0.5) * (1.16 + d * 0.18) + (0.46 - d * 0.03);
    graded = mix(graded, vec3(0.14, 0.155, 0.15), 0.11 + d * 0.10); // dirty glass veil

    // Cheap 5-bit / 6-bit DVR posterization banding
    float levels = mix(40.0, 22.0, d);
    graded = floor(clamp(graded, 0.0, 1.0) * levels + 0.5) / levels;

    // Dirty/fogged glass blotches (static spatial grime on lens)
    float smudge1 = smoothstep(0.55, 0.0, length(vUv - vec2(0.22, 0.34)));
    float smudge2 = smoothstep(0.45, 0.0, length(vUv - vec2(0.76, 0.68)));
    float grime = (smudge1 * 0.09 + smudge2 * 0.07) * (0.75 + d * 0.65);
    graded = mix(graded, vec3(0.28, 0.30, 0.29), grime);

    // Coarse animated ISO snow + fine sensor grain (eerie & damaged while D-9412/SCP-XXXX stay faintly legible)
    float fineGrain = (hash(floor(uv * uResolution * 0.58) + fract(noiseTick * 0.371)) - 0.5);
    float coarseGrain = (hash(floor(uv * vec2(220.0, 124.0)) + noiseTick * 1.9) - 0.5);
    float staticAmp = 0.13 + d * 0.11 + g * 0.18;
    graded += fineGrain * staticAmp * 0.60 + coarseGrain * staticAmp * 0.28;

    // Subtle salt-and-pepper dropouts / dead sensor snow specks
    float speckSeed = hash(floor(uv * vec2(320.0, 180.0)) + noiseTick * 4.3);
    float speckThresh = 0.993 - d * 0.010 - g * 0.028;
    if (speckSeed > speckThresh) {
      graded += vec3(0.20 + d * 0.10);
    } else if (speckSeed < (0.005 + d * 0.008 + g * 0.022)) {
      graded *= 0.34;
    }

    // Thick analog CRT/CCTV scanlines
    float scanline = sin(uv.y * 240.0 * 3.14159) * (0.042 + d * 0.022);
    graded -= scanline;

    // Always-present slow AC mains hum bar (gets dirtier as camera degrades)
    float humDist = abs(uv.y - uHumBarY);
    float humMask = smoothstep(0.14, 0.0, humDist);
    float humSnow = hash(vec2(floor(uv.x * 160.0), floor(uv.y * 90.0)) + noiseTick * 2.1);
    graded = mix(graded, graded * 0.68 + vec3(humSnow * 0.28), humMask * (0.16 + d * 0.20));

    // Rolling VHS/CCTV sync tear bar during glitches or high degradation
    float barMask = smoothstep(0.10, 0.0, abs(uv.y - uSyncBarY));
    if (tearAmt > 0.02) {
      float snow = hash(vec2(floor(uv.x * 210.0), floor(uv.y * 120.0)) + noiseTick * 3.7);
      graded = mix(graded, vec3(snow * 0.78), barMask * clamp(tearAmt, 0.0, 1.0) * 0.46);

      float tearLine = step(0.955 - clamp(tearAmt, 0.0, 1.0) * 0.12, noise1d(uv.y * 105.0 + noiseTick * 8.7));
      graded += tearLine * vec3(0.22 * clamp(tearAmt, 0.0, 1.0));
    }

    // Subtle macro-block dropout rectangles on severe decay/glitches
    float macroRoll = hash(floor(uv * vec2(20.0, 14.0)) + floor(uTime * 8.0));
    if (macroRoll > (0.996 - d * 0.009 - g * 0.040)) {
      float blockNoise = hash(floor(uv * vec2(96.0, 54.0)) + noiseTick);
      graded = mix(graded, vec3(0.08 + blockNoise * 0.22), 0.50);
    }

    // Permanent tiny stuck/dead pixels (cheap aging sensor, small pinpoints)
    float deadCell = hash(floor(vUv * vec2(320.0, 180.0)) + vec2(11.3, 4.7));
    if (deadCell > (0.9992 - d * 0.0012)) {
      graded = mix(graded, vec3(0.88), 0.7);
    }

    // Slight flash/flicker when choppy frame holds stale slightly before next tick
    graded *= (1.0 - clamp(uFrameHoldAge * 0.04 * d, 0.0, 0.08));

    // Subtle alert tint (desaturated amber/red wash on barrier drop / containment)
    if (uAlertTint > 0.001) {
      graded = mix(graded, graded * uAlertColor + uAlertColor * 0.06, uAlertTint * 0.56);
    }

    // Temporary luminance dropout
    graded *= (1.0 - clamp(uLumaDrop, 0.0, 0.78));

    // Heavy dirty corner vignette
    vec2 vigUv = vUv * 2.0 - 1.0;
    float vig = 1.0 - dot(vigUv * vec2(0.92, 0.96), vigUv * vec2(0.92, 0.96)) * (0.56 + d * 0.14);
    vig = clamp(vig, 0.22, 1.0);
    graded *= vig;

    gl_FragColor = vec4(clamp(graded, 0.0, 1.0), 1.0);
  }
`;

const ANOMALY_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ANOMALY_FRAG = /* glsl */ `
  precision mediump float;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uGlitch;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(41.7, 289.3))) * 43758.5453);
  }

  void main() {
    vec2 uv = vUv;
    // Slight vertical shear flicker
    float row = floor(uv.y * 36.0);
    float drift = (hash(vec2(row, floor(uTime * 12.0))) - 0.5) * (0.04 + uGlitch * 0.14);
    float x = (uv.x - 0.5 + drift) * 2.0;

    // Tapered ambiguous humanoid-height silhouette (no crisp monster anatomy)
    float bodyWidth = mix(0.68, 0.48, smoothstep(0.0, 0.72, uv.y));
    bodyWidth *= 1.0 - 0.55 * smoothstep(0.76, 1.0, uv.y);
    float edgeDist = abs(x) / max(bodyWidth, 0.12);
    float mask = (1.0 - smoothstep(0.45, 1.0, edgeDist));
    mask *= smoothstep(0.0, 0.12, uv.y) * (1.0 - smoothstep(0.86, 1.0, uv.y));

    // Faint scanline-wireframe interference pattern
    float scan = 0.5 + 0.5 * sin(uv.y * 120.0 + uTime * 7.0);
    float speck = hash(floor(vec2(uv.x * 48.0, uv.y * 90.0)) + floor(uTime * 14.0));
    float density = mask * (0.45 + 0.35 * scan + 0.25 * speck);

    // Dark void core with faint grey wireframe shimmer on edges
    float edgeRim = smoothstep(0.45, 0.88, edgeDist) * (1.0 - smoothstep(0.88, 1.0, edgeDist));
    vec3 col = mix(vec3(0.03, 0.035, 0.038), vec3(0.46, 0.51, 0.52), edgeRim * 0.7 + speck * 0.22);

    float alpha = density * (uOpacity + uGlitch * 0.14);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.82));
  }
`;

const VOL_CONE_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const VOL_CONE_FRAG = /* glsl */ `
  precision mediump float;
  uniform float uIntensity;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    float verticalFade = smoothstep(0.0, 0.82, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
    float fresnel = pow(abs(dot(normalize(vNormal), normalize(vViewPos))), 1.65);
    float alpha = verticalFade * fresnel * uIntensity * 0.085;
    gl_FragColor = vec4(0.76, 0.82, 0.80, alpha);
  }
`;

const MAX_DEGRADATION = 0.78;

export class ChamberScene {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {Object} [options]
   * @param {Function} [options.onSignalChange] - Called when signal status changes ('NOMINAL' | 'INTERFERENCE' | 'DEGRADED' | 'FIELD DROP')
   */
  constructor(canvas, { onSignalChange } = {}) {
    this.canvas = canvas;
    this.onSignalChange = onSignalChange || (() => {});
    this.isFallback = false;
    this.disposed = false;

    this.prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Runtime state
    this.elapsed = 0;
    this.targetYawDeg = 0;
    this.currentYawDeg = 0;
    this.isLiveTracker = false;
    this.buttonPressed = false;
    this.buttonVisualPos = 0;
    this.buttonPulse = 0;

    this.hotMicActive = false;
    this.intercomDead = false;
    this.alertMode = 'nominal'; // 'nominal' | 'barrier_drop' | 'containment_red'
    this.alertTimer = 0;
    this.alertTint = 0;

    this.flickerTimer = 0;
    this.flickerDuration = 0;
    this.smoothRms = 0;

    // Static / tracking-tear & progressive degradation state
    this.staticTimer = 0;
    this.staticDuration = 0;
    this.staticPeakIntensity = 0;
    this.staticHeld = false;
    this.staticHeldIntensity = 0;
    this.syncBarY = 0.5;
    this.humBarY = 0.25;
    this.glitchIntensity = 0;
    this.lumaDrop = 0;
    this.degradation = 0.18; // Already rough out of the box; climbs to 1.0 over time + glitches
    this.baseDegradation = 0.18;
    this.nextAutoGlitchAt = 6.5;
    this.lastCaptureTime = -1;
    this.frameHoldAge = 0;
    this.lastLowResW = 0;
    this.lastLowResH = 0;
    this.lastSignalState = 'NOMINAL';

    // Anomaly (SCP-XXXX) state — strictly relocates during static bursts
    this.anomaly = {
      azimuth: 168,
      distance: 2.35,
      opacity: 0.40,
      scale: 1.0,
      visible: true
    };
    this.pendingAnomalyTarget = null;
    this.anomalySwappedInBurst = false;

    // Active acoustic ripples
    this.ripples = [];

    // Camera base setup (fixed elevated corner CCTV angle)
    this.baseCamPos = new THREE.Vector3(-2.55, 2.92, -2.48);
    this.baseCamTarget = new THREE.Vector3(0.06, 1.04, 0.22);

    this.texturesToDispose = [];
    this.geometriesToDispose = [];
    this.materialsToDispose = [];

    this._initRenderer();
  }

  _initRenderer() {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: false,
        alpha: false,
        powerPreference: 'default',
        preserveDrawingBuffer: false
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      this.renderer.setClearColor(0x07090a, 1);
      this.renderer.shadowMap.enabled = false; // Lightweight for Pi / laptops
      this.renderer.toneMapping = THREE.NoToneMapping;

      this._handleContextLost = (e) => {
        e.preventDefault();
        this._switchToFallback();
      };
      this.canvas.addEventListener('webglcontextlost', this._handleContextLost, false);

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x161b1c);
      this.scene.fog = new THREE.FogExp2(0x161b1c, 0.036);

      this.camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 28);
      this.camera.position.copy(this.baseCamPos);
      this.camera.lookAt(this.baseCamTarget);

      this._buildChamber();
      this._buildLighting();
      this._buildDeskAndSwitch();
      this._buildSubject();
      this._buildAnomaly();
      this._buildPostProcess();
      this.resize();
    } catch (err) {
      console.warn('[ChamberScene] WebGL unavailable, falling back to 2D CCTV schematic:', err);
      this._switchToFallback();
    }
  }

  _switchToFallback() {
    if (this.isFallback) return;
    this.isFallback = true;
    this.fallbackCtx = this.canvas.getContext('2d');
    this.resize();
  }

  _trackGeo(g) {
    this.geometriesToDispose.push(g);
    return g;
  }

  _trackMat(m) {
    this.materialsToDispose.push(m);
    return m;
  }

  _trackTex(t) {
    this.texturesToDispose.push(t);
    return t;
  }

  _buildChamber() {
    const wallTex = this._trackTex(createConcreteTexture(512, 11));
    wallTex.repeat.set(2, 1);
    const floorTex = this._trackTex(createFloorTexture(512));
    const foamTex = this._trackTex(createFoamTexture(256));
    foamTex.repeat.set(1.5, 1);

    const wallMat = this._trackMat(new THREE.MeshStandardMaterial({
      map: wallTex,
      color: 0xc2cbcd,
      roughness: 0.9,
      metalness: 0.05
    }));

    const floorMat = this._trackMat(new THREE.MeshStandardMaterial({
      map: floorTex,
      color: 0xb2bbbd,
      roughness: 0.86,
      metalness: 0.08
    }));

    const ceilingMat = this._trackMat(new THREE.MeshStandardMaterial({
      color: 0x4b5356,
      roughness: 0.95,
      metalness: 0.04
    }));

    const trimMat = this._trackMat(new THREE.MeshStandardMaterial({
      color: 0x2c3235,
      roughness: 0.72,
      metalness: 0.28
    }));

    const foamMat = this._trackMat(new THREE.MeshStandardMaterial({
      map: foamTex,
      color: 0x9aa3a6,
      roughness: 0.98,
      metalness: 0.02
    }));

    // Floor & ceiling
    const floor = new THREE.Mesh(this._trackGeo(new THREE.PlaneGeometry(ROOM.width, ROOM.depth)), floorMat);
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    const ceiling = new THREE.Mesh(this._trackGeo(new THREE.PlaneGeometry(ROOM.width, ROOM.depth)), ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = ROOM.height;
    this.scene.add(ceiling);

    // 4 Concrete walls
    const wallGeoFB = this._trackGeo(new THREE.PlaneGeometry(ROOM.width, ROOM.height));
    const wallGeoLR = this._trackGeo(new THREE.PlaneGeometry(ROOM.depth, ROOM.height));

    const frontWall = new THREE.Mesh(wallGeoFB, wallMat);
    frontWall.position.set(0, ROOM.height / 2, -ROOM.halfD);
    this.scene.add(frontWall);

    const backWall = new THREE.Mesh(wallGeoFB, wallMat);
    backWall.position.set(0, ROOM.height / 2, ROOM.halfD);
    backWall.rotation.y = Math.PI;
    this.scene.add(backWall);

    const leftWall = new THREE.Mesh(wallGeoLR, wallMat);
    leftWall.position.set(-ROOM.halfW, ROOM.height / 2, 0);
    leftWall.rotation.y = Math.PI / 2;
    this.scene.add(leftWall);

    const rightWall = new THREE.Mesh(wallGeoLR, wallMat);
    rightWall.position.set(ROOM.halfW, ROOM.height / 2, 0);
    rightWall.rotation.y = -Math.PI / 2;
    this.scene.add(rightWall);

    // Corner concrete pilasters
    const pilasterGeo = this._trackGeo(new THREE.BoxGeometry(0.22, ROOM.height, 0.22));
    const corners = [
      [-ROOM.halfW + 0.08, -ROOM.halfD + 0.08],
      [ROOM.halfW - 0.08, -ROOM.halfD + 0.08],
      [-ROOM.halfW + 0.08, ROOM.halfD - 0.08],
      [ROOM.halfW - 0.08, ROOM.halfD - 0.08]
    ];
    for (const [cx, cz] of corners) {
      const p = new THREE.Mesh(pilasterGeo, trimMat);
      p.position.set(cx, ROOM.height / 2, cz);
      this.scene.add(p);
    }

    // Acoustic foam baffle panels along left, right, and rear walls
    const baffleGeo = this._trackGeo(new THREE.BoxGeometry(1.15, 1.48, 0.06));
    const bafflePositions = [
      // Right wall (+X)
      { x: ROOM.halfW - 0.03, y: 1.45, z: -1.35, ry: -Math.PI / 2 },
      { x: ROOM.halfW - 0.03, y: 1.45, z: 0.0, ry: -Math.PI / 2 },
      { x: ROOM.halfW - 0.03, y: 1.45, z: 1.35, ry: -Math.PI / 2 },
      // Back wall (+Z)
      { x: -1.55, y: 1.45, z: ROOM.halfD - 0.03, ry: Math.PI },
      { x: -0.25, y: 1.45, z: ROOM.halfD - 0.03, ry: Math.PI },
      // Left wall (-X)
      { x: -ROOM.halfW + 0.03, y: 1.45, z: 1.25, ry: Math.PI / 2 },
      { x: -ROOM.halfW + 0.03, y: 1.45, z: -0.1, ry: Math.PI / 2 }
    ];
    for (const b of bafflePositions) {
      const mesh = new THREE.Mesh(baffleGeo, foamMat);
      mesh.position.set(b.x, b.y, b.z);
      mesh.rotation.y = b.ry;
      this.scene.add(mesh);
    }

    // Upper front-wall one-way observation window glass strip
    const windowFrame = new THREE.Mesh(
      this._trackGeo(new THREE.BoxGeometry(3.4, 0.82, 0.08)),
      trimMat
    );
    windowFrame.position.set(0, 2.38, -ROOM.halfD + 0.04);
    this.scene.add(windowFrame);

    const glassMat = this._trackMat(new THREE.MeshStandardMaterial({
      color: 0x0a0d0e,
      emissive: 0x111718,
      emissiveIntensity: 0.45,
      roughness: 0.14,
      metalness: 0.85
    }));
    const glassPane = new THREE.Mesh(
      this._trackGeo(new THREE.PlaneGeometry(3.22, 0.66)),
      glassMat
    );
    glassPane.position.set(0, 2.38, -ROOM.halfD + 0.085);
    this.scene.add(glassPane);

    // Subtle vertical mullions
    const mullionGeo = this._trackGeo(new THREE.BoxGeometry(0.04, 0.72, 0.04));
    for (const mx of [-1.05, 1.05]) {
      const m = new THREE.Mesh(mullionGeo, trimMat);
      m.position.set(mx, 2.38, -ROOM.halfD + 0.08);
      this.scene.add(m);
    }

    // Front-wall intercom speaker box & LED
    const speakerBox = new THREE.Mesh(
      this._trackGeo(new THREE.BoxGeometry(0.46, 0.24, 0.06)),
      trimMat
    );
    speakerBox.position.set(0, 1.66, -ROOM.halfD + 0.04);
    this.scene.add(speakerBox);

    this.intercomLedMat = this._trackMat(new THREE.MeshBasicMaterial({ color: 0x9aa6a8 }));
    const intercomLed = new THREE.Mesh(
      this._trackGeo(new THREE.BoxGeometry(0.05, 0.03, 0.02)),
      this.intercomLedMat
    );
    intercomLed.position.set(0.16, 1.72, -ROOM.halfD + 0.075);
    this.scene.add(intercomLed);

    // Rear-right containment door + magnetic latch indicator LED
    const doorFrame = new THREE.Mesh(
      this._trackGeo(new THREE.BoxGeometry(1.18, 2.28, 0.09)),
      trimMat
    );
    doorFrame.position.set(1.62, 1.14, ROOM.halfD - 0.045);
    this.scene.add(doorFrame);

    const doorPanel = new THREE.Mesh(
      this._trackGeo(new THREE.BoxGeometry(1.02, 2.16, 0.06)),
      this._trackMat(new THREE.MeshStandardMaterial({
        color: 0x373c3f,
        roughness: 0.65,
        metalness: 0.45
      }))
    );
    doorPanel.position.set(1.62, 1.1, ROOM.halfD - 0.065);
    this.scene.add(doorPanel);

    const doorHandle = new THREE.Mesh(
      this._trackGeo(new THREE.BoxGeometry(0.18, 0.04, 0.06)),
      this._trackMat(new THREE.MeshStandardMaterial({ color: 0x7b8285, metalness: 0.7, roughness: 0.35 }))
    );
    doorHandle.position.set(1.26, 1.06, ROOM.halfD - 0.1);
    this.scene.add(doorHandle);

    this.doorLatchLedMat = this._trackMat(new THREE.MeshBasicMaterial({ color: 0x9aa6a8 }));
    const doorLed = new THREE.Mesh(
      this._trackGeo(new THREE.BoxGeometry(0.08, 0.04, 0.03)),
      this.doorLatchLedMat
    );
    doorLed.position.set(1.62, 2.34, ROOM.halfD - 0.09);
    this.scene.add(doorLed);

    // Ceiling subtle structural beam + conduit pipe
    const beam = new THREE.Mesh(
      this._trackGeo(new THREE.BoxGeometry(ROOM.width, 0.12, 0.14)),
      trimMat
    );
    beam.position.set(0, ROOM.height - 0.06, 1.1);
    this.scene.add(beam);

    // Subtle floor reference rings (LiDAR measurement ticks, very low contrast)
    const ringMat = this._trackMat(new THREE.MeshBasicMaterial({
      color: 0x626b6d,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide
    }));
    for (const r of [1.0, 2.0]) {
      const ring = new THREE.Mesh(
        this._trackGeo(new THREE.RingGeometry(r - 0.012, r + 0.012, 48)),
        ringMat
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, 0.008, 0);
      this.scene.add(ring);
    }
  }

  _buildLighting() {
    // Slightly brighter clinical room lighting — lack of clarity comes from the awful CCTV camera, not pitch darkness
    this.ambientLight = new THREE.AmbientLight(0xb6c2c4, 0.58);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0xcdd8da, 0x3b4447, 1.42);
    this.scene.add(this.hemiLight);

    // Overhead recessed fluorescent fixture
    const housing = new THREE.Mesh(
      this._trackGeo(new THREE.BoxGeometry(1.5, 0.08, 0.42)),
      this._trackMat(new THREE.MeshStandardMaterial({ color: 0x2f3639, roughness: 0.6 }))
    );
    housing.position.set(0, ROOM.height - 0.04, -0.15);
    this.scene.add(housing);

    this.fixtureMat = this._trackMat(new THREE.MeshBasicMaterial({ color: 0xeaf2f0 }));
    const diffuser = new THREE.Mesh(
      this._trackGeo(new THREE.PlaneGeometry(1.38, 0.3)),
      this.fixtureMat
    );
    diffuser.rotation.x = Math.PI / 2;
    diffuser.position.set(0, ROOM.height - 0.085, -0.15);
    this.scene.add(diffuser);

    // Main overhead cold fluorescent spotlight (stronger & wider so concrete walls/baffles/door read through the grain)
    this.spotLight = new THREE.SpotLight(0xe4eeec, 5.4, 18, Math.PI * 0.48, 0.72, 0.72);
    this.spotLight.position.set(0, ROOM.height - 0.14, -0.15);
    this.spotLight.target.position.set(0, 0, 0.05);
    this.scene.add(this.spotLight);
    this.scene.add(this.spotLight.target);

    // Stronger secondary bounce light so rear door, baffles, and anomaly silhouette stay visible through heavy snow
    this.rearFill = new THREE.PointLight(0xa4b0b2, 2.05, 13, 0.85);
    this.rearFill.position.set(1.4, 2.3, 2.0);
    this.scene.add(this.rearFill);

    // Front-left CCTV rim fill separating subject D-9412 clearly from the rear wall
    this.rimFill = new THREE.PointLight(0x9aa6a8, 1.42, 11, 0.9);
    this.rimFill.position.set(-2.0, 2.1, -1.8);
    this.scene.add(this.rimFill);

    // Soft volumetric light cone beneath overhead fluorescent
    const coneGeo = this._trackGeo(new THREE.ConeGeometry(2.65, 3.45, 28, 1, true));
    this.volConeMat = this._trackMat(new THREE.ShaderMaterial({
      uniforms: {
        uIntensity: { value: 1.0 }
      },
      vertexShader: VOL_CONE_VERT,
      fragmentShader: VOL_CONE_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    }));
    const volCone = new THREE.Mesh(coneGeo, this.volConeMat);
    volCone.position.set(0, ROOM.height - 1.82, -0.12);
    this.scene.add(volCone);
  }

  _buildDeskAndSwitch() {
    const metalMat = this._trackMat(new THREE.MeshStandardMaterial({
      color: 0x3b4144,
      roughness: 0.58,
      metalness: 0.52
    }));

    const darkMat = this._trackMat(new THREE.MeshStandardMaterial({
      color: 0x1a1e20,
      roughness: 0.65,
      metalness: 0.35
    }));

    const deskGroup = new THREE.Group();
    deskGroup.position.set(0, 0, -0.66);

    // Tabletop
    const top = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.96, 0.04, 0.52)), metalMat);
    top.position.y = 0.72;
    deskGroup.add(top);

    // 4 bolted legs
    const legGeo = this._trackGeo(new THREE.BoxGeometry(0.04, 0.72, 0.04));
    for (const [lx, lz] of [[-0.42, -0.21], [0.42, -0.21], [-0.42, 0.21], [0.42, 0.21]]) {
      const leg = new THREE.Mesh(legGeo, darkMat);
      leg.position.set(lx, 0.36, lz);
      deskGroup.add(leg);
    }

    // Compliance switch enclosure
    const switchBox = new THREE.Mesh(
      this._trackGeo(new THREE.BoxGeometry(0.24, 0.07, 0.18)),
      darkMat
    );
    switchBox.position.set(0, 0.775, 0.05);
    deskGroup.add(switchBox);

    // Tactile dome button cap
    this.buttonCapMat = this._trackMat(new THREE.MeshStandardMaterial({
      color: 0x767f82,
      emissive: 0x1c2224,
      emissiveIntensity: 0.4,
      roughness: 0.42,
      metalness: 0.25
    }));
    this.buttonCap = new THREE.Mesh(
      this._trackGeo(new THREE.CylinderGeometry(0.048, 0.056, 0.032, 18)),
      this.buttonCapMat
    );
    this.buttonCap.position.set(0, 0.822, 0.05);
    deskGroup.add(this.buttonCap);

    // Desk status LED
    this.switchLedMat = this._trackMat(new THREE.MeshBasicMaterial({ color: 0xaab4b6 }));
    const led = new THREE.Mesh(
      this._trackGeo(new THREE.BoxGeometry(0.042, 0.016, 0.022)),
      this.switchLedMat
    );
    led.position.set(0.08, 0.812, -0.015);
    deskGroup.add(led);

    // Local soft LED bounce light on tabletop
    this.switchLedLight = new THREE.PointLight(0x9fb0b0, 0.35, 1.3, 2);
    this.switchLedLight.position.set(0.08, 0.9, -0.015);
    deskGroup.add(this.switchLedLight);

    // Subtle coiled cable to floor
    const cable = new THREE.Mesh(
      this._trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.76, 6)),
      darkMat
    );
    cable.position.set(-0.08, 0.38, -0.2);
    deskGroup.add(cable);

    this.scene.add(deskGroup);
  }

  _buildSubject() {
    const suitMat = this._trackMat(new THREE.MeshStandardMaterial({
      color: 0x677073,
      roughness: 0.9,
      metalness: 0.04
    }));

    const skinMat = this._trackMat(new THREE.MeshStandardMaterial({
      color: 0x8a9194,
      roughness: 0.76,
      metalness: 0.04
    }));

    const chairMat = this._trackMat(new THREE.MeshStandardMaterial({
      color: 0x252a2c,
      roughness: 0.65,
      metalness: 0.45
    }));

    const gearMat = this._trackMat(new THREE.MeshStandardMaterial({
      color: 0x16191b,
      roughness: 0.48,
      metalness: 0.38
    }));

    const sensorLedMat = this._trackMat(new THREE.MeshBasicMaterial({ color: 0xbac4c6 }));
    this.trackerLedMat = sensorLedMat;

    // Lab chair (fixed facing -Z)
    const chair = new THREE.Group();
    const seat = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.46, 0.05, 0.44)), chairMat);
    seat.position.set(0, 0.46, 0.06);
    chair.add(seat);

    const backrest = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.44, 0.44, 0.04)), chairMat);
    backrest.position.set(0, 0.72, 0.27);
    backrest.rotation.x = -0.06;
    chair.add(backrest);

    const chairLegGeo = this._trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.46, 6));
    for (const [cx, cz] of [[-0.19, -0.12], [0.19, -0.12], [-0.19, 0.24], [0.19, 0.24]]) {
      const leg = new THREE.Mesh(chairLegGeo, chairMat);
      leg.position.set(cx, 0.23, cz);
      chair.add(leg);
    }
    this.scene.add(chair);

    // Subject root
    this.subjectGroup = new THREE.Group();
    this.scene.add(this.subjectGroup);

    // Seated hips & thighs
    const pelvis = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.36, 0.14, 0.28)), suitMat);
    pelvis.position.set(0, 0.55, 0.06);
    this.subjectGroup.add(pelvis);

    const thighGeo = this._trackGeo(new THREE.BoxGeometry(0.14, 0.13, 0.42));
    for (const sx of [-0.1, 0.1]) {
      const thigh = new THREE.Mesh(thighGeo, suitMat);
      thigh.position.set(sx, 0.54, -0.18);
      this.subjectGroup.add(thigh);
    }

    const shinGeo = this._trackGeo(new THREE.BoxGeometry(0.11, 0.46, 0.11));
    for (const sx of [-0.1, 0.1]) {
      const shin = new THREE.Mesh(shinGeo, suitMat);
      shin.position.set(sx, 0.25, -0.35);
      this.subjectGroup.add(shin);
    }

    // Torso group (for subtle breathing motion)
    this.torsoGroup = new THREE.Group();
    this.torsoGroup.position.set(0, 0.62, 0.04);
    this.subjectGroup.add(this.torsoGroup);

    const torso = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.38, 0.46, 0.23)), suitMat);
    torso.position.set(0, 0.24, 0);
    this.torsoGroup.add(torso);

    const shoulders = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.46, 0.11, 0.21)), suitMat);
    shoulders.position.set(0, 0.44, -0.01);
    this.torsoGroup.add(shoulders);

    // Arms resting forward toward desk switch
    const upperArmGeo = this._trackGeo(new THREE.BoxGeometry(0.095, 0.28, 0.095));
    const forearmGeo = this._trackGeo(new THREE.BoxGeometry(0.08, 0.08, 0.38));

    const leftUpper = new THREE.Mesh(upperArmGeo, suitMat);
    leftUpper.position.set(-0.24, 0.28, -0.04);
    leftUpper.rotation.x = 0.24;
    this.torsoGroup.add(leftUpper);

    const rightUpper = new THREE.Mesh(upperArmGeo, suitMat);
    rightUpper.position.set(0.24, 0.28, -0.04);
    rightUpper.rotation.x = 0.32;
    this.torsoGroup.add(rightUpper);

    const leftFore = new THREE.Mesh(forearmGeo, suitMat);
    leftFore.position.set(-0.18, 0.16, -0.27);
    leftFore.rotation.y = -0.26;
    this.torsoGroup.add(leftFore);

    // Right forearm reaches toward center compliance switch
    const rightFore = new THREE.Mesh(forearmGeo, suitMat);
    rightFore.position.set(0.11, 0.18, -0.34);
    rightFore.rotation.y = 0.38;
    this.torsoGroup.add(rightFore);

    // Separate articulated headGroup pivoted cleanly at the neck (yaw rotation ONLY)
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, ROOM.neckY, 0.02);
    this.subjectGroup.add(this.headGroup);

    const neck = new THREE.Mesh(this._trackGeo(new THREE.CylinderGeometry(0.056, 0.068, 0.12, 10)), skinMat);
    neck.position.set(0, 0.04, 0);
    this.headGroup.add(neck);

    const head = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.19, 0.23, 0.21)), skinMat);
    head.position.set(0, 0.17, -0.01);
    this.headGroup.add(head);

    // Cognitohazard blindfold wrap (facing -Z)
    const blindfold = new THREE.Mesh(
      this._trackGeo(new THREE.BoxGeometry(0.204, 0.068, 0.222)),
      gearMat
    );
    blindfold.position.set(0, 0.185, -0.014);
    this.headGroup.add(blindfold);

    // Small nose-bridge marker so front direction is unmistakable from corner CCTV
    const nose = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.036, 0.05, 0.03)), skinMat);
    nose.position.set(0, 0.135, -0.12);
    this.headGroup.add(nose);

    // Passive IMU head-tracker pod mounted on blindfold front/temple
    const imuPod = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.058, 0.034, 0.026)), chairMat);
    imuPod.position.set(0, 0.19, -0.132);
    this.headGroup.add(imuPod);

    const imuLed = new THREE.Mesh(this._trackGeo(new THREE.BoxGeometry(0.014, 0.014, 0.012)), sensorLedMat);
    imuLed.position.set(0, 0.19, -0.146);
    this.headGroup.add(imuLed);

    // Circumaural headphones (makes head yaw very clear in monochrome silhouette)
    const band = new THREE.Mesh(
      this._trackGeo(new THREE.BoxGeometry(0.228, 0.026, 0.045)),
      gearMat
    );
    band.position.set(0, 0.295, -0.005);
    this.headGroup.add(band);

    const earCupGeo = this._trackGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.042, 12));
    for (const ex of [-0.112, 0.112]) {
      const cup = new THREE.Mesh(earCupGeo, gearMat);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(ex, 0.175, -0.005);
      this.headGroup.add(cup);
    }

    // Headphone connecting side arms
    const armGeo = this._trackGeo(new THREE.BoxGeometry(0.018, 0.13, 0.028));
    for (const ex of [-0.112, 0.112]) {
      const arm = new THREE.Mesh(armGeo, gearMat);
      arm.position.set(ex, 0.235, -0.005);
      this.headGroup.add(arm);
    }
  }

  _buildAnomaly() {
    this.anomalyGroup = new THREE.Group();

    this.anomalyMat = this._trackMat(new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: this.anomaly.opacity },
        uGlitch: { value: 0 }
      },
      vertexShader: ANOMALY_VERT,
      fragmentShader: ANOMALY_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    }));

    // Three crossed vertical distortion planes so it reads ambiguously from any angle
    const planeGeo = this._trackGeo(new THREE.PlaneGeometry(0.76, 1.98, 1, 1));
    for (const rotY of [0, Math.PI / 3, -Math.PI / 3]) {
      const p = new THREE.Mesh(planeGeo, this.anomalyMat);
      p.position.y = 1.0;
      p.rotation.y = rotY;
      this.anomalyGroup.add(p);
    }

    // Subtle faint wireframe vertical axis tick (LiDAR anomaly artifact)
    const wireMat = this._trackMat(new THREE.MeshBasicMaterial({
      color: 0x6b7476,
      wireframe: true,
      transparent: true,
      opacity: 0.08
    }));
    const wireShell = new THREE.Mesh(
      this._trackGeo(new THREE.CylinderGeometry(0.18, 0.26, 1.75, 6, 4, true)),
      wireMat
    );
    wireShell.position.y = 0.96;
    this.anomalyGroup.add(wireShell);

    this._applyAnomalyPosition();
    this.scene.add(this.anomalyGroup);
  }

  _applyAnomalyPosition() {
    const pos = polarToRoom(this.anomaly.azimuth, 0, this.anomaly.distance, true);
    this.anomalyGroup.position.set(pos.x, 0, pos.z);
    this.anomalyGroup.scale.setScalar(this.anomaly.scale);
    this.anomalyGroup.visible = this.anomaly.visible;
    // Slight face toward chair so silhouette stays slender and eerie
    this.anomalyGroup.lookAt(0, 0, 0);
  }

  _buildPostProcess() {
    this.renderTarget = new THREE.WebGLRenderTarget(320, 180, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat
    });
    this.lastLowResW = 320;
    this.lastLowResH = 180;

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.postMaterial = this._trackMat(new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.renderTarget.texture },
        uTime: { value: 0 },
        uResolution: { value: new THREE.Vector2(1280, 720) },
        uLowRes: { value: new THREE.Vector2(320, 180) },
        uGlitch: { value: 0 },
        uDegrade: { value: this.degradation },
        uSyncBarY: { value: 0.5 },
        uHumBarY: { value: 0.25 },
        uLumaDrop: { value: 0 },
        uAlertTint: { value: 0 },
        uAlertColor: { value: new THREE.Color(0xc46b48) },
        uFrameHoldAge: { value: 0 }
      },
      vertexShader: CCTV_POST_VERT,
      fragmentShader: CCTV_POST_FRAG,
      depthTest: false,
      depthWrite: false
    }));

    const quad = new THREE.Mesh(this._trackGeo(new THREE.PlaneGeometry(2, 2)), this.postMaterial);
    this.postScene.add(quad);
  }

  _updateLowResTarget() {
    if (this.isFallback || !this.renderTarget) return;
    const d = Math.max(0, Math.min(1, this.degradation));
    const aspect = this.camera ? this.camera.aspect : 16 / 9;
    const w = Math.max(224, Math.round(340 - d * 116)); // 340px wide -> 224px wide as it degrades
    const h = Math.max(96, Math.round(w / Math.max(1.2, aspect)));
    if (w !== this.lastLowResW || h !== this.lastLowResH) {
      this.renderTarget.setSize(w, h);
      this.lastLowResW = w;
      this.lastLowResH = h;
      this.postMaterial.uniforms.uLowRes.value.set(w, h);
    }
  }

  // ===================================================================
  // Public Control Hooks
  // ===================================================================

  setYaw(yawDeg, isLiveTracker = false) {
    this.targetYawDeg = Number.isFinite(yawDeg) ? yawDeg : 0;
    this.isLiveTracker = Boolean(isLiveTracker);
  }

  setButtonPressed(pressed) {
    const next = Boolean(pressed);
    if (next && !this.buttonPressed) {
      this.buttonPulse = 1.0;
    }
    this.buttonPressed = next;
  }

  setHotMic(active) {
    this.hotMicActive = Boolean(active);
  }

  setIntercomDead(dead) {
    this.intercomDead = Boolean(dead);
  }

  setAlertState(mode = 'nominal', durationMs = 0) {
    this.alertMode = mode;
    this.alertTimer = durationMs > 0 ? durationMs / 1000 : 0;
    if (mode === 'barrier_drop') {
      this.postMaterial?.uniforms.uAlertColor.value.set(0xc4883a);
    } else if (mode === 'containment_red') {
      this.postMaterial?.uniforms.uAlertColor.value.set(0xb8443a);
    }
    this._emitSignalState();
  }

  triggerLightsFlicker(durationMs = 520) {
    this.flickerDuration = Math.max(0.18, durationMs / 1000);
    this.flickerTimer = this.flickerDuration;
  }

  triggerStaticBurst(durationMs = 420, intensity = 0.85, bumpDecay = 0.045) {
    this.staticDuration = Math.max(0.15, Math.min(1.2, durationMs / 1000));
    this.staticTimer = this.staticDuration;
    this.staticPeakIntensity = Math.max(0.2, Math.min(1.0, intensity));
    this.anomalySwappedInBurst = false;
    if (bumpDecay > 0) this.bumpDegradation(bumpDecay);
    this._emitSignalState();
  }

  setDegradation(level = 0.18) {
    this.degradation = Math.max(0, Math.min(MAX_DEGRADATION, Number(level) || 0));
    this._updateLowResTarget();
    this._emitSignalState();
  }

  bumpDegradation(amount = 0.06) {
    this.setDegradation(this.degradation + Math.max(0, Number(amount) || 0));
  }

  resetDegradation() {
    this.setDegradation(this.baseDegradation);
    this.nextAutoGlitchAt = this.elapsed + 6.0;
  }

  getDegradation() {
    return this.degradation;
  }

  getCameraFps() {
    const d = this.degradation;
    return Math.round((9.5 - d * 5.0) * 10) / 10; // ~9.5 fps down to ~4.5 fps
  }

  holdStatic(intensity = 0.88) {
    this.staticHeld = true;
    this.staticHeldIntensity = Math.max(0.2, Math.min(1.0, intensity));
    this._emitSignalState();
  }

  releaseStatic() {
    this.staticHeld = false;
    this._emitSignalState();
  }

  /**
   * Queue an SCP-XXXX relocation. It ONLY actually swaps position during or
   * right after a CCTV static/tracking-tear burst.
   */
  queueAnomalyRelocation(azimuth, distance, { opacity, scale, staticDurationMs = 480, staticIntensity = 0.92 } = {}) {
    this.pendingAnomalyTarget = {
      azimuth: Number.isFinite(azimuth) ? azimuth : this.anomaly.azimuth,
      distance: Number.isFinite(distance) ? Math.max(0.42, Math.min(2.9, distance)) : this.anomaly.distance,
      opacity: Number.isFinite(opacity) ? opacity : this.anomaly.opacity,
      scale: Number.isFinite(scale) ? scale : this.anomaly.scale
    };

    if (this.staticHeld) {
      this._commitPendingAnomaly();
    } else if (this.staticTimer <= 0.05) {
      this.triggerStaticBurst(staticDurationMs, staticIntensity);
    }
  }

  spawnAcousticRipple({ azimuth = 0, elevation = 0, distance = 1.6, type = 'sine', duration = 1.2, gain = 0.6 } = {}) {
    if (this.isFallback) {
      this.ripples.push({ azimuth, elevation, distance, type, age: 0, maxAge: 1.4 });
      if (this.ripples.length > 8) this.ripples.shift();
      return;
    }

    const pos = polarToRoom(azimuth, elevation, distance, true);
    const isSub = type === 'subbass';
    const isAlert = type === 'noise';
    const color = isSub ? 0x9aa4a6 : (isAlert ? 0xc49c68 : 0xd8e2e0);

    const group = new THREE.Group();
    group.position.copy(pos);

    // Dual expanding wireframe rings for clean 3D legibility from corner CCTV
    const ringGeo1 = new THREE.RingGeometry(0.08, 0.105, 32);
    const ringMat1 = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: Math.min(0.65, 0.28 + gain * 0.35),
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.x = -Math.PI / 2;
    group.add(ring1);

    const ringGeo2 = new THREE.RingGeometry(0.08, 0.095, 32);
    const ringMat2 = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: Math.min(0.45, 0.2 + gain * 0.24),
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.lookAt(this.camera.position);
    group.add(ring2);

    // Tiny center origin tick
    const dotGeo = new THREE.SphereGeometry(0.028, 6, 6);
    const dotMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.72
    });
    const dot = new THREE.Mesh(dotGeo, dotMat);
    group.add(dot);

    this.scene.add(group);
    this.ripples.push({
      group,
      ring1,
      ring2,
      dot,
      geometries: [ringGeo1, ringGeo2, dotGeo],
      materials: [ringMat1, ringMat2, dotMat],
      age: 0,
      maxAge: Math.max(0.85, Math.min(2.2, duration * 0.45 + 0.9)),
      maxScale: isSub ? 5.6 : 4.2,
      baseOpacity: Math.min(0.62, 0.26 + gain * 0.32)
    });

    // Keep active ripple count bounded
    if (this.ripples.length > 10) {
      const oldest = this.ripples.shift();
      this._disposeRipple(oldest);
    }
  }

  _commitPendingAnomaly() {
    if (!this.pendingAnomalyTarget) return;
    this.anomaly.azimuth = this.pendingAnomalyTarget.azimuth;
    this.anomaly.distance = this.pendingAnomalyTarget.distance;
    this.anomaly.opacity = this.pendingAnomalyTarget.opacity;
    this.anomaly.scale = this.pendingAnomalyTarget.scale;
    this.pendingAnomalyTarget = null;
    this.anomalySwappedInBurst = true;
    if (!this.isFallback && this.anomalyGroup) {
      this._applyAnomalyPosition();
    }
  }

  _disposeRipple(r) {
    if (!r.group) return;
    this.scene.remove(r.group);
    r.geometries.forEach(g => g.dispose());
    r.materials.forEach(m => m.dispose());
  }

  getSignalState() {
    if (this.alertMode === 'barrier_drop') return 'FIELD DROP';
    if (this.alertMode === 'containment_red') return 'ALERT';
    if (this.staticHeld || this.glitchIntensity > 0.48) return 'DEGRADED';
    if (this.glitchIntensity > 0.08 || this.flickerTimer > 0) return 'INTERFERENCE';
    if (this.degradation >= 0.72) return 'FAILING';
    if (this.degradation >= 0.42) return 'POOR';
    return 'LOW';
  }

  getAnomalyState() {
    return {
      ...this.anomaly,
      pending: this.pendingAnomalyTarget ? { ...this.pendingAnomalyTarget } : null
    };
  }

  _emitSignalState() {
    const next = this.getSignalState();
    if (next !== this.lastSignalState) {
      this.lastSignalState = next;
      this.onSignalChange(next);
    }
  }

  // ===================================================================
  // Per-Frame Update & Render
  // ===================================================================

  resize() {
    if (this.disposed) return;
    const parent = this.canvas.parentElement;
    const width = Math.max(320, parent ? parent.clientWidth : window.innerWidth);
    const height = Math.max(200, parent ? parent.clientHeight : window.innerHeight);

    if (this.isFallback) {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;
      return;
    }

    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    const dpr = this.renderer.getPixelRatio();
    const rtW = Math.max(320, Math.round(width * dpr));
    const rtH = Math.max(200, Math.round(height * dpr));
    this._updateLowResTarget();
    this.postMaterial.uniforms.uResolution.value.set(rtW, rtH);
  }

  update(dt, audioMetrics = { rms: 0 }) {
    if (this.disposed) return;
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    this.elapsed += clampedDt;

    // Progressive camera degradation over ~4 minutes of runtime (capped so silhouettes stay legible)
    this.degradation = Math.min(MAX_DEGRADATION, this.degradation + clampedDt * 0.0024);
    this._updateLowResTarget();

    // Rolling AC mains hum bar moves steadily across the feed
    this.humBarY = (this.humBarY + clampedDt * (0.14 + this.degradation * 0.16)) % 1.0;

    // Autonomous micro-glitches get more frequent as the camera rots
    if (!this.staticHeld && this.staticTimer <= 0 && this.elapsed >= this.nextAutoGlitchAt) {
      const dur = 160 + Math.random() * (220 + this.degradation * 300);
      const intensity = 0.28 + this.degradation * 0.48 + Math.random() * 0.18;
      this.triggerStaticBurst(dur, intensity, 0);
      const gap = Math.max(2.2, (9.5 - this.degradation * 6.5)) + Math.random() * 3.5;
      this.nextAutoGlitchAt = this.elapsed + gap;
    }

    // Alert timer decay
    if (this.alertTimer > 0) {
      this.alertTimer -= clampedDt;
      if (this.alertTimer <= 0) {
        this.alertMode = 'nominal';
        this.alertTimer = 0;
      }
    }

    const targetAlertTint = this.alertMode === 'nominal' ? 0 : (this.alertMode === 'containment_red' ? 0.55 : 0.42);
    this.alertTint += (targetAlertTint - this.alertTint) * Math.min(1, clampedDt * 8);

    // Smooth yaw interpolation (sign inverted so +90° turns -Z head toward +X right)
    const yawLerp = Math.min(1, clampedDt * 12);
    this.currentYawDeg += (this.targetYawDeg - this.currentYawDeg) * yawLerp;

    // Button animation decay
    const targetBtn = this.buttonPressed ? 1 : 0;
    this.buttonVisualPos += (targetBtn - this.buttonVisualPos) * Math.min(1, clampedDt * 24);
    this.buttonPulse = Math.max(0, this.buttonPulse - clampedDt * 2.5);

    // Smooth RMS energy for subtle fluorescent hum flicker (kept low-frequency)
    const rms = Number.isFinite(audioMetrics.rms) ? audioMetrics.rms : 0;
    this.smoothRms += (rms - this.smoothRms) * Math.min(1, clampedDt * 6);

    // Update static burst & sync anomaly swap strictly inside the tear
    if (this.staticHeld) {
      this.glitchIntensity = this.staticHeldIntensity;
      this.syncBarY = (this.elapsed * 1.15) % 1.0;
      this.lumaDrop = 0.14 + Math.sin(this.elapsed * 9.0) * 0.08;
      if (this.pendingAnomalyTarget) {
        this._commitPendingAnomaly();
      }
    } else if (this.staticTimer > 0) {
      this.staticTimer = Math.max(0, this.staticTimer - clampedDt);
      const progress = 1.0 - (this.staticTimer / Math.max(0.001, this.staticDuration));
      // Bell-like envelope with fast ramp in and crisp snap back
      const env = progress < 0.18
        ? progress / 0.18
        : Math.pow(1.0 - (progress - 0.18) / 0.82, 1.35);
      this.glitchIntensity = this.staticPeakIntensity * Math.max(0, env);
      this.syncBarY = (0.15 + progress * 1.35) % 1.0;
      this.lumaDrop = progress > 0.25 && progress < 0.65 ? 0.28 * env : 0.08 * env;

      if (progress >= 0.38 && this.pendingAnomalyTarget && !this.anomalySwappedInBurst) {
        this._commitPendingAnomaly();
      }
      if (this.staticTimer <= 0 && this.pendingAnomalyTarget) {
        this._commitPendingAnomaly();
      }
    } else {
      this.glitchIntensity = 0;
      this.lumaDrop = 0;
    }

    // Lights flicker envelope (clamped gentle dips)
    let flickerFactor = 1.0;
    if (this.flickerTimer > 0) {
      this.flickerTimer = Math.max(0, this.flickerTimer - clampedDt);
      const t = this.elapsed;
      const dip = Math.sin(t * 14.0) * 0.5 + 0.5;
      flickerFactor = dip > 0.45 ? 0.38 : 0.88;
    }

    this._emitSignalState();

    if (this.isFallback) {
      this._updateFallbackRipples(clampedDt);
      return;
    }

    // Very restrained camera mount micro-drift
    if (!this.prefersReducedMotion) {
      const driftX = Math.sin(this.elapsed * 0.19) * 0.014;
      const driftY = Math.cos(this.elapsed * 0.14) * 0.008;
      this.camera.position.set(
        this.baseCamPos.x + driftX,
        this.baseCamPos.y + driftY,
        this.baseCamPos.z
      );
      this.camera.lookAt(this.baseCamTarget);
    }

    // Subtle seated breathing & micro-sway when no live tracker
    const breath = this.prefersReducedMotion ? 0 : Math.sin(this.elapsed * 1.35) * 0.007;
    this.torsoGroup.position.y = 0.62 + breath;
    const idleSway = (!this.isLiveTracker && !this.prefersReducedMotion)
      ? Math.sin(this.elapsed * 0.55) * 0.6
      : 0;
    this.headGroup.rotation.y = -THREE.MathUtils.degToRad(this.currentYawDeg + idleSway);
    this.headGroup.position.y = ROOM.neckY + breath * 0.7;

    // Desk compliance switch depression & LED color
    this.buttonCap.position.y = 0.822 - this.buttonVisualPos * 0.016;
    if (this.alertMode === 'barrier_drop') {
      this.switchLedMat.color.setHex(0xd48e3c);
      this.switchLedLight.color.setHex(0xc4883a);
      this.switchLedLight.intensity = 1.05;
      this.buttonCapMat.emissive.setHex(0x6b4116);
      this.buttonCapMat.emissiveIntensity = 0.65;
      this.doorLatchLedMat.color.setHex(0xd48e3c);
    } else if (this.alertMode === 'containment_red') {
      this.switchLedMat.color.setHex(0xc94a3f);
      this.switchLedLight.color.setHex(0xb8443a);
      this.switchLedLight.intensity = 1.2;
      this.buttonCapMat.emissive.setHex(0x661d18);
      this.buttonCapMat.emissiveIntensity = 0.7;
      this.doorLatchLedMat.color.setHex(0xc94a3f);
    } else {
      const pulse = this.buttonPulse;
      this.switchLedMat.color.setHex(this.buttonPressed || pulse > 0.2 ? 0xe6f0ee : 0x8f9a9c);
      this.switchLedLight.color.setHex(0xb6c4c2);
      this.switchLedLight.intensity = 0.35 + pulse * 0.75;
      this.buttonCapMat.emissive.setHex(0x283234);
      this.buttonCapMat.emissiveIntensity = 0.35 + pulse * 0.5;
      this.doorLatchLedMat.color.setHex(0x9aa6a8);
    }

    // Intercom LED (slow 1 Hz blink on hot mic)
    if (this.intercomDead) {
      this.intercomLedMat.color.setHex(0x1a1e1f);
    } else if (this.hotMicActive) {
      const on = Math.floor(this.elapsed * 2.0) % 2 === 0;
      this.intercomLedMat.color.setHex(on ? 0xc94a3f : 0x451a17);
    } else {
      this.intercomLedMat.color.setHex(0x94a0a2);
    }

    // Tracker LED on blindfold
    this.trackerLedMat.color.setHex(this.isLiveTracker ? 0xd8e6e4 : 0x4a5254);

    // Fluorescent fixture & volumetric cone response to RMS energy + flicker events
    const rmsDip = 1.0 - Math.min(0.18, this.smoothRms * 0.22);
    const totalLight = flickerFactor * rmsDip * (1.0 - this.lumaDrop * 0.45);
    this.spotLight.intensity = 5.4 * totalLight;
    this.hemiLight.intensity = 1.42 * (0.72 + 0.28 * totalLight);
    if (this.ambientLight) this.ambientLight.intensity = 0.58 * (0.78 + 0.22 * totalLight);
    this.volConeMat.uniforms.uIntensity.value = totalLight;
    const fVal = Math.round(170 + 55 * totalLight);
    this.fixtureMat.color.setRGB(fVal / 255, (fVal + 6) / 255, (fVal + 4) / 255);

    // Anomaly shader uniforms
    this.anomalyMat.uniforms.uTime.value = this.elapsed;
    this.anomalyMat.uniforms.uOpacity.value = this.anomaly.opacity;
    this.anomalyMat.uniforms.uGlitch.value = this.glitchIntensity;

    // Update spatial acoustic ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.age += clampedDt;
      if (r.age >= r.maxAge) {
        this._disposeRipple(r);
        this.ripples.splice(i, 1);
        continue;
      }
      const p = r.age / r.maxAge;
      const eased = 1 - Math.pow(1 - p, 2.2);
      const scale = 1.0 + eased * r.maxScale;
      r.ring1.scale.setScalar(scale);
      r.ring2.scale.setScalar(0.65 + eased * (r.maxScale * 0.8));
      r.ring2.lookAt(this.camera.position);

      const alpha = r.baseOpacity * (1.0 - p);
      r.materials[0].opacity = alpha;
      r.materials[1].opacity = alpha * 0.7;
      r.materials[2].opacity = Math.max(0, 0.7 * (1.0 - p * 1.6));
    }

    // Post-process CCTV shader uniforms
    this.postMaterial.uniforms.uTime.value = this.elapsed;
    this.postMaterial.uniforms.uGlitch.value = this.glitchIntensity;
    this.postMaterial.uniforms.uDegrade.value = this.degradation;
    this.postMaterial.uniforms.uSyncBarY.value = this.syncBarY;
    this.postMaterial.uniforms.uHumBarY.value = this.humBarY;
    this.postMaterial.uniforms.uLumaDrop.value = this.lumaDrop;
    this.postMaterial.uniforms.uAlertTint.value = this.alertTint;
    this.postMaterial.uniforms.uFrameHoldAge.value = this.frameHoldAge;
  }

  _updateFallbackRipples(dt) {
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      this.ripples[i].age += dt;
      if (this.ripples[i].age >= this.ripples[i].maxAge) {
        this.ripples.splice(i, 1);
      }
    }
  }

  render() {
    if (this.disposed) return;

    if (this.isFallback) {
      this._renderFallback2D();
      return;
    }

    // Choppy low-budget DVR framerate (~9.5 fps down to ~4.5 fps as it degrades)
    const targetFps = Math.max(4.0, 9.5 - this.degradation * 5.0);
    const minInterval = 1.0 / targetFps;
    const stutterHold = this.glitchIntensity > 0.35 && Math.sin(this.elapsed * 13.0) > 0.25 ? 0.14 : 0;
    const elapsedSinceCapture = this.elapsed - this.lastCaptureTime;

    if (this.lastCaptureTime < 0 || elapsedSinceCapture >= minInterval + stutterHold) {
      this.renderer.setRenderTarget(this.renderTarget);
      this.renderer.render(this.scene, this.camera);
      this.lastCaptureTime = this.elapsed;
      this.frameHoldAge = 0;
    } else {
      this.frameHoldAge = elapsedSinceCapture;
    }

    // Always run the post-process pass so analog snow/scanlines/hum bar keep boiling over the held frame
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
  }

  _renderFallback2D() {
    const ctx = this.fallbackCtx;
    if (!ctx) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.48;
    const r = Math.min(w, h) * 0.34;

    ctx.fillStyle = '#07090a';
    ctx.fillRect(0, 0, w, h);

    // Top-down chamber wireframe schematic
    ctx.strokeStyle = 'rgba(180, 192, 195, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - r, cy - r, r * 2, r * 2);

    ctx.fillStyle = 'rgba(160, 172, 175, 0.45)';
    ctx.font = '12px monospace';
    ctx.fillText('WEBGL UNAVAILABLE // SCHEMATIC CCTV FALLBACK', 24, h - 120);

    // Subject head + yaw indicator
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((this.currentYawDeg * Math.PI) / 180);
    ctx.strokeStyle = '#c8d0d2';
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(0, -34);
    ctx.stroke();
    ctx.restore();

    // Anomaly vague dot
    const aRad = (this.anomaly.azimuth * Math.PI) / 180;
    const aDist = (this.anomaly.distance / 3.2) * r;
    const ax = cx + Math.sin(aRad) * aDist;
    const ay = cy - Math.cos(aRad) * aDist;
    ctx.fillStyle = `rgba(180, 188, 190, ${this.anomaly.opacity})`;
    ctx.beginPath();
    ctx.arc(ax, ay, 10, 0, Math.PI * 2);
    ctx.fill();

    // Ripples
    for (const rip of this.ripples) {
      const p = rip.age / rip.maxAge;
      const rr = (rip.distance / 3.2) * r;
      const rad = (rip.azimuth * Math.PI) / 180;
      ctx.strokeStyle = `rgba(210, 220, 220, ${0.6 * (1 - p)})`;
      ctx.beginPath();
      ctx.arc(cx + Math.sin(rad) * rr, cy - Math.cos(rad) * rr, 8 + p * 48, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (this.glitchIntensity > 0.05) {
      ctx.fillStyle = `rgba(210, 218, 220, ${this.glitchIntensity * 0.16})`;
      ctx.fillRect(0, this.syncBarY * h, w, 24);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;

    for (const r of this.ripples) {
      this._disposeRipple(r);
    }
    this.ripples = [];

    if (this.canvas && this._handleContextLost) {
      this.canvas.removeEventListener('webglcontextlost', this._handleContextLost);
    }

    this.texturesToDispose.forEach(t => t.dispose());
    this.geometriesToDispose.forEach(g => g.dispose());
    this.materialsToDispose.forEach(m => m.dispose());
    if (this.renderTarget) this.renderTarget.dispose();
    if (this.renderer) this.renderer.dispose();
  }
}
