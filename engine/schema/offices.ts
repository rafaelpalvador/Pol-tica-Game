import { z } from 'zod';
import { AccessMode, SlugId, Unit } from './common.ts';

/** Poderes que um cargo libera (ações da agenda e decisões de NPC). */
export const OfficePower = z.enum([
  'appoint_ministers', 'appoint_judges', 'appoint_central_banker', 'appoint_diplomats', 'dismiss', 'state_visit', 'legislate', 'party_whip',
]);
export type OfficePower = z.infer<typeof OfficePower>;

/** Cargo formal (SPEC §10). Ocupa o papel `role`; assentos por país vêm de castByLod. */
export const OfficeDef = z.object({
  id: SlugId,
  name: z.string().min(1),
  role: SlugId,
  institution: z.enum(['executive', 'legislature', 'party', 'judiciary', 'central_bank', 'subnational', 'local', 'diplomacy']),
  /** De onde vêm forma de acesso e mandato: do regime/país ou do próprio cargo. */
  source: z.enum(['head_of_state', 'head_of_government', 'vice_head_of_state', 'lower_chamber', 'own']),
  access: AccessMode.optional(),
  termYears: z.number().positive().nullable().optional(),
  /** Cargos que nomeiam este, em ordem de preferência (o primeiro existente no país). */
  appointedBy: z.array(SlugId).optional(),
  /** Semanas entre a escolha e a posse. */
  inaugurationWeeks: z.number().int().min(0),
  powers: z.array(OfficePower),
  /** Assessores: limita quantas ações podem ser delegadas por ciclo. */
  staff: z.number().int().min(0),
  /** Quão bem o cargo enxerga os dados do Estado (camada de informação, M11). */
  informationLevel: Unit,
  minAge: z.number().int().min(16),
  mandatoryRetirementAge: z.number().int().optional(),
  /** Cargo exercido na capital (define a base do ocupante). */
  national: z.boolean(),
}).strict().refine((o) => o.source !== 'own' || o.access !== undefined, { message: 'cargo com source=own precisa de access' });
export type OfficeDef = z.infer<typeof OfficeDef>;
export const OfficesFile = z.object({ note: z.string().optional(), offices: z.array(OfficeDef).min(1) }).strict();

export const OfficeBalance = z.object({
  note: z.string().optional(),
  interimWeeks: z.number().int().min(1),
  snapElectionWeeks: z.number().int().min(1),
  regencyAge: z.number().int().min(0),
  provisionalElection: z.object({
    baseRetention: Unit, autocracyBonus: Unit, popularityWeight: z.number(), growthWeight: z.number(), unemploymentWeight: z.number(),
    legislatorTurnover: Unit, minRetention: Unit, maxRetention: Unit,
  }).strict(),
  appointment: z.object({
    opinionWeight: z.number(), ideologyWeight: z.number(), competenceWeight: z.number(), notorietyWeight: z.number(),
    favorWeight: z.number(), noise: z.number().min(0), candidacyBonus: z.number(), governmentPartyWeight: z.number(),
  }).strict(),
  cabinet: z.object({ keepBase: Unit, keepOpinionWeight: z.number(), annualReshuffleChance: Unit, performanceWeight: z.number() }).strict(),
  reappointBase: Unit,
  reappointIndependenceWeight: z.number(),
  performance: z.object({ start: z.number().min(0).max(100), driftHalfLifeWeeks: z.number().positive() }).strict(),
}).strict();
export type OfficeBalance = z.infer<typeof OfficeBalance>;
