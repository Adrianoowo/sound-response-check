/**
 * SingleButton.js — Hardware & Keyboard Single-Button Input Handler
 * Part of "The Sound Response Check"
 * 
 * Enforces the strict "EXACTLY ONE BUTTON" rule:
 * - Listens for DOM Space / Enter keys (wired to arcade button via USB encoder)
 * - Measures high-resolution press latency from performance.now()
 * - Calculates click duration (hold time)
 * - Implements anti-chatter / debounce filtering
 * - Dispatches clean callbacks for press and release
 */

export class SingleButton {
  /**
   * @param {Object} options
   * @param {number} [options.debounceMs=25] - Jitter filter time
   * @param {boolean} [options.autoAttach=true] - Attach DOM key listeners automatically
   */
  constructor({ debounceMs = 25, autoAttach = true } = {}) {
    this.debounceMs = debounceMs;
    this.isPressed = false;
    this.lastPressTime = 0;
    this.lastReleaseTime = 0;
    this.pressCount = 0;
    this.holdCount = 0;
    this.enabled = true;

    this._onPressCallbacks = new Set();
    this._onReleaseCallbacks = new Set();
    this._onHoldCallbacks = new Set();
    this._onResetCallbacks = new Set();
    this._activeExpectedCue = null; // Currently testing response cue

    this._boundKeyDown = this._handleKeyDown.bind(this);
    this._boundKeyUp = this._handleKeyUp.bind(this);

    if (autoAttach && typeof window !== 'undefined') {
      this.attach();
    }
  }

  attach() {
    window.addEventListener('keydown', this._boundKeyDown);
    window.addEventListener('keyup', this._boundKeyUp);
  }

  detach() {
    window.removeEventListener('keydown', this._boundKeyDown);
    window.removeEventListener('keyup', this._boundKeyUp);
  }

  _isTriggerKey(e) {
    // Only Space and Enter are accepted as the single physical button
    return e.code === 'Space' || e.code === 'Enter' || e.key === ' ' || e.key === 'Enter';
  }

  _handleKeyDown(e) {
    if (!this.enabled) return;
    if (!this._isTriggerKey(e)) return;

    // Do not trigger button if the user is typing in an input or textarea!
    const targetTag = e.target && e.target.tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') {
      return;
    }

    e.preventDefault(); // Prevent scrolling on Space

    if (e.repeat) return; // Ignore OS keyboard auto-repeat

    const now = performance.now();
    if (now - this.lastReleaseTime < this.debounceMs) {
      return; // Debounce bounce jitter
    }

    if (this.isPressed) return;

    this.isPressed = true;
    this.lastPressTime = now;
    this.pressCount++;

    const latency = this._activeExpectedCue
      ? now - this._activeExpectedCue.triggerTime
      : null;

    const cue = this._activeExpectedCue ? this._activeExpectedCue.cue : null;
    // Consume expected cue so subsequent presses are false alarms / unprompted
    this._activeExpectedCue = null;

    const event = {
      timestamp: now,
      pressCount: this.pressCount,
      latency,
      cue
    };

