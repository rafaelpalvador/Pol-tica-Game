import type { Checks, LOD } from '../schema/common.ts';
import type { Attributes, FavorWeight, Ideology } from '../schema/characters.ts';
import type { ElectionCycleId } from '../schema/country.ts';
import type { ElectoralSystem } from '../schema/common.ts';
import type { AgendaActionId, CardKind, TimeMode } from '../schema/player.ts';
import type { Command } from '../sim/commands.ts';
import type { ScheduledEffect } from '../sim/effects.ts';

export const STATE_SCHEMA_VERSION = 3;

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
  /** Papel atual (data/characters/roles.json). Papéis políticos/institucionais só com assento (`seatId`). */
  role: string;
  /** Assento de cargo formal ocupado (world.offices). */
  seatId: string | null;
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
  /** 0–100: credibilidade internacional. */
  intlCredibility: number;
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

/* --------------------------------------------------------------------- */
/* Cargos (SPEC §10)                                                      */
/* --------------------------------------------------------------------- */

export interface OfficeSeat {
  /** `${país}.${cargo}.${n}` */
  id: string;
  countryId: string;
  officeId: string;
  seat: number;
  holderId: string | null;
  /** Último titular (para herança e histórico). */
  lastHolderId: string | null;
  sinceTurn: number | null;
  vacantSinceTurn: number | null;
  /** Fim do mandato (null = sem prazo fixo). */
  termEndTurn: number | null;
  /** Mandatos consecutivos do titular atual. */
  consecutiveTerms: number;
  /** Interino/regente enquanto o assento não tem titular empossado. */
  actingId: string | null;
  /** Quando a interinidade termina (escolha do titular). */
  interimUntilTurn: number | null;
  /** Escolhido aguardando posse. */
  electId: string | null;
  inaugurationTurn: number | null;
  /** 0–100: desempenho no cargo (reconduções e reformas ministeriais). */
  performance: number;
}

/* --------------------------------------------------------------------- */
/* Jogador (SPEC §6–7)                                                    */
/* --------------------------------------------------------------------- */

export type Place = 'base' | 'capital';

export interface AgendaLogEntry { turn: number; actionId: AgendaActionId; blocks: number; delegated: boolean; outcome: string; summary: string }

export interface CardState {
  id: string;
  kind: CardKind;
  createdTurn: number;
  expiresTurn: number;
  fromId: string | null;
  /** Opções válidas; a primeira é a resposta padrão de quem ignora. */
  options: string[];
  data: Record<string, string | number>;
}

export interface StandingOrder {
  id: string;
  cardKind: CardKind;
  option: string;
  /** Só vale para cartões vindos destes papéis (vazio = todos). */
  fromRoles: string[];
  /** Só vale para gente do seu país. */
  sameCountryOnly: boolean;
}

export interface PlayerState {
  characterId: string;
  timeMode: TimeMode;
  autoPause: string[];
  location: { countryId: string; place: Place };
  agenda: {
    cycleStartTurn: number;
    cycleWeeks: number;
    blocksTotal: number;
    blocksUsed: number;
    delegatedUsed: number;
    log: AgendaLogEntry[];
  };
  chiefOfStaffId: string | null;
  standingOrders: StandingOrder[];
  nextOrderSeq: number;
  cards: CardState[];
  nextCardSeq: number;
  /** Candidaturas a cargos eletivos (resolvidas no próximo pleito). */
  candidacies: Array<{ officeId: string; sinceTurn: number }>;
  /** Pleitos por cargos de nomeação/seleção (valem até `untilTurn`). */
  bids: Array<{ officeId: string; untilTurn: number; strength: number }>;
  /** Traços ocultos de outros que o jogador já descobriu: personagem → traços. */
  revealed: Record<string, string[]>;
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
  /** Personagem do jogador. */
  playerId: string | null;
  /** Assentos de cargos formais do mundo inteiro, em ordem de criação. */
  offices: Record<string, OfficeSeat>;
  player: PlayerState | null;
}
