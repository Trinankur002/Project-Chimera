const EventEmitter = require('events');

const SIGNAL_DEFAULTS = Object.freeze({
  cpuUsage: 35,
  activeApp: 'system',
  typingSpeed: 12,
  batteryLevel: 80,
  tabCount: 3,
});

const RUNTIME_DEFAULTS = Object.freeze({
  currentApp: 'Desktop',
  currentUrl: '',
  isDistracted: false,
  activeWindowTitle: 'Unknown',
});

const DURATIONS_MS = Object.freeze({
  curiosity: 12 * 1000,
  concern: 2 * 60 * 1000,
  roast: 15 * 60 * 1000,
  pouty: 90 * 60 * 1000,
  proud: 30 * 60 * 1000,
  bored: 60 * 1000,
  sleepy: 3 * 60 * 1000,
});

const STATE_PROFILES = Object.freeze({
  roast: { state: 'roast', eyes: 'narrow-stare', mouth: 'smirk-flat', bubble: 'I am judging this.', priority: 100, eyeScale: 0.88, vibrationLevel: 0 },
  concern: { state: 'concern', eyes: 'wide-alert', mouth: 'tense-wave', bubble: 'This is drifting.', priority: 90, eyeScale: 1, vibrationLevel: 1 },
  pouty: {
    state: 'pouty',
    eyes: 'wide-tired',
    mouth: 'complain-arc',
    bubble: "Are we seriously still coding? My buffers are full.",
    priority: 80,
    eyeScale: 1.12,
    vibrationLevel: 0,
  },
  proud: { state: 'proud', eyes: 'steady-soft', mouth: 'small-smile', bubble: "You're in flow. I'm quiet.", priority: 70, eyeScale: 0.94, vibrationLevel: 0 },
  approval: { state: 'approval', eyes: 'calm-open', mouth: 'warm-curve', bubble: 'Good pace.', priority: 60, eyeScale: 0.92, vibrationLevel: 0 },
  curiosity: { state: 'curiosity', eyes: 'open-curious', mouth: 'neutral-curve', bubble: 'Interesting.', priority: 50, eyeScale: 1.2, vibrationLevel: 0 },
  thinking: { state: 'thinking', eyes: 'up-left', mouth: 'tiny-o', bubble: '...thinking', priority: 40, eyeScale: 1, vibrationLevel: 0 },
  watching: { state: 'watching', eyes: 'scan', mouth: 'flat', bubble: 'I am observing.', priority: 36, eyeScale: 1, vibrationLevel: 0 },
  bored: { state: 'bored', eyes: 'half-closed', mouth: 'flat', bubble: 'Need stimulus.', priority: 35, eyeScale: 0.95, vibrationLevel: 0 },
  sleepy: { state: 'sleepy', eyes: 'droopy', mouth: 'soft-flat', bubble: 'Power-save mode.', priority: 34, eyeScale: 0.86, vibrationLevel: 0 },
  confused: { state: 'confused', eyes: 'asymmetric', mouth: 'tilt-line', bubble: 'Context mismatch.', priority: 33, eyeScale: 1, vibrationLevel: 0 },
  idle: { state: 'idle', eyes: 'wander', mouth: 'neutral', bubble: '', priority: 30, eyeScale: 1, vibrationLevel: 0 },
});

const ROAST_LINES = [
  'We opened YouTube to debug, right? Right?',
  'Reddit tab count is rising faster than your feature velocity.',
  'This is not research. This is procrastination with better branding.',
  'Your code is waiting. The algorithm can smell fear.',
];

function clamp(value, min, max) {
  const n = Number.isFinite(value) ? value : min;
  return Math.max(min, Math.min(max, n));
}

function sanitizeSignals(signals = {}) {
  return {
    cpuUsage: clamp(Number(signals.cpuUsage ?? SIGNAL_DEFAULTS.cpuUsage), 0, 100),
    activeApp: String(signals.activeApp ?? SIGNAL_DEFAULTS.activeApp).toLowerCase(),
    typingSpeed: Math.max(0, Number(signals.typingSpeed ?? SIGNAL_DEFAULTS.typingSpeed)),
    batteryLevel: clamp(Number(signals.batteryLevel ?? SIGNAL_DEFAULTS.batteryLevel), 0, 100),
    tabCount: Math.max(0, Number(signals.tabCount ?? SIGNAL_DEFAULTS.tabCount)),
  };
}

function sanitizeRuntime(runtime = {}) {
  return {
    currentApp: String(runtime.currentApp ?? RUNTIME_DEFAULTS.currentApp),
    currentUrl: String(runtime.currentUrl ?? RUNTIME_DEFAULTS.currentUrl),
    isDistracted: Boolean(runtime.isDistracted ?? RUNTIME_DEFAULTS.isDistracted),
    activeWindowTitle: String(runtime.activeWindowTitle ?? RUNTIME_DEFAULTS.activeWindowTitle),
  };
}

function activityFingerprint(runtime, signals) {
  const app = runtime.currentApp.toLowerCase();
  const title = runtime.activeWindowTitle.toLowerCase();
  const url = runtime.currentUrl.toLowerCase();
  const focus = signals.activeApp;
  return `${focus}|${app}|${title}|${url}`;
}

