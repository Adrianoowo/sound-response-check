/**
 * player.js — Site-19 Observation Booth Runtime Player
 * Part of "The Sound Response Check"
 *
 * Strictly enforces:
 * - Single-button participant input (SingleButton: Space / Enter / USB arcade switch)
 * - Passive head-tracking yaw anchoring only (TrackerClient)
 * - Blindfold-safe execution (zero participant-facing prompts)
 * - Sterile monochrome CCTV spectator visuals synchronized to audio, yaw, button & visualEvents
 */

import { AudioManager } from '../shared/audio/AudioManager.js';
import { Synthesizer } from '../shared/audio/Synthesizer.js';
import { TrackerClient } from '../shared/tracking/TrackerClient.js';
import { SingleButton } from '../shared/input/SingleButton.js';
import { ChamberScene } from './visualizer/ChamberScene.js';
import { SpectatorView } from './visualizer/SpectatorView.js';

const SCENARIO_LABELS = {
  'scenario.json': 'Site-19 Acoustic Protocol (Original)',
  'scenario_v2.json': 'Sealed Chamber // First-Person Proximity Edition'
};

function resolveScenarioFile(explicit = null) {
  let raw = explicit;
  if (!raw) {
    const params = new URLSearchParams(window.location.search);
    raw = params.get('scenario') || '';
  }
  const lower = String(raw).trim().toLowerCase();
  if (lower === 'v2' || lower === 'scenario_v2.json') return 'scenario_v2.json';
  if (lower === 'v1' || lower === 'scenario.json' || lower === '') return 'scenario.json';
  if (/^[a-zA-Z0-9._-]+\.json$/.test(raw)) return raw;
  return 'scenario.json';
}

function resolveTrackerWsUrl() {
  const params = new URLSearchParams(window.location.search);
  const explicit = params.get('ws');
  if (explicit) return explicit;
  if (window.location.protocol === 'https:') {
    return `wss://${window.location.host}/ws`;
  }
  return 'ws://localhost:8765';
}

function isTrapZone(zone) {
  if (!zone) return false;
  if (zone.action === 'require_silence') return true;
  const hay = `${zone.id || ''} ${zone.name || ''} ${zone.prompt || ''}`.toLowerCase();
  return hay.includes('bait') || hay.includes('trap') || hay.includes('mimic');
}

class SoundResponsePlayer {
  constructor() {
    this.am = new AudioManager();
    this.synth = new Synthesizer(this.am);
    this.tracker = new TrackerClient({
      url: resolveTrackerWsUrl(),
      autoConnect: false
    });
    this.button = new SingleButton({ autoAttach: true });

    const chamberCanvas = document.getElementById('chamberCanvas');
    this.view = new SpectatorView();
    this.chamber = new ChamberScene(chamberCanvas, {
      onSignalChange: (state) => {
        this.signalState = state;
      }
    });

    this.scenarioFile = resolveScenarioFile();
    this.scenario = null;
    this.currentStageIndex = 0;
    this.playheadTime = 0;
    this.isInitialized = false;
    this.isPlaying = false;
    this.isComplete = false;
    this.completeAtMs = 0;
    this.triggeredCueIds = new Set();
    this.validatedHoldZoneIds = new Set();
    this.activeCueVoices = new Map();

    // Hold zone tracking
    this.currentActiveHoldZone = null;
    this.activeHoldTimer = null;
    this.activeHoldVoice = null;
    this.activeHoldSuccess = false;

    // Telemetry state
    this.signalState = 'NOMINAL';
    this.lastLatencyMs = null;
    this.lastHoldDurationMs = 0;
    this.falseTriggers = 0;
    this.failedHoldCount = 0;
    this.missedToneCount = 0;
    this.stageSawExpectedCue = false;
    this.stageAnsweredExpected = false;
    this.recentPressTimestamps = [];
    this.channelLabel = 'CH-B AMBIENT';
    this.hotMicActive = false;
    this.hotMicClearTimer = null;
    this.intercomDead = false;
    this.alertMode = 'nominal';
    this.alertMessage = '';
    this.alertClearTimer = null;
    this.trackerConnected = false;

    this.lastFrameTime = performance.now();
    this.rafId = null;

    this._bindEvents();
    this._syncScenarioPickerUi();
    this._installDebugApi();
    this._loadScenario(this.scenarioFile);
    this._startRenderLoop();
  }

