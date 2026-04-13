const AUTONOMY_INTERVAL_MS = 8000;

const AUTONOMOUS_LINES = [
  '...thinking',
  'You opened a lot of tabs.',
  'I am observing.',
  'This looks complicated.',
  'You are alternating focus again.',
  'I can feel the context switching.',
];

function chooseLine(seed) {
  const index = Math.abs(Math.floor(seed / 4000)) % AUTONOMOUS_LINES.length;
  return AUTONOMOUS_LINES[index];
}

class AutonomyEngine {
  constructor({ intervalMs = AUTONOMY_INTERVAL_MS, onTick = () => {} } = {}) {
    this.intervalMs = intervalMs;
    this.onTick = onTick;
    this.timer = null;
    this.lastMessageAt = 0;
  }

  evaluate(context = {}) {
    const now = Number(context.now || Date.now());
    const memorySummary = context.memorySummary || {};
    const metrics = context.metrics || {};

    const idleMs = Number(metrics.idleMs || memorySummary.idleTime || 0);
    const codingMs = Number(metrics.codingMs || 0);
    const youtubeMs = Number(metrics.youtubeMs || 0);
    const inactiveMs = Number(metrics.inactiveMs || 0);
    const tabCount = Number(metrics.tabCount || 0);

    if (youtubeMs >= 15 * 60 * 1000) {
      return {
        state: 'roast',
        message: chooseLine(now),
      };
    }

    if (codingMs >= 30 * 60 * 1000) {
      return {
        state: 'proud',
        message: "You're in flow. I'm quiet.",
      };
    }

    if (inactiveMs >= 3 * 60 * 1000) {
      return {
        state: 'sleepy',
        message: null,
      };
    }

    if (idleMs > 60 * 1000) {
      return {
        state: 'bored',
        message: tabCount >= 10 ? 'Too many tabs. Even for me.' : null,
      };
    }

    const enoughGapForAmbientMessage = now - this.lastMessageAt >= 30 * 1000;
    if (enoughGapForAmbientMessage && Math.random() < 0.24) {
      this.lastMessageAt = now;
      return {
        message: chooseLine(now),
      };
    }

    return {};
  }

  start(getContext) {
    if (this.timer) return;

    const run = () => {
      const context = typeof getContext === 'function' ? getContext() : {};
      const result = this.evaluate(context);
      if (result.state || result.message) {
        this.onTick(result, context);
      }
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
  AutonomyEngine,
  AUTONOMY_INTERVAL_MS,
};
