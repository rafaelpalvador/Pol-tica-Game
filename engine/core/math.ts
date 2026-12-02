export function clamp(x: number, min: number, max: number): number {
  return x < min ? min : x > max ? max : x;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Fração a mover por passo para que metade da distância ao alvo seja percorrida
 * em `halfLifeSteps` passos. Usado em toda reversão à média do motor.
 */
export function halfLifeFactor(halfLifeSteps: number): number {
  if (halfLifeSteps <= 0) return 1;
  return 1 - Math.pow(0.5, 1 / halfLifeSteps);
}

/** Converte taxa anual em taxa por passo (composta). */
export function annualToPerStep(annualRate: number, stepsPerYear: number): number {
  return Math.pow(1 + annualRate, 1 / stepsPerYear) - 1;
}

export function round(x: number, digits = 0): number {
  const f = Math.pow(10, digits);
  return Math.round(x * f) / f;
}

export function isFiniteNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}
