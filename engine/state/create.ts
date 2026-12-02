import { clamp } from '../core/math.ts';
import { deriveRng } from '../core/rng.ts';
import { dateToTurn } from '../core/time.ts';
import { populateInitialCast, type CastOptions } from '../social/cast.ts';
import { initializeOffices } from '../offices/init.ts';
import { initializeParties } from '../elections/parties.ts';
import { createPlayer, type PlayerSpecInput } from '../player/create.ts';
import type { Registry } from '../data/registry.ts';
import type { CountryDef } from '../schema/country.ts';
import type { CountryState, ElectionCycleState, WorldState } from './types.ts';
import { STATE_SCHEMA_VERSION } from './types.ts';
import { initializePolicies } from '../legislature/policy.ts';

export interface CreateWorldOptions extends CastOptions {
  /** Semente da partida. Padrão: world.defaultSeed. */
  seed?: string;
  /** Cria já o personagem do jogador (o mesmo que o comando `player.create` no turno 0). */
  player?: PlayerSpecInput;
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

/** Clima ideológico inicial: neutro com leve variação por partida; autocracias puxam o eixo nacional. */
function initialZeitgeist(def: CountryDef, registry: Registry, seed: string) {
  const rng = deriveRng(seed, 'zeitgeist', def.id);
  const fam = registry.regimes.get(def.regime)?.family;
  const r = (x: number) => Math.round(x * 1000) / 1000;
  return {
    economic: r(rng.range(-0.15, 0.15)),
    social: r(rng.range(-0.15, 0.15) + (fam === 'autocracy' ? 0.15 : 0)),
    national: r(rng.range(-0.15, 0.15) + (fam === 'democracy' ? 0 : 0.2)),
  };
}

export function createCountryState(def: CountryDef, registry: Registry, seed: string): CountryState {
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
    zeitgeist: initialZeitgeist(def, registry, seed),
    electorate: { economic: 0, social: 0, national: 0 },
    partyIds: [],
    chambers: { lower: null, upper: null },
    government: { partyIds: [], majority: false },
    polls: [],
    results: [],
    campaigns: [],
    policies: {},
    bills: [],
    legislativeRecord: [],
    patronage: {},
    verbaPool: 0,
  };
}

export function createWorld(registry: Registry, options: CreateWorldOptions = {}): WorldState {
  const countries: Record<string, CountryState> = {};
  const seed = options.seed ?? registry.world.defaultSeed;
  for (const def of registry.countries) countries[def.id] = createCountryState(def, registry, seed);
  const world: WorldState = {
    schemaVersion: STATE_SCHEMA_VERSION,
    seed,
    dataHash: registry.dataHash,
    turn: 0,
    countries,
    lagQueue: [],
    nextEffectSeq: 0,
    events: [],
    nextEventSeq: 0,
    pendingCommands: [],
    diagnostics: { clampHits: {} },
    characters: {},
    nextCharacterSeq: 0,
    graveyard: [],
    favors: {},
    nextFavorSeq: 0,
    playerId: null,
    offices: {},
    player: null,
    parties: {},
    nextPartySeq: 0,
    nextBillSeq: 0,
  };
  populateInitialCast(world, registry, options);
  initializeOffices(world, registry);
  initializeParties(world, registry);
  initializePolicies(world, registry);
  if (options.player) createPlayer(world, registry, options.player, world.turn, deriveRng(seed, 'player.create'));
  return world;
}
