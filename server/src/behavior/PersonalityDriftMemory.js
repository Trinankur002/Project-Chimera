const fs = require('fs');
const path = require('path');

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

const DEFAULT_TRAITS = Object.freeze({
  quiet: 0.72,
  observant: 0.66,
  sarcastic: 0.34,
  playful: 0.22,
  sleepy: 0.26,
});

class PersonalityDriftMemory {
  constructor({ filePath } = {}) {
    const fallbackPath = path.resolve(__dirname, '..', '..', 'data', 'personality-drift.json');
    this.filePath = filePath || fallbackPath;
    this.state = { ...DEFAULT_TRAITS };
    this.lastPersistAt = 0;
    this.load();
  }

  ensureDir() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      this.state = {
        quiet: clamp01(raw?.quiet ?? DEFAULT_TRAITS.quiet),
        observant: clamp01(raw?.observant ?? DEFAULT_TRAITS.observant),
        sarcastic: clamp01(raw?.sarcastic ?? DEFAULT_TRAITS.sarcastic),
        playful: clamp01(raw?.playful ?? DEFAULT_TRAITS.playful),
        sleepy: clamp01(raw?.sleepy ?? DEFAULT_TRAITS.sleepy),
      };
    } catch {
      this.state = { ...DEFAULT_TRAITS };
    }
  }

  persist(force = false) {
    const now = Date.now();
    if (!force && now - this.lastPersistAt < 1500) return;

    try {
      this.ensureDir();
      fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf8');
      this.lastPersistAt = now;
    } catch {
      // Ignore persistence errors; runtime behavior still works.
    }
  }

  getTraits() {
    return { ...this.state };
  }

  drift(context = {}) {
    const metrics = context.metrics || {};
    const emotions = context.emotions || {};

    if (Number(metrics.idleMs || 0) > 90 * 1000) {
      this.state.quiet = clamp01(this.state.quiet + 0.004);
      this.state.sleepy = clamp01(this.state.sleepy + 0.005);
    }

    if (Number(metrics.codingMs || 0) > 20 * 60 * 1000) {
      this.state.observant = clamp01(this.state.observant + 0.003);
      this.state.quiet = clamp01(this.state.quiet + 0.002);
      this.state.playful = clamp01(this.state.playful - 0.0015);
    }

    if (Number(metrics.distractionMs || 0) > 6 * 60 * 1000) {
      this.state.sarcastic = clamp01(this.state.sarcastic + 0.005);
      this.state.playful = clamp01(this.state.playful - 0.002);
    }

    if (Number(emotions.energy || 0) > 0.72 && Number(emotions.happiness || 0) > 0.62) {
      this.state.playful = clamp01(this.state.playful + 0.004);
      this.state.quiet = clamp01(this.state.quiet - 0.0015);
    }

    if (Number(emotions.sleepiness || 0) > 0.7) {
      this.state.sleepy = clamp01(this.state.sleepy + 0.004);
      this.state.quiet = clamp01(this.state.quiet + 0.002);
    }

    this.persist();
    return this.getTraits();
  }
}

module.exports = {
  PersonalityDriftMemory,
};
