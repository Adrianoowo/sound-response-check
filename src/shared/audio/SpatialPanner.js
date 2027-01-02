/**
 * SpatialPanner.js — 3D HRTF Spatial Positioning Node
 * Part of "The Sound Response Check"
 * 
 * Maps polar coordinates (Azimuth, Elevation, Distance) to 3D Cartesian coordinates
 * and routes audio through Web Audio API's HRTF PannerNode for dynamic binaural spatialization.
 */

export class SpatialPanner {
  /**
   * @param {AudioContext} ctx 
   * @param {AudioNode} destination - Master bus or node to connect to
   */
  constructor(ctx, destination) {
    this.ctx = ctx;
    this.destination = destination;

    this.panner = this.ctx.createPanner();
    this.panner.panningModel = 'HRTF';
    this.panner.distanceModel = 'inverse';
    this.panner.refDistance = 1;
    this.panner.maxDistance = 100;
    this.panner.rolloffFactor = 1;
    this.panner.coneInnerAngle = 360; // Omnidirectional source by default
    this.panner.coneOuterAngle = 360;
    this.panner.coneOuterGain = 0;

    // Connect panner to destination
    this.panner.connect(this.destination);

    // Current coordinates
    this.azimuth = 0;
    this.elevation = 0;
    this.distance = 1;

    // Set initial position at 0 deg front, 1 meter
    this.setPosition(0, 0, 1, 0);
  }

  /**
   * Set 3D position using polar coordinates:
   * @param {number} azimuthDeg - Horizontal angle in degrees (-180 to 180, 0 = Front, 90 = Right, -90 = Left, 180 = Behind)
   * @param {number} elevationDeg - Vertical angle in degrees (-90 to 90, 0 = Ear Level, 90 = Above, -90 = Below)
   * @param {number} distanceMeters - Distance in meters (typically 0.5 to 10m)
   * @param {number} rampTime - Transition time in seconds (to prevent audio clicks)
   */
  setPosition(azimuthDeg, elevationDeg = 0, distanceMeters = 1, rampTime = 0.05) {
    this.azimuth = azimuthDeg;
    this.elevation = elevationDeg;
    this.distance = Math.max(0.1, distanceMeters);

    const azRad = (azimuthDeg * Math.PI) / 180;
    const elRad = (elevationDeg * Math.PI) / 180;

    // Web Audio coordinate system:
    // +X = Right, +Y = Up, -Z = Forward, +Z = Behind
    const x = this.distance * Math.sin(azRad) * Math.cos(elRad);
    const y = this.distance * Math.sin(elRad);
    const z = -this.distance * Math.cos(azRad) * Math.cos(elRad);

    const now = this.ctx.currentTime;

    // Modern AudioParam position API
    if (this.panner.positionX && this.panner.positionX.setTargetAtTime) {
      try {
        if (rampTime <= 0) {
          this.panner.positionX.setValueAtTime(x, now);
          this.panner.positionY.setValueAtTime(y, now);
          this.panner.positionZ.setValueAtTime(z, now);
        } else {
          const timeConstant = Math.max(0.005, rampTime / 3);
          this.panner.positionX.setTargetAtTime(x, now, timeConstant);
          this.panner.positionY.setTargetAtTime(y, now, timeConstant);
          this.panner.positionZ.setTargetAtTime(z, now, timeConstant);
        }
        return { x, y, z };
      } catch (e) {
        // Fall back to legacy if needed
      }
    }

    // Legacy setPosition fallback
    if (typeof this.panner.setPosition === 'function') {
      this.panner.setPosition(x, y, z);
    }

    return { x, y, z };
  }

  /**
   * Schedule a smooth 3D polar-arc trajectory from start to end coordinates.
   * Azimuth interpolates linearly in degrees (without wrapping) so authors can
   * control orbit direction explicitly:
   *   -135 -> -225 orbits through 180° (behind the listener's head)
   *   -135 -> +135 orbits through 0° (in front of the listener's face)
   *
   * @param {number} startAz - Starting azimuth in degrees
   * @param {number} startEl - Starting elevation in degrees
   * @param {number} startDist - Starting distance in meters
   * @param {number} endAz - Ending azimuth in degrees
   * @param {number} endEl - Ending elevation in degrees
   * @param {number} endDist - Ending distance in meters
   * @param {number} startTime - AudioContext start time in seconds
   * @param {number} duration - Arc duration in seconds
   * @param {number} [steps=24] - Number of linear ramp waypoints
   */
  scheduleArc(
    startAz,
    startEl = 0,
    startDist = 1,
    endAz = startAz,
    endEl = startEl,
    endDist = startDist,
    startTime = 0,
    duration = 1,
    steps = 24
  ) {
    const toCart = (azDeg, elDeg, distM) => {
      const d = Math.max(0.1, distM);
      const azRad = (azDeg * Math.PI) / 180;
      const elRad = (elDeg * Math.PI) / 180;
      return {
        x: d * Math.sin(azRad) * Math.cos(elRad),
        y: d * Math.sin(elRad),
        z: -d * Math.cos(azRad) * Math.cos(elRad)
      };
    };

    const t0 = startTime > 0 ? startTime : this.ctx.currentTime;
    const dur = Math.max(0.05, Number(duration) || 0.05);
    const numSteps = Math.max(2, Math.min(64, Math.round(steps)));

    this.azimuth = endAz;
    this.elevation = endEl;
    this.distance = Math.max(0.1, endDist);

    const p0 = toCart(startAz, startEl, startDist);

    if (
      this.panner.positionX &&
      this.panner.positionX.setValueAtTime &&
      this.panner.positionX.linearRampToValueAtTime
    ) {
      try {
        this.panner.positionX.cancelScheduledValues(t0);
        this.panner.positionY.cancelScheduledValues(t0);
        this.panner.positionZ.cancelScheduledValues(t0);

        this.panner.positionX.setValueAtTime(p0.x, t0);
        this.panner.positionY.setValueAtTime(p0.y, t0);
        this.panner.positionZ.setValueAtTime(p0.z, t0);

        for (let i = 1; i <= numSteps; i++) {
          const u = i / numSteps;
          const az = startAz + (endAz - startAz) * u;
          const el = startEl + (endEl - startEl) * u;
          const dist = startDist + (endDist - startDist) * u;
          const p = toCart(az, el, dist);
          const ti = t0 + dur * u;
          this.panner.positionX.linearRampToValueAtTime(p.x, ti);
          this.panner.positionY.linearRampToValueAtTime(p.y, ti);
          this.panner.positionZ.linearRampToValueAtTime(p.z, ti);
        }
        return toCart(endAz, endEl, endDist);
      } catch (e) {
        // Fall back to static starting position
      }
    }

    if (typeof this.panner.setPosition === 'function') {
      this.panner.setPosition(p0.x, p0.y, p0.z);
    }
    return p0;
  }

  /**
   * Connect an audio source node to this spatial panner
   * @param {AudioNode} sourceNode 
   */
  connectSource(sourceNode) {
    sourceNode.connect(this.panner);
  }

  /**
   * Get the underlying PannerNode input
   */
  get input() {
    return this.panner;
  }

  /**
   * Clean up and disconnect
   */
  dispose() {
    try {
      this.panner.disconnect();
    } catch (e) {
      // Ignore already disconnected errors
    }
  }
}
