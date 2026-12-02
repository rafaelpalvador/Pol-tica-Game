/** Utilidades comuns do M6: ideologia do governo, alinhamento, pastas. */
import { clamp } from '../core/math.ts';
import type { Registry } from '../data/registry.ts';
import { IDEOLOGY_AXES, type Ideology } from '../schema/characters.ts';
import type { CountryDef } from '../schema/country.ts';
import { executiveHead } from '../legislature/bills.ts';
import type { Character, CountryState, WorldState } from '../state/types.ts';
import { effectiveHolder, seatsOf } from '../offices/seats.ts';

/** Ideologia de quem governa: o chefe do Executivo (ou a média dos partidos do governo). */
export function governmentIdeology(world: WorldState, registry: Registry, def: CountryDef, state: CountryState): Ideology | null {
  const head = executiveHead(world, def);
  if (head) return head.ideology;
  const ps = state.government.partyIds.map((id) => world.parties[id]).filter((p) => !!p);
  if (!ps.length) return null;
  const out = { economic: 0, social: 0, national: 0 } as Ideology;
  for (const p of ps) for (const ax of IDEOLOGY_AXES) out[ax] += p!.ideology[ax] / ps.length;
  void registry;
  return out;
}

/** Alinhamento ideológico em [−1, 1] (1 = idênticos, −1 = polos opostos). */
export function ideologyAlignment(registry: Registry, a: Ideology, b: Ideology): number {
  const w = registry.balance.elections.vote.axisWeights;
  let d = 0, s = 0;
  for (const ax of IDEOLOGY_AXES) { d += Math.abs(a[ax] - b[ax]) * w[ax]; s += w[ax]; }
  return clamp(1 - d / s, -1, 1);
}

/** Pasta de cada assento de ministro: o assento i chefia a pasta i da lista em dados. */
export function portfolioOfSeat(registry: Registry, seatIndex: number): string | null {
  return registry.budget.ministries[seatIndex]?.id ?? null;
}

/** Ministro(a) titular (ou interino) de uma pasta, se houver. */
export function ministerOf(world: WorldState, registry: Registry, countryId: string, ministryId: string): Character | undefined {
  const i = registry.budget.ministries.findIndex((m) => m.id === ministryId);
  if (i < 0) return undefined;
  const seat = seatsOf(world, countryId, 'minister')[i];
  return effectiveHolder(world, seat);
}