  _syncScenarioPickerUi() {
    const opts = document.querySelectorAll('.scenario-opt');
    opts.forEach((btn) => {
      const target = resolveScenarioFile(btn.dataset.scenario);
      btn.classList.toggle('is-active', target === this.scenarioFile);
    });
    const desc = document.getElementById('scenarioDescReadout');
    if (desc) {
      desc.textContent = SCENARIO_LABELS[this.scenarioFile] || this.scenarioFile;
    }
  }

  async _loadScenario(fileName = null) {
    const targetFile = resolveScenarioFile(fileName || this.scenarioFile);
    this.scenarioFile = targetFile;
    this._syncScenarioPickerUi();

    const filesToTry = targetFile === 'scenario.json' ? ['scenario.json'] : [targetFile, 'scenario.json'];
    for (const f of filesToTry) {
      const candidates = [`/${f}`, `../../${f}`, `./${f}`];
      for (const url of candidates) {
        try {
          const resp = await fetch(url, { cache: 'no-store' });
          if (resp.ok) {
            const data = await resp.json();
            if (data && Array.isArray(data.stages) && data.stages.length > 0) {
              this.scenario = data;
              this.scenarioFile = f;
              this.currentStageIndex = 0;
              this._syncScenarioPickerUi();
              if (typeof data.defaultMasterVolume === 'number') {
                this.am.setMasterVolume(data.defaultMasterVolume, 0.01);
              }
              console.log(`[Player] Loaded scenario "${data.title}" (${data.stages.length} stages) from ${url}`);
              return data;
            }
          }
        } catch {
          // Try next candidate
        }
      }
    }
    console.warn(`[Player] Could not load ${targetFile}; running in standby CCTV mode.`);
    return null;
  }

