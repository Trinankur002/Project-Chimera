const express = require('express');
const cors = require('cors');
const http = require('http');
const axios = require('axios');
const { WebSocketServer } = require('ws');
const { MoodManager, STATE_PROFILES } = require('./MoodManager');
const { SystemMonitor } = require('./SystemMonitor');
const { MemoryStore } = require('./src/memory/MemoryStore');
const { RelationshipState } = require('./src/personality/RelationshipState');
const { EmotionalStateEngine } = require('./src/behavior/EmotionalStateEngine');
const { BehaviorEngine } = require('./src/behavior/BehaviorEngine');
const { MicroIdleEngine } = require('./src/behavior/MicroIdleEngine');
const { PersonalityDriftMemory } = require('./src/behavior/PersonalityDriftMemory');

const PORT = 3003;
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const REQUESTED_OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2:1b';
const AI_ROAST_COOLDOWN_MS = 45 * 1000;
const DIALOGUE_MIN_MS = 2600;
const DIALOGUE_MAX_MS = 3200;
const THOUGHT_MIN_WORDS = 1;
const THOUGHT_MAX_WORDS = 5;
const THOUGHT_FALLBACK = 'watching you code';
const WORK_APPS = ['visual studio code', 'code', 'terminal', 'powershell', 'iterm', 'warp'];
const DISTRACTIONS = ['youtube.com', 'facebook.com', 'reddit.com', 'instagram.com', 'whatsapp.com', 'x.com', 'twitter.com'];
const MEMORY_MAX_ENTRIES = Math.max(5, Number(process.env.CHIMERA_MEMORY_MAX || 8));
const DEBUG_MODE = String(process.env.CHIMERA_DEBUG || 'true').toLowerCase() !== 'false';
const AUTONOMOUS_OVERRIDE_TTL_MS = 12000;

const CHIMERA_SYSTEM_PROMPT =
  "You are Chimera, a tiny desktop creature. You are observant, calm, slightly sarcastic, and emotionally aware. Output only tiny internal thoughts, never assistant replies.";

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const wss = new WebSocketServer({ server });
const moodManager = new MoodManager();
const systemMonitor = new SystemMonitor({ intervalMs: 3000 });
const memoryStore = new MemoryStore(MEMORY_MAX_ENTRIES);
const relationshipState = new RelationshipState();
const personalityDriftMemory = new PersonalityDriftMemory();
const emotionalStateEngine = new EmotionalStateEngine({
  intervalMs: 3000,
  onUpdate: (nextState) => {
    runtime.emotionalState = nextState;
    runtime.personalityTraits = personalityDriftMemory.drift({
      metrics: runtime.latestMetrics,
      emotions: nextState,
    });
  },
});
let selectedOllamaModel = REQUESTED_OLLAMA_MODEL;
let activityMemory = [];
let activeActivity = null;
const AI_MOODS = new Set(['happy', 'unamused', 'focused', 'surprised']);

let runtime = {
  currentApp: 'Desktop',
  activeWindowTitle: 'Unknown',
  ownerProcess: 'Unknown',
  currentUrl: 'None',
  isDistracted: false,
  lastUpdate: Date.now(),
  collectedSignals: systemMonitor.getLastSignals(),
  aiRoastText: null,
  aiRoastMood: null,
  lastAiRoastAt: 0,
  pendingAiRoast: false,
  distractedSince: null,
  codingSince: null,
  idleSince: null,
  youtubeSince: null,
  consistentWorkStreak: 0,
  lastIdleMemoryBucket: -1,
  autonomousOverride: null,
  dialogueLockUntil: 0,
  latestMetrics: {
    distractionMs: 0,
    codingMs: 0,
    idleMs: 0,
    youtubeMs: 0,
    inactiveMs: 0,
    tabCount: 0,
  },
  relationship: relationshipState.getRelationship(),
  emotionalState: emotionalStateEngine.getState(),
  personalityTraits: personalityDriftMemory.getTraits(),
};

function inferActiveCategory(currentApp, currentUrl, isDistracted) {
  const appName = String(currentApp || '').toLowerCase();
  const url = String(currentUrl || '').toLowerCase();
  if (isDistracted) return 'leisure';
  if (WORK_APPS.some((name) => appName.includes(name))) return 'work';
  if (DISTRACTIONS.some((site) => url.includes(site))) return 'leisure';
  return 'system';
}

