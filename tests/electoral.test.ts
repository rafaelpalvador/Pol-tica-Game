import { describe, expect, it } from 'vitest';
import {
  districtPlurality, effectiveNumberOfParties, electoralCollege, formCoalition, gallagher, highestAverages, instantRunoff,
  largestRemainder, listPR, mixedMemberProportional, parallelMixed, passThreshold, plurality, twoRound,
} from '../engine/elections/systems.ts';
import { deriveRng } from '../engine/core/rng.ts';

const sum = (s: Record<string, number>) => Object.values(s).reduce((a, b) => a + b, 0);

describe('médias mais altas', () => {
  it("D'Hondt: exemplo clássico", () => {
    expect(highestAverages({ A: 100_000, B: 80_000, C: 30_000, D: 20_000 }, 8, 'dhondt')).toEqual({ A: 4, B: 3, C: 1, D: 0 });
  });
  it('Sainte-Laguë favorece os menores em relação ao D’Hondt', () => {
    const v = { A: 53_000, B: 24_000, C: 23_000 };
    expect(highestAverages(v, 7, 'sainte_lague')).toEqual({ A: 3, B: 2, C: 2 });
    expect(highestAverages(v, 7, 'dhondt')).toEqual({ A: 4, B: 2, C: 1 });
  });
  it('cláusula de barreira exclui quem fica abaixo', () => {
    const s = highestAverages({ A: 60, B: 36, C: 4 }, 10, 'dhondt', 0.05);
    expect(s.C).toBe(0);
    expect(sum(s)).toBe(10);
    expect(passThreshold({ A: 96, B: 4 }, 0.05)).toEqual({ A: 96 });
  });
  it('propriedades em 300 sorteios: soma exata, monotonia e proporcionalidade aproximada', () => {
    const rng = deriveRng('pr');
    for (let i = 0; i < 300; i++) {
      const n = 2 + rng.int(0, 6), seats = 5 + rng.int(0, 500);
      const v: Record<string, number> = {};
      for (let k = 0; k < n; k++) v[`p${k}`] = 1 + rng.int(0, 100_000);
      for (const m of ['dhondt', 'sainte_lague'] as const) {
        const s = highestAverages(v, seats, m);
        expect(sum(s)).toBe(seats);
        const ids = Object.keys(v);
        for (const a of ids) for (const b of ids) if (v[a]! > v[b]!) expect(s[a]!).toBeGreaterThanOrEqual(s[b]!);
        if (m === 'sainte_lague') expect(gallagher(v, s)).toBeLessThan(100 / seats * 3 + 1);
      }
    }
  });
  it('maiores restos reparte exatamente', () => {
    expect(largestRemainder({ a: 1, b: 1, c: 1 }, 10)).toEqual({ a: 4, b: 3, c: 3 });
    expect(sum(largestRemainder({ x: 0.33, y: 0.67 }, 513))).toBe(513);
  });
});

describe('maioria e turnos', () => {
  it('FPTP e distritos', () => {
    expect(plurality({ a: 3, b: 5, c: 4 })).toBe('b');
    expect(districtPlurality([{ a: 3, b: 2 }, { a: 1, b: 2 }, { a: 5, b: 4 }])).toEqual({ a: 2, b: 1 });
  });
  it('dois turnos: maioria absoluta encerra; senão o segundo turno decide', () => {
    expect(twoRound({ a: 51, b: 30, c: 19 }, () => ({})).winner).toBe('a');
    const r = twoRound({ a: 40, b: 35, c: 25 }, (x, y) => ({ [x]: 45, [y]: 55 }));
    expect(r.rounds).toHaveLength(2);
    expect(r.winner).toBe('b');
  });
  it('voto preferencial elimina o último e transfere', () => {
    // c sai; seus eleitores preferem b → b vence.
    const prefs: Record<string, Record<string, number>> = { a: { a: 40 }, b: { b: 35 }, c: { c: 25 } };
    const among = (rem: readonly string[]) => {
      const v: Record<string, number> = {};
      for (const r of rem) v[r] = prefs[r]![r]!;
      if (!rem.includes('c')) v.b! += 25;
      return v;
    };
    expect(instantRunoff(['a', 'b', 'c'], among).winner).toBe('b');
  });
});

describe('mistos, colégio e coalizões', () => {
  it('MMP iguala a proporção quando não há sobra; sobra aumenta a câmara', () => {
    const list = { A: 40, B: 35, C: 25 };
    expect(mixedMemberProportional(list, { A: 20, B: 15, C: 0 }, 100, 0.05)).toEqual({ A: 40, B: 35, C: 25 });
    // Sem excedentes (regra alemã de 2023): a cota manda.
    expect(mixedMemberProportional(list, { A: 45, B: 5, C: 0 }, 100, 0.05, 'sainte_lague', false)).toEqual({ A: 40, B: 35, C: 25 });
    const over = mixedMemberProportional(list, { A: 45, B: 5, C: 0 }, 100, 0.05);
    expect(over.A).toBe(45);
    expect(sum(over)).toBeGreaterThan(100);
  });
  it('paralelo soma distritos e lista', () => {
    expect(parallelMixed({ A: 10, B: 2 }, { A: 50, B: 50 }, 10, 0)).toEqual({ A: 15, B: 7 });
  });
  it('lista por distritos com cláusula nacional', () => {
    const s = listPR([{ votes: { A: 60, B: 37, C: 3 }, magnitude: 10 }, { votes: { A: 40, B: 50, C: 10 }, magnitude: 10 }], 'dhondt', 0.07);
    expect(s.C).toBe(0);
    expect(sum(s)).toBe(20);
  });
  it('colégio eleitoral: 538 delegados, maioria 270, vencedor no colégio pode perder no voto popular', () => {
    const states = [
      { id: 'big', electors: 238, votes: { d: 9_000_000, r: 4_000_000 } },
      { id: 's1', electors: 150, votes: { d: 1_000_000, r: 1_100_000 } },
      { id: 's2', electors: 150, votes: { d: 1_000_000, r: 1_050_000 } },
    ];
    const r = electoralCollege(states);
    expect(r.majority).toBe(270);
    expect(r.electors).toEqual({ d: 238, r: 300 });
    expect(r.winner).toBe('r');
    expect(electoralCollege([{ id: 'x', electors: 2, votes: { a: 1, b: 2 } }, { id: 'y', electors: 2, votes: { a: 2, b: 1 } }]).winner).toBeNull();
  });
  it('coalizão mínima contígua com o maior partido', () => {
    const r = formCoalition([
      { id: 'left', seats: 20, position: -0.8 }, { id: 'cl', seats: 30, position: -0.3 }, { id: 'c', seats: 10, position: 0 },
      { id: 'cr', seats: 35, position: 0.3 }, { id: 'right', seats: 5, position: 0.9 },
    ], 100);
    expect(r.formateur).toBe('cr');
    expect(r.majority).toBe(true);
    expect(r.parties).toEqual(['cl', 'c', 'cr']);
    expect(formCoalition([{ id: 'a', seats: 60, position: 0 }, { id: 'b', seats: 40, position: 1 }], 100).parties).toEqual(['a']);
  });
  it('número efetivo de partidos', () => {
    expect(effectiveNumberOfParties({ a: 50, b: 50 })).toBeCloseTo(2);
    expect(effectiveNumberOfParties({ a: 1 })).toBeCloseTo(1);
  });
});
