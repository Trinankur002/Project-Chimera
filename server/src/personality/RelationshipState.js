function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

class RelationshipState {
  constructor() {
    this.state = {
      trust: 0.45,
      attachment: 0.35,
      annoyance: 0.12,
      boredom: 0.18,
    };
  }

  updateRelationship(signals = {}) {
    const codingMs = Number(signals.codingMs || 0);
    const idleMs = Number(signals.idleMs || 0);
    const distractionMs = Number(signals.distractionMs || 0);
    const consistentWorkStreak = Number(signals.consistentWorkStreak || 0);

    if (codingMs >= 30 * 60 * 1000) {
      this.state.trust = clamp01(this.state.trust + 0.05);
      this.state.boredom = clamp01(this.state.boredom - 0.03);
    }

    if (distractionMs >= 8 * 60 * 1000 || signals.isDistracted) {
      this.state.annoyance = clamp01(this.state.annoyance + 0.06);
      this.state.trust = clamp01(this.state.trust - 0.02);
    }

    if (idleMs >= 60 * 1000) {
      this.state.boredom = clamp01(this.state.boredom + 0.05);
      this.state.attachment = clamp01(this.state.attachment - 0.015);
    }

    if (consistentWorkStreak >= 3 || signals.isFocusedWork) {
      this.state.attachment = clamp01(this.state.attachment + 0.04);
      this.state.trust = clamp01(this.state.trust + 0.015);
      this.state.annoyance = clamp01(this.state.annoyance - 0.03);
    }

    if (!signals.isDistracted && codingMs >= 10 * 60 * 1000) {
      this.state.annoyance = clamp01(this.state.annoyance - 0.02);
    }

    return this.getRelationship();
  }

  getRelationship() {
    return {
      trust: clamp01(this.state.trust),
      attachment: clamp01(this.state.attachment),
      annoyance: clamp01(this.state.annoyance),
      boredom: clamp01(this.state.boredom),
    };
  }
}

module.exports = {
  RelationshipState,
};
