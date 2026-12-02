import { deriveRng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import type { Character, WorldState } from '../state/types.ts';
import { computeTermEnd, cycleForOffice, ensureSeats, officeAccess, seatsOf } from './seats.ts';

/**
 * Distribui o elenco inicial pelos assentos: cada personagem com papel de
 * cargo ganha um assento; mandatos próprios começam escalonados (ninguém
 * assume tudo no mesmo dia).
 */
export function initializeOffices(world: WorldState, registry: Registry): void {
  const W = registry.world.weeksPerYear;
  const byCountryRole = new Map<string, Character[]>();
  for (const c of Object.values(world.characters)) {
    if (!c.alive || !registry.officeByRole.has(c.role)) continue;
    const k = `${c.countryId}|${c.role}`;
    const l = byCountryRole.get(k);
    if (l) l.push(c); else byCountryRole.set(k, [c]);
  }
  for (const def of registry.countries) {
    ensureSeats(world, registry, def.id, world.turn);
    const rng = deriveRng(world.seed, 'offices.init', def.id);
    for (const office of registry.offices.values()) {
      const people = byCountryRole.get(`${def.id}|${office.role}`) ?? [];
      const seats = seatsOf(world, def.id, office.id);
      const { termYears } = officeAccess(registry, def, office);
      seats.forEach((seat, i) => {
        const c = people[i];
        if (!c) return;
        c.seatId = seat.id;
        seat.holderId = c.id;
        seat.lastHolderId = c.id;
        seat.sinceTurn = world.turn;
        seat.vacantSinceTurn = null;
        seat.consecutiveTerms = 1;
        seat.termEndTurn = cycleForOffice(def, office.id) || !termYears
          ? computeTermEnd(world, registry, seat, world.turn)
          : world.turn + rng.int(1, Math.round(termYears * W));
      });
    }
  }
}
