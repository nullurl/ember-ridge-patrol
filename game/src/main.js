// Ember Ridge Patrol — game state, flight model and the main loop.
// Twelve dusk gates down a valley, then a landing on runway 27 before
// dark. Keyboard and mouse both fly her; the instruments never lie.

import { VIEW, COURSE, PLANE, SCORE, PALETTE, clamp, approach } from './config.js';
import { buildCourse, buildScenery, terrainHeight, crosswind } from './world.js';
import { Input } from './input.js';
import { FlightAudio } from './audio.js';
import { Renderer, START_BUTTON, RESTART_BUTTON } from './render.js';

const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
const renderer = new Renderer(ctx);
const input = new Input(canvas);
const audio = new FlightAudio();

const BEST_KEY = 'ember-ridge-patrol-best';

function freshPlane() {
  return {
    dist: 0,
    x: 0,
    alt: PLANE.startAlt,
    speed: PLANE.startSpeed,
    throttle: PLANE.cruiseThrottle,
    bank: 0,
    pitch: 0,
    heading: 268,
    verticalSpeed: 0,
    lateralSpeed: 0,
  };
}

function freshState(mode) {
  return {
    mode,
    time: 0,
    plane: freshPlane(),
    course: buildCourse(),
    scenery: buildScenery(),
    nextRing: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    gatesCleared: 0,
    bullseyes: 0,
    hull: 100,
    timeLeft: COURSE.timeLimit,
    wind: 0,
    particles: [],
    banner: null,
    result: null,
    terrainWarning: false,
    hoverStart: false,
    hoverRestart: false,
    best: Number(localStorage.getItem(BEST_KEY) || 0),
    frozen: false,
    contrailTimer: 0,
  };
}

let state = freshState('title');

function showBanner(text, sub, color) {
  state.banner = { text, sub, color: color || PALETTE.accent, life: 1.7 };
}

function burst(x, alt, dist, color, count, speed) {
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
    state.particles.push({
      x, alt, dist: dist + Math.random() * 6,
      vx: Math.cos(ang) * speed * (0.5 + Math.random()),
      valt: Math.sin(ang) * speed * (0.5 + Math.random()),
      vdist: -6 - Math.random() * 14,
      life: 0.9 + Math.random() * 0.7,
      maxLife: 1.6,
      size: 2.6 + Math.random() * 2.4,
      color,
      alpha: 0.95,
      grow: false,
    });
  }
}

function spawnContrail(dt) {
  state.contrailTimer -= dt;
  if (state.contrailTimer > 0) return;
  state.contrailTimer = 0.045;
  const plane = state.plane;
  for (const side of [-1, 1]) {
    state.particles.push({
      x: plane.x + side * 21,
      alt: plane.alt - 1.5,
      dist: plane.dist - 7,
      vx: side * 1.6,
      valt: -1.1,
      vdist: 0,
      life: 1.5,
      maxLife: 1.5,
      size: 1.7,
      color: 'rgba(255, 238, 220, 1)',
      alpha: 0.34,
      grow: true,
    });
  }
}

function updateParticles(dt) {
  for (const p of state.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.alt += p.valt * dt;
    p.dist += p.vdist * dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0 && p.dist > state.plane.dist - 260);
  if (state.particles.length > 420) state.particles.splice(0, state.particles.length - 420);
}

