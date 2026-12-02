import { turnToDate, type GameDate } from '../core/time.ts';
import type { Registry } from '../data/registry.ts';
import type { GameEvent, WorldState } from '../state/types.ts';
import { parseCommand, type Command } from './commands.ts';
import { checkInvariants, type Violation } from './invariants.ts';
import { createContext, sortSystems, type SimSystem } from './pipeline.ts';
import { defaultSystems } from './systems/index.ts';

export interface TurnReport {
  turn: number;
  date: GameDate;
  events: GameEvent[];
  violations: Violation[];
}

export interface SimulationOptions {
  systems?: SimSystem[];
  /** Verifica invariantes a cada turno (mais lento; padrão: false). */
  debugInvariants?: boolean;
}

/**
 * Fachada do motor: segura o estado e roda o pipeline. Mutação acontece só
 * dentro de `step`, sempre pelos sistemas.
 */
export class Simulation {
  readonly systems: readonly SimSystem[];
  private readonly debugInvariants: boolean;

  constructor(readonly registry: Registry, public world: WorldState, options: SimulationOptions = {}) {
    this.systems = sortSystems(options.systems ?? defaultSystems());
    this.debugInvariants = options.debugInvariants ?? false;
  }

  get date(): GameDate {
    return turnToDate(this.registry.world.start, this.world.turn, this.registry.world.weeksPerYear);
  }

  /** Valida e enfileira um comando para o próximo turno. */
  enqueue(input: unknown): { ok: true; command: Command } | { ok: false; error: string } {
    const r = parseCommand(input);
    if (r.ok) this.world.pendingCommands.push(r.command);
    return r;
  }

  step(): TurnReport {
    const ctx = createContext(this.world, this.registry);
    const firstSeq = this.world.nextEventSeq;
    for (const system of this.systems) system.run(ctx);
    const events = this.world.events.filter((e) => e.seq >= firstSeq);
    const violations = this.debugInvariants ? checkInvariants(this.world, this.registry) : [];
    return { turn: ctx.turn, date: ctx.date, events, violations };
  }

  run(turns: number, onTurn?: (report: TurnReport) => void): void {
    for (let i = 0; i < turns; i++) {
      const r = this.step();
      onTurn?.(r);
    }
  }
}