function getRoastLine(now) {
  const index = Math.floor(now / 30000) % ROAST_LINES.length;
  return ROAST_LINES[index];
}

function createState(emotion, now, overrides = {}) {
  const profile = STATE_PROFILES[emotion] || STATE_PROFILES.idle;
  return {
    emotion,
    state: profile.state,
    eyes: profile.eyes,
    mouth: profile.mouth,
    bubble: profile.bubble || undefined,
    priority: profile.priority,
    eyeScale: profile.eyeScale,
    vibrationLevel: profile.vibrationLevel,
    message: profile.bubble || null,
    updatedAt: now,
    ...overrides,
  };
}

class MoodManager extends EventEmitter {
  constructor(initialSignals = {}) {
    super();
    const now = Date.now();
    this.signals = sanitizeSignals({ ...SIGNAL_DEFAULTS, ...initialSignals });
    this.runtime = sanitizeRuntime();
    this.activityKey = activityFingerprint(this.runtime, this.signals);
    this.lastActivityChangeAt = now;
    this.distractionSince = null;
    this.workSince = null;
    this.currentState = createState('curiosity', now);
  }

  getSignals() {
    return { ...this.signals };
  }

  getCurrentState() {
    return { ...this.currentState };
  }

  applyState(emotion, now, overrides = {}) {
    this.currentState = createState(emotion, now, overrides);
  }

  update({ signals = {}, runtime = {}, now = Date.now() } = {}) {
    const prevState = this.currentState;

    this.signals = sanitizeSignals({ ...this.signals, ...signals });
    this.runtime = sanitizeRuntime({ ...this.runtime, ...runtime });

    const nextActivityKey = activityFingerprint(this.runtime, this.signals);
    if (nextActivityKey !== this.activityKey) {
      this.activityKey = nextActivityKey;
      this.lastActivityChangeAt = now;
    }

    if (this.runtime.isDistracted) {
      this.distractionSince = this.distractionSince ?? now;
    } else {
      this.distractionSince = null;
    }

    if (this.signals.activeApp === 'work' && !this.runtime.isDistracted && this.signals.typingSpeed >= 6) {
      this.workSince = this.workSince ?? now;
    } else {
      this.workSince = null;
    }

    const distractionMs = this.distractionSince ? now - this.distractionSince : 0;
    const workMs = this.workSince ? now - this.workSince : 0;
    const unchangedActivityMs = now - this.lastActivityChangeAt;
    const isNewTask = unchangedActivityMs <= DURATIONS_MS.curiosity;
    const isFlowing = this.signals.activeApp === 'work' && this.signals.typingSpeed >= 18 && !this.runtime.isDistracted;

    if (distractionMs >= DURATIONS_MS.roast) {
      this.applyState('roast', now, {
        message: getRoastLine(now),
      });
    } else if (distractionMs >= DURATIONS_MS.concern) {
      this.applyState('concern', now);
    } else if (workMs >= DURATIONS_MS.pouty) {
      this.applyState('pouty', now);
    } else if (workMs >= DURATIONS_MS.proud) {
      this.applyState('proud', now);
    } else if (unchangedActivityMs >= DURATIONS_MS.sleepy && this.signals.typingSpeed <= 1) {
      this.applyState('sleepy', now, {
        message: null,
      });
    } else if (unchangedActivityMs >= DURATIONS_MS.bored && this.signals.typingSpeed <= 2) {
      this.applyState('bored', now, {
        message: null,
      });
    } else if (this.runtime.isDistracted && distractionMs >= 20 * 1000) {
      this.applyState('watching', now, {
        message: null,
      });
    } else if (this.signals.tabCount >= 12) {
      this.applyState('confused', now, {
        message: 'You opened a lot of tabs.',
      });
    } else if (isNewTask) {
      this.applyState('curiosity', now, {
        eyeScale: 1.2,
      });
    } else if (isFlowing) {
      this.applyState('approval', now);
    } else if (this.signals.activeApp === 'work' && this.signals.typingSpeed >= 6) {
      this.applyState('thinking', now, {
        message: null,
      });
    } else {
      this.applyState('idle', now, {
        message: null,
      });
    }

    const stateChanged =
      prevState.emotion !== this.currentState.emotion ||
      prevState.message !== this.currentState.message ||
      prevState.eyeScale !== this.currentState.eyeScale ||
      prevState.vibrationLevel !== this.currentState.vibrationLevel ||
      prevState.eyes !== this.currentState.eyes ||
      prevState.mouth !== this.currentState.mouth;

    if (stateChanged) {
      this.emit('stateChanged', {
        currentState: this.getCurrentState(),
        signals: this.getSignals(),
      });
    }

    return {
      currentState: this.getCurrentState(),
      signals: this.getSignals(),
      thresholdCrossed: stateChanged,
      stateChanged,
      metrics: {
        distractionMs,
        workMs,
        unchangedActivityMs,
      },
    };
  }
}

module.exports = {
  MoodManager,
  STATE_PROFILES,
};
