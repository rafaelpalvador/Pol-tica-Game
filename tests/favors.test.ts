import { describe, expect, it } from 'vitest';
import { createWorld, Simulation } from '../engine/index.ts';
import { payFavorProbability } from '../engine/npc/actions.ts';
import type { NpcContext } from '../engine/npc/utility.ts';
import { createContext } from '../engine/sim/pipeline.ts';
import { createFavor, effectiveWeight, isExpired, politicalCapital, settleFavorCall, transferFavor } from '../engine/social/favors.ts';
import { killCharacter } from '../engine/social/life.ts';
import type { Character, WorldState } from '../engine/state/types.ts';
import { realRegistry } from './helpers.ts';

const reg = realRegistry();

function setup(seed = 'favores') {
  const world = createWorld(reg, { seed });
  const bra = Object.values(world.characters).filter((c) => c.countryId === 'BRA' && c.role === 'legislator');
  return { world, a: bra[0]!, b: bra[1]!, c: bra[2]! };
}

function npcCtx(world: WorldState): NpcContext {
  return Object.assign(createContext(world, reg), { actorsByCountry: new Map(), favorsByCreditor: new Map() }) as NpcContext;
}

describe('Livro de Favores', () => {
  it('peso efetivo cai pela meia-vida e o favor expira', () => {
    const { world, a, b } = setup();
    const f = createFavor(world, reg, 0, { creditorId: a.id, debtorId: b.id, weight: 'medium', origin: { type: 't', description: 't' } });
    const { value, halfLifeWeeks } = reg.balance.favors.weights.medium;
    expect(effectiveWeight(reg, f, 0)).toBeCloseTo(value);
    expect(effectiveWeight(reg, f, halfLifeWeeks)).toBeCloseTo(value / 2);
    expect(isExpired(reg, f, halfLifeWeeks)).toBe(false);
    expect(isExpired(reg, f, halfLifeWeeks * 3)).toBe(true);
  });

  it('o sistema marca favores vencidos como expirados', () => {
    const { world, a, b } = setup();
    const f = createFavor(world, reg, 0, { creditorId: a.id, debtorId: b.id, weight: 'small', origin: { type: 't', description: 't' } });
    const sim = new Simulation(reg, world);
    sim.run(reg.balance.favors.weights.small.halfLifeWeeks * 3);
    expect(['expired', 'paid', 'refused', 'void']).toContain(world.favors[f.id]?.status ?? 'expired');
  });

  it('pagar melhora a relação; recusar gera rancor e fama de caloteiro', () => {
    const { world, a, b, c } = setup();
    const f1 = createFavor(world, reg, 0, { creditorId: a.id, debtorId: b.id, weight: 'large', origin: { type: 't', description: 't' } });
    settleFavorCall(world, reg, f1, 1, true);
    expect(f1.status).toBe('paid');
    expect(a.relations[b.id]!.opinion).toBeGreaterThan(0);
    const f2 = createFavor(world, reg, 0, { creditorId: a.id, debtorId: c.id, weight: 'large', origin: { type: 't', description: 't' } });
    settleFavorCall(world, reg, f2, 1, false);
    expect(f2.status).toBe('refused');
    expect(c.reneged).toBe(1);
    expect(a.relations[c.id]!.grudge).toBeGreaterThan(0);
    expect(() => settleFavorCall(world, reg, f2, 2, true)).toThrow();
  });

  it('leais pagam mais que traiçoeiros', () => {
    const { world, a, b } = setup();
    const f = createFavor(world, reg, 0, { creditorId: a.id, debtorId: b.id, weight: 'medium', origin: { type: 't', description: 't' } });
    const ctx = npcCtx(world);
    const withTrait = (t: string): Character => ({ ...b, traits: [{ id: t, hidden: false }] });
    expect(payFavorProbability(ctx, withTrait('loyal'), a, f)).toBeGreaterThan(payFavorProbability(ctx, withTrait('treacherous'), a, f) + 0.1);
  });

  it('quem já deu calote tende a dar de novo', () => {
    const { world, a, b } = setup();
    const f = createFavor(world, reg, 0, { creditorId: a.id, debtorId: b.id, weight: 'medium', origin: { type: 't', description: 't' } });
    const ctx = npcCtx(world);
    const clean = payFavorProbability(ctx, { ...b, reneged: 0 }, a, f);
    expect(payFavorProbability(ctx, { ...b, reneged: 5 }, a, f)).toBeLessThan(clean);
  });

  it('repassar favor muda o credor e irrita o devedor', () => {
    const { world, a, b, c } = setup();
    const f = createFavor(world, reg, 0, { creditorId: a.id, debtorId: b.id, weight: 'small', origin: { type: 't', description: 't' } });
    transferFavor(world, reg, f, c.id);
    expect(f.creditorId).toBe(c.id);
    expect(b.relations[a.id]!.grudge).toBeGreaterThan(0);
    expect(() => transferFavor(world, reg, f, b.id)).toThrow(/próprio devedor/);
    const g = createFavor(world, reg, 0, { creditorId: a.id, debtorId: b.id, weight: 'small', origin: { type: 't', description: 't' }, transferable: false });
    expect(() => transferFavor(world, reg, g, c.id)).toThrow(/não é transferível/);
  });

  it('morte anula os favores da pessoa', () => {
    const { world, a, b } = setup();
    const f = createFavor(world, reg, 0, { creditorId: a.id, debtorId: b.id, weight: 'life', origin: { type: 't', description: 't' } });
    killCharacter(world, b, 3, 'teste');
    expect(f.status).toBe('void');
  });

  it('capital político cresce com favores a receber', () => {
    const { world, a, b, c } = setup();
    const before = politicalCapital(world, reg, a, 0);
    createFavor(world, reg, 0, { creditorId: a.id, debtorId: b.id, weight: 'large', origin: { type: 't', description: 't' } });
    createFavor(world, reg, 0, { creditorId: a.id, debtorId: c.id, weight: 'medium', origin: { type: 't', description: 't' } });
    expect(politicalCapital(world, reg, a, 0)).toBeCloseTo(before + reg.balance.favors.weights.large.value + reg.balance.favors.weights.medium.value);
  });

  it('comandos: criar, cobrar só pelo credor, repassar', () => {
    const { world, a, b, c } = setup();
    const sim = new Simulation(reg, world);
    sim.enqueue({ type: 'favor.create', creditorId: a.id, debtorId: b.id, weight: 'medium', description: 'apoio na votação' });
    sim.step();
    const f = Object.values(world.favors).find((x) => x.creditorId === a.id && x.debtorId === b.id && x.origin.description === 'apoio na votação')!;
    expect(f).toBeDefined();
    sim.enqueue({ type: 'favor.call', favorId: f.id, actorId: c.id });
    expect(sim.step().events.some((e) => e.type === 'command.rejected')).toBe(true);
    sim.enqueue({ type: 'favor.call', favorId: f.id, actorId: a.id });
    const r = sim.step();
    expect(r.events.some((e) => (e.type === 'favor.paid' || e.type === 'favor.refused') && e.data.favorId === f.id)).toBe(true);
  });
});
