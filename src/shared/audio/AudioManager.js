/**
 * AudioManager.js — Web Audio API Context Lifecycle & Master Bus
 * Part of "The Sound Response Check"
 * 
 * Manages AudioContext, master gain, dynamic compression / limiting,
 * master spectrum analyser, and dynamic AudioListener HRTF orientation.
 */

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.analyser = null;
    this.isInitialized = false;
    this._currentYaw = 0; // Degrees (-180 to 180)
    this._lastAppliedYaw = null;
    this._onStateChangeCallbacks = new Set();
  }

  /**
   * Initialize or resume the Web Audio Context.
   * Must be called in response to a user interaction (click, keypress).
   */
  async init() {
    if (this.isInitialized && this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return this.ctx;
    }

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      throw new Error('Web Audio API is not supported in this browser.');
    }

    this.ctx = new AudioContextClass({
      latencyHint: 'interactive'
    });

    // Master Compressor / Limiter to prevent clipping and harsh digital distortion
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.setValueAtTime(-2.0, this.ctx.currentTime);
    this.compressor.knee.setValueAtTime(6.0, this.ctx.currentTime);
    this.compressor.ratio.setValueAtTime(12.0, this.ctx.currentTime);
    this.compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
    this.compressor.release.setValueAtTime(0.15, this.ctx.currentTime);

    // Master Gain Node
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.setValueAtTime(0.85, this.ctx.currentTime);

    // Master Analyser Node (for spectator display & editor visualizer)
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.82;

    // Signal chain: [Sources] -> Master Gain -> Compressor -> Analyser -> Destination
    this.masterGain.connect(this.compressor);
    this.compressor.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    // Set constant listener orientation axes once and apply initial yaw
    const listener = this.ctx.listener;
    const initRad = (this._currentYaw * Math.PI) / 180;
    const initFx = Math.sin(initRad);
    const initFz = -Math.cos(initRad);
    const initNow = this.ctx.currentTime;
    if (listener.forwardX && listener.forwardX.setValueAtTime) {
      listener.forwardX.setValueAtTime(initFx, initNow);
      listener.forwardY.setValueAtTime(0, initNow);
      listener.forwardZ.setValueAtTime(initFz, initNow);
      listener.upX.setValueAtTime(0, initNow);
      listener.upY.setValueAtTime(1, initNow);
      listener.upZ.setValueAtTime(0, initNow);
      this._lastAppliedYaw = this._currentYaw;
    } else {
      this.setListenerYaw(this._currentYaw, true);
    }

    // Listen to state changes
    this.ctx.onstatechange = () => {
      this._notifyStateChange(this.ctx.state);
    };

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.isInitialized = true;
    return this.ctx;
  }

  /**
   * Ensure the AudioContext is running before playing audio.
   */
  async ensureRunning() {
    if (!this.isInitialized) {
      await this.init();
    } else if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  /**
   * Set the master gain (volume) with smooth ramping to prevent clicks.
   * @param {number} value - Volume between 0.0 and 1.0
   * @param {number} rampTime - Smooth transition time in seconds
   */
  setMasterVolume(value, rampTime = 0.05) {
    if (!this.masterGain || !this.ctx) return;
    const clamped = Math.max(0, Math.min(1.5, value));
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.linearRampToValueAtTime(clamped, now + rampTime);
  }

  /**
   * Get current master volume
   */
  getMasterVolume() {
    return this.masterGain ? this.masterGain.gain.value : 0.85;
  }

  /**
   * Update the AudioListener orientation based on head yaw angle in degrees.
   * Yaw: -180° to +180° (0° = facing front, +90° = turned right, -90° = turned left).
   * 
   * In Web Audio coordinate system:
   * +X = Right, +Y = Up, +Z = Backwards (towards user), -Z = Forward
   * 
   * When listener turns right (+theta yaw):
   * Forward vector rotates in the horizontal X-Z plane:
   *   forwardX = sin(theta)
   *   forwardY = 0
   *   forwardZ = -cos(theta)
   * Up vector remains fixed: (0, 1, 0)
   */
  setListenerYaw(yawDegrees, force = false) {
    if (!Number.isFinite(yawDegrees)) return;

    // Ignore tiny sensor jitter (< 0.3 degrees), accounting for -180/+180 wraparound
    if (!force && this._lastAppliedYaw !== null) {
      let delta = Math.abs(yawDegrees - this._lastAppliedYaw) % 360;
      if (delta > 180) delta = 360 - delta;
      if (delta < 0.3) return;
    }

    this._currentYaw = yawDegrees;
    if (!this.ctx) return;

    const listener = this.ctx.listener;
    const rad = (yawDegrees * Math.PI) / 180;
    const fx = Math.sin(rad);
    const fz = -Math.cos(rad);
    const now = this.ctx.currentTime;

    // Modern AudioParam orientation API (only horizontal forward axes change on yaw)
    if (listener.forwardX && listener.forwardX.setTargetAtTime) {
      try {
        if (typeof listener.forwardX.cancelAndHoldAtTime === 'function') {
          listener.forwardX.cancelAndHoldAtTime(now);
          listener.forwardZ.cancelAndHoldAtTime(now);
        } else {
          const curFx = listener.forwardX.value;
          const curFz = listener.forwardZ.value;
          listener.forwardX.cancelScheduledValues(now);
          listener.forwardZ.cancelScheduledValues(now);
          listener.forwardX.setValueAtTime(curFx, now);
          listener.forwardZ.setValueAtTime(curFz, now);
        }
        listener.forwardX.setTargetAtTime(fx, now, 0.025);
        listener.forwardZ.setTargetAtTime(fz, now, 0.025);
        this._lastAppliedYaw = yawDegrees;
        return;
      } catch (e) {
        // Fallback to legacy API if AudioParam fails
      }
    }

    // Legacy setOrientation API fallback
    if (typeof listener.setOrientation === 'function') {
      listener.setOrientation(fx, 0, fz, 0, 1, 0);
      this._lastAppliedYaw = yawDegrees;
    }
  }

  /**
   * Get the current listener yaw in degrees.
   */
  getListenerYaw() {
    return this._currentYaw;
  }

  /**
   * Retrieve frequency spectrum data for visualizer.
   * @param {Uint8Array} outputArray 
   */
  getByteFrequencyData(outputArray) {
    if (!this.analyser) return;
    this.analyser.getByteFrequencyData(outputArray);
  }

  /**
   * Retrieve time-domain waveform data for oscilloscope visualizer.
   * @param {Uint8Array} outputArray 
   */
  getByteTimeDomainData(outputArray) {
    if (!this.analyser) return;
    this.analyser.getByteTimeDomainData(outputArray);
  }

  /**
   * Get current AudioContext time.
   */
  get currentTime() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  /**
   * Subscribe to state change events ('running', 'suspended', 'closed')
   */
  onStateChange(callback) {
    this._onStateChangeCallbacks.add(callback);
    return () => this._onStateChangeCallbacks.delete(callback);
  }

  _notifyStateChange(state) {
    for (const cb of this._onStateChangeCallbacks) {
      try { cb(state); } catch (err) { console.error(err); }
    }
  }

  /**
   * Close and dispose of AudioContext resources.
   */
  async close() {
    if (this.ctx && this.ctx.state !== 'closed') {
      await this.ctx.close();
    }
    this.isInitialized = false;
    this._lastAppliedYaw = null;
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.analyser = null;
  }
}
