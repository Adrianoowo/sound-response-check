/**
 * editor.js — Visual Timeline & 360° Spatial Radar Authoring DAW
 * Part of "The Sound Response Check"
 * 
 * Provides complete authoring, spatial sequencing, real-time Web Audio binaural HRTF preview,
 * head-tracking yaw simulation, single-button reaction latency analysis, and scenario.json export.
 */

import { AudioManager } from '../shared/audio/AudioManager.js';
import { Synthesizer } from '../shared/audio/Synthesizer.js';
import { SingleButton } from '../shared/input/SingleButton.js';
import { TrackerClient } from '../shared/tracking/TrackerClient.js';
import QRCode from 'qrcode';

let _idCounter = 0;
export function generateUniqueId(prefix = 'cue') {
  _idCounter = (_idCounter + 1) % 10000;
  return `${prefix}_${Date.now()}_${_idCounter}_${Math.random().toString(36).substring(2, 6)}`;
}

export function validateScenario(scenario) {
  const errors = [];
  const warnings = [];

  if (!scenario || typeof scenario !== 'object') {
    return { valid: false, errors: ['Scenario must be a valid JSON object'], warnings };
  }

  if (!scenario.version || typeof scenario.version !== 'string') {
    errors.push('Missing or invalid "version" string property (e.g. "1.0")');
  }
  if (!scenario.title || typeof scenario.title !== 'string') {
    errors.push('Missing or invalid "title" string property');
  }

  if (!Array.isArray(scenario.stages) || scenario.stages.length === 0) {
    errors.push('Scenario must contain a non-empty "stages" array');
  } else {
    const stageIdSet = new Set();
    const cueIdSet = new Set();

    scenario.stages.forEach((stage, sIdx) => {
      const sName = stage.name || `Stage ${sIdx + 1}`;
      if (!stage.id || typeof stage.id !== 'string') {
        errors.push(`[${sName}]: Missing or invalid "id"`);
      } else if (stageIdSet.has(stage.id)) {
        errors.push(`[${sName}]: Duplicate stage ID "${stage.id}"`);
      } else {
        stageIdSet.add(stage.id);
      }

      if (typeof stage.timeoutSeconds !== 'number' || stage.timeoutSeconds <= 0) {
        errors.push(`[${sName}]: timeoutSeconds must be a positive number`);
      }

      if (stage.expectedResponseWindow) {
        const { minLatencyMs, maxLatencyMs, enabled } = stage.expectedResponseWindow;
        if (enabled !== false && typeof minLatencyMs === 'number' && typeof maxLatencyMs === 'number') {
          if (minLatencyMs >= maxLatencyMs) {
            warnings.push(`[${sName}]: minLatencyMs (${minLatencyMs}) should be less than maxLatencyMs (${maxLatencyMs})`);
          }
        }
      }

      if (!Array.isArray(stage.cues)) {
        errors.push(`[${sName}]: "cues" must be an array`);
      } else {
        stage.cues.forEach((cue, cIdx) => {
          const cName = cue.name || cue.id || `Cue ${cIdx + 1}`;
          if (!cue.id) {
            errors.push(`[${sName} -> ${cName}]: Missing cue "id"`);
          } else if (cueIdSet.has(cue.id)) {
            warnings.push(`[${sName} -> ${cName}]: Duplicate cue ID "${cue.id}"`);
          } else {
            cueIdSet.add(cue.id);
          }

          if (typeof cue.time !== 'number' || cue.time < 0) {
            errors.push(`[${sName} -> ${cName}]: time must be a non-negative number`);
          }

          if (typeof cue.duration !== 'number' || cue.duration <= 0) {
            errors.push(`[${sName} -> ${cName}]: duration must be a positive number`);
          }

          const validTypes = ['sine', 'shepard', 'subbass', 'noise', 'sample', 'voice', 'trigger'];
          if (!cue.type || !validTypes.includes(cue.type)) {
            errors.push(`[${sName} -> ${cName}]: Unknown cue type "${cue.type}". Allowed: ${validTypes.join(', ')}`);
          }

          if (cue.type === 'trigger' && cue.targetStageId) {
            if (!scenario.stages.some(s => s.id === cue.targetStageId)) {
              warnings.push(`[${sName} -> ${cName}]: targetStageId "${cue.targetStageId}" not found in scenario`);
            }
          }

          if (typeof cue.azimuth === 'number') {
            if (cue.azimuth < -180 || cue.azimuth > 180) {
              warnings.push(`[${sName} -> ${cName}]: Azimuth ${cue.azimuth}° outside polar range [-180, 180]`);
            }
          }
        });
      }

      if (stage.triggerZones && Array.isArray(stage.triggerZones)) {
        stage.triggerZones.forEach((zone, zIdx) => {
          const zName = zone.name || zone.id || `Trigger Zone ${zIdx + 1}`;
          if (typeof zone.startTime !== 'number' || zone.startTime < 0) {
            errors.push(`[${sName} -> ${zName}]: startTime must be a non-negative number`);
          }
          if (typeof zone.duration !== 'number' || zone.duration <= 0) {
            errors.push(`[${sName} -> ${zName}]: duration must be a positive number`);
          }
          if (zone.action === 'jump_stage' && zone.targetStageId) {
            if (!scenario.stages.some(s => s.id === zone.targetStageId)) {
              warnings.push(`[${sName} -> ${zName}]: targetStageId "${zone.targetStageId}" not found in scenario`);
            }
          }
        });
      }

      if (stage.holdZones && Array.isArray(stage.holdZones)) {
        stage.holdZones.forEach((zone, hIdx) => {
          const zName = zone.name || zone.id || `Hold Zone ${hIdx + 1}`;
          if (typeof zone.startTime !== 'number' || zone.startTime < 0) {
            errors.push(`[${sName} -> ${zName}]: startTime must be a non-negative number`);
          }
          if (typeof zone.duration !== 'number' || zone.duration <= 0) {
            errors.push(`[${sName} -> ${zName}]: duration must be a positive number`);
          }
          if (typeof zone.minHoldTime === 'number' && zone.minHoldTime < 0) {
            warnings.push(`[${sName} -> ${zName}]: minHoldTime should be non-negative`);
          }
          if (zone.action === 'jump_stage' && zone.targetStageId) {
            if (!scenario.stages.some(s => s.id === zone.targetStageId)) {
              warnings.push(`[${sName} -> ${zName}]: targetStageId "${zone.targetStageId}" not found in scenario`);
            }
          }
        });
      }
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}

class SpatialScenarioEditor {
  constructor() {
    // Core Engine Instances
    this.am = new AudioManager();
    this.synth = new Synthesizer(this.am);
    this.button = new SingleButton({ autoAttach: true });
    this.tracker = new TrackerClient({ autoConnect: false });

    // Active Scenario State: Initialize synchronously with full 5-stage default template
    this.scenario = this.getPresetScenario('full_5_stages');
    this.currentStageIndex = 0;
    this.selectedCueId = null;
    this.selectedTriggerZoneId = null;
    this.selectedHoldZoneId = null;
    this.selectedZoneType = null; // 'expected' | 'custom' | 'hold' | null
    this.viewMode = localStorage.getItem('sound_response_editor_view_mode') || 'simple';
    this.isReady = false;

    // Undo / Redo History State
    this.undoStack = [];
    this.redoStack = [];
    this.maxHistory = 50;
    this._activeInputSnapshot = null;
    this._isUndoingRedoing = false;
    this.lastActionLabel = null;
    this.qualifiedHoldCount = 0;

    // Active Hold State
    this.activeHoldSoundVoice = null;
    this.activeHoldCompletionTimer = null;
    this.currentActiveHoldZone = null;
    this.activeHoldSuccess = false;

    // Transport & Playback State
    this.isPlaying = false;
    this.playheadTime = 0.0; // Current time in seconds
    this.lastFrameTime = 0;
    this.playbackLoop = false;
    this.zoomPxPerSec = 60; // Timeline scale (px per second)
    this.activeCueVoices = new Map(); // cueId -> active sound voice
    this.triggeredCuesInPlayback = new Set(); // Cues already triggered during current pass
    this.rafId = null; // Active requestAnimationFrame handle
    this.selectedAnchorCue = null; // Associated anchor cue for response zone

    // Radar Interaction State
    this.radarDraggingCue = null;
    this.radarHoverCue = null;

    // DOM Elements Cache
    this.dom = {};

    this.isReady = false;
    this._initialScenarioLoaded = false;

    // Initializer Promise
    this.readyPromise = this.init();
  }

  async init() {
    this.cacheDom();
    this.bindEvents();
    this.setViewMode(this.viewMode, false);
    this.initVisualizers();
    this.renderAll();
    await this.loadInitialScenario();
    this.renderAll();
    this.initTrackerQrPopup();
    this.isReady = true;
    return this;
  }

  cacheDom() {
    this.dom = {
      // Header
      scenarioTitle: document.getElementById('scenarioTitleInput'),
      scenarioVersion: document.getElementById('scenarioVersionInput'),
      audioStatusBadge: document.getElementById('audioStatusBadge'),
      audioStatusText: document.getElementById('audioStatusText'),
      trackerStatusBadge: document.getElementById('trackerStatusBadge'),
      trackerStatusText: document.getElementById('trackerStatusText'),
      btnOpenTrackerQr: document.getElementById('btnOpenTrackerQr'),
      trackerQrModal: document.getElementById('trackerQrModal'),
      btnCloseTrackerQrModal: document.getElementById('btnCloseTrackerQrModal'),
      btnDoneTrackerQrModal: document.getElementById('btnDoneTrackerQrModal'),
      btnCopyTrackerQrUrl: document.getElementById('btnCopyTrackerQrUrl'),
      chkHideTrackerQrStartup: document.getElementById('chkHideTrackerQrStartup'),
      trackerQrCanvas: document.getElementById('trackerQrCanvas'),
      trackerQrUrl: document.getElementById('trackerQrUrl'),
      btnUndo: document.getElementById('btnUndo'),
      btnRedo: document.getElementById('btnRedo'),
      btnNewScenario: document.getElementById('btnNewScenario'),
      btnTemplates: document.getElementById('btnTemplates'),
      presetsDropdown: document.getElementById('presetsDropdown'),
      btnImportJson: document.getElementById('btnImportJson'),
      jsonFileInput: document.getElementById('jsonFileInput'),
      btnExportJson: document.getElementById('btnExportJson'),
      btnViewJson: document.getElementById('btnViewJson'),
      masterVolumeSlider: document.getElementById('masterVolumeSlider'),
      masterVolumeVal: document.getElementById('masterVolumeVal'),

      // Stages Panel
      stagesList: document.getElementById('stagesList'),
      btnAddStage: document.getElementById('btnAddStage'),
      lblActiveStageId: document.getElementById('lblActiveStageId'),
      stageIdInput: document.getElementById('stageIdInput'),
      stageNameInput: document.getElementById('stageNameInput'),
      stageVoiceInput: document.getElementById('stageVoiceInput'),
      btnPreviewVoice: document.getElementById('btnPreviewVoice'),
      stageInstructionTextInput: document.getElementById('stageInstructionTextInput'),
      stageTimeoutInput: document.getElementById('stageTimeoutInput'),
      stageRequireResponseInput: document.getElementById('stageRequireResponseInput'),
      stageResponseZoneEnabledInput: document.getElementById('stageResponseZoneEnabledInput'),
      btnStageToggleResponseZone: document.getElementById('btnStageToggleResponseZone'),
      btnStageDisableResponseZone: document.getElementById('btnStageDisableResponseZone'),
      btnStageEnableResponseZone: document.getElementById('btnStageEnableResponseZone'),
      btnStageInspectResponseZone: document.getElementById('btnStageInspectResponseZone'),
      stageMinLatencyInput: document.getElementById('stageMinLatencyInput'),
      stageMaxLatencyInput: document.getElementById('stageMaxLatencyInput'),
      btnDuplicateStage: document.getElementById('btnDuplicateStage'),
      btnDeleteStage: document.getElementById('btnDeleteStage'),

      // Transport & Timeline
      btnPlayPause: document.getElementById('btnPlayPause'),
      playIcon: document.getElementById('playIcon'),
      playText: document.getElementById('playText'),
      btnStop: document.getElementById('btnStop'),
      btnLoop: document.getElementById('btnLoop'),
      currentTimecode: document.getElementById('currentTimecode'),
      totalTimecode: document.getElementById('totalTimecode'),
      btnZoomIn: document.getElementById('btnZoomIn'),
      btnZoomOut: document.getElementById('btnZoomOut'),
      zoomReadout: document.getElementById('zoomReadout'),
      btnAuditionStage: document.getElementById('btnAuditionStage'),
      timelineScrollContainer: document.getElementById('timelineScrollContainer'),
      timelineCanvasWrapper: document.getElementById('timelineCanvasWrapper'),
      timelineRuler: document.getElementById('timelineRuler'),
      timelinePlayhead: document.getElementById('timelinePlayhead'),
      timelineTracks: document.getElementById('timelineTracks'),
      cueSelectionSummary: document.getElementById('cueSelectionSummary'),

      // 360° Polar Radar
      lblSpatialPanelTitle: document.getElementById('lblSpatialPanelTitle'),
      radarCanvas: document.getElementById('radarCanvas'),
      lblRadarCoords: document.getElementById('lblRadarCoords'),
      headYawSlider: document.getElementById('headYawSlider'),
      lblHeadYaw: document.getElementById('lblHeadYaw'),

      // Cue Inspector
      noCueSelectedNotice: document.getElementById('noCueSelectedNotice'),
      cueInspectorForm: document.getElementById('cueInspectorForm'),
      lblCueTypeBadge: document.getElementById('lblCueTypeBadge'),
      cueNameInput: document.getElementById('cueNameInput'),
      cueTypeSelect: document.getElementById('cueTypeSelect'),

      sineParamsGroup: document.getElementById('sineParamsGroup'),
      sineFreqSlider: document.getElementById('sineFreqSlider'),
      lblSineFreq: document.getElementById('lblSineFreq'),

      shepardParamsGroup: document.getElementById('shepardParamsGroup'),
      shepardDirectionSelect: document.getElementById('shepardDirectionSelect'),
      shepardBaseFreqInput: document.getElementById('shepardBaseFreqInput'),
      shepardRateSlider: document.getElementById('shepardRateSlider'),
      lblShepardRate: document.getElementById('lblShepardRate'),

      subbassParamsGroup: document.getElementById('subbassParamsGroup'),
      subbassFreqInput: document.getElementById('subbassFreqInput'),
      subbassPulseInput: document.getElementById('subbassPulseInput'),

      noiseParamsGroup: document.getElementById('noiseParamsGroup'),
      noiseFilterSelect: document.getElementById('noiseFilterSelect'),
      noiseCenterFreqInput: document.getElementById('noiseCenterFreqInput'),

      sampleParamsGroup: document.getElementById('sampleParamsGroup'),
      sampleFileInput: document.getElementById('sampleFileInput'),

      cueTimeInput: document.getElementById('cueTimeInput'),
      cueDurationInput: document.getElementById('cueDurationInput'),
      cueAzimuthSlider: document.getElementById('cueAzimuthSlider'),
      lblAzimuthVal: document.getElementById('lblAzimuthVal'),
      cueElevationInput: document.getElementById('cueElevationInput'),
      cueDistanceInput: document.getElementById('cueDistanceInput'),
      cueGainSlider: document.getElementById('cueGainSlider'),
      lblCueGain: document.getElementById('lblCueGain'),
      cueExpectResponseCheckbox: document.getElementById('cueExpectResponseCheckbox'),

      btnAuditionCue: document.getElementById('btnAuditionCue'),
      btnDuplicateCue: document.getElementById('btnDuplicateCue'),
      btnDeleteCue: document.getElementById('btnDeleteCue'),

      // Bottom Dock & Reaction Console
      bottomDock: document.getElementById('bottomDock'),
      btnToggleCockpitDock: document.getElementById('btnToggleCockpitDock'),
      btnHardwareSimulator: document.getElementById('btnHardwareSimulator'),
      reactionMetricVal: document.getElementById('reactionMetricVal'),
      reactionDetailVal: document.getElementById('reactionDetailVal'),
      lblPressCount: document.getElementById('lblPressCount'),
      lblHoldCount: document.getElementById('lblHoldCount'),
      lblHoldDuration: document.getElementById('lblHoldDuration'),
      lblResponseStatus: document.getElementById('lblResponseStatus'),
      lblSpectatorStage: document.getElementById('lblSpectatorStage'),
      spectatorCanvas: document.getElementById('spectatorCanvas'),

      // View Mode & Direction Controls
      viewModeToggle: document.getElementById('viewModeToggle'),
      btnModeSimple: document.getElementById('btnModeSimple'),
      btnModeAdvanced: document.getElementById('btnModeAdvanced'),
      simpleSpatialControls: document.getElementById('simpleSpatialControls'),
      lblSimpleAzimuth: document.getElementById('lblSimpleAzimuth'),
      btnAddTriggerZone: document.getElementById('btnAddTriggerZone'),

      // Trigger Cue Parameters
      triggerParamsGroup: document.getElementById('triggerParamsGroup'),
      triggerTargetStageSelect: document.getElementById('triggerTargetStageSelect'),
      triggerConditionSelect: document.getElementById('triggerConditionSelect'),
      triggerActionInput: document.getElementById('triggerActionInput'),

      // Custom Trigger Zone Form Controls
      triggerZoneInspectorForm: document.getElementById('triggerZoneInspectorForm'),
      zoneNameInput: document.getElementById('zoneNameInput'),
      zoneActionSelect: document.getElementById('zoneActionSelect'),
      zoneStartTimeInput: document.getElementById('zoneStartTimeInput'),
      zoneDurationInput: document.getElementById('zoneDurationInput'),
      zoneTargetStageRow: document.getElementById('zoneTargetStageRow'),
      zoneTargetStageSelect: document.getElementById('zoneTargetStageSelect'),
      zonePromptInput: document.getElementById('zonePromptInput'),
      btnAuditionTriggerZone: document.getElementById('btnAuditionTriggerZone'),
      btnDeleteTriggerZone: document.getElementById('btnDeleteTriggerZone'),

      // Custom Hold Zone Form Controls
      btnAddHoldZone: document.getElementById('btnAddHoldZone'),
      holdZoneInspectorForm: document.getElementById('holdZoneInspectorForm'),
      lblHoldZoneTypeBadge: document.getElementById('lblHoldZoneTypeBadge'),
      holdZoneNameInput: document.getElementById('holdZoneNameInput'),
      holdZoneMinHoldInput: document.getElementById('holdZoneMinHoldInput'),
      lblHoldZoneMinHoldMs: document.getElementById('lblHoldZoneMinHoldMs'),
      holdZoneStartTimeInput: document.getElementById('holdZoneStartTimeInput'),
      holdZoneDurationInput: document.getElementById('holdZoneDurationInput'),
      holdZoneActionSelect: document.getElementById('holdZoneActionSelect'),
      holdZoneTargetStageRow: document.getElementById('holdZoneTargetStageRow'),
      holdZoneTargetStageSelect: document.getElementById('holdZoneTargetStageSelect'),
      holdZonePromptInput: document.getElementById('holdZonePromptInput'),
      holdSoundTypeSelect: document.getElementById('holdSoundTypeSelect'),
      holdSoundFreqRow: document.getElementById('holdSoundFreqRow'),
      holdSoundFreqInput: document.getElementById('holdSoundFreqInput'),
      holdSoundFileRow: document.getElementById('holdSoundFileRow'),
      holdSoundFileInput: document.getElementById('holdSoundFileInput'),
      holdSoundGainSlider: document.getElementById('holdSoundGainSlider'),
      holdSoundGainVal: document.getElementById('holdSoundGainVal'),
      holdCompleteSoundSelect: document.getElementById('holdCompleteSoundSelect'),
      btnAuditionHoldZone: document.getElementById('btnAuditionHoldZone'),
      btnDeleteHoldZone: document.getElementById('btnDeleteHoldZone'),

      // Expected Response Zone Form Controls
      btnAddResponseZone: document.getElementById('btnAddResponseZone'),
      responseZoneInspectorForm: document.getElementById('responseZoneInspectorForm'),
      lblResponseBadge: document.getElementById('lblResponseBadge'),
      respZoneEnabledCheckbox: document.getElementById('respZoneEnabledCheckbox'),
      respZoneDisabledNotice: document.getElementById('respZoneDisabledNotice'),
      respZoneStageName: document.getElementById('respZoneStageName'),
      respZoneMinLatencyInput: document.getElementById('respZoneMinLatencyInput'),
      respZoneMaxLatencyInput: document.getElementById('respZoneMaxLatencyInput'),
      respZoneToleranceSlider: document.getElementById('respZoneToleranceSlider'),
      lblRespZoneTolerance: document.getElementById('lblRespZoneTolerance'),
      respZoneRequireCheckbox: document.getElementById('respZoneRequireCheckbox'),
      respZoneAnchorCueInput: document.getElementById('respZoneAnchorCueInput'),
      btnAuditionResponseZone: document.getElementById('btnAuditionResponseZone'),
      btnToggleResponseZone: document.getElementById('btnToggleResponseZone'),
      btnDisableResponseZone: document.getElementById('btnDisableResponseZone'),
      btnEnableResponseZone: document.getElementById('btnEnableResponseZone'),
      btnRemoveResponseZone: document.getElementById('btnRemoveResponseZone'),
      btnDeleteResponseZone: document.getElementById('btnDeleteResponseZone'),

      // Modal & Toast
      jsonModal: document.getElementById('jsonModal'),
      btnCloseJsonModal: document.getElementById('btnCloseJsonModal'),
      jsonPreviewArea: document.getElementById('jsonPreviewArea'),
      lblJsonValidStatus: document.getElementById('lblJsonValidStatus'),
      btnApplyJsonModal: document.getElementById('btnApplyJsonModal'),
      btnCopyJsonModal: document.getElementById('btnCopyJsonModal'),
      btnDownloadJsonModal: document.getElementById('btnDownloadJsonModal'),
      toastNotification: document.getElementById('toastNotification')
    };
  }

  // ===================================================================
  // Initial Scenario Loading
  // ===================================================================

  async loadInitialScenario() {
    if (this._initialScenarioLoaded) return;

    // Try to load cached scenario from localStorage
    const saved = localStorage.getItem('sound_response_scenario_draft');
    if (saved) {
      try {
        if (this._initialScenarioLoaded) return;
        const parsed = JSON.parse(saved);
        if (parsed && parsed.stages && Array.isArray(parsed.stages)) {
          this.scenario = parsed;
          this._initialScenarioLoaded = true;
          this.showToast('Loaded active draft from local storage.');
          return;
        } else {
          localStorage.removeItem('sound_response_scenario_draft');
        }
      } catch (e) {
        console.warn('Failed to parse cached scenario:', e);
        try { localStorage.removeItem('sound_response_scenario_draft'); } catch (err) {}
      }
    }

    // Otherwise fetch public/scenario.json
    try {
      const resp = await fetch('../../public/scenario.json');
      if (resp.ok) {
        const data = await resp.json();
        if (this._initialScenarioLoaded) return;
        this.scenario = data;
        this._initialScenarioLoaded = true;
        return;
      }
    } catch (e) {
      // Fallback if running from file:// or server root
    }

    try {
      const resp = await fetch('/scenario.json');
      if (resp.ok) {
        const data = await resp.json();
        if (this._initialScenarioLoaded) return;
        this.scenario = data;
        this._initialScenarioLoaded = true;
        return;
      }
    } catch (e) {}

    // Fallback default template
    if (!this._initialScenarioLoaded) {
      this.scenario = this.getPresetScenario('full_5_stages');
      this._initialScenarioLoaded = true;
    }
  }

  saveDraft() {
    if (!this.scenario) return;
    try {
      localStorage.setItem('sound_response_scenario_draft', JSON.stringify(this.scenario));
    } catch (e) {
      console.warn('Could not save draft to localStorage:', e);
    }
  }

  // ===================================================================
  // Undo / Redo History Architecture
  // ===================================================================

  _createSnapshot(actionLabel = 'Action') {
    return {
      scenario: JSON.parse(JSON.stringify(this.scenario)),
      currentStageIndex: this.currentStageIndex,
      selectedCueId: this.selectedCueId,
      selectedTriggerZoneId: this.selectedTriggerZoneId,
      selectedHoldZoneId: this.selectedHoldZoneId,
      selectedZoneType: this.selectedZoneType,
      selectedAnchorCue: this.selectedAnchorCue,
      actionLabel
    };
  }

  recordChange(actionLabel = 'Action') {
    if (this._isUndoingRedoing || !this.scenario) return;
    this._initialScenarioLoaded = true;
    this._commitInputSnapshot();
    const snapshot = this._createSnapshot(actionLabel);
    this._pushSnapshotToUndo(snapshot);
  }

  _pushSnapshotToUndo(snapshot) {
    if (this._isUndoingRedoing || !snapshot) return;
    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.updateUndoRedoUI();
  }

  _commitInputSnapshot() {
    if (!this._activeInputSnapshot || this._isUndoingRedoing) return;
    const currentJson = JSON.stringify(this.scenario);
    const prevJson = JSON.stringify(this._activeInputSnapshot.scenario);
    if (currentJson !== prevJson) {
      this._pushSnapshotToUndo(this._activeInputSnapshot);
    }
    this._activeInputSnapshot = null;
  }

  undo() {
    this._commitInputSnapshot();
    if (this.undoStack.length === 0) return false;

    const currentSnapshot = this._createSnapshot(this.lastActionLabel || 'State');
    this.redoStack.push(currentSnapshot);
    if (this.redoStack.length > this.maxHistory) {
      this.redoStack.shift();
    }

    const previousSnapshot = this.undoStack.pop();
    this.lastActionLabel = previousSnapshot.actionLabel;
    this._applySnapshot(previousSnapshot);
    this.showToast(`Undone: ${previousSnapshot.actionLabel || 'Action'}`);
    return true;
  }

  redo() {
    this._commitInputSnapshot();
    if (this.redoStack.length === 0) return false;

    const currentSnapshot = this._createSnapshot(this.lastActionLabel || 'State');
    this.undoStack.push(currentSnapshot);
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack.shift();
    }

    const nextSnapshot = this.redoStack.pop();
    this.lastActionLabel = nextSnapshot.actionLabel;
    this._applySnapshot(nextSnapshot);
    this.showToast(`Redone: ${nextSnapshot.actionLabel || 'Action'}`);
    return true;
  }

  canUndo() {
    if (this.undoStack.length > 0) return true;
    if (this._activeInputSnapshot && !this._isUndoingRedoing && this.scenario) {
      try {
        return JSON.stringify(this.scenario) !== JSON.stringify(this._activeInputSnapshot.scenario);
      } catch (e) {}
    }
    return false;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  getUndoHistory() {
    return this.undoStack.map(s => s.actionLabel);
  }

  getRedoHistory() {
    return this.redoStack.map(s => s.actionLabel);
  }

  clearHistory() {
    this.undoStack = [];
    this.redoStack = [];
    this._activeInputSnapshot = null;
    this.updateUndoRedoUI();
  }

  updateUndoRedoUI() {
    if (this.dom.btnUndo) {
      this.dom.btnUndo.disabled = !this.canUndo();
      const nextUndo = this.undoStack[this.undoStack.length - 1];
      this.dom.btnUndo.title = nextUndo
        ? `Undo: ${nextUndo.actionLabel || 'Action'} (Ctrl+Z / Cmd+Z)`
        : 'Undo (Ctrl+Z / Cmd+Z)';
    }
    if (this.dom.btnRedo) {
      this.dom.btnRedo.disabled = !this.canRedo();
      const nextRedo = this.redoStack[this.redoStack.length - 1];
      this.dom.btnRedo.title = nextRedo
        ? `Redo: ${nextRedo.actionLabel || 'Action'} (Ctrl+Y / Cmd+Shift+Z)`
        : 'Redo (Ctrl+Y / Cmd+Shift+Z)';
    }
  }

  _applySnapshot(snapshot) {
    this._isUndoingRedoing = true;
    try {
      if (this.synth) {
        this.synth.stopAll();
      }
      if (this.activeCueVoices) {
        this.activeCueVoices.clear();
      }
      if (this.button) {
        this.button.clearActiveCue();
      }
      if (this.activeHoldCompletionTimer) {
        clearTimeout(this.activeHoldCompletionTimer);
        this.activeHoldCompletionTimer = null;
      }
      if (this.activeHoldSoundVoice) {
        try { this.activeHoldSoundVoice.stop(); } catch (e) {}
        this.activeHoldSoundVoice = null;
      }
      this.currentActiveHoldZone = null;
      this.activeHoldSuccess = false;

      this._initialScenarioLoaded = true;
      this.scenario = JSON.parse(JSON.stringify(snapshot.scenario));
      this.currentStageIndex = Math.min(
        snapshot.currentStageIndex ?? 0,
        Math.max(0, (this.scenario.stages ? this.scenario.stages.length - 1 : 0))
      );

      const stage = this.getCurrentStage();
      this.selectedCueId = (snapshot.selectedCueId && stage && stage.cues && stage.cues.some(c => c.id === snapshot.selectedCueId)) ? snapshot.selectedCueId : null;
      this.selectedTriggerZoneId = (snapshot.selectedTriggerZoneId && stage && stage.triggerZones && stage.triggerZones.some(z => z.id === snapshot.selectedTriggerZoneId)) ? snapshot.selectedTriggerZoneId : null;
      this.selectedHoldZoneId = (snapshot.selectedHoldZoneId && stage && stage.holdZones && stage.holdZones.some(z => z.id === snapshot.selectedHoldZoneId)) ? snapshot.selectedHoldZoneId : null;
      this.selectedZoneType = snapshot.selectedZoneType ?? null;
      this.selectedAnchorCue = snapshot.selectedAnchorCue ?? null;

      this.saveDraft();
      this.renderAll();

      if (this.triggeredCuesInPlayback) {
        this.triggeredCuesInPlayback.clear();
        if (stage && stage.cues) {
          for (const cue of stage.cues) {
            if (cue.time < this.playheadTime) {
              this.triggeredCuesInPlayback.add(cue.id);
            }
          }
        }
      }

      if (this.selectedCueId) {
        this.selectCue(this.selectedCueId);
      } else if (this.selectedTriggerZoneId) {
        this.selectTriggerZone(this.selectedTriggerZoneId);
      } else if (this.selectedHoldZoneId) {
        this.selectHoldZone(this.selectedHoldZoneId);
      } else if (this.selectedZoneType === 'expected' || this.selectedZoneType === 'response') {
        const stage = this.getCurrentStage();
        if (stage) {
          this.selectExpectedResponseZone(this.selectedAnchorCue);
        } else {
          this.deselectAll();
        }
      } else {
        this.deselectAll();
      }

      this.updateUndoRedoUI();
    } finally {
      this._isUndoingRedoing = false;
    }
  }

  // ===================================================================
  // View Mode & Stage Trigger Routing
  // ===================================================================

  setViewMode(mode = 'simple', showNotification = true) {
    if (mode !== 'simple' && mode !== 'advanced') mode = 'simple';
    this.viewMode = mode;
    try {
      localStorage.setItem('sound_response_editor_view_mode', mode);
    } catch (e) {}

    document.body.classList.remove('view-simple', 'view-advanced');
    document.body.classList.add(`view-${mode}`);

    if (this.dom.btnModeSimple && this.dom.btnModeAdvanced) {
      this.dom.btnModeSimple.classList.toggle('active', mode === 'simple');
      this.dom.btnModeAdvanced.classList.toggle('active', mode === 'advanced');
    }

    if (this.dom.lblSpatialPanelTitle) {
      this.dom.lblSpatialPanelTitle.textContent = mode === 'simple' ? 'SPATIAL DIRECTION' : '360° SPATIAL RADAR';
    }

    if (this.dom.radarCanvas) {
      this.drawRadar();
    }
    this.renderTimeline();

    if (showNotification) {
      this.showToast(mode === 'simple' ? 'Switched to Simple View Mode' : 'Switched to Advanced Cockpit DAW');
    }
  }

  getNextStageId() {
    if (!this.scenario || !this.scenario.stages || this.scenario.stages.length === 0) return '';
    const nextIdx = (this.currentStageIndex + 1) % this.scenario.stages.length;
    return this.scenario.stages[nextIdx].id;
  }

  jumpToStage(stageId) {
    if (!this.scenario || !this.scenario.stages) return;
    const targetIdx = this.scenario.stages.findIndex(s => s.id === stageId);
    if (targetIdx === -1) {
      console.warn(`Target stage "${stageId}" not found for jump.`);
      return;
    }

    const wasPlaying = this.isPlaying;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.synth.stopAll();
    this.activeCueVoices.clear();
    this.button.clearActiveCue();

    this.currentStageIndex = targetIdx;
    this.playheadTime = 0.0;
    this.triggeredCuesInPlayback.clear();
    this.selectedCueId = null;
    this.selectedTriggerZoneId = null;
    this.selectedZoneType = null;
    this.selectedAnchorCue = null;

    this.renderStagesList();
    this.renderTimeline();
    this.drawRadar();
    this.updateCueInspector();
    this.updatePlayheadPosition();
    this.updateTimecodeDisplay();

    const targetStage = this.scenario.stages[targetIdx];
    this.showToast(`⚡ JUMP TO STAGE: ${targetStage.name || targetStage.id}`);

    if (wasPlaying) {
      this.isPlaying = true;
      this.lastFrameTime = performance.now();
      this.rafId = requestAnimationFrame(this.playbackLoopStep.bind(this));
    }
  }

  // ===================================================================
  // Event Bindings
  // ===================================================================

  bindEvents() {
    // Undo / Redo Actions
    if (this.dom.btnUndo) {
      this.dom.btnUndo.addEventListener('click', () => {
        this.undo();
      });
    }
    if (this.dom.btnRedo) {
      this.dom.btnRedo.addEventListener('click', () => {
        this.redo();
      });
    }

    // Global capturing listener to record snapshot before live input or dropdown edits
    document.addEventListener('input', (e) => {
      const tag = e.target && e.target.tagName;
      if ((tag === 'INPUT' || tag === 'TEXTAREA') && !this._activeInputSnapshot && !this._isUndoingRedoing) {
        this._activeInputSnapshot = this._createSnapshot('Edit ' + (e.target.title || e.target.placeholder || e.target.id || 'Field'));
      }
    }, true);

    document.addEventListener('change', (e) => {
      if (this._isUndoingRedoing) return;
      if (!this._activeInputSnapshot) {
        const desc = e.target ? (e.target.title || e.target.placeholder || e.target.id || e.target.tagName || 'Field') : 'Field';
        this._activeInputSnapshot = this._createSnapshot('Change ' + desc);
      }
      setTimeout(() => this._commitInputSnapshot(), 0);
    }, true);

    document.addEventListener('change', () => {
      if (this._isUndoingRedoing) return;
      this._commitInputSnapshot();
    }, false);

    document.addEventListener('focusout', () => {
      setTimeout(() => this._commitInputSnapshot(), 0);
    }, true);

    // View Mode Toggle
    if (this.dom.btnModeSimple) {
      this.dom.btnModeSimple.addEventListener('click', () => {
        this.setViewMode('simple');
      });
    }
    if (this.dom.btnModeAdvanced) {
      this.dom.btnModeAdvanced.addEventListener('click', () => {
        this.setViewMode('advanced');
      });
    }

    // Cockpit Dock Collapse Toggle
    if (this.dom.btnToggleCockpitDock && this.dom.bottomDock) {
      this.dom.btnToggleCockpitDock.addEventListener('click', () => {
        this.dom.bottomDock.classList.toggle('dock-expanded');
        const isExp = this.dom.bottomDock.classList.contains('dock-expanded');
        const icon = this.dom.btnToggleCockpitDock.querySelector('.dock-toggle-icon');
        if (icon) icon.textContent = isExp ? '▼' : '▲';
      });
    }

    // Add Custom Trigger Zone Button
    if (this.dom.btnAddTriggerZone) {
      this.dom.btnAddTriggerZone.addEventListener('click', () => {
        this.addTriggerZoneToCurrentStage();
      });
    }

    // Add Custom Hold Zone Button
    if (this.dom.btnAddHoldZone) {
      this.dom.btnAddHoldZone.addEventListener('click', () => {
        this.addHoldZoneToCurrentStage();
      });
    }

    // Simple Spatial Direction Buttons
    document.querySelectorAll('.btn-simple-dir').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const az = parseInt(e.currentTarget.dataset.az);
        const cue = this.getSelectedCue();
        if (cue) {
          this.recordChange('Set Spatial Direction');
          cue.azimuth = az;
          this.dom.cueAzimuthSlider.value = az;
          this.dom.lblAzimuthVal.textContent = `${az}°`;
          this.updateSimpleDirectionHighlight(az);
          this.drawRadar();
          this.renderTimeline();
          this.saveDraft();
        }
      });
    });

    // Scenario Meta
    this.dom.scenarioTitle.addEventListener('input', (e) => {
      this.scenario.title = e.target.value;
      this.saveDraft();
    });
    this.dom.scenarioVersion.addEventListener('input', (e) => {
      this.scenario.version = e.target.value;
      this.saveDraft();
    });

    // Master Volume
    this.dom.masterVolumeSlider.addEventListener('input', (e) => {
      const vol = parseFloat(e.target.value);
      this.am.setMasterVolume(vol);
      this.dom.masterVolumeVal.textContent = `${Math.round(vol * 100)}%`;
      this.scenario.defaultMasterVolume = vol;
      this.saveDraft();
    });

    // Presets Dropdown
    this.dom.btnTemplates.addEventListener('click', (e) => {
      e.stopPropagation();
      this.dom.presetsDropdown.classList.toggle('hidden');
    });
    document.addEventListener('click', () => {
      this.dom.presetsDropdown.classList.add('hidden');
    });
    this.dom.presetsDropdown.addEventListener('click', (e) => {
      const presetKey = e.target.dataset.preset;
      if (presetKey) {
        this.loadPreset(presetKey);
        this.dom.presetsDropdown.classList.add('hidden');
      }
    });

    // New Scenario
    this.dom.btnNewScenario.addEventListener('click', () => {
      if (confirm('Create new empty scenario? Any unsaved edits will be cleared.')) {
        this.loadPreset('empty');
      }
    });

    // Import / Export JSON
    this.dom.btnImportJson.addEventListener('click', () => {
      this.dom.jsonFileInput.click();
    });
    this.dom.jsonFileInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (evt) => {
        try {
          const parsed = JSON.parse(evt.target.result);
          const validation = validateScenario(parsed);
          if (!validation.valid) {
            alert('Cannot import invalid scenario.json:\n• ' + validation.errors.join('\n• '));
            return;
          }
          this._initialScenarioLoaded = true;
          this.recordChange('Import JSON');
          this.scenario = parsed;
          this.currentStageIndex = 0;
          this.selectedCueId = null;
          this.saveDraft();
          this.renderAll();
          if (validation.warnings.length > 0) {
            this.showToast(`Imported with ${validation.warnings.length} warning(s).`);
          } else {
            this.showToast('Scenario imported successfully.');
          }
        } catch (err) {
          alert('Error parsing JSON file: ' + err.message);
        }
      };
      reader.readAsText(file);
      this.dom.jsonFileInput.value = '';
    });

    this.dom.btnExportJson.addEventListener('click', () => {
      this.exportJsonFile();
    });

    this.dom.btnViewJson.addEventListener('click', () => {
      this.openJsonModal();
    });
    this.dom.btnCloseJsonModal.addEventListener('click', () => {
      this.dom.jsonModal.classList.add('hidden');
    });
    this.dom.btnCopyJsonModal.addEventListener('click', () => {
      navigator.clipboard.writeText(this.dom.jsonPreviewArea.value);
      this.showToast('Copied JSON to clipboard!');
    });
    this.dom.btnDownloadJsonModal.addEventListener('click', () => {
      this.exportJsonFile();
    });

    // Apply JSON Changes directly from modal textarea
    if (this.dom.btnApplyJsonModal) {
      this.dom.btnApplyJsonModal.addEventListener('click', () => {
        try {
          const parsed = JSON.parse(this.dom.jsonPreviewArea.value);
          const validation = validateScenario(parsed);
          if (!validation.valid) {
            this.updateJsonModalValidation(validation);
            alert('Cannot apply invalid scenario:\n• ' + validation.errors.join('\n• '));
            return;
          }
          this._initialScenarioLoaded = true;
          this.recordChange('Apply JSON Edits');
          this.scenario = parsed;
          this.currentStageIndex = 0;
          this.selectedCueId = null;
          this.saveDraft();
          this.renderAll();
          this.updateJsonModalValidation(validation);
          this.showToast('Applied scenario JSON updates!');
        } catch (err) {
          alert('Invalid JSON syntax: ' + err.message);
        }
      });
    }

    // Live validation while typing in JSON preview area
    this.dom.jsonPreviewArea.addEventListener('input', () => {
      try {
        const parsed = JSON.parse(this.dom.jsonPreviewArea.value);
        const validation = validateScenario(parsed);
        this.updateJsonModalValidation(validation);
      } catch (err) {
        this.dom.lblJsonValidStatus.textContent = '⚠ SYNTAX ERROR: ' + err.message;
        this.dom.lblJsonValidStatus.className = 'valid-status-badge invalid';
      }
    });

    // Tracker status badge click to connect / disconnect live WebSocket
    this.dom.trackerStatusBadge.addEventListener('click', () => {
      if (this.tracker.isConnected) {
        this.tracker.disconnect();
        this.showToast('Disconnected from head-tracker relay.');
      } else {
        this.tracker.connect();
        this.showToast('Connecting to head-tracker on ws://localhost:8080...');
      }
    });
    this.dom.trackerStatusBadge.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.dom.trackerStatusBadge.click();
      }
    });

    // Tracker QR Modal
    this.dom.btnOpenTrackerQr?.addEventListener('click', () => this.openTrackerQrModal());
    this.dom.btnCloseTrackerQrModal?.addEventListener('click', () => this.closeTrackerQrModal());
    this.dom.btnDoneTrackerQrModal?.addEventListener('click', () => this.closeTrackerQrModal());
    this.dom.trackerQrModal?.addEventListener('click', (e) => {
      if (e.target === this.dom.trackerQrModal) this.closeTrackerQrModal();
    });
    this.dom.btnCopyTrackerQrUrl?.addEventListener('click', async () => {
      const url = this.dom.trackerQrUrl?.textContent;
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        this.showToast('Tracker URL copied to clipboard');
      } catch {
        this.showToast('Copy failed — select the URL manually');
      }
    });
    this.dom.chkHideTrackerQrStartup?.addEventListener('change', (e) => {
      localStorage.setItem('hideTrackerQrOnStartup', e.target.checked ? 'true' : 'false');
    });

    // Head tracker client callbacks
    this.tracker.onYawChange((yaw) => {
      if (!this.manualTrackerOverride) {
        this.am.setListenerYaw(yaw);
        this.dom.headYawSlider.value = yaw;
        this.dom.lblHeadYaw.textContent = `${yaw >= 0 ? '+' : ''}${yaw.toFixed(1)}°`;
        this.drawRadar();
      }
    });

    this.tracker.onStatusChange((status) => {
      const dot = this.dom.trackerStatusBadge.querySelector('.status-dot');
      if (status === 'connected') {
        dot.className = 'status-dot dot-cyan';
        this.dom.trackerStatusText.textContent = 'TRACKER: LIVE (WS 8080)';
        this.showToast('Connected to head-tracker relay (8080)');
      } else if (status === 'connecting') {
        dot.className = 'status-dot dot-amber';
        this.dom.trackerStatusText.textContent = 'TRACKER: CONNECTING...';
      } else {
        dot.className = 'status-dot dot-amber';
        this.dom.trackerStatusText.textContent = 'TRACKER: SIMULATED (CLICK TO CONNECT)';
      }
    });

    // Stage Management Actions
    this.dom.btnAddStage.addEventListener('click', () => {
      this.addNewStage();
    });
    this.dom.btnDuplicateStage.addEventListener('click', () => {
      this.duplicateCurrentStage();
    });
    this.dom.btnDeleteStage.addEventListener('click', () => {
      this.deleteCurrentStage();
    });

    // Stage Form Inputs
    this.dom.stageIdInput.addEventListener('input', (e) => {
      const stage = this.getCurrentStage();
      if (stage) { stage.id = e.target.value; this.renderStagesList(); this.saveDraft(); }
    });
    this.dom.stageNameInput.addEventListener('input', (e) => {
      const stage = this.getCurrentStage();
      if (stage) { stage.name = e.target.value; this.renderStagesList(); this.saveDraft(); }
    });
    this.dom.stageVoiceInput.addEventListener('input', (e) => {
      const stage = this.getCurrentStage();
      if (stage) { stage.instructionVoice = e.target.value; this.saveDraft(); }
    });
    this.dom.stageInstructionTextInput.addEventListener('input', (e) => {
      const stage = this.getCurrentStage();
      if (stage) { stage.instructionText = e.target.value; this.saveDraft(); }
    });
    this.dom.stageTimeoutInput.addEventListener('change', (e) => {
      const stage = this.getCurrentStage();
      if (stage) {
        stage.timeoutSeconds = Math.max(1, parseFloat(e.target.value) || 15);
        this.renderTimeline();
        this.saveDraft();
      }
    });
    const handleStageResponseZoneToggle = (e) => {
      this.setResponseZoneEnabled(e.target.checked, true);
    };
    if (this.dom.stageRequireResponseInput) {
      this.dom.stageRequireResponseInput.addEventListener('change', handleStageResponseZoneToggle);
    }
    if (this.dom.stageResponseZoneEnabledInput) {
      this.dom.stageResponseZoneEnabledInput.addEventListener('change', handleStageResponseZoneToggle);
    }
    if (this.dom.btnStageToggleResponseZone) {
      this.dom.btnStageToggleResponseZone.addEventListener('click', () => {
        this.setResponseZoneEnabled(!this.isResponseZoneEnabled(), true);
      });
    }
    if (this.dom.btnStageDisableResponseZone) {
      this.dom.btnStageDisableResponseZone.addEventListener('click', () => {
        this.setResponseZoneEnabled(false, true);
      });
    }
    if (this.dom.btnStageEnableResponseZone) {
      this.dom.btnStageEnableResponseZone.addEventListener('click', () => {
        this.setResponseZoneEnabled(true, true);
      });
    }
    if (this.dom.btnStageInspectResponseZone) {
      this.dom.btnStageInspectResponseZone.addEventListener('click', () => {
        this.selectExpectedResponseZone();
      });
    }
    const handleStageMinLatencyChange = (e) => {
      const stage = this.getCurrentStage();
      if (stage) {
        if (!stage.expectedResponseWindow) stage.expectedResponseWindow = {};
        const val = parseInt(e.target.value) || 150;
        stage.expectedResponseWindow.minLatencyMs = val;
        if (this.dom.respZoneMinLatencyInput) this.dom.respZoneMinLatencyInput.value = val;
        this.updateExpectedResponseInspector();
        this.renderTimeline();
        this.saveDraft();
      }
    };
    this.dom.stageMinLatencyInput.addEventListener('change', handleStageMinLatencyChange);
    this.dom.stageMinLatencyInput.addEventListener('input', handleStageMinLatencyChange);

    const handleStageMaxLatencyChange = (e) => {
      const stage = this.getCurrentStage();
      if (stage) {
        if (!stage.expectedResponseWindow) stage.expectedResponseWindow = {};
        const val = parseInt(e.target.value) || 2500;
        stage.expectedResponseWindow.maxLatencyMs = val;
        if (this.dom.respZoneMaxLatencyInput) this.dom.respZoneMaxLatencyInput.value = val;
        this.updateExpectedResponseInspector();
        this.renderTimeline();
        this.saveDraft();
      }
    };
    this.dom.stageMaxLatencyInput.addEventListener('change', handleStageMaxLatencyChange);
    this.dom.stageMaxLatencyInput.addEventListener('input', handleStageMaxLatencyChange);

    // Preview Voice Prompt
    this.dom.btnPreviewVoice.addEventListener('click', async () => {
      await this.am.ensureRunning();
      const stage = this.getCurrentStage();
      if (!stage) return;
      if (stage.instructionVoice) {
        this.synth.playSample({ file: stage.instructionVoice, duration: 3.0, gain: 0.9 });
      } else {
        // Fallback vocal diagnostic chime
        this.synth.playSine({ frequency: 880, duration: 0.4, gain: 0.6 });
      }
    });

    // Transport Controls
    this.dom.btnPlayPause.addEventListener('click', () => {
      this.togglePlayPause();
    });
    this.dom.btnStop.addEventListener('click', () => {
      this.stopPlayback();
    });
    this.dom.btnLoop.addEventListener('click', () => {
      this.playbackLoop = !this.playbackLoop;
      this.dom.btnLoop.classList.toggle('active', this.playbackLoop);
    });
    this.dom.btnAuditionStage.addEventListener('click', () => {
      this.stopPlayback();
      this.playheadTime = 0.0;
      this.startPlayback();
    });

    // Zoom Controls
    this.dom.btnZoomIn.addEventListener('click', () => {
      this.setZoom(this.zoomPxPerSec + 20);
    });
    this.dom.btnZoomOut.addEventListener('click', () => {
      this.setZoom(this.zoomPxPerSec - 20);
    });

    // Timeline Ruler Click / Scrubbing
    this.dom.timelineRuler.addEventListener('mousedown', (e) => {
      this.handleRulerSeek(e);
      const onMove = (moveEvt) => this.handleRulerSeek(moveEvt);
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    // Timeline Tracks Background Click (Deselect)
    this.dom.timelineTracks.addEventListener('click', (e) => {
      if (e.target === this.dom.timelineTracks) {
        this.deselectAll();
      }
    });

    // Add Cue Strip Buttons
    document.querySelectorAll('.btn-cue-add').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const cueType = e.currentTarget.dataset.cueType;
        this.addCueToCurrentStage(cueType);
      });
    });

    if (this.dom.btnAddResponseZone) {
      this.dom.btnAddResponseZone.addEventListener('click', () => {
        this.addResponseZoneToCurrentStage();
      });
    }

    // 360° Polar Radar Canvas Interactions
    this.setupRadarInteractions();

    // Listener Head Yaw Simulator Controls
    this.dom.headYawSlider.addEventListener('input', (e) => {
      const yaw = parseFloat(e.target.value);
      this.setListenerHeadYaw(yaw);
    });
    document.querySelectorAll('.btn-yaw-preset').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const yaw = parseFloat(e.currentTarget.dataset.yaw);
        this.dom.headYawSlider.value = yaw;
        this.setListenerHeadYaw(yaw);
      });
    });

    // Cue Inspector Form Bindings
    this.bindCueInspectorEvents();

    // Hardware Simulator Single-Button Bindings
    this.bindHardwareButtonSimulator();

    // Global Keyboard Shortcuts
    const handleGlobalKeyDown = (e) => {
      const activeEl = document.activeElement;
      const activeTag = activeEl ? activeEl.tagName : '';
      const isTextInput = activeTag === 'TEXTAREA' || (activeTag === 'INPUT' && !['checkbox', 'range', 'button', 'submit', 'radio'].includes(activeEl.type));

      const isSpace = e.code === 'Space' || e.key === ' ';
      const isEscape = e.code === 'Escape' || e.key === 'Escape';
      const isToggleKey = e.code === 'KeyK' || e.key === 'k' || e.key === 'K' ||
                          e.code === 'KeyP' || e.key === 'p' || e.key === 'P' ||
                          (e.ctrlKey && isSpace);
      const isDeleteKey = e.code === 'Delete' || e.key === 'Delete' ||
                          e.code === 'Backspace' || e.key === 'Backspace';
      const isDuplicateKey = (e.ctrlKey || e.metaKey) && (e.code === 'KeyD' || e.key === 'd' || e.key === 'D');
      const isUndoKey = (e.ctrlKey || e.metaKey) && (e.code === 'KeyZ' || e.key === 'z' || e.key === 'Z') && !e.shiftKey;
      const isRedoKey = ((e.ctrlKey || e.metaKey) && (e.code === 'KeyY' || e.key === 'y' || e.key === 'Y')) ||
                        ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.code === 'KeyZ' || e.key === 'z' || e.key === 'Z'));

      if (isUndoKey) {
        if (!isTextInput) {
          e.preventDefault();
          this.undo();
          return;
        }
      } else if (isRedoKey) {
        if (!isTextInput) {
          e.preventDefault();
          this.redo();
          return;
        }
      }

      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
        return; // Don't trigger transport while typing / in inputs
      }

      if (isSpace) {
        e.preventDefault();
        if (this.isPlaying) {
          // While running: Spacebar acts as the Single-Button tactile input (measures reaction latency)!
          this.button.triggerPress();
        } else {
          // While stopped: Spacebar initiates playback!
          this.togglePlayPause();
        }
      } else if (isEscape) {
        e.preventDefault();
        this.stopPlayback();
      } else if (isToggleKey) {
        e.preventDefault();
        this.togglePlayPause();
      } else if (isDeleteKey) {
        if (this.selectedCueId) {
          e.preventDefault();
          this.deleteSelectedCue();
        } else if (this.selectedTriggerZoneId) {
          e.preventDefault();
          this.deleteSelectedTriggerZone();
        } else if (this.selectedHoldZoneId) {
          e.preventDefault();
          this.deleteSelectedHoldZone();
        } else if (this.selectedZoneType === 'expected') {
          e.preventDefault();
          this.deleteSelectedResponseZone();
        }
      } else if (isDuplicateKey) {
        if (this.selectedCueId) {
          e.preventDefault();
          this.duplicateSelectedCue();
        } else if (this.selectedTriggerZoneId) {
          e.preventDefault();
          this.duplicateSelectedTriggerZone();
        } else if (this.selectedHoldZoneId) {
          e.preventDefault();
          this.duplicateSelectedHoldZone();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    document.addEventListener('keydown', (e) => {
      if (e.target === document) {
        handleGlobalKeyDown(e);
      }
    });

    window.addEventListener('keyup', (e) => {
      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
        return;
      }
      if (e.code === 'Space') {
        if (this.button.isPressed) {
          this.button.triggerRelease();
        }
      }
    });
  }

  // ===================================================================
  // Transport & Playback Engine
  // ===================================================================

  async togglePlayPause() {
    await this.am.ensureRunning();
    this.updateAudioStatus();

    if (this.isPlaying) {
      this.pausePlayback();
    } else {
      this.startPlayback();
    }
  }

  startPlayback() {
    const stage = this.getCurrentStage();
    if (!stage) return;

    if (this.playheadTime >= stage.timeoutSeconds) {
      this.playheadTime = 0.0;
      this.triggeredCuesInPlayback.clear();
    }

    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.isPlaying = true;
    this.lastFrameTime = performance.now();
    this.dom.playIcon.textContent = '⏸';
    this.dom.playText.textContent = 'PAUSE';
    this.dom.btnPlayPause.classList.add('is-playing');

    this.rafId = requestAnimationFrame(this.playbackLoopStep.bind(this));
  }

  pausePlayback() {
    this.isPlaying = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.synth.stopAll();
    this.activeCueVoices.clear();
    this.button.clearActiveCue();
    if (this.activeHoldCompletionTimer) {
      clearTimeout(this.activeHoldCompletionTimer);
      this.activeHoldCompletionTimer = null;
    }
    if (this.activeHoldSoundVoice) {
      try { this.activeHoldSoundVoice.stop(); } catch (e) {}
      this.activeHoldSoundVoice = null;
    }
    this.currentActiveHoldZone = null;
    this.activeHoldSuccess = false;
    this.dom.playIcon.textContent = '▶';
    this.dom.playText.textContent = 'PLAY';
    this.dom.btnPlayPause.classList.remove('is-playing');
  }

  stopPlayback() {
    this.pausePlayback();
    this.playheadTime = 0.0;
    this.triggeredCuesInPlayback.clear();
    this.updatePlayheadPosition();
    this.updateTimecodeDisplay();
  }

  playbackLoopStep(now) {
    if (!this.isPlaying) return;

    const dt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;

    const stage = this.getCurrentStage();
    if (!stage) {
      this.pausePlayback();
      return;
    }

    const currentStageId = stage.id;
    const prevTime = this.playheadTime;
    this.playheadTime += dt;

    // Check for cues to trigger in this time interval
    if (stage.cues) {
      for (const cue of stage.cues) {
        if (!this.triggeredCuesInPlayback.has(cue.id)) {
          if (cue.time >= prevTime && cue.time <= this.playheadTime) {
            this.triggeredCuesInPlayback.add(cue.id);
            this.triggerPlaybackCue(cue);

            // If an immediate trigger caused a stage jump, abort current frame loop immediately!
            if (this.getCurrentStage()?.id !== currentStageId) {
              return;
            }
          }
        }
      }
    }

    // Check if armed cue response window has expired (Missed / Timeout)
    if (this.button.hasActiveExpectedCue()) {
      if (!this.isResponseZoneEnabled(stage)) {
        this.button.clearActiveCue();
      } else {
        const activeInfo = this.button.getActiveExpectedCue();
        const elapsedMs = performance.now() - activeInfo.triggerTime;
        const maxLat = stage.expectedResponseWindow ? stage.expectedResponseWindow.maxLatencyMs : 2500;
        if (elapsedMs > maxLat) {
          this.setReactionStatus('MISSED / TIMEOUT', `No button response registered within window (${Math.round(elapsedMs)}ms > ${maxLat}ms)`);
          this.button.clearActiveCue();
        }
      }
    }

    // Check for custom trigger zones under playhead
    if (stage.triggerZones && Array.isArray(stage.triggerZones)) {
      stage.triggerZones.forEach(zone => {
        const inZone = this.playheadTime >= zone.startTime && this.playheadTime <= (zone.startTime + zone.duration);
        const zoneEl = document.querySelector(`.timeline-custom-trigger-zone[data-zone-id="${zone.id}"]`);
        if (zoneEl) {
          zoneEl.classList.toggle('playback-active', inZone);
        }
      });
    }

    // Check for hold zones under playhead
    if (stage.holdZones && Array.isArray(stage.holdZones)) {
      stage.holdZones.forEach(zone => {
        const inZone = this.playheadTime >= zone.startTime && this.playheadTime <= (zone.startTime + zone.duration);
        const zoneEl = document.querySelector(`.timeline-hold-zone[data-zone-id="${zone.id}"]`);
        if (zoneEl) {
          zoneEl.classList.toggle('playback-active', inZone);
        }
      });
    }

    // Check for end of stage timeout
    if (this.playheadTime >= stage.timeoutSeconds) {
      if (this.playbackLoop) {
        this.playheadTime = 0.0;
        this.triggeredCuesInPlayback.clear();
      } else {
        this.playheadTime = stage.timeoutSeconds;
        this.stopPlayback();
        return;
      }
    }

    this.updatePlayheadPosition();
    this.updateTimecodeDisplay();

    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
    }
    this.rafId = requestAnimationFrame(this.playbackLoopStep.bind(this));
  }

  triggerPlaybackCue(cue) {
    if (cue.type === 'trigger') {
      if (cue.triggerCondition === 'immediate' && cue.targetStageId) {
        this.jumpToStage(cue.targetStageId);
        return;
      }
      if (cue.triggerCondition === 'on_response') {
        this.button.setActiveCue(cue, performance.now());
        this.setReactionStatus('ARMED', `Press button to jump: ${cue.name || cue.targetStageId}`);
      }
      const blockEl = document.querySelector(`.cue-block[data-cue-id="${cue.id}"]`);
      if (blockEl) {
        blockEl.style.boxShadow = '0 0 20px #ffffff';
        setTimeout(() => {
          if (blockEl) blockEl.style.boxShadow = '';
        }, Math.min(1000, (cue.duration || 0.8) * 1000));
      }
      return;
    }

    const voice = this.synth.playCue(cue);
    if (voice) {
      this.activeCueVoices.set(cue.id, voice);
    }

    // If cue expects response and stage response zone is enabled, arm single button reaction tester
    const stage = this.getCurrentStage();
    const stageRequiresResponse = stage && this.isResponseZoneEnabled(stage);
    if (cue.expectResponse && stageRequiresResponse) {
      this.button.setActiveCue(cue, performance.now());
      this.setReactionStatus('ARMED', `Expecting response for: ${cue.name || cue.id}`);
    }

    // Flash cue block on timeline
    const blockEl = document.querySelector(`.cue-block[data-cue-id="${cue.id}"]`);
    if (blockEl) {
      blockEl.style.boxShadow = '0 0 20px #ffffff';
      setTimeout(() => {
        if (blockEl) blockEl.style.boxShadow = '';
      }, Math.min(1000, (cue.duration || 0.8) * 1000));
    }
  }

  handleRulerSeek(e) {
    const rect = this.dom.timelineRuler.getBoundingClientRect();
    const scrollLeft = this.dom.timelineScrollContainer.scrollLeft;
    const clickX = e.clientX - rect.left + scrollLeft;
    const seekTime = Math.max(0, clickX / this.zoomPxPerSec);

    const stage = this.getCurrentStage();
    const maxTime = stage ? stage.timeoutSeconds : 15;
    this.playheadTime = Math.min(maxTime, seekTime);

    // Stop active synth voices when seeking to prevent audio hanging
    this.synth.stopAll();
    this.activeCueVoices.clear();

    // Filter triggered cues that are ahead of seek time
    if (stage && stage.cues) {
      this.triggeredCuesInPlayback.clear();
      for (const cue of stage.cues) {
        if (cue.time < this.playheadTime) {
          this.triggeredCuesInPlayback.add(cue.id);
        }
      }
    }

    this.updatePlayheadPosition();
    this.updateTimecodeDisplay();
  }

  updatePlayheadPosition() {
    const x = this.playheadTime * this.zoomPxPerSec;
    this.dom.timelinePlayhead.style.left = `${x}px`;

    // Auto-scroll timeline container if playhead goes out of view
    if (this.isPlaying) {
      const container = this.dom.timelineScrollContainer;
      const viewLeft = container.scrollLeft;
      const viewWidth = container.clientWidth;
      if (x > viewLeft + viewWidth - 50) {
        container.scrollLeft = x - viewWidth / 2;
      } else if (x < viewLeft) {
        container.scrollLeft = Math.max(0, x - 50);
      }
    }
  }

  updateTimecodeDisplay() {
    const stage = this.getCurrentStage();
    const totalSec = stage ? stage.timeoutSeconds : 16.0;

    this.dom.currentTimecode.textContent = this.formatSeconds(this.playheadTime);
    this.dom.totalTimecode.textContent = this.formatSeconds(totalSec);
  }

  formatSeconds(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const ms = Math.floor((sec % 1) * 1000);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  }

  setZoom(newZoom) {
    this.zoomPxPerSec = Math.max(20, Math.min(200, newZoom));
    this.dom.zoomReadout.textContent = `${this.zoomPxPerSec} px/s`;
    this.renderTimeline();
    this.updatePlayheadPosition();
  }

  // ===================================================================
  // 360° Polar Radar Sequencer
  // ===================================================================

  setupRadarInteractions() {
    const canvas = this.dom.radarCanvas;

    canvas.addEventListener('mousedown', (e) => {
      const coords = this.getPolarCoordsFromMouse(e);
      if (!coords) return;

      const stage = this.getCurrentStage();
      if (!stage || !stage.cues) return;

      const radarSnapshot = this._createSnapshot('Move Cue on Radar');

      // Check if clicked close to an existing cue
      let clickedCue = null;
      let minDistance = 16; // pixel threshold

      for (const cue of stage.cues) {
        const pt = this.polarToCanvasPixel(cue.azimuth, cue.distance);
        const dist = Math.hypot(pt.x - coords.pixelX, pt.y - coords.pixelY);
        if (dist < minDistance) {
          minDistance = dist;
          clickedCue = cue;
        }
      }

      if (clickedCue) {
        this.selectCue(clickedCue.id);
        this.radarDraggingCue = clickedCue;
      } else if (this.selectedCueId) {
        // Move currently selected cue to clicked azimuth & distance
        const cue = this.getSelectedCue();
        if (cue) {
          cue.azimuth = Math.round(coords.azimuth);
          cue.distance = Math.round(coords.distance * 10) / 10;
          this.radarDraggingCue = cue;
          this.updateCueInspector();
          this.renderTimeline();
          this.drawRadar();
          this.saveDraft();
        }
      }

      const onMouseMove = (moveEvt) => {
        if (!this.radarDraggingCue) return;
        const dragCoords = this.getPolarCoordsFromMouse(moveEvt);
        if (!dragCoords) return;

        this.radarDraggingCue.azimuth = Math.round(dragCoords.azimuth);
        this.radarDraggingCue.distance = Math.round(dragCoords.distance * 10) / 10;
        this.updateCueInspector();
        this.renderTimeline();
        this.drawRadar();
      };

      const onMouseUp = () => {
        if (JSON.stringify(this.scenario) !== JSON.stringify(radarSnapshot.scenario)) {
          this._pushSnapshotToUndo(radarSnapshot);
        }
        this.radarDraggingCue = null;
        this.saveDraft();
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    });

    canvas.addEventListener('mousemove', (e) => {
      const coords = this.getPolarCoordsFromMouse(e);
      if (coords) {
        this.dom.lblRadarCoords.textContent = `AZ: ${Math.round(coords.azimuth)}° · DIST: ${coords.distance.toFixed(1)}m`;
      }
    });

    // Initial draw
    this.drawRadar();
  }

  getPolarCoordsFromMouse(e) {
    const canvas = this.dom.radarCanvas;
    const rect = canvas.getBoundingClientRect();
    const px = (e.clientX - rect.left) * (canvas.width / rect.width);
    const py = (e.clientY - rect.top) * (canvas.height / rect.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const maxRadius = cx - 18;

    const dx = px - cx;
    const dy = py - cy;
    const radiusPx = Math.hypot(dx, dy);

    // Angle in radians: 0 is North (-Y axis), positive is clockwise (Right / +X)
    let rad = Math.atan2(dx, -dy);
    let deg = (rad * 180) / Math.PI;

    // Normalize to -180 .. 180
    if (deg > 180) deg -= 360;
    if (deg < -180) deg += 360;

    const maxDistanceMeters = 5.0;
    const distanceMeters = Math.max(0.2, Math.min(maxDistanceMeters, (radiusPx / maxRadius) * maxDistanceMeters));

    return {
      azimuth: deg,
      distance: distanceMeters,
      pixelX: px,
      pixelY: py
    };
  }

  polarToCanvasPixel(azimuthDeg, distanceMeters) {
    const canvas = this.dom.radarCanvas;
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const maxRadius = cx - 18;
    const maxDistanceMeters = 5.0;

    const r = Math.min(maxRadius, (distanceMeters / maxDistanceMeters) * maxRadius);
    const rad = (azimuthDeg * Math.PI) / 180;

    return {
      x: cx + r * Math.sin(rad),
      y: cy - r * Math.cos(rad)
    };
  }

  drawRadar() {
    const canvas = this.dom.radarCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const maxR = cx - 18;

    ctx.clearRect(0, 0, w, h);

    // 1. Concentric Distance Rings
    const ringDistances = [1.0, 2.0, 3.0, 5.0];
    ctx.lineWidth = 1;
    for (const dist of ringDistances) {
      const r = (dist / 5.0) * maxR;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = dist === 5.0 ? '#334155' : '#1e293b';
      ctx.stroke();

      // Ring label
      ctx.fillStyle = '#64748b';
      ctx.font = '8px JetBrains Mono';
      ctx.fillText(`${dist}m`, cx + 4, cy - r + 9);
    }

    // 2. Azimuth Angle Crosshairs
    const angles = [0, 45, 90, 135, 180, -135, -90, -45];
    ctx.beginPath();
    for (const deg of angles) {
      const rad = (deg * Math.PI) / 180;
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + maxR * Math.sin(rad), cy - maxR * Math.cos(rad));
    }
    ctx.strokeStyle = '#1e293b';
    ctx.stroke();

    // 3. Degree Labels
    const labels = [
      { text: '0° N', deg: 0, dy: -6 },
      { text: '90° R', deg: 90, dx: 6 },
      { text: '180° S', deg: 180, dy: 10 },
      { text: '-90° L', deg: -90, dx: -6 }
    ];
    ctx.fillStyle = '#94a3b8';
    ctx.font = '9px JetBrains Mono';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const item of labels) {
      const rad = (item.deg * Math.PI) / 180;
      const x = cx + (maxR + 10) * Math.sin(rad) + (item.dx || 0);
      const y = cy - (maxR + 10) * Math.cos(rad) + (item.dy || 0);
      ctx.fillText(item.text, x, y);
    }

    // 4. Center Listener Head Representation
    ctx.save();
    ctx.translate(cx, cy);
    // Rotate head by simulated yaw
    const yawRad = (this.am.getListenerYaw() * Math.PI) / 180;
    ctx.rotate(yawRad);

    // Head circle
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#141b24';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#00e5ff';
    ctx.stroke();

    // Nose pointer (North)
    ctx.beginPath();
    ctx.moveTo(-4, -10);
    ctx.lineTo(0, -17);
    ctx.lineTo(4, -10);
    ctx.closePath();
    ctx.fillStyle = '#00e5ff';
    ctx.fill();

    // Ears
    ctx.fillStyle = '#64748b';
    ctx.fillRect(-14, -4, 3, 8); // Left ear
    ctx.fillRect(11, -4, 3, 8);  // Right ear

    ctx.restore();

    // 5. Render Cue Spatial Nodes
    const stage = this.getCurrentStage();
    if (!stage || !stage.cues) return;

    for (const cue of stage.cues) {
      const pt = this.polarToCanvasPixel(cue.azimuth, cue.distance);
      const isSelected = cue.id === this.selectedCueId;

      // Color mapping
      let color = '#00e5ff';
      if (cue.type === 'shepard') color = '#a855f7';
      else if (cue.type === 'subbass') color = '#ff3366';
      else if (cue.type === 'noise') color = '#f59e0b';
      else if (cue.type === 'sample') color = '#10b981';
      else if (cue.type === 'trigger') color = '#f43f5e';

      if (isSelected) {
        // Connector vector line from head to node
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(pt.x, pt.y);
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = color;
        ctx.stroke();
        ctx.setLineDash([]);

        // Glow halo
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 14, 0, Math.PI * 2);
        ctx.fillStyle = `${color}33`;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }

      // Main node dot
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isSelected ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = isSelected ? '#ffffff' : '#080b0f';
      ctx.stroke();

      // Label
      ctx.fillStyle = isSelected ? '#ffffff' : '#94a3b8';
      ctx.font = isSelected ? 'bold 9px JetBrains Mono' : '8px JetBrains Mono';
      ctx.fillText(cue.name || cue.type, pt.x, pt.y - 10);
    }
  }

  setListenerHeadYaw(yaw) {
    this.am.setListenerYaw(yaw);
    this.tracker.setYaw(yaw, true);
    this.dom.lblHeadYaw.textContent = `${yaw >= 0 ? '+' : ''}${yaw.toFixed(1)}°`;
    this.drawRadar();
  }

  // ===================================================================
  // Visual Multi-Track Timeline Rendering
  // ===================================================================

  renderTimeline() {
    const stage = this.getCurrentStage();
    if (!stage) return;

    const totalSeconds = stage.timeoutSeconds || 16.0;
    const totalPx = totalSeconds * this.zoomPxPerSec;

    this.dom.timelineCanvasWrapper.style.width = `${Math.max(800, totalPx + 150)}px`;

    // 1. Render Ruler Ticks
    this.renderRulerTicks(totalSeconds);

    // 2. Clear & Render Tracks
    const tracksContainer = this.dom.timelineTracks;
    tracksContainer.innerHTML = '';

    // Calculate vertical lanes for cues first to determine track layout
    const lanes = [];
    if (stage.cues) {
      stage.cues.forEach(cue => {
        const cueStart = cue.time || 0;
        const cueDur = Math.max(0.2, cue.duration || 0.8);
        const cueEnd = cueStart + cueDur;

        let laneIdx = 0;
        while (lanes[laneIdx] !== undefined && lanes[laneIdx] > cueStart) {
          laneIdx++;
        }
        lanes[laneIdx] = cueEnd + 0.1; // buffer
      });
    }
    const maxCueLanes = Math.max(1, lanes.length);
    const baseTriggerZoneTop = Math.max(120, maxCueLanes * 54 + 14);

    // Render expected response window overlay if defined & enabled (Interactive & Editable)
    if (this.isResponseZoneEnabled(stage)) {
      const minLat = stage.expectedResponseWindow.minLatencyMs !== undefined ? stage.expectedResponseWindow.minLatencyMs : 150;
      const maxLat = stage.expectedResponseWindow.maxLatencyMs !== undefined ? stage.expectedResponseWindow.maxLatencyMs : 2500;
      const minS = minLat / 1000;
      const maxS = maxLat / 1000;

      // Find all cues that expect response
      const expectingCues = stage.cues ? stage.cues.filter(c => Boolean(c.expectResponse)) : [];
      // Only render if cues expect response, or if stage has no cues at all (empty template)
      const anchorCues = expectingCues.length > 0
        ? expectingCues
        : ((!stage.cues || stage.cues.length === 0) ? [{ time: 0, id: 'stage_anchor', name: 'Stage Start' }] : []);

      anchorCues.forEach((anchorCue) => {
        const anchorTime = anchorCue.time || 0;
        const zoneStart = (anchorTime + minS) * this.zoomPxPerSec;
        const zoneWidth = Math.max(32, (maxS - minS) * this.zoomPxPerSec);

        const zoneEl = document.createElement('div');
        zoneEl.className = 'timeline-response-zone editable';
        zoneEl.dataset.cueId = anchorCue.id || '';
        if (this.selectedZoneType === 'expected') {
          if (!this.selectedAnchorCue || this.selectedAnchorCue.id === anchorCue.id) {
            zoneEl.classList.add('selected');
          }
        }
        zoneEl.style.left = `${zoneStart}px`;
        zoneEl.style.width = `${zoneWidth}px`;
        zoneEl.title = `Expected Response Zone [${anchorCue.name || anchorCue.id}]: ${minLat}ms - ${maxLat}ms. Drag handles or body to adjust. Click to inspect or press Delete to remove.`;

        zoneEl.innerHTML = `
          <div class="zone-handle zone-handle-left" title="Drag to adjust Min Latency (Start Window)"></div>
          <div class="zone-content">
            <span class="response-zone-tag">EXPECTED RESPONSE ZONE</span>
            <span class="response-zone-timing">${minLat}ms — ${maxLat}ms</span>
          </div>
          <div class="zone-handle zone-handle-right" title="Drag to adjust Max Latency (End Window)"></div>
        `;

        zoneEl.addEventListener('mousedown', (e) => {
          e.stopPropagation();
          this.selectExpectedResponseZone(anchorCue);

          if (e.target.classList.contains('zone-handle-left')) {
            this.handleResponseZoneLeftResize(e, stage, anchorTime, anchorCue);
          } else if (e.target.classList.contains('zone-handle-right')) {
            this.handleResponseZoneRightResize(e, stage, anchorTime, anchorCue);
          } else {
            this.handleResponseZoneDrag(e, stage, anchorTime, anchorCue);
          }
        });

        zoneEl.addEventListener('click', (e) => {
          e.stopPropagation();
          this.selectExpectedResponseZone(anchorCue);
        });

        tracksContainer.appendChild(zoneEl);
      });
    }

    // 3. Render Cue Blocks on Tracks
    if (stage.cues) {
      const activeLanes = [];
      stage.cues.forEach(cue => {
        const cueStart = cue.time || 0;
        const cueDur = Math.max(0.2, cue.duration || 0.8);
        const cueEnd = cueStart + cueDur;

        let laneIdx = 0;
        while (activeLanes[laneIdx] !== undefined && activeLanes[laneIdx] > cueStart) {
          laneIdx++;
        }
        activeLanes[laneIdx] = cueEnd + 0.1; // buffer

        const block = this.createCueBlockElement(cue, laneIdx);
        tracksContainer.appendChild(block);
      });
    }

    // 4. Render custom trigger zones (positioned safely below cue blocks)
    if (stage.triggerZones && Array.isArray(stage.triggerZones)) {
      stage.triggerZones.forEach((zone, zIdx) => {
        const zStart = (zone.startTime || 0) * this.zoomPxPerSec;
        const zWidth = Math.max(36, (zone.duration || 2.0) * this.zoomPxPerSec);
        const zTop = baseTriggerZoneTop + (zIdx % 2) * 44;

        const zoneEl = document.createElement('div');
        zoneEl.className = 'timeline-custom-trigger-zone';
        zoneEl.dataset.zoneId = zone.id;
        if (zone.id === this.selectedTriggerZoneId) {
          zoneEl.classList.add('selected');
        }
        zoneEl.style.left = `${zStart}px`;
        zoneEl.style.width = `${zWidth}px`;
        zoneEl.style.top = `${zTop}px`;

        const actionText = zone.action === 'jump_stage'
          ? `➔ JUMP: ${zone.targetStageId || 'Stage'}`
          : (zone.action === 'require_silence' ? '⚠ SILENCE' : (zone.action === 'require_press' ? '✓ REQUIRE PRESS' : '⚡ EVENT'));

        zoneEl.innerHTML = `
          <div class="zone-handle zone-handle-left" title="Drag to adjust Start Time"></div>
          <div class="zone-content">
            <span class="custom-zone-tag">⚡ ${zone.name || 'TRIGGER ZONE'}</span>
            <span class="custom-zone-action">${actionText} (${zone.duration || 2}s)</span>
          </div>
          <div class="zone-handle zone-handle-right" title="Drag to adjust Duration"></div>
        `;

        zoneEl.addEventListener('mousedown', (e) => {
          e.stopPropagation();
          this.selectTriggerZone(zone.id);

          if (e.target.classList.contains('zone-handle-left')) {
            this.handleCustomZoneLeftResize(e, zone);
          } else if (e.target.classList.contains('zone-handle-right')) {
            this.handleCustomZoneRightResize(e, zone);
          } else {
            this.handleCustomZoneDrag(e, zone);
          }
        });

        zoneEl.addEventListener('click', (e) => {
          e.stopPropagation();
          this.selectTriggerZone(zone.id);
        });

        tracksContainer.appendChild(zoneEl);
      });
    }

    // 5. Render custom hold zones (positioned safely below trigger zones)
    const hasTriggerZones = stage.triggerZones && stage.triggerZones.length > 0;
    const baseHoldZoneTop = baseTriggerZoneTop + (hasTriggerZones ? 50 : 0);
    if (stage.holdZones && Array.isArray(stage.holdZones)) {
      stage.holdZones.forEach((zone, hIdx) => {
        const zStart = (zone.startTime || 0) * this.zoomPxPerSec;
        const zWidth = Math.max(36, (zone.duration || 2.0) * this.zoomPxPerSec);
        const zTop = baseHoldZoneTop + (hIdx % 2) * 44;

        const zoneEl = document.createElement('div');
        zoneEl.className = 'timeline-hold-zone';
        zoneEl.dataset.zoneId = zone.id;
        if (zone.id === this.selectedHoldZoneId) {
          zoneEl.classList.add('selected');
        }
        zoneEl.style.left = `${zStart}px`;
        zoneEl.style.width = `${zWidth}px`;
        zoneEl.style.top = `${zTop}px`;

        const minHoldSec = zone.minHoldTime !== undefined ? zone.minHoldTime : (zone.minHoldMs ? zone.minHoldMs / 1000 : 1.0);
        const soundTag = (zone.holdSoundType && zone.holdSoundType !== 'none') ? `🎵 ${zone.holdSoundType}` : '🔇 silent';

        zoneEl.innerHTML = `
          <div class="zone-handle zone-handle-left" title="Drag to adjust Start Time"></div>
          <div class="zone-content">
            <span class="hold-zone-tag">⏳ ${zone.name || 'HOLD ZONE'}</span>
            <span class="hold-zone-timing">HOLD ≥ ${minHoldSec}s · ${soundTag}</span>
          </div>
          <div class="zone-handle zone-handle-right" title="Drag to adjust Duration"></div>
        `;

        zoneEl.addEventListener('mousedown', (e) => {
          e.stopPropagation();
          this.selectHoldZone(zone.id);

          if (e.target.classList.contains('zone-handle-left')) {
            this.handleHoldZoneLeftResize(e, zone);
          } else if (e.target.classList.contains('zone-handle-right')) {
            this.handleHoldZoneRightResize(e, zone);
          } else {
            this.handleHoldZoneDrag(e, zone);
          }
        });

        zoneEl.addEventListener('click', (e) => {
          e.stopPropagation();
          this.selectHoldZone(zone.id);
        });

        tracksContainer.appendChild(zoneEl);
      });
    }

    const hasHoldZones = stage.holdZones && stage.holdZones.length > 0;
    const totalRequiredHeight = baseHoldZoneTop + (hasHoldZones ? 96 : (hasTriggerZones ? 96 : 30));
    tracksContainer.style.minHeight = `${Math.max(240, totalRequiredHeight)}px`;

    this.updateTimecodeDisplay();
  }

  renderRulerTicks(totalSeconds) {
    const ruler = this.dom.timelineRuler;
    ruler.innerHTML = '';

    const stepSec = this.zoomPxPerSec < 40 ? 2 : 1;
    const subTicks = this.zoomPxPerSec > 80 ? 4 : 2;

    for (let s = 0; s <= totalSeconds + 2; s += stepSec) {
      const x = s * this.zoomPxPerSec;

      // Major tick
      const tick = document.createElement('div');
      tick.className = 'ruler-tick major';
      tick.style.left = `${x}px`;

      const label = document.createElement('span');
      label.className = 'ruler-tick-label';
      label.textContent = `${s}s`;
      tick.appendChild(label);
      ruler.appendChild(tick);

      // Minor sub-ticks
      for (let sub = 1; sub < subTicks; sub++) {
        const subTime = s + (sub * stepSec) / subTicks;
        if (subTime > totalSeconds + 2) break;
        const subX = subTime * this.zoomPxPerSec;
        const minorTick = document.createElement('div');
        minorTick.className = 'ruler-tick';
        minorTick.style.left = `${subX}px`;
        ruler.appendChild(minorTick);
      }
    }
  }

  createCueBlockElement(cue, laneIndex) {
    const el = document.createElement('div');
    el.className = `cue-block type-${cue.type || 'sine'}`;
    el.dataset.cueId = cue.id;
    if (cue.id === this.selectedCueId) {
      el.classList.add('selected');
    }

    const left = (cue.time || 0) * this.zoomPxPerSec;
    const width = Math.max(28, (cue.duration || 0.8) * this.zoomPxPerSec);
    const top = laneIndex * 54 + 8;

    el.style.left = `${left}px`;
    el.style.width = `${width}px`;
    el.style.top = `${top}px`;

    // Type specifics details
    let detailText = '';
    if (cue.type === 'sine') detailText = `${cue.frequency || 1000}Hz`;
    else if (cue.type === 'shepard') detailText = `${cue.direction || 'asc'} ${cue.baseFreq || 140}Hz`;
    else if (cue.type === 'subbass') detailText = `${cue.frequency || 40}Hz sub`;
    else if (cue.type === 'noise') detailText = `${cue.centerFreq || 2000}Hz noise`;
    else if (cue.type === 'sample') detailText = 'sample foley';
    else if (cue.type === 'trigger') detailText = `⚡ Jump: ${cue.targetStageId || 'Stage'}`;

    const azText = cue.type === 'trigger' ? '⚡ JUMP' : `${cue.azimuth >= 0 ? '+' : ''}${cue.azimuth || 0}°`;

    el.innerHTML = `
      <div class="cue-block-header">
        <span class="cue-block-title">${cue.name || cue.id}</span>
        <span class="cue-block-azimuth">∢ ${azText}</span>
      </div>
      <div class="cue-block-body">
        <span>${detailText}</span>
        <span>${cue.duration || 0.8}s</span>
      </div>
      <div class="cue-block-resize-handle" title="Drag to adjust duration"></div>
    `;

    // Click to select
    el.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      this.selectCue(cue.id);

      // Check if clicking resize handle
      if (e.target.classList.contains('cue-block-resize-handle')) {
        this.handleCueResize(e, cue);
      } else {
        this.handleCueDrag(e, cue);
      }
    });

    return el;
  }

  handleCueDrag(e, cue) {
    const startX = e ? e.clientX : 0;
    const initialTime = cue.time || 0;
    const stage = this.getCurrentStage();
    const dragSnapshot = this._createSnapshot('Move Cue');

    const onMove = (moveEvt) => {
      const deltaX = moveEvt.clientX - startX;
      const deltaTime = deltaX / this.zoomPxPerSec;
      let newTime = Math.max(0, initialTime + deltaTime);

      // Snap to 0.05s
      newTime = Math.round(newTime * 20) / 20;
      if (stage && newTime > stage.timeoutSeconds - (cue.duration || 0.5)) {
        newTime = Math.max(0, stage.timeoutSeconds - (cue.duration || 0.5));
      }

      cue.time = newTime;
      this.updateCueInspector();
      this.renderTimeline();
    };

    const onUp = () => {
      if (cue.time !== initialTime) {
        this._pushSnapshotToUndo(dragSnapshot);
      }
      this.saveDraft();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  handleCueResize(e, cue) {
    const startX = e ? e.clientX : 0;
    const initialDuration = cue.duration || 0.8;
    const resizeSnapshot = this._createSnapshot('Resize Cue');

    const onMove = (moveEvt) => {
      const deltaX = moveEvt.clientX - startX;
      const deltaDur = deltaX / this.zoomPxPerSec;
      let newDur = Math.max(0.1, initialDuration + deltaDur);
      newDur = Math.round(newDur * 20) / 20;

      cue.duration = newDur;
      this.updateCueInspector();
      this.renderTimeline();
    };

    const onUp = () => {
      if (cue.duration !== initialDuration) {
        this._pushSnapshotToUndo(resizeSnapshot);
      }
      this.saveDraft();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  // ===================================================================
  // Expected Response Zone & Custom Trigger Zone Handlers
  // ===================================================================

  isResponseZoneEnabled(stage = this.getCurrentStage()) {
    if (!stage) return false;
    if (stage.expectedResponseWindow && stage.expectedResponseWindow.enabled === false) return false;
    if (stage.requireResponse === false) return false;
    if (!stage.expectedResponseWindow && !stage.requireResponse) return false;
    return true;
  }

  setResponseZoneEnabled(enabled, recordSnapshot = true) {
    const stage = this.getCurrentStage();
    if (!stage) return;

    const boolVal = Boolean(enabled);
    const currentEnabled = this.isResponseZoneEnabled(stage);
    const windowEnabled = stage.expectedResponseWindow ? stage.expectedResponseWindow.enabled : undefined;
    if (currentEnabled === boolVal && stage.requireResponse === boolVal && windowEnabled === boolVal) {
      this.updateExpectedResponseInspector();
      this.updateStageInspector();
      return;
    }

    if (recordSnapshot) {
      this.recordChange(boolVal ? 'Enable Expected Response Zone' : 'Disable Expected Response Zone');
    }

    stage.requireResponse = boolVal;
    if (!stage.expectedResponseWindow) {
      stage.expectedResponseWindow = { minLatencyMs: 150, maxLatencyMs: 2500, enabled: boolVal };
    } else {
      stage.expectedResponseWindow.enabled = boolVal;
    }

    if (boolVal && stage.cues && stage.cues.length > 0) {
      const hasAnyExpecting = stage.cues.some(c => c.expectResponse);
      if (!hasAnyExpecting) {
        const selected = this.getSelectedCue();
        if (selected) {
          selected.expectResponse = true;
        } else {
          stage.cues[0].expectResponse = true;
        }
      }
    }

    if (!boolVal && this.button) {
      this.button.clearActiveCue();
    }

    this.updateExpectedResponseInspector();
    this.updateStageInspector();
    this.renderTimeline();
    this.renderStagesList();
    this.saveDraft();
    this.showToast(boolVal ? 'Expected Response Zone enabled' : 'Expected Response Zone disabled');
  }

  selectExpectedResponseZone(anchorCue = null) {
    this.selectedCueId = null;
    this.selectedTriggerZoneId = null;
    this.selectedHoldZoneId = null;
    this.selectedZoneType = 'expected';
    this.selectedAnchorCue = anchorCue;

    document.querySelectorAll('.cue-block').forEach(b => b.classList.remove('selected'));
    document.querySelectorAll('.timeline-custom-trigger-zone').forEach(z => z.classList.remove('selected'));
    document.querySelectorAll('.timeline-hold-zone').forEach(hz => hz.classList.remove('selected'));
    document.querySelectorAll('.timeline-response-zone').forEach(rz => rz.classList.add('selected'));

    if (this.dom.cueInspectorForm) this.dom.cueInspectorForm.classList.add('hidden');
    if (this.dom.triggerZoneInspectorForm) this.dom.triggerZoneInspectorForm.classList.add('hidden');
    if (this.dom.holdZoneInspectorForm) this.dom.holdZoneInspectorForm.classList.add('hidden');
    if (this.dom.noCueSelectedNotice) this.dom.noCueSelectedNotice.classList.add('hidden');
    if (this.dom.responseZoneInspectorForm) this.dom.responseZoneInspectorForm.classList.remove('hidden');

    this.updateExpectedResponseInspector();
  }

  updateExpectedResponseInspector() {
    const stage = this.getCurrentStage();
    if (!stage) return;
    if (!stage.expectedResponseWindow) {
      stage.expectedResponseWindow = { minLatencyMs: 150, maxLatencyMs: 2500, enabled: stage.requireResponse !== false };
    }

    const isZoneEnabled = this.isResponseZoneEnabled(stage);
    const minLat = stage.expectedResponseWindow.minLatencyMs !== undefined ? stage.expectedResponseWindow.minLatencyMs : 150;
    const maxLat = stage.expectedResponseWindow.maxLatencyMs !== undefined ? stage.expectedResponseWindow.maxLatencyMs : 2500;
    const tol = Math.max(50, maxLat - minLat);

    if (this.dom.respZoneStageName) {
      this.dom.respZoneStageName.value = `${stage.name || stage.id} (${stage.id})`;
    }
    if (this.dom.respZoneMinLatencyInput) {
      this.dom.respZoneMinLatencyInput.value = minLat;
    }
    if (this.dom.respZoneMaxLatencyInput) {
      this.dom.respZoneMaxLatencyInput.value = maxLat;
    }
    if (this.dom.respZoneToleranceSlider) {
      this.dom.respZoneToleranceSlider.value = tol;
    }
    if (this.dom.lblRespZoneTolerance) {
      this.dom.lblRespZoneTolerance.textContent = `${tol} ms`;
    }
    if (this.dom.respZoneEnabledCheckbox) {
      this.dom.respZoneEnabledCheckbox.checked = isZoneEnabled;
    }
    if (this.dom.respZoneRequireCheckbox) {
      this.dom.respZoneRequireCheckbox.checked = isZoneEnabled;
    }
    if (this.dom.lblResponseBadge) {
      this.dom.lblResponseBadge.textContent = isZoneEnabled ? 'WINDOW' : 'DISABLED';
      this.dom.lblResponseBadge.className = isZoneEnabled ? 'cue-type-badge response-badge' : 'cue-type-badge badge-disabled';
    }
    if (this.dom.respZoneDisabledNotice) {
      this.dom.respZoneDisabledNotice.classList.toggle('hidden', isZoneEnabled);
    }
    if (this.dom.btnToggleResponseZone) {
      this.dom.btnToggleResponseZone.textContent = isZoneEnabled ? 'DISABLE ZONE' : 'ADD / ENABLE ZONE';
      this.dom.btnToggleResponseZone.className = isZoneEnabled ? 'btn btn-sm btn-danger' : 'btn btn-sm btn-success';
    }
    if (this.dom.btnDisableResponseZone) {
      this.dom.btnDisableResponseZone.classList.toggle('hidden', !isZoneEnabled);
    }
    if (this.dom.btnRemoveResponseZone) {
      this.dom.btnRemoveResponseZone.classList.toggle('hidden', !isZoneEnabled);
    }
    if (this.dom.btnEnableResponseZone) {
      this.dom.btnEnableResponseZone.classList.toggle('hidden', isZoneEnabled);
    }
    if (this.dom.btnDeleteResponseZone) {
      this.dom.btnDeleteResponseZone.textContent = isZoneEnabled ? 'DISABLE / DELETE ZONE' : 'ADD / ENABLE ZONE';
      this.dom.btnDeleteResponseZone.className = isZoneEnabled ? 'btn btn-sm btn-danger' : 'btn btn-sm btn-success';
    }
    if (this.dom.btnAuditionResponseZone) {
      this.dom.btnAuditionResponseZone.disabled = !isZoneEnabled;
    }
    if (this.dom.respZoneAnchorCueInput) {
      const anchor = this.selectedAnchorCue || (stage.cues && stage.cues.find(c => c.expectResponse));
      this.dom.respZoneAnchorCueInput.value = anchor ? `${anchor.name || 'Cue'} [${anchor.id}] (${anchor.time}s)` : 'All Expected Cues / Stage Start';
    }

    if (this.dom.cueSelectionSummary && this.selectedZoneType === 'expected') {
      if (!isZoneEnabled) {
        this.dom.cueSelectionSummary.innerHTML = `<strong>EXPECTED RESPONSE ZONE</strong> · <span style="color:#ef4444; font-weight:700;">[DISABLED]</span> · Reaction evaluation inactive for this stage`;
      } else {
        this.dom.cueSelectionSummary.innerHTML = `<strong>EXPECTED RESPONSE ZONE</strong> · Min Latency: ${minLat}ms · Max Latency: ${maxLat}ms · Tolerance: ${tol}ms`;
      }
    }
  }

  handleResponseZoneLeftResize(e, stage, anchorTime) {
    const startX = e ? e.clientX : 0;
    const initialMin = stage.expectedResponseWindow.minLatencyMs !== undefined ? stage.expectedResponseWindow.minLatencyMs : 150;
    const maxLat = stage.expectedResponseWindow.maxLatencyMs !== undefined ? stage.expectedResponseWindow.maxLatencyMs : 2500;
    const snapshot = this._createSnapshot('Resize Expected Response Window');

    const onMove = (moveEvt) => {
      const deltaX = moveEvt.clientX - startX;
      const deltaMs = (deltaX / this.zoomPxPerSec) * 1000;
      let newMin = Math.round((initialMin + deltaMs) / 25) * 25;
      newMin = Math.max(50, Math.min(maxLat - 50, newMin));

      stage.expectedResponseWindow.minLatencyMs = newMin;
      if (this.dom.stageMinLatencyInput) this.dom.stageMinLatencyInput.value = newMin;
      if (this.dom.respZoneMinLatencyInput) this.dom.respZoneMinLatencyInput.value = newMin;

      const minS = newMin / 1000;
      const maxS = maxLat / 1000;
      const zoneStart = (anchorTime + minS) * this.zoomPxPerSec;
      const zoneWidth = Math.max(30, (maxS - minS) * this.zoomPxPerSec);

      const zoneEl = document.querySelector('.timeline-response-zone');
      if (zoneEl) {
        zoneEl.style.left = `${zoneStart}px`;
        zoneEl.style.width = `${zoneWidth}px`;
        const timingEl = zoneEl.querySelector('.response-zone-timing');
        if (timingEl) timingEl.textContent = `${newMin}ms — ${maxLat}ms`;
      }
      this.updateExpectedResponseInspector();
    };

    const onUp = () => {
      if (stage.expectedResponseWindow.minLatencyMs !== initialMin) {
        this._pushSnapshotToUndo(snapshot);
      }
      this.saveDraft();
      this.updateExpectedResponseInspector();
      this.renderTimeline();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  handleResponseZoneRightResize(e, stage, anchorTime) {
    const startX = e ? e.clientX : 0;
    const minLat = stage.expectedResponseWindow.minLatencyMs !== undefined ? stage.expectedResponseWindow.minLatencyMs : 150;
    const initialMax = stage.expectedResponseWindow.maxLatencyMs !== undefined ? stage.expectedResponseWindow.maxLatencyMs : 2500;
    const snapshot = this._createSnapshot('Resize Expected Response Window');

    const onMove = (moveEvt) => {
      const deltaX = moveEvt.clientX - startX;
      const deltaMs = (deltaX / this.zoomPxPerSec) * 1000;
      let newMax = Math.round((initialMax + deltaMs) / 50) * 50;
      newMax = Math.max(minLat + 50, Math.min(10000, newMax));

      stage.expectedResponseWindow.maxLatencyMs = newMax;
      if (this.dom.stageMaxLatencyInput) this.dom.stageMaxLatencyInput.value = newMax;
      if (this.dom.respZoneMaxLatencyInput) this.dom.respZoneMaxLatencyInput.value = newMax;

      const minS = minLat / 1000;
      const maxS = newMax / 1000;
      const zoneWidth = Math.max(30, (maxS - minS) * this.zoomPxPerSec);

      const zoneEl = document.querySelector('.timeline-response-zone');
      if (zoneEl) {
        zoneEl.style.width = `${zoneWidth}px`;
        const timingEl = zoneEl.querySelector('.response-zone-timing');
        if (timingEl) timingEl.textContent = `${minLat}ms — ${newMax}ms`;
      }
      this.updateExpectedResponseInspector();
    };

    const onUp = () => {
      if (stage.expectedResponseWindow.maxLatencyMs !== initialMax) {
        this._pushSnapshotToUndo(snapshot);
      }
      this.saveDraft();
      this.updateExpectedResponseInspector();
      this.renderTimeline();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  handleResponseZoneDrag(e, stage, anchorTime) {
    const startX = e ? e.clientX : 0;
    const initialMin = stage.expectedResponseWindow.minLatencyMs !== undefined ? stage.expectedResponseWindow.minLatencyMs : 150;
    const initialMax = stage.expectedResponseWindow.maxLatencyMs !== undefined ? stage.expectedResponseWindow.maxLatencyMs : 2500;
    const windowSpan = initialMax - initialMin;
    const snapshot = this._createSnapshot('Move Expected Response Window');

    const onMove = (moveEvt) => {
      const deltaX = moveEvt.clientX - startX;
      const deltaMs = (deltaX / this.zoomPxPerSec) * 1000;
      let newMin = Math.round((initialMin + deltaMs) / 25) * 25;
      newMin = Math.max(50, Math.min(10000 - windowSpan, newMin));
      let newMax = newMin + windowSpan;

      stage.expectedResponseWindow.minLatencyMs = newMin;
      stage.expectedResponseWindow.maxLatencyMs = newMax;
      if (this.dom.stageMinLatencyInput) this.dom.stageMinLatencyInput.value = newMin;
      if (this.dom.stageMaxLatencyInput) this.dom.stageMaxLatencyInput.value = newMax;
      if (this.dom.respZoneMinLatencyInput) this.dom.respZoneMinLatencyInput.value = newMin;
      if (this.dom.respZoneMaxLatencyInput) this.dom.respZoneMaxLatencyInput.value = newMax;

      const minS = newMin / 1000;
      const maxS = newMax / 1000;
      const zoneStart = (anchorTime + minS) * this.zoomPxPerSec;
      const zoneWidth = Math.max(30, (maxS - minS) * this.zoomPxPerSec);

      const zoneEl = document.querySelector('.timeline-response-zone');
      if (zoneEl) {
        zoneEl.style.left = `${zoneStart}px`;
        zoneEl.style.width = `${zoneWidth}px`;
        const timingEl = zoneEl.querySelector('.response-zone-timing');
        if (timingEl) timingEl.textContent = `${newMin}ms — ${newMax}ms`;
      }
      this.updateExpectedResponseInspector();
    };

    const onUp = () => {
      if (stage.expectedResponseWindow.minLatencyMs !== initialMin || stage.expectedResponseWindow.maxLatencyMs !== initialMax) {
        this._pushSnapshotToUndo(snapshot);
      }
      this.saveDraft();
      this.updateExpectedResponseInspector();
      this.renderTimeline();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  addResponseZoneToCurrentStage() {
    const stage = this.getCurrentStage();
    if (!stage) return;

    this.recordChange('Enable Expected Response Zone');

    stage.requireResponse = true;
    if (!stage.expectedResponseWindow) {
      stage.expectedResponseWindow = { minLatencyMs: 150, maxLatencyMs: 2500, enabled: true };
    } else {
      stage.expectedResponseWindow.enabled = true;
    }

    let targetAnchorCue = null;
    const selectedCue = this.getSelectedCue();
    if (selectedCue) {
      selectedCue.expectResponse = true;
      targetAnchorCue = selectedCue;
    } else if (stage.cues && stage.cues.length > 0) {
      const existing = stage.cues.find(c => c.expectResponse);
      if (existing) {
        targetAnchorCue = existing;
      } else {
        stage.cues[0].expectResponse = true;
        targetAnchorCue = stage.cues[0];
      }
    }

    if (this.dom.stageRequireResponseInput) this.dom.stageRequireResponseInput.checked = true;
    if (this.dom.stageMinLatencyInput) this.dom.stageMinLatencyInput.disabled = false;
    if (this.dom.stageMaxLatencyInput) this.dom.stageMaxLatencyInput.disabled = false;
    if (this.dom.respZoneRequireCheckbox) this.dom.respZoneRequireCheckbox.checked = true;
    if (this.dom.respZoneEnabledCheckbox) this.dom.respZoneEnabledCheckbox.checked = true;

    this.renderTimeline();
    this.renderStagesList();
    this.updateStageInspector();
    this.saveDraft();

    if (targetAnchorCue) {
      this.selectExpectedResponseZone(targetAnchorCue);
    } else {
      this.selectExpectedResponseZone();
    }

    this.showToast('Enabled Expected Response Zone.');
  }

  deleteSelectedResponseZone() {
    const stage = this.getCurrentStage();
    if (!stage) return;
    this.recordChange('Delete Expected Response Zone');
    if (this.selectedAnchorCue && stage.cues && stage.cues.some(c => c.id === this.selectedAnchorCue.id)) {
      const cue = stage.cues.find(c => c.id === this.selectedAnchorCue.id);
      if (cue) cue.expectResponse = false;
    } else if (stage.cues) {
      stage.cues.forEach(c => { c.expectResponse = false; });
    }
    this.setResponseZoneEnabled(false, false);
    this.deselectAll();
  }

  addTriggerZoneToCurrentStage() {
    const stage = this.getCurrentStage();
    if (!stage) return;
    if (!stage.triggerZones) stage.triggerZones = [];
    this.recordChange('Add Trigger Zone');

    const zoneCount = stage.triggerZones.length + 1;
    const newZone = {
      id: generateUniqueId('tzone'),
      name: `Trigger Zone ${zoneCount}`,
      startTime: Math.round(this.playheadTime * 10) / 10,
      duration: 3.0,
      action: 'jump_stage',
      targetStageId: this.getNextStageId(),
      prompt: 'Branch or reaction trigger window'
    };

    stage.triggerZones.push(newZone);
    this.selectTriggerZone(newZone.id);
    this.renderTimeline();
    this.saveDraft();
    this.showToast(`Added Custom Trigger Zone: ${newZone.name}`);
  }

  getSelectedTriggerZone() {
    const stage = this.getCurrentStage();
    if (!stage || !stage.triggerZones || !this.selectedTriggerZoneId) return null;
    return stage.triggerZones.find(z => z.id === this.selectedTriggerZoneId) || null;
  }

  selectTriggerZone(zoneId) {
    this.selectedTriggerZoneId = zoneId;
    this.selectedCueId = null;
    this.selectedHoldZoneId = null;
    this.selectedZoneType = 'custom';
    this.selectedAnchorCue = null;

    document.querySelectorAll('.cue-block').forEach(b => b.classList.remove('selected'));
    document.querySelectorAll('.timeline-response-zone').forEach(rz => rz.classList.remove('selected'));
    document.querySelectorAll('.timeline-hold-zone').forEach(hz => hz.classList.remove('selected'));
    document.querySelectorAll('.timeline-custom-trigger-zone').forEach(z => {
      z.classList.toggle('selected', z.dataset.zoneId === zoneId);
    });

    if (this.dom.responseZoneInspectorForm) this.dom.responseZoneInspectorForm.classList.add('hidden');
    if (this.dom.holdZoneInspectorForm) this.dom.holdZoneInspectorForm.classList.add('hidden');
    this.updateTriggerZoneInspector();
  }

  updateTriggerZoneInspector() {
    const zone = this.getSelectedTriggerZone();
    if (!zone) {
      if (this.dom.triggerZoneInspectorForm) this.dom.triggerZoneInspectorForm.classList.add('hidden');
      return;
    }

    if (this.dom.noCueSelectedNotice) this.dom.noCueSelectedNotice.classList.add('hidden');
    if (this.dom.cueInspectorForm) this.dom.cueInspectorForm.classList.add('hidden');
    if (this.dom.responseZoneInspectorForm) this.dom.responseZoneInspectorForm.classList.add('hidden');
    if (this.dom.triggerZoneInspectorForm) this.dom.triggerZoneInspectorForm.classList.remove('hidden');

    this.dom.zoneNameInput.value = zone.name || '';
    this.dom.zoneActionSelect.value = zone.action || 'jump_stage';
    this.dom.zoneStartTimeInput.value = zone.startTime !== undefined ? zone.startTime : 0;
    this.dom.zoneDurationInput.value = zone.duration || 2.0;

    if (this.dom.zoneTargetStageSelect) {
      this.dom.zoneTargetStageSelect.innerHTML = '';
      if (this.scenario && this.scenario.stages) {
        this.scenario.stages.forEach(s => {
          const opt = document.createElement('option');
          opt.value = s.id;
          opt.textContent = `${s.name || s.id} (${s.id})`;
          if (s.id === zone.targetStageId) opt.selected = true;
          this.dom.zoneTargetStageSelect.appendChild(opt);
        });
      }
      this.dom.zoneTargetStageSelect.value = zone.targetStageId || '';
    }

    if (this.dom.zoneTargetStageRow) {
      this.dom.zoneTargetStageRow.classList.toggle('hidden', zone.action !== 'jump_stage');
    }

    if (this.dom.zonePromptInput) {
      this.dom.zonePromptInput.value = zone.prompt || '';
    }

    this.dom.cueSelectionSummary.innerHTML = `<strong>CUSTOM TRIGGER ZONE: ${zone.name || zone.id}</strong> · Start: ${zone.startTime}s · Duration: ${zone.duration}s · Action: ${zone.action}`;
  }

  deleteSelectedTriggerZone() {
    const stage = this.getCurrentStage();
    if (!stage || !stage.triggerZones || !this.selectedTriggerZoneId) return;

    this.recordChange('Delete Trigger Zone');
    stage.triggerZones = stage.triggerZones.filter(z => z.id !== this.selectedTriggerZoneId);
    this.selectedTriggerZoneId = null;
    this.selectedZoneType = null;
    this.renderTimeline();
    if (this.dom.triggerZoneInspectorForm) this.dom.triggerZoneInspectorForm.classList.add('hidden');
    if (this.dom.noCueSelectedNotice) this.dom.noCueSelectedNotice.classList.remove('hidden');
    this.saveDraft();
    this.showToast('Trigger zone deleted.');
  }

  duplicateSelectedTriggerZone() {
    const stage = this.getCurrentStage();
    const zone = this.getSelectedTriggerZone();
    if (!stage || !zone) return;

    this.recordChange('Duplicate Trigger Zone');
    const newZone = {
      ...JSON.parse(JSON.stringify(zone)),
      id: generateUniqueId('tzone'),
      name: `${zone.name || 'Trigger Zone'} (Copy)`,
      startTime: Math.min(stage.timeoutSeconds - 1, (zone.startTime || 0) + 1.0)
    };

    stage.triggerZones.push(newZone);
    this.selectTriggerZone(newZone.id);
    this.renderTimeline();
    this.saveDraft();
    this.showToast(`Duplicated trigger zone: ${newZone.name}`);
  }

  deselectAll() {
    this.selectedCueId = null;
    this.selectedTriggerZoneId = null;
    this.selectedHoldZoneId = null;
    this.selectedZoneType = null;
    this.selectedAnchorCue = null;

    document.querySelectorAll('.cue-block').forEach(b => b.classList.remove('selected'));
    document.querySelectorAll('.timeline-response-zone').forEach(rz => rz.classList.remove('selected'));
    document.querySelectorAll('.timeline-custom-trigger-zone').forEach(z => z.classList.remove('selected'));
    document.querySelectorAll('.timeline-hold-zone').forEach(z => z.classList.remove('selected'));

    if (this.dom.cueInspectorForm) this.dom.cueInspectorForm.classList.add('hidden');
    if (this.dom.triggerZoneInspectorForm) this.dom.triggerZoneInspectorForm.classList.add('hidden');
    if (this.dom.holdZoneInspectorForm) this.dom.holdZoneInspectorForm.classList.add('hidden');
    if (this.dom.responseZoneInspectorForm) this.dom.responseZoneInspectorForm.classList.add('hidden');
    if (this.dom.noCueSelectedNotice) this.dom.noCueSelectedNotice.classList.remove('hidden');

    if (this.dom.cueSelectionSummary) {
      this.dom.cueSelectionSummary.innerHTML = '<span class="dim">Select a cue on the timeline or 360° radar to inspect and fine-tune.</span>';
    }
  }

  handleCustomZoneLeftResize(e, zone) {
    const startX = e ? e.clientX : 0;
    const initialStart = zone.startTime || 0;
    const initialDur = zone.duration || 2.0;
    const initialEnd = initialStart + initialDur;
    const snapshot = this._createSnapshot('Resize Trigger Zone');

    const onMove = (moveEvt) => {
      const deltaX = moveEvt.clientX - startX;
      const deltaSec = deltaX / this.zoomPxPerSec;
      let newStart = Math.max(0, Math.round((initialStart + deltaSec) * 20) / 20);
      if (newStart >= initialEnd - 0.2) newStart = initialEnd - 0.2;
      let newDur = Math.round((initialEnd - newStart) * 20) / 20;

      zone.startTime = newStart;
      zone.duration = Math.max(0.2, newDur);
      this.updateTriggerZoneInspector();
      this.renderTimeline();
    };

    const onUp = () => {
      if (zone.startTime !== initialStart || zone.duration !== initialDur) {
        this._pushSnapshotToUndo(snapshot);
      }
      this.saveDraft();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  handleCustomZoneRightResize(e, zone) {
    const startX = e ? e.clientX : 0;
    const initialDur = zone.duration || 2.0;
    const snapshot = this._createSnapshot('Resize Trigger Zone');

    const onMove = (moveEvt) => {
      const deltaX = moveEvt.clientX - startX;
      const deltaDur = deltaX / this.zoomPxPerSec;
      let newDur = Math.max(0.2, Math.round((initialDur + deltaDur) * 20) / 20);

      zone.duration = newDur;
      this.updateTriggerZoneInspector();
      this.renderTimeline();
    };

    const onUp = () => {
      if (zone.duration !== initialDur) {
        this._pushSnapshotToUndo(snapshot);
      }
      this.saveDraft();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  handleCustomZoneDrag(e, zone) {
    const startX = e ? e.clientX : 0;
    const initialStart = zone.startTime || 0;
    const stage = this.getCurrentStage();
    const snapshot = this._createSnapshot('Move Trigger Zone');

    const onMove = (moveEvt) => {
      const deltaX = moveEvt.clientX - startX;
      const deltaSec = deltaX / this.zoomPxPerSec;
      let newStart = Math.max(0, Math.round((initialStart + deltaSec) * 20) / 20);
      if (stage && newStart > stage.timeoutSeconds - (zone.duration || 2.0)) {
        newStart = Math.max(0, stage.timeoutSeconds - (zone.duration || 2.0));
      }

      zone.startTime = newStart;
      this.updateTriggerZoneInspector();
      this.renderTimeline();
    };

    const onUp = () => {
      if (zone.startTime !== initialStart) {
        this._pushSnapshotToUndo(snapshot);
      }
      this.saveDraft();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  // ===================================================================
  // Custom Hold Zone Management
  // ===================================================================

  addHoldZoneToCurrentStage() {
    const stage = this.getCurrentStage();
    if (!stage) return;
    if (!stage.holdZones) stage.holdZones = [];
    this.recordChange('Add Hold Zone');

    const zoneCount = stage.holdZones.length + 1;
    const newZone = {
      id: generateUniqueId('hzone'),
      name: `Hold Zone ${zoneCount}`,
      startTime: Math.round(this.playheadTime * 10) / 10,
      duration: 3.0,
      minHoldTime: 1.0,
      minHoldMs: 1000,
      action: 'jump_stage',
      targetStageId: this.getNextStageId(),
      prompt: 'Hold the button continuously to charge / stabilize',
      holdSoundType: 'sine',
      holdSoundFreq: 440,
      holdSoundFile: '',
      holdSoundGain: 0.7,
      completeSoundType: 'sine',
      completeSoundFreq: 880
    };

    stage.holdZones.push(newZone);
    this.selectHoldZone(newZone.id);
    this.renderTimeline();
    this.saveDraft();
    this.showToast(`Added Hold Zone: ${newZone.name}`);
  }

  getSelectedHoldZone() {
    const stage = this.getCurrentStage();
    if (!stage || !stage.holdZones || !this.selectedHoldZoneId) return null;
    return stage.holdZones.find(z => z.id === this.selectedHoldZoneId) || null;
  }

  selectHoldZone(zoneId) {
    this.selectedHoldZoneId = zoneId;
    this.selectedTriggerZoneId = null;
    this.selectedCueId = null;
    this.selectedZoneType = 'hold';
    this.selectedAnchorCue = null;

    document.querySelectorAll('.cue-block').forEach(b => b.classList.remove('selected'));
    document.querySelectorAll('.timeline-response-zone').forEach(rz => rz.classList.remove('selected'));
    document.querySelectorAll('.timeline-custom-trigger-zone').forEach(z => z.classList.remove('selected'));
    document.querySelectorAll('.timeline-hold-zone').forEach(z => {
      z.classList.toggle('selected', z.dataset.zoneId === zoneId);
    });

    if (this.dom.cueInspectorForm) this.dom.cueInspectorForm.classList.add('hidden');
    if (this.dom.responseZoneInspectorForm) this.dom.responseZoneInspectorForm.classList.add('hidden');
    if (this.dom.triggerZoneInspectorForm) this.dom.triggerZoneInspectorForm.classList.add('hidden');
    this.updateHoldZoneInspector();
  }

  updateHoldZoneInspector() {
    const zone = this.getSelectedHoldZone();
    if (!zone) {
      if (this.dom.holdZoneInspectorForm) this.dom.holdZoneInspectorForm.classList.add('hidden');
      return;
    }

    if (this.dom.noCueSelectedNotice) this.dom.noCueSelectedNotice.classList.add('hidden');
    if (this.dom.cueInspectorForm) this.dom.cueInspectorForm.classList.add('hidden');
    if (this.dom.responseZoneInspectorForm) this.dom.responseZoneInspectorForm.classList.add('hidden');
    if (this.dom.triggerZoneInspectorForm) this.dom.triggerZoneInspectorForm.classList.add('hidden');
    if (this.dom.holdZoneInspectorForm) this.dom.holdZoneInspectorForm.classList.remove('hidden');

    if (this.dom.holdZoneNameInput) this.dom.holdZoneNameInput.value = zone.name || '';
    
    const minHold = zone.minHoldTime !== undefined ? zone.minHoldTime : (zone.minHoldMs ? zone.minHoldMs / 1000 : 1.0);
    if (this.dom.holdZoneMinHoldInput) this.dom.holdZoneMinHoldInput.value = minHold;
    if (this.dom.lblHoldZoneMinHoldMs) this.dom.lblHoldZoneMinHoldMs.textContent = `${Math.round(minHold * 1000)} ms`;

    if (this.dom.holdZoneStartTimeInput) this.dom.holdZoneStartTimeInput.value = zone.startTime !== undefined ? zone.startTime : 0;
    if (this.dom.holdZoneDurationInput) this.dom.holdZoneDurationInput.value = zone.duration || 2.0;
    if (this.dom.holdZoneActionSelect) this.dom.holdZoneActionSelect.value = zone.action || 'jump_stage';

    if (this.dom.holdZoneTargetStageSelect) {
      this.dom.holdZoneTargetStageSelect.innerHTML = '';
      if (this.scenario && this.scenario.stages) {
        this.scenario.stages.forEach(s => {
          const opt = document.createElement('option');
          opt.value = s.id;
          opt.textContent = `${s.name || s.id} (${s.id})`;
          if (s.id === zone.targetStageId) opt.selected = true;
          this.dom.holdZoneTargetStageSelect.appendChild(opt);
        });
      }
      this.dom.holdZoneTargetStageSelect.value = zone.targetStageId || '';
    }

    if (this.dom.holdZoneTargetStageRow) {
      this.dom.holdZoneTargetStageRow.classList.toggle('hidden', zone.action !== 'jump_stage');
    }

    if (this.dom.holdZonePromptInput) {
      this.dom.holdZonePromptInput.value = zone.prompt || '';
    }

    const soundType = zone.holdSoundType || (zone.holdSound && zone.holdSound.type) || 'none';
    if (this.dom.holdSoundTypeSelect) this.dom.holdSoundTypeSelect.value = soundType;

    const soundFreq = zone.holdSoundFreq !== undefined ? zone.holdSoundFreq : ((zone.holdSound && zone.holdSound.frequency) || 440);
    if (this.dom.holdSoundFreqInput) this.dom.holdSoundFreqInput.value = soundFreq;
    if (this.dom.holdSoundFreqRow) this.dom.holdSoundFreqRow.classList.toggle('hidden', soundType !== 'sine' && soundType !== 'subbass');

    const soundFile = zone.holdSoundFile !== undefined ? zone.holdSoundFile : ((zone.holdSound && zone.holdSound.file) || '');
    if (this.dom.holdSoundFileInput) this.dom.holdSoundFileInput.value = soundFile;
    if (this.dom.holdSoundFileRow) this.dom.holdSoundFileRow.classList.toggle('hidden', soundType !== 'sample' && soundType !== 'voice');

    const soundGain = zone.holdSoundGain !== undefined ? zone.holdSoundGain : ((zone.holdSound && zone.holdSound.gain) || 0.7);
    if (this.dom.holdSoundGainSlider) this.dom.holdSoundGainSlider.value = soundGain;
    if (this.dom.holdSoundGainVal) this.dom.holdSoundGainVal.textContent = Math.round(soundGain * 100) + '%';

    if (this.dom.holdCompleteSoundSelect) {
      this.dom.holdCompleteSoundSelect.value = zone.completeSoundType || 'none';
    }

    if (this.dom.cueSelectionSummary) {
      this.dom.cueSelectionSummary.innerHTML = `<strong>HOLD ZONE: ${zone.name || zone.id}</strong> · Start: ${zone.startTime}s · Duration: ${zone.duration}s · Min Hold: ${minHold}s · Sound: ${soundType}`;
    }
  }

  deleteSelectedHoldZone() {
    const stage = this.getCurrentStage();
    if (!stage || !stage.holdZones || !this.selectedHoldZoneId) return;

    this.recordChange('Delete Hold Zone');
    stage.holdZones = stage.holdZones.filter(z => z.id !== this.selectedHoldZoneId);
    this.selectedHoldZoneId = null;
    this.selectedZoneType = null;
    this.renderTimeline();
    if (this.dom.holdZoneInspectorForm) this.dom.holdZoneInspectorForm.classList.add('hidden');
    if (this.dom.noCueSelectedNotice) this.dom.noCueSelectedNotice.classList.remove('hidden');
    this.saveDraft();
    this.showToast('Hold zone deleted.');
  }

  duplicateSelectedHoldZone() {
    const stage = this.getCurrentStage();
    const zone = this.getSelectedHoldZone();
    if (!stage || !zone) return;

    this.recordChange('Duplicate Hold Zone');
    const newZone = {
      ...JSON.parse(JSON.stringify(zone)),
      id: generateUniqueId('hzone'),
      name: `${zone.name || 'Hold Zone'} (Copy)`,
      startTime: Math.min(stage.timeoutSeconds - 1, (zone.startTime || 0) + 1.0)
    };

    stage.holdZones.push(newZone);
    this.selectHoldZone(newZone.id);
    this.renderTimeline();
    this.saveDraft();
    this.showToast(`Duplicated hold zone: ${newZone.name}`);
  }

  handleHoldZoneLeftResize(e, zone) {
    const startX = e ? e.clientX : 0;
    const initialStart = zone.startTime || 0;
    const initialDur = zone.duration || 2.0;
    const initialEnd = initialStart + initialDur;
    const snapshot = this._createSnapshot('Resize Hold Zone');

    const onMove = (moveEvt) => {
      const deltaX = moveEvt.clientX - startX;
      const deltaSec = deltaX / this.zoomPxPerSec;
      let newStart = Math.max(0, Math.round((initialStart + deltaSec) * 20) / 20);
      if (newStart >= initialEnd - 0.2) newStart = initialEnd - 0.2;
      let newDur = Math.round((initialEnd - newStart) * 20) / 20;

      zone.startTime = newStart;
      zone.duration = Math.max(0.2, newDur);
      this.updateHoldZoneInspector();
      this.renderTimeline();
    };

    const onUp = () => {
      if (zone.startTime !== initialStart || zone.duration !== initialDur) {
        this._pushSnapshotToUndo(snapshot);
      }
      this.saveDraft();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  handleHoldZoneRightResize(e, zone) {
    const startX = e ? e.clientX : 0;
    const initialDur = zone.duration || 2.0;
    const snapshot = this._createSnapshot('Resize Hold Zone');

    const onMove = (moveEvt) => {
      const deltaX = moveEvt.clientX - startX;
      const deltaDur = deltaX / this.zoomPxPerSec;
      let newDur = Math.max(0.2, Math.round((initialDur + deltaDur) * 20) / 20);

      zone.duration = newDur;
      this.updateHoldZoneInspector();
      this.renderTimeline();
    };

    const onUp = () => {
      if (zone.duration !== initialDur) {
        this._pushSnapshotToUndo(snapshot);
      }
      this.saveDraft();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  handleHoldZoneDrag(e, zone) {
    const startX = e ? e.clientX : 0;
    const initialStart = zone.startTime || 0;
    const stage = this.getCurrentStage();
    const snapshot = this._createSnapshot('Move Hold Zone');

    const onMove = (moveEvt) => {
      const deltaX = moveEvt.clientX - startX;
      const deltaSec = deltaX / this.zoomPxPerSec;
      let newStart = Math.max(0, Math.round((initialStart + deltaSec) * 20) / 20);
      if (stage && newStart > stage.timeoutSeconds - (zone.duration || 2.0)) {
        newStart = Math.max(0, stage.timeoutSeconds - (zone.duration || 2.0));
      }

      zone.startTime = newStart;
      this.updateHoldZoneInspector();
      this.renderTimeline();
    };

    const onUp = () => {
      if (zone.startTime !== initialStart) {
        this._pushSnapshotToUndo(snapshot);
      }
      this.saveDraft();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  async auditionHoldZone(zone) {
    if (!zone) return;
    await this.am.ensureRunning();
    const soundType = zone.holdSoundType || 'sine';
    const minHoldSec = zone.minHoldTime !== undefined ? zone.minHoldTime : 1.0;
    this.showToast(`Auditioning hold zone "${zone.name}" (${minHoldSec}s hold)...`);

    if (soundType !== 'none') {
      const voice = this.synth.startHoldSound({
        type: soundType,
        frequency: zone.holdSoundFreq || 440,
        file: zone.holdSoundFile || '',
        gain: zone.holdSoundGain !== undefined ? zone.holdSoundGain : 0.7,
        azimuth: 0,
        elevation: 0
      });

      setTimeout(() => {
        if (voice) {
          try { voice.stop(); } catch (e) {}
        }
        if (zone.completeSoundType && zone.completeSoundType !== 'none') {
          this.synth.playSine({ frequency: zone.completeSoundFreq || 880, duration: 0.35, gain: 0.7 });
        }
        this.showToast(`Hold audition complete: goal of ${minHoldSec}s reached!`);
      }, Math.min(2500, minHoldSec * 1000));
    } else {
      if (zone.completeSoundType && zone.completeSoundType !== 'none') {
        this.synth.playSine({ frequency: zone.completeSoundFreq || 880, duration: 0.35, gain: 0.7 });
      }
      this.showToast(`Auditioned silent hold zone: ${zone.name}`);
    }
  }

  updateSimpleDirectionHighlight(azimuth) {
    if (!this.dom.lblSimpleAzimuth) return;
    let label = `${azimuth}°`;
    if (azimuth === 0) label = 'Front (0°)';
    else if (azimuth === 90) label = 'Right (+90°)';
    else if (azimuth === -90) label = 'Left (-90°)';
    else if (azimuth === 180 || azimuth === -180) label = 'Behind (180°)';
    this.dom.lblSimpleAzimuth.textContent = label;

    document.querySelectorAll('.btn-simple-dir').forEach(btn => {
      const bAz = parseInt(btn.dataset.az);
      btn.classList.toggle('active', bAz === azimuth);
    });
  }

  // ===================================================================
  // Stages Management
  // ===================================================================

  getCurrentStage() {
    if (!this.scenario || !this.scenario.stages) return null;
    return this.scenario.stages[this.currentStageIndex] || null;
  }

  renderStagesList() {
    const container = this.dom.stagesList;
    container.innerHTML = '';

    if (!this.scenario || !this.scenario.stages) return;

    this.scenario.stages.forEach((stage, idx) => {
      const item = document.createElement('div');
      item.className = `stage-item ${idx === this.currentStageIndex ? 'active' : ''}`;
      item.dataset.stageIndex = idx;

      const cueCount = stage.cues ? stage.cues.length : 0;
      const hasResponse = stage.requireResponse;

      item.innerHTML = `
        <div class="stage-item-header">
          <span class="stage-item-title">${stage.name || `Stage ${idx + 1}`}</span>
          <span class="stage-item-id">#${stage.id}</span>
        </div>
        <div class="stage-item-meta">
          <span class="badge-tag">${stage.timeoutSeconds || 15}s</span>
          <span class="badge-tag">${cueCount} cues</span>
          ${hasResponse ? '<span class="badge-tag has-response">ONE BUTTON</span>' : ''}
        </div>
      `;

      item.addEventListener('click', () => {
        this.selectStage(idx);
      });

      container.appendChild(item);
    });

    this.updateStageInspector();
  }

  selectStage(index) {
    if (this.currentStageIndex === index) return;
    this.stopPlayback();
    this.currentStageIndex = index;
    this.selectedCueId = null;
    this.selectedTriggerZoneId = null;
    this.selectedHoldZoneId = null;
    this.selectedAnchorCue = null;
    this.renderStagesList();
    this.renderTimeline();
    this.drawRadar();
    if (this.selectedZoneType === 'expected') {
      this.updateExpectedResponseInspector();
    } else {
      this.selectedZoneType = null;
      this.updateCueInspector();
    }
  }

  addNewStage() {
    this.recordChange('Add Stage');
    const nextIdx = this.scenario.stages.length + 1;
    const newStage = {
      id: `stage_0${nextIdx}_sequence`,
      name: `Phase ${nextIdx}: Sequence Anomaly`,
      instructionVoice: '',
      instructionText: 'Remain focused. Press button immediately upon signal detection.',
      timeoutSeconds: 15.0,
      requireResponse: true,
      expectedResponseWindow: { minLatencyMs: 150, maxLatencyMs: 2500 },
      cues: [
        {
          id: `cue_${nextIdx}01`,
          name: '1000Hz Diagnostic Sine',
          time: 2.0,
          type: 'sine',
          frequency: 1000,
          duration: 0.8,
          azimuth: 0,
          elevation: 0,
          distance: 1.0,
          gain: 0.75,
          expectResponse: true
        }
      ]
    };

    this.scenario.stages.push(newStage);
    this.selectStage(this.scenario.stages.length - 1);
    this.saveDraft();
    this.showToast(`Added new stage: ${newStage.name}`);
  }

  duplicateCurrentStage() {
    const stage = this.getCurrentStage();
    if (!stage) return;

    this.recordChange('Duplicate Stage');
    const clone = JSON.parse(JSON.stringify(stage));
    clone.id = `${clone.id}_copy_${Math.random().toString(36).substring(2, 6)}`;
    clone.name = `${clone.name} (Copy)`;

    // Regenerate unique IDs for all cues in duplicated stage to prevent ID collisions
    if (clone.cues && Array.isArray(clone.cues)) {
      clone.cues.forEach((c) => {
        c.id = generateUniqueId('cue');
      });
    }

    this.scenario.stages.splice(this.currentStageIndex + 1, 0, clone);
    this.selectStage(this.currentStageIndex + 1);
    this.saveDraft();
    this.showToast('Duplicated stage with unique IDs.');
  }

  deleteCurrentStage() {
    if (this.scenario.stages.length <= 1) {
      alert('Cannot delete the only stage in the scenario.');
      return;
    }
    if (confirm(`Delete stage "${this.getCurrentStage().name}"?`)) {
      this.recordChange('Delete Stage');
      this.stopPlayback();
      this.scenario.stages.splice(this.currentStageIndex, 1);
      this.currentStageIndex = Math.max(0, this.currentStageIndex - 1);
      this.renderAll();
      this.saveDraft();
      this.showToast('Stage deleted.');
    }
  }

  updateStageInspector() {
    const stage = this.getCurrentStage();
    if (!stage) return;

    this.dom.lblActiveStageId.textContent = stage.id;
    this.dom.stageIdInput.value = stage.id || '';
    this.dom.stageNameInput.value = stage.name || '';
    this.dom.stageVoiceInput.value = stage.instructionVoice || '';
    this.dom.stageInstructionTextInput.value = stage.instructionText || '';
    this.dom.stageTimeoutInput.value = stage.timeoutSeconds || 15;

    const isZoneEnabled = this.isResponseZoneEnabled(stage);
    if (this.dom.stageRequireResponseInput) {
      this.dom.stageRequireResponseInput.checked = isZoneEnabled;
    }
    if (this.dom.stageResponseZoneEnabledInput) {
      this.dom.stageResponseZoneEnabledInput.checked = isZoneEnabled;
    }
    if (this.dom.btnStageToggleResponseZone) {
      this.dom.btnStageToggleResponseZone.textContent = isZoneEnabled ? 'DISABLE ZONE' : 'ADD / ENABLE ZONE';
      this.dom.btnStageToggleResponseZone.className = isZoneEnabled ? 'btn btn-xxs btn-danger full-width' : 'btn btn-xxs btn-success full-width';
    }
    if (this.dom.btnStageDisableResponseZone) {
      this.dom.btnStageDisableResponseZone.classList.toggle('hidden', !isZoneEnabled);
    }
    if (this.dom.btnStageEnableResponseZone) {
      this.dom.btnStageEnableResponseZone.classList.toggle('hidden', isZoneEnabled);
    }

    const minLat = stage.expectedResponseWindow ? stage.expectedResponseWindow.minLatencyMs : 150;
    const maxLat = stage.expectedResponseWindow ? stage.expectedResponseWindow.maxLatencyMs : 2500;
    if (this.dom.stageMinLatencyInput) {
      this.dom.stageMinLatencyInput.value = minLat;
      this.dom.stageMinLatencyInput.disabled = !isZoneEnabled;
    }
    if (this.dom.stageMaxLatencyInput) {
      this.dom.stageMaxLatencyInput.value = maxLat;
      this.dom.stageMaxLatencyInput.disabled = !isZoneEnabled;
    }

    this.dom.lblSpectatorStage.textContent = `STAGE ${this.currentStageIndex + 1} / ${this.scenario.stages.length}`;
  }

  // ===================================================================
  // Cue Selection & Inspector
  // ===================================================================

  getSelectedCue() {
    const stage = this.getCurrentStage();
    if (!stage || !stage.cues || !this.selectedCueId) return null;
    return stage.cues.find(c => c.id === this.selectedCueId) || null;
  }

  selectCue(cueId) {
    this.selectedCueId = cueId;
    this.selectedTriggerZoneId = null;
    this.selectedHoldZoneId = null;
    this.selectedZoneType = null;
    this.selectedAnchorCue = null;

    // Highlight timeline block
    document.querySelectorAll('.cue-block').forEach(b => {
      b.classList.toggle('selected', b.dataset.cueId === cueId);
    });
    document.querySelectorAll('.timeline-response-zone').forEach(rz => rz.classList.remove('selected'));
    document.querySelectorAll('.timeline-custom-trigger-zone').forEach(z => z.classList.remove('selected'));
    document.querySelectorAll('.timeline-hold-zone').forEach(hz => hz.classList.remove('selected'));

    if (this.dom.triggerZoneInspectorForm) this.dom.triggerZoneInspectorForm.classList.add('hidden');
    if (this.dom.holdZoneInspectorForm) this.dom.holdZoneInspectorForm.classList.add('hidden');
    if (this.dom.responseZoneInspectorForm) this.dom.responseZoneInspectorForm.classList.add('hidden');

    this.updateCueInspector();
    this.drawRadar();
  }

  addCueToCurrentStage(type = 'sine') {
    const stage = this.getCurrentStage();
    if (!stage) return;
    if (!stage.cues) stage.cues = [];
    this.recordChange(`Add ${type.toUpperCase()} Cue`);

    const cueCount = stage.cues.length + 1;
    const newCue = {
      id: generateUniqueId('cue'),
      name: `${type.toUpperCase()} Cue ${cueCount}`,
      time: Math.min(stage.timeoutSeconds - 1, Math.round(this.playheadTime * 10) / 10),
      type,
      duration: type === 'shepard' ? 4.0 : (type === 'subbass' ? 3.0 : 0.8),
      azimuth: 0,
      elevation: 0,
      distance: 1.0,
      gain: 0.75,
      expectResponse: this.isResponseZoneEnabled(stage) && type === 'sine'
    };

    if (type === 'sine') {
      newCue.frequency = 1000;
    } else if (type === 'shepard') {
      newCue.direction = 'ascending';
      newCue.baseFreq = 160;
      newCue.rate = 1.0;
    } else if (type === 'subbass') {
      newCue.frequency = 42;
      newCue.pulseRate = 2.5;
    } else if (type === 'noise') {
      newCue.type = 'noise';
      newCue.filter = 'bandpass';
      newCue.centerFreq = 2000;
      newCue.q = 3.5;
    } else if (type === 'sample') {
      newCue.file = 'assets/audio/foley/whisper_behind.mp3';
      newCue.azimuth = 180;
    } else if (type === 'trigger') {
      newCue.name = '⚡ Stage Jump Cue';
      newCue.duration = 0.5;
      newCue.targetStageId = this.getNextStageId();
      newCue.triggerCondition = 'immediate';
      newCue.triggerAction = 'jump_stage';
      newCue.expectResponse = false;
    }

    stage.cues.push(newCue);
    this.selectCue(newCue.id);
    this.renderTimeline();
    this.renderStagesList();
    this.drawRadar();
    this.saveDraft();
    this.showToast(`Added ${type.toUpperCase()} cue.`);
  }

  deleteSelectedCue() {
    const stage = this.getCurrentStage();
    if (!stage || !this.selectedCueId) return;

    this.recordChange('Delete Cue');
    stage.cues = stage.cues.filter(c => c.id !== this.selectedCueId);
    this.selectedCueId = null;
    this.renderTimeline();
    this.renderStagesList();
    this.drawRadar();
    this.updateCueInspector();
    this.saveDraft();
    this.showToast('Cue removed.');
  }

  duplicateSelectedCue() {
    const cue = this.getSelectedCue();
    if (!cue) return;
    const stage = this.getCurrentStage();

    this.recordChange('Duplicate Cue');
    const clone = JSON.parse(JSON.stringify(cue));
    clone.id = generateUniqueId('cue');
    clone.name = `${cue.name} (Copy)`;
    clone.time = Math.min(stage.timeoutSeconds - (clone.duration || 1), (cue.time || 0) + 1.0);

    stage.cues.push(clone);
    this.selectCue(clone.id);
    this.renderTimeline();
    this.renderStagesList();
    this.drawRadar();
    this.saveDraft();
    this.showToast('Cue duplicated.');
  }

  updateCueInspector() {
    const cue = this.getSelectedCue();
    const noSelection = this.dom.noCueSelectedNotice;
    const form = this.dom.cueInspectorForm;

    if (!cue) {
      form.classList.add('hidden');
      if (this.selectedZoneType !== 'expected' && this.selectedZoneType !== 'custom') {
        noSelection.classList.remove('hidden');
        this.dom.cueSelectionSummary.innerHTML = '<span class="dim">No cue selected. Click a cue block to edit.</span>';
      }
      return;
    }

    noSelection.classList.add('hidden');
    form.classList.remove('hidden');
    if (this.dom.responseZoneInspectorForm) this.dom.responseZoneInspectorForm.classList.add('hidden');
    if (this.dom.triggerZoneInspectorForm) this.dom.triggerZoneInspectorForm.classList.add('hidden');

    this.dom.cueSelectionSummary.innerHTML = `<strong>${cue.name || cue.id}</strong> [${cue.type.toUpperCase()}] · Start: ${cue.time}s · Duration: ${cue.duration}s · Azimuth: ${cue.azimuth}°`;

    this.dom.lblCueTypeBadge.textContent = (cue.type || 'sine').toUpperCase();
    this.dom.cueNameInput.value = cue.name || cue.id;
    this.dom.cueTypeSelect.value = cue.type || 'sine';

    // Toggle specific groups
    this.dom.sineParamsGroup.classList.toggle('hidden', cue.type !== 'sine');
    this.dom.shepardParamsGroup.classList.toggle('hidden', cue.type !== 'shepard');
    this.dom.subbassParamsGroup.classList.toggle('hidden', cue.type !== 'subbass');
    this.dom.noiseParamsGroup.classList.toggle('hidden', cue.type !== 'noise');
    this.dom.sampleParamsGroup.classList.toggle('hidden', cue.type !== 'sample');
    if (this.dom.triggerParamsGroup) {
      this.dom.triggerParamsGroup.classList.toggle('hidden', cue.type !== 'trigger');
    }

    // Populate type values
    if (cue.type === 'sine') {
      const f = cue.frequency || 1000;
      this.dom.sineFreqSlider.value = f;
      this.dom.lblSineFreq.textContent = `${f} Hz`;
    } else if (cue.type === 'shepard') {
      this.dom.shepardDirectionSelect.value = cue.direction || 'ascending';
      this.dom.shepardBaseFreqInput.value = cue.baseFreq || 140;
      this.dom.shepardRateSlider.value = cue.rate || 1.0;
      this.dom.lblShepardRate.textContent = `${cue.rate || 1.0}x`;
    } else if (cue.type === 'subbass') {
      this.dom.subbassFreqInput.value = cue.frequency || 40;
      this.dom.subbassPulseInput.value = cue.pulseRate || 2.0;
    } else if (cue.type === 'noise') {
      this.dom.noiseFilterSelect.value = cue.filter || 'bandpass';
      this.dom.noiseCenterFreqInput.value = cue.centerFreq || 2000;
    } else if (cue.type === 'sample') {
      this.dom.sampleFileInput.value = cue.file || '';
    } else if (cue.type === 'trigger') {
      if (this.dom.triggerTargetStageSelect) {
        this.dom.triggerTargetStageSelect.innerHTML = '';
        if (this.scenario && this.scenario.stages) {
          this.scenario.stages.forEach(s => {
            const opt = document.createElement('option');
            opt.value = s.id;
            opt.textContent = `${s.name || s.id} (${s.id})`;
            if (s.id === cue.targetStageId) opt.selected = true;
            this.dom.triggerTargetStageSelect.appendChild(opt);
          });
        }
        this.dom.triggerTargetStageSelect.value = cue.targetStageId || '';
      }
      if (this.dom.triggerConditionSelect) {
        this.dom.triggerConditionSelect.value = cue.triggerCondition || 'immediate';
      }
      if (this.dom.triggerActionInput) {
        this.dom.triggerActionInput.value = cue.triggerAction || 'jump_stage';
      }
    }

    // Common spatial & timing
    this.dom.cueTimeInput.value = cue.time !== undefined ? cue.time : 0;
    this.dom.cueDurationInput.value = cue.duration || 0.8;
    this.dom.cueAzimuthSlider.value = cue.azimuth || 0;
    this.dom.lblAzimuthVal.textContent = `${cue.azimuth || 0}°`;
    this.dom.cueElevationInput.value = cue.elevation || 0;
    this.dom.cueDistanceInput.value = cue.distance !== undefined ? cue.distance : 1.0;
    this.dom.cueGainSlider.value = cue.gain !== undefined ? cue.gain : 0.75;
    this.dom.lblCueGain.textContent = `${Math.round((cue.gain || 0.75) * 100)}%`;
    this.dom.cueExpectResponseCheckbox.checked = Boolean(cue.expectResponse);

    this.updateSimpleDirectionHighlight(cue.azimuth);
  }

  bindCueInspectorEvents() {
    this.dom.cueNameInput.addEventListener('input', (e) => {
      const cue = this.getSelectedCue();
      if (cue) { cue.name = e.target.value; this.renderTimeline(); this.drawRadar(); this.saveDraft(); }
    });

    this.dom.cueTypeSelect.addEventListener('change', (e) => {
      const cue = this.getSelectedCue();
      if (cue) {
        cue.type = e.target.value;
        if (cue.type === 'trigger') {
          cue.targetStageId = cue.targetStageId || this.getNextStageId();
          cue.triggerCondition = cue.triggerCondition || 'immediate';
          cue.triggerAction = cue.triggerAction || 'jump_stage';
          cue.expectResponse = false;
        } else if (cue.type === 'sine' && !cue.frequency) {
          cue.frequency = 1000;
        }
        this.updateCueInspector();
        this.renderTimeline();
        this.drawRadar();
        this.saveDraft();
      }
    });

    // Sine Frequency
    this.dom.sineFreqSlider.addEventListener('input', (e) => {
      const cue = this.getSelectedCue();
      if (cue) {
        cue.frequency = parseInt(e.target.value);
        this.dom.lblSineFreq.textContent = `${cue.frequency} Hz`;
        this.renderTimeline();
        this.saveDraft();
      }
    });
    document.querySelectorAll('.btn-freq-preset').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const cue = this.getSelectedCue();
        if (cue) {
          this.recordChange('Set Frequency Preset');
          const f = parseInt(e.currentTarget.dataset.freq);
          cue.frequency = f;
          this.dom.sineFreqSlider.value = f;
          this.dom.lblSineFreq.textContent = `${f} Hz`;
          this.renderTimeline();
          this.saveDraft();
        }
      });
    });

    // Shepard controls
    this.dom.shepardDirectionSelect.addEventListener('change', (e) => {
      const cue = this.getSelectedCue();
      if (cue) { cue.direction = e.target.value; this.saveDraft(); }
    });
    this.dom.shepardBaseFreqInput.addEventListener('change', (e) => {
      const cue = this.getSelectedCue();
      if (cue) { cue.baseFreq = parseInt(e.target.value) || 140; this.saveDraft(); }
    });
    this.dom.shepardRateSlider.addEventListener('input', (e) => {
      const cue = this.getSelectedCue();
      if (cue) {
        cue.rate = parseFloat(e.target.value);
        this.dom.lblShepardRate.textContent = `${cue.rate}x`;
        this.saveDraft();
      }
    });

    // Sub-bass controls
    this.dom.subbassFreqInput.addEventListener('change', (e) => {
      const cue = this.getSelectedCue();
      if (cue) { cue.frequency = parseInt(e.target.value) || 40; this.saveDraft(); }
    });
    this.dom.subbassPulseInput.addEventListener('change', (e) => {
      const cue = this.getSelectedCue();
      if (cue) { cue.pulseRate = parseFloat(e.target.value) || 2.0; this.saveDraft(); }
    });

    // Noise controls
    this.dom.noiseFilterSelect.addEventListener('change', (e) => {
      const cue = this.getSelectedCue();
      if (cue) { cue.filter = e.target.value; this.saveDraft(); }
    });
    this.dom.noiseCenterFreqInput.addEventListener('change', (e) => {
      const cue = this.getSelectedCue();
      if (cue) { cue.centerFreq = parseInt(e.target.value) || 2000; this.saveDraft(); }
    });

    // Sample file
    this.dom.sampleFileInput.addEventListener('input', (e) => {
      const cue = this.getSelectedCue();
      if (cue) { cue.file = e.target.value; this.saveDraft(); }
    });

    // Trigger cue inspector inputs
    if (this.dom.triggerTargetStageSelect) {
      this.dom.triggerTargetStageSelect.addEventListener('change', (e) => {
        const cue = this.getSelectedCue();
        if (cue) { cue.targetStageId = e.target.value; this.renderTimeline(); this.saveDraft(); }
      });
    }
    if (this.dom.triggerConditionSelect) {
      this.dom.triggerConditionSelect.addEventListener('change', (e) => {
        const cue = this.getSelectedCue();
        if (cue) { cue.triggerCondition = e.target.value; this.renderTimeline(); this.saveDraft(); }
      });
    }
    if (this.dom.triggerActionInput) {
      this.dom.triggerActionInput.addEventListener('input', (e) => {
        const cue = this.getSelectedCue();
        if (cue) { cue.triggerAction = e.target.value; this.saveDraft(); }
      });
    }

    // Custom Trigger Zone inspector inputs
    if (this.dom.zoneNameInput) {
      this.dom.zoneNameInput.addEventListener('input', (e) => {
        const zone = this.getSelectedTriggerZone();
        if (zone) { zone.name = e.target.value; this.renderTimeline(); this.saveDraft(); }
      });
    }
    if (this.dom.zoneActionSelect) {
      this.dom.zoneActionSelect.addEventListener('change', (e) => {
        const zone = this.getSelectedTriggerZone();
        if (zone) {
          zone.action = e.target.value;
          if (this.dom.zoneTargetStageRow) {
            this.dom.zoneTargetStageRow.classList.toggle('hidden', zone.action !== 'jump_stage');
          }
          this.renderTimeline();
          this.saveDraft();
        }
      });
    }
    if (this.dom.zoneStartTimeInput) {
      this.dom.zoneStartTimeInput.addEventListener('change', (e) => {
        const zone = this.getSelectedTriggerZone();
        if (zone) {
          zone.startTime = Math.max(0, parseFloat(e.target.value) || 0);
          this.renderTimeline();
          this.saveDraft();
        }
      });
    }
    if (this.dom.zoneDurationInput) {
      this.dom.zoneDurationInput.addEventListener('change', (e) => {
        const zone = this.getSelectedTriggerZone();
        if (zone) {
          zone.duration = Math.max(0.2, parseFloat(e.target.value) || 1.0);
          this.renderTimeline();
          this.saveDraft();
        }
      });
    }
    if (this.dom.zoneTargetStageSelect) {
      this.dom.zoneTargetStageSelect.addEventListener('change', (e) => {
        const zone = this.getSelectedTriggerZone();
        if (zone) {
          zone.targetStageId = e.target.value;
          this.renderTimeline();
          this.saveDraft();
        }
      });
    }
    if (this.dom.zonePromptInput) {
      this.dom.zonePromptInput.addEventListener('input', (e) => {
        const zone = this.getSelectedTriggerZone();
        if (zone) {
          zone.prompt = e.target.value;
          this.saveDraft();
        }
      });
    }
    if (this.dom.btnAuditionTriggerZone) {
      this.dom.btnAuditionTriggerZone.addEventListener('click', async () => {
        const zone = this.getSelectedTriggerZone();
        if (zone) {
          await this.am.ensureRunning();
          this.synth.playCue({ type: 'trigger', frequency: 1200, duration: 0.15, gain: 0.4 });
          this.showToast(`Auditioned zone "${zone.name}". Action: ${zone.action}`);
        }
      });
    }
    if (this.dom.btnDeleteTriggerZone) {
      this.dom.btnDeleteTriggerZone.addEventListener('click', () => {
        this.deleteSelectedTriggerZone();
      });
    }

    // Custom Hold Zone inspector inputs
    if (this.dom.holdZoneNameInput) {
      this.dom.holdZoneNameInput.addEventListener('input', (e) => {
        const zone = this.getSelectedHoldZone();
        if (zone) { zone.name = e.target.value; this.renderTimeline(); this.saveDraft(); }
      });
    }
    if (this.dom.holdZoneActionSelect) {
      this.dom.holdZoneActionSelect.addEventListener('change', (e) => {
        const zone = this.getSelectedHoldZone();
        if (zone) {
          zone.action = e.target.value;
          if (this.dom.holdZoneTargetStageRow) {
            this.dom.holdZoneTargetStageRow.classList.toggle('hidden', zone.action !== 'jump_stage');
          }
          this.renderTimeline();
          this.saveDraft();
        }
      });
    }
    if (this.dom.holdZoneStartTimeInput) {
      this.dom.holdZoneStartTimeInput.addEventListener('change', (e) => {
        const zone = this.getSelectedHoldZone();
        if (zone) {
          zone.startTime = Math.max(0, parseFloat(e.target.value) || 0);
          this.renderTimeline();
          this.saveDraft();
        }
      });
    }
    if (this.dom.holdZoneDurationInput) {
      this.dom.holdZoneDurationInput.addEventListener('change', (e) => {
        const zone = this.getSelectedHoldZone();
        if (zone) {
          zone.duration = Math.max(0.2, parseFloat(e.target.value) || 1.0);
          this.renderTimeline();
          this.saveDraft();
        }
      });
    }
    const handleHoldZoneMinHold = (e) => {
      const zone = this.getSelectedHoldZone();
      if (zone) {
        const val = Math.max(0.1, parseFloat(e.target.value) || 1.0);
        zone.minHoldTime = val;
        zone.minHoldMs = Math.round(val * 1000);
        if (this.dom.lblHoldZoneMinHoldMs) {
          this.dom.lblHoldZoneMinHoldMs.textContent = `${zone.minHoldMs} ms`;
        }
        this.renderTimeline();
        this.saveDraft();
      }
    };
    if (this.dom.holdZoneMinHoldInput) {
      this.dom.holdZoneMinHoldInput.addEventListener('input', handleHoldZoneMinHold);
      this.dom.holdZoneMinHoldInput.addEventListener('change', handleHoldZoneMinHold);
    }
    if (this.dom.holdZoneTargetStageSelect) {
      this.dom.holdZoneTargetStageSelect.addEventListener('change', (e) => {
        const zone = this.getSelectedHoldZone();
        if (zone) {
          zone.targetStageId = e.target.value;
          this.renderTimeline();
          this.saveDraft();
        }
      });
    }
    if (this.dom.holdZonePromptInput) {
      this.dom.holdZonePromptInput.addEventListener('input', (e) => {
        const zone = this.getSelectedHoldZone();
        if (zone) {
          zone.prompt = e.target.value;
          this.saveDraft();
        }
      });
    }
    if (this.dom.holdSoundTypeSelect) {
      this.dom.holdSoundTypeSelect.addEventListener('change', (e) => {
        const zone = this.getSelectedHoldZone();
        if (zone) {
          zone.holdSoundType = e.target.value;
          if (this.dom.holdSoundFreqRow) {
            this.dom.holdSoundFreqRow.classList.toggle('hidden', zone.holdSoundType !== 'sine' && zone.holdSoundType !== 'subbass');
          }
          if (this.dom.holdSoundFileRow) {
            this.dom.holdSoundFileRow.classList.toggle('hidden', zone.holdSoundType !== 'sample' && zone.holdSoundType !== 'voice');
          }
          this.renderTimeline();
          this.saveDraft();
        }
      });
    }
    if (this.dom.holdSoundFreqInput) {
      this.dom.holdSoundFreqInput.addEventListener('input', (e) => {
        const zone = this.getSelectedHoldZone();
        if (zone) {
          zone.holdSoundFreq = Math.max(20, parseFloat(e.target.value) || 440);
          this.saveDraft();
        }
      });
    }
    if (this.dom.holdSoundFileInput) {
      this.dom.holdSoundFileInput.addEventListener('input', (e) => {
        const zone = this.getSelectedHoldZone();
        if (zone) {
          zone.holdSoundFile = e.target.value;
          this.saveDraft();
        }
      });
    }
    if (this.dom.holdSoundGainSlider) {
      this.dom.holdSoundGainSlider.addEventListener('input', (e) => {
        const zone = this.getSelectedHoldZone();
        if (zone) {
          zone.holdSoundGain = parseFloat(e.target.value) || 0.7;
          if (this.dom.holdSoundGainVal) {
            this.dom.holdSoundGainVal.textContent = Math.round(zone.holdSoundGain * 100) + '%';
          }
          this.saveDraft();
        }
      });
    }
    if (this.dom.holdCompleteSoundSelect) {
      this.dom.holdCompleteSoundSelect.addEventListener('change', (e) => {
        const zone = this.getSelectedHoldZone();
        if (zone) {
          zone.completeSoundType = e.target.value;
          this.saveDraft();
        }
      });
    }
    if (this.dom.btnAuditionHoldZone) {
      this.dom.btnAuditionHoldZone.addEventListener('click', () => {
        const zone = this.getSelectedHoldZone();
        if (zone) {
          this.auditionHoldZone(zone);
        }
      });
    }
    if (this.dom.btnDeleteHoldZone) {
      this.dom.btnDeleteHoldZone.addEventListener('click', () => {
        this.deleteSelectedHoldZone();
      });
    }

    // Timing inputs
    this.dom.cueTimeInput.addEventListener('change', (e) => {
      const cue = this.getSelectedCue();
      if (cue) {
        cue.time = Math.max(0, parseFloat(e.target.value) || 0);
        this.renderTimeline();
        this.saveDraft();
      }
    });
    this.dom.cueDurationInput.addEventListener('change', (e) => {
      const cue = this.getSelectedCue();
      if (cue) {
        cue.duration = Math.max(0.1, parseFloat(e.target.value) || 0.8);
        this.renderTimeline();
        this.saveDraft();
      }
    });

    // Azimuth slider & presets
    this.dom.cueAzimuthSlider.addEventListener('input', (e) => {
      const cue = this.getSelectedCue();
      if (cue) {
        cue.azimuth = parseInt(e.target.value);
        this.dom.lblAzimuthVal.textContent = `${cue.azimuth}°`;
        this.updateSimpleDirectionHighlight(cue.azimuth);
        this.drawRadar();
        this.renderTimeline();
        this.saveDraft();
      }
    });
    document.querySelectorAll('.btn-az-preset').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const cue = this.getSelectedCue();
        if (cue) {
          this.recordChange('Set Direction Preset');
          const az = parseInt(e.currentTarget.dataset.az);
          cue.azimuth = az;
          this.dom.cueAzimuthSlider.value = az;
          this.dom.lblAzimuthVal.textContent = `${az}°`;
          this.updateSimpleDirectionHighlight(az);
          this.drawRadar();
          this.renderTimeline();
          this.saveDraft();
        }
      });
    });

    // Elevation & Distance
    this.dom.cueElevationInput.addEventListener('change', (e) => {
      const cue = this.getSelectedCue();
      if (cue) { cue.elevation = parseInt(e.target.value) || 0; this.saveDraft(); }
    });
    this.dom.cueDistanceInput.addEventListener('change', (e) => {
      const cue = this.getSelectedCue();
      if (cue) {
        cue.distance = Math.max(0.2, parseFloat(e.target.value) || 1.0);
        this.drawRadar();
        this.saveDraft();
      }
    });

    // Gain & Response
    this.dom.cueGainSlider.addEventListener('input', (e) => {
      const cue = this.getSelectedCue();
      if (cue) {
        cue.gain = parseFloat(e.target.value);
        this.dom.lblCueGain.textContent = `${Math.round(cue.gain * 100)}%`;
        this.saveDraft();
      }
    });
    this.dom.cueExpectResponseCheckbox.addEventListener('change', (e) => {
      const cue = this.getSelectedCue();
      const stage = this.getCurrentStage();
      if (cue) {
        const isChecked = e.target.checked;
        this.recordChange(isChecked ? 'Enable Cue Expected Response' : 'Disable Cue Expected Response');
        cue.expectResponse = isChecked;

        if (isChecked && stage) {
          stage.requireResponse = true;
          if (stage.expectedResponseWindow) {
            stage.expectedResponseWindow.enabled = true;
          } else {
            stage.expectedResponseWindow = { minLatencyMs: 150, maxLatencyMs: 2500, enabled: true };
          }
          if (this.dom.stageRequireResponseInput) this.dom.stageRequireResponseInput.checked = true;
          if (this.dom.stageResponseZoneEnabledInput) this.dom.stageResponseZoneEnabledInput.checked = true;
          if (this.dom.respZoneRequireCheckbox) this.dom.respZoneRequireCheckbox.checked = true;
          if (this.dom.respZoneEnabledCheckbox) this.dom.respZoneEnabledCheckbox.checked = true;
          if (this.dom.stageMinLatencyInput) this.dom.stageMinLatencyInput.disabled = false;
          if (this.dom.stageMaxLatencyInput) this.dom.stageMaxLatencyInput.disabled = false;
        } else if (!isChecked && stage) {
          if (this.selectedZoneType === 'expected' && this.selectedAnchorCue && this.selectedAnchorCue.id === cue.id) {
            this.selectedAnchorCue = null;
          }
        }

        this.updateStageInspector();
        this.updateExpectedResponseInspector();
        this.renderTimeline();
        this.renderStagesList();
        this.saveDraft();
      }
    });

    // Inspector Action Buttons
    this.dom.btnAuditionCue.addEventListener('click', async () => {
      await this.am.ensureRunning();
      const cue = this.getSelectedCue();
      if (cue) {
        this.synth.playCue(cue);
      }
    });
    this.dom.btnDuplicateCue.addEventListener('click', () => {
      this.duplicateSelectedCue();
    });
    this.dom.btnDeleteCue.addEventListener('click', () => {
      this.deleteSelectedCue();
    });

    // Expected Response Zone Inspector Bindings
    if (this.dom.respZoneMinLatencyInput) {
      const handleRespMinChange = (e) => {
        const stage = this.getCurrentStage();
        if (stage) {
          if (!stage.expectedResponseWindow) stage.expectedResponseWindow = {};
          const minLat = Math.max(50, parseInt(e.target.value) || 150);
          stage.expectedResponseWindow.minLatencyMs = minLat;
          if (this.dom.stageMinLatencyInput) this.dom.stageMinLatencyInput.value = minLat;
          this.updateExpectedResponseInspector();
          this.renderTimeline();
          this.saveDraft();
        }
      };
      this.dom.respZoneMinLatencyInput.addEventListener('change', handleRespMinChange);
      this.dom.respZoneMinLatencyInput.addEventListener('input', handleRespMinChange);
    }
    if (this.dom.respZoneMaxLatencyInput) {
      const handleRespMaxChange = (e) => {
        const stage = this.getCurrentStage();
        if (stage) {
          if (!stage.expectedResponseWindow) stage.expectedResponseWindow = {};
          const maxLat = Math.max(100, parseInt(e.target.value) || 2500);
          stage.expectedResponseWindow.maxLatencyMs = maxLat;
          if (this.dom.stageMaxLatencyInput) this.dom.stageMaxLatencyInput.value = maxLat;
          this.updateExpectedResponseInspector();
          this.renderTimeline();
          this.saveDraft();
        }
      };
      this.dom.respZoneMaxLatencyInput.addEventListener('change', handleRespMaxChange);
      this.dom.respZoneMaxLatencyInput.addEventListener('input', handleRespMaxChange);
    }
    if (this.dom.respZoneToleranceSlider) {
      this.dom.respZoneToleranceSlider.addEventListener('input', (e) => {
        const stage = this.getCurrentStage();
        if (stage && stage.expectedResponseWindow) {
          const minLat = stage.expectedResponseWindow.minLatencyMs !== undefined ? stage.expectedResponseWindow.minLatencyMs : 150;
          const tol = parseInt(e.target.value) || 2350;
          const maxLat = minLat + tol;
          stage.expectedResponseWindow.maxLatencyMs = maxLat;
          if (this.dom.stageMaxLatencyInput) this.dom.stageMaxLatencyInput.value = maxLat;
          if (this.dom.respZoneMaxLatencyInput) this.dom.respZoneMaxLatencyInput.value = maxLat;
          if (this.dom.lblRespZoneTolerance) this.dom.lblRespZoneTolerance.textContent = `${tol} ms`;
          this.renderTimeline();
          this.saveDraft();
        }
      });
    }
    const handleRespZoneToggleChange = (e) => {
      this.setResponseZoneEnabled(e.target.checked, true);
    };
    if (this.dom.respZoneRequireCheckbox) {
      this.dom.respZoneRequireCheckbox.addEventListener('change', handleRespZoneToggleChange);
    }
    if (this.dom.respZoneEnabledCheckbox) {
      this.dom.respZoneEnabledCheckbox.addEventListener('change', handleRespZoneToggleChange);
    }
    if (this.dom.btnToggleResponseZone) {
      this.dom.btnToggleResponseZone.addEventListener('click', () => {
        this.setResponseZoneEnabled(!this.isResponseZoneEnabled(), true);
      });
    }
    if (this.dom.btnDisableResponseZone) {
      this.dom.btnDisableResponseZone.addEventListener('click', () => {
        this.setResponseZoneEnabled(false, true);
      });
    }
    if (this.dom.btnRemoveResponseZone) {
      this.dom.btnRemoveResponseZone.addEventListener('click', () => {
        this.setResponseZoneEnabled(false, true);
      });
    }
    if (this.dom.btnDeleteResponseZone) {
      this.dom.btnDeleteResponseZone.addEventListener('click', () => {
        if (this.isResponseZoneEnabled()) {
          this.deleteSelectedResponseZone();
        } else {
          this.setResponseZoneEnabled(true, true);
        }
      });
    }
    if (this.dom.btnEnableResponseZone) {
      this.dom.btnEnableResponseZone.addEventListener('click', () => {
        this.setResponseZoneEnabled(true, true);
      });
    }
    if (this.dom.btnAuditionResponseZone) {
      this.dom.btnAuditionResponseZone.addEventListener('click', async () => {
        const stage = this.getCurrentStage();
        if (stage && stage.expectedResponseWindow) {
          await this.am.ensureRunning();
          this.synth.playSine({ frequency: 880, duration: 0.1, gain: 0.3 });
          const minDelay = (stage.expectedResponseWindow.minLatencyMs || 150) / 1000;
          const maxDelay = (stage.expectedResponseWindow.maxLatencyMs || 2500) / 1000;
          setTimeout(() => {
            this.synth.playSine({ frequency: 1760, duration: 0.08, gain: 0.4 });
          }, minDelay * 1000);
          setTimeout(() => {
            this.synth.playSine({ frequency: 440, duration: 0.15, gain: 0.3 });
          }, maxDelay * 1000);
          this.showToast(`Auditioning response window (${stage.expectedResponseWindow.minLatencyMs}ms - ${stage.expectedResponseWindow.maxLatencyMs}ms)`);
        }
      });
    }
  }

  // ===================================================================
  // Single-Button Hardware Simulator Console
  // ===================================================================

  bindHardwareButtonSimulator() {
    const btn = this.dom.btnHardwareSimulator;

    btn.addEventListener('mousedown', () => {
      this.button.triggerPress();
      btn.classList.add('pressed');
    });

    window.addEventListener('mouseup', () => {
      if (this.button.isPressed) {
        this.button.triggerRelease();
        btn.classList.remove('pressed');
      }
    });

    // Wire callbacks from SingleButton
    this.button.onPress((event) => {
      btn.classList.add('pressed');
      this.dom.lblPressCount.textContent = event.pressCount;

      const stage = this.getCurrentStage();

      // Check if press triggered during playback in a stage trigger cue (on_response) or inside a custom trigger zone
      if (this.isPlaying && stage) {
        const triggerCue = stage.cues ? stage.cues.find(c =>
          c.type === 'trigger' &&
          c.triggerCondition === 'on_response' &&
          this.playheadTime >= c.time &&
          this.playheadTime <= (c.time + (c.duration || 0.5))
        ) : null;

        if (triggerCue && triggerCue.targetStageId) {
          this.setReactionStatus('TRIGGER PASS', `Stage jump to ${triggerCue.targetStageId}`);
          this.showToast(`Trigger Cue activated: jumping to ${triggerCue.targetStageId}`);
          this.jumpToStage(triggerCue.targetStageId);
          return;
        }

        const activeZone = stage.triggerZones ? stage.triggerZones.find(z =>
          this.playheadTime >= z.startTime &&
          this.playheadTime <= (z.startTime + z.duration)
        ) : null;

        if (activeZone) {
          if (activeZone.action === 'jump_stage' && activeZone.targetStageId) {
            this.setReactionStatus('ZONE TRIGGERED', `Zone '${activeZone.name}' jumped to ${activeZone.targetStageId}`);
            this.showToast(`Zone triggered: jumping to ${activeZone.targetStageId}`);
            this.jumpToStage(activeZone.targetStageId);
            return;
          } else if (activeZone.action === 'require_silence') {
            this.setReactionStatus('SILENCE BREACH', `Pressed during silence zone "${activeZone.name}"`);
            this.showToast(`Zone violation: pressed during silence zone "${activeZone.name}"`);
            return;
          } else {
            this.setReactionStatus('ZONE PASS', `Zone '${activeZone.name}' interaction captured`);
            this.showToast(`Trigger zone "${activeZone.name}" pressed`);
            return;
          }
        }

        const activeHoldZone = stage.holdZones ? stage.holdZones.find(z =>
          this.playheadTime >= z.startTime &&
          this.playheadTime <= (z.startTime + z.duration)
        ) : null;

        if (activeHoldZone) {
          this.currentActiveHoldZone = activeHoldZone;
          this.activeHoldStartTime = event.timestamp;
          this.activeHoldSuccess = false;
          const minHoldSec = activeHoldZone.minHoldTime !== undefined ? activeHoldZone.minHoldTime : (activeHoldZone.minHoldMs ? activeHoldZone.minHoldMs / 1000 : 1.0);
          const minHoldMs = Math.round(minHoldSec * 1000);

          if (activeHoldZone.holdSoundType && activeHoldZone.holdSoundType !== 'none') {
            this.activeHoldSoundVoice = this.synth.startHoldSound({
              type: activeHoldZone.holdSoundType,
              frequency: activeHoldZone.holdSoundFreq || 440,
              file: activeHoldZone.holdSoundFile || '',
              gain: activeHoldZone.holdSoundGain !== undefined ? activeHoldZone.holdSoundGain : 0.7,
              azimuth: 0,
              elevation: 0
            });
          }

          this.dom.reactionMetricVal.textContent = 'HOLDING...';
          this.setReactionStatus('HOLDING...', `Holding button in "${activeHoldZone.name}" (goal: ${minHoldMs}ms)`);

          this.activeHoldCompletionTimer = setTimeout(() => {
            if (this.button.isPressed && this.currentActiveHoldZone === activeHoldZone) {
              this.activeHoldSuccess = true;
              this.qualifiedHoldCount++;
              this.dom.reactionMetricVal.textContent = 'HOLD QUALIFIED';
              this.setReactionStatus('HOLD PASS', `Qualified hold reached in "${activeHoldZone.name}" (${minHoldMs}ms)`);
              this.showToast(`Hold goal achieved: ${activeHoldZone.name}`);

              if (activeHoldZone.completeSoundType && activeHoldZone.completeSoundType !== 'none') {
                this.synth.playSine({ frequency: activeHoldZone.completeSoundFreq || 880, duration: 0.35, gain: 0.7 });
              }
              if (activeHoldZone.action === 'jump_stage' && activeHoldZone.targetStageId) {
                this.jumpToStage(activeHoldZone.targetStageId);
              }
            }
          }, minHoldMs);

          return;
        }
      }

      if (!this.isResponseZoneEnabled(stage)) {
        if (event.latency !== null) {
          const ms = Math.round(event.latency);
          this.dom.reactionMetricVal.textContent = `${ms} ms`;
          this.setReactionStatus('LOGGED (ZONE DISABLED)', `Prompt reaction registered (${ms}ms) — response requirement disabled`);
        } else {
          this.dom.reactionMetricVal.textContent = 'OPTIONAL PRESS';
          this.setReactionStatus('PRESS (NO PENALTY)', 'Button pressed — response zone is disabled for this stage');
        }
        return;
      }

      if (event.latency !== null) {
        const ms = Math.round(event.latency);
        this.dom.reactionMetricVal.textContent = `${ms} ms`;

        // Check if within stage expected window
        const minLat = stage && stage.expectedResponseWindow ? stage.expectedResponseWindow.minLatencyMs : 150;
        const maxLat = stage && stage.expectedResponseWindow ? stage.expectedResponseWindow.maxLatencyMs : 2500;

        if (ms >= minLat && ms <= maxLat) {
          this.setReactionStatus('VALID PASS', `Prompt reaction registered (${ms}ms)`);
        } else if (ms < minLat) {
          this.setReactionStatus('ANTICIPATION / EARLY', `Pressed too fast (${ms}ms < ${minLat}ms)`);
        } else {
          this.setReactionStatus('SLUGGISH / LATE', `Reaction delayed (${ms}ms > ${maxLat}ms)`);
        }
      } else {
        // Unprompted / Panic press without active sound trigger
        this.dom.reactionMetricVal.textContent = 'PANIC / FALSE';
        this.setReactionStatus('FALSE ALARM', 'Pressed with no active acoustic cue');
      }
    });

    this.button.onRelease((event) => {
      btn.classList.remove('pressed');
      this.dom.lblHoldDuration.textContent = `${Math.round(event.holdDuration)} ms`;
      if (this.dom.lblHoldCount) {
        this.dom.lblHoldCount.textContent = this.button.holdCount;
      }

      if (this.activeHoldCompletionTimer) {
        clearTimeout(this.activeHoldCompletionTimer);
        this.activeHoldCompletionTimer = null;
      }

      if (this.activeHoldSoundVoice) {
        try { this.activeHoldSoundVoice.stop(); } catch (e) {}
        this.activeHoldSoundVoice = null;
      }

      if (this.currentActiveHoldZone) {
        const heldZone = this.currentActiveHoldZone;
        this.currentActiveHoldZone = null;
        const minHoldSec = heldZone.minHoldTime !== undefined ? heldZone.minHoldTime : (heldZone.minHoldMs ? heldZone.minHoldMs / 1000 : 1.0);
        const minHoldMs = Math.round(minHoldSec * 1000);

        if (event.holdDuration >= minHoldMs) {
          if (!this.activeHoldSuccess) {
            this.qualifiedHoldCount++;
            this.activeHoldSuccess = true;
          }
          this.dom.reactionMetricVal.textContent = `${Math.round(event.holdDuration)} ms [HOLD PASS]`;
          this.setReactionStatus('HOLD PASS', `Held for ${Math.round(event.holdDuration)}ms (required: ${minHoldMs}ms)`);
          this.showToast(`Hold pass: ${Math.round(event.holdDuration)}ms`);
          if (heldZone.completeSoundType && heldZone.completeSoundType !== 'none') {
            this.synth.playSine({ frequency: heldZone.completeSoundFreq || 880, duration: 0.35, gain: 0.7 });
          }
          if (heldZone.action === 'jump_stage' && heldZone.targetStageId) {
            this.jumpToStage(heldZone.targetStageId);
          }
        } else {
          this.dom.reactionMetricVal.textContent = `${Math.round(event.holdDuration)} ms [EARLY RELEASE]`;
          this.setReactionStatus('HOLD INCOMPLETE', `Released too early: ${Math.round(event.holdDuration)}ms < ${minHoldMs}ms required`);
          this.showToast(`Hold released too early: ${Math.round(event.holdDuration)}ms / ${minHoldMs}ms`);
        }
        this.activeHoldSuccess = false;
        return;
      }
    });

    this.button.onReset(() => {
      this.qualifiedHoldCount = 0;
      if (this.dom.lblPressCount) this.dom.lblPressCount.textContent = '0';
      if (this.dom.lblHoldCount) this.dom.lblHoldCount.textContent = '0';
      if (this.dom.lblHoldDuration) this.dom.lblHoldDuration.textContent = '0 ms';
      if (this.dom.reactionMetricVal) this.dom.reactionMetricVal.textContent = 'READY';
      this.setReactionStatus('STANDBY', 'Press button during audio cue to measure response');
    });
  }

  setReactionStatus(status, detail) {
    const badge = this.dom.lblResponseStatus;
    badge.textContent = status;
    this.dom.reactionDetailVal.textContent = detail;

    badge.className = 'stat-badge';
    if (status.includes('PASS')) badge.classList.add('badge-pass');
    else if (status.includes('FALSE') || status.includes('PANIC')) badge.classList.add('badge-fail');
    else if (status.includes('LATE') || status.includes('EARLY')) badge.classList.add('badge-warn');
    else badge.classList.add('badge-neutral');
  }

  // ===================================================================
  // Visualizers (Spectator Mini-Feed & Audio Status)
  // ===================================================================

  initVisualizers() {
    const canvas = this.dom.spectatorCanvas;
    const ctx = canvas.getContext('2d');
    const freqData = new Uint8Array(64);

    const renderSpectatorWave = () => {
      requestAnimationFrame(renderSpectatorWave);
      if (!this.am.analyser) return;

      this.am.getByteFrequencyData(freqData);

      ctx.fillStyle = '#040608';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const numBars = 48;
      const barWidth = (canvas.width / numBars) - 2;

      for (let i = 0; i < numBars; i++) {
        const val = freqData[i] || 0;
        const barHeight = (val / 255) * (canvas.height - 12);
        const x = i * (barWidth + 2);
        const y = canvas.height - barHeight - 4;

        // Minimalist cold clinical cyan/white bars
        const hue = 185;
        const light = 45 + (val / 255) * 45;
        ctx.fillStyle = `hsl(${hue}, 100%, ${light}%)`;
        ctx.fillRect(x, y, barWidth, barHeight);
      }

      // Center baseline hairline
      ctx.fillStyle = 'rgba(0, 229, 255, 0.2)';
      ctx.fillRect(0, canvas.height - 2, canvas.width, 1);
    };

    renderSpectatorWave();

    // Listen to Web Audio state
    this.am.onStateChange(() => {
      this.updateAudioStatus();
    });
  }

  updateAudioStatus() {
    const ctx = this.am.ctx;
    if (!ctx) {
      this.dom.audioStatusText.textContent = 'AUDIO: READY';
      return;
    }
    const state = ctx.state.toUpperCase();
    this.dom.audioStatusText.textContent = `AUDIO: ${state}`;
  }

  // ===================================================================
  // Scenario Export & Modal Management
  // ===================================================================

  exportJsonFile() {
    if (!this.scenario) return;
    const jsonStr = JSON.stringify(this.scenario, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = 'scenario.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    this.showToast('scenario.json downloaded.');
  }

  validateScenario(scenario = this.scenario) {
    return validateScenario(scenario);
  }

  validateScenarioData(scenario = this.scenario) {
    return validateScenario(scenario);
  }

  openJsonModal() {
    if (!this.scenario) return;
    const jsonStr = JSON.stringify(this.scenario, null, 2);
    this.dom.jsonPreviewArea.value = jsonStr;
    const validation = validateScenario(this.scenario);
    this.updateJsonModalValidation(validation);
    this.dom.jsonModal.classList.remove('hidden');
  }

  updateJsonModalValidation(validation) {
    if (!this.dom.lblJsonValidStatus) return;
    if (validation.valid) {
      const stageCount = this.scenario && this.scenario.stages ? this.scenario.stages.length : 0;
      let cueCount = 0;
      if (this.scenario && this.scenario.stages) {
        this.scenario.stages.forEach((s) => {
          cueCount += s.cues ? s.cues.length : 0;
        });
      }
      if (validation.warnings && validation.warnings.length > 0) {
        this.dom.lblJsonValidStatus.textContent = `✓ VALID (${stageCount} stages, ${cueCount} cues, ${validation.warnings.length} warning(s))`;
        this.dom.lblJsonValidStatus.className = 'valid-status-badge warning';
      } else {
        this.dom.lblJsonValidStatus.textContent = `✓ SCHEMA VALID (${stageCount} stages, ${cueCount} cues)`;
        this.dom.lblJsonValidStatus.className = 'valid-status-badge valid';
      }
    } else {
      this.dom.lblJsonValidStatus.textContent = `⚠ ${validation.errors[0]}`;
      this.dom.lblJsonValidStatus.className = 'valid-status-badge invalid';
    }
  }

  showToast(message) {
    const toast = this.dom.toastNotification;
    toast.textContent = message;
    toast.classList.remove('hidden');
    clearTimeout(this.toastTimeout);
    this.toastTimeout = setTimeout(() => {
      toast.classList.add('hidden');
    }, 2500);
  }

  // ===================================================================
  // Presets & Templates
  // ===================================================================

  loadPreset(presetKey) {
    const preset = this.getPresetScenario(presetKey);
    if (!preset) return;

    this._initialScenarioLoaded = true;
    this.recordChange(`Load Preset: ${preset.title || presetKey}`);
    this.stopPlayback();
    this.scenario = preset;
    this.currentStageIndex = 0;
    this.selectedCueId = null;
    this.selectedTriggerZoneId = null;
    this.selectedZoneType = null;
    this.selectedAnchorCue = null;
    this.saveDraft();
    this.renderAll();
    this.showToast(`Loaded preset: ${preset.title}`);
  }

  getPresetScenario(key) {
    if (key === 'empty') {
      return {
        version: '1.0',
        title: 'New Blank Scenario',
        description: 'Empty single-button spatial audio project.',
        stages: [
          {
            id: 'stage_01',
            name: 'Initial Stage',
            instructionVoice: '',
            instructionText: 'Press button when you detect tone.',
            timeoutSeconds: 15.0,
            requireResponse: true,
            expectedResponseWindow: { minLatencyMs: 150, maxLatencyMs: 2500 },
            cues: []
          }
        ]
      };
    }

    if (key === 'stage_1_calib') {
      return {
        version: '1.0',
        title: 'Phase 1: Pure Sine Calibration Baseline',
        stages: [
          {
            id: 'stage_01_calibration',
            name: 'Phase 1: Standard Calibration',
            instructionVoice: 'assets/audio/voice/voice_calib_01.mp3',
            instructionText: 'Baseline Calibration. Press the button immediately whenever you perceive a diagnostic tone.',
            timeoutSeconds: 16.0,
            requireResponse: true,
            expectedResponseWindow: { minLatencyMs: 150, maxLatencyMs: 2200 },
            cues: [
              { id: 'cue_101', name: '1000Hz Center Beep', time: 2.5, type: 'sine', frequency: 1000, duration: 0.8, azimuth: 0, elevation: 0, distance: 1.2, gain: 0.75, expectResponse: true },
              { id: 'cue_102', name: '4000Hz Right Beep', time: 6.8, type: 'sine', frequency: 4000, duration: 0.7, azimuth: 90, elevation: 0, distance: 1.0, gain: 0.7, expectResponse: true },
              { id: 'cue_103', name: '500Hz Left Beep', time: 11.2, type: 'sine', frequency: 500, duration: 0.9, azimuth: -90, elevation: 0, distance: 1.0, gain: 0.8, expectResponse: true }
            ]
          }
        ]
      };
    }

    if (key === 'stage_2_spatial') {
      return {
        version: '1.0',
        title: 'Phase 2: Spatial Shift & Azimuth Anomaly',
        stages: [
          {
            id: 'stage_02_spatial_anomaly',
            name: 'Phase 2: Spatial Shift & Azimuth Anomaly',
            instructionVoice: 'assets/audio/voice/voice_stage_02.mp3',
            instructionText: 'Frequency shift sequence. Notice acoustic reflections. Maintain focus.',
            timeoutSeconds: 18.0,
            requireResponse: true,
            expectedResponseWindow: { minLatencyMs: 150, maxLatencyMs: 2500 },
            cues: [
              { id: 'cue_201', name: '250Hz Clinical Tone (Left Rear)', time: 2.0, type: 'sine', frequency: 250, duration: 1.2, azimuth: -135, elevation: -10, distance: 1.5, gain: 0.85, expectResponse: true },
              { id: 'cue_202', name: 'Shepard Glissando (Ascending Behind)', time: 6.5, type: 'shepard', direction: 'ascending', baseFreq: 140, rate: 1.2, duration: 4.5, azimuth: 180, elevation: 15, distance: 2.0, gain: 0.65, expectResponse: false },
              { id: 'cue_203', name: '8000Hz High Tone (Directly Behind)', time: 13.0, type: 'sine', frequency: 8000, duration: 0.5, azimuth: 175, elevation: 20, distance: 0.8, gain: 0.6, expectResponse: true }
            ]
          }
        ]
      };
    }

    if (key === 'stage_3_infrasound') {
      return {
        version: '1.0',
        title: 'Phase 3: Somatic Infrasound Dread',
        stages: [
          {
            id: 'stage_03_infrasound_dread',
            name: 'Phase 3: Somatic Infrasound Vibration',
            instructionVoice: 'assets/audio/voice/voice_stage_03.mp3',
            instructionText: 'Low-frequency resonance test. Do not remove the blindfold.',
            timeoutSeconds: 20.0,
            requireResponse: true,
            expectedResponseWindow: { minLatencyMs: 150, maxLatencyMs: 3000 },
            cues: [
              { id: 'cue_301', name: 'Clinical Static Burst (Right 45°)', time: 1.8, type: 'noise', centerFreq: 1800, q: 4.0, duration: 0.6, azimuth: 45, elevation: 0, distance: 1.0, gain: 0.55, expectResponse: true },
              { id: 'cue_302', name: 'Deep Sub-Bass Infrasound Pulse (38Hz)', time: 4.5, type: 'subbass', frequency: 38, pulseRate: 2.0, duration: 6.0, azimuth: 0, elevation: -30, distance: 0.9, gain: 0.9, expectResponse: false },
              { id: 'cue_303', name: 'Sudden High Diagnostic Ping', time: 13.5, type: 'sine', frequency: 3000, duration: 0.4, azimuth: -45, elevation: 10, distance: 1.1, gain: 0.75, expectResponse: true }
            ]
          }
        ]
      };
    }

    if (key === 'stage_4_degradation') {
      return {
        version: '1.0',
        title: 'Phase 4: Sensory Degradation & Disorientation',
        stages: [
          {
            id: 'stage_04_sensory_degradation',
            name: 'Phase 4: Sensory Degradation & Disorientation',
            instructionVoice: 'assets/audio/voice/voice_stage_04.mp3',
            instructionText: 'Sensor anomaly detected. Do not speak. Respond only with the button.',
            timeoutSeconds: 22.0,
            requireResponse: true,
            expectedResponseWindow: { minLatencyMs: 150, maxLatencyMs: 2800 },
            cues: [
              { id: 'cue_401', name: 'Descending Shepard Void', time: 2.0, type: 'shepard', direction: 'descending', baseFreq: 220, rate: 0.8, duration: 5.0, azimuth: -90, elevation: 0, distance: 1.5, gain: 0.7, expectResponse: false },
              { id: 'cue_402', name: 'Erratic Static Burst (Left Ear)', time: 8.0, type: 'noise', centerFreq: 3200, q: 5.0, duration: 0.35, azimuth: -85, elevation: 5, distance: 0.6, gain: 0.65, expectResponse: true },
              { id: 'cue_403', name: 'Sub-Bass Throbbing (Creeping Rear)', time: 11.5, type: 'subbass', frequency: 46, pulseRate: 4.0, duration: 5.5, azimuth: 170, elevation: 0, distance: 0.7, gain: 0.85, expectResponse: false },
              { id: 'cue_404', name: 'Sharp Sine Shock (Right Ear)', time: 18.0, type: 'sine', frequency: 2000, duration: 0.3, azimuth: 95, elevation: 0, distance: 0.5, gain: 0.8, expectResponse: true }
            ]
          }
        ]
      };
    }

    if (key === 'stage_5_whisperer') {
      return {
        version: '1.0',
        title: 'Phase 5: The Uncanny Observer',
        stages: [
          {
            id: 'stage_05_the_whisperer',
            name: 'Phase 5: The Uncanny Observer',
            instructionVoice: 'assets/audio/voice/voice_stage_05.mp3',
            instructionText: 'Subject heartbeat elevated. Remain completely still.',
            timeoutSeconds: 24.0,
            requireResponse: true,
            expectedResponseWindow: { minLatencyMs: 150, maxLatencyMs: 3500 },
            cues: [
              { id: 'cue_501', name: 'Intimate Whisper Foley (Nape of Neck)', time: 3.0, type: 'sample', file: 'assets/audio/foley/whisper_behind.mp3', duration: 2.8, azimuth: 180, elevation: 10, distance: 0.4, gain: 0.85, expectResponse: false },
              { id: 'cue_502', name: 'Sub-bass Dread Tremor (32Hz)', time: 7.5, type: 'subbass', frequency: 32, pulseRate: 1.5, duration: 7.0, azimuth: 0, elevation: -40, distance: 0.8, gain: 0.95, expectResponse: false },
              { id: 'cue_503', name: 'Clinical Diagnostic Final Tone', time: 17.0, type: 'sine', frequency: 1000, duration: 1.5, azimuth: 0, elevation: 0, distance: 1.0, gain: 0.7, expectResponse: true }
            ]
          }
        ]
      };
    }

    // Default: full 5-stage experience
    return {
      version: '1.0',
      title: 'Clinical Audiometric Baseline Test',
      description: 'Standardized audiometric response calibration protocol progressing into uncanny spatial anomalies and sensory deprivation horror.',
      author: 'Audiometric Evaluation Unit',
      defaultMasterVolume: 0.85,
      stages: [
        {
          id: 'stage_01_calibration',
          name: 'Phase 1: Standard Calibration',
          instructionVoice: 'assets/audio/voice/voice_calib_01.mp3',
          instructionText: 'Baseline Calibration. Press the button immediately whenever you perceive a diagnostic tone.',
          timeoutSeconds: 16.0,
          requireResponse: true,
          expectedResponseWindow: { minLatencyMs: 150, maxLatencyMs: 2200 },
          cues: [
            { id: 'cue_101', name: '1000Hz Center Beep', time: 2.5, type: 'sine', frequency: 1000, duration: 0.8, azimuth: 0, elevation: 0, distance: 1.2, gain: 0.75, expectResponse: true },
            { id: 'cue_102', name: '4000Hz Right Beep', time: 6.8, type: 'sine', frequency: 4000, duration: 0.7, azimuth: 90, elevation: 0, distance: 1.0, gain: 0.7, expectResponse: true },
            { id: 'cue_103', name: '500Hz Left Beep', time: 11.2, type: 'sine', frequency: 500, duration: 0.9, azimuth: -90, elevation: 0, distance: 1.0, gain: 0.8, expectResponse: true }
          ]
        },
        {
          id: 'stage_02_spatial_anomaly',
          name: 'Phase 2: Spatial Shift & Azimuth Anomaly',
          instructionVoice: 'assets/audio/voice/voice_stage_02.mp3',
          instructionText: 'Frequency shift sequence. Notice acoustic reflections. Maintain focus.',
          timeoutSeconds: 18.0,
          requireResponse: true,
          expectedResponseWindow: { minLatencyMs: 150, maxLatencyMs: 2500 },
          cues: [
            { id: 'cue_201', name: '250Hz Clinical Tone (Left Rear)', time: 2.0, type: 'sine', frequency: 250, duration: 1.2, azimuth: -135, elevation: -10, distance: 1.5, gain: 0.85, expectResponse: true },
            { id: 'cue_202', name: 'Shepard Glissando (Ascending Behind)', time: 6.5, type: 'shepard', direction: 'ascending', baseFreq: 140, rate: 1.2, duration: 4.5, azimuth: 180, elevation: 15, distance: 2.0, gain: 0.65, expectResponse: false },
            { id: 'cue_203', name: '8000Hz High Tone (Directly Behind)', time: 13.0, type: 'sine', frequency: 8000, duration: 0.5, azimuth: 175, elevation: 20, distance: 0.8, gain: 0.6, expectResponse: true }
          ],
          triggerZones: [
            {
              id: 'zone_201',
              name: 'Panic Escape Zone',
              startTime: 9.0,
              duration: 3.0,
              action: 'jump_stage',
              targetStageId: 'stage_04_sensory_degradation',
              prompt: 'Press button during rumble anomaly to skip ahead'
            }
          ]
        },
        {
          id: 'stage_03_infrasound_dread',
          name: 'Phase 3: Somatic Infrasound Vibration',
          instructionVoice: 'assets/audio/voice/voice_stage_03.mp3',
          instructionText: 'Low-frequency resonance test. Do not remove the blindfold.',
          timeoutSeconds: 20.0,
          requireResponse: true,
          expectedResponseWindow: { minLatencyMs: 150, maxLatencyMs: 3000 },
          cues: [
            { id: 'cue_301', name: 'Clinical Static Burst (Right 45°)', time: 1.8, type: 'noise', centerFreq: 1800, q: 4.0, duration: 0.6, azimuth: 45, elevation: 0, distance: 1.0, gain: 0.55, expectResponse: true },
            { id: 'cue_302', name: 'Deep Sub-Bass Infrasound Pulse (38Hz)', time: 4.5, type: 'subbass', frequency: 38, pulseRate: 2.0, duration: 6.0, azimuth: 0, elevation: -30, distance: 0.9, gain: 0.9, expectResponse: false },
            { id: 'cue_303', name: 'Sudden High Diagnostic Ping', time: 13.5, type: 'sine', frequency: 3000, duration: 0.4, azimuth: -45, elevation: 10, distance: 1.1, gain: 0.75, expectResponse: true },
            {
              id: 'cue_304',
              name: '⚡ Stage Jump Trigger',
              time: 18.0,
              type: 'trigger',
              duration: 0.5,
              targetStageId: 'stage_04_sensory_degradation',
              triggerCondition: 'immediate',
              triggerAction: 'jump_stage',
              azimuth: 0,
              elevation: 0,
              distance: 1.0,
              gain: 0.5,
              expectResponse: false
            }
          ],
          holdZones: [
            {
              id: 'hzone_301',
              name: 'Somatic Sub-Bass Anchor Hold',
              startTime: 5.0,
              duration: 5.0,
              minHoldTime: 1.5,
              minHoldMs: 1500,
              action: 'jump_stage',
              targetStageId: 'stage_04_sensory_degradation',
              prompt: 'Hold button for >= 1.5s to resist fear and advance',
              holdSoundType: 'subbass',
              holdSoundFreq: 38,
              holdSoundGain: 0.85,
              completeSoundType: 'sine',
              completeSoundFreq: 880
            }
          ]
        },
        {
          id: 'stage_04_sensory_degradation',
          name: 'Phase 4: Sensory Degradation & Disorientation',
          instructionVoice: 'assets/audio/voice/voice_stage_04.mp3',
          instructionText: 'Sensor anomaly detected. Do not speak. Respond only with the button.',
          timeoutSeconds: 22.0,
          requireResponse: true,
          expectedResponseWindow: { minLatencyMs: 150, maxLatencyMs: 2800 },
          cues: [
            { id: 'cue_401', name: 'Descending Shepard Void', time: 2.0, type: 'shepard', direction: 'descending', baseFreq: 220, rate: 0.8, duration: 5.0, azimuth: -90, elevation: 0, distance: 1.5, gain: 0.7, expectResponse: false },
            { id: 'cue_402', name: 'Erratic Static Burst (Left Ear)', time: 8.0, type: 'noise', centerFreq: 3200, q: 5.0, duration: 0.35, azimuth: -85, elevation: 5, distance: 0.6, gain: 0.65, expectResponse: true },
            { id: 'cue_403', name: 'Sub-Bass Throbbing (Creeping Rear)', time: 11.5, type: 'subbass', frequency: 46, pulseRate: 4.0, duration: 5.5, azimuth: 170, elevation: 0, distance: 0.7, gain: 0.85, expectResponse: false },
            { id: 'cue_404', name: 'Sharp Sine Shock (Right Ear)', time: 18.0, type: 'sine', frequency: 2000, duration: 0.3, azimuth: 95, elevation: 0, distance: 0.5, gain: 0.8, expectResponse: true }
          ]
        },
        {
          id: 'stage_05_the_whisperer',
          name: 'Phase 5: The Uncanny Observer',
          instructionVoice: 'assets/audio/voice/voice_stage_05.mp3',
          instructionText: 'Subject heartbeat elevated. Remain completely still.',
          timeoutSeconds: 24.0,
          requireResponse: true,
          expectedResponseWindow: { minLatencyMs: 150, maxLatencyMs: 3500 },
          cues: [
            { id: 'cue_501', name: 'Intimate Whisper Foley (Nape of Neck)', time: 3.0, type: 'sample', file: 'assets/audio/foley/whisper_behind.mp3', duration: 2.8, azimuth: 180, elevation: 10, distance: 0.4, gain: 0.85, expectResponse: false },
            { id: 'cue_502', name: 'Sub-bass Dread Tremor (32Hz)', time: 7.5, type: 'subbass', frequency: 32, pulseRate: 1.5, duration: 7.0, azimuth: 0, elevation: -40, distance: 0.8, gain: 0.95, expectResponse: false },
            { id: 'cue_503', name: 'Clinical Diagnostic Final Tone', time: 17.0, type: 'sine', frequency: 1000, duration: 1.5, azimuth: 0, elevation: 0, distance: 1.0, gain: 0.7, expectResponse: true }
          ]
        }
      ]
    };
  }

  // ===================================================================
  // Master Render Cycle
  // ===================================================================

  renderAll() {
    if (!this.scenario) return;

    this.dom.scenarioTitle.value = this.scenario.title || 'Untitled Scenario';
    this.dom.scenarioVersion.value = this.scenario.version || '1.0';

    if (this.scenario.defaultMasterVolume !== undefined) {
      this.dom.masterVolumeSlider.value = this.scenario.defaultMasterVolume;
      this.dom.masterVolumeVal.textContent = `${Math.round(this.scenario.defaultMasterVolume * 100)}%`;
      this.am.setMasterVolume(this.scenario.defaultMasterVolume, 0);
    }

    this.renderStagesList();
    this.renderTimeline();
    this.drawRadar();
    this.updateCueInspector();
    this.updateUndoRedoUI();
  }

  async initTrackerQrPopup() {
    const hideOnStartup = localStorage.getItem('hideTrackerQrOnStartup') === 'true';
    if (this.dom.chkHideTrackerQrStartup) {
      this.dom.chkHideTrackerQrStartup.checked = hideOnStartup;
    }
    if (!hideOnStartup) {
      await this.openTrackerQrModal();
    }
  }

  async openTrackerQrModal() {
    if (!this.dom.trackerQrModal) return;

    let trackerUrl = `${window.location.origin}/src/tracker/index.html`;
    try {
      const res = await fetch('/__tracker-info');
      if (res.ok) {
        const info = await res.json();
        if (info?.url) trackerUrl = info.url;
      }
    } catch {
      // Fallback to current origin if not running under Vite dev server
    }

    if (this.dom.trackerQrUrl) {
      this.dom.trackerQrUrl.textContent = trackerUrl;
    }

    if (this.dom.trackerQrCanvas) {
      await QRCode.toCanvas(this.dom.trackerQrCanvas, trackerUrl, {
        width: 220,
        margin: 1,
        color: { dark: '#0a0c10', light: '#ffffff' }
      });
    }

    this.dom.trackerQrModal.classList.remove('hidden');
  }

  closeTrackerQrModal() {
    this.dom.trackerQrModal?.classList.add('hidden');
  }
}

// Instantiate on DOM load
window.addEventListener('DOMContentLoaded', () => {
  window.editorApp = new SpatialScenarioEditor();
});