// One physics step. Intent is {bank, pitch, throttleDelta, brake} with
// bank/pitch in -1..1; the model turns that into bank angle, climb and
// speed with enough lag to feel like an aeroplane, not a cursor.
function fly(dt, intent, scoring) {
  const plane = state.plane;
  const prevDist = plane.dist;

  plane.throttle = clamp(plane.throttle + intent.throttleDelta * 0.6 * dt, 0, 1);
  const targetSpeed = PLANE.minSpeed + plane.throttle * (PLANE.maxSpeed - PLANE.minSpeed);
  plane.speed = approach(plane.speed, intent.brake ? 30 : targetSpeed, intent.brake ? 1.1 : 0.42, dt);
  plane.speed = clamp(plane.speed - plane.pitch * 7 * dt, 24, PLANE.maxSpeed + 8);

  plane.bank = approach(plane.bank, intent.bank * PLANE.maxBank, PLANE.bankRate, dt);
  plane.pitch = approach(plane.pitch, intent.pitch * PLANE.maxPitch, PLANE.pitchRate, dt);

  state.wind = crosswind(plane.dist, state.time);
  plane.lateralSpeed = Math.sin(plane.bank) * PLANE.lateralFromBank + state.wind;
  plane.x = clamp(plane.x + plane.lateralSpeed * dt, -COURSE.valleyHalfWidth - 40, COURSE.valleyHalfWidth + 40);

  const stallSink = plane.speed < 40 ? (40 - plane.speed) * 0.95 : 0;
  plane.verticalSpeed = plane.pitch * PLANE.climbRate * (plane.speed / PLANE.startSpeed) - stallSink;
  plane.alt += plane.verticalSpeed * dt;
  if (plane.alt > PLANE.ceiling) {
    plane.alt = PLANE.ceiling;
    plane.verticalSpeed = Math.min(plane.verticalSpeed, 0);
  }

  plane.dist += plane.speed * dt;
  plane.heading = ((268 + plane.lateralSpeed * 0.55) % 360 + 360) % 360;
  state.horizonY = VIEW.horizonBase + plane.pitch * 150 + clamp((plane.alt - PLANE.startAlt) * 0.2, -26, 42);

  spawnContrail(dt);
  if (scoring) checkGates(prevDist);
  const ground = terrainHeight(plane.x, plane.dist);
  state.terrainWarning = plane.alt - ground < 34 && plane.dist < COURSE.runwayStart - 240 && state.mode === 'playing';
  return ground;
}

function checkGates(prevDist) {
  const plane = state.plane;
  for (const ring of state.course.rings) {
    if (ring.state !== 'open') continue;
    if (!(prevDist < ring.dist && plane.dist >= ring.dist)) continue;
    const err = Math.hypot(plane.x - ring.x, plane.alt - ring.alt);
    if (err <= ring.radius * 0.38) {
      ring.state = 'bullseye';
      state.bullseyes++;
      state.combo++;
      const points = SCORE.bullseye + state.combo * 40;
      state.score += points;
      state.gatesCleared++;
      showBanner('BULLSEYE', `+${points} · combo ×${state.combo}`, PALETTE.good);
      burst(ring.x, ring.alt, ring.dist, '#7ee787', 42, 26);
      audio.ringChime(true, state.combo);
    } else if (err <= ring.radius) {
      ring.state = 'cleared';
      state.combo++;
      const points = SCORE.ring + state.combo * 40;
      state.score += points;
      state.gatesCleared++;
      showBanner(`GATE ${ring.index + 1} CLEAR`, `+${points} · combo ×${state.combo}`);
      burst(ring.x, ring.alt, ring.dist, '#ffb454', 30, 20);
      audio.ringChime(false, state.combo);
    } else if (err <= ring.radius * 1.22) {
      ring.state = 'clipped';
      state.hull -= SCORE.nearMissHull;
      state.combo = 0;
      showBanner('CLIPPED THE RIM', `hull −${SCORE.nearMissHull}%`, PALETTE.danger);
      burst(plane.x, plane.alt, ring.dist, '#ff7a45', 26, 18);
      audio.clipClang();
    } else {
      ring.state = 'missed';
      state.combo = 0;
      showBanner(`GATE ${ring.index + 1} MISSED`, 'the next one is yours', PALETTE.dim);
      audio.missBuzz();
    }
    state.bestCombo = Math.max(state.bestCombo, state.combo);
  }
  while (state.nextRing < state.course.rings.length && state.course.rings[state.nextRing].state !== 'open') {
    state.nextRing++;
  }
}

function gradeFor(won) {
  if (!won) return state.gatesCleared >= 9 ? 'C' : state.gatesCleared >= 6 ? 'D' : 'E';
  if (state.score >= 6800) return 'S';
  if (state.score >= 5400) return 'A';
  if (state.score >= 4200) return 'B';
  return 'C';
}

function endRun(won, title, subtitle) {
  state.mode = 'ended';
  state.result = { won, title, subtitle, grade: gradeFor(won) };
  if (state.score > state.best) {
    state.best = state.score;
    try {
      localStorage.setItem(BEST_KEY, String(state.best));
    } catch {
      // Private browsing may refuse storage; the patrol still counts.
    }
  }
  audio.setEngine(0, false);
}

