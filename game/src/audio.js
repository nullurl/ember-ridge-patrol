// Synthesised sound: a little piston engine, ring chimes and a touchdown
// thump, all from oscillators and filtered noise. Nothing is loaded, and
// the context only starts after the pilot's first click or key press.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineGain = null;
    this.engineOsc = null;
    this.propOsc = null;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const ctx = this.ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);

    // Engine: a low sawtooth through a muffling low-pass, plus a higher
    // square for the propeller bite. Pitch follows the throttle.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const muffle = ctx.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = 520;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 62;
    this.propOsc = ctx.createOscillator();
    this.propOsc.type = 'square';
    this.propOsc.frequency.value = 124;
    const propGain = ctx.createGain();
    propGain.gain.value = 0.35;
    this.engineOsc.connect(muffle);
    this.propOsc.connect(propGain);
    propGain.connect(muffle);
    muffle.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();
    this.propOsc.start();
  }

  setEngine(throttle, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const level = flying ? 0.05 + throttle * 0.085 : 0;
    this.engineGain.gain.setTargetAtTime(level, t, 0.12);
    const base = 54 + throttle * 58;
    this.engineOsc.frequency.setTargetAtTime(base, t, 0.1);
    this.propOsc.frequency.setTargetAtTime(base * 2.02, t, 0.1);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.9, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  tone(freq, dur, type, gain, slideTo) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
    env.gain.setValueAtTime(gain, ctx.currentTime);
    env.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    osc.connect(env);
    env.connect(this.master);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  ringChime(bullseye, combo) {
    const step = Math.min(combo, 8);
    const root = 523.25 * Math.pow(2, step / 12);
    this.tone(root, 0.5, 'sine', 0.16);
    this.tone(root * 1.5, 0.62, 'sine', 0.11);
    if (bullseye) this.tone(root * 2, 0.8, 'triangle', 0.14);
  }

  clipClang() {
    this.tone(196, 0.28, 'square', 0.08, 92);
    this.tone(1244, 0.16, 'triangle', 0.05, 830);
  }

  missBuzz() {
    this.tone(174, 0.32, 'sawtooth', 0.045, 130);
  }

  touchdown(gentle) {
    this.tone(gentle ? 98 : 74, 0.5, 'sine', 0.22, 46);
    this.tone(659, 0.7, 'triangle', 0.1);
    this.tone(880, 0.9, 'triangle', 0.1);
    this.tone(1174, 1.15, 'sine', 0.09);
  }

  crash() {
    this.tone(64, 0.9, 'sawtooth', 0.2, 30);
    this.tone(220, 0.5, 'square', 0.07, 55);
  }

  click() {
    this.tone(740, 0.08, 'triangle', 0.07);
  }
}
