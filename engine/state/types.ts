import type { Checks, LOD } from '../schema/common.ts';
import type { Attributes, FavorWeight, Ideology } from '../schema/characters.ts';
import type { ElectionCycleId } from '../schema/country.ts';
import type { ElectoralSystem } from '../schema/common.ts';
import type { AgendaActionId, CardKind, TimeMode } from '../schema/player.ts';
import type { Command } from '../sim/commands.ts';
import type { ScheduledEffect } from '../sim/effects.ts';

export const STATE_SCHEMA_VERSION = 6;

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
  // --- M6: macro completa ---
  /** Crescimento potencial de longo prazo do país (para onde o potencial converge). */
  potentialLongRun: number;
  /** Hiato do produto (fração do PIB potencial; + = economia aquecida). */
  outputGap: number;
  /** Expectativa de inflação (âncora: meta × credibilidade + inércia). */
  expectedInflation: number;
  /** Prêmio de risco soberano (a.a.) e o do início (referência). */
  riskPremium: number;
  baseRiskPremium: number;
  /** Câmbio real (índice; 1 = início; > 1 = moeda mais fraca) e depreciação anualizada recente. */
  exchangeRate: number;
  depreciation: number;
  /** Saldo comercial (% do PIB), o de referência e reservas (meses de importação). */
  tradeBalance: number;
  baseTradeBalance: number;
  reservesMonths: number;
  /** Salário real (índice; 1 = início). */
  realWageIndex: number;
  /** Fração da população na extrema pobreza. */
  poverty: number;
  /** Média móvel do primário estrutural (referência do impulso fiscal). */
  primaryTrend: number;
  /** Receita, despesa primária executada e juros (% do PIB, anualizados). */
  revenue: number;
  primarySpending: number;
  interestBill: number;
}

/** Contas públicas (SPEC §14.1). Níveis em fração do PIB. */
export interface BudgetState {
  payroll: number;
  payrollBase: number;
  pensionBase: number;
  /** Fator de envelhecimento (cresce devagar, satura). */
  pensionAging: number;
  pensionAgeRef: number;
  other: number;
  /** Base de cada tributo (receita na alíquota de referência). */
  taxBase: Record<string, number>;
  /** Níveis das políticas no início da partida (referência dos efeitos estruturais). */
  reference: Record<string, number>;
  /** Alíquota do imposto sobre consumo na semana anterior (choque de preços). */
  lastConsumptionTax: number;
  /** Fração executada da despesa discricionária (contingenciamento). */
  execution: number;
  /** Reforços temporários por função (cartões do gabinete), decaem em um ano. */
  supplements: Record<string, number>;
  /** Última lei orçamentária (ano) e o desfecho. */
  lastBudgetYear: number;
  lastBudgetBillId: string | null;
}

export interface PopState {
  id: string;
  cls: string;
  /** null em países C (só classes). */
  sector: string | null;
  share: number;
  /** Renda relativa à média do país. */
  income: number;
  ideology: Ideology;
  /** 0–1. */
  satisfaction: number;
  /** 0–1: disposição para protesto e voto antissistema. */
  radicalization: number;
}

export interface GroupState {
  /** 0–100. */
  influence: number;
  /** −100 a +100 (lealdade ao governo). */
  loyalty: number;
  /** Política que o grupo mais quer mudar e em que direção. */
  demand: { policyId: string; direction: 1 | -1 } | null;
  /** Linha vermelha cruzada agora (nome), se houver. */
  redLine: string | null;
  cooldownUntil: number;
  lastCrisisTurn: number | null;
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
  /** Ideologia média do eleitorado (deriva devagar em direção ao espírito do tempo). */
  electorate: Ideology;
  /** Partidos ativos, em ordem de fundação. */
  partyIds: string[];
  chambers: { lower: ChamberState | null; upper: ChamberState | null };
  /** Partidos no governo (coalizão) e se ela tem maioria na câmara baixa. */
  government: { partyIds: string[]; majority: boolean };
  polls: PollEntry[];
  results: ElectionRecord[];
  campaigns: CampaignState[];
  /** Nível vigente de cada política do catálogo (SPEC §13.1). */
  policies: Record<string, number>;
  /** Projetos em tramitação. */
  bills: BillState[];
  /** Projetos encerrados (leis e derrotas), mais recentes no fim. */
  legislativeRecord: BillSummary[];
  /** Patronagem recebida do governo (cargos, verbas) por parlamentar; decai com meia-vida. */
  patronage: Record<string, { value: number; turn: number }>;
  /** Verba que o Executivo ainda pode liberar a parlamentares (unidades de patronagem). */
  verbaPool: number;
  // --- M6 ---
  budget: BudgetState;
  pops: PopState[];
  groups: Record<string, GroupState>;
  /** Aprovação do governo (0–1): média da satisfação dos Pops. */
  approval: number;
}

/* --------------------------------------------------------------------- */
/* Legislativo (SPEC §13)                                                  */
/* --------------------------------------------------------------------- */

export type BillStage = 'committee' | 'floor_lower' | 'floor_upper' | 'lower_review' | 'sanction' | 'override';
export type BillOutcome = 'enacted' | 'rejected' | 'vetoed' | 'withdrawn' | 'archived';
export type VoteChoice = 'yes' | 'no' | 'abstain' | 'absent';
export type VoteKind = 'simple' | 'absolute' | 'qualified' | 'override';

