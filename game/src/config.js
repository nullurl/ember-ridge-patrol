// Ember Ridge Patrol — shared tuning constants.
// One place for every number the flight model, renderer and HUD agree on,
// so a tweak here never leaves the instruments lying about the physics.

export const VIEW = {
  width: 1280,
  height: 720,
  focal: 560,          // perspective focal length in pixels
  horizonBase: 318,    // horizon line before pitch/altitude offsets
};

export const COURSE = {
  length: 9200,        // metres from wheels-up to the far fence
  ringCount: 12,
  firstRing: 620,      // distance of the first gate
  ringSpacing: 640,
  ringRadius: 47,      // metres, in the lateral/vertical plane
  runwayStart: 8520,
  runwayEnd: 9050,
  runwayHalfWidth: 26,
  valleyHalfWidth: 300,
  timeLimit: 185,      // seconds on the clock
};

export const PLANE = {
  startAlt: 118,
  startSpeed: 64,      // metres per second through the air
  minSpeed: 34,
  maxSpeed: 96,
  cruiseThrottle: 0.58,
  bankRate: 2.6,       // radians of roll per second toward the target
  maxBank: 0.92,
  lateralFromBank: 58, // sideways metres per second at full bank
  climbRate: 34,       // vertical metres per second at full pitch
  pitchRate: 2.4,
  maxPitch: 0.5,
  ceiling: 330,
};

export const SCORE = {
  ring: 300,
  bullseye: 650,
  nearMissHull: 9,     // hull percent lost clipping a ring's rim
  landingBase: 900,
  gentleBonus: 500,
  timeBonusPerSecond: 6,
};

export const PALETTE = {
  ink: '#fff7e8',
  dim: 'rgba(255, 240, 214, 0.72)',
  accent: '#ffb454',
  accentHot: '#ff7a45',
  teal: '#39d0c4',
  panel: 'rgba(13, 16, 36, 0.62)',
  panelEdge: 'rgba(255, 196, 120, 0.35)',
  danger: '#ff5d5d',
  good: '#7ee787',
};

export function clamp(value, lo, hi) {
  return value < lo ? lo : value > hi ? hi : value;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Frame-rate independent approach toward a target (exponential smoothing).
export function approach(current, target, rate, dt) {
  return lerp(current, target, 1 - Math.exp(-rate * dt));
}
