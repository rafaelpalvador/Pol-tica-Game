import { z } from 'zod';
import { SlugId, Unit } from './common.ts';
import { LOD } from './common.ts';
import { VoteTerm } from './characters.ts';

/** Direção ideológica de subir o nível de uma política (−1…+1 por eixo). */
const IdeoVec = z.object({ economic: z.number().min(-1).max(1), social: z.number().min(-1).max(1), national: z.number().min(-1).max(1) }).strict();

export const PolicyDef = z.object({
  id: SlugId,
  name: z.string().min(1),
  area: SlugId,
  unit: z.string().min(1),
  min: z.number(),
  max: z.number(),
  step: z.number().positive(),
  default: z.number(),
  ideology: IdeoVec,
  salience: Unit,
  /** Setor → +1 ganha / −1 perde quando o nível sobe (substitutos dos Grupos de Interesse até o M6). */
  sectors: z.record(SlugId, z.number().min(-1).max(1)),
  /** Mexer exige maioria qualificada (emenda constitucional). */
  constitutional: z.boolean(),
  /** + aumenta a fiscalização (ruim para quem tem rabo preso); − afrouxa. */
  oversight: z.number().min(-1).max(1),
}).strict().refine((p) => p.min < p.max && p.default >= p.min && p.default <= p.max, { message: 'min < max e default dentro da faixa' });
export type PolicyDef = z.infer<typeof PolicyDef>;

export const PolicyCatalog = z.object({
  note: z.string().optional(),
  areas: z.record(SlugId, z.object({ name: z.string().min(1), titles: z.array(z.string().min(1)).min(1) }).strict()),
  sectors: z.array(z.object({ id: SlugId, name: z.string().min(1), roles: z.array(SlugId) }).strict()).min(1),
  policies: z.array(PolicyDef).min(1),
}).strict();
export type PolicyCatalog = z.infer<typeof PolicyCatalog>;

/** Termos da fórmula de voto (mesmos ids de `voteWeights` dos traços). */
export const LEG_VOTE_TERMS = VoteTerm.options;
const Weights = z.object(Object.fromEntries(LEG_VOTE_TERMS.map((k) => [k, z.number().min(0)])) as Record<z.infer<typeof VoteTerm>, z.ZodNumber>).strict();
const ByLod = z.object({ A: z.number().min(0), B: z.number().min(0), C: z.number().min(0) }).strict();
const Range = z.tuple([z.number().min(0), z.number().min(0)]);

export const LegislatureBalance = z.object({
  note: z.string().optional(),
  weights: Weights,
  disciplineReference: z.number().positive(),
  /** Expoente da disciplina do país no peso do partido (>1 acentua UK × BRA). */
  disciplineExponent: z.number().positive(),
  noise: z.object({ sigma: z.number().min(0) }).strict(),
  policy: z.object({ initialGain: z.number().min(0), positionScale: z.number().positive(), initialNoise: z.number().min(0), shiftScale: z.number().positive() }).strict(),
  decision: z.object({
    tau: z.number().positive(), abstentionBand: z.number().min(0), absence: Unit,
    theta: z.object({ simple: z.number(), absolute: z.number(), qualified: z.number() }).strict(),
  }).strict(),
  loyalty: z.object({
    base: z.number(), opinion: z.number(), trust: z.number(), loyal: z.number(), treacherous: z.number(),
    punishmentBase: z.number(), punishmentDiscipline: z.number(),
  }).strict(),
  orientation: z.object({ freeVoteBand: z.number().min(0), governmentBillBonus: z.number(), oppositionPenalty: z.number() }).strict(),
  base: z.object({ partyVoterMix: Unit, electionProximityMax: z.number().min(1), proximityWindowWeeks: z.number().positive() }).strict(),
  exposure: z.object({ base: z.number(), notoriety: z.number() }).strict(),
  patronage: z.object({ halfLifeWeeks: z.number().positive(), coalitionBaseline: z.number().min(0), verba: z.number().min(0), cargo: z.number().min(0), max: z.number().positive() }).strict(),
  favor: z.object({ calledSaturation: z.number().positive() }).strict(),
  risk: z.object({ corruptible: z.number(), honest: z.number(), base: z.number() }).strict(),
  bills: z.object({
    governmentPerYear: ByLod, memberPerYear: ByLod, maxActive: ByLod,
    clauses: Range, stepsPerClause: Range, committeeWeeks: Range, floorDelayWeeks: Range, upperWeeks: Range,
    sanctionWeeks: z.number().int().min(1), overrideWeeks: z.number().int().min(1), urgencyFactor: Unit, postponeWeeks: z.number().int().min(1),
    jabutiChance: Unit, dehydrateChance: Unit, constitutionalDraftWeight: Unit, shelveChance: Unit, staleWeeks: z.number().int().positive(), lawHistory: z.number().int().positive(),
  }).strict(),
  npcNegotiation: z.object({ verbaPerYear: ByLod, swingBand: z.number().min(0), targetsPerVote: z.number().int().min(0) }).strict(),
  publicReaction: z.object({ popularity: z.number(), brand: z.number() }).strict(),
  projection: z.object({ baseUncertainty: z.number().min(0), informationWeight: z.number().min(0), leaderLieChance: Unit }).strict(),
}).strict();
export type LegislatureBalance = z.infer<typeof LegislatureBalance>;
void LOD;

/** Rito legislativo do regime (SPEC §13.1). */
export const LegislativeProcedure = z.object({
  /** Papel da câmara alta, quando o país tem uma: decide (full), só revisa/atrasa (revising) ou não vota. */
  upperRole: z.enum(['full', 'revising', 'none']),
  /** Veto do chefe do Executivo: nenhum, total ou parcial (por cláusula). */
  veto: z.enum(['none', 'package', 'partial']),
  /** Fração do total de cadeiras para derrubar o veto; null = veto definitivo. */
  overrideMajority: z.number().min(0.5).max(1).nullable(),
  /** Fração do total para emenda constitucional. */
  qualifiedMajority: z.number().min(0.5).max(1),
  /** Há fase de comissão com relator. */
  committee: z.boolean(),
}).strict();
export type LegislativeProcedure = z.infer<typeof LegislativeProcedure>;
