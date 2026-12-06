/**
 * tracker.js — Mobile DeviceOrientation Gyroscope Streamer
 * Part of "The Sound Response Check"
 *
 * Streams smoothed head yaw angle { type: 'yaw', angle } over WebSocket to relay-server.js.
 */

const wsStatusEl = document.getElementById('wsStatus');
const wakeLockStatusEl = document.getElementById('wakeLockStatus');
const yawReadoutEl = document.getElementById('yawReadout');
const connectBtn = document.getElementById('connectBtn');
const zeroBtn = document.getElementById('zeroBtn');
const sensorHintEl = document.getElementById('sensorHint');

let ws = null;
let wakeLock = null;
let isStreaming = false;
let hasReceivedSensorData = false;
let rawHeading = 0;
let zeroOffset = 0;
let smoothedYaw = 0;
let lastSentYaw = null;
let lastSentAt = 0;
let sensorFallbackTimer = null;
let sensorCheckTimer = null;

// Exponential smoothing factor (0..1: lower = smoother, higher = more responsive)
const SMOOTHING = 0.3;
// Minimum change in degrees before updating/sending to suppress stationary jitter
const DEADBAND_DEG = 0.2;

const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const WS_URL = `${wsProtocol}//${window.location.host}/ws`;

function setStatus(text, state = '') {
  wsStatusEl.textContent = text;
  wsStatusEl.className = `tracker-status ${state}`.trim();
}

function setWakeLockStatus(text, state = '') {
  if (!wakeLockStatusEl) return;
  wakeLockStatusEl.textContent = text;
  wakeLockStatusEl.className = `tracker-status ${state}`.trim();
}

async function acquireWakeLock() {
  if (!('wakeLock' in navigator)) {
    setWakeLockStatus('SCREEN: WAKE LOCK UNSUPPORTED', 'error');
    return;
  }
  if (document.visibilityState !== 'visible' || wakeLock) {
    return;
  }
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    // If the WebSocket closed while the request was pending, release immediately
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      await sentinel.release();
      return;
    }
    wakeLock = sentinel;
    setWakeLockStatus('SCREEN: AWAKE (LOCKED)', 'connected');
    sentinel.addEventListener('release', () => {
      if (wakeLock === sentinel) {
        wakeLock = null;
        setWakeLockStatus('SCREEN: AUTO');
      }
    });
  } catch (err) {
    wakeLock = null;
    setWakeLockStatus(`SCREEN: WAKE LOCK BLOCKED (${err.name})`, 'error');
  }
}

async function releaseWakeLock() {
  if (!wakeLock) {
    setWakeLockStatus('SCREEN: AUTO');
    return;
  }
  const sentinel = wakeLock;
  wakeLock = null;
  try {
    await sentinel.release();
  } catch {
    // Ignore release errors if already released
  }
  setWakeLockStatus('SCREEN: AUTO');
}

function normalizeAngle(deg) {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a < -180) a += 360;
  return a;
}

function shortestAngleDiff(target, current) {
  return normalizeAngle(target - current);
}

function connectWebSocket() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  setStatus(`CONNECTING TO ${WS_URL}...`);
  ws = new WebSocket(WS_URL);

  ws.onopen = () => {
    setStatus('WS: CONNECTED', 'connected');
    acquireWakeLock();
  };

  ws.onclose = () => {
    setStatus('WS: DISCONNECTED');
    ws = null;
    releaseWakeLock();
  };

  ws.onerror = () => {
    setStatus('WS: CONNECTION ERROR', 'error');
  };
}

function extractHeading(event) {
  // iOS Safari provides webkitCompassHeading (clockwise from north, 0..360)
  if (typeof event.webkitCompassHeading === 'number' && !Number.isNaN(event.webkitCompassHeading)) {
    return event.webkitCompassHeading;
  }
  // Standard DeviceOrientationEvent.alpha is counter-clockwise (0..360)
  if (typeof event.alpha === 'number' && !Number.isNaN(event.alpha)) {
    return -event.alpha;
  }
  return null;
}