    this._notifyPress(event);
  }

  _handleKeyUp(e) {
    if (!this._isTriggerKey(e)) return;

    const targetTag = e.target && e.target.tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') {
      return;
    }

    e.preventDefault();

    if (!this.isPressed) return;

    const now = performance.now();
    const holdDuration = now - this.lastPressTime;
    this.isPressed = false;
    this.lastReleaseTime = now;
    this.holdCount++;

    const event = {
      timestamp: now,
      holdDuration,
      pressCount: this.pressCount,
      holdCount: this.holdCount
    };

    this._notifyRelease(event);
  }

  /**
   * Programmatically simulate a press (e.g. from an on-screen arcade button in the UI)
   */
  triggerPress() {
    if (!this.enabled || this.isPressed) return;
    const now = performance.now();
    this.isPressed = true;
    this.lastPressTime = now;
    this.pressCount++;

    const latency = this._activeExpectedCue
      ? now - this._activeExpectedCue.triggerTime
      : null;

    const cue = this._activeExpectedCue ? this._activeExpectedCue.cue : null;
    this._activeExpectedCue = null;

    const event = {
      timestamp: now,
      pressCount: this.pressCount,
      latency,
      cue
    };

    this._notifyPress(event);
  }

  /**
   * Programmatically simulate a release
   */
  triggerRelease() {
    if (!this.isPressed) return;
    const now = performance.now();
    const holdDuration = now - this.lastPressTime;
    this.isPressed = false;
    this.lastReleaseTime = now;
    this.holdCount++;

    const event = {
      timestamp: now,
      holdDuration,
      pressCount: this.pressCount,
      holdCount: this.holdCount
    };

    this._notifyRelease(event);
  }

  /**
   * Set the active cue being evaluated for participant reaction latency
   * @param {Object} cue - Cue configuration
   * @param {number} triggerTime - performance.now() timestamp when sound started
   */
  setActiveCue(cue, triggerTime) {
    this._activeExpectedCue = cue ? { cue, triggerTime } : null;
  }

  clearActiveCue() {
    this._activeExpectedCue = null;
  }

  hasActiveExpectedCue() {
    return this._activeExpectedCue !== null;
  }

  getActiveExpectedCue() {
    return this._activeExpectedCue;
  }

  /**
   * Return the current continuous hold duration in ms (0 if not pressed)
   */
  getHoldDuration() {
    if (!this.isPressed) return 0;
    return performance.now() - this.lastPressTime;
  }

  /**
   * Monitor continuous hold duration until a threshold is reached
   * @param {number} thresholdMs - Minimum hold duration in ms
   * @param {Function} callback - Callback invoked when threshold is reached
   * @returns {Function} Cancel function
   */
  trackHold(thresholdMs, callback) {
    if (!this.isPressed) return () => {};
    const pressTime = this.lastPressTime;
    const timeoutId = setTimeout(() => {
      if (this.isPressed && this.lastPressTime === pressTime) {
        const holdDuration = performance.now() - pressTime;
        callback({
          timestamp: performance.now(),
          holdDuration,
          thresholdMs,
          pressCount: this.pressCount
        });
      }
    }, thresholdMs);
    return () => clearTimeout(timeoutId);
  }

  onPress(callback) {
    this._onPressCallbacks.add(callback);
    return () => this._onPressCallbacks.delete(callback);
  }

  onRelease(callback) {
    this._onReleaseCallbacks.add(callback);
    return () => this._onReleaseCallbacks.delete(callback);
  }

  onHold(callback) {
    this._onHoldCallbacks.add(callback);
    return () => this._onHoldCallbacks.delete(callback);
  }

  onReset(callback) {
    this._onResetCallbacks.add(callback);
    return () => this._onResetCallbacks.delete(callback);
  }

  _notifyPress(event) {
    for (const cb of this._onPressCallbacks) {
      try { cb(event); } catch (e) { console.error(e); }
    }
    this._notifyHold({ type: 'start', timestamp: event.timestamp, pressCount: event.pressCount });
  }

  _notifyRelease(event) {
    for (const cb of this._onReleaseCallbacks) {
      try { cb(event); } catch (e) { console.error(e); }
    }
    this._notifyHold({
      type: 'release',
      timestamp: event.timestamp,
      holdDuration: event.holdDuration,
      pressCount: event.pressCount,
      holdCount: event.holdCount || this.holdCount
    });
  }

  _notifyHold(event) {
    for (const cb of this._onHoldCallbacks) {
      try { cb(event); } catch (e) { console.error(e); }
    }
  }

  _notifyReset() {
    for (const cb of this._onResetCallbacks) {
      try { cb(); } catch (e) { console.error(e); }
    }
  }

  /**
   * Reset all counters and press states
   */
  reset() {
    this.isPressed = false;
    this.lastPressTime = 0;
    this.lastReleaseTime = 0;
    this.pressCount = 0;
    this.holdCount = 0;
    this._activeExpectedCue = null;
    this._notifyReset();
  }
}

