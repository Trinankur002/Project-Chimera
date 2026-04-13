/**
 * @typedef {'work'|'leisure'|'system'} ActiveAppCategory
 * @typedef {'SMUG'|'ANXIOUS'|'JUDGMENTAL'|'HYPED'|'MELANCHOLY'|'OVERWHELMED'} EmotionState
 *
 * @typedef {Object} SystemSignals
 * @property {number} cpuUsage - 0..100
 * @property {ActiveAppCategory|string} activeApp
 * @property {number} typingSpeed - WPM
 * @property {number} batteryLevel - 0..100
 * @property {number} tabCount
 */

export const EMOTION_STATES = Object.freeze({
  SMUG: 'SMUG',
  ANXIOUS: 'ANXIOUS',
  JUDGMENTAL: 'JUDGMENTAL',
  HYPED: 'HYPED',
  MELANCHOLY: 'MELANCHOLY',
  OVERWHELMED: 'OVERWHELMED',
});

const CLAMP_MIN = 0;
const CLAMP_MAX = 100;

function clampPercent(value) {
  const n = Number.isFinite(value) ? value : 0;
  return Math.max(CLAMP_MIN, Math.min(CLAMP_MAX, n));
}

function clampNonNegative(value) {
  const n = Number.isFinite(value) ? value : 0;
  return Math.max(0, n);
}

function normalizeActiveApp(activeApp) {
  const app = String(activeApp || 'system').toLowerCase();
  if (app === 'work' || app === 'leisure' || app === 'system') return app;
  if (app.includes('youtube') || app.includes('facebook') || app.includes('reddit')) return 'leisure';
  if (app.includes('code') || app.includes('terminal') || app.includes('powershell')) return 'work';
  return 'system';
}

/**
 * Maps raw system signals to a high-level emotion state.
 * Deterministic and side-effect free so it is safe to reuse in an LLM pipeline.
 * @param {SystemSignals} signals
 * @returns {EmotionState}
 */
export function mapSignalsToEmotion(signals) {
  const cpuUsage = clampPercent(Number(signals?.cpuUsage));
  const batteryLevel = clampPercent(Number(signals?.batteryLevel));
  const typingSpeed = clampNonNegative(Number(signals?.typingSpeed));
  const tabCount = clampNonNegative(Number(signals?.tabCount));
  const activeApp = normalizeActiveApp(signals?.activeApp);

  // Hard guards for clearly extreme states.
  if (cpuUsage >= 88 && tabCount >= 18) return EMOTION_STATES.OVERWHELMED;
  if (batteryLevel <= 12 && activeApp === 'work' && typingSpeed >= 20) return EMOTION_STATES.ANXIOUS;
  if (activeApp === 'leisure' && tabCount >= 8 && typingSpeed < 28) return EMOTION_STATES.JUDGMENTAL;
  if (activeApp === 'work' && typingSpeed >= 72 && cpuUsage >= 45 && cpuUsage <= 90) return EMOTION_STATES.HYPED;
  if (batteryLevel <= 25 && typingSpeed < 18 && cpuUsage < 50) return EMOTION_STATES.MELANCHOLY;

  const scores = {
    [EMOTION_STATES.SMUG]: 0,
    [EMOTION_STATES.ANXIOUS]: 0,
    [EMOTION_STATES.JUDGMENTAL]: 0,
    [EMOTION_STATES.HYPED]: 0,
    [EMOTION_STATES.MELANCHOLY]: 0,
    [EMOTION_STATES.OVERWHELMED]: 0,
  };

  if (activeApp === 'work') {
    scores.SMUG += 3;
    scores.HYPED += 2;
    scores.ANXIOUS += 1;
  } else if (activeApp === 'leisure') {
    scores.JUDGMENTAL += 4;
    scores.MELANCHOLY += 1;
  } else {
    scores.MELANCHOLY += 2;
  }

  if (typingSpeed >= 65) {
    scores.HYPED += 4;
    scores.SMUG += 1;
  } else if (typingSpeed >= 35) {
    scores.SMUG += 3;
    scores.ANXIOUS += 1;
  } else if (typingSpeed < 20) {
    scores.MELANCHOLY += 3;
    scores.JUDGMENTAL += 1;
    scores.OVERWHELMED += 1;
  }

  if (cpuUsage >= 85) {
    scores.OVERWHELMED += 4;
    scores.ANXIOUS += 2;
  } else if (cpuUsage >= 65) {
    scores.ANXIOUS += 2;
    scores.HYPED += 1;
  } else if (cpuUsage <= 40) {
    scores.MELANCHOLY += 2;
    scores.SMUG += 1;
  }

  if (batteryLevel <= 20) {
    scores.ANXIOUS += 4;
    scores.MELANCHOLY += 2;
  } else if (batteryLevel <= 35) {
    scores.ANXIOUS += 2;
  } else if (batteryLevel >= 70) {
    scores.HYPED += 2;
    scores.SMUG += 1;
  }

  if (tabCount >= 16) {
    scores.OVERWHELMED += 4;
    scores.JUDGMENTAL += 1;
  } else if (tabCount >= 9) {
    scores.JUDGMENTAL += 2;
    scores.ANXIOUS += 1;
  } else if (tabCount <= 4) {
    scores.SMUG += 2;
  }

  const tieBreak = [
    EMOTION_STATES.OVERWHELMED,
    EMOTION_STATES.ANXIOUS,
    EMOTION_STATES.JUDGMENTAL,
    EMOTION_STATES.HYPED,
    EMOTION_STATES.SMUG,
    EMOTION_STATES.MELANCHOLY,
  ];

  return tieBreak.reduce((best, state) => {
    if (scores[state] > scores[best]) return state;
    return best;
  }, EMOTION_STATES.SMUG);
}

/**
 * Maps high-level emotion state to framer-motion variant key.
 * @param {EmotionState} emotion
 * @returns {'smug'|'anxious'|'judgmental'|'hyped'|'melancholy'|'overwhelmed'}
 */
export function emotionToVariant(emotion) {
  return String(emotion || EMOTION_STATES.SMUG).toLowerCase();
}

