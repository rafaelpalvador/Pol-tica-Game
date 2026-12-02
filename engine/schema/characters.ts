import { z } from 'zod';
import { CountryId, SlugId, Track } from './common.ts';

export const ATTRIBUTE_IDS = ['oratory', 'articulation', 'management', 'emotionalIntelligence', 'coldness', 'intellect', 'charisma'] as const;
export const AttributeId = z.enum(ATTRIBUTE_IDS);
export type AttributeId = z.infer<typeof AttributeId>;
export type Attributes = Record<AttributeId, number>;

/** Termos da fórmula de voto (SPEC §13.2) que traços podem modificar. */
export const VoteTerm = z.enum(['ideo', 'base', 'party', 'group', 'favor', 'gov', 'media', 'risk']);

export const IDEOLOGY_AXES = ['economic', 'social', 'national'] as const;
export const IdeologyAxis = z.enum(IDEOLOGY_AXES);
export type Ideology = Record<(typeof IDEOLOGY_AXES)[number], number>;

/** Ações de NPC conhecidas pelo motor (engine/npc). Traços só podem ponderar estas. */
export const NPC_ACTION_IDS = ['rest', 'work', 'network', 'do_favor', 'call_favor', 'pay_favor', 'retire', 'marry'] as const;

export const TraitDef = z.object({
  id: SlugId,
  name: z.string(),
  description: z.string(),
  opposite: SlugId.nullable(),
  /** Probabilidade de o traço nascer oculto (só se descobre por convivência, inteligência ou escândalo). */
  hiddenChance: z.number().min(0).max(1),
  voteWeights: z.record(VoteTerm, z.number().positive()),
  actionWeights: z.record(SlugId, z.number().min(0)),
  attributeBonus: z.record(AttributeId, z.number()).optional(),
  ideologyShift: z.record(IdeologyAxis, z.number()).optional(),
  noiseMultiplier: z.number().positive().optional(),
  grudgeMultiplier: z.number().positive().optional(),
  stressMultiplier: z.number().positive().optional(),
}).strict();
export type TraitDef = z.infer<typeof TraitDef>;
export const TraitsFile = z.object({ traits: z.array(TraitDef).min(1) }).strict();

export const AmbitionsFile = z.object({ ambitions: z.array(z.object({ id: SlugId, name: z.string() }).strict()) }).strict();

export const RoleDef = z.object({
  id: SlugId,
  name: z.string(),
  kind: z.enum(['political', 'institutional', 'civil', 'private']),
  tier: z.number().int().min(0).max(3),
  ageRange: z.tuple([z.number().int().min(0), z.number().int().max(120)]),
  /** Renda anual em múltiplos do PIB per capita do país. */
  income: z.number().min(0),
  /** Estresse semanal de base do papel (0–100). */
  stress: z.number().min(0).max(100),
  notoriety: z.number().min(0).max(100),
  /** Papéis de onde nascem novos talentos (SPEC §27). */
  nursery: z.boolean().optional(),
  attributeBonus: z.record(AttributeId, z.number()),
  /** De quais papéis sai quem ocupa uma vaga deste (pool de sucessão/nomeação; o regime pode sobrescrever). */
  recruitFrom: z.array(SlugId).optional(),
  /** Hierarquia para sucessão: só se recruta de posto inferior (ou de igual com excedente). */
  rank: z.number().int().min(0),
  /** Trilha de carreira (SPEC §10). */
  track: Track,
}).strict();
export type RoleDef = z.infer<typeof RoleDef>;
export const RolesFile = z.object({ roles: z.array(RoleDef).min(1) }).strict();

export const NameCulture = z.object({
  id: SlugId,
  female: z.array(z.string().min(1)).min(5),
  male: z.array(z.string().min(1)).min(5),
  family: z.array(z.string().min(1)).min(5),
  /** Sobrenome antes do prenome (China, Japão, Coreia). */
  familyFirst: z.boolean().optional(),
}).strict();
export type NameCulture = z.infer<typeof NameCulture>;

export const CultureMapFile = z.object({
  regionDefaults: z.record(SlugId, SlugId),
  countries: z.record(CountryId, SlugId),
}).strict();

const LodCounts = z.record(SlugId, z.number().int().min(0));

