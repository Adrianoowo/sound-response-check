/**
 * Synthesizer.js — Procedural Audio Synthesis Engine & Sample Player
 * Part of "The Sound Response Check"
 * 
 * Provides:
 * - Pure diagnostic sine tones (250Hz, 500Hz, 1000Hz, 4000Hz, 8000Hz, etc.)
 * - Psychoacoustic Shepard tone illusions (infinitely ascending / descending sinister glissando)
 * - Somatic sub-bass infrasound rumbles (30-60Hz with visceral LFO modulation)
 * - Clinical noise bursts (filtered diagnostic white / pink noise)
 * - Audio sample playback (voice prompts, whispers, foley) with synthetic fallback
 */

import { SpatialPanner } from './SpatialPanner.js';

export class Synthesizer {
  /**
   * @param {AudioManager} audioManager 
   */
  constructor(audioManager) {
    this.am = audioManager;
    this.activeVoices = new Set();
    this.sampleBufferCache = new Map();
  }

  get ctx() {
    return this.am.ctx;
  }

  get masterDestination() {
    return this.am.masterGain;
  }

  /**
   * Play a pure diagnostic sine wave tone
   * @param {Object} options
   * @param {number} options.frequency - Tone frequency in Hz (e.g. 1000)
   * @param {number} options.duration - Duration in seconds
   * @param {number} [options.gain=0.7] - Volume (0.0 to 1.0)
   * @param {number} [options.azimuth=0] - Degrees (-180 to 180)
   * @param {number} [options.elevation=0] - Degrees (-90 to 90)
   * @param {number} [options.distance=1] - Distance in meters
   * @param {number} [options.attack=0.03] - Attack time in seconds
   * @param {number} [options.release=0.05] - Release time in seconds
   * @param {number} [options.startTime=0] - AudioContext start time (0 = immediate)
   * @returns {Object} Voice controller with stop() method
   */
  playSine({
    frequency = 1000,
    duration = 0.8,
    gain = 0.7,
    azimuth = 0,
    elevation = 0,
    distance = 1,
    endAzimuth = undefined,
    endElevation = undefined,
    endDistance = undefined,
    attack = 0.03,
    release = 0.05,
    startTime = 0
  } = {}) {
    if (!this.ctx) return null;

    const t0 = startTime > 0 ? startTime : this.ctx.currentTime;
    const tEnd = t0 + duration;

    // Create 3D Spatial Panner
    const panner = new SpatialPanner(this.ctx, this.masterDestination);
    panner.setPosition(azimuth, elevation, distance, 0);
    this._maybeScheduleArc(panner, azimuth, elevation, distance, endAzimuth, endElevation, endDistance, t0, duration);

    // Voice Gain Node with smooth envelope to prevent clicks
    const voiceGain = this.ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, t0);
    voiceGain.gain.linearRampToValueAtTime(Math.max(0.0001, gain), t0 + attack);
    
    // Hold gain until release
    const releaseStart = Math.max(t0 + attack, tEnd - release);
    voiceGain.gain.setValueAtTime(gain, releaseStart);
    voiceGain.gain.linearRampToValueAtTime(0.0001, tEnd);

