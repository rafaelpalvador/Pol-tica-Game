/**
 * Esquemas do M6: Pops, Grupos de Interesse, orçamento/ministérios e o
 * balanceamento da macroeconomia completa (SPEC §14.1, §15).
 */
import { z } from 'zod';
import { SlugId } from './common.ts';
import { IdeologyInput as Ideology } from './parties.ts';

const Anchored = z.object({ poor: z.number().min(0), rich: z.number().min(0) }).strict();
const Bounds = z.tuple([z.number(), z.number()]).refine(([a, b]) => a < b, 'limite inferior deve ser menor que o superior');
const Pos = z.number().positive();
const Num = z.number().finite();

export const PopClassDef = z.object({
  id: SlugId, name: z.string().min(1), income: Pos, share: Anchored, ideology: Ideology,
  /** Quanto a inflação corrói a renda (pobres sentem mais). */
  inflationExposure: z.number().min(0),
  /** Para onde vai a participação quando o Gini sobe (soma zero entre classes). */
  giniSensitivity: Num,
}).strict();
export type PopClassDef = z.infer<typeof PopClassDef>;

export const PopSectorDef = z.object({
  id: SlugId, name: z.string().min(1), share: Anchored, ideology: Ideology,
  classAffinity: z.record(SlugId, z.number().min(0)),
  unemploymentExposure: z.number().min(0),
}).strict();
export type PopSectorDef = z.infer<typeof PopSectorDef>;

export const PopsFile = z.object({
  note: z.string().optional(),
  anchors: z.object({ poorGdpPcK: Pos, richGdpPcK: Pos }).strict(),
  classes: z.array(PopClassDef).min(2),
  sectors: z.array(PopSectorDef).min(1),
  /** Política → (classe ou setor) → peso em [−1, 1] na satisfação. */
  policyStakes: z.record(SlugId, z.record(SlugId, z.number().min(-1).max(1))),
}).strict();
export type PopsFile = z.infer<typeof PopsFile>;

export const MACRO_PREFS = ['inflation', 'growth', 'unemployment', 'debt', 'riskPremium'] as const;

export const GroupCrisisEffect = z.object({
  /** Caminho numérico no estado do país (como `EffectSpec`). */
  path: z.string().regex(/^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/),
  op: z.enum(['add', 'mul', 'set']),
  value: Num,
  delayWeeks: z.number().int().min(0),
}).strict();

export const InterestGroupDef = z.object({
  id: SlugId,
  name: z.string().min(1),
  /** Papéis de carreira ligados ao grupo (dependência dos parlamentares, M5). */
  roles: z.array(SlugId),
  influence: z.object({ democracy: z.number().min(0).max(100), hybrid: z.number().min(0).max(100), autocracy: z.number().min(0).max(100) }).strict(),
  /** Classe/setor de Pop → pontos de influência por unidade de participação na população. */
  pops: z.record(SlugId, z.number().min(0)),
  ideology: Ideology,
  macro: z.object(Object.fromEntries(MACRO_PREFS.map((k) => [k, Num])) as Record<(typeof MACRO_PREFS)[number], typeof Num>).strict(),
  redLines: z.array(z.object({ policyId: SlugId, op: z.enum(['above', 'below']), value: Num, name: z.string().min(1) }).strict()),
  crisis: z.object({ type: SlugId, name: z.string().min(1), popularity: Num, effects: z.array(GroupCrisisEffect) }).strict(),
}).strict();
export type InterestGroupDef = z.infer<typeof InterestGroupDef>;
export const InterestGroupsFile = z.object({ note: z.string().optional(), groups: z.array(InterestGroupDef).min(1) }).strict();

export const BudgetFunctionDef = z.object({
  id: SlugId, name: z.string().min(1), policyId: SlugId.nullable(), rigidity: z.number().min(0).max(1), ministry: SlugId,
}).strict();
export type BudgetFunctionDef = z.infer<typeof BudgetFunctionDef>;
export const RevenueDef = z.object({
  id: SlugId, name: z.string().min(1), policyId: SlugId, reference: Pos, weight: z.number().min(0), elasticity: z.number().min(0).max(0.9),
}).strict();
export type RevenueDef = z.infer<typeof RevenueDef>;
export const MinistryDef = z.object({ id: SlugId, name: z.string().min(1), groups: z.array(SlugId) }).strict();
export type MinistryDef = z.infer<typeof MinistryDef>;