export const CharacterBalance = z.object({
  note: z.string().optional(),
  castByLod: z.object({ A: LodCounts, B: LodCounts, C: LodCounts }).strict(),
  familyGenerationLods: z.array(z.enum(['A', 'B', 'C'])),
  /** Papéis que ganham família completa mesmo fora dos LODs acima. */
  familyGenerationRoles: z.array(SlugId),
  femaleShareByRoleKind: z.object({ political: z.number(), institutional: z.number(), civil: z.number(), private: z.number() }).strict(),
  marriageChance: z.number().min(0).max(1),
  childrenMax: z.number().int().min(0).max(10),
  mortality: z.object({
    gompertzA: z.number().positive(), gompertzB: z.number().positive(),
    lowHealthMultiplier: z.number().min(1), lowIncomeMultiplier: z.number().min(1), lowIncomeGdpPerCapitaK: z.number().positive(),
  }).strict(),
  health: z.object({
    agingStartAge: z.number(), agingPerYear: z.number().min(0), recoveryHalfLifeWeeks: z.number().positive(),
    illnessAnnualChanceAt60: z.number().min(0).max(1), illnessSeverity: z.tuple([z.number(), z.number()]),
    stressDamageThreshold: z.number(), stressDamagePerWeek: z.number().min(0),
  }).strict(),
  stress: z.object({ restRelief: z.number(), decayHalfLifeWeeks: z.number().positive(), breakdownThreshold: z.number() }).strict(),
  retirement: z.object({ minAge: z.number(), baseAnnualChance: z.number().min(0).max(1), perYearOver: z.number().min(0) }).strict(),
  nursery: z.object({
    refillHalfLifeWeeks: z.number().positive(),
    spawnAgeRange: z.tuple([z.number().int(), z.number().int()]),
    roleWeights: z.record(SlugId, z.number().min(0)),
  }).strict(),
  zeitgeist: z.object({ halfLifeWeeks: z.number().positive(), inflationThreshold: z.number(), unemploymentThreshold: z.number(), spread: z.number().positive() }).strict(),
  succession: z.object({ minAge: z.number() }).strict(),
  relations: z.object({ maxPerCharacter: z.number().int().positive(), opinionHalfLifeWeeks: z.number().positive(), grudgeHalfLifeWeeks: z.number().positive() }).strict(),
  decisionIntervalByLod: z.object({ A: z.number().int().positive(), B: z.number().int().positive(), C: z.number().int().positive() }).strict(),
  idleScore: z.number().min(0),
  topK: z.number().int().positive(),
  graveyardAfterWeeks: z.number().int().min(0),
  comingOfAge: z.object({ age: z.number().int(), talentChanceIfNotableParent: z.number().min(0).max(1) }).strict(),
  favorPruneAfterWeeks: z.number().int().min(0),
  fertility: z.object({ annualChanceMarried: z.number().min(0).max(1), minAge: z.number(), maxAge: z.number(), maxChildren: z.number().int() }).strict(),
  /** Peso-base da ação de casar (NPCs solteiros em países com família completa). */
  marriageWeight: z.number().min(0),
  wealthDecayAnnual: z.number().min(0).max(1),
}).strict();
export type CharacterBalance = z.infer<typeof CharacterBalance>;

export const FAVOR_WEIGHTS = ['small', 'medium', 'large', 'life'] as const;
export const FavorWeight = z.enum(FAVOR_WEIGHTS);
export type FavorWeight = z.infer<typeof FavorWeight>;

export const FavorBalance = z.object({
  note: z.string().optional(),
  weights: z.object(Object.fromEntries(FAVOR_WEIGHTS.map((w) => [w, z.object({ value: z.number().positive(), halfLifeWeeks: z.number().positive() }).strict()])) as Record<FavorWeight, z.ZodObject<{ value: z.ZodNumber; halfLifeWeeks: z.ZodNumber }>>).strict(),
  expireFraction: z.number().min(0).max(1),
  refusalGrudge: z.number().min(0),
  refusalReputation: z.number().min(0),
  transferGrudge: z.number().min(0),
  payOpinionBonus: z.number().min(0),
  createOpinionBonus: z.number().min(0),
  politicalCapital: z.object({ favorWeight: z.number(), popularityWeight: z.number(), tierWeight: z.number(), notorietyWeight: z.number() }).strict(),
}).strict();
export type FavorBalance = z.infer<typeof FavorBalance>;

/**
 * Elenco roteirizado (pacotes em /data/cast/<pacote>). Pessoas reais entram
 * SÓ com dados públicos; traços ocultos são sorteados por partida (SPEC §27).
 */
export const CastEntry = z.object({
  key: SlugId,
  countryId: CountryId,
  role: SlugId,
  sex: z.enum(['f', 'm']),
  birthYear: z.number().int(),
  names: z.object({
    inspired: z.object({ given: z.string(), family: z.string() }).strict(),
    real: z.object({ given: z.string(), family: z.string() }).strict().optional(),
  }).strict(),
  ideology: z.object({ economic: z.number().min(-1).max(1), social: z.number().min(-1).max(1), national: z.number().min(-1).max(1) }).strict().optional(),
  /** Só traços PÚBLICOS e notórios (ex.: carismático). Nunca traços ocultos. */
  publicTraits: z.array(SlugId).optional(),
}).strict();
export type CastEntry = z.infer<typeof CastEntry>;
export const CastFile = z.object({ pack: SlugId, description: z.string(), entries: z.array(CastEntry) }).strict();