  _bindEvents() {
    // Resize handling
    this._onResize = () => {
      this.chamber.resize();
      this.view.resize();
    };
    window.addEventListener('resize', this._onResize);

    // Boot / AudioContext unlock overlay
    const initOverlay = document.getElementById('initOverlay');
    const initButton = document.getElementById('initButton');
    const startFromGesture = () => {
      if (!this.isInitialized) {
        this.initializeAndStart();
      }
    };
    initButton?.addEventListener('click', (e) => {
      e.stopPropagation();
      startFromGesture();
    });
    initOverlay?.addEventListener('click', startFromGesture);

    // Scenario V1 / V2 picker (strictly pre-session)
    document.querySelectorAll('.scenario-opt').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.isInitialized) return;
        const chosen = resolveScenarioFile(btn.dataset.scenario);
        this.scenarioFile = chosen;
        this._syncScenarioPickerUi();
        try {
          const url = new URL(window.location.href);
          url.searchParams.set('scenario', chosen === 'scenario_v2.json' ? 'v2' : 'v1');
          window.history.replaceState({}, '', url.toString());
        } catch {
          // Ignore history errors on restricted origins
        }
        this._loadScenario(chosen);
      });
    });

    // End-of-protocol restart overlay
    const restartButton = document.getElementById('restartButton');
    const restartExperience = () => {
      window.location.reload();
    };
    restartButton?.addEventListener('click', (e) => {
      e.stopPropagation();
      restartExperience();
    });

    // Tracker callbacks (passive spatial anchoring only)
    this.tracker.onYawChange((yaw) => {
      this.am.setListenerYaw(yaw);
      this.chamber.setYaw(yaw, this.tracker.isConnected || this.tracker.manualOverride);
    });
    this.tracker.onStatusChange((status) => {
      this.trackerConnected = status === 'connected';
      if (!this.trackerConnected && !this.tracker.manualOverride) {
        this.chamber.setYaw(0, false);
      }
    });

    // Attempt non-blocking relay connection immediately (falls back gracefully if offline)
    this.tracker.connect();

    // Single-button callbacks (strictly ONE physical/keyboard input)
    this.button.onPress((event) => {
      this.chamber.setButtonPressed(true);

      // First press on boot overlay initializes audio & starts protocol
      if (!this.isInitialized) {
        this.initializeAndStart();
        return;
      }

      // Allow single button / Spacebar to restart once end screen settles
      if (this.isComplete) {
        if (performance.now() - this.completeAtMs >= 1500) {
          window.location.reload();
        }
        return;
      }

      if (!this.isPlaying) {
        return;
      }

      const stage = this.getCurrentStage();
      if (!stage) return;

      // Track rolling press burst for panic-mash detection (active only when stage opts in)
      const pressNow = performance.now();
      this.recentPressTimestamps.push(pressNow);
      this.recentPressTimestamps = this.recentPressTimestamps.filter(t => pressNow - t <= 3200);
      if (stage.panicSpamTarget && this.recentPressTimestamps.length >= 3) {
        this.recentPressTimestamps = [];
        this.triggerFalsePressAlert('BARRIER DROP // PANIC INPUT');
        this.jumpToStage(stage.panicSpamTarget);
        return;
      }

      // 1. Check on_response trigger cues
      const triggerCue = Array.isArray(stage.cues)
        ? stage.cues.find(c =>
            c.type === 'trigger' &&
            c.triggerCondition === 'on_response' &&
            this.playheadTime >= c.time &&
            this.playheadTime <= c.time + (c.duration || 0.5)
          )
        : null;

      if (triggerCue) {
        if (event.latency !== null) {
          this.lastLatencyMs = event.latency;
        }
        if (this._tryValidatedHoldJump(triggerCue.id)) return;
        if (triggerCue.targetStageId) {
          this.jumpToStage(triggerCue.targetStageId);
          return;
        }
      }

      // 2. Check active triggerZones
      const activeZone = Array.isArray(stage.triggerZones)
        ? stage.triggerZones.find(z =>
            this.playheadTime >= (z.startTime || 0) &&
            this.playheadTime <= (z.startTime || 0) + (z.duration || 0)
          )
        : null;

      if (activeZone) {
        if (event.latency !== null) {
          this.lastLatencyMs = event.latency;
        }
        // Bait / silence breach / early unprompted trap press
        if (isTrapZone(activeZone)) {
          this.triggerFalsePressAlert(
            activeZone.action === 'require_silence'
              ? 'BARRIER DROP // SILENCE BREACH'
              : 'BARRIER DROP // FALSE TRIGGER'
          );
        } else if (this.stageSawExpectedCue) {
          this.stageAnsweredExpected = true;
        }
        if (this._tryValidatedHoldJump(activeZone.id)) return;
        if (activeZone.action === 'jump_stage' && activeZone.targetStageId) {
          this.jumpToStage(activeZone.targetStageId);
          return;
        }
        return;
      }

      // 3. Check active holdZones
      const activeHold = Array.isArray(stage.holdZones)
        ? stage.holdZones.find(z =>
            this.playheadTime >= (z.startTime || 0) &&
            this.playheadTime <= (z.startTime || 0) + (z.duration || 0)
          )
        : null;

      if (activeHold) {
        this._beginHoldZone(activeHold);
        return;
      }

      // 4. Valid expected chime response
      if (event.latency !== null) {
        this.lastLatencyMs = event.latency;
        this.stageAnsweredExpected = true;
        return;
      }

      // 5. Unprompted / panic press outside any valid window → barrier drop alert
      this.triggerFalsePressAlert('BARRIER DROP // FALSE TRIGGER');
      if (this.scenario?.enableEscalation) {
        this.synth.playSample({
          file: 'assets/audio/foley/latch_drop_trip.wav',
          duration: 1.1,
          gain: 0.42,
          azimuth: 0,
          elevation: -10,
          distance: 1.15,
          allowFallback: false
        });
      }
    });

    this.button.onRelease((event) => {
      this.chamber.setButtonPressed(false);
      this.lastHoldDurationMs = event.holdDuration || 0;
      this._endHoldZone(event.holdDuration || 0);
    });
  }

  async initializeAndStart() {
    if (this.isInitialized) return;
    this.isInitialized = true;
    this.view.setInitVisible(false);

    try {
      await this.am.ensureRunning();
    } catch (err) {
      console.warn('[Player] AudioContext init deferred:', err);
    }

    if (!this.scenario) {
      await this._loadScenario(this.scenarioFile);
    }

    if (this.scenario && this.scenario.stages.length > 0) {
      // Pre-decode all referenced foley & voice files in the background for zero-jitter sync
      const allFiles = [];
      for (const st of this.scenario.stages) {
        if (Array.isArray(st.cues)) {
          for (const cue of st.cues) {
            if (cue.file) allFiles.push(cue.file);
          }
        }
      }
      this.synth.preloadSamples(allFiles).then((res) => {
        console.log(`[Player] Preloaded ${res.loaded} audio asset(s)${res.failed ? ` (${res.failed} failed)` : ''}.`);
      });
      this.startPlayback();
    }
  }

  getCurrentStage() {
    if (!this.scenario || !Array.isArray(this.scenario.stages)) return null;
    return this.scenario.stages[this.currentStageIndex] || null;
  }

  startPlayback() {
    const stage = this.getCurrentStage();
    if (!stage) return;
    this.isPlaying = true;
    this.playheadTime = 0;
    this.triggeredCueIds.clear();
    this.validatedHoldZoneIds.clear();
    this.button.clearActiveCue();
  }

  stopPlayback() {
    this.isPlaying = false;
    this.synth.stopAll();
    this.activeCueVoices.clear();
    this.button.clearActiveCue();
    this._clearHoldState();
  }

  jumpToStage(stageIdOrIndex) {
    if (!this.scenario || !Array.isArray(this.scenario.stages)) return false;
    let idx = -1;
    if (typeof stageIdOrIndex === 'number') {
      idx = stageIdOrIndex;
    } else {
      idx = this.scenario.stages.findIndex(s => s.id === stageIdOrIndex);
    }
    if (idx < 0 || idx >= this.scenario.stages.length) {
      console.warn(`[Player] Stage "${stageIdOrIndex}" not found.`);
      return false;
    }

    // Track failed holds & missed expected tones when leaving the previous stage
    const prevStage = this.getCurrentStage();
    if (prevStage && prevStage.id !== this.scenario.stages[idx].id) {
      if (Array.isArray(prevStage.holdZones)) {
        for (const hz of prevStage.holdZones) {
          if (this.playheadTime >= (hz.startTime || 0) + (hz.duration || 0) && !this.validatedHoldZoneIds.has(hz.id)) {
            this.failedHoldCount++;
          }
        }
      }
      if (this.stageSawExpectedCue && !this.stageAnsweredExpected) {
        this.missedToneCount++;
      }
    }

    this.synth.stopAll();
    this.activeCueVoices.clear();
    this.button.clearActiveCue();
    this._clearHoldState();
    this.validatedHoldZoneIds.clear();
    this.stageSawExpectedCue = false;
    this.stageAnsweredExpected = false;

    this.currentStageIndex = idx;
    this.playheadTime = 0;
    this.triggeredCueIds.clear();
    return true;
  }

  _beginHoldZone(zone) {
    this._clearHoldState();
    this.currentActiveHoldZone = zone;
    this.activeHoldSuccess = false;

    const minHoldSec = zone.minHoldTime !== undefined
      ? zone.minHoldTime
      : (zone.minHoldMs ? zone.minHoldMs / 1000 : 1.0);
    const minHoldMs = Math.round(minHoldSec * 1000);

    if (zone.holdSoundType && zone.holdSoundType !== 'none') {
      this.activeHoldVoice = this.synth.startHoldSound({
        type: zone.holdSoundType,
        frequency: zone.holdSoundFreq || 440,
        file: zone.holdSoundFile || '',
        gain: zone.holdSoundGain !== undefined ? zone.holdSoundGain : 0.7,
        azimuth: 0,
        elevation: 0
      });
    }

    this.activeHoldTimer = setTimeout(() => {
      if (this.button.isPressed && this.currentActiveHoldZone === zone) {
        this._completeHoldZone(zone);
      }
    }, minHoldMs);
  }

  _completeHoldZone(zone) {
    this.activeHoldSuccess = true;
    if (zone.completeSoundType && zone.completeSoundType !== 'none') {
      this.synth.playSine({ frequency: zone.completeSoundFreq || 880, duration: 0.35, gain: 0.65 });
    }

    if (zone.action === 'jump_stage' && zone.targetStageId) {
      const timing = zone.jumpTiming || 'immediate';
      if (timing === 'immediate') {
        this.jumpToStage(zone.targetStageId);
        return;
      }
      this.validatedHoldZoneIds.add(zone.id);
      if (timing === 'at_end' && this.playheadTime >= (zone.startTime || 0) + (zone.duration || 0)) {
        this.jumpToStage(zone.targetStageId);
      }
    }
  }

  _endHoldZone(holdDurationMs) {
    if (!this.currentActiveHoldZone) return;
    const zone = this.currentActiveHoldZone;
    const minHoldSec = zone.minHoldTime !== undefined
      ? zone.minHoldTime
      : (zone.minHoldMs ? zone.minHoldMs / 1000 : 1.0);
    const minHoldMs = Math.round(minHoldSec * 1000);

    if (holdDurationMs >= minHoldMs && !this.activeHoldSuccess) {
      this._completeHoldZone(zone);
    }
    this._clearHoldState();
  }

  _clearHoldState() {
    if (this.activeHoldTimer) {
      clearTimeout(this.activeHoldTimer);
      this.activeHoldTimer = null;
    }
    if (this.activeHoldVoice) {
      try { this.activeHoldVoice.stop(); } catch {}
      this.activeHoldVoice = null;
    }
    this.currentActiveHoldZone = null;
    this.activeHoldSuccess = false;
  }

  _tryValidatedHoldJump(triggerId) {
    const stage = this.getCurrentStage();
    if (!stage || !Array.isArray(stage.holdZones) || this.validatedHoldZoneIds.size === 0) {
      return false;
    }
    const matched = stage.holdZones.find(hz =>
      hz.action === 'jump_stage' &&
      hz.jumpTiming === 'on_trigger' &&
      hz.targetStageId &&
      this.validatedHoldZoneIds.has(hz.id) &&
      (!hz.jumpTriggerId || hz.jumpTriggerId === triggerId)
    );
    if (!matched) return false;
    this.jumpToStage(matched.targetStageId);
    return true;
  }

  _triggerCue(cue) {
    // Route spatial coordinates into 3D acoustic ripples
    if (cue.type !== 'trigger') {
      this.chamber.spawnAcousticRipple({
        azimuth: cue.azimuth ?? 0,
        elevation: cue.elevation ?? 0,
        distance: cue.distance ?? 1.4,
        type: cue.type || 'sine',
        duration: cue.duration || 1.0,
        gain: cue.gain ?? 0.6
      });
    }

    // Channel label heuristic for sterile observation HUD
    if (cue.type === 'tts' || cue.type === 'voice') {
      const isWhisper = String(cue.ttsTone || '').toLowerCase().includes('whisper');
      this.channelLabel = isWhisper ? 'CH-B CHAMBER MIC' : 'CH-A INTERCOM';
    } else if (cue.type === 'subbass') {
      this.channelLabel = 'CH-B AMBIENT';
    }

    // Route optional visualEvent hooks cleanly
    if (cue.visualEvent) {
      this._handleVisualEvent(cue.visualEvent, cue);
    }

    if (cue.type === 'trigger') {
      const cond = cue.triggerCondition || 'immediate';
      const threshold = Number.isFinite(cue.threshold) ? cue.threshold : 1;

      if (cond === 'immediate') {
        if (this._tryValidatedHoldJump(cue.id)) return;
        if (cue.targetStageId) {
          this.jumpToStage(cue.targetStageId);
          return;
        }
      } else if (cond === 'if_false_triggers_gte') {
        if (this.falseTriggers >= threshold && cue.targetStageId) {
          this.jumpToStage(cue.targetStageId);
        }
        return;
      } else if (cond === 'if_false_triggers_lt') {
        if (this.falseTriggers < threshold && cue.targetStageId) {
          this.jumpToStage(cue.targetStageId);
        }
        return;
      } else if (cond === 'if_holds_failed_gte') {
        if (this.failedHoldCount >= threshold && cue.targetStageId) {
          this.jumpToStage(cue.targetStageId);
        }
        return;
      } else if (cond === 'if_missed_tones_gte') {
        if (this.missedToneCount >= threshold && cue.targetStageId) {
          this.jumpToStage(cue.targetStageId);
        }
        return;
      } else if (cond === 'on_response') {
        this.button.setActiveCue(cue, performance.now());
      }
      return;
    }

    if (cue.expectResponse) {
      this.stageSawExpectedCue = true;
      this.button.setActiveCue(cue, performance.now());
    }

    const voice = this.synth.playCue(cue);
    if (voice) {
      this.activeCueVoices.set(cue.id, voice);
    }
  }

  _handleVisualEvent(eventName, cue = {}) {
    switch (eventName) {
      case 'cctv_static_shift':
      case 'anomaly_shift': {
        this.chamber.queueAnomalyRelocation(
          cue.azimuth ?? 175,
          cue.distance ?? 1.85,
          { staticDurationMs: 480, staticIntensity: 0.92 }
        );
        break;
      }
      case 'anomaly_point_blank': {
        this.chamber.queueAnomalyRelocation(
          cue.azimuth ?? 180,
          Math.max(0.42, cue.distance ?? 0.45),
          { opacity: 0.56, scale: 1.08, staticDurationMs: 560, staticIntensity: 0.96 }
        );
        break;
      }
      case 'lights_flicker': {
        this.chamber.triggerLightsFlicker(620);
        this.chamber.triggerStaticBurst(280, 0.55);
        break;
      }
      case 'intercom_hotmic': {
        this.setHotMic(true, Math.max(3000, (cue.duration || 4.5) * 1000));
        break;
      }
      case 'intercom_dead': {
        this.intercomDead = true;
        this.hotMicActive = false;
        this.chamber.setIntercomDead(true);
        this.chamber.setHotMic(false);
        this.chamber.triggerStaticBurst(380, 0.78);
        break;
      }
      case 'barrier_drop_amber': {
        this.setAlert('barrier_drop', 'BARRIER DROP // LATCH TRIPPED', 4200);
        break;
      }
      case 'containment_red': {
        this.setAlert('containment_red', 'CONTAINMENT LOCK ACTIVE', 6000);
        break;
      }
      default:
        // Safe no-op for unknown future visualEvent names
        break;
    }
  }

  setHotMic(active, autoClearMs = 0) {
    if (this.hotMicClearTimer) {
      clearTimeout(this.hotMicClearTimer);
      this.hotMicClearTimer = null;
    }
    this.hotMicActive = Boolean(active);
    this.chamber.setHotMic(this.hotMicActive);
    if (this.hotMicActive) {
      this.intercomDead = false;
      this.chamber.setIntercomDead(false);
      this.channelLabel = 'CH-A INTERCOM';
      if (autoClearMs > 0) {
        this.hotMicClearTimer = setTimeout(() => {
          this.hotMicActive = false;
          this.chamber.setHotMic(false);
        }, autoClearMs);
      }
    }
  }

  setAlert(mode, message, durationMs = 3500) {
    if (this.alertClearTimer) {
      clearTimeout(this.alertClearTimer);
      this.alertClearTimer = null;
    }
    this.alertMode = mode;
    this.alertMessage = message || '';
    this.chamber.setAlertState(mode, durationMs);
    if (durationMs > 0) {
      this.alertClearTimer = setTimeout(() => {
        this.alertMode = 'nominal';
        this.alertMessage = '';
      }, durationMs);
    }
  }

  triggerFalsePressAlert(message = 'BARRIER DROP // FALSE TRIGGER') {
    this.falseTriggers++;
    this.setAlert('barrier_drop', message, 3600);
    this.chamber.triggerStaticBurst(320, 0.72);
    this.chamber.triggerLightsFlicker(420);
  }

  _stepPlayback(dt) {
    if (!this.isPlaying) return;
    const stage = this.getCurrentStage();
    if (!stage) return;

    const currentStageId = stage.id;
    const prevTime = this.playheadTime;
    this.playheadTime += dt;

    // Trigger scheduled cues
    if (Array.isArray(stage.cues)) {
      for (const cue of stage.cues) {
        if (!this.triggeredCueIds.has(cue.id) && cue.time >= prevTime && cue.time <= this.playheadTime) {
          this.triggeredCueIds.add(cue.id);
          this._triggerCue(cue);
          if (this.getCurrentStage()?.id !== currentStageId) {
            return;
          }
        }
      }
    }

    // Handle validated hold zones configured for jumpTiming: 'at_end'
    if (Array.isArray(stage.holdZones)) {
      for (const hz of stage.holdZones) {
        if (
          this.validatedHoldZoneIds.has(hz.id) &&
          hz.action === 'jump_stage' &&
          hz.jumpTiming === 'at_end' &&
          hz.targetStageId &&
          this.playheadTime >= (hz.startTime || 0) + (hz.duration || 0)
        ) {
          this.jumpToStage(hz.targetStageId);
          return;
        }
      }
    }

    // End of stage timeout -> show end screen
    const timeout = stage.timeoutSeconds || 30;
    if (this.playheadTime >= timeout) {
      this.playheadTime = timeout;
      this.isPlaying = false;
      this._showEndScreen();
    }
  }

  _showEndScreen() {
    if (this.isComplete) return;
    this.isComplete = true;
    this.completeAtMs = performance.now();
    const stage = this.getCurrentStage();
    this.view.setEndVisible(true, {
      code: stage ? (stage.displayCode || stage.id).toUpperCase() : 'COMPLETE',
      falseTriggers: this.falseTriggers,
      lastLatencyMs: this.lastLatencyMs
    });
  }

  _startRenderLoop() {
    const tick = (now) => {
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;

      this._stepPlayback(dt);

      const audioMetrics = this.view.updateAudio(this.am, dt);
      this.chamber.update(dt, audioMetrics);
      this.chamber.render();

      const stage = this.getCurrentStage();
      const holdMs = this.button.isPressed ? this.button.getHoldDuration() : this.lastHoldDurationMs;

      this.view.updateTimecode(now);
      this.view.updateTelemetry({
        signalState: this.chamber.getSignalState(),
        trackerConnected: this.trackerConnected || this.tracker.manualOverride,
        trackerYaw: this.tracker.currentYaw,
        stageId: stage ? (stage.displayCode || stage.id) : 'STANDBY',
        stageName: stage ? (stage.displayName || stage.name) : 'Awaiting Initialization',
        stageElapsedSec: this.playheadTime,
        stageTimeoutSec: 0,
        buttonPressed: this.button.isPressed,
        holdDurationMs: holdMs,
        lastLatencyMs: this.lastLatencyMs,
        falseTriggers: this.falseTriggers,
        channelLabel: this.channelLabel,
        hotMic: this.hotMicActive,
        intercomDead: this.intercomDead,
        alertMode: this.alertMode,
        alertMessage: this.alertMessage
      });
    };
    this.rafId = requestAnimationFrame(tick);
  }

  /**
   * Lightweight DevTools-only helper (no visible debug UI in production).
   */
  _installDebugApi() {
    window.__STUDIO_DEBUG__ = {
      start: () => this.initializeAndStart(),
      stop: () => this.stopPlayback(),
      showEndScreen: () => {
        this.isInitialized = true;
        this.isPlaying = false;
        this.view.setInitVisible(false);
        this._showEndScreen();
      },
      dismissOverlay: () => {
        this.isInitialized = true;
        this.view.setInitVisible(false);
      },
      triggerStatic: (durationMs = 460, intensity = 0.9) => this.chamber.triggerStaticBurst(durationMs, intensity),
      holdStatic: (intensity = 0.9) => this.chamber.holdStatic(intensity),
      releaseStatic: () => this.chamber.releaseStatic(),
      setDegradation: (level = 0.18) => this.chamber.setDegradation(level),
      resetDegradation: () => this.chamber.resetDegradation(),
      moveAnomaly: (azimuth = 175, distance = 1.1, opts = {}) => this.chamber.queueAnomalyRelocation(azimuth, distance, opts),
      flickerLights: (durationMs = 600) => this.chamber.triggerLightsFlicker(durationMs),
      setHotMic: (active = true) => this.setHotMic(Boolean(active)),
      setIntercomDead: (dead = true) => {
        this.intercomDead = Boolean(dead);
        this.chamber.setIntercomDead(Boolean(dead));
      },
      setYaw: (deg = 0) => {
        this.tracker.setManualOverride(true);
        this.tracker.setYaw(deg, true);
        this.chamber.setYaw(deg, true);
      },
      clearYawOverride: () => {
        this.tracker.setManualOverride(false);
        this.tracker.setYaw(0, true);
        this.chamber.setYaw(0, this.trackerConnected);
      },
      pressButton: () => this.button.triggerPress(),
      releaseButton: () => this.button.triggerRelease(),
      falseTrigger: () => this.triggerFalsePressAlert('BARRIER DROP // FALSE TRIGGER'),
      clearAlert: () => {
        this.alertMode = 'nominal';
        this.alertMessage = '';
        this.chamber.setAlertState('nominal', 0);
      },
      spawnRipple: (azimuth = 0, elevation = 0, distance = 1.5, type = 'sine') =>
        this.chamber.spawnAcousticRipple({ azimuth, elevation, distance, type, duration: 1.5, gain: 0.85 }),
      simulateAudio: (level = 0.72) => this.view.setSimulatedAudio(level),
      stopSimulatedAudio: () => this.view.setSimulatedAudio(0),
      jumpStage: (stageIdOrIndex) => this.jumpToStage(stageIdOrIndex),
      loadScenario: (fileName) => this._loadScenario(fileName),
      getState: () => ({
        scenarioFile: this.scenarioFile,
        isInitialized: this.isInitialized,
        isPlaying: this.isPlaying,
        stageId: this.getCurrentStage()?.id || null,
        playheadTime: Number(this.playheadTime.toFixed(2)),
        yaw: this.tracker.currentYaw,
        buttonPressed: this.button.isPressed,
        falseTriggers: this.falseTriggers,
        failedHoldCount: this.failedHoldCount,
        missedToneCount: this.missedToneCount,
        signalState: this.chamber.getSignalState(),
        degradation: Number(this.chamber.getDegradation().toFixed(2)),
        cameraFps: this.chamber.getCameraFps(),
        anomaly: this.chamber.getAnomalyState(),
        isWebGLFallback: this.chamber.isFallback
      })
    };
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new SoundResponsePlayer();
});
