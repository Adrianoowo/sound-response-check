/**
 * SpectatorView.js — Minimalist Foundation Observation Booth HUD & Live Audio Visualizer
 * Part of "The Sound Response Check" (Site-19 // Chamber 04)
 *
 * Drives:
 * - Combined oscilloscope waveform + subtle vertical FFT spectrum bar from AudioManager.analyser
 * - Peak dBFS readout and RMS energy return value for ChamberScene lighting flicker
 * - Dirty-checked DOM telemetry updates (avoids per-frame layout thrashing)
 * - Live ticking HH:MM:SS:FF camera timecode
 * - Restrained alert banner and channel/latch indicators
 */

export class SpectatorView {
  constructor() {
    this.dom = {
      root: document.getElementById('boothViewport'),
      signalText: document.getElementById('signalText'),
      signalDot: document.getElementById('signalDot'),
      timecode: document.getElementById('cctvTimecode'),
      trackerStatus: document.getElementById('trackerStatus'),
      alertBanner: document.getElementById('alertBanner'),
      alertBannerText: document.getElementById('alertBannerText'),
      stageId: document.getElementById('stageIdReadout'),
      stageName: document.getElementById('stageNameReadout'),
      stageElapsed: document.getElementById('stageElapsedReadout'),
      buttonState: document.getElementById('buttonStateReadout'),
      holdDuration: document.getElementById('holdDurationReadout'),
      latency: document.getElementById('latencyReadout'),
      falseTriggers: document.getElementById('falseTriggersReadout'),
      peakDb: document.getElementById('peakDbReadout'),
      peakFill: document.getElementById('peakMeterFill'),
      channelBadge: document.getElementById('channelBadge'),
      micLiveBadge: document.getElementById('micLiveBadge'),
      latchBadge: document.getElementById('latchBadge'),
      audioCanvas: document.getElementById('audioHudCanvas'),
      initOverlay: document.getElementById('initOverlay'),
      endOverlay: document.getElementById('endOverlay'),
      endCode: document.getElementById('endCodeReadout'),
      endFalseTriggers: document.getElementById('endFalseTriggersReadout'),
      endLatency: document.getElementById('endLatencyReadout')
    };

    this.audioCtx2d = this.dom.audioCanvas ? this.dom.audioCanvas.getContext('2d') : null;
    this.timeData = new Uint8Array(1024);
    this.freqData = new Uint8Array(512);

    this.simulatedAudioLevel = 0;
    this.simPhase = 0;
    this.smoothedDb = -60;
    this.lastTextCache = new Map();
    this.lastClassCache = new Map();
    this.lastTimecodeUpdate = 0;

    this.resize();
  }

  resize() {
    const canvas = this.dom.audioCanvas;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(160, Math.round(rect.width));
    const h = Math.max(40, Math.round(rect.height));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    this.canvasW = w;
    this.canvasH = h;
    this.canvasDpr = dpr;
  }

  _setText(key, el, text) {
    if (!el) return;
    if (this.lastTextCache.get(key) === text) return;
    this.lastTextCache.set(key, text);
    el.textContent = text;
  }

  _setClass(key, el, className) {
    if (!el) return;
    if (this.lastClassCache.get(key) === className) return;
    this.lastClassCache.set(key, className);
    el.className = className;
  }

  setInitVisible(visible) {
    if (!this.dom.initOverlay) return;
    this.dom.initOverlay.classList.toggle('is-hidden', !visible);
  }

  setEndVisible(visible, { code = 'P-07', falseTriggers = 0, lastLatencyMs = null } = {}) {
    if (!this.dom.endOverlay) return;
    if (visible) {
      this._setText('endCode', this.dom.endCode, code);
      this._setText('endFalseTriggers', this.dom.endFalseTriggers, String(falseTriggers));
      this._setText(
        'endLatency',
        this.dom.endLatency,
        lastLatencyMs !== null ? `${Math.round(lastLatencyMs)} ms` : '--- ms'
      );
    }
    this.dom.endOverlay.classList.toggle('is-hidden', !visible);
  }

