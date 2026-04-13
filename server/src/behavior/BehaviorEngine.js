const DIALOGUE_LINES = Object.freeze([
  'so many tabs',
  'still working?',
  'tiny break?',
  'hehe nice',
  'watching you code',
  'sleepy already',
  "what's that",
  'busy today',
  'focus mode',
  'you back',
]);

const BASE_WEIGHTS = Object.freeze({
  silence: 0.45,
  idle: 0.3,
  emotional: 0.15,
  dialogue: 0.1,
});

const DIALOGUE_COOLDOWN_MS = 20 * 1000;
const DIALOGUE_MIN_MS = 2600;
const DIALOGUE_MAX_MS = 3200;

function randomInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function sampleWeighted(weights) {
  const entries = Object.entries(weights);
  const total = entries.reduce((sum, [, value]) => sum + Number(value || 0), 0);
  if (total <= 0) return 'silence';

  let r = Math.random() * total;
  for (const [key, value] of entries) {
    r -= Number(value || 0);
    if (r <= 0) return key;
  }

  return entries[entries.length - 1][0];
}

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function normalizeDialogueText(text) {
  const safe = String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}]/gu, '');
  if (!safe) return '';
  const words = safe.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 5) return '';
  return words.slice(0, 5).join(' ');
}

class BehaviorEngine {
  constructor({ onDecision = () => {} } = {}) {
    this.onDecision = onDecision;
    this.timer = null;
    this.running = false;
    this.lastDialogueAt = 0;
    this.recentDialogues = [];
    this.delayedQueue = [];
    this.emotionalActiveUntil = 0;
  }

  getWeights(traits = {}, emotions = {}) {
    const quiet = clamp01(traits.quiet);
    const playful = clamp01(traits.playful);
    const annoyance = clamp01(emotions.annoyance);
    const curiosity = clamp01(emotions.curiosity);
    const happiness = clamp01(emotions.happiness);

    const weights = {
      silence: BASE_WEIGHTS.silence + quiet * 0.1 - happiness * 0.02,
      idle: BASE_WEIGHTS.idle,
      emotional: BASE_WEIGHTS.emotional + annoyance * 0.03 + curiosity * 0.02 - quiet * 0.02,
      dialogue: BASE_WEIGHTS.dialogue - quiet * 0.05 + playful * 0.01,
    };

    // Keep emotion-based modulation bounded close to base values.
    weights.silence = Math.max(0.43, Math.min(0.56, weights.silence));
    weights.idle = Math.max(0.24, Math.min(0.33, weights.idle));
    weights.emotional = Math.max(0.1275, Math.min(0.1725, weights.emotional));
    weights.dialogue = Math.max(0.075, Math.min(0.105, weights.dialogue));

    // Silence remains dominant regardless of drift/emotion.
    if (weights.silence < weights.idle) {
      weights.silence = Math.min(0.6, weights.idle + 0.02);
    }
    if (weights.silence < weights.emotional) {
      weights.silence = Math.min(0.6, weights.emotional + 0.03);
    }
    if (weights.silence < weights.dialogue) {
      weights.silence = Math.min(0.6, weights.dialogue + 0.05);
    }

    return weights;
  }

  nextDelayMs() {
    return randomInt(3000, 5000);
  }

  schedule() {
    if (!this.running) return;
    this.timer = setTimeout(() => {
      this.tick();
      this.schedule();
    }, this.nextDelayMs());
  }

