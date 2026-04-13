const EXPRESSIONS = ['blink', 'slowBlink', 'lookLeft', 'lookRight', 'eyebrowRaise'] as const;

export type MicroExpressionName = (typeof EXPRESSIONS)[number];

export function randomMicroInterval() {
  return 3000 + Math.floor(Math.random() * 5000);
}

export function pickMicroExpression(legacyEmotion: string): MicroExpressionName {
  const mood = String(legacyEmotion || '').toLowerCase();

  if (mood === 'sleepy') {
    return Math.random() < 0.65 ? 'slowBlink' : 'lookLeft';
  }

  if (mood === 'idle' || mood === 'bored') {
    const pool: MicroExpressionName[] = ['lookLeft', 'lookRight', 'blink', 'eyebrowRaise'];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  if (mood === 'thinking') {
    return Math.random() < 0.55 ? 'eyebrowRaise' : 'lookLeft';
  }

  return EXPRESSIONS[Math.floor(Math.random() * EXPRESSIONS.length)];
}