  setSimulatedAudio(level = 0) {
    this.simulatedAudioLevel = Math.max(0, Math.min(1, Number(level) || 0));
  }

  /**
   * Sample AudioManager AnalyserNode (or debug simulation buffer),
   * draw oscilloscope + FFT spectrum, and return { rms, peak, db }.
   */
  updateAudio(audioManager, dt = 0.016) {
    const hasLiveAnalyser = Boolean(audioManager && audioManager.analyser);
    let peak = 0;
    let sumSq = 0;

    if (this.simulatedAudioLevel > 0.001) {
      // Deterministic synthetic waveform/spectrum for DevTools visual verification
      this.simPhase += dt * 18.0;
      const lvl = this.simulatedAudioLevel;
      const len = this.timeData.length;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const wave =
          Math.sin(t * Math.PI * 12 + this.simPhase) * 0.45 +
          Math.sin(t * Math.PI * 29 - this.simPhase * 1.4) * 0.28 +
          Math.sin(t * Math.PI * 5 + this.simPhase * 0.35) * 0.27;
        const env = 0.65 + 0.35 * Math.sin(t * Math.PI);
        const s = wave * env * lvl * 0.85;
        this.timeData[i] = Math.max(0, Math.min(255, Math.round(128 + s * 127)));
        const abs = Math.abs(s);
        if (abs > peak) peak = abs;
        sumSq += s * s;
      }
      const fLen = this.freqData.length;
      for (let i = 0; i < fLen; i++) {
        const norm = i / fLen;
        const band =
          Math.exp(-Math.pow((norm - 0.14) / 0.11, 2)) * 0.92 +
          Math.exp(-Math.pow((norm - 0.36) / 0.14, 2)) * 0.56 +
          Math.exp(-Math.pow((norm - 0.62) / 0.18, 2)) * 0.25;
        const flutter = 0.82 + 0.18 * Math.sin(this.simPhase * 0.9 + i * 0.45);
        this.freqData[i] = Math.max(0, Math.min(255, Math.round(band * flutter * lvl * 235)));
      }
    } else if (hasLiveAnalyser) {
      audioManager.getByteTimeDomainData(this.timeData);
      audioManager.getByteFrequencyData(this.freqData);
      const len = this.timeData.length;
      for (let i = 0; i < len; i++) {
        const s = (this.timeData[i] - 128) / 128;
        const abs = Math.abs(s);
        if (abs > peak) peak = abs;
        sumSq += s * s;
      }
    } else {
      this.timeData.fill(128);
      this.freqData.fill(0);
    }

    const rms = Math.sqrt(sumSq / this.timeData.length);
    const dbRaw = peak > 0.0005 ? 20 * Math.log10(peak) : -60;
    this.smoothedDb += (Math.max(-60, dbRaw) - this.smoothedDb) * Math.min(1, dt * 10);

    const dbLabel = this.smoothedDb <= -59 ? '-∞ dB' : `${this.smoothedDb.toFixed(1)} dB`;
    this._setText('peakDb', this.dom.peakDb, dbLabel);

    if (this.dom.peakFill) {
      const pct = Math.max(0, Math.min(100, ((this.smoothedDb + 60) / 60) * 100));
      this.dom.peakFill.style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
      this.dom.peakFill.classList.toggle('is-hot', this.smoothedDb > -6);
    }

