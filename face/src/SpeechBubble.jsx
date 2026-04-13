import { motion } from 'framer-motion';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

const MotionDiv = motion.div;

export default function SpeechBubble({ text, viewport, hostSize, mood = 'focused', placement = 'right' }) {
  const safeText = String(text || '').trim();
  const length = safeText.length;
  const viewWidth = Number(viewport?.width) || 320;
  const viewHeight = Number(viewport?.height) || 420;
  const moodKey = String(mood || 'focused').toLowerCase();
  const moodWidthBoost = moodKey === 'focused' ? 0.95 : moodKey === 'unamused' ? 0.85 : 0.9;
  const bubbleMaxWidth = Math.max(130, Math.floor(Math.min(viewWidth * moodWidthBoost, hostSize - 16)));
  const bubbleWidth = clamp(Math.floor(112 + length * (moodKey === 'unamused' ? 2.9 : 3.4)), 126, bubbleMaxWidth);
  const bubbleMaxHeight = clamp(Math.floor(Math.min(viewHeight * 0.34, hostSize * 0.52)), 62, 160);
  const fontSize = clamp(Math.floor(Math.min(viewWidth / 22, 13 - Math.max(0, (length - 80) / 36))), 9, 13);
  const widthPercent = clamp((bubbleWidth / Math.max(1, viewWidth)) * 100, 36, 88);
  const maxHeightPercent = clamp((bubbleMaxHeight / Math.max(1, viewHeight)) * 100, 20, 58);
  const fontSizeEm = clamp(fontSize / 12, 0.7, 1.05);
  const safePlacement = ['right', 'up', 'down'].includes(String(placement)) ? placement : 'right';
  const bubbleClass = `speech-bubble mood-${moodKey} placement-${safePlacement}`;

  return (
    <MotionDiv
      className={bubbleClass}
      data-no-window-drag="true"
      style={{
        width: `${widthPercent}%`,
        maxHeight: `${maxHeightPercent}%`,
        fontSize: `${fontSizeEm}em`,
      }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ type: 'spring', stiffness: 420, damping: 30, mass: 0.6 }}
      layout
      aria-live="polite"
    >
      {safeText}
    </MotionDiv>
  );
}
