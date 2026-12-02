/** API pública do motor. `ai`, `ui`, `platform` e `tools` importam só daqui. */
export * from './schema/index.ts';
export { Rng, deriveRng } from './core/rng.ts';
export { clamp, halfLifeFactor, round } from './core/math.ts';
export { canonicalStringify, hashValue } from './core/hash.ts';
export { turnToDate, dateToTurn, formatDate, type GameDate, type StartDate } from './core/time.ts';
export { DataValidationError, type DataIssue, type RawDataBundle, type Sourced } from './data/bundle.ts';
export { buildRegistry, type Registry } from './data/registry.ts';
export { cubeRootSeats } from './data/generate.ts';
export * from './state/types.ts';
export { createWorld, type CreateWorldOptions } from './state/create.ts';
export { serializeWorld, deserializeWorld, hashWorld, SaveError, type SaveFile } from './state/save.ts';
export { EffectSpec, type ScheduledEffect } from './sim/effects.ts';
export { Command, parseCommand, type CommandInput } from './sim/commands.ts';
export { Phase, type SimSystem, type SystemContext } from './sim/pipeline.ts';
export { defaultSystems } from './sim/systems/index.ts';
export { checkInvariants, type Violation } from './sim/invariants.ts';
export { Simulation, type TurnReport, type SimulationOptions } from './sim/simulation.ts';
