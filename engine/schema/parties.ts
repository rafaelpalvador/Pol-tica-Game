import { z } from 'zod';
import { CountryId, SlugId } from './common.ts';

const Axis = z.number().min(-1).max(1);
export const IdeologyInput = z.object({ economic: Axis, social: Axis, national: Axis }).strict();

export const LeaderSelection = z.enum(['primary', 'convention', 'members', 'leadership', 'politburo']);
export type LeaderSelection = z.infer<typeof LeaderSelection>;

export const FactionDef = z.object({ id: SlugId, name: z.string().min(1), weight: z.number().min(0).max(1) }).strict();

export const PartyDataDef = z.object({
  id: SlugId,
  name: z.string().min(1),
  short: z.string().min(1).max(12),
  ideology: IdeologyInput,
  /** Votação aproximada na última eleição (calibra o ponto de partida). */
  share: z.number().min(0).max(1),
  factions: z.array(FactionDef).optional(),
  /** Cordão sanitário: os demais não fazem coalizão com ele. */
  isolated: z.boolean().optional(),
}).strict();

export const PartiesFile = z.object({
  countryId: CountryId,
  note: z.string().optional(),
  leaderSelection: LeaderSelection,
  parties: z.array(PartyDataDef).min(1),
}).strict();

export const SubnationalRegion = z.object({
  id: SlugId,
  name: z.string().min(1),
  populationShare: z.number().positive().max(1),
  /** −1 (esquerda) … +1 (direita), relativo à média nacional. */
  lean: z.number().min(-1).max(1),
  electors: z.number().int().positive().optional(),
}).strict();

export const SubnationalFile = z.object({
  note: z.string().optional(),
  countries: z.record(CountryId, z.array(SubnationalRegion).min(1)),
}).strict();

const Range = z.tuple([z.number(), z.number()]);
const PrMethod = z.enum(['dhondt', 'sainte_lague']);

export const ElectionBalance = z.object({
  note: z.string().optional(),
  vote: z.object({
    ideologyWeight: z.number(), axisWeights: z.object({ economic: z.number(), social: z.number(), national: z.number() }).strict(),
    economyWeight: z.number(), imageWeight: z.number(), rejectionWeight: z.number(), machineWeight: z.number(), temperature: z.number().positive(),
    leanScale: z.number(), classEconomicShift: z.object({ low: z.number(), middle: z.number(), high: z.number() }).strict(),
    classShares: z.object({ low: z.number(), middle: z.number(), high: z.number() }).strict(),
    districtNoise: z.number().min(0), electionNoise: z.number().min(0), brandDrift: z.number().min(0), brandReversion: z.number().min(0),
    calibrationIterations: z.number().int().positive(), autocracyTilt: z.number(), theocraticFilterDistance: z.number().positive(),
  }).strict(),
  turnout: z.object({ base: z.number(), competitiveWeight: z.number(), closeRaceBonus: z.number(), min: z.number(), max: z.number() }).strict(),
  rules: z.object({
    threshold: z.record(z.string(), z.number().min(0).max(0.5)),
    method: z.record(z.string(), PrMethod),
    districtShare: z.record(z.string(), z.number().min(0).max(1)),
    maxDistricts: z.number().int().positive(),
    /** MMP com cadeiras excedentes (clássico) ou travado na cota (Alemanha 2023). */
    mmpOverhang: z.boolean(),
  }).strict(),
  polls: z.object({
    pollstersByLod: z.object({ A: z.number().int().min(0), B: z.number().int().min(0), C: z.number().int().min(0) }).strict(),
    sample: Range, houseEffect: z.number().min(0), everyWeeks: z.number().int().positive(), campaignEveryWeeks: z.number().int().positive(),
    keep: z.number().int().positive(), names: z.array(z.string()).min(1),
  }).strict(),
  campaign: z.object({
    weeks: z.number().int().positive(), debateWeeksBefore: z.array(z.number().int().positive()), debateEffect: z.number(),
    lateEventWeeks: z.number().int().positive(), lateEventChance: z.number().min(0).max(1), lateEventEffect: z.number(),
    actionEffect: z.number(), swingMargin: z.number(), withdrawBelowShare: z.number(), withdrawChance: z.number().min(0).max(1),
    allianceTransfer: z.number().min(0).max(1), allianceFavorWeight: z.number(), npcEffort: z.number(), momentumDecay: z.number().min(0).max(1),
  }).strict(),
  parties: z.object({
    countByFamily: z.record(z.string(), Range), countBySystem: z.record(z.string(), Range), noParties: z.array(SlugId),
    politicianMembership: z.number().min(0).max(1), civilMembership: z.number().min(0).max(1), membershipRoles: z.array(SlugId),
    switchChancePerYear: z.number().min(0).max(1), leaderReviewYears: z.number().positive(),
    outsiderLeaderMinShare: z.number().min(0).max(1),
    found: z.object({ notoriety: z.number(), wealthK: z.number(), blocks: z.number().int(), brand: z.number() }).strict(),
    join: z.object({ maxIdeologyDistance: z.number().positive() }).strict(),
    dominantShare: z.number().min(0).max(1),
    templates: z.array(z.object({ economic: Axis, social: Axis, national: Axis, names: z.array(z.string()).min(1) }).strict()).min(4),
    regionNames: z.array(z.string()).min(3),
  }).strict(),
}).strict();
export type ElectionBalance = z.infer<typeof ElectionBalance>;

/* Resolvidos (dados + geração). */
export interface ResolvedParty {
  /** id global: `${país}.${partido}` */
  id: string;
  localId: string;
  countryId: string;
  name: string;
  short: string;
  ideology: { economic: number; social: number; national: number };
  share: number;
  factions: Array<{ id: string; name: string; weight: number }>;
  isolated: boolean;
  generated: boolean;
}

export interface ResolvedRegion {
  id: string;
  name: string;
  populationShare: number;
  lean: number;
  electors: number | null;
}
