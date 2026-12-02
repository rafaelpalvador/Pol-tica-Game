import { describe, expect, it } from 'vitest';
import { deriveRng, Rng } from '../engine/index.ts';

describe('Rng', () => {
  it('é determinístico pela semente', () => {
    const a = new Rng('x'), b = new Rng('x');
    for (let i = 0; i < 1000; i++) expect(a.next()).toBe(b.next());
  });

  it('sementes diferentes divergem', () => {
    const a = new Rng('x'), b = new Rng('y');
    const same = Array.from({ length: 100 }, () => a.next() === b.next()).filter(Boolean).length;
    expect(same).toBeLessThan(3);
  });

  it('next fica em [0,1) e int respeita os limites', () => {
    const r = new Rng('limites');
    for (let i = 0; i < 10000; i++) {
      const x = r.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      const n = r.int(-3, 3);
      expect(n).toBeGreaterThanOrEqual(-3);
      expect(n).toBeLessThanOrEqual(3);
    }
  });

  it('normal tem média ~0 e desvio ~1', () => {
    const r = new Rng('normal');
    const xs = Array.from({ length: 20000 }, () => r.normal());
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length);
    expect(Math.abs(mean)).toBeLessThan(0.03);
    expect(Math.abs(sd - 1)).toBeLessThan(0.03);
  });

  it('fluxos derivados são independentes da ordem de uso', () => {
    const a1 = deriveRng('s', 5, 'macro', 'BRA').next();
    deriveRng('s', 5, 'eleicoes', 'BRA').next();
    const a2 = deriveRng('s', 5, 'macro', 'BRA').next();
    expect(a1).toBe(a2);
    expect(deriveRng('s', 5, 'macro', 'USA').next()).not.toBe(a1);
  });
});
