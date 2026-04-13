const MICRO_IDLE_ACTIONS = Object.freeze([
  'blink',
  'slowBlink',
  'lookLeft',
  'lookRight',
  'tinyJitter',
  'halfEyes',
]);

function randomInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function pickAction() {
  return MICRO_IDLE_ACTIONS[Math.floor(Math.random() * MICRO_IDLE_ACTIONS.length)];
}

class MicroIdleEngine {
  constructor({ onTick = () => {} } = {}) {
    this.onTick = onTick;
    this.timer = null;
    this.running = false;
  }

  schedule() {
    if (!this.running) return;
    const waitMs = randomInt(5000, 10000);
    this.timer = setTimeout(() => {
      if (!this.running) return;

      const action = pickAction();
      const duration = action === 'slowBlink' ? 650 : action === 'halfEyes' ? 1500 : action === 'tinyJitter' ? 700 : 260;
      this.onTick({ action, duration, emittedAt: Date.now() });
      this.schedule();
    }, waitMs);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.schedule();
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

module.exports = {
  MicroIdleEngine,
  MICRO_IDLE_ACTIONS,
};