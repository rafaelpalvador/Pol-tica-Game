import { z } from 'zod';
import { AccessMode, Checks, CountryId, ElectoralSystem, HeirRule, LOD, SlugId, Unit, ViceSpec } from './common.ts';

/** Linha da tabela mundial (todo país existe aqui; LOD C por padrão). */
export const WorldTableRow = z.object({
  id: CountryId,
  name: z.string().min(1),
  region: SlugId,
  populationM: z.number().positive(),
  gdpUsdBn: z.number().positive(),
  regime: SlugId,
  lod: LOD,
  unMember: z.boolean().optional(),
}).strict();
export type WorldTableRow = z.infer<typeof WorldTableRow>;

export const WorldTableFile = z.object({ note: z.string().optional(), countries: z.array(WorldTableRow).min(1) }).strict();

const OfficeOverride = z.object({
  title: z.string(),
  selection: AccessMode,
  termYears: z.number().positive().nullable(),
}).strict();

const ChamberOverride = z.object({
  name: z.string().optional(),
  seats: z.number().int().positive().optional(),
  electoral: ElectoralSystem.optional(),
  termYears: z.number().positive().nullable().optional(),
  fixedTerm: z.boolean().optional(),
  staggerYears: z.number().positive().optional(),
}).strict();

const CycleOverride = z.object({
  last: z.number().int(),
  month: z.number().int().min(1).max(12),
  staggerYears: z.number().positive().optional(),
}).strict();

export const EconomyInput = z.object({
  gdpUsdBn: z.number().positive(),
  debtToGdp: z.number().min(0).max(5),
  inflation: z.number().min(-0.05).max(50),
  inflationTarget: z.number().min(0).max(0.5),
  policyRate: z.number().min(0).max(2),
  unemployment: z.number().min(0).max(0.6),
  gini: z.number().min(0.15).max(0.75),
  potentialGrowth: z.number().min(-0.05).max(0.12),
  primaryBalance: z.number().min(-0.2).max(0.2),
  popGrowth: z.number().min(-0.05).max(0.06),
}).strict();
export type EconomyInput = z.infer<typeof EconomyInput>;

/** Arquivo de país aprofundado (LOD A). Sobrescreve a linha da tabela mundial. */
export const DeepCountry = z.object({
  id: CountryId,
  name: z.string(),
  lod: z.literal('A'),
  capital: z.string(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  regime: SlugId,
  populationM: z.number().positive(),
  federal: z.boolean(),
  headOfState: OfficeOverride.optional(),
  headOfGovernment: z.union([
    z.object({ sameAsHeadOfState: z.literal(true) }).strict(),
    OfficeOverride.extend({ sameAsHeadOfState: z.literal(false) }).strict(),
  ]).optional(),
  viceHeadOfState: ViceSpec.nullable().optional(),
  heirRule: HeirRule.optional(),
  executiveElectoral: ElectoralSystem.optional(),
  reelectionLimit: z.number().int().min(0).nullable().optional(),
  confidence: z.enum(['none', 'simple', 'constructive']).optional(),
  legislature: z.object({ lower: ChamberOverride, upper: ChamberOverride.optional() }).strict(),
  checks: Checks,
  norms: z.array(SlugId).optional(),
  structuralTraits: z.array(SlugId),
  economy: EconomyInput,
  calendar: z.object({
    executive: CycleOverride.optional(),
    headOfState: CycleOverride.optional(),
    lower: CycleOverride.optional(),
    upper: CycleOverride.optional(),
    selectorate: CycleOverride.optional(),
  }).strict(),
}).strict();
export type DeepCountry = z.infer<typeof DeepCountry>;

/* ------------------------------------------------------------------ */
/* País resolvido: todos os campos preenchidos (dados + geração).       */
/* ------------------------------------------------------------------ */

export type ElectionCycleId = 'executive' | 'headOfState' | 'lower' | 'upper' | 'selectorate';

export interface ElectionCycleDef {
  id: ElectionCycleId;
  system: ElectoralSystem;
  /** Duração do mandato em anos. */
  termYears: number;
  /** Intervalo entre eleições (≠ mandato em câmaras renovadas por partes). */
  intervalYears: number;
  lastYear: number;
  month: number;
  /** Mandato fixo? (parlamentos sem mandato fixo podem ter eleição antecipada). */
  fixedTerm: boolean;
}

export interface ResolvedOffice { title: string; selection: z.infer<typeof AccessMode>; termYears: number | null }

export interface ResolvedChamber {
  name: string;
  seats: number;
  electoral: z.infer<typeof ElectoralSystem>;
  termYears: number | null;
  fixedTerm: boolean;
}

export interface CountryDef {
  id: string;
  name: string;
  region: string;
  lod: z.infer<typeof LOD>;
  unMember: boolean;
  regime: string;
  capital: string | null;
  currency: string | null;
  federal: boolean;
  populationM: number;
  headOfState: ResolvedOffice;
  /** null quando o chefe de Estado também chefia o governo. */
  headOfGovernment: ResolvedOffice | null;
  viceHeadOfState: ViceSpec | null;
  heirRule: HeirRule | null;
  officeOverrides: Record<string, { recruitFrom?: string[] }>;
  executiveElectoral: z.infer<typeof ElectoralSystem>;
  reelectionLimit: number | null;
  confidence: 'none' | 'simple' | 'constructive';
  legislature: { lower: ResolvedChamber; upper: ResolvedChamber | null };
  checks: Checks;
  norms: string[];
  structuralTraits: string[];
  economy: EconomyInput;
  elections: ElectionCycleDef[];
  /** Campos preenchidos por geração estruturada (para depuração e para a UI dizer "estimado"). */
  generated: string[];
}

export { Unit };