  start(getContext) {
    if (this.running) return;
    this.running = true;
    this.getContext = getContext;
    this.tick();
    this.schedule();
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  processQueue(context = {}, now = Date.now()) {
    const due = [];
    const pending = [];

    for (const item of this.delayedQueue) {
      if (item.executeAt <= now) due.push(item);
      else pending.push(item);
    }

    this.delayedQueue = pending;

    for (const item of due) {
      const executed = this.executeDecision(item.decision, context, now, true);
      if (executed) return true;
    }

    return false;
  }

  hasPendingReactionWithin(ms, now = Date.now()) {
    return this.delayedQueue.some((item) => Number(item.executeAt || 0) - now <= ms);
  }

  isEmotionalActive(now = Date.now()) {
    return this.emotionalActiveUntil > now;
  }

  shouldSuppressMicroIdle(context = {}, now = Date.now()) {
    return Boolean(context.dialogueLockActive) || this.isEmotionalActive(now) || this.hasPendingReactionWithin(1000, now);
  }

  enqueueDeferred(decision, now) {
    this.delayedQueue.push({
      decision,
      executeAt: now + randomInt(3000, 8000),
    });
  }

  pickDialogueLine() {
    const candidates = DIALOGUE_LINES.filter((line) => !this.recentDialogues.includes(line));
    if (!candidates.length) return null;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    const safe = normalizeDialogueText(pick);
    return safe || null;
  }

  rememberDialogue(text) {
    this.recentDialogues.push(text);
    if (this.recentDialogues.length > 5) {
      this.recentDialogues = this.recentDialogues.slice(-5);
    }
  }

  chooseIdleState(emotions = {}) {
    if (Number(emotions.sleepiness || 0) >= 0.72) return 'sleepy';
    if (Number(emotions.boredom || 0) >= 0.65) return 'bored';
    return Math.random() < 0.5 ? 'idle' : 'watching';
  }

  chooseEmotionalState(emotions = {}) {
    if (Number(emotions.loneliness || 0) >= 0.62) return 'watching';
    if (Number(emotions.annoyance || 0) >= 0.66) return 'concern';
    if (Number(emotions.happiness || 0) >= 0.7) return 'approval';
    if (Number(emotions.curiosity || 0) >= 0.68) return 'curiosity';
    if (Number(emotions.sleepiness || 0) >= 0.72) return 'sleepy';
    return 'thinking';
  }

  maybeDefer(decision, now, fromQueue = false) {
    if (fromQueue) return false;
    if (!decision || decision.type === 'silence') return false;

    if (Math.random() < 0.25) {
      this.enqueueDeferred(decision, now);
      return true;
    }

    return false;
  }

  executeDecision(decision, context = {}, now = Date.now(), fromQueue = false) {
    if (!decision || decision.type === 'silence') return false;

    if (this.maybeDefer(decision, now, fromQueue)) return false;

    if (decision.type === 'dialogue') {
      if (Number(context?.metrics?.inactiveMs || 0) <= 2000) return false;
      if (now - this.lastDialogueAt < DIALOGUE_COOLDOWN_MS) return false;
      if (Math.random() >= 0.2) return false;

      const line = this.pickDialogueLine();
      if (!line) return false;

      this.lastDialogueAt = now;
      this.rememberDialogue(line);

      this.onDecision({
        type: 'dialogue',
        text: line,
        duration: randomInt(DIALOGUE_MIN_MS, DIALOGUE_MAX_MS),
        now,
        emotions: context.emotions || null,
      });
      return true;
    }

    if (decision.type === 'state') {
      if (decision.category === 'emotional') {
        this.emotionalActiveUntil = now + Number(decision.ttlMs || 9000);
      }
      this.onDecision({ ...decision, now, emotions: context.emotions || null });
      return true;
    }

    return false;
  }

  buildDecision(context = {}, now = Date.now()) {
    const emotions = context.emotions || {};
    const traits = context.traits || {};
    const recentlyActive = Number(context?.metrics?.inactiveMs || 0) <= 2000;

    if (recentlyActive) {
      const fallback = Math.random() < 0.28 ? 'idle' : 'silence';
      if (fallback === 'silence') return { type: 'silence' };
      return {
        type: 'state',
        category: 'idle',
        state: this.chooseIdleState(emotions),
        ttlMs: randomInt(5000, 9000),
      };
    }

    const category = sampleWeighted(this.getWeights(traits, emotions));

    if (category === 'silence') return { type: 'silence' };

    if (category === 'dialogue') return { type: 'dialogue', category: 'dialogue' };

    if (category === 'idle') {
      return {
        type: 'state',
        category: 'idle',
        state: this.chooseIdleState(emotions),
        ttlMs: randomInt(5000, 9000),
      };
    }

    return {
      type: 'state',
      category: 'emotional',
      state: this.chooseEmotionalState(emotions),
      ttlMs: randomInt(7000, 12000),
    };
  }

  tick() {
    const now = Date.now();
    const context = typeof this.getContext === 'function' ? this.getContext() : {};

    if (this.processQueue(context, now)) return;

    const decision = this.buildDecision(context, now);
    this.executeDecision(decision, context, now);
  }
}

module.exports = {
  BehaviorEngine,
  DIALOGUE_COOLDOWN_MS,
};