export interface BillClause {
  policyId: string;
  /** Mudança do nível (em unidades da política, múltiplo do passo). */
  delta: number;
  /** Jabuti: cláusula fora do tema que beneficia este setor. */
  jabuti: string | null;
  addedById: string | null;
}

export interface VoteTally { yes: number; no: number; abstain: number; absent: number }

export interface VoteRecord extends VoteTally {
  turn: number;
  chamber: 'lower' | 'upper';
  kind: VoteKind;
  total: number;
  passed: boolean;
  byParty: Record<string, VoteTally>;
  /** Votos nominais dos parlamentares individuais (os representativos falam pela bancada). */
  roll: Record<string, VoteChoice>;
  /** Orientação de cada partido (−1 contra, 0 liberado, +1 a favor). */
  orientations: Record<string, number>;
}

export interface FavorCall { favorId: string; debtorId: string; creditorId: string; direction: 1 | -1 }

export interface BillState {
  id: string;
  countryId: string;
  title: string;
  area: string;
  sponsorId: string | null;
  sponsorPartyId: string | null;
  /** Projeto do Executivo (o governo orienta a base a favor). */
  government: boolean;
  clauses: BillClause[];
  stage: BillStage;
  /** Quando a etapa atual se resolve. */
  stageUntilTurn: number;
  introducedTurn: number;
  rapporteurId: string | null;
  urgency: boolean;
  votes: VoteRecord[];
  /** Orientação fixada por líderes humanos (jogador): partido → −1/0/+1. */
  fixedOrientations: Record<string, number>;
  favorCalls: FavorCall[];
  /** Pressão de mídia/base dirigida a um parlamentar (multiplica a exposição). */
  pressure: Record<string, number>;
  /** Cláusulas vetadas (índices), à espera da derrubada. */
  vetoedClauses: number[];
  /** O jogador mexeu neste projeto (propôs, emendou, negociou, votou): seus desfechos pausam o jogo. */
  playerInvolved: boolean;
}

export interface BillSummary {
  id: string;
  title: string;
  area: string;
  government: boolean;
  sponsorId: string | null;
  sponsorPartyId: string | null;
  introducedTurn: number;
  endedTurn: number;
  outcome: BillOutcome;
  /** Cláusulas que viraram lei (vazio se não passou). */
  enacted: BillClause[];
  clauses: BillClause[];
  votes: VoteRecord[];
}

/* --------------------------------------------------------------------- */
/* Partidos e eleições (SPEC §12)                                          */
/* --------------------------------------------------------------------- */

export interface PartyState {
  id: string;
  countryId: string;
  name: string;
  short: string;
  ideology: Ideology;
  /** Identificação partidária (intercepto de utilidade, calibrado na criação). */
  brand: number;
  /** Para onde a marca volta sem eventos. */
  brandBase: number;
  leaderId: string | null;
  leaderSinceTurn: number;
  factions: Array<{ id: string; name: string; weight: number }>;
  /** Cordão sanitário (ninguém governa com ele). */
  isolated: boolean;
  /** Caixa em US$ mil. */
  funds: number;
  foundedTurn: number;
  founderId: string | null;
  dissolvedTurn: number | null;
  /** Última votação nacional (fração). */
  lastShare: number;
}

export interface ChamberState { total: number; seats: Record<string, number>; electedTurn: number }

export interface PollEntry {
  turn: number;
  pollster: string;
  sample: number;
  /** Margem de erro (95%), em fração. */
  margin: number;
  kind: 'party' | 'executive';
  /** partido (ou personagem, em `executive`) → intenção. */
  shares: Record<string, number>;
}

export interface ElectionRecord {
  turn: number;
  cycle: string;
  system: string;
  turnout: number;
  /** Votação nacional (fração) por partido ou candidato. */
  shares: Record<string, number>;
  /** Cadeiras por partido (câmaras). */
  seats: Record<string, number> | null;
  /** Vencedor (executivo) e partido dele. */
  winnerId: string | null;
  winnerPartyId: string | null;
  rounds: number;
}

export interface CampaignState {
  cycle: string;
  electionTurn: number;
  startTurn: number;
  /** partido → candidato ao Executivo (só em ciclos com Executivo popular). */
  nominees: Record<string, string>;
  /** Embalo de campanha por partido (soma-se à marca até a eleição). */
  momentum: Record<string, number>;
  /** partido que retirou candidatura/apoia → partido apoiado. */
  alliances: Record<string, string>;
  debatesHeld: number;
  lateEventDone: boolean;
  /** Postura escolhida pelo jogador para o próximo debate. */
  playerDebateStance: string | null;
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
  /** Partido (id global `${país}.${partido}`) ou null. */
  partyId: string | null;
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
  /** Voto escolhido pelo jogador parlamentar em cada projeto (ausente = segue a orientação). */
  billVotes: Record<string, 'follow' | 'yes' | 'no' | 'abstain'>;
  /** Decisão do jogador chefe do Executivo na sanção. */
  billSanctions: Record<string, 'sign' | 'veto' | 'veto_partial'>;
  /** Orientação do jogador-chefe de governo para a próxima lei orçamentária. */
  budgetStance: 'austere' | 'balanced' | 'expansionary';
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
  /** Partidos do mundo inteiro (inclusive extintos), em ordem de fundação. */
  parties: Record<string, PartyState>;
  nextPartySeq: number;
  nextBillSeq: number;
}
