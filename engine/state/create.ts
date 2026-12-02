import { clamp } from '../core/math.ts';
import { dateToTurn } from '../core/time.ts';
import type { Registry } from '../data/registry.ts';
import type { CountryDef } from '../schema/country.ts';
import type { CountryState, ElectionCycleState, WorldState } from './types.ts';
import { STATE_SCHEMA_VERSION } from './types.ts';

export interface CreateWorldOptions {
  /** Semente da partida. Padrão: world.defaultSeed. */
  seed?: string;
}

function initialElections(def: CountryDef, registry: Registry): ElectionCycleState[] {
  const { start, weeksPerYear } = registry.world;
  return def.elections.map((c) => {
    const intervalWeeks = Math.max(1, Math.round(c.intervalYears * weeksPerYear));
    let nextTurn = dateToTurn(start, c.lastYear, c.month, weeksPerYear) + intervalWeeks;
    // Dados antigos: rola o ciclo para frente até cair no futuro (sem eleições "atrasadas").
    while (nextTurn < 0) nextTurn += intervalWeeks;
    return { id: c.id, system: c.system, intervalWeeks, nextTurn, lastTurn: null, held: 0 };
  });
}

export function createCountryState(def: CountryDef, registry: Registry): CountryState {
  const e = def.economy;
  // Juro real neutro: metade do neutro global, metade do juro real atual do país (prêmio de risco).
  const globalNeutral = registry.balance.provisionalMacro.neutralRealRate;
  const neutralRealRate = 0.5 * globalNeutral + 0.5 * clamp(e.policyRate - e.inflation, 0.005, 0.08);
  const normStrength: Record<string, number> = {};
  for (const n of [...def.norms].sort()) normStrength[n] = 1;
  return {
    id: def.id,
    regime: def.regime,
    lod: def.lod,
    populationM: def.populationM,
    popGrowth: e.popGrowth,
    checks: { ...def.checks },
    normStrength,
    economy: {
      gdpRealUsdBn: e.gdpUsdBn,
      growth: e.potentialGrowth,
      potentialGrowth: e.potentialGrowth,
      inflation: e.inflation,
      inflationTarget: e.inflationTarget,
      inflationInertia: e.inflation,
      policyRate: e.policyRate,
      neutralRealRate,
      implicitRate: 0.5 * e.policyRate + 0.5 * (Math.max(e.inflation, 0) + 0.02),
      unemployment: e.unemployment,
      naturalUnemployment: e.unemployment,
      debtToGdp: e.debtToGdp,
      referenceDebtToGdp: e.debtToGdp,
      primaryBalance: e.primaryBalance,
      baselinePrimaryBalance: e.primaryBalance,
      gini: e.gini,
    },
    elections: initialElections(def, registry),
  };
}

export function createWorld(registry: Registry, options: CreateWorldOptions = {}): WorldState {
  const countries: Record<string, CountryState> = {};
  for (const def of registry.countries) countries[def.id] = createCountryState(def, registry);
  return {
    schemaVersion: STATE_SCHEMA_VERSION,
    seed: options.seed ?? registry.world.defaultSeed,
    dataHash: registry.dataHash,
    turn: 0,
    countries,
    lagQueue: [],
    nextEffectSeq: 0,
    events: [],
    nextEventSeq: 0,
    pendingCommands: [],
    diagnostics: { clampHits: {} },
  };
}
