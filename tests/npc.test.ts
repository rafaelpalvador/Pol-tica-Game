import { describe, expect, it } from 'vitest';
import { Rng, createWorld } from '../engine/index.ts';
import { M2_ACTIONS } from '../engine/npc/actions.ts';
import { chooseOption, compensatedProduct, scoreOptions, type NpcContext } from '../engine/npc/utility.ts';
import { createContext } from '../engine/sim/pipeline.ts';
import { adjustRelation, decayRelations } from '../engine/social/relations.ts';
import { realRegistry } from './helpers.ts';

const reg = realRegistry();

describe('Utility AI', () => {
  it('produto compensado: 1 com tudo 1, 0 com algum 0, monotônico', () => {
    expect(compensatedProduct([1, 1, 1])).toBe(1);
    expect(compensatedProduct([1, 0, 1])).toBe(0);
    expect(compensatedProduct([0.5, 0.5, 0.5])).toBeGreaterThan(0.5 ** 3);
    expect(compensatedProduct([0.6, 0.6])).toBeGreaterThan(compensatedProduct([0.5, 0.6]));
  });

  it('ficar parado vence quando as opções são fracas', () => {
    const rng = new Rng('idle');
    let idle = 0;
    for (let i = 0; i < 200; i++) if (chooseOption([], 0.25, 3, rng) === null) idle++;
    expect(idle).toBe(200);
  });

  it('traços mudam as escolhas: workaholic descansa menos', () => {
    const world = createWorld(reg, { seed: 'npc' });
    const base = Object.values(world.characters).find((c) => c.countryId === 'BRA' && c.role === 'minister')!;
    const ctx = Object.assign(createContext(world, reg), { actorsByCountry: new Map(), favorsByCreditor: new Map() }) as NpcContext;
    const restScore = (traits: string[]) => {
      const actor = { ...base, stress: 60, traits: traits.map((id) => ({ id, hidden: false })) };
      return scoreOptions(ctx, reg, actor, M2_ACTIONS, new Rng('x')).find((o) => o.action.id === 'rest')!.score;
    };
    expect(restScore(['workaholic'])).toBeLessThan(restScore([]));
  });
});

describe('relações', () => {
  it('ficam limitadas ao máximo por personagem e decaem', () => {
    const world = createWorld(reg, { seed: 'rel' });
    const all = Object.values(world.characters).filter((c) => c.countryId === 'USA');
    const me = all[0]!;
    for (const other of all.slice(1, 60)) adjustRelation(reg, me, other.id, { opinion: 10 });
    expect(Object.keys(me.relations).length).toBeLessThanOrEqual(reg.balance.characters.relations.maxPerCharacter);
    const someone = Object.keys(me.relations)[0]!;
    const before = me.relations[someone]!.opinion;
    decayRelations(world, reg, me, 104);
    expect(me.relations[someone]?.opinion ?? 0).toBeLessThan(before);
  });
});
