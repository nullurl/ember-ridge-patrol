// Keyboard and mouse, normalised into one intent object the flight model
// reads each frame: pitch, bank, throttle delta, plus one-shot actions.

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouse = { x: 0.5, y: 0.5, active: false, down: false };
    this.actions = [];
    this.bind();
  }

  bind() {
    window.addEventListener('keydown', (event) => {
      const key = event.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
        event.preventDefault();
      }
      if (!event.repeat) {
        if (key === 'enter') this.actions.push('confirm');
        if (key === 'p' || key === 'escape') this.actions.push('pause');
        if (key === 'm') this.actions.push('mute');
        if (key === 'r') this.actions.push('restart');
      }
      this.keys.add(key);
    });
    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.key.toLowerCase());
    });
    window.addEventListener('blur', () => this.keys.clear());

    const toLocal = (event) => {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: (event.clientX - rect.left) / rect.width,
        y: (event.clientY - rect.top) / rect.height,
      };
    };
    this.canvas.addEventListener('pointermove', (event) => {
      const p = toLocal(event);
      this.mouse.x = p.x;
      this.mouse.y = p.y;
      this.mouse.active = true;
    });
    this.canvas.addEventListener('pointerdown', (event) => {
      const p = toLocal(event);
      this.mouse.x = p.x;
      this.mouse.y = p.y;
      this.mouse.down = true;
      this.mouse.active = true;
      this.actions.push('click');
    });
    window.addEventListener('pointerup', () => {
      this.mouse.down = false;
    });
    this.canvas.addEventListener('pointerleave', () => {
      this.mouse.active = false;
    });
  }

  // Continuous intent. Keyboard wins when touched; otherwise the mouse
  // position relative to centre steers, with a generous dead zone.
  intent() {
    const k = this.keys;
    let bank = 0;
    let pitch = 0;
    if (k.has('a') || k.has('arrowleft')) bank -= 1;
    if (k.has('d') || k.has('arrowright')) bank += 1;
    if (k.has('w') || k.has('arrowup')) pitch += 1;
    if (k.has('s') || k.has('arrowdown')) pitch -= 1;

    if (bank === 0 && pitch === 0 && this.mouse.active) {
      const dx = (this.mouse.x - 0.5) * 2;
      const dy = (0.5 - this.mouse.y) * 2;
      bank = Math.abs(dx) < 0.09 ? 0 : Math.max(-1, Math.min(1, dx * 1.35));
      pitch = Math.abs(dy) < 0.09 ? 0 : Math.max(-1, Math.min(1, dy * 1.25));
    }

    let throttleDelta = 0;
    if (k.has('shift') || k.has('e')) throttleDelta += 1;
    if (k.has('control') || k.has('q')) throttleDelta -= 1;
    const brake = k.has(' ') || this.mouse.down;

    return { bank, pitch, throttleDelta, brake };
  }

  takeActions() {
    const taken = this.actions;
    this.actions = [];
    return taken;
  }
}
