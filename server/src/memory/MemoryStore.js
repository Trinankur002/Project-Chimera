function toFiniteNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

class MemoryStore {
  constructor(maxSize = Number(process.env.CHIMERA_MEMORY_MAX || 8)) {
    const parsedMax = Math.floor(toFiniteNumber(maxSize, 8));
    this.maxSize = Math.max(5, parsedMax);
    this.buffer = [];
  }

  addMemory(event) {
    if (!event || typeof event !== 'object') return null;

    const entry = {
      timestamp: Number(event.timestamp || Date.now()),
      type: event.type,
      value: event.value,
    };

    if (!['site', 'coding', 'idle', 'tabs', 'error'].includes(entry.type)) {
      return null;
    }

    this.buffer.push(entry);
    if (this.buffer.length > this.maxSize) {
      this.buffer = this.buffer.slice(-this.maxSize);
    }

    return { ...entry };
  }

  getRecent(n = this.maxSize) {
    const limit = Math.max(1, Math.floor(toFiniteNumber(n, this.maxSize)));
    return this.buffer.slice(-limit).map((item) => ({ ...item }));
  }

  getSummary() {
    const summary = {
      youtubeVisits: 0,
      longCodingSessions: 0,
      idleTime: 0,
      distractionTime: 0,
      avgTabs: 0,
      errorCount: 0,
    };

    let tabSamples = 0;

    this.buffer.forEach((entry) => {
      if (entry.type === 'site') {
        const host = String(entry.value?.host || '').toLowerCase();
        const durationMs = toFiniteNumber(entry.value?.durationMs, 0);
        if (host.includes('youtube.com') || host === 'youtube.com' || host === 'youtu.be') {
          summary.youtubeVisits += 1;
        }
        if (entry.value?.isDistracted) {
          summary.distractionTime += Math.max(0, durationMs);
        }
      }

      if (entry.type === 'coding') {
        const durationMs = toFiniteNumber(entry.value?.durationMs, 0);
        if (durationMs >= 30 * 60 * 1000) {
          summary.longCodingSessions += 1;
        }
      }

      if (entry.type === 'idle') {
        summary.idleTime += Math.max(0, toFiniteNumber(entry.value?.durationMs, 0));
      }

      if (entry.type === 'tabs') {
        summary.avgTabs += Math.max(0, toFiniteNumber(entry.value?.count, 0));
        tabSamples += 1;
      }

      if (entry.type === 'error') {
        summary.errorCount += 1;
      }
    });

    if (tabSamples > 0) {
      summary.avgTabs = Math.round(summary.avgTabs / tabSamples);
    }

    return summary;
  }
}

module.exports = {
  MemoryStore,
};
