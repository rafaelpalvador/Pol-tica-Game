import { z } from 'zod';
import { LegislativeProcedure } from './legislature.ts';
import { AccessMode, Checks, ElectoralSystem, HeirRule, OfficeOverrideSpec, SlugId, ViceSpec } from './common.ts';

export const OfficeSpec = z.object({
  title: z.string().min(1),
  selection: AccessMode,
  termYears: z.number().positive().nullable(),
}).strict();

export const HeadOfGovernmentSpec = z.union([
  z.object({ sameAsHeadOfState: z.literal(true) }).strict(),
  OfficeSpec.extend({ sameAsHeadOfState: z.literal(false) }).strict(),
]);

export const ChamberSpec = z.object({
  name: z.string().min(1),
  electoral: ElectoralSystem,
  termYears: z.number().positive().nullable(),
  fixedTerm: z.boolean(),
}).strict();

export const RegimeDef = z.object({
  id: SlugId,
  name: z.string().min(1),
  family: z.enum(['democracy', 'hybrid', 'autocracy']),
  description: z.string().min(1),
  headOfState: OfficeSpec,
  headOfGovernment: HeadOfGovernmentSpec,
  /** Vice que completa o mandato se o titular sai (presidencialismos). */
  viceHeadOfState: ViceSpec.optional(),
  /** Obrigatório quando o chefe de Estado é hereditário. */
  heirRule: HeirRule.optional(),
  /** Ajustes de cargos por regime (ex.: de onde sai o Líder Supremo). */
  officeOverrides: z.record(SlugId, OfficeOverrideSpec).optional(),
  executive: z.object({
    /** Quantas reeleições consecutivas são permitidas; null = sem limite. */
    reelectionLimit: z.number().int().min(0).nullable(),
    confidence: z.enum(['none', 'simple', 'constructive']),
    impeachment: z.boolean(),
    dissolution: z.boolean(),
    decreePower: z.number().min(0).max(1),
  }).strict(),
  legislature: z.object({
    chambers: z.union([z.literal(1), z.literal(2)]),
    lower: ChamberSpec,
    upper: ChamberSpec.optional(),
  }).strict().refine((l) => (l.chambers === 2) === (l.upper !== undefined), {
    message: 'legislature.upper deve existir se e somente se chambers = 2',
  }),
  executiveElectoral: ElectoralSystem,
  electoralCompetitiveness: z.number().min(0).max(1),
  selectorate: z.object({ body: z.string(), cycleYears: z.number().positive().nullable() }).strict().optional(),
  defaultChecks: Checks,
  defaultNorms: z.array(SlugId),
  mechanics: z.array(SlugId),
  legislativeProcedure: LegislativeProcedure,
}).strict();
export type RegimeDef = z.infer<typeof RegimeDef>;
