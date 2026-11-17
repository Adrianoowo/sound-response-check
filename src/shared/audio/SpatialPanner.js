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