function normalizeHost(rawUrl = '') {
  const value = String(rawUrl || '').trim();
  if (!value || value === 'None') return 'none';

  try {
    const parsed = new URL(value.startsWith('http') ? value : `https://${value}`);
    return (parsed.hostname || 'none').replace(/^www\./i, '');
  } catch {
    return 'none';
  }
}

function activityFingerprint({ currentApp, currentUrl, isDistracted }) {
  return `${String(currentApp || 'unknown').toLowerCase()}|${normalizeHost(currentUrl)}|${Boolean(isDistracted)}`;
}

function formatDuration(ms) {
  const totalSeconds = Math.max(1, Math.round(Number(ms || 0) / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`;
}

function randomInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function pickDialogueDuration() {
  return randomInt(DIALOGUE_MIN_MS, DIALOGUE_MAX_MS);
}

function sanitizeCreatureThought(input, fallback = THOUGHT_FALLBACK) {
  const raw = String(input || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}]/gu, ' ')
    .trim()
    .toLowerCase();

  const firstChunk = raw.split(/[.!;:]+/)[0] || '';
  const compact = firstChunk
    .replace(/["“”'`]/g, '')
    .replace(/[^\p{L}\p{N}\s?,-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!compact) return fallback;

  const bannedPatterns = [
    /\bhello\b/u,
    /\bhi\b/u,
    /\bhow are you\b/u,
    /\bi think\b/u,
    /\byou should\b/u,
    /\bi can\b/u,
    /\blet me\b/u,
    /\bas an assistant\b/u,
    /\bwould you like\b/u,
  ];
  if (bannedPatterns.some((pattern) => pattern.test(compact))) return fallback;

  const words = compact.split(/\s+/).filter(Boolean).slice(0, THOUGHT_MAX_WORDS);
  if (words.length < THOUGHT_MIN_WORDS) return fallback;

  return words.join(' ') || fallback;
}

function recordActivity(now = Date.now()) {
  const current = {
    app: String(runtime.currentApp || 'Unknown'),
    host: normalizeHost(runtime.currentUrl),
    isDistracted: Boolean(runtime.isDistracted),
    startedAt: now,
    endedAt: now,
    durationMs: 0,
    key: activityFingerprint(runtime),
  };

  if (!activeActivity) {
    activeActivity = current;
    return;
  }

  if (activeActivity.key === current.key) {
    activeActivity.endedAt = now;
    activeActivity.durationMs = Math.max(0, now - activeActivity.startedAt);
    return;
  }

  const completed = {
    ...activeActivity,
    endedAt: now,
    durationMs: Math.max(0, now - activeActivity.startedAt),
  };

  if (completed.durationMs > 10000) {
    activityMemory.push(completed);
    if (activityMemory.length > MEMORY_MAX_ENTRIES) {
      activityMemory = activityMemory.slice(-MEMORY_MAX_ENTRIES);
    }

    memoryStore.addMemory({
      timestamp: completed.endedAt,
      type: 'site',
      value: {
        host: completed.host,
        app: completed.app,
        durationMs: completed.durationMs,
        isDistracted: completed.isDistracted,
      },
    });

    const appCategory = inferActiveCategory(completed.app, completed.host, completed.isDistracted);
    if (appCategory === 'work') {
      memoryStore.addMemory({
        timestamp: completed.endedAt,
        type: 'coding',
        value: {
          durationMs: completed.durationMs,
          app: completed.app,
        },
      });
    }
  }

  activeActivity = current;
}

function getActivityMemory(limit = MEMORY_MAX_ENTRIES, now = Date.now()) {
  const entries = [...activityMemory];

  if (activeActivity) {
    entries.push({
      ...activeActivity,
      endedAt: now,
      durationMs: Math.max(0, now - activeActivity.startedAt),
    });
  }

  return entries.slice(-limit).map((item) => ({
    app: item.app,
    host: item.host,
    isDistracted: item.isDistracted,
    startedAt: item.startedAt,
    endedAt: item.endedAt,
    durationMs: item.durationMs,
    durationLabel: formatDuration(item.durationMs),
  }));
}

function buildHistoryForPrompt(history = []) {
  if (!history.length) return 'No recent activity history.';
  const recent = history.slice(-5);

  return recent
    .map((h, idx) => {
      const hostPart = h.host && h.host !== 'none' ? ` on ${h.host}` : '';
      const distractionPart = h.isDistracted ? ' (distracted)' : '';
      return `${idx + 1}. ${h.durationLabel} in ${h.app}${hostPart}${distractionPart}`;
    })
    .join('\n');
}

function toUiEmotion(stateEmotion, aiMood = null) {
  const explicitMood = String(aiMood || '').toLowerCase();
  if (AI_MOODS.has(explicitMood)) return explicitMood;

  const legacy = String(stateEmotion || '').toLowerCase();
  if (legacy === 'approval' || legacy === 'proud') return 'happy';
  if (legacy === 'curiosity' || legacy === 'idle') return 'surprised';
  if (legacy === 'roast' || legacy === 'pouty' || legacy === 'bored') return 'unamused';
  return 'focused';
}

function withUiEmotion(state) {
  const raw = { ...(state || {}) };
  const moodHint = raw.emotion === 'roast' ? runtime.aiRoastMood : null;
  return {
    ...raw,
    legacyEmotion: raw.emotion || 'curiosity',
    emotion: toUiEmotion(raw.emotion, moodHint),
  };
}

function broadcast(payload) {
  const encoded = JSON.stringify(payload);
  wss.clients.forEach((client) => {
    if (client.readyState === 1) client.send(encoded);
  });
}

function isDialogueLockActive(now = Date.now()) {
  return Number(runtime.dialogueLockUntil || 0) > now;
}

function getAutonomousStateOverride(now = Date.now()) {
  const override = runtime.autonomousOverride;
  if (!override) return null;
  if (override.expiresAt <= now) {
    runtime.autonomousOverride = null;
    return null;
  }
  return override;
}

function mergeAutonomousState(baseState, now = Date.now()) {
  const override = getAutonomousStateOverride(now);
  if (!override || !override.state) return baseState;

  const target = STATE_PROFILES[override.state];
  if (!target) return baseState;

  const basePriority = Number(baseState?.priority || 0);
  if (Number(target.priority || 0) < basePriority) return baseState;

  return {
    ...(baseState || {}),
    emotion: override.state,
    state: target.state,
    eyes: target.eyes,
    mouth: target.mouth,
    bubble: target.bubble,
    priority: target.priority,
    eyeScale: target.eyeScale,
    vibrationLevel: target.vibrationLevel,
    message: typeof override.message === 'string' ? override.message : baseState?.message || null,
    updatedAt: now,
  };
}

function composeStatus() {
  const now = Date.now();
  const rawState = moodManager.getCurrentState();
  let effectiveState = rawState.emotion === 'roast' && runtime.aiRoastText ? { ...rawState, message: runtime.aiRoastText } : rawState;
  effectiveState = mergeAutonomousState(effectiveState, now);

  return {
    ...runtime,
    systemSignals: runtime.collectedSignals,
    activityMemory: getActivityMemory(MEMORY_MAX_ENTRIES),
    memorySummary: memoryStore.getSummary(),
    memoryRecent: memoryStore.getRecent(Math.min(10, MEMORY_MAX_ENTRIES)),
    relationship: relationshipState.getRelationship(),
    emotionalState: runtime.emotionalState,
    personalityTraits: runtime.personalityTraits,
    dialogueLockActive: isDialogueLockActive(now),
    signals: moodManager.getSignals(),
    currentState: withUiEmotion(effectiveState),
  };
}

function updateRuntimeMetrics(now, result) {
  const signals = result?.signals || moodManager.getSignals();
  const appCategory = inferActiveCategory(runtime.currentApp, runtime.currentUrl, runtime.isDistracted);
  const isWork = appCategory === 'work' && !runtime.isDistracted;
  const isIdle = signals.typingSpeed <= 1 && !runtime.isDistracted;
  const host = normalizeHost(runtime.currentUrl);
  const isYoutube = host.includes('youtube.com') || host === 'youtu.be';

  runtime.distractedSince = runtime.isDistracted ? runtime.distractedSince || now : null;
  runtime.codingSince = isWork ? runtime.codingSince || now : null;
  runtime.idleSince = isIdle ? runtime.idleSince || now : null;
  runtime.youtubeSince = isYoutube ? runtime.youtubeSince || now : null;

  if (isWork && signals.typingSpeed >= 8) {
    runtime.consistentWorkStreak += 1;
  } else {
    runtime.consistentWorkStreak = 0;
  }

  const idleMs = runtime.idleSince ? now - runtime.idleSince : 0;
  const idleBucket = Math.floor(idleMs / 60000);
  if (idleBucket > 0 && idleBucket !== runtime.lastIdleMemoryBucket) {
    runtime.lastIdleMemoryBucket = idleBucket;
    memoryStore.addMemory({
      timestamp: now,
      type: 'idle',
      value: { durationMs: idleMs },
    });
  }

  const tabCount = Number(signals.tabCount || 0);
  runtime.latestMetrics = {
    distractionMs: runtime.distractedSince ? now - runtime.distractedSince : 0,
    codingMs: runtime.codingSince ? now - runtime.codingSince : 0,
    idleMs,
    youtubeMs: runtime.youtubeSince ? now - runtime.youtubeSince : 0,
    inactiveMs: result?.metrics?.unchangedActivityMs || 0,
    tabCount,
  };

  runtime.relationship = relationshipState.updateRelationship({
    codingMs: runtime.latestMetrics.codingMs,
    idleMs: runtime.latestMetrics.idleMs,
    distractionMs: runtime.latestMetrics.distractionMs,
    isDistracted: runtime.isDistracted,
    isFocusedWork: isWork && signals.typingSpeed >= 12,
    consistentWorkStreak: runtime.consistentWorkStreak,
  });
}

function emitCurrentState(state, now = runtime.lastUpdate) {
  broadcast({
    type: 'CURRENT_STATE',
    payload: {
      currentState: withUiEmotion(state),
      signals: moodManager.getSignals(),
      lastUpdate: now,
      activityMemory: getActivityMemory(MEMORY_MAX_ENTRIES),
      relationship: relationshipState.getRelationship(),
      memorySummary: memoryStore.getSummary(),
      emotionalState: runtime.emotionalState,
      personalityTraits: runtime.personalityTraits,
    },
  });
}

function updateMoodFromRuntime(partialSignals = {}) {
  const now = runtime.lastUpdate || Date.now();
  recordActivity(now);
  const activeApp = inferActiveCategory(runtime.currentApp, runtime.currentUrl, runtime.isDistracted);
  const result = moodManager.update({
    now,
    signals: {
      activeApp,
      ...partialSignals,
    },
    runtime: {
      currentApp: runtime.currentApp,
      currentUrl: runtime.currentUrl,
      isDistracted: runtime.isDistracted,
      activeWindowTitle: runtime.activeWindowTitle,
    },
  });

  updateRuntimeMetrics(now, result);

  let mergedState = result.currentState.emotion === 'roast' && runtime.aiRoastText ? { ...result.currentState, message: runtime.aiRoastText } : result.currentState;
  mergedState = mergeAutonomousState(mergedState, now);

  if (result.currentState.emotion !== 'roast') {
    runtime.aiRoastText = null;
    runtime.aiRoastMood = null;
    runtime.pendingAiRoast = false;
  }

  if (result.stateChanged || result.thresholdCrossed || runtime.autonomousOverride) {
    emitCurrentState(mergedState, runtime.lastUpdate);
  }

  const shouldRefreshRoast =
    result.currentState.emotion === 'roast' &&
    !runtime.pendingAiRoast &&
    now - runtime.lastAiRoastAt >= AI_ROAST_COOLDOWN_MS;

  if (shouldRefreshRoast) {
    runtime.pendingAiRoast = true;
    getAiInsight(runtime.currentApp, runtime.currentUrl, runtime.isDistracted, getActivityMemory(MEMORY_MAX_ENTRIES))
      .then((insight) => {
        runtime.pendingAiRoast = false;
        runtime.lastAiRoastAt = Date.now();

        if (!insight?.ok || !insight?.text) return;
        runtime.aiRoastText = sanitizeCreatureThought(insight.text);
        runtime.aiRoastMood = AI_MOODS.has(String(insight.mood || '').toLowerCase()) ? String(insight.mood).toLowerCase() : null;

        const latestState = moodManager.getCurrentState();
        if (latestState.emotion !== 'roast') return;

        const finalState = mergeAutonomousState({ ...latestState, message: runtime.aiRoastText }, Date.now());
        emitCurrentState(finalState, runtime.lastUpdate);
      })
      .catch(() => {
        runtime.pendingAiRoast = false;
        runtime.lastAiRoastAt = Date.now();
      });
  }

  return result;
}

const behaviorEngine = new BehaviorEngine({
  onDecision: (decision) => {
    const now = Date.now();

    if (decision.type === 'state' && decision.state) {
      runtime.autonomousOverride = {
        state: decision.state,
        message: null,
        expiresAt: now + Math.max(2000, Number(decision.ttlMs || AUTONOMOUS_OVERRIDE_TTL_MS)),
      };
      const merged = mergeAutonomousState(moodManager.getCurrentState(), now);
      emitCurrentState(merged, now);
      return;
    }

    if (decision.type === 'dialogue' && decision.text) {
      const duration = Math.max(DIALOGUE_MIN_MS, Math.min(DIALOGUE_MAX_MS, Number(decision.duration || pickDialogueDuration())));
      const text = sanitizeCreatureThought(decision.text);
      runtime.dialogueLockUntil = now + duration;
      broadcast({
        type: 'FACE_DIALOGUE',
        text,
        duration,
      });
    }
  },
});

const microIdleEngine = new MicroIdleEngine({
  onTick: (cue) => {
    const now = Date.now();
    if (behaviorEngine.shouldSuppressMicroIdle({ dialogueLockActive: isDialogueLockActive(now) }, now)) return;

    broadcast({
      type: 'MICRO_IDLE',
      action: cue.action,
      duration: Number(cue.duration || 260),
    });
  },
});

wss.on('connection', (socket) => {
  const currentState = mergeAutonomousState(moodManager.getCurrentState(), Date.now());
  const mergedState = currentState.emotion === 'roast' && runtime.aiRoastText ? { ...currentState, message: runtime.aiRoastText } : currentState;

  socket.send(
    JSON.stringify({
      type: 'CURRENT_STATE',
      payload: {
        currentState: withUiEmotion(mergedState),
        signals: moodManager.getSignals(),
        lastUpdate: runtime.lastUpdate,
        activityMemory: getActivityMemory(MEMORY_MAX_ENTRIES),
        relationship: relationshipState.getRelationship(),
        memorySummary: memoryStore.getSummary(),
        emotionalState: runtime.emotionalState,
        personalityTraits: runtime.personalityTraits,
      },
    }),
  );
});

moodManager.on('stateChanged', ({ currentState, signals }) => {
  console.log(`Emotion: ${currentState.emotion} | eyes: ${currentState.eyes} | mouth: ${currentState.mouth}`);
  console.log(`Signals: ${JSON.stringify(signals)}`);
});

systemMonitor.on('signals', (snapshot) => {
  runtime.currentApp = snapshot.activeApp || runtime.currentApp;
  runtime.activeWindowTitle = snapshot.activeWindowTitle || runtime.activeWindowTitle;
  runtime.ownerProcess = snapshot.ownerProcess || runtime.ownerProcess;
  runtime.collectedSignals = snapshot;
  runtime.lastUpdate = snapshot.collectedAt || Date.now();

  updateMoodFromRuntime({
    cpuUsage: snapshot.cpu,
    batteryLevel: snapshot.battery,
    typingSpeed: snapshot.wpm,
  });

  console.clear();
  console.log('--- CHIMERA SENSES ---');
  console.log(`Active App: ${runtime.currentApp}`);
  console.log(`Window: ${runtime.activeWindowTitle}`);
  console.log(`Process: ${runtime.ownerProcess}`);
  console.log(`CPU: ${snapshot.cpu}% | RAM: ${Math.round(snapshot.ram * 100)}% | Battery: ${snapshot.battery}% | WPM: ${snapshot.wpm}`);
  console.log(`Distraction Detected: ${runtime.isDistracted ? 'YES' : 'NO'}`);
});

systemMonitor.on('warning', (event) => {
  console.log(`[SystemMonitor Warning] ${event.source}: ${event.message}`);
  memoryStore.addMemory({
    timestamp: Date.now(),
    type: 'error',
    value: {
      source: event.source,
      message: event.message,
    },
  });
});

async function resolveOllamaModel() {
  try {
    const response = await axios.get(`${OLLAMA_URL}/api/tags`, { timeout: 2500 });
    const models = Array.isArray(response.data?.models) ? response.data.models.map((m) => m.name) : [];
    if (models.includes(REQUESTED_OLLAMA_MODEL)) {
      selectedOllamaModel = REQUESTED_OLLAMA_MODEL;
      return;
    }

    if (models.length > 0) {
      selectedOllamaModel = models[0];
      console.log(`[LLM] Requested model "${REQUESTED_OLLAMA_MODEL}" not found. Falling back to "${selectedOllamaModel}".`);
      return;
    }

    console.log('[LLM] No local models found in Ollama. AI insights disabled until a model is pulled.');
  } catch (err) {
    console.log(`[LLM] Could not reach Ollama at ${OLLAMA_URL}. AI insights disabled.`);
  }
}

async function getAiInsight(appName, url, isDistracted, activityHistory = []) {
  if (!selectedOllamaModel) {
    return {
      text: THOUGHT_FALLBACK,
      mood: 'neutral',
      model: null,
      ok: false,
      reason: 'NO_MODEL_SELECTED',
    };
  }

  const historyBlock = buildHistoryForPrompt(activityHistory);
  const prompt = `${CHIMERA_SYSTEM_PROMPT}

Current app: ${appName}
Active URL: ${url}
Distracted: ${isDistracted}
Recent activity:
${historyBlock}

Hard output rules:
- return JSON only: {"text":"...","mood":"happy|unamused|surprised|focused"}
- text must be 1-5 words
- ideal length 2-3 words
- lowercase preferred
- natural tone, fragment only
- no full sentences
- no assistant phrasing
- no emojis`;

  try {
    const response = await axios.post(`${OLLAMA_URL}/api/generate`, {
      model: selectedOllamaModel,
      prompt,
      stream: false,
      format: 'json',
    });
    const parsed = JSON.parse(response.data.response);
    const text = String(parsed.text || THOUGHT_FALLBACK).trim();
    const singleLine = text.split(/[\n\r]+/).filter(Boolean)[0] || THOUGHT_FALLBACK;
    const thought = sanitizeCreatureThought(singleLine);

    return {
      text: thought,
      mood: parsed.mood || 'neutral',
      model: selectedOllamaModel,
      ok: true,
    };
  } catch (e) {
    return {
      text: THOUGHT_FALLBACK,
      mood: 'neutral',
      model: selectedOllamaModel,
      ok: false,
      reason: e?.message || 'UNKNOWN_ERROR',
    };
  }
}

app.get('/status', (req, res) => {
  res.json(composeStatus());
});

app.get('/ai-insight', async (req, res) => {
  const insight = await getAiInsight(runtime.currentApp, runtime.currentUrl, runtime.isDistracted, getActivityMemory(MEMORY_MAX_ENTRIES));
  res.json({
    insight,
    modelRequested: REQUESTED_OLLAMA_MODEL,
    modelSelected: selectedOllamaModel,
    ollamaUrl: OLLAMA_URL,
  });
});

app.post('/browser-update', (req, res) => {
  runtime.currentUrl = String(req.body.url || '');
  runtime.isDistracted = DISTRACTIONS.some((site) => String(runtime.currentUrl).includes(site));
  runtime.lastUpdate = Date.now();

  if (typeof req.body.tabCount === 'number') {
    memoryStore.addMemory({
      timestamp: runtime.lastUpdate,
      type: 'tabs',
      value: {
        count: req.body.tabCount,
      },
    });
  }

  updateMoodFromRuntime({
    tabCount: typeof req.body.tabCount === 'number' ? req.body.tabCount : undefined,
    typingSpeed: typeof req.body.typingSpeed === 'number' ? req.body.typingSpeed : undefined,
  });

  res.json({ status: 'Received' });
});

app.post('/system-signals', (req, res) => {
  const payload = req.body || {};
  runtime.lastUpdate = Date.now();
  const result = updateMoodFromRuntime({
    cpuUsage: typeof payload.cpuUsage === 'number' ? payload.cpuUsage : undefined,
    typingSpeed: typeof payload.typingSpeed === 'number' ? payload.typingSpeed : undefined,
    batteryLevel: typeof payload.batteryLevel === 'number' ? payload.batteryLevel : undefined,
    tabCount: typeof payload.tabCount === 'number' ? payload.tabCount : undefined,
    activeApp: typeof payload.activeApp === 'string' ? payload.activeApp : undefined,
  });

  res.json({
    status: 'Signals updated',
    currentState: result.currentState,
    signals: result.signals,
    thresholdCrossed: result.thresholdCrossed,
    relationship: relationshipState.getRelationship(),
    memorySummary: memoryStore.getSummary(),
  });
});

app.post('/debug/override-state', (req, res) => {
  if (!DEBUG_MODE) {
    res.status(403).json({ status: 'Debug endpoints disabled' });
    return;
  }

  const text = typeof req.body?.text === 'string' ? sanitizeCreatureThought(req.body.text) : '';
  const mood = String(req.body?.mood || '').toLowerCase();

  runtime.aiRoastText = text || null;
  runtime.aiRoastMood = AI_MOODS.has(mood) ? mood : 'focused';
  runtime.lastUpdate = Date.now();

  const base = moodManager.getCurrentState();
  const currentState = withUiEmotion({
    ...base,
    message: runtime.aiRoastText,
  });

  broadcast({
    type: 'CURRENT_STATE',
    payload: {
      currentState,
      signals: moodManager.getSignals(),
      lastUpdate: runtime.lastUpdate,
      activityMemory: getActivityMemory(MEMORY_MAX_ENTRIES),
      relationship: relationshipState.getRelationship(),
      memorySummary: memoryStore.getSummary(),
    },
  });

  res.json({
    status: 'Override applied',
    currentState,
  });
});

app.post('/debug/autonomy', (req, res) => {
  if (!DEBUG_MODE) {
    res.status(403).json({ status: 'Debug endpoints disabled' });
    return;
  }

  const now = Date.now();
  const mode = String(req.body?.mode || '').toLowerCase();
  const customMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (customMessage) {
    const duration = pickDialogueDuration();
    const text = sanitizeCreatureThought(customMessage);
    runtime.dialogueLockUntil = now + duration;
    broadcast({
      type: 'FACE_DIALOGUE',
      text,
      duration,
    });
    res.json({
      status: 'Autonomy debug applied',
      mode: mode || null,
      decision: { type: 'dialogue', text: customMessage, duration },
      activeOverride: runtime.autonomousOverride,
    });
    return;
  }

  const forcedStates = {
    bored: 'bored',
    proud: 'proud',
    roast: 'concern',
    sleepy: 'sleepy',
  };

  const state = forcedStates[mode];
  if (state) {
    runtime.autonomousOverride = {
      state,
      message: null,
      expiresAt: now + AUTONOMOUS_OVERRIDE_TTL_MS,
    };
    const merged = mergeAutonomousState(moodManager.getCurrentState(), now);
    emitCurrentState(merged, now);
  }

  res.json({
    status: 'Autonomy debug applied',
    mode: mode || null,
    decision: state ? { type: 'state', state } : { type: 'none' },
    activeOverride: runtime.autonomousOverride,
  });
});

server.listen(PORT, () => {
  console.log(`Brain Hub listening on port ${PORT}`);
  console.log(`WebSocket ready at ws://localhost:${PORT}`);
  console.log(`[LLM] Requested model: ${REQUESTED_OLLAMA_MODEL}`);
  resolveOllamaModel().then(() => {
    console.log(`[LLM] Active model: ${selectedOllamaModel}`);
  });
  systemMonitor.start();
  emotionalStateEngine.start(() => ({
    now: Date.now(),
    metrics: runtime.latestMetrics,
    signals: moodManager.getSignals(),
    relationship: relationshipState.getRelationship(),
  }));
  behaviorEngine.start(() => ({
    now: Date.now(),
    metrics: runtime.latestMetrics,
    memorySummary: memoryStore.getSummary(),
    relationship: relationshipState.getRelationship(),
    emotions: runtime.emotionalState,
    traits: runtime.personalityTraits,
    dialogueLockActive: isDialogueLockActive(Date.now()),
  }));
  microIdleEngine.start();
});

process.on('SIGINT', () => {
  behaviorEngine.stop();
  microIdleEngine.stop();
  emotionalStateEngine.stop();
  systemMonitor.stop();
  personalityDriftMemory.persist(true);
  process.exit(0);
});
