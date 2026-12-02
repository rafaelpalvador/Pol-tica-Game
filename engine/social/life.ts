import type { Registry } from '../data/registry.ts';
import type { Character, GraveyardEntry, WorldState } from '../state/types.ts';
import { displayName } from './characters.ts';
import { voidFavorsOf } from './favors.ts';

/** Morte de um personagem: fecha a carreira, anula favores e devolve o evento a emitir. */
export function killCharacter(world: WorldState, c: Character, turn: number, cause: string): void {
  if (!c.alive) return;
  c.alive = false;
  c.deathTurn = turn;
  c.deathCause = cause;
  const open = c.career[c.career.length - 1];
  if (open && open.toTurn === null) open.toTurn = turn;
  voidFavorsOf(world, c.id, turn);
  // Libera o assento; a regra de vacância do cargo decide quem assume.
  if (c.seatId) {
    const seat = world.offices[c.seatId];
    if (seat?.holderId === c.id) { seat.holderId = null; seat.lastHolderId = c.id; seat.vacantSinceTurn = turn; }
    c.seatId = null;
  }
  // Interino que morre deixa a interinidade.
  // (só quem tem carreira política pode ser interino)
  if (c.tier >= 1) for (const seat of Object.values(world.offices)) if (seat.actingId === c.id) seat.actingId = null;
}

export function toGraveyard(c: Character): GraveyardEntry {
  return {
    id: c.id, name: displayName(c), countryId: c.countryId, birthTurn: c.birthTurn, deathTurn: c.deathTurn ?? 0,
    deathCause: c.deathCause ?? 'desconhecida', peakTier: c.tier, lastRole: c.role,
  };
}

/** Saliência de eventos sobre um personagem: depende do papel e do LOD do país. */
export function characterSalience(world: WorldState, registry: Registry, c: Character): number {
  const lod = world.countries[c.countryId]?.lod ?? 'C';
  const base = { 0: 0.05, 1: 0.2, 2: 0.45, 3: 0.7 }[Math.min(3, c.tier) as 0 | 1 | 2 | 3];
  const top = c.role === 'head_of_state' || c.role === 'head_of_government' ? 0.35 : 0;
  const lodBonus = { A: 0.15, B: 0.05, C: 0 }[lod];
  void registry;
  return Math.min(1, base + top + lodBonus);
}
