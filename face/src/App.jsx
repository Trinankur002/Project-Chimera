import { useEffect, useRef, useState } from 'react';
import ChimeraFace from './ChimeraFace';

const WS_URL = 'ws://localhost:3003';

const FALLBACK_STATE = {
  emotion: 'focused',
  eyeScale: 1,
  vibrationLevel: 0,
  message: null,
};
const FALLBACK_EMOTIONS = {
  happiness: 0.5,
  curiosity: 0.5,
  loneliness: 0.2,
  boredom: 0.2,
  energy: 0.6,
  affection: 0.4,
  annoyance: 0.2,
  sleepiness: 0.3,
};

function App() {
  const socketRef = useRef(null);
  const reconnectRef = useRef(null);

  const [currentState, setCurrentState] = useState(FALLBACK_STATE);
  const [appName, setAppName] = useState('Desktop');
  const bubblePlacement = 'right';
  const [emotionalState, setEmotionalState] = useState(FALLBACK_EMOTIONS);
  const [dialogueLock, setDialogueLock] = useState({ active: false, text: '', until: 0 });
  const [microIdleCue, setMicroIdleCue] = useState(null);
  const dialogueTimerRef = useRef(null);
  const dialogueCleanupRef = useRef(null);

  useEffect(() => {
    if (!window?.chimeraDesktop?.getWindowContext || !window?.chimeraDesktop?.resizeWindowByDelta) {
      return undefined;
    }

    const handles = Array.from(document.querySelectorAll('[data-resize-edge]'));
    let active = null;

    const onMouseMove = (event) => {
      if (!active) return;
      const deltaX = event.screenX - active.startMouseX;
      const deltaY = event.screenY - active.startMouseY;
      window.chimeraDesktop.resizeWindowByDelta(active.edge, active.startBounds, deltaX, deltaY);
    };

    const onMouseUp = () => {
      active = null;
      window.removeEventListener('pointermove', onMouseMove);
      window.removeEventListener('pointerup', onMouseUp);
      window.removeEventListener('pointercancel', onMouseUp);
    };

    const onMouseDown = async (event) => {
      const edge = event.currentTarget?.dataset?.resizeEdge;
      if (!edge || event.button !== 0) return;
      event.preventDefault();
      const context = await window.chimeraDesktop.getWindowContext();
      const startBounds = context?.bounds;
      if (!startBounds) return;
      active = {
        edge,
        startBounds,
        startMouseX: event.screenX,
        startMouseY: event.screenY,
      };
      if (event.currentTarget?.setPointerCapture && Number.isInteger(event.pointerId)) {
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      window.addEventListener('pointermove', onMouseMove);
      window.addEventListener('pointerup', onMouseUp);
      window.addEventListener('pointercancel', onMouseUp);
    };

    handles.forEach((handle) => {
      handle.addEventListener('pointerdown', onMouseDown);
    });

    return () => {
      handles.forEach((handle) => {
        handle.removeEventListener('pointerdown', onMouseDown);
      });
      window.removeEventListener('pointermove', onMouseMove);
      window.removeEventListener('pointerup', onMouseUp);
      window.removeEventListener('pointercancel', onMouseUp);
    };
  }, []);

  useEffect(() => {
    let active = true;

    const connect = () => {
      if (!active) return;
      const socket = new WebSocket(WS_URL);
      socketRef.current = socket;

      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          if (message?.type === 'CURRENT_STATE') {
            const payload = message.payload || {};
            if (payload.currentState) setCurrentState(payload.currentState);
            if (payload.emotionalState) setEmotionalState(payload.emotionalState);
            if (payload.signals?.activeApp) setAppName(payload.signals.activeApp);
            return;
          }

          if (message?.type === 'FACE_DIALOGUE') {
            const text = typeof message?.text === 'string' ? message.text.trim().toLowerCase() : '';
            const duration = Math.max(2600, Math.min(3200, Number(message?.duration || 2600)));
            if (!text) return;
            const until = Date.now() + duration;
            if (dialogueCleanupRef.current) clearTimeout(dialogueCleanupRef.current);
            setDialogueLock({ active: true, text, until });
            if (dialogueTimerRef.current) clearTimeout(dialogueTimerRef.current);
            dialogueTimerRef.current = setTimeout(() => {
              setDialogueLock((prev) => ({ ...prev, active: false, until: 0 }));
              dialogueCleanupRef.current = setTimeout(() => {
                setDialogueLock((prev) => ({ ...prev, text: '' }));
              }, 160);
            }, duration);
            return;
          }

          if (message?.type === 'MICRO_IDLE') {
            const action = typeof message?.action === 'string' ? message.action.trim() : '';
            if (!action) return;
            const duration = Math.max(120, Math.min(2400, Number(message?.duration || 260)));
            setMicroIdleCue({
              id: `${Date.now()}-${Math.random()}`,
              action,
              duration,
            });
          }
        } catch {
          // Ignore malformed payloads
        }
      };

      socket.onclose = () => {
        if (!active) return;
        reconnectRef.current = setTimeout(connect, 1200);
      };

      socket.onerror = () => {
        socket.close();
      };
    };

    connect();

    return () => {
      active = false;
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      if (dialogueTimerRef.current) clearTimeout(dialogueTimerRef.current);
      if (dialogueCleanupRef.current) clearTimeout(dialogueCleanupRef.current);
      if (socketRef.current) socketRef.current.close();
    };
  }, []);

  return (
    <>
      <div className="window-resize-layer" aria-hidden="true">
        <div className="window-drag-surface" />
        <div className="resize-handle edge-n" data-resize-edge="n" />
        <div className="resize-handle edge-s" data-resize-edge="s" />
        <div className="resize-handle edge-e" data-resize-edge="e" />
        <div className="resize-handle edge-w" data-resize-edge="w" />
        <div className="resize-handle corner-ne" data-resize-edge="ne" />
        <div className="resize-handle corner-nw" data-resize-edge="nw" />
        <div className="resize-handle corner-se" data-resize-edge="se" />
        <div className="resize-handle corner-sw" data-resize-edge="sw" />
      </div>
      <ChimeraFace
        currentState={currentState}
        appName={appName}
        bubblePlacement={bubblePlacement}
        emotionalState={emotionalState}
        dialogueLock={dialogueLock}
        microIdleCue={microIdleCue}
      />
    </>
  );
}

export default App;
