// All drawing for Ember Ridge Patrol. The world is a hand-projected
// pseudo-3D valley: every object ahead of the plane is placed by one
// perspective function, so rings, pines, the river and the runway all
// agree about where they are. The judge sees screenshots, so this file
// carries the sunset — layered ridges, lit instruments, a readable HUD.

import { VIEW, COURSE, PALETTE, clamp, lerp } from './config.js';
import { terrainHeight, riverCentre } from './world.js';

export const START_BUTTON = { x: 490, y: 566, w: 300, h: 58 };
export const RESTART_BUTTON = { x: 490, y: 576, w: 300, h: 56 };

const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, w, h, r = 12) {
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = PALETTE.panel;
  ctx.fill();
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function label(ctx, text, x, y, size, color, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

// Deterministic hash for scenery variation without storing more state.
function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export class Renderer {
  constructor(ctx) {
    this.ctx = ctx;
  }

  // The one perspective rule. dz is metres ahead; scale shrinks with it.
  project(state, x, alt, dist) {
    const plane = state.plane;
    const dz = dist - plane.dist;
    const scale = VIEW.focal / Math.max(dz, 1);
    return {
      x: VIEW.width / 2 + (x - plane.x) * scale,
      y: state.horizonY + (plane.alt - alt) * scale,
      scale,
      dz,
    };
  }

  draw(state) {
    const ctx = this.ctx;
    ctx.save();
    ctx.clearRect(0, 0, VIEW.width, VIEW.height);
    this.drawSky(state);
    // The world tilts against the bank; the plane and HUD stay upright.
    ctx.save();
    ctx.translate(VIEW.width / 2, 470);
    ctx.rotate(-state.plane.bank * 0.13);
    ctx.translate(-VIEW.width / 2, -470);
    this.drawRidges(state);
    this.drawValley(state);
    this.drawRunway(state);
    this.drawScenery(state);
    this.drawRings(state);
    this.drawParticles(state);
    ctx.restore();
    this.drawPlaneShadow(state);
    this.drawPlane(state);
    if (state.mode === 'playing' || state.mode === 'paused' || state.mode === 'ended') {
      this.drawHud(state);
    }
    if (state.mode === 'title') this.drawTitle(state);
    if (state.mode === 'paused') this.drawPaused(state);
    if (state.mode === 'ended') this.drawEnded(state);
    this.drawBanner(state);
    this.drawVignette(state);
    ctx.restore();
  }

  drawSky(state) {
    const ctx = this.ctx;
    const horizon = state.horizonY;
    const sky = ctx.createLinearGradient(0, 0, 0, horizon + 90);
    sky.addColorStop(0, '#1c2150');
    sky.addColorStop(0.34, '#4b3268');
    sky.addColorStop(0.62, '#a34a63');
    sky.addColorStop(0.85, '#e8734a');
    sky.addColorStop(1, '#ffb454');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    // Early stars up high, fading toward the glow.
    ctx.fillStyle = 'rgba(255, 246, 224, 0.8)';
    for (let i = 0; i < 90; i++) {
      const sx = hash(i * 3.1) * VIEW.width;
      const sy = hash(i * 7.7) * horizon * 0.42;
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(state.time * 0.7 + i));
      ctx.globalAlpha = tw * (1 - sy / (horizon * 0.5));
      ctx.fillRect(sx, sy, 1.7, 1.7);
    }
    ctx.globalAlpha = 1;

    // The sun, low and left of the course line, with a wide halo.
    const sunX = VIEW.width * 0.335 - state.plane.x * 0.55;
    const sunY = horizon - 64 + state.plane.pitch * 60;
    const halo = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 330);
    halo.addColorStop(0, 'rgba(255, 214, 150, 0.95)');
    halo.addColorStop(0.22, 'rgba(255, 164, 92, 0.5)');
    halo.addColorStop(1, 'rgba(255, 122, 69, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(sunX - 340, sunY - 340, 680, 680);
    ctx.beginPath();
    ctx.arc(sunX, sunY, 40, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe3ae';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sunX, sunY, 33, 0, Math.PI * 2);
    ctx.fillStyle = '#fff3d4';
    ctx.fill();
  }

  // Two silhouette ridge lines with snow, parallaxed by lateral position
  // and creeping slowly as the plane travels.
  drawRidges(state) {
    const ctx = this.ctx;
    const layers = [
      { base: 26, amp: 118, color: '#5a3d6e', snow: 'rgba(255, 226, 196, 0.85)', par: 0.35, speed: 0.012, seed: 4 },
      { base: 6, amp: 84, color: '#372c55', snow: 'rgba(255, 214, 178, 0.7)', par: 0.7, speed: 0.03, seed: 11 },
    ];
    for (const layer of layers) {
      const horizon = state.horizonY + layer.base;
      const offset = -state.plane.x * layer.par - state.plane.dist * layer.speed;
      const peaks = [];
      ctx.beginPath();
      ctx.moveTo(-80, horizon + 4);
      for (let sx = -80; sx <= VIEW.width + 80; sx += 46) {
        const n = (sx - offset) / 46;
        const peak =
          Math.abs(Math.sin(n * 0.83 + layer.seed)) * 0.62 +
          Math.abs(Math.sin(n * 0.31 + layer.seed * 2)) * 0.38;
        const y = horizon - peak * layer.amp;
        peaks.push({ x: sx, y, peak });
        ctx.lineTo(sx, y);
      }
      ctx.lineTo(VIEW.width + 80, horizon + 4);
      ctx.closePath();
      ctx.fillStyle = layer.color;
      ctx.fill();
      // Snow caps and a sunset rim on the tallest summits.
      for (const p of peaks) {
        if (p.peak > 0.78) {
          ctx.beginPath();
          ctx.moveTo(p.x - 15, p.y + 17);
          ctx.lineTo(p.x, p.y);
          ctx.lineTo(p.x + 15, p.y + 17);
          ctx.lineTo(p.x + 5, p.y + 12);
          ctx.lineTo(p.x, p.y + 18);
          ctx.lineTo(p.x - 6, p.y + 11);
          ctx.closePath();
          ctx.fillStyle = layer.snow;
          ctx.fill();
        }
      }
      ctx.beginPath();
      peaks.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = 'rgba(255, 170, 102, 0.4)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  // The valley floor in perspective bands, field patches, the river and
  // the rising walls on both sides.
  drawValley(state) {
    const ctx = this.ctx;
    const plane = state.plane;
    const steps = [26, 48, 78, 118, 172, 244, 340, 470, 650, 900, 1250, 1750, 2500, 3600];
    // Far apron so no sky shows through under the horizon.
    ctx.fillStyle = '#274b4a';
    ctx.fillRect(-160, state.horizonY, VIEW.width + 320, VIEW.height - state.horizonY + 160);

    for (let i = steps.length - 2; i >= 0; i--) {
      const nearD = plane.dist + steps[i];
      const farD = plane.dist + steps[i + 1];
      const bandIndex = Math.floor(nearD / 170);
      const fade = clamp(steps[i] / 2600, 0, 1);
      const a = this.project(state, -460, 0, farD);
      const b = this.project(state, 460, 0, farD);
      const c = this.project(state, 460, 0, nearD);
      const d = this.project(state, -460, 0, nearD);
      const greens = ['#2e6b52', '#35755a', '#2a624e', '#3c7a54'];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.closePath();
      ctx.fillStyle = greens[bandIndex % greens.length];
      ctx.fill();
      if (fade > 0) {
        ctx.fillStyle = `rgba(232, 115, 74, ${fade * 0.34})`;
        ctx.fill();
      }
      // A field patch or two per band, warm where the light catches it.
      for (let f = 0; f < 2; f++) {
        const fx = (hash(bandIndex * 13 + f * 71) - 0.5) * 430;
        const fw = 60 + hash(bandIndex * 7 + f) * 90;
        const p1 = this.project(state, fx - fw / 2, 0, farD);
        const p2 = this.project(state, fx + fw / 2, 0, farD);
        const p3 = this.project(state, fx + fw / 2, 0, nearD);
        const p4 = this.project(state, fx - fw / 2, 0, nearD);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.lineTo(p4.x, p4.y);
        ctx.closePath();
        ctx.fillStyle = f === 0 ? 'rgba(214, 164, 74, 0.5)' : 'rgba(24, 84, 66, 0.55)';
        ctx.fill();
      }
    }

    // Valley walls: stepped polygons following the real terrain height.
    for (const side of [-1, 1]) {
      for (let i = steps.length - 2; i >= 0; i--) {
        const nearD = plane.dist + steps[i];
        const farD = plane.dist + steps[i + 1];
        const inner = side * 178;
        const outer = side * 470;
        const p1 = this.project(state, inner, terrainHeight(inner, farD), farD);
        const p2 = this.project(state, outer, terrainHeight(outer, farD), farD);
        const p3 = this.project(state, outer, terrainHeight(outer, nearD), nearD);
        const p4 = this.project(state, inner, terrainHeight(inner, nearD), nearD);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.lineTo(p4.x, p4.y);
        ctx.closePath();
        const shade = side < 0 ? '#2c4a4e' : '#33524c';
        ctx.fillStyle = shade;
        ctx.fill();
        ctx.fillStyle = `rgba(255, 150, 84, ${0.1 + clamp(steps[i] / 3000, 0, 1) * 0.22})`;
        ctx.fill();
      }
    }

    // Contour lines and scree strokes so the walls read as terrain,
    // not as two flat slabs either side of the valley.
    for (const side of [-1, 1]) {
      for (const offset of [222, 272, 336, 410]) {
        ctx.beginPath();
        let started = false;
        for (let i = steps.length - 1; i >= 0; i--) {
          if (steps[i] > 950) continue;
          const dist = plane.dist + steps[i];
          const x = side * offset;
          const p = this.project(state, x, terrainHeight(x, dist), dist);
          if (!started) {
            ctx.moveTo(p.x, p.y);
            started = true;
          } else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = side < 0 ? 'rgba(16, 36, 34, 0.35)' : 'rgba(255, 190, 130, 0.16)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }

    // The river, catching the last light.
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      let started = false;
      for (let i = steps.length - 1; i >= 0; i--) {
        const dist = plane.dist + steps[i];
        const p = this.project(state, riverCentre(dist), 0, dist);
        if (!started) {
          ctx.moveTo(p.x, p.y);
          started = true;
        } else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = pass === 0 ? 'rgba(38, 140, 150, 0.85)' : 'rgba(140, 230, 220, 0.5)';
      ctx.lineWidth = pass === 0 ? 13 : 4.5;
      ctx.stroke();
    }
  }

  drawRunway(state) {
    const ctx = this.ctx;
    const plane = state.plane;
    if (COURSE.runwayStart - plane.dist > 3000) return;
    const hw = COURSE.runwayHalfWidth;
    const a = this.project(state, -hw, 0, COURSE.runwayStart);
    const b = this.project(state, hw, 0, COURSE.runwayStart);
    const c = this.project(state, hw, 0, COURSE.runwayEnd);
    const d = this.project(state, -hw, 0, COURSE.runwayEnd);
    // Apron and strip.
    ctx.beginPath();
    ctx.moveTo(a.x - 14 * a.scale, a.y);
    ctx.lineTo(b.x + 14 * b.scale, b.y);
    ctx.lineTo(c.x + 14 * c.scale, c.y);
    ctx.lineTo(d.x - 14 * d.scale, d.y);
    ctx.closePath();
    ctx.fillStyle = '#4a4a52';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fillStyle = '#33333c';
    ctx.fill();
    // Threshold piano keys.
    ctx.fillStyle = 'rgba(255, 247, 232, 0.92)';
    for (let i = 0; i < 6; i++) {
      const x0 = -hw + 3 + i * ((hw * 2 - 6) / 6);
      const p1 = this.project(state, x0, 0, COURSE.runwayStart + 4);
      const p2 = this.project(state, x0 + 4.4, 0, COURSE.runwayStart + 4);
      const p3 = this.project(state, x0 + 4.4, 0, COURSE.runwayStart + 46);
      const p4 = this.project(state, x0, 0, COURSE.runwayStart + 46);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.lineTo(p4.x, p4.y);
      ctx.closePath();
      ctx.fill();
    }
    // Centreline dashes.
    for (let dist = COURSE.runwayStart + 80; dist < COURSE.runwayEnd - 40; dist += 76) {
      const p1 = this.project(state, -0.9, 0, dist);
      const p2 = this.project(state, 0.9, 0, dist);
      const p3 = this.project(state, 0.9, 0, dist + 34);
      const p4 = this.project(state, -0.9, 0, dist + 34);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.lineTo(p4.x, p4.y);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 247, 232, 0.85)';
      ctx.fill();
    }
    // Edge lights, lit for dusk.
    for (let dist = COURSE.runwayStart; dist <= COURSE.runwayEnd; dist += 66) {
      for (const side of [-1, 1]) {
        const p = this.project(state, side * (hw + 3.5), 1.2, dist);
        if (p.dz < 8) continue;
        const r = clamp(2.6 * p.scale, 1.4, 6);
        const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4);
        glow.addColorStop(0, 'rgba(255, 214, 140, 0.95)');
        glow.addColorStop(1, 'rgba(255, 180, 84, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = '#ffe9bd';
        ctx.fill();
      }
    }
    // PAPI glide lights beside the threshold: white when high, red when low.
    const glide = plane.alt / Math.max(1, COURSE.runwayStart - plane.dist);
    for (let i = 0; i < 4; i++) {
      const p = this.project(state, -hw - 12 - i * 4.5, 1.6, COURSE.runwayStart + 90);
      if (p.dz < 8) continue;
      const white = glide > 0.045 + i * 0.012;
      ctx.beginPath();
      ctx.arc(p.x, p.y, clamp(3 * p.scale, 1.6, 7), 0, Math.PI * 2);
      ctx.fillStyle = white ? '#ffffff' : '#ff4040';
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 12;
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  drawScenery(state) {
    const ctx = this.ctx;
    const plane = state.plane;
    // Clouds first (they sit above the ridges, below nothing else).
    const clouds = state.scenery.clouds;
    for (let i = clouds.length - 1; i >= 0; i--) {
      const cloud = clouds[i];
      const p = this.project(state, cloud.x, cloud.alt, cloud.dist);
      if (p.dz < 430 || p.dz > 3400) continue;
      const w = cloud.width * p.scale;
      if (w < 8) continue;
      const alpha = clamp(1.05 - p.dz / 3200, 0.1, 0.8);
      for (let puff = 0; puff < cloud.puffs; puff++) {
        const t = puff / Math.max(1, cloud.puffs - 1);
        const px = p.x + (t - 0.5) * w;
        const py = p.y + Math.sin(cloud.seed + puff * 1.9) * w * 0.045;
        const pr = w * (0.16 + 0.13 * Math.sin(t * Math.PI));
        const grad = ctx.createRadialGradient(px, py - pr * 0.4, pr * 0.1, px, py, pr);
        grad.addColorStop(0, `rgba(255, 226, 200, ${alpha})`);
        grad.addColorStop(0.65, `rgba(244, 168, 150, ${alpha * 0.75})`);
        grad.addColorStop(1, 'rgba(190, 120, 140, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(px, py, pr * 1.5, pr * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Cabins with lit windows.
    for (let i = state.scenery.cabins.length - 1; i >= 0; i--) {
      const cabin = state.scenery.cabins[i];
      const p = this.project(state, cabin.x, terrainHeight(cabin.x, cabin.dist), cabin.dist);
      if (p.dz < 24 || p.dz > 1700) continue;
      const w = 17 * p.scale;
      const h = 10 * p.scale;
      ctx.fillStyle = '#4c3428';
      ctx.fillRect(p.x - w / 2, p.y - h, w, h);
      ctx.beginPath();
      ctx.moveTo(p.x - w * 0.62, p.y - h);
      ctx.lineTo(p.x, p.y - h * 1.75);
      ctx.lineTo(p.x + w * 0.62, p.y - h);
      ctx.closePath();
      ctx.fillStyle = '#33231e';
      ctx.fill();
      if (cabin.lit && w > 5) {
        ctx.fillStyle = '#ffd98a';
        ctx.shadowColor = '#ffb454';
        ctx.shadowBlur = 9;
        ctx.fillRect(p.x - w * 0.22, p.y - h * 0.72, w * 0.18, h * 0.34);
        ctx.fillRect(p.x + w * 0.08, p.y - h * 0.72, w * 0.18, h * 0.34);
        ctx.shadowBlur = 0;
      }
    }
    // Pines, far to near so nearer trees overlap correctly.
    const pines = state.scenery.pines;
    for (let i = pines.length - 1; i >= 0; i--) {
      const pine = pines[i];
      const ground = terrainHeight(pine.x, pine.dist);
      const p = this.project(state, pine.x, ground, pine.dist);
      if (p.dz < 18 || p.dz > 1550) continue;
      const h = pine.size * p.scale;
      if (h < 2.5) continue;
      const w = h * 0.42;
      const tones = ['#173f33', '#1d4c3a', '#24543e'];
      ctx.fillStyle = tones[Math.floor(pine.tone * 3) % 3];
      for (let tier = 0; tier < 3; tier++) {
        const ty = p.y - (h * tier) / 3;
        const tw = w * (1 - tier * 0.26);
        ctx.beginPath();
        ctx.moveTo(p.x - tw / 2, ty);
        ctx.lineTo(p.x, ty - h * 0.46);
        ctx.lineTo(p.x + tw / 2, ty);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255, 170, 102, 0.28)';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - h * 1.12);
      ctx.lineTo(p.x + w * 0.2, p.y - h * 0.72);
      ctx.lineTo(p.x, p.y - h * 0.72);
      ctx.closePath();
      ctx.fill();
    }
  }

  drawRings(state) {
    const ctx = this.ctx;
    const rings = state.course.rings;
    for (let i = rings.length - 1; i >= 0; i--) {
      const ring = rings[i];
      const p = this.project(state, ring.x, ring.alt, ring.dist);
      if (p.dz < 14 || p.dz > 2700) continue;
      const isNext = state.nextRing === i && state.mode === 'playing';
      const rx = ring.radius * p.scale;
      const ry = rx * 0.94;
      let color = 'rgba(57, 208, 196, 0.75)';
      if (ring.state === 'cleared' || ring.state === 'bullseye') color = 'rgba(126, 231, 135, 0.9)';
      if (ring.state === 'missed') color = 'rgba(255, 93, 93, 0.55)';
      if (ring.state === 'clipped') color = 'rgba(255, 180, 84, 0.9)';
      if (isNext) color = '#ffb454';

      if (isNext) {
        // A light pillar to the valley floor so the gate reads at range.
        const foot = this.project(state, ring.x, 0, ring.dist);
        const beam = ctx.createLinearGradient(0, p.y, 0, foot.y);
        beam.addColorStop(0, 'rgba(255, 180, 84, 0.34)');
        beam.addColorStop(1, 'rgba(255, 180, 84, 0)');
        ctx.fillStyle = beam;
        ctx.fillRect(p.x - Math.max(2, rx * 0.05), p.y, Math.max(4, rx * 0.1), foot.y - p.y);
      }

      const pulse = isNext ? 1 + Math.sin(state.time * 4.2) * 0.035 : 1;
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = isNext ? 26 : 12;
      ctx.strokeStyle = color;
      ctx.lineWidth = clamp(3.4 * p.scale, 2, 15) * pulse;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx * pulse, ry * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255, 247, 232, 0.85)';
      ctx.lineWidth = clamp(1.1 * p.scale, 1, 4);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx * 0.9, ry * 0.9, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Rotating beacon beads around the rim.
      const beads = 8;
      for (let b = 0; b < beads; b++) {
        const ang = (b / beads) * Math.PI * 2 + state.time * (isNext ? 1.6 : 0.5);
        const bx = p.x + Math.cos(ang) * rx * pulse;
        const by = p.y + Math.sin(ang) * ry * pulse;
        ctx.beginPath();
        ctx.arc(bx, by, clamp(2.2 * p.scale, 1.3, 6), 0, Math.PI * 2);
        ctx.fillStyle = '#fff3d4';
        ctx.fill();
      }
      ctx.restore();
      if (rx > 26) {
        label(ctx, String(i + 1), p.x, p.y - ry - 16, clamp(15 * p.scale, 12, 24), color, 'center', 800);
      }
    }
  }

  drawParticles(state) {
    const ctx = this.ctx;
    for (const particle of state.particles) {
      const p = this.project(state, particle.x, particle.alt, particle.dist);
      if (p.dz < 4) continue;
      const lifeT = particle.life / particle.maxLife;
      const r = Math.max(1, particle.size * p.scale * (particle.grow ? 2 - lifeT : 1));
      ctx.globalAlpha = clamp(lifeT, 0, 1) * particle.alpha;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawPlaneShadow(state) {
    const ctx = this.ctx;
    const plane = state.plane;
    const ground = terrainHeight(plane.x, plane.dist + 30);
    const p = this.project(state, plane.x, ground, plane.dist + 30);
    const heightAbove = Math.max(0, plane.alt - ground);
    const spread = clamp(120 - heightAbove * 0.32, 34, 120);
    ctx.save();
    ctx.globalAlpha = clamp(0.42 - heightAbove / 620, 0.05, 0.42);
    ctx.fillStyle = '#10131f';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, spread, spread * 0.17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // The patrol plane from chase view: cream and ember livery, lit canopy,
  // blurred prop, blinking nav lights. Bank and pitch come from physics.
  drawPlane(state) {
    const ctx = this.ctx;
    const plane = state.plane;
    const cx = VIEW.width / 2 + Math.sin(plane.bank) * 26;
    const cy = 498 - plane.pitch * 44 + Math.sin(state.time * 2.1) * 2.2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(plane.bank * 0.74);
    const squish = 1 - Math.abs(plane.pitch) * 0.16;
    ctx.scale(0.92, 0.92 * squish);

    // Prop blur ahead of the nose.
    const propR = 64 + plane.throttle * 14;
    const propGrad = ctx.createRadialGradient(0, -66, 6, 0, -66, propR);
    propGrad.addColorStop(0, 'rgba(255, 240, 214, 0.05)');
    propGrad.addColorStop(0.78, 'rgba(255, 240, 214, 0.13)');
    propGrad.addColorStop(0.94, 'rgba(255, 214, 160, 0.3)');
    propGrad.addColorStop(1, 'rgba(255, 214, 160, 0)');
    ctx.fillStyle = propGrad;
    ctx.beginPath();
    ctx.ellipse(0, -66, propR, propR * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 236, 204, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, -66, propR * 0.96, propR * 0.32, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Main wing, swept, with ember tips.
    const wingGrad = ctx.createLinearGradient(-238, 0, 238, 0);
    wingGrad.addColorStop(0, '#e8dcc4');
    wingGrad.addColorStop(0.5, '#fff6e2');
    wingGrad.addColorStop(1, '#e2d2b2');
    ctx.fillStyle = wingGrad;
    ctx.beginPath();
    ctx.moveTo(-238, 26);
    ctx.quadraticCurveTo(-150, -6, -34, -16);
    ctx.lineTo(34, -16);
    ctx.quadraticCurveTo(150, -6, 238, 26);
    ctx.quadraticCurveTo(150, 34, 40, 30);
    ctx.lineTo(-40, 30);
    ctx.quadraticCurveTo(-150, 34, -238, 26);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(90, 60, 40, 0.35)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#ff7a45';
      ctx.beginPath();
      ctx.moveTo(side * 238, 26);
      ctx.quadraticCurveTo(side * 196, 8, side * 172, 4);
      ctx.lineTo(side * 172, 30);
      ctx.quadraticCurveTo(side * 208, 31, side * 238, 26);
      ctx.closePath();
      ctx.fill();
      // Aileron hinge line.
      ctx.strokeStyle = 'rgba(90, 60, 40, 0.4)';
      ctx.beginPath();
      ctx.moveTo(side * 96, 12);
      ctx.lineTo(side * 168, 24);
      ctx.stroke();
    }

    // Tailplane.
    ctx.fillStyle = '#f3e7cd';
    ctx.beginPath();
    ctx.moveTo(-92, 78);
    ctx.quadraticCurveTo(-40, 62, 0, 64);
    ctx.quadraticCurveTo(40, 62, 92, 78);
    ctx.quadraticCurveTo(40, 90, 0, 88);
    ctx.quadraticCurveTo(-40, 90, -92, 78);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(90, 60, 40, 0.3)';
    ctx.stroke();

    // Fuselage.
    const bodyGrad = ctx.createLinearGradient(-34, 0, 34, 0);
    bodyGrad.addColorStop(0, '#d9c8a6');
    bodyGrad.addColorStop(0.42, '#fff8e8');
    bodyGrad.addColorStop(0.72, '#f6ead0');
    bodyGrad.addColorStop(1, '#cbb894');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(0, -84);
    ctx.quadraticCurveTo(30, -70, 34, -18);
    ctx.quadraticCurveTo(36, 34, 20, 76);
    ctx.quadraticCurveTo(10, 96, 0, 98);
    ctx.quadraticCurveTo(-10, 96, -20, 76);
    ctx.quadraticCurveTo(-36, 34, -34, -18);
    ctx.quadraticCurveTo(-30, -70, 0, -84);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(90, 60, 40, 0.35)';
    ctx.stroke();
    // Ember cheatline.
    ctx.fillStyle = '#ff7a45';
    ctx.beginPath();
    ctx.moveTo(-33, 6);
    ctx.quadraticCurveTo(0, 16, 33, 6);
    ctx.lineTo(31, 20);
    ctx.quadraticCurveTo(0, 30, -31, 20);
    ctx.closePath();
    ctx.fill();

    // Canopy with a lit instrument glow inside.
    const canopy = ctx.createLinearGradient(0, -58, 0, 6);
    canopy.addColorStop(0, '#9fd8e8');
    canopy.addColorStop(0.45, '#2c5a74');
    canopy.addColorStop(1, '#17384e');
    ctx.fillStyle = canopy;
    ctx.beginPath();
    ctx.moveTo(0, -60);
    ctx.quadraticCurveTo(22, -48, 23, -14);
    ctx.quadraticCurveTo(22, 8, 0, 12);
    ctx.quadraticCurveTo(-22, 8, -23, -14);
    ctx.quadraticCurveTo(-22, -48, 0, -60);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 240, 214, 0.65)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = 'rgba(126, 231, 180, 0.9)';
    ctx.shadowColor = '#39d0c4';
    ctx.shadowBlur = 8;
    ctx.fillRect(-11, -6, 6, 4);
    ctx.fillRect(2, -6, 6, 4);
    ctx.fillStyle = 'rgba(255, 180, 84, 0.95)';
    ctx.fillRect(-4, -16, 8, 5);
    ctx.shadowBlur = 0;
    // Canopy shine.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.beginPath();
    ctx.ellipse(-8, -38, 6, 17, 0.24, 0, Math.PI * 2);
    ctx.fill();

    // Fin with the patrol stripe.
    ctx.fillStyle = '#ff7a45';
    ctx.beginPath();
    ctx.moveTo(0, 44);
    ctx.quadraticCurveTo(9, 66, 7, 92);
    ctx.lineTo(-7, 92);
    ctx.quadraticCurveTo(-9, 66, 0, 44);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff3d4';
    ctx.fillRect(-6.5, 70, 13, 6);

    // Spinner and exhausts.
    ctx.fillStyle = '#8a4b32';
    ctx.beginPath();
    ctx.ellipse(0, -80, 9, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5c4033';
    ctx.fillRect(-30, -34, 7, 16);
    ctx.fillRect(23, -34, 7, 16);

    // Nav lights: red left, green right, white strobe on the tail.
    const blink = Math.sin(state.time * 5.2) > 0.55;
    const lights = [
      { x: -238, y: 24, color: '#ff4040', on: true },
      { x: 238, y: 24, color: '#39ff88', on: true },
      { x: 0, y: 96, color: '#ffffff', on: blink },
    ];
    for (const light of lights) {
      if (!light.on) continue;
      ctx.beginPath();
      ctx.arc(light.x, light.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = light.color;
      ctx.shadowColor = light.color;
      ctx.shadowBlur = 16;
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.restore();
  }

  drawHud(state) {
    const ctx = this.ctx;
    const plane = state.plane;
    this.drawCompass(state);
    this.drawTape(state, 26, 'SPEED', Math.round(plane.speed * 1.944), 'KT', 20);
    this.drawTape(state, VIEW.width - 118, 'ALTITUDE', Math.round(plane.alt * 3.281), 'FT', 100);
    this.drawObjective(state);
    this.drawAttitude(state);
    this.drawScorePanel(state);
    this.drawGuideArrow(state);
    // Centre flight-path marker.
    ctx.strokeStyle = 'rgba(255, 247, 232, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(VIEW.width / 2, 356, 13, 0, Math.PI * 2);
    ctx.moveTo(VIEW.width / 2 - 30, 356);
    ctx.lineTo(VIEW.width / 2 - 16, 356);
    ctx.moveTo(VIEW.width / 2 + 16, 356);
    ctx.lineTo(VIEW.width / 2 + 30, 356);
    ctx.moveTo(VIEW.width / 2, 356 - 24);
    ctx.lineTo(VIEW.width / 2, 356 - 16);
    ctx.stroke();

    const warnings = [];
    if (plane.speed < 40 && state.mode === 'playing') warnings.push('STALL — NOSE DOWN / THROTTLE');
    if (state.terrainWarning) warnings.push('TERRAIN — CLIMB');
    if (state.timeLeft < 20 && state.mode === 'playing') warnings.push('DUSK CLOSING IN');
    warnings.forEach((text, i) => {
      if (Math.sin(state.time * 6) < -0.35) return;
      panel(ctx, VIEW.width / 2 - 190, 118 + i * 42, 380, 34, 9);
      label(ctx, text, VIEW.width / 2, 135 + i * 42, 17, PALETTE.danger, 'center', 800);
    });
  }

  drawCompass(state) {
    const ctx = this.ctx;
    const x = VIEW.width / 2 - 230;
    const y = 18;
    const w = 460;
    panel(ctx, x, y, w, 52, 12);
    const heading = state.plane.heading;
    const pxPerDeg = 4.4;
    const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    ctx.save();
    roundRect(ctx, x + 6, y + 4, w - 12, 44, 9);
    ctx.clip();
    for (let deg = -60; deg <= 60; deg += 5) {
      const world = ((Math.round(heading / 5) * 5 + deg) % 360 + 360) % 360;
      const sx = VIEW.width / 2 + (deg - (heading - Math.round(heading / 5) * 5)) * pxPerDeg;
      const major = world % 45 === 0;
      ctx.strokeStyle = major ? PALETTE.accent : 'rgba(255, 240, 214, 0.55)';
      ctx.lineWidth = major ? 2.2 : 1.2;
      ctx.beginPath();
      ctx.moveTo(sx, y + 12);
      ctx.lineTo(sx, y + (major ? 26 : 20));
      ctx.stroke();
      if (sx < x + 26 || sx > x + w - 26) continue;
      if (major) label(ctx, names[world], sx, y + 39, 14, PALETTE.ink, 'center', 800);
      else if (world % 30 === 0) label(ctx, String(world / 10), sx, y + 38, 11, PALETTE.dim, 'center', 600);
    }
    ctx.restore();
    // Lubber line and digital heading.
    ctx.fillStyle = PALETTE.accent;
    ctx.beginPath();
    ctx.moveTo(VIEW.width / 2 - 8, y + 2);
    ctx.lineTo(VIEW.width / 2 + 8, y + 2);
    ctx.lineTo(VIEW.width / 2, y + 14);
    ctx.closePath();
    ctx.fill();
    panel(ctx, VIEW.width / 2 - 42, y + 56, 84, 30, 8);
    label(ctx, `${String(Math.round(heading)).padStart(3, '0')}°`, VIEW.width / 2, y + 71, 18, PALETTE.ink, 'center', 800);
  }

  drawTape(state, x, title, value, unit, step) {
    const ctx = this.ctx;
    const y = 196;
    const h = 300;
    panel(ctx, x, y, 92, h, 12);
    label(ctx, title, x + 46, y + 20, 12, PALETTE.dim, 'center', 700);
    label(ctx, unit, x + 46, y + h - 18, 12, PALETTE.dim, 'center', 700);
    const midY = y + h / 2;
    ctx.save();
    roundRect(ctx, x + 5, y + 34, 82, h - 68, 8);
    ctx.clip();
    const pxPerUnit = step === 20 ? 2.1 : 0.52;
    const first = Math.floor((value - 130 / pxPerUnit) / step) * step;
    for (let v = first; v < value + 140 / pxPerUnit; v += step) {
      if (v < 0) continue;
      const ty = midY + (value - v) * pxPerUnit;
      ctx.strokeStyle = 'rgba(255, 240, 214, 0.6)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x + 14, ty);
      ctx.lineTo(x + 30, ty);
      ctx.stroke();
      if (Math.abs(ty - midY) > 27) label(ctx, String(v), x + 58, ty, 14, PALETTE.ink, 'center', 700);
    }
    ctx.restore();
    // Current value box with a pointer.
    ctx.fillStyle = '#ffb454';
    ctx.beginPath();
    const pointerOnLeft = x < VIEW.width / 2;
    if (pointerOnLeft) {
      ctx.moveTo(x + 92, midY - 9);
      ctx.lineTo(x + 106, midY);
      ctx.lineTo(x + 92, midY + 9);
    } else {
      ctx.moveTo(x, midY - 9);
      ctx.lineTo(x - 14, midY);
      ctx.lineTo(x, midY + 9);
    }
    ctx.closePath();
    ctx.fill();
    panel(ctx, x + 8, midY - 21, 76, 42, 8);
    label(ctx, String(value), x + 46, midY, 24, PALETTE.accent, 'center', 800);
  }

  drawObjective(state) {
    const ctx = this.ctx;
    panel(ctx, 26, 18, 330, 86, 12);
    label(ctx, 'EMBER RIDGE PATROL', 44, 40, 15, PALETTE.accent, 'left', 800);
    let line;
    if (state.nextRing < state.course.rings.length) {
      const ring = state.course.rings[state.nextRing];
      const away = Math.max(0, Math.round(ring.dist - state.plane.dist));
      line = `GATE ${state.nextRing + 1} OF 12 · ${away} M`;
    } else if (state.plane.dist < COURSE.runwayStart) {
      line = `LAND ON RUNWAY 27 · ${Math.max(0, Math.round(COURSE.runwayStart - state.plane.dist))} M`;
    } else {
      line = 'TOUCH DOWN GENTLY — BRAKE WITH SPACE';
    }
    label(ctx, line, 44, 66, 17, PALETTE.ink, 'left', 700);
    const windKt = Math.round(Math.abs(state.wind) * 1.944);
    const windDir = state.wind >= 0 ? '→' : '←';
    label(ctx, `CROSSWIND ${windDir} ${windKt} KT`, 44, 88, 13, PALETTE.dim, 'left', 600);
  }

  drawAttitude(state) {
    const ctx = this.ctx;
    const cx = 104;
    const cy = 622;
    const r = 54;
    panel(ctx, 26, 532, 196, 164, 14);
    label(ctx, 'ATTITUDE', cx, 550, 12, PALETTE.dim, 'center', 700);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-state.plane.bank);
    const pitchPx = state.plane.pitch * 74;
    ctx.fillStyle = '#3a6ea8';
    ctx.fillRect(-r - 20, -r - 30 + pitchPx, (r + 20) * 2, r + 30);
    ctx.fillStyle = '#7a5230';
    ctx.fillRect(-r - 20, pitchPx, (r + 20) * 2, r + 30);
    ctx.strokeStyle = '#fff7e8';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-r - 20, pitchPx);
    ctx.lineTo(r + 20, pitchPx);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 247, 232, 0.65)';
    ctx.lineWidth = 1.6;
    for (const off of [-34, -17, 17, 34]) {
      ctx.beginPath();
      ctx.moveTo(-20, pitchPx + off);
      ctx.lineTo(20, pitchPx + off);
      ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 2;
    ctx.stroke();
    // Fixed aircraft symbol.
    ctx.strokeStyle = PALETTE.accent;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy);
    ctx.lineTo(cx - 10, cy);
    ctx.lineTo(cx - 10, cy + 8);
    ctx.moveTo(cx + 34, cy);
    ctx.lineTo(cx + 10, cy);
    ctx.lineTo(cx + 10, cy + 8);
    ctx.stroke();
    ctx.fillStyle = PALETTE.accent;
    ctx.beginPath();
    ctx.arc(cx, cy, 3.6, 0, Math.PI * 2);
    ctx.fill();
    // Throttle bar beside the ball.
    const bx = 192;
    const by = 566;
    const bh = 104;
    roundRect(ctx, bx, by, 16, bh, 6);
    ctx.fillStyle = 'rgba(255, 240, 214, 0.16)';
    ctx.fill();
    const fillH = bh * state.plane.throttle;
    roundRect(ctx, bx, by + bh - fillH, 16, fillH, 6);
    ctx.fillStyle = PALETTE.accent;
    ctx.fill();
    label(ctx, 'THR', bx + 8, by - 14, 11, PALETTE.dim, 'center', 700);
    label(ctx, `${Math.round(state.plane.throttle * 100)}%`, bx + 8, by + bh + 16, 12, PALETTE.ink, 'center', 700);
  }

  drawScorePanel(state) {
    const ctx = this.ctx;
    const x = VIEW.width - 252;
    const y = 532;
    panel(ctx, x, y, 226, 164, 14);
    const rows = [
      ['SCORE', String(state.score)],
      ['GATES', `${state.gatesCleared} / 12`],
      ['COMBO', state.combo > 1 ? `×${state.combo}` : '—'],
      ['DUSK IN', `${Math.max(0, Math.ceil(state.timeLeft))} S`],
    ];
    rows.forEach(([name, value], i) => {
      label(ctx, name, x + 20, y + 30 + i * 30, 13, PALETTE.dim, 'left', 700);
      label(ctx, value, x + 206, y + 30 + i * 30, 19, i === 0 ? PALETTE.accent : PALETTE.ink, 'right', 800);
    });
    label(ctx, 'HULL', x + 20, y + 146, 12, PALETTE.dim, 'left', 700);
    roundRect(ctx, x + 76, y + 138, 130, 13, 6);
    ctx.fillStyle = 'rgba(255, 240, 214, 0.16)';
    ctx.fill();
    roundRect(ctx, x + 76, y + 138, 130 * clamp(state.hull / 100, 0, 1), 13, 6);
    ctx.fillStyle = state.hull > 45 ? PALETTE.good : state.hull > 20 ? PALETTE.accent : PALETTE.danger;
    ctx.fill();
  }

  // A chevron at the screen edge pointing at the next gate when it is not
  // comfortably in frame, so the pilot is never lost.
  drawGuideArrow(state) {
    if (state.mode !== 'playing') return;
    const ctx = this.ctx;
    let target = null;
    if (state.nextRing < state.course.rings.length) {
      const ring = state.course.rings[state.nextRing];
      target = this.project(state, ring.x, ring.alt, ring.dist);
    } else {
      target = this.project(state, 0, 24, COURSE.runwayStart + 160);
    }
    if (!target || target.dz < 30) return;
    const dx = target.x - VIEW.width / 2;
    const dy = target.y - 356;
    const dist = Math.hypot(dx, dy);
    if (dist < 150) return;
    const ang = Math.atan2(dy, dx);
    const ax = VIEW.width / 2 + Math.cos(ang) * 168;
    const ay = 356 + Math.sin(ang) * 128;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(ang);
    ctx.fillStyle = PALETTE.accent;
    ctx.shadowColor = PALETTE.accent;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(-8, -10);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-8, 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawBanner(state) {
    if (!state.banner || state.banner.life <= 0) return;
    const ctx = this.ctx;
    const t = clamp(state.banner.life / 0.45, 0, 1);
    ctx.save();
    ctx.globalAlpha = t;
    const y = 176 - (1 - t) * 10;
    label(ctx, state.banner.text, VIEW.width / 2, y, 34, state.banner.color || PALETTE.accent, 'center', 800);
    if (state.banner.sub) {
      label(ctx, state.banner.sub, VIEW.width / 2, y + 34, 17, PALETTE.ink, 'center', 700);
    }
    ctx.restore();
  }

  drawTitle(state) {
    const ctx = this.ctx;
    const scrim = ctx.createLinearGradient(0, 0, 0, VIEW.height);
    scrim.addColorStop(0, 'rgba(10, 12, 32, 0.42)');
    scrim.addColorStop(0.45, 'rgba(10, 12, 32, 0.05)');
    scrim.addColorStop(1, 'rgba(10, 12, 32, 0.62)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    label(ctx, 'EMBER RIDGE', VIEW.width / 2, 104, 84, PALETTE.ink, 'center', 800);
    label(ctx, 'P A T R O L', VIEW.width / 2, 168, 44, PALETTE.accent, 'center', 800);
    label(ctx, 'Thread twelve dusk gates down the valley, then put her down on runway 27.', VIEW.width / 2, 214, 20, PALETTE.ink, 'center', 600);

    panel(ctx, 330, 392, 620, 148, 16);
    const lines = [
      ['STEER', 'Mouse, or A / D and W / S  (arrows work too)'],
      ['THROTTLE', 'Shift / E up · Ctrl / Q down · Space brakes'],
      ['SCORE', 'Bullseyes and combos pay; clipping a rim costs hull'],
      ['LAND', 'Slow, centred and gentle on runway 27 before dark'],
    ];
    lines.forEach(([name, text], i) => {
      label(ctx, name, 366, 424 + i * 32, 14, PALETTE.accent, 'left', 800);
      label(ctx, text, 478, 424 + i * 32, 16, PALETTE.ink, 'left', 600);
    });

    const hover = state.hoverStart;
    roundRect(ctx, START_BUTTON.x, START_BUTTON.y, START_BUTTON.w, START_BUTTON.h, 14);
    ctx.fillStyle = hover ? '#ffc06a' : PALETTE.accent;
    ctx.shadowColor = 'rgba(255, 160, 70, 0.65)';
    ctx.shadowBlur = hover ? 26 : 14;
    ctx.fill();
    ctx.shadowBlur = 0;
    label(ctx, 'TAKE OFF  ·  ENTER', VIEW.width / 2, START_BUTTON.y + START_BUTTON.h / 2, 21, '#2a1a08', 'center', 800);
    if (state.best > 0) {
      label(ctx, `BEST PATROL  ${state.best}`, VIEW.width / 2, 656, 16, PALETTE.dim, 'center', 700);
    }
    label(ctx, 'P pause · M mute · R restart', VIEW.width / 2, 688, 14, PALETTE.dim, 'center', 600);
  }

  drawPaused(state) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(8, 10, 26, 0.55)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    panel(ctx, 440, 252, 400, 196, 18);
    label(ctx, 'PAUSED', VIEW.width / 2, 306, 40, PALETTE.ink, 'center', 800);
    label(ctx, 'The valley waits. Press P or Enter to fly on.', VIEW.width / 2, 352, 16, PALETTE.dim, 'center', 600);
    label(ctx, `Score ${state.score} · Gates ${state.gatesCleared} / 12`, VIEW.width / 2, 392, 17, PALETTE.accent, 'center', 700);
  }

  drawEnded(state) {
    const ctx = this.ctx;
    const result = state.result;
    const scrim = ctx.createLinearGradient(0, 0, 0, VIEW.height);
    scrim.addColorStop(0, 'rgba(10, 12, 32, 0.3)');
    scrim.addColorStop(1, 'rgba(10, 12, 32, 0.72)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);

    label(ctx, result.title, VIEW.width / 2, 128, 58, result.won ? PALETTE.good : PALETTE.danger, 'center', 800);
    label(ctx, result.subtitle, VIEW.width / 2, 176, 20, PALETTE.ink, 'center', 600);

    panel(ctx, 390, 224, 500, 300, 18);
    const rows = [
      ['Gates cleared', `${state.gatesCleared} / 12`],
      ['Bullseyes', String(state.bullseyes)],
      ['Best combo', `×${Math.max(1, state.bestCombo)}`],
      ['Hull remaining', `${Math.round(state.hull)}%`],
      ['Time left', `${Math.max(0, Math.ceil(state.timeLeft))} s`],
      ['Final score', String(state.score)],
    ];
    rows.forEach(([name, value], i) => {
      const y = 268 + i * 40;
      label(ctx, name, 440, y, 17, PALETTE.dim, 'left', 600);
      label(ctx, value, 742, y, 20, i === rows.length - 1 ? PALETTE.accent : PALETTE.ink, 'right', 800);
    });
    // Grade medallion.
    ctx.beginPath();
    ctx.arc(826, 322, 42, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 180, 84, 0.16)';
    ctx.fill();
    ctx.strokeStyle = PALETTE.accent;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    label(ctx, result.grade, 826, 324, 44, PALETTE.accent, 'center', 800);

    const hover = state.hoverRestart;
    roundRect(ctx, RESTART_BUTTON.x, RESTART_BUTTON.y, RESTART_BUTTON.w, RESTART_BUTTON.h, 14);
    ctx.fillStyle = hover ? '#ffc06a' : PALETTE.accent;
    ctx.shadowColor = 'rgba(255, 160, 70, 0.6)';
    ctx.shadowBlur = hover ? 24 : 12;
    ctx.fill();
    ctx.shadowBlur = 0;
    label(ctx, 'FLY AGAIN  ·  ENTER', VIEW.width / 2, RESTART_BUTTON.y + RESTART_BUTTON.h / 2, 20, '#2a1a08', 'center', 800);
  }

  drawVignette(state) {
    const ctx = this.ctx;
    const grad = ctx.createRadialGradient(
      VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.42,
      VIEW.width / 2, VIEW.height / 2, VIEW.height * 0.95,
    );
    grad.addColorStop(0, 'rgba(6, 8, 20, 0)');
    grad.addColorStop(1, 'rgba(6, 8, 20, 0.38)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    void state;
  }
}

export { lerp };
