// The Ember Ridge valley: a deterministic course so every pilot flies the
// same sunset. Rings, clouds, pines and field patches are all derived from
// a seeded generator — no assets, no network, identical on every load.

import { COURSE } from './config.js';

// Small fast seeded PRNG (mulberry32). Determinism matters: screenshots,
// replays and the judge all see the same valley.
export function makeRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Height of the ground under a point. The valley floor is flat and safe;
// the walls climb steeply past |x| = 190 so wandering wide has a cost.
export function terrainHeight(x, dist) {
  const ax = Math.abs(x);
  if (ax < 185) return 0;
  const wall = (ax - 185) / 115;
  const ridge = 205 * (1 - Math.exp(-wall * 1.35));
  const undulation = 26 * Math.sin(dist * 0.004 + (x > 0 ? 1.7 : 4.1));
  return ridge + Math.max(0, undulation) * Math.min(1, wall);
}

// The river wanders down the valley floor; its centre line is a sum of
// sines so the renderer can sample it at any distance.
export function riverCentre(dist) {
  return 74 * Math.sin(dist * 0.0011) + 38 * Math.sin(dist * 0.0027 + 1.3);
}

// Twelve gates on a hand-shaped line: gentle at first, then asking for
// real bank and pitch work, easing off for the landing approach.
const RING_LINE = [
  { x: 0, alt: 118 },
  { x: -64, alt: 132 },
  { x: 58, alt: 104 },
  { x: 118, alt: 152 },
  { x: -96, alt: 176 },
  { x: -138, alt: 118 },
  { x: 24, alt: 88 },
  { x: 132, alt: 138 },
  { x: 66, alt: 196 },
  { x: -118, alt: 162 },
  { x: -42, alt: 104 },
  { x: 0, alt: 76 },
];

export function buildCourse() {
  const rings = RING_LINE.map((spot, i) => ({
    index: i,
    dist: COURSE.firstRing + i * COURSE.ringSpacing,
    x: spot.x,
    alt: spot.alt,
    radius: COURSE.ringRadius,
    state: 'open', // open | cleared | bullseye | missed | clipped
    flash: 0,
  }));
  return { rings, length: COURSE.length };
}

// Scenery scatter, generated once per course. Each item is placed by
// distance so the renderer can project whatever is ahead of the plane.
export function buildScenery() {
  const rng = makeRng(20261219);
  const pines = [];
  for (let d = 120; d < COURSE.length; d += 46) {
    const side = rng() < 0.5 ? -1 : 1;
    pines.push({
      dist: d + rng() * 30,
      x: side * (120 + rng() * 190),
      size: 13 + rng() * 15,
      tone: rng(),
    });
    if (rng() < 0.55) {
      pines.push({
        dist: d + 18 + rng() * 26,
        x: -side * (96 + rng() * 150),
        size: 10 + rng() * 13,
        tone: rng(),
      });
    }
  }
  const clouds = [];
  for (let i = 0; i < 46; i++) {
    clouds.push({
      dist: 300 + i * 205 + rng() * 140,
      x: (rng() - 0.5) * 980,
      alt: 285 + rng() * 145,
      width: 90 + rng() * 150,
      puffs: 4 + Math.floor(rng() * 4),
      seed: rng() * 100,
    });
  }
  const cabins = [];
  for (let d = 700; d < COURSE.runwayStart - 300; d += 780) {
    cabins.push({
      dist: d + rng() * 260,
      x: (rng() < 0.5 ? -1 : 1) * (128 + rng() * 60),
      lit: rng() < 0.8,
    });
  }
  return { pines, clouds, cabins };
}

// Crosswind at a point on the course: a slow breathing gust, strongest
// mid-valley, calm on final so the landing is about the pilot.
export function crosswind(dist, time) {
  const envelope = Math.sin(Math.min(1, dist / COURSE.runwayStart) * Math.PI);
  return envelope * (5.5 * Math.sin(time * 0.35 + dist * 0.0016) + 2.5 * Math.sin(time * 1.13));
}
