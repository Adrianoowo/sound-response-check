/**
 * TrackerClient.js — Head-Tracking Gyroscope WebSocket Client
 * Part of "The Sound Response Check"
 * 
 * Receives head yaw angle streaming from phone or blindfold IMU over WebSocket
 * and provides event callbacks to update the world-locked audio listener orientation.
 */

export class TrackerClient {
  /**
   * @param {Object} options
   * @param {string} [options.url='ws://localhost:8080'] - WebSocket server endpoint
   * @param {boolean} [options.autoConnect=false] - Whether to connect on initialization
   */
  constructor({ url = 'ws://localhost:8080', autoConnect = false } = {}) {
    this.url = url;
    this.ws = null;
    this.isConnected = false;
    this.isConnecting = false;
    this.currentYaw = 0; // Degrees (-180 to 180)
    this.reconnectTimeout = null;
    this.reconnectDelay = 2000;
    this.manualOverride = false;

    this._onYawChangeCallbacks = new Set();
    this._onStatusChangeCallbacks = new Set();

    if (autoConnect) {
      this.connect();
    }
  }

  /**
   * Connect to WebSocket relay server
   */
  connect(url = this.url) {
    if (this.ws || this.isConnecting) return;
    this.url = url;
    this.isConnecting = true;
    this._notifyStatus('connecting');

    try {
      this.ws = new WebSocket(this.url);

      this.ws.onopen = () => {
        this.isConnected = true;
        this.isConnecting = false;
        this.reconnectDelay = 2000;
        this._notifyStatus('connected');
        console.log(`[TrackerClient] Connected to tracker relay at ${this.url}`);
      };

      this.ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data && typeof data.yaw === 'number') {
            this.setYaw(data.yaw, false);
          } else if (data && typeof data.angle === 'number') {
            this.setYaw(data.angle, false);
          }
        } catch (e) {
          // If plain number string
          const num = parseFloat(event.data);
          if (!isNaN(num)) {
            this.setYaw(num, false);
          }
        }
      };

      this.ws.onclose = () => {
        this.isConnected = false;
        this.isConnecting = false;
        this.ws = null;
        this._notifyStatus('disconnected');
        this._scheduleReconnect();
      };

      this.ws.onerror = (err) => {
        console.warn(`[TrackerClient] WebSocket connection error at ${this.url}`);
        this.isConnected = false;
        this.isConnecting = false;
        if (this.ws) {
          try { this.ws.close(); } catch (e) {}
          this.ws = null;
        }
        this._notifyStatus('error');
      };
    } catch (err) {
      this.isConnected = false;
      this.isConnecting = false;
      this._notifyStatus('error');
      this._scheduleReconnect();
    }
  }

  _scheduleReconnect() {
    if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout);
    this.reconnectTimeout = setTimeout(() => {
      // Only reconnect if not manually disconnected
      if (!this.isConnected && !this.manualOverride) {
        this.connect();
      }
    }, this.reconnectDelay);
    this.reconnectDelay = Math.min(10000, this.reconnectDelay * 1.5);
  }

  /**
   * Disconnect WebSocket
   */
  disconnect() {
    if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout);
    if (this.ws) {
      try { this.ws.close(); } catch (e) {}
      this.ws = null;
    }
    this.isConnected = false;
    this.isConnecting = false;
    this._notifyStatus('disconnected');
  }

  /**
   * Set yaw angle in degrees (-180 to 180)
   * @param {number} angleDegrees 
   * @param {boolean} isManual - Whether this is a manual simulation input
   */
  setYaw(angleDegrees, isManual = true) {
    if (this.manualOverride && !isManual) {
      return; // Ignore hardware stream if user is manually overriding in editor
    }

    // Normalize to -180 .. 180
    let normalized = angleDegrees % 360;
    if (normalized > 180) normalized -= 360;
    if (normalized < -180) normalized += 360;

    this.currentYaw = Math.round(normalized * 10) / 10;
    this._notifyYaw(this.currentYaw);
  }

  /**
   * Enable/disable manual override (e.g. dragging head slider in editor)
   */
  setManualOverride(enabled) {
    this.manualOverride = enabled;
  }

  onYawChange(callback) {
    this._onYawChangeCallbacks.add(callback);
    return () => this._onYawChangeCallbacks.delete(callback);
  }

  onStatusChange(callback) {
    this._onStatusChangeCallbacks.add(callback);
    return () => this._onStatusChangeCallbacks.delete(callback);
  }

  _notifyYaw(yaw) {
    for (const cb of this._onYawChangeCallbacks) {
      try { cb(yaw); } catch (e) { console.error(e); }
    }
  }

  _notifyStatus(status) {
    for (const cb of this._onStatusChangeCallbacks) {
      try { cb(status); } catch (e) { console.error(e); }
    }
  }
}
