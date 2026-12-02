/** Relações pessoais (SPEC §6.4): opinião, confiança, medo e rancor, esparsas e limitadas. */
import { clamp, halfLifeFactor } from '../core/math.ts';
import type { Registry } from '../data/registry.ts';
import type { Character, Relation, WorldState } from '../state/types.ts';

export const NEUTRAL: Readonly<Relation> = Object.freeze({ opinion: 0, trust: 30, fear: 0, grudge: 0 });

export function getRelation(from: Character, toId: string): Readonly<Relation> {
  return from.relations[toId] ?? NEUTRAL;
}

function strength(r: Relation): number {
  return Math.abs(r.opinion) + r.trust * 0.3 + r.fear + r.grudge;
}

/** Ajusta a relação de `from` para `toId`, criando se preciso e podando as mais fracas. */
export function adjustRelation(registry: Registry, from: Character, toId: string, delta: Partial<Relation>): Relation {
  if (from.id === toId) throw new Error('relação consigo mesmo');
  let r = from.relations[toId];
  if (!r) {
    r = { ...NEUTRAL };
    from.relations[toId] = r;
    const max = registry.balance.characters.relations.maxPerCharacter;
    const keys = Object.keys(from.relations);
    if (keys.length > max) {
      // Remove a relação mais fraca que não seja a recém-criada (desempate pelo id, para ser determinístico).
      let weakest: string | null = null; let ws = Infinity;
      for (const k of keys) {
        if (k === toId) continue;
        const s = strength(from.relations[k]!);
        if (s < ws || (s === ws && weakest !== null && k < weakest)) { ws = s; weakest = k; }
      }
      if (weakest) delete from.relations[weakest];
    }
  }
  if (delta.opinion) r.opinion = clamp(r.opinion + delta.opinion, -100, 100);
  if (delta.trust) r.trust = clamp(r.trust + delta.trust, 0, 100);
  if (delta.fear) r.fear = clamp(r.fear + delta.fear, 0, 100);
  if (delta.grudge) r.grudge = clamp(r.grudge + delta.grudge, 0, 100);
  return r;
}

/** Decaimento das relações (aplicado a cada `stepWeeks` semanas) e remoção de quem saiu do mundo. */
export function decayRelations(world: WorldState, registry: Registry, c: Character, stepWeeks: number): void {
  const rb = registry.balance.characters.relations;
  const kOp = 1 - Math.pow(1 - halfLifeFactor(rb.opinionHalfLifeWeeks), stepWeeks);
  const kGr = 1 - Math.pow(1 - halfLifeFactor(rb.grudgeHalfLifeWeeks), stepWeeks);
  for (const [id, r] of Object.entries(c.relations)) {
    if (!world.characters[id]) { delete c.relations[id]; continue; }
    r.opinion -= kOp * r.opinion;
    r.fear -= kOp * r.fear;
    r.trust += kOp * (NEUTRAL.trust - r.trust);
    r.grudge -= kGr * r.grudge;
    if (Math.abs(r.opinion) < 0.5 && r.fear < 0.5 && r.grudge < 0.5 && Math.abs(r.trust - NEUTRAL.trust) < 0.5) delete c.relations[id];
  }
}
