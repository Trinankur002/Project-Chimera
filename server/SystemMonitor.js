const EventEmitter = require('events');
const fs = require('fs');
const path = require('path');
const si = require('systeminformation');
const activeWin = require('active-win');

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round(value, decimals = 2) {
  const p = 10 ** decimals;
  return Math.round(value * p) / p;
}

function isKeyDownEvent(event) {
  const state = String(event?.state || event?.event || '').toUpperCase();
  return state === 'DOWN' || state === 'KEY_DOWN';
}

function isCountableKey(event) {
  const keyName = String(event?.name || event?.rawKey || '').toUpperCase();
  if (!keyName) return false;
  const blocked = ['SHIFT', 'CTRL', 'CONTROL', 'ALT', 'META', 'CAPS LOCK', 'NUM LOCK', 'ESCAPE'];
  return !blocked.includes(keyName);
}

class SystemMonitor extends EventEmitter {
  constructor({ intervalMs = 3000 } = {}) {
    super();
    this.intervalMs = intervalMs;
    this.timer = null;
    this.keyListener = null;
    this.keystrokeTimestamps = [];
    this.lastSignals = {
      cpu: 0,
      ram: 0,
      battery: 100,
      activeApp: 'Unknown',
      activeWindowTitle: 'Unknown',
      ownerProcess: 'Unknown',
      wpm: 0,
      collectedAt: Date.now(),
    };
  }

  trimKeystrokes(nowTs) {
    const cutoff = nowTs - 60000;
    this.keystrokeTimestamps = this.keystrokeTimestamps.filter((ts) => ts >= cutoff);
  }

  trackKeystrokes() {
    try {
      const pkgMain = require.resolve('node-global-key-listener');
      const winKeyServer = path.resolve(path.dirname(pkgMain), '..', 'bin', 'WinKeyServer.exe');
      if (!fs.existsSync(winKeyServer)) {
        this.emit('warning', {
          source: 'keyboard',
          message: 'WinKeyServer.exe missing; WPM tracking disabled',
          error: `Missing binary at ${winKeyServer}`,
        });
        return;
      }

      const { GlobalKeyboardListener } = require('node-global-key-listener');
      this.keyListener = new GlobalKeyboardListener();

      // Some versions surface child process failures asynchronously.
      if (this.keyListener?.process?.on) {
        this.keyListener.process.on('error', (err) => {
          this.emit('warning', {
            source: 'keyboard',
            message: 'Global key listener process error; WPM tracking disabled',
            error: err?.message || String(err),
          });
        });
      }

      this.keyListener.addListener((event) => {
        if (!isKeyDownEvent(event)) return;
        if (!isCountableKey(event)) return;
        const now = Date.now();
        this.keystrokeTimestamps.push(now);
        this.trimKeystrokes(now);
      });
    } catch (err) {
      this.emit('warning', {
        source: 'keyboard',
        message: 'Global key listener not available; WPM tracking disabled',
        error: err?.message || String(err),
      });
    }
  }

  computeWpm(nowTs) {
    this.trimKeystrokes(nowTs);
    const charsTyped = this.keystrokeTimestamps.length;
    return Math.max(0, Math.round(charsTyped / 5));
  }

  async collectSystemStats() {
    try {
      const [cpuLoad, mem, battery] = await Promise.all([
        si.currentLoad(),
        si.mem(),
        si.battery(),
      ]);

      const cpu = round(toNumber(cpuLoad?.currentLoad, this.lastSignals.cpu), 0);
      const ram = mem?.total > 0 ? round(toNumber(mem.used) / toNumber(mem.total, 1), 3) : this.lastSignals.ram;
      const batteryPercent = battery?.hasBattery ? round(toNumber(battery.percent, this.lastSignals.battery), 0) : this.lastSignals.battery;

      return { cpu, ram, battery: batteryPercent };
    } catch (err) {
      this.emit('warning', { source: 'systeminformation', message: 'Unable to read CPU/RAM/Battery', error: err?.message || String(err) });
      return {
        cpu: this.lastSignals.cpu,
        ram: this.lastSignals.ram,
        battery: this.lastSignals.battery,
      };
    }
  }

  async collectActiveWindow() {
    try {
      const active = await activeWin();
      const ownerProcess = active?.owner?.path ? path.basename(active.owner.path) : active?.owner?.name;
      return {
        activeApp: active?.owner?.name || this.lastSignals.activeApp,
        activeWindowTitle: active?.title || this.lastSignals.activeWindowTitle,
        ownerProcess: ownerProcess || this.lastSignals.ownerProcess,
      };
    } catch (err) {
      this.emit('warning', { source: 'active-win', message: 'Active window tracking unavailable (check permissions)', error: err?.message || String(err) });
      return {
        activeApp: this.lastSignals.activeApp,
        activeWindowTitle: this.lastSignals.activeWindowTitle,
        ownerProcess: this.lastSignals.ownerProcess,
      };
    }
  }

  async collectSignals() {
    const nowTs = Date.now();
    const [systemStats, windowStats] = await Promise.all([
      this.collectSystemStats(),
      this.collectActiveWindow(),
    ]);

    const consolidated = {
      cpu: systemStats.cpu,
      ram: systemStats.ram,
      battery: systemStats.battery,
      activeApp: windowStats.activeApp,
      activeWindowTitle: windowStats.activeWindowTitle,
      ownerProcess: windowStats.ownerProcess,
      wpm: this.computeWpm(nowTs),
      collectedAt: nowTs,
    };

    this.lastSignals = consolidated;
    this.emit('signals', consolidated);
    return consolidated;
  }

  async tick() {
    try {
      await this.collectSignals();
    } catch (err) {
      this.emit('warning', { source: 'monitor', message: 'Unexpected monitor tick error', error: err?.message || String(err) });
    }
  }

  start() {
    if (this.timer) return;
    this.trackKeystrokes();
    this.tick();
    this.timer = setInterval(() => this.tick(), this.intervalMs);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.keyListener && typeof this.keyListener.kill === 'function') {
      this.keyListener.kill();
    }
    this.keyListener = null;
  }

  getLastSignals() {
    return { ...this.lastSignals };
  }
}

module.exports = {
  SystemMonitor,
};