    this._drawAudioCanvas(rms);
    return { rms, peak, db: this.smoothedDb };
  }

  _drawAudioCanvas(rms) {
    const ctx = this.audioCtx2d;
    if (!ctx || !this.canvasW || !this.canvasH) return;

    const w = this.canvasW;
    const h = this.canvasH;
    const dpr = this.canvasDpr || 1;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Clear with subtle dark slate ground
    ctx.fillStyle = '#090c0d';
    ctx.fillRect(0, 0, w, h);

    // Subtle horizontal grid / zero line
    ctx.strokeStyle = 'rgba(200, 212, 216, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(h * 0.5) + 0.5);
    ctx.lineTo(w, Math.round(h * 0.5) + 0.5);
    ctx.stroke();

    // Background subtle FFT spectrum bars
    const numBars = 42;
    const gap = 2;
    const barW = (w - gap * (numBars - 1)) / numBars;
    const binsPerBar = Math.max(1, Math.floor((this.freqData.length * 0.65) / numBars));

    for (let i = 0; i < numBars; i++) {
      let sum = 0;
      const start = i * binsPerBar;
      for (let j = 0; j < binsPerBar; j++) {
        sum += this.freqData[start + j] || 0;
      }
      const norm = (sum / binsPerBar) / 255;
      const barH = Math.max(1, norm * (h - 6));
      const x = i * (barW + gap);
      const alpha = 0.08 + norm * 0.22;
      ctx.fillStyle = `rgba(186, 200, 204, ${alpha.toFixed(3)})`;
      ctx.fillRect(x, h - barH, barW, barH);
    }

    // Crisp monochrome oscilloscope waveform overlay
    ctx.beginPath();
    const len = this.timeData.length;
    const stride = Math.max(1, Math.floor(len / Math.min(w, 320)));
    const points = Math.floor(len / stride);
    const activeBoost = rms > 0.01 ? 1.0 : 0.45;
    ctx.strokeStyle = `rgba(218, 228, 230, ${(0.55 + activeBoost * 0.35).toFixed(2)})`;
    ctx.lineWidth = 1.25;

    for (let i = 0; i < points; i++) {
      const idx = i * stride;
      const v = (this.timeData[idx] - 128) / 128;
      const x = (i / Math.max(1, points - 1)) * w;
      const y = h * 0.5 + v * (h * 0.42);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.restore();
  }

  updateTimecode(nowMs) {
    if (nowMs - this.lastTimecodeUpdate < 33) return;
    this.lastTimecodeUpdate = nowMs;

    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    const ff = String(Math.floor((d.getMilliseconds() / 1000) * 24)).padStart(2, '0');
    this._setText('timecode', this.dom.timecode, `${hh}:${mm}:${ss}:${ff}`);
  }

  /**
   * Sync DOM telemetry with live player runtime state.
   */
  updateTelemetry({
    signalState = 'NOMINAL',
    trackerConnected = false,
    trackerYaw = 0,
    stageId = 'STANDBY',
    stageName = 'Awaiting Initialization',
    stageElapsedSec = 0,
    stageTimeoutSec = 0,
    buttonPressed = false,
    holdDurationMs = 0,
    lastLatencyMs = null,
    falseTriggers = 0,
    channelLabel = 'CH-B AMBIENT',
    hotMic = false,
    intercomDead = false,
    alertMode = 'nominal',
    alertMessage = ''
  }) {
    // Signal pill
    this._setText('signalText', this.dom.signalText, `SIGNAL: ${signalState}`);
    const isSignalAlert = signalState === 'FIELD DROP' || signalState === 'ALERT' || signalState === 'FAILING';
    const isSignalWarn = signalState === 'DEGRADED' || signalState === 'INTERFERENCE' || signalState === 'POOR' || signalState === 'LOW';
    this._setClass(
      'signalDot',
      this.dom.signalDot,
      `status-dot ${isSignalAlert ? 'is-red' : isSignalWarn ? 'is-amber' : 'is-nominal'}`
    );

    // Viewport alert tint class
    if (this.dom.root) {
      this.dom.root.classList.toggle('state-barrier-drop', alertMode === 'barrier_drop');
      this.dom.root.classList.toggle('state-containment-red', alertMode === 'containment_red');
      this.dom.root.classList.toggle('state-signal-degraded', signalState === 'DEGRADED');
    }

    // Tracker status
    const yawFormatted = `${trackerYaw >= 0 ? '+' : ''}${trackerYaw.toFixed(1)}°`;
    const trackerText = trackerConnected
      ? `TRACKER: LIVE [${yawFormatted}]`
      : `TRACKER: FALLBACK / FIXED [${yawFormatted}]`;
    this._setText('trackerStatus', this.dom.trackerStatus, trackerText);

    // Alert banner
    let bannerText = '';
    let bannerClass = 'alert-banner';
    if (alertMode === 'barrier_drop') {
      bannerText = alertMessage || 'BARRIER DROP // FALSE TRIGGER';
      bannerClass = 'alert-banner is-visible is-amber';
    } else if (alertMode === 'containment_red') {
      bannerText = alertMessage || 'CONTAINMENT LOCK ACTIVE';
      bannerClass = 'alert-banner is-visible is-red';
    } else if (signalState === 'DEGRADED') {
      bannerText = 'SIGNAL DEGRADED // TRACKING LOSS';
      bannerClass = 'alert-banner is-visible is-muted';
    }
    this._setText('alertBannerText', this.dom.alertBannerText, bannerText);
    this._setClass('alertBanner', this.dom.alertBanner, bannerClass);

    // Protocol stage info
    this._setText('stageId', this.dom.stageId, stageId.toUpperCase());
    this._setText('stageName', this.dom.stageName, stageName);
    const elapsedStr = stageTimeoutSec > 0
      ? `${stageElapsedSec.toFixed(1)}s / ${stageTimeoutSec.toFixed(1)}s`
      : `${stageElapsedSec.toFixed(1)}s`;
    this._setText('stageElapsed', this.dom.stageElapsed, elapsedStr);

    // Single-button telemetry
    this._setText('buttonState', this.dom.buttonState, buttonPressed ? 'DEPRESSED' : 'OPEN');
    this._setClass(
      'buttonState',
      this.dom.buttonState,
      `metric-value ${buttonPressed ? 'is-active' : ''}`
    );
    this._setText('holdDuration', this.dom.holdDuration, `${Math.round(holdDurationMs)} ms`);
    this._setText(
      'latency',
      this.dom.latency,
      lastLatencyMs !== null ? `${Math.round(lastLatencyMs)} ms` : '--- ms'
    );
    this._setText('falseTriggers', this.dom.falseTriggers, String(falseTriggers));
    this._setClass(
      'falseTriggers',
      this.dom.falseTriggers,
      `metric-value ${falseTriggers > 0 ? 'is-amber' : ''}`
    );

    // Intercom & latch status
    const chLabel = intercomDead ? 'CH-A OFF-LINE' : channelLabel;
    this._setText('channelBadge', this.dom.channelBadge, chLabel);
    this._setClass(
      'channelBadge',
      this.dom.channelBadge,
      `hud-chip ${intercomDead ? 'is-dead' : ''}`
    );

    this._setText('micLiveBadge', this.dom.micLiveBadge, hotMic ? 'MIC LIVE' : 'MIC STANDBY');
    this._setClass(
      'micLiveBadge',
      this.dom.micLiveBadge,
      `hud-chip ${hotMic && !intercomDead ? 'is-red is-blink' : ''}`
    );

    const latchText = alertMode === 'barrier_drop'
      ? 'BARRIER COMPROMISED'
      : alertMode === 'containment_red'
        ? 'LOCKDOWN ENGAGED'
        : 'LATCH: ENGAGED';
    this._setText('latchBadge', this.dom.latchBadge, latchText);
    this._setClass(
      'latchBadge',
      this.dom.latchBadge,
      `hud-chip ${alertMode === 'barrier_drop' ? 'is-amber' : alertMode === 'containment_red' ? 'is-red' : ''}`
    );
  }
}
