import type { Checks, LOD } from '../schema/common.ts';
import type { ElectionCycleId } from '../schema/country.ts';
import type { ElectoralSystem } from '../schema/common.ts';
import type { Command } from '../sim/commands.ts';
import type { ScheduledEffect } from '../sim/effects.ts';

export const STATE_SCHEMA_VERSION = 1;

export interface EconomyState {
  /** PIB real em US$ bilhões constantes de 2025. */
  gdpRealUsdBn: number;
  /** Crescimento real anualizado corrente. */
  growth: number;
  potentialGrowth: number;
  /** Inflação anualizada corrente. */
  inflation: number;
  inflationTarget: number;
  /** Inércia inflacionária de longo prazo (para onde a inflação volta sem credibilidade). */
  inflationInertia: number;
  policyRate: number;
  /** Juro real neutro do país (prêmio de risco embutido). */
  neutralRealRate: number;
  /** Custo médio da dívida (muda devagar). */
  implicitRate: number;
  unemployment: number;
  naturalUnemployment: number;
  debtToGdp: number;
  /** Dívida/PIB no início (referência da regra fiscal provisória). */
  referenceDebtToGdp: number;
  primaryBalance: number;
  baselinePrimaryBalance: number;
  gini: number;
}

export interface ElectionCycleState {
  id: ElectionCycleId;
  system: ElectoralSystem;
  intervalWeeks: number;
  nextTurn: number;
  lastTurn: number | null;
  held: number;
}

export interface CountryState {
  id: string;
  regime: string;
  lod: LOD;
  populationM: number;
  popGrowth: number;
  checks: Checks;
  /** Força de cada norma (0–1). */
  normStrength: Record<string, number>;
  economy: EconomyState;
  elections: ElectionCycleState[];
}

export interface GameEvent {
  seq: number;
  turn: number;
  type: string;
  countryId?: string;
  /** 0–1: relevância para a camada narrativa (SPEC §3.4). */
  salience: number;
  data: Record<string, unknown>;
}

export interface Diagnostics {
  /** Quantas vezes cada variável bateu num limite de segurança (deve ser raro). */
  clampHits: Record<string, number>;
}

export interface WorldState {
  schemaVersion: number;
  seed: string;
  dataHash: string;
  /** Turno a ser processado no próximo `step`. */
  turn: number;
  countries: Record<string, CountryState>;
  lagQueue: ScheduledEffect[];
  nextEffectSeq: number;
  events: GameEvent[];
  nextEventSeq: number;
  pendingCommands: Command[];
  diagnostics: Diagnostics;
}
