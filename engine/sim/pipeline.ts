/**
 * Pipeline do turno (SPEC §5.3) e registro de sistemas (SPEC §3.5).
 * Cada módulo novo ADICIONA sistemas; a ordem é dada pela fase e, dentro da
 * fase, pela ordem de registro.
 */
import { deriveRng, type Rng } from '../core/rng.ts';
import { turnToDate, type GameDate } from '../core/time.ts';
import type { Registry } from '../data/registry.ts';
import type { LOD } from '../schema/common.ts';
import type { CountryDef } from '../schema/country.ts';
import type { CountryState, GameEvent, WorldState } from '../state/types.ts';
import type { EffectSpec, ScheduledEffect } from './effects.ts';
import { scheduleEffect } from './lagQueue.ts';

export enum Phase {
  Commands = 0,
  LagQueue = 1,
  Actors = 2,
  Institutions = 3,
  Implementation = 4,
  Economy = 5,
  Society = 6,
  Risk = 7,
  Calendar = 8,
  Information = 9,
  Narrative = 10,
  Bookkeeping = 11,
}

export interface SystemContext {
  readonly world: WorldState;
  readonly registry: Registry;
  readonly turn: number;
  readonly date: GameDate;
  /** Fluxo aleatório independente por sistema/chaves (SPEC §3.3). */
  rng(...keys: Array<string | number>): Rng;
  emit(event: Omit<GameEvent, 'seq' | 'turn'>): GameEvent;
  schedule(delayTurns: number, effect: EffectSpec, source: string, tag?: string): ScheduledEffect;
  /** Países em ordem estável de id, opcionalmente filtrados por LOD. */
  countries(lods?: readonly LOD[]): Array<{ def: CountryDef; state: CountryState }>;
  bumpClamp(variable: string): void;
}

export interface SimSystem {
  readonly id: string;
  readonly phase: Phase;
  run(ctx: SystemContext): void;
}

export function sortSystems(systems: readonly SimSystem[]): SimSystem[] {
  const ids = new Set<string>();
  for (const s of systems) {
    if (ids.has(s.id)) throw new Error(`sistema duplicado: ${s.id}`);
    ids.add(s.id);
  }
  return systems.map((s, i) => ({ s, i })).sort((a, b) => a.s.phase - b.s.phase || a.i - b.i).map((x) => x.s);
}

export function createContext(world: WorldState, registry: Registry): SystemContext {
  const turn = world.turn;
  return {
    world,
    registry,
    turn,
    date: turnToDate(registry.world.start, turn, registry.world.weeksPerYear),
    rng: (...keys) => deriveRng(world.seed, turn, ...keys),
    emit(event) {
      const e: GameEvent = { seq: world.nextEventSeq++, turn, ...event };
      world.events.push(e);
      return e;
    },
    schedule(delayTurns, effect, source, tag) {
      return scheduleEffect(world, turn + Math.max(1, Math.floor(delayTurns)), effect, source, tag);
    },
    countries(lods) {
      const out: Array<{ def: CountryDef; state: CountryState }> = [];
      for (const def of registry.countries) {
        const state = world.countries[def.id];
        if (!state) continue;
        if (lods && !lods.includes(state.lod)) continue;
        out.push({ def, state });
      }
      return out;
    },
    bumpClamp(variable) {
      world.diagnostics.clampHits[variable] = (world.diagnostics.clampHits[variable] ?? 0) + 1;
    },
  };
}