function handleOrientation(event) {
  const heading = extractHeading(event);
  if (heading === null) return;

  if (!hasReceivedSensorData) {
    hasReceivedSensorData = true;
    clearTimeout(sensorFallbackTimer);
    zeroOffset = heading;
    smoothedYaw = 0;
    lastSentYaw = 0;
    sensorHintEl.textContent = 'Gyroscope active. Turn your head or tap ZERO to recalibrate.';
  }

  rawHeading = heading;
  const targetYaw = normalizeAngle(rawHeading - zeroOffset);
  const diff = shortestAngleDiff(targetYaw, smoothedYaw);

  // Suppress micro-jitter when stationary
  if (Math.abs(diff) < DEADBAND_DEG) {
    return;
  }

  smoothedYaw = normalizeAngle(smoothedYaw + diff * SMOOTHING);
  const roundedYaw = Math.round(smoothedYaw * 10) / 10;
  yawReadoutEl.textContent = `${roundedYaw.toFixed(1)}°`;

  const now = performance.now();
  if (
    ws &&
    ws.readyState === WebSocket.OPEN &&
    now - lastSentAt >= 16 &&
    (lastSentYaw === null || Math.abs(shortestAngleDiff(roundedYaw, lastSentYaw)) >= DEADBAND_DEG)
  ) {
    ws.send(JSON.stringify({ type: 'yaw', angle: roundedYaw }));
    lastSentYaw = roundedYaw;
    lastSentAt = now;
  }
}

function handleAbsoluteFallback(event) {
  // Once absolute fallback provides data, stop listening to relative to prevent mixing frames
  if (extractHeading(event) !== null) {
    window.removeEventListener('deviceorientation', handleOrientation);
    handleOrientation(event);
  }
}

async function startTracking() {
  connectWebSocket();

  if (isStreaming) return;

  // iOS 13+ requires explicit user-gesture permission for DeviceOrientationEvent
  if (
    typeof DeviceOrientationEvent !== 'undefined' &&
    typeof DeviceOrientationEvent.requestPermission === 'function'
  ) {
    try {
      const permission = await DeviceOrientationEvent.requestPermission();
      if (permission !== 'granted') {
        setStatus('SENSOR PERMISSION DENIED', 'error');
        sensorHintEl.textContent = 'Motion & Orientation access was denied. Reload and allow access.';
        return;
      }
    } catch (err) {
      setStatus('SENSOR PERMISSION ERROR', 'error');
      sensorHintEl.textContent = `Motion sensor error: ${err.message}`;
      return;
    }
  }

  window.addEventListener('deviceorientation', handleOrientation);
  isStreaming = true;
  connectBtn.textContent = 'TRACKING ACTIVE';

  // Only fall back to deviceorientationabsolute if relative deviceorientation doesn't fire
  clearTimeout(sensorFallbackTimer);
  sensorFallbackTimer = setTimeout(() => {
    if (!hasReceivedSensorData) {
      window.addEventListener('deviceorientationabsolute', handleAbsoluteFallback);
    }
  }, 600);

  clearTimeout(sensorCheckTimer);
  sensorCheckTimer = setTimeout(() => {
    if (!hasReceivedSensorData) {
      sensorHintEl.textContent = window.isSecureContext
        ? 'No gyroscope data received yet. Check browser Motion Sensor permissions in Site Settings.'
        : 'Insecure HTTP origin: mobile browsers block motion sensors unless accessed over HTTPS.';
    }
  }, 2000);
}

connectBtn.addEventListener('click', startTracking);

zeroBtn.addEventListener('click', () => {
  zeroOffset = rawHeading;
  smoothedYaw = 0;
  lastSentYaw = 0;
  yawReadoutEl.textContent = '0.0°';
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'yaw', angle: 0 }));
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && ws && ws.readyState === WebSocket.OPEN) {
    acquireWakeLock();
  }
});

window.addEventListener('pagehide', () => {
  releaseWakeLock();
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    ws.close();
  }
});