function checkEndings(ground) {
  const plane = state.plane;
  if (state.hull <= 0) {
    burst(plane.x, plane.alt, plane.dist + 10, '#ff5d5d', 60, 30);
    audio.crash();
    endRun(false, 'SHE CAME APART', 'The rim of one gate too many. The valley keeps the wreck.');
    return;
  }
  if (plane.alt <= ground + 1.6) {
    const onRunway =
      plane.dist >= COURSE.runwayStart - 12 &&
      plane.dist <= COURSE.runwayEnd &&
      Math.abs(plane.x) <= COURSE.runwayHalfWidth + 4 &&
      ground === 0;
    if (onRunway && plane.verticalSpeed > -15 && plane.speed < 90) {
      const gentle = plane.verticalSpeed > -6.5 && plane.speed < 62 && Math.abs(plane.x) < 13;
      const points = SCORE.landingBase + (gentle ? SCORE.gentleBonus : 0) +
        Math.round(state.timeLeft) * SCORE.timeBonusPerSecond + Math.round(state.hull) * 4;
      state.score += points;
      burst(plane.x, 3, plane.dist + 16, '#ffd98a', 36, 13);
      audio.touchdown(gentle);
      endRun(
        true,
        gentle ? 'GREASED IT' : 'TOUCHDOWN',
        gentle
          ? `A landing to tell the hangar about. +${points} for the arrival.`
          : `Down and rolling on runway 27. +${points} for the arrival.`,
      );
    } else if (onRunway) {
      audio.crash();
      endRun(false, 'TOO HOT, TOO HARD', 'Runway 27 is short at dusk. Slower, shallower, centred.');
    } else {
      burst(plane.x, plane.alt + 4, plane.dist + 12, '#ff7a45', 64, 32);
      audio.crash();
      endRun(false, 'INTO THE VALLEY FLOOR', 'The ridge always collects. Climb earlier next patrol.');
    }
    return;
  }
  if (plane.dist > COURSE.length + 60) {
    endRun(false, 'MISSED APPROACH', 'You sailed past runway 27 into the dark beyond the fence.');
    return;
  }
  if (state.timeLeft <= 0) {
    endRun(false, 'DARKNESS WINS', 'The last light left the valley before the wheels found it.');
  }
}

function startRun() {
  const best = state.best;
  state = freshState('playing');
  state.best = best;
  document.body.classList.add('playing');
  audio.unlock();
  audio.click();
  showBanner('WHEELS UP', 'gate 1 ahead — fly the amber ring');
}

function autopilotIntent() {
  const plane = state.plane;
  let targetX = 0;
  let targetAlt = 118;
  if (state.nextRing < state.course.rings.length) {
    const ring = state.course.rings[state.nextRing];
    targetX = ring.x;
    targetAlt = ring.alt;
  } else {
    targetX = 0;
    targetAlt = clamp((COURSE.runwayStart + 200 - plane.dist) * 0.09, 4, 90);
  }
  return {
    bank: clamp((targetX - plane.x) / 62, -1, 1),
    pitch: clamp((targetAlt - plane.alt) / 42, -1, 1),
    throttleDelta: 0,
    brake: false,
  };
}

function pointInButton(button) {
  const px = input.mouse.x * VIEW.width;
  const py = input.mouse.y * VIEW.height;
  return px >= button.x && px <= button.x + button.w && py >= button.y && py <= button.y + button.h;
}

function handleActions() {
  for (const action of input.takeActions()) {
    if (action === 'mute') {
      audio.unlock();
      const muted = audio.toggleMute();
      showBanner(muted ? 'SOUND OFF' : 'SOUND ON', '', PALETTE.dim);
    } else if (action === 'confirm' || action === 'click') {
      audio.unlock();
      if (state.mode === 'title' && (action === 'confirm' || pointInButton(START_BUTTON))) startRun();
      else if (state.mode === 'ended' && (action === 'confirm' || pointInButton(RESTART_BUTTON))) startRun();
      else if (state.mode === 'paused') state.mode = 'playing';
    } else if (action === 'pause') {
      if (state.mode === 'playing') state.mode = 'paused';
      else if (state.mode === 'paused') state.mode = 'playing';
    } else if (action === 'restart') {
      if (state.mode === 'playing' || state.mode === 'paused' || state.mode === 'ended') startRun();
    }
  }
}

function step(dt) {
  state.time += dt;
  if (state.banner) state.banner.life -= dt;
  state.hoverStart = pointInButton(START_BUTTON);
  state.hoverRestart = pointInButton(RESTART_BUTTON);
  updateParticles(dt);

  if (state.mode === 'title') {
    // Attract mode: the patrol flies itself behind the title.
    if (state.plane.dist > COURSE.runwayStart - 700) {
      const keepBest = state.best;
      state = freshState('title');
      state.best = keepBest;
    }
    fly(dt, autopilotIntent(), false);
    while (state.nextRing < state.course.rings.length &&
           state.course.rings[state.nextRing].dist < state.plane.dist) {
      state.nextRing++;
    }
    audio.setEngine(0, false);
    return;
  }
  if (state.mode !== 'playing') {
    audio.setEngine(0, false);
    return;
  }
  state.timeLeft -= dt;
  const ground = fly(dt, input.intent(), true);
  audio.setEngine(state.plane.throttle, true);
  checkEndings(ground);
}

