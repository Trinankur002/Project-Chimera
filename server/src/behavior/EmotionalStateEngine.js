function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

const DEFAULT_EMOTIONS = Object.freeze({
  happiness: 0.52,
  curiosity: 0.55,
  loneliness: 0.22,
  boredom: 0.26,
  energy: 0.64,
  affection: 0.46,
  annoyance: 0.18,
  sleepiness: 0.28,
});

class EmotionalStateEngine {
  constructor({ intervalMs = 3000, onUpdate = () => {} } = {}) {
    this.intervalMs = intervalMs;
    this.onUpdate = onUpdate;
    this.timer = null;
    this.state = { ...DEFAULT_EMOTIONS, updatedAt: Date.now() };
  }

  getState() {
    return { ...this.state };
  }

  update(context = {}) {
    const now = Number(context.now || Date.now());
    const metrics = context.metrics || {};
    const signals = context.signals || {};
    const relation = context.relationship || {};

    const unchangedMs = Number(metrics.inactiveMs || 0);
    const idleMs = Number(metrics.idleMs || 0);
    const codingMs = Number(metrics.codingMs || 0);
    const distractionMs = Number(metrics.distractionMs || 0);
    const typingSpeed = Number(signals.typingSpeed || 0);

    const hour = new Date(now).getHours();
    const isLateNight = hour >= 22 || hour <= 5;

    const next = { ...this.state };

    // Global drift toward baseline.
    for (const [key, baseline] of Object.entries(DEFAULT_EMOTIONS)) {
      const current = Number(next[key] || 0);
      next[key] = clamp01(current + (baseline - current) * 0.08);
    }

    if (unchangedMs > 40 * 1000 || idleMs > 45 * 1000) {
      next.loneliness = clamp01(next.loneliness + 0.05);
      next.boredom = clamp01(next.boredom + 0.04);
      next.energy = clamp01(next.energy - 0.035);
    }

    if (typingSpeed >= 6 || unchangedMs < 12 * 1000 || codingMs > 2 * 60 * 1000) {
      next.curiosity = clamp01(next.curiosity + 0.04);
      next.boredom = clamp01(next.boredom - 0.025);
      next.loneliness = clamp01(next.loneliness - 0.02);
    }

    if (isLateNight) {
      next.sleepiness = clamp01(next.sleepiness + 0.05);
      next.energy = clamp01(next.energy - 0.03);
    }

    if (distractionMs > 3 * 60 * 1000) {
      next.annoyance = clamp01(next.annoyance + 0.04);
      next.affection = clamp01(next.affection - 0.015);
    }

    if (codingMs > 8 * 60 * 1000 && distractionMs < 90 * 1000) {
      next.happiness = clamp01(next.happiness + 0.03);
      next.affection = clamp01(next.affection + 0.02);
      next.annoyance = clamp01(next.annoyance - 0.02);
    }

    if (Number(relation.trust || 0) > 0.6) {
      next.affection = clamp01(next.affection + 0.015);
    }

    if (Number(relation.annoyance || 0) > 0.45) {
      next.annoyance = clamp01(next.annoyance + 0.02);
    }

    next.updatedAt = now;
    this.state = next;

    return this.getState();
  }

  start(getContext) {
    if (this.timer) return;

    const run = () => {
      const context = typeof getContext === 'function' ? getContext() : {};
      const next = this.update(context);
      this.onUpdate(next, context);
    };

    run();
    this.timer = setInterval(run, this.intervalMs);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

module.exports = {
  EmotionalStateEngine,
  DEFAULT_EMOTIONS,
};