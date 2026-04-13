# Project Chimera

Project Chimera is a local desktop companion that watches your work context and reacts with expressive face animations and sarcastic or supportive comments.

It combines three pieces:
- `server/`: Node.js "brain hub" that tracks system/browser signals, computes mood state, and streams updates over WebSocket.
- `face/`: React + Electron desktop avatar UI that renders Chimera's animated face and speech bubble.
- `extension/`: Chrome extension that reports active tab URL + tab count to the backend.

## What It Does

- Monitors local activity signals (CPU/RAM/Battery, active window/app, typing speed, browser URL, and tab count)
- Maps signals to mood/emotion state (`curiosity`, `approval`, `concern`, `roast`, `pouty`)
- Broadcasts live state to the face app using WebSocket (`ws://localhost:3003`)
- Optionally generates short AI roasts/praise using local Ollama models

## Architecture

1. `SystemMonitor` (server) collects device/app activity every ~3 seconds.
2. Browser extension posts URL updates to `POST /browser-update`.
3. `MoodManager` decides current emotion from runtime + signal thresholds.
4. Server pushes `CURRENT_STATE` events over WebSocket.
5. Electron face app consumes events and animates eye/mouth/bubble state.

## Requirements

- Node.js 18+ (recommended)
- npm
- Windows (current setup is Windows-focused due to global key listener binary usage)
- Optional: [Ollama](https://ollama.com) running locally for AI insight/roast messages

## Setup

### 1) Backend (Brain Hub)

```bash
cd server
npm install
npm run dev
```

Server defaults:
- HTTP API: `http://localhost:3003`
- WebSocket: `ws://localhost:3003`

Optional environment variables:
- `OLLAMA_URL` (default: `http://localhost:11434`)
- `OLLAMA_MODEL` (default: `llama3.2:1b`)
- `CHIMERA_MEMORY_MAX` (5-10, default: 8)
- `CHIMERA_DEBUG` (`true` by default; set `false` to disable debug endpoint)

### 2) Face App (Desktop UI)

In a separate terminal:

```bash
cd face
npm install
npm run dev
```

This starts Vite + Electron together and opens the floating Chimera desktop window.

### 3) Chrome Extension

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select the `extension/` folder

The extension starts sending URL + tab-count updates to `http://localhost:3003/browser-update`.

## API Endpoints

- `GET /status`: current runtime, signals, and mood state
- `GET /ai-insight`: fetches one AI-generated insight from Ollama
- `POST /browser-update`: receives browser URL + tab count
- `POST /system-signals`: manual signal injection/testing
- `POST /debug/override-state`: debug-only mood/message override (disabled when `CHIMERA_DEBUG=false`)

## Build (Face App)

To create a Windows installer:

```bash
cd face
npm run build:win
```

Output is written to `face/release/`.

## Notes

- The project is local-first: no cloud dependency is required for core mood tracking.
- If Ollama is unavailable, Chimera still works with non-AI fallback behavior.
- Global key tracking may require OS permissions and a valid `node-global-key-listener` binary.
