import type { Checks, LOD } from '../schema/common.ts';
import type { Attributes, FavorWeight, Ideology } from '../schema/characters.ts';
import type { ElectionCycleId } from '../schema/country.ts';
import type { ElectoralSystem } from '../schema/common.ts';
import type { Command } from '../sim/commands.ts';
import type { ScheduledEffect } from '../sim/effects.ts';

export const STATE_SCHEMA_VERSION = 2;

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
  /** Clima ideológico da geração atual: molda a ideologia dos novos talentos (SPEC §27). */
  zeitgeist: Ideology;
}

/* --------------------------------------------------------------------- */
/* Personagens (SPEC §6)                                                  */
/* --------------------------------------------------------------------- */

export interface CharacterTrait { id: string; hidden: boolean }

export interface Relation {
  /** −100 a +100 */
  opinion: number;
  /** 0–100 */
  trust: number;
  /** 0–100 */
  fear: number;
  /** 0–100: rancor acumulado (decai devagar). */
  grudge: number;
}

export interface CareerEntry { role: string; countryId: string; fromTurn: number; toTurn: number | null }

export interface Character {
  id: string;
  given: string;
  family: string;
  /** Sobrenome antes do prenome na exibição. */
  familyFirst: boolean;
  sex: 'f' | 'm';
  birthTurn: number;
  countryId: string;
  alive: boolean;
  deathTurn: number | null;
  deathCause: string | null;
  /** Origem: classe social ao nascer. */
  originClass: 'poor' | 'working' | 'middle' | 'upper';
  attributes: Attributes;
  traits: CharacterTrait[];
  ideology: Ideology;
  ambitions: string[];
  /** Papel atual (data/characters/roles.json). Cargos formais entram no M3. */
  role: string;
  tier: number;
  career: CareerEntry[];
  /** Riqueza lícita em milhares de US$. */
  wealth: number;
  /** Recursos ilícitos (M12 usa; já existe para o esquema não mudar). */
  illicitWealth: number;
  /** 0–100 */
  health: number;
  /** 0–100 */
  stress: number;
  /** 0–100 */
  popularity: number;
  /** 0–100 */
  rejection: number;
  /** 0–100 */
  notoriety: number;
  /** Quantas vezes recusou pagar um favor cobrado (fama de caloteiro). */
  reneged: number;
  spouseId: string | null;
  childrenIds: string[];
  parentIds: string[];
  /** Família não gerada como personagem (países B/C): só o resumo. */
  familySummary: { married: boolean; children: number } | null;
  relations: Record<string, Relation>;
  /** Pessoa real (pacote de elenco) — o jogo nunca roteiriza crimes para ela. */
  castKey: string | null;
  /** Próximo turno em que a IA do personagem decide (escalonado por LOD). */
  nextDecisionTurn: number;
}

/** Registro enxuto de quem morreu há mais de um ano (para a Enciclopédia). */
export interface GraveyardEntry {
  id: string; name: string; countryId: string; birthTurn: number; deathTurn: number; deathCause: string; peakTier: number; lastRole: string;
}

/* --------------------------------------------------------------------- */
/* Livro de Favores (SPEC §8)                                             */
/* --------------------------------------------------------------------- */

export type FavorStatus = 'open' | 'paid' | 'refused' | 'expired' | 'void';

export interface Favor {
  id: string;
  creditorId: string;
  debtorId: string;
  weight: FavorWeight;
  origin: { type: string; description: string };
  visibility: 'public' | 'discreet' | 'secret';
  transferable: boolean;
  status: FavorStatus;
  createdTurn: number;
  resolvedTurn: number | null;
  /** Quantas vezes mudou de credor. */
  transfers: number;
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
  /** Personagens vivos e mortos recentes, em ordem de criação. */
  characters: Record<string, Character>;
  nextCharacterSeq: number;
  graveyard: GraveyardEntry[];
  favors: Record<string, Favor>;
  nextFavorSeq: number;
  /** Personagem do jogador (criado no M3). */
  playerId: string | null;
}
