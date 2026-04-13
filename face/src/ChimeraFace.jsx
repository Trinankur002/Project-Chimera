import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import SpeechBubble from './SpeechBubble';

const SPRING = { type: 'spring', stiffness: 260, damping: 30, mass: 0.85 };

const FACE_VARIANTS = {
  happy: { scale: 1.02, lift: -1.2, tilt: 0 },
  unamused: { scale: 1, lift: 0, tilt: 0 },
  focused: { scale: 1.01, lift: -0.8, tilt: 0.2 },
  surprised: { scale: 1.02, lift: -1, tilt: 0 },
};

const MOUTH_VARIANTS = {
  happy: { d: 'M24 20 Q50 30 76 20' },
  unamused: { d: 'M26 24 L74 24' },
  focused: { d: 'M50 24 m -6 0 a 6 6 0 1 0 12 0 a 6 6 0 1 0 -12 0' },
  surprised: { d: 'M24 23 L76 23' },
};

function getLegacyEmotion(currentState) {
  return String(currentState?.legacyEmotion || currentState?.state || currentState?.emotion || 'focused').toLowerCase();
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function toPercent(value) {
  return `${value}%`;
}

const MotionDiv = motion.div;
const MotionPath = motion.path;

export default function ChimeraFace({
  currentState,
  appName,
  bubblePlacement = 'right',
  emotionalState = null,
  dialogueLock = null,
  microIdleCue = null,
}) {
  const emotion = String(currentState?.emotion || 'focused').toLowerCase();
  const legacyEmotion = getLegacyEmotion(currentState);
  const baseEyeScale = Number.isFinite(currentState?.eyeScale) ? currentState.eyeScale : 1;
  const vibrationLevel = Number.isFinite(currentState?.vibrationLevel) ? currentState.vibrationLevel : 0;
  const stateMessage = typeof currentState?.message === 'string' ? currentState.message : null;
  const message = stateMessage;
  const dialogueActive = Boolean(dialogueLock?.active);
  const dialogueText = String(dialogueLock?.text || '').trim();

  const loneliness = Number(emotionalState?.loneliness || 0);
  const sleepiness = Number(emotionalState?.sleepiness || 0);
  const annoyance = Number(emotionalState?.annoyance || 0);
  const curiosity = Number(emotionalState?.curiosity || 0);

  const isCurious = legacyEmotion === 'curiosity' || curiosity >= 0.66;
  const isSleepy = legacyEmotion === 'sleepy' || sleepiness >= 0.68;
  const isAnnoyed = legacyEmotion === 'concern' || legacyEmotion === 'pouty' || legacyEmotion === 'roast' || annoyance >= 0.62;
  const isHappy = legacyEmotion === 'approval' || legacyEmotion === 'proud';
  const isLonely = legacyEmotion === 'watching' || loneliness >= 0.62;

  const [micro, setMicro] = useState({ name: 'blink', active: false, slow: false, halfEyes: false, longBlink: false });
  const [jitter, setJitter] = useState({ x: 0, y: 0, rotate: 0 });
  const [cursorOffset, setCursorOffset] = useState({ x: 0, y: 0 });
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 320,
    height: typeof window !== 'undefined' ? window.innerHeight : 420,
  }));

  useEffect(() => {
    const onResize = () => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };

    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onMove = (event) => {
      const normalizedX = ((event.clientX / Math.max(1, window.innerWidth)) - 0.5) * 2;
      const normalizedY = ((event.clientY / Math.max(1, window.innerHeight)) - 0.5) * 2;
      setCursorOffset({
        x: clamp(normalizedX * 18, -18, 18),
        y: clamp(normalizedY * 12, -12, 12),
      });
    };

    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  useEffect(() => {
    if (!microIdleCue || dialogueActive) return undefined;

    const action = String(microIdleCue.action || '');
    const duration = Math.max(120, Math.min(2400, Number(microIdleCue.duration || 260)));

    if (action === 'tinyJitter' && !isAnnoyed) {
      const interval = setInterval(() => {
        setJitter({
          x: (Math.random() - 0.5) * 1.1,
          y: (Math.random() - 0.5) * 0.9,
          rotate: (Math.random() - 0.5) * 1.1,
        });
      }, 70);
      const stop = setTimeout(() => {
        clearInterval(interval);
        setJitter({ x: 0, y: 0, rotate: 0 });
      }, duration);
      return () => {
        clearInterval(interval);
        clearTimeout(stop);
      };
    }

    const slow = action === 'slowBlink' || isSleepy;
    const halfEyes = action === 'halfEyes' || isSleepy;
    const longBlink = action === 'slowBlink' && isLonely;
    queueMicrotask(() => {
      setMicro({
        name: action === 'lookLeft' || action === 'lookRight' ? action : slow ? 'slowBlink' : 'blink',
        active: true,
        slow,
        halfEyes,
        longBlink,
      });
    });
    const timer = setTimeout(() => {
      setMicro({ name: 'blink', active: false, slow: false, halfEyes: false, longBlink: false });
    }, duration);

    return () => clearTimeout(timer);
  }, [dialogueActive, isAnnoyed, isLonely, isSleepy, microIdleCue]);

  useEffect(() => {
    if (!isLonely || dialogueActive) return undefined;

    const timer = setInterval(() => {
      if (Math.random() < 0.32) {
        setMicro({ name: 'slowBlink', active: true, slow: true, halfEyes: true, longBlink: true });
        setTimeout(() => {
          setMicro({ name: 'blink', active: false, slow: false, halfEyes: false, longBlink: false });
        }, 640);
      }
    }, 4200);

    return () => clearInterval(timer);
  }, [dialogueActive, isLonely]);

  useEffect(() => {
    if (dialogueActive || isAnnoyed || vibrationLevel <= 0) {
      queueMicrotask(() => setJitter({ x: 0, y: 0, rotate: 0 }));
      return undefined;
    }

    const interval = setInterval(() => {
      const amp = Math.min(10, vibrationLevel) * 0.35;
      setJitter({
        x: (Math.random() - 0.5) * amp,
        y: (Math.random() - 0.5) * (amp / 2),
        rotate: (Math.random() - 0.5) * (amp * 0.28),
      });
    }, 120);

    return () => clearInterval(interval);
  }, [dialogueActive, isAnnoyed, vibrationLevel]);

  const safeEmotion = FACE_VARIANTS[emotion] ? emotion : 'focused';
  const shouldShowBubble = !dialogueActive && legacyEmotion === 'roast' && Boolean(message);

  const eyeMode = isAnnoyed
    ? 'glyph flat'
    : {
        happy: 'glyph up',
        unamused: 'glyph flat',
        focused: 'round',
        surprised: 'round puppy',
      }[safeEmotion];

  const isRoundEyes = eyeMode.includes('round');
  const isBlinking = !dialogueActive && micro.active && (micro.name === 'blink' || micro.name === 'slowBlink');
  const sleepyClose = micro.halfEyes || isSleepy ? 0.54 : legacyEmotion === 'bored' ? 0.62 : 1;
  const blinkClosedScale = micro.longBlink ? 0.08 : micro.slow ? 0.1 : 0.14;
  const curiosityBoost = isCurious ? 1.08 : 1;
  const blinkScaleY = isBlinking && isRoundEyes ? blinkClosedScale : baseEyeScale * curiosityBoost * sleepyClose;

  const microLookX = !dialogueActive && micro.active && micro.name === 'lookLeft' ? -11 : !dialogueActive && micro.active && micro.name === 'lookRight' ? 11 : 0;
  const idleWanderX = dialogueActive
    ? [0]
    : isAnnoyed
      ? [0]
      : isCurious
        ? [0, -3, 3, 0]
        : legacyEmotion === 'idle'
          ? [0, -4, 4, 0]
          : legacyEmotion === 'watching'
            ? [-3, 3, 0]
            : [0];
  const thinkingLiftY = legacyEmotion === 'thinking' ? -5 : 0;
  const pupilMotion = {
    x: isLonely ? [toPercent(cursorOffset.x)] : [toPercent(microLookX), ...idleWanderX.map(toPercent)],
    y: isLonely ? [toPercent(cursorOffset.y)] : [toPercent(thinkingLiftY)],
    transition: { duration: isCurious ? 3.8 : 2.8, repeat: Infinity, ease: 'easeInOut' },
  };

  const eyebrowRaised = micro.active && micro.name === 'eyebrowRaise';
  const bubbleText = message || appName;
  const containerClass = `chimera-widget ${shouldShowBubble ? `bubble-${bubblePlacement}` : ''}`;
  const faceMotion = FACE_VARIANTS[safeEmotion] || FACE_VARIANTS.focused;

  return (
    <div className={containerClass}>
      <MotionDiv
        className="face-core"
        animate={{
          scale: faceMotion.scale,
          y: isHappy ? [toPercent(-1), toPercent(-2), toPercent(-1)] : toPercent(faceMotion.lift + jitter.y),
          x: toPercent(jitter.x),
          rotate: faceMotion.tilt + jitter.rotate,
        }}
        transition={isHappy ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' } : SPRING}
      >
        <AnimatePresence mode="wait">
          {dialogueActive && Boolean(dialogueText) ? (
            <MotionDiv
              key={`dialogue-${dialogueText}`}
              className="dialogue-lock-text"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.15, ease: 'easeInOut' } }}
              transition={{ duration: 0.12, ease: 'easeOut' }}
            >
              {dialogueText}
            </MotionDiv>
          ) : null}
        </AnimatePresence>
        {!dialogueActive ? (
          <>
            <div className="eyes-row">
              <MotionDiv
                className={`eye ${eyeMode} left ${safeEmotion === 'focused' ? 'raised-brow' : ''}`}
                animate={{
                  scaleX: baseEyeScale,
                  scaleY: blinkScaleY,
                }}
                transition={SPRING}
              >
                <MotionDiv
                  className="eyebrow"
                  animate={{ y: eyebrowRaised ? '-28%' : '0%', rotate: eyebrowRaised ? -8 : 0 }}
                  transition={SPRING}
                />
                {isRoundEyes ? (
                  <>
                    <MotionDiv className="pupil" animate={{ ...pupilMotion }} />
                    <div className="eye-glint" />
                  </>
                ) : (
                  <span>{eyeMode.includes('up') ? '^' : '-'}</span>
                )}
              </MotionDiv>
              <MotionDiv
                className={`eye ${eyeMode} right ${safeEmotion === 'focused' ? 'raised-brow' : ''}`}
                animate={{
                  scaleX: baseEyeScale,
                  scaleY: blinkScaleY,
                }}
                transition={SPRING}
              >
                <MotionDiv
                  className="eyebrow"
                  animate={{ y: eyebrowRaised ? '-28%' : '0%', rotate: eyebrowRaised ? 8 : 0 }}
                  transition={SPRING}
                />
                {isRoundEyes ? (
                  <>
                    <MotionDiv
                      className="pupil"
                      animate={{
                        ...pupilMotion,
                        x: isLonely
                          ? [toPercent(cursorOffset.x)]
                          : [toPercent(-microLookX), ...idleWanderX.map((value) => toPercent(-value))],
                      }}
                    />
                    <div className="eye-glint" />
                  </>
                ) : (
                  <span>{eyeMode.includes('up') ? '^' : '-'}</span>
                )}
              </MotionDiv>
            </div>

            <svg className="mouth-line" viewBox="0 0 100 40" aria-label="mouth">
              <MotionPath
                variants={MOUTH_VARIANTS}
                initial="focused"
                animate={safeEmotion || 'focused'}
                transition={SPRING}
                fill="none"
                strokeLinecap="round"
                strokeWidth="4.5"
                stroke="#2f3a52"
              />
            </svg>
          </>
        ) : null}
      </MotionDiv>
      <AnimatePresence mode="wait">
        {shouldShowBubble && (
          <SpeechBubble
            key={`${safeEmotion}:${bubbleText}`}
            text={bubbleText}
            viewport={viewport}
            hostSize={Math.min(viewport.width, viewport.height)}
            mood={safeEmotion}
            placement={bubblePlacement}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