// Screenshot / demo states: #shot-title, #shot-play, #shot-ring,
// #shot-landing, #shot-end. Each stages a real moment of the game with
// the autopilot, then freezes it so a capture is exact.
function stageShot(name) {
  const stepMany = (frames, intentFn) => {
    for (let i = 0; i < frames; i++) {
      state.time += 1 / 60;
      updateParticles(1 / 60);
      fly(1 / 60, intentFn(), state.mode === 'playing');
    }
  };
  if (name === 'shot-title') {
    state = freshState('title');
    state.best = 5240;
    state.plane.dist = 240;
    stepMany(55, autopilotIntent);
  } else if (name === 'shot-play') {
    state = freshState('playing');
    document.body.classList.add('playing');
    for (let i = 0; i < 3; i++) state.course.rings[i].state = 'cleared';
    state.nextRing = 3;
    state.gatesCleared = 3;
    state.combo = 3;
    state.bestCombo = 3;
    state.score = 1680;
    state.timeLeft = 138;
    state.plane.dist = state.course.rings[3].dist - 430;
    state.plane.x = 74;
    state.plane.alt = 138;
    stepMany(55, autopilotIntent);
  } else if (name === 'shot-ring') {
    state = freshState('playing');
    document.body.classList.add('playing');
    for (let i = 0; i < 5; i++) state.course.rings[i].state = i === 4 ? 'bullseye' : 'cleared';
    state.nextRing = 5;
    state.gatesCleared = 5;
    state.bullseyes = 2;
    state.combo = 5;
    state.bestCombo = 5;
    state.score = 3420;
    state.timeLeft = 104;
    const ring = state.course.rings[4];
    state.plane.dist = ring.dist + 34;
    state.plane.x = ring.x + 6;
    state.plane.alt = ring.alt + 4;
    state.plane.bank = -0.42;
    burst(ring.x, ring.alt, ring.dist, '#7ee787', 46, 26);
    showBanner('BULLSEYE', '+850 · combo ×5', PALETTE.good);
    stepMany(16, autopilotIntent);
    state.banner.life = 1.7;
  } else if (name === 'shot-landing') {
    state = freshState('playing');
    document.body.classList.add('playing');
    state.course.rings.forEach((ring) => { ring.state = 'cleared'; });
    state.nextRing = 12;
    state.gatesCleared = 11;
    state.bullseyes = 3;
    state.combo = 4;
    state.bestCombo = 6;
    state.score = 5860;
    state.timeLeft = 41;
    state.plane.dist = COURSE.runwayStart - 285;
    state.plane.x = 6;
    state.plane.alt = 31;
    state.plane.speed = 47;
    state.plane.throttle = 0.3;
    stepMany(40, autopilotIntent);
  } else if (name === 'shot-end') {
    state = freshState('playing');
    document.body.classList.add('playing');
    state.course.rings.forEach((ring) => { ring.state = 'cleared'; });
    state.nextRing = 12;
    state.gatesCleared = 11;
    state.bullseyes = 4;
    state.combo = 6;
    state.bestCombo = 6;
    state.score = 7240;
    state.hull = 91;
    state.timeLeft = 33;
    state.plane.dist = COURSE.runwayStart + 330;
    state.plane.alt = 3;
    state.plane.speed = 24;
    state.plane.throttle = 0.08;
    stepMany(30, () => ({ bank: 0, pitch: 0, throttleDelta: 0, brake: true }));
    state.plane.alt = 2;
    state.mode = 'ended';
    state.result = {
      won: true,
      title: 'GREASED IT',
      subtitle: 'A landing to tell the hangar about. +1838 for the arrival.',
      grade: 'S',
    };
  } else {
    return false;
  }
  state.frozen = true;
  state.horizonY = VIEW.horizonBase + state.plane.pitch * 150 +
    clamp((state.plane.alt - PLANE.startAlt) * 0.2, -26, 42);
  return true;
}

const shotName = location.hash.replace('#', '');
const staged = shotName.startsWith('shot-') && stageShot(shotName);
if (!staged) state.horizonY = VIEW.horizonBase;
document.body.classList.add('playing'); // JS is alive: hide the fallback note

let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (!state.frozen) {
    handleActions();
    step(dt);
  }
  renderer.draw(state);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