export const BudgetFile = z.object({
  note: z.string().optional(),
  revenueShare: Anchored,
  pensionShare: Anchored,
  payrollShareOfRevenue: z.number().min(0).max(0.6),
  otherMinShare: z.number().min(0),
  functions: z.array(BudgetFunctionDef).min(1),
  revenues: z.array(RevenueDef).min(1),
  /** Pastas na ordem dos assentos de ministro (o assento i chefia a pasta i). */
  ministries: z.array(MinistryDef).min(1),
}).strict();
export type BudgetFile = z.infer<typeof BudgetFile>;

const obj = <T extends Record<string, z.ZodTypeAny>>(s: T) => z.object(s).strict();

export const EconomyBalance = obj({
  note: z.string().optional(),
  growth: obj({ halfLifeWeeks: Pos, shockAnnualSd: z.number().min(0), gapPullPerYear: z.number().min(0) }),
  potential: obj({ longRun: Num, driftHalfLifeYears: Pos, education: Num, infrastructure: Num, institutions: Num, risk: Num, max: Pos }),
  demand: obj({ fiscal: Num, rate: Num, fx: Num, confidence: Num, max: Pos }),
  inflation: obj({ halfLifeWeeksMin: Pos, halfLifeWeeksMaxExtra: z.number().min(0), shockAnnualSd: z.number().min(0), phillips: Num, passThrough: Num, anchorHalfLifeWeeks: Pos, consumptionTax: Num }),
  monetary: obj({ neutralRealRate: Num, taylorInflation: z.number().min(0), taylorGap: z.number().min(0), smoothingHalfLifeWeeks: Pos, capturedRealRate: Num, riskToNeutral: z.number().min(0) }),
  risk: obj({ halfLifeWeeks: Pos, debt: Num, debtScale: Pos, inflation: Num, inflationThreshold: Num, deficit: Num, institutions: Num, max: Pos }),
  fx: obj({ halfLifeWeeks: Pos, risk: Num, rate: Num, inflationDiff: Num, maxLog: Pos }),
  trade: obj({ halfLifeWeeks: Pos, fx: Num, gap: Num, tariff: Num, reservesHalfLifeWeeks: Pos }),
  labor: obj({ unemploymentHalfLifeWeeks: Pos, okun: z.number().min(0), flexibility: Num, minimumWage: Num }),
  fiscal: obj({
    implicitRateHalfLifeWeeks: Pos, cyclicalRevenue: Num, executionMin: z.number().min(0.3).max(1), executionHalfLifeWeeks: Pos,
    bohn: z.number().min(0), riskResponse: z.number().min(0), executionGain: z.number().min(0), payrollReversionYears: Pos,
    pensionAgingPerYear: Num, pensionAgeEffect: Num, maxAnnualCut: z.number().min(0).max(1), budgetWeek: z.number().int().min(0).max(51),
    budgetSteps: z.number().int().min(1), deficitTolerance: z.number().min(0),
    baselineDriftYears: Pos, impulseHalfLifeWeeks: Pos, stanceStep: z.number().min(0),
    maxAnnualAdjustment: Pos, minGainPerStep: Pos, maxStepsPerClause: z.number().int().min(1), maxDesiredPrimary: Num, maxStabilizing: Num, stressDebt: Pos, stressExecution: z.number().min(0).max(0.5),
  }),
  social: obj({ giniHalfLifeYears: Pos, transfers: Num, minimumWage: Num, unemployment: Num, taxProgressivity: Num, povertyGini: Num, povertyIncome: Num }),
  demography: obj({ popGrowthDriftHalfLifeYears: Pos, popGrowthLongRun: Num }),
  pops: obj({ satisfactionHalfLifeWeeks: Pos, policy: Num, income: Num, inflation: Num, unemployment: Num, ideology: Num, radicalizationThreshold: z.number().min(0).max(1), radicalizationHalfLifeWeeks: Pos, classMinShare: z.number().min(0) }),
  groups: obj({
    loyaltyHalfLifeWeeks: Pos, influenceHalfLifeWeeks: Pos, policy: Num, macro: Num, ideology: Num, redLinePenalty: z.number().min(0),
    crisisInfluence: z.number().min(0).max(100), crisisLoyalty: z.number().min(-100).max(100), crisisCooldownWeeks: z.number().int().min(1),
    demandGap: z.number().min(0), groupInfluenceOnVote: Pos,
  }),
  cabinet: obj({ cardsPerYear: z.number().min(0), supplement: z.number().min(0), grantOpinion: Num, refuseOpinion: Num, proposalLeadWeeks: z.number().int().min(1) }),
  bounds: obj({ growth: Bounds, inflation: Bounds, policyRate: Bounds, unemployment: Bounds, debtToGdp: Bounds, riskPremium: Bounds, exchangeRate: Bounds }),
});
export type EconomyBalance = z.infer<typeof EconomyBalance>;