    // Pure Sine Oscillator
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, t0);

    // Connect: Osc -> Voice Gain -> HRTF Panner -> Master
    osc.connect(voiceGain);
    panner.connectSource(voiceGain);

    osc.start(t0);
    osc.stop(tEnd);

    const voice = {
      type: 'sine',
      panner,
      stop: () => {
        try {
          const now = this.ctx.currentTime;
          voiceGain.gain.cancelScheduledValues(now);
          voiceGain.gain.setValueAtTime(voiceGain.gain.value, now);
          voiceGain.gain.linearRampToValueAtTime(0.0001, now + 0.03);
          setTimeout(() => {
            try { osc.stop(); } catch (e) {}
            panner.dispose();
            this.activeVoices.delete(voice);
          }, 35);
        } catch (e) {}
      }
    };

    osc.onended = () => {
      panner.dispose();
      this.activeVoices.delete(voice);
    };

    this.activeVoices.add(voice);
    return voice;
  }

  /**
   * Play an unsettling psychoacoustic Shepard Tone glissando illusion
   * (Creates the physiological sensation of an endlessly ascending or descending pitch)
   * 
   * @param {Object} options
   * @param {number} [options.baseFreq=130] - Base center frequency
   * @param {number} [options.duration=4.0] - Duration in seconds
   * @param {string} [options.direction='ascending'] - 'ascending' or 'descending'
   * @param {number} [options.rate=1.0] - Speed multiplier
   * @param {number} [options.gain=0.65] - Volume
   * @param {number} [options.azimuth=0] - Degrees
   * @param {number} [options.elevation=0] - Degrees
   * @param {number} [options.distance=1] - Distance in meters
   * @param {number} [options.startTime=0]
   */
  playShepard({
    baseFreq = 160,
    duration = 4.0,
    direction = 'ascending',
    rate = 1.0,
    gain = 0.65,
    azimuth = 0,
    elevation = 0,
    distance = 1,
    endAzimuth = undefined,
    endElevation = undefined,
    endDistance = undefined,
    startTime = 0
  } = {}) {
    if (!this.ctx) return null;

    const t0 = startTime > 0 ? startTime : this.ctx.currentTime;
    const tEnd = t0 + duration;
    const numOctaves = 6;
    const minPitch = 30; // Lowest freq limit
    const maxPitch = 5000; // Highest freq limit

    const panner = new SpatialPanner(this.ctx, this.masterDestination);
    panner.setPosition(azimuth, elevation, distance, 0);
    this._maybeScheduleArc(panner, azimuth, elevation, distance, endAzimuth, endElevation, endDistance, t0, duration);

    const mainGain = this.ctx.createGain();
    mainGain.gain.setValueAtTime(0.0001, t0);
    mainGain.gain.linearRampToValueAtTime(gain, t0 + 0.15);
    mainGain.gain.setValueAtTime(gain, tEnd - 0.2);
    mainGain.gain.linearRampToValueAtTime(0.0001, tEnd);
    panner.connectSource(mainGain);

    const oscillators = [];
    const isAscending = direction === 'ascending';
    const pitchShiftPerSec = (isAscending ? 1 : -1) * (rate * 0.25); // octave shift rate

    for (let i = 0; i < numOctaves; i++) {
      const osc = this.ctx.createOscillator();
      const oscGain = this.ctx.createGain();
      osc.type = 'sine';

      // Base octave frequency
      const freq0 = baseFreq * Math.pow(2, i - Math.floor(numOctaves / 2));
      const mult = Math.pow(2, pitchShiftPerSec * duration);
      const freqEnd = Math.max(minPitch, Math.min(maxPitch, freq0 * mult));

      osc.frequency.setValueAtTime(Math.max(minPitch, freq0), t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(minPitch, freqEnd), tEnd);

      // Dynamic Bell-shaped Raised Cosine spectral envelope for this octave crossfade
      const normDistStart = (i - (numOctaves - 1) / 2) / (numOctaves / 2);
      const startWeight = Math.max(0.02, Math.cos(normDistStart * (Math.PI / 2.2)));
      const octaveShift = pitchShiftPerSec * duration;
      const normDistEnd = Math.max(-1, Math.min(1, (i + octaveShift - (numOctaves - 1) / 2) / (numOctaves / 2)));
      const endWeight = Math.max(0.02, Math.cos(normDistEnd * (Math.PI / 2.2)));

      oscGain.gain.setValueAtTime(startWeight / numOctaves, t0);
      oscGain.gain.linearRampToValueAtTime(endWeight / numOctaves, tEnd);

      osc.connect(oscGain);
      oscGain.connect(mainGain);

      osc.start(t0);
      osc.stop(tEnd);
      oscillators.push(osc);
    }

    const voice = {
      type: 'shepard',
      panner,
      stop: () => {
        try {
          const now = this.ctx.currentTime;
          mainGain.gain.cancelScheduledValues(now);
          mainGain.gain.setValueAtTime(mainGain.gain.value, now);
          mainGain.gain.linearRampToValueAtTime(0.0001, now + 0.05);
          setTimeout(() => {
            oscillators.forEach(o => { try { o.stop(); } catch (e) {} });
            panner.dispose();
            this.activeVoices.delete(voice);
          }, 60);
        } catch (e) {}
      }
    };

    if (oscillators[0]) {
      oscillators[0].onended = () => {
        panner.dispose();
        this.activeVoices.delete(voice);
      };
    }

    this.activeVoices.add(voice);
    return voice;
  }

  /**
   * Play deep somatic sub-bass infrasound rumble (30-60 Hz)
   * Modulated with an LFO to generate visceral physiological anxiety and dread.
   */
  playSubBass({
    frequency = 42,
    duration = 3.0,
    pulseRate = 2.5, // Hz
    gain = 0.85,
    azimuth = 0,
    elevation = 0,
    distance = 1,
    endAzimuth = undefined,
    endElevation = undefined,
    endDistance = undefined,
    startTime = 0
  } = {}) {
    if (!this.ctx) return null;

    const t0 = startTime > 0 ? startTime : this.ctx.currentTime;
    const tEnd = t0 + duration;

    const panner = new SpatialPanner(this.ctx, this.masterDestination);
    panner.setPosition(azimuth, elevation, distance, 0);
    this._maybeScheduleArc(panner, azimuth, elevation, distance, endAzimuth, endElevation, endDistance, t0, duration);

    const voiceGain = this.ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, t0);
    voiceGain.gain.linearRampToValueAtTime(gain, t0 + 0.1);
    voiceGain.gain.setValueAtTime(gain, tEnd - 0.15);
    voiceGain.gain.linearRampToValueAtTime(0.0001, tEnd);

    // Deep sub oscillator (combination of sine & soft triangle for subtle harmonics)
    const subOsc = this.ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(frequency, t0);

    // Low-pass filter to keep only sub-bass rumble (< 120Hz)
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(95, t0);
    filter.Q.setValueAtTime(2.0, t0);

    // LFO to pulsate the amplitude (creates the uncanny breathing / throbbing effect)
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(pulseRate, t0);
    lfoGain.gain.setValueAtTime(0.35, t0); // Modulation depth

    const lfoTargetGain = this.ctx.createGain();
    lfoTargetGain.gain.setValueAtTime(0.65, t0);

    lfo.connect(lfoGain);
    lfoGain.connect(lfoTargetGain.gain);

    subOsc.connect(filter);
    filter.connect(lfoTargetGain);
    lfoTargetGain.connect(voiceGain);
    panner.connectSource(voiceGain);

    subOsc.start(t0);
    lfo.start(t0);
    subOsc.stop(tEnd);
    lfo.stop(tEnd);

    const voice = {
      type: 'subbass',
      panner,
      stop: () => {
        try {
          const now = this.ctx.currentTime;
          voiceGain.gain.cancelScheduledValues(now);
          voiceGain.gain.setValueAtTime(voiceGain.gain.value, now);
          voiceGain.gain.linearRampToValueAtTime(0.0001, now + 0.05);
          setTimeout(() => {
            try { subOsc.stop(); lfo.stop(); } catch (e) {}
            panner.dispose();
            this.activeVoices.delete(voice);
          }, 60);
        } catch (e) {}
      }
    };

    subOsc.onended = () => {
      panner.dispose();
      this.activeVoices.delete(voice);
    };

    this.activeVoices.add(voice);
    return voice;
  }

  /**
   * Play clinical noise burst (white / pink / bandpass static)
   */
  playNoise({
    type = 'bandpass',
    centerFreq = 2000,
    q = 3.5,
    duration = 0.5,
    gain = 0.5,
    azimuth = 0,
    elevation = 0,
    distance = 1,
    endAzimuth = undefined,
    endElevation = undefined,
    endDistance = undefined,
    startTime = 0
  } = {}) {
    if (!this.ctx) return null;

    const t0 = startTime > 0 ? startTime : this.ctx.currentTime;
    const tEnd = t0 + duration;

    const panner = new SpatialPanner(this.ctx, this.masterDestination);
    panner.setPosition(azimuth, elevation, distance, 0);
    this._maybeScheduleArc(panner, azimuth, elevation, distance, endAzimuth, endElevation, endDistance, t0, duration);

    // Generate 1-second white noise buffer
    const bufferSize = Math.floor(this.ctx.sampleRate * Math.min(2.0, duration));
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }

    const whiteNoise = this.ctx.createBufferSource();
    whiteNoise.buffer = noiseBuffer;
    whiteNoise.loop = true;

    // Filter node
    const filter = this.ctx.createBiquadFilter();
    filter.type = type === 'lowpass' ? 'lowpass' : (type === 'highpass' ? 'highpass' : 'bandpass');
    filter.frequency.setValueAtTime(centerFreq, t0);
    filter.Q.setValueAtTime(q, t0);

    const voiceGain = this.ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, t0);
    voiceGain.gain.linearRampToValueAtTime(gain, t0 + 0.02);
    voiceGain.gain.setValueAtTime(gain, tEnd - 0.03);
    voiceGain.gain.linearRampToValueAtTime(0.0001, tEnd);

    whiteNoise.connect(filter);
    filter.connect(voiceGain);
    panner.connectSource(voiceGain);

    whiteNoise.start(t0);
    whiteNoise.stop(tEnd);

    const voice = {
      type: 'noise',
      panner,
      stop: () => {
        try {
          const now = this.ctx.currentTime;
          voiceGain.gain.cancelScheduledValues(now);
          voiceGain.gain.setValueAtTime(voiceGain.gain.value, now);
          voiceGain.gain.linearRampToValueAtTime(0.0001, now + 0.03);
          setTimeout(() => {
            try { whiteNoise.stop(); } catch (e) {}
            panner.dispose();
            this.activeVoices.delete(voice);
          }, 35);
        } catch (e) {}
      }
    };

    whiteNoise.onended = () => {
      panner.dispose();
      this.activeVoices.delete(voice);
    };

    this.activeVoices.add(voice);
    return voice;
  }

  /**
   * Store a decoded AudioBuffer in the sample cache under a key (e.g. file path).
   */
  cacheSampleBuffer(key, audioBuffer) {
    if (key && audioBuffer) {
      this.sampleBufferCache.set(key, audioBuffer);
    }
  }

  /**
   * Decode an ArrayBuffer (e.g. baked WAV) and cache it under key.
   * Returns the decoded AudioBuffer.
   */
  async decodeAndCacheSample(key, arrayBuffer) {
    if (!this.ctx) {
      await this.am.ensureRunning();
    }
    const copy = arrayBuffer.slice(0);
    const audioBuffer = await this.ctx.decodeAudioData(copy);
    if (key) {
      this.sampleBufferCache.set(key, audioBuffer);
    }
    return audioBuffer;
  }

  /**
   * Preload and decode a list of sample URLs into memory so timed cues fire
   * with zero fetch/decode jitter (especially important on Raspberry Pi kiosks).
   */
  async preloadSamples(files = []) {
    if (!this.ctx || !Array.isArray(files) || files.length === 0) return { loaded: 0, failed: 0 };
    const unique = [...new Set(files.filter(f => f && !f.startsWith('idb://') && !this.sampleBufferCache.has(f)))];
    let loaded = 0;
    let failed = 0;

    await Promise.all(unique.map(async (file) => {
      const candidates = [file];
      if (!file.startsWith('/') && !file.startsWith('http') && !file.startsWith('blob:') && !file.startsWith('data:')) {
        candidates.push(`/${file}`);
      }
      for (const url of candidates) {
        try {
          const response = await fetch(url);
          if (response.ok) {
            const arrayBuf = await response.arrayBuffer();
            const buffer = await this.ctx.decodeAudioData(arrayBuf);
            this.sampleBufferCache.set(file, buffer);
            loaded++;
            return;
          }
        } catch {
          // Try next candidate
        }
      }
      failed++;
      console.warn(`[Synthesizer] Preload failed for "${file}".`);
    }));

    return { loaded, failed };
  }

  /**
   * Schedule a polar arc on a SpatialPanner when any end* coordinate is provided.
   */
  _maybeScheduleArc(panner, az, el, dist, endAz, endEl, endDist, startTime, duration) {
    if (Number.isFinite(endAz) || Number.isFinite(endEl) || Number.isFinite(endDist)) {
      panner.scheduleArc(
        az,
        el,
        dist,
        Number.isFinite(endAz) ? endAz : az,
        Number.isFinite(endEl) ? endEl : el,
        Number.isFinite(endDist) ? endDist : dist,
        startTime,
        duration
      );
    }
  }

  /**
   * Play an audio sample file or fallback synthesized cue
   */
  async playSample({
    file = '',
    duration = 1.5,
    gain = 0.8,
    azimuth = 0,
    elevation = 0,
    distance = 1,
    endAzimuth = undefined,
    endElevation = undefined,
    endDistance = undefined,
    startTime = 0,
    allowFallback = true
  } = {}) {
    if (!this.ctx) return null;

    const t0 = startTime > 0 ? startTime : this.ctx.currentTime;

    // Check if buffer is already cached
    let buffer = this.sampleBufferCache.get(file);

    if (!buffer && file && !file.startsWith('idb://')) {
      const candidates = [file];
      if (!file.startsWith('/') && !file.startsWith('http') && !file.startsWith('blob:') && !file.startsWith('data:')) {
        candidates.push(`/${file}`);
      }
      for (const url of candidates) {
        try {
          const response = await fetch(url);
          if (response.ok) {
            const arrayBuf = await response.arrayBuffer();
            buffer = await this.ctx.decodeAudioData(arrayBuf);
            this.sampleBufferCache.set(file, buffer);
            break;
          }
        } catch (err) {
          // Try next candidate
        }
      }
      if (!buffer) {
        console.warn(`[Synthesizer] Could not load sample file "${file}".`);
      }
    }

    // Fallback if sample not found: procedural vocal-formant pulse or whisper emulation
    if (!buffer) {
      if (!allowFallback) {
        return null;
      }
      return this.playSine({
        frequency: 650,
        duration: duration || 1.2,
        gain: gain * 0.7,
        azimuth,
        elevation,
        distance,
        startTime: t0
      });
    }

    const panner = new SpatialPanner(this.ctx, this.masterDestination);
    panner.setPosition(azimuth, elevation, distance, 0);

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;

    const voiceGain = this.ctx.createGain();
    const effectiveDur = duration > 0 ? Math.min(duration, buffer.duration) : buffer.duration;
    const tEnd = t0 + effectiveDur;
    this._maybeScheduleArc(panner, azimuth, elevation, distance, endAzimuth, endElevation, endDistance, t0, effectiveDur);
    const attackEnd = Math.min(tEnd, t0 + 0.02);
    const releaseStart = Math.max(attackEnd, tEnd - 0.05);

    voiceGain.gain.setValueAtTime(0.0001, t0);
    voiceGain.gain.linearRampToValueAtTime(Math.max(0.0001, gain), attackEnd);
    voiceGain.gain.setValueAtTime(Math.max(0.0001, gain), releaseStart);
    voiceGain.gain.linearRampToValueAtTime(0.0001, tEnd);

    source.connect(voiceGain);
    panner.connectSource(voiceGain);

    source.start(t0);
    source.stop(tEnd);

    const voice = {
      type: 'sample',
      panner,
      stop: () => {
        try {
          const now = this.ctx.currentTime;
          voiceGain.gain.cancelScheduledValues(now);
          voiceGain.gain.setValueAtTime(voiceGain.gain.value, now);
          voiceGain.gain.linearRampToValueAtTime(0.0001, now + 0.03);
          setTimeout(() => {
            try { source.stop(); } catch (e) {}
            panner.dispose();
            this.activeVoices.delete(voice);
          }, 35);
        } catch (e) {}
      }
    };

    source.onended = () => {
      panner.dispose();
      this.activeVoices.delete(voice);
    };

    this.activeVoices.add(voice);
    return voice;
  }

  /**
   * Dispatch a cue object from scenario.json
   * @param {Object} cue 
   * @param {number} [startTime=0]
   */
  playCue(cue, startTime = 0) {
    const type = cue.type || 'sine';
    const params = {
      ...cue,
      startTime
    };

    switch (type) {
      case 'sine':
        return this.playSine(params);
      case 'shepard':
        return this.playShepard(params);
      case 'subbass':
        return this.playSubBass(params);
      case 'noise':
        return this.playNoise(params);
      case 'sample':
      case 'voice':
        return this.playSample(params);
      case 'tts':
        if (!cue.file) return null;
        return this.playSample({ ...params, allowFallback: false });
      case 'trigger':
        if (params.gain && params.gain > 0) {
          return this.playSine({ frequency: 1760, duration: 0.1, gain: 0.2 * (params.gain || 0.5) });
        }
        return { type: 'trigger', stop: () => {} };
      default:
        return this.playSine(params);
    }
  }

  /**
   * Start a sustained sound attached to a button hold
   * Plays indefinitely with smooth attack and release until voice.stop() is called.
   * 
   * @param {Object} options
   * @param {string} [options.type='sine'] - 'sine' | 'subbass' | 'noise' | 'shepard' | 'sample'
   * @param {number} [options.frequency=440]
   * @param {number} [options.gain=0.7]
   * @param {string} [options.file='']
   * @param {number} [options.azimuth=0]
   * @param {number} [options.elevation=0]
   * @param {number} [options.distance=1]
   * @param {number} [options.pulseRate=2.5]
   * @returns {Object} Voice controller with stop() method
   */
  startHoldSound({
    type = 'sine',
    frequency = 440,
    gain = 0.7,
    file = '',
    azimuth = 0,
    elevation = 0,
    distance = 1,
    pulseRate = 2.5
  } = {}) {
    if (!this.ctx) return null;

    const t0 = this.ctx.currentTime;
    const panner = new SpatialPanner(this.ctx, this.masterDestination);
    panner.setPosition(azimuth, elevation, distance, 0);

    const voiceGain = this.ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, t0);
    voiceGain.gain.linearRampToValueAtTime(Math.max(0.0001, gain), t0 + 0.05);

    panner.connectSource(voiceGain);

    const oscNodes = [];
    let sourceNode = null;

    if (type === 'sine') {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(frequency, t0);
      osc.connect(voiceGain);
      osc.start(t0);
      oscNodes.push(osc);
    } else if (type === 'subbass') {
      const subOsc = this.ctx.createOscillator();
      subOsc.type = 'triangle';
      subOsc.frequency.setValueAtTime(Math.min(100, Math.max(25, frequency)), t0);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(95, t0);

      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(pulseRate, t0);
      lfoGain.gain.setValueAtTime(0.35, t0);

      const lfoTargetGain = this.ctx.createGain();
      lfoTargetGain.gain.setValueAtTime(0.65, t0);

      lfo.connect(lfoGain);
      lfoGain.connect(lfoTargetGain.gain);
      subOsc.connect(filter);
      filter.connect(lfoTargetGain);
      lfoTargetGain.connect(voiceGain);

      subOsc.start(t0);
      lfo.start(t0);
      oscNodes.push(subOsc, lfo);
    } else if (type === 'noise') {
      const bufferSize = Math.floor(this.ctx.sampleRate * 2.0);
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
      const noiseSource = this.ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(frequency || 2000, t0);
      filter.Q.setValueAtTime(3.0, t0);

      noiseSource.connect(filter);
      filter.connect(voiceGain);
      noiseSource.start(t0);
      sourceNode = noiseSource;
    } else if (type === 'shepard') {
      const numOctaves = 5;
      for (let i = 0; i < numOctaves; i++) {
        const osc = this.ctx.createOscillator();
        const oscGain = this.ctx.createGain();
        osc.type = 'sine';
        const freq0 = (frequency || 220) * Math.pow(2, i - 2);
        osc.frequency.setValueAtTime(Math.max(30, freq0), t0);
        oscGain.gain.setValueAtTime(1.0 / numOctaves, t0);
        osc.connect(oscGain);
        oscGain.connect(voiceGain);
        osc.start(t0);
        oscNodes.push(osc);
      }
    } else if (type === 'sample' && file) {
      const buffer = this.sampleBufferCache.get(file);
      if (buffer) {
        const sampleSource = this.ctx.createBufferSource();
        sampleSource.buffer = buffer;
        sampleSource.loop = true;
        sampleSource.connect(voiceGain);
        sampleSource.start(t0);
        sourceNode = sampleSource;
      } else {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(frequency || 500, t0);
        osc.connect(voiceGain);
        osc.start(t0);
        oscNodes.push(osc);
      }
    } else {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(frequency || 440, t0);
      osc.connect(voiceGain);
      osc.start(t0);
      oscNodes.push(osc);
    }

    const voice = {
      type,
      panner,
      stop: () => {
        try {
          const now = this.ctx.currentTime;
          voiceGain.gain.cancelScheduledValues(now);
          voiceGain.gain.setValueAtTime(voiceGain.gain.value, now);
          voiceGain.gain.linearRampToValueAtTime(0.0001, now + 0.05);
          setTimeout(() => {
            oscNodes.forEach(o => { try { o.stop(); } catch (e) {} });
            if (sourceNode) { try { sourceNode.stop(); } catch (e) {} }
            panner.dispose();
            this.activeVoices.delete(voice);
          }, 60);
        } catch (e) {}
      }
    };

    this.activeVoices.add(voice);
    return voice;
  }

  /**
   * Immediately stop all actively playing voices
   */
  stopAll() {
    for (const voice of Array.from(this.activeVoices)) {
      try {
        voice.stop();
      } catch (e) {
        // Ignore
      }
    }
    this.activeVoices.clear();
  }
}
