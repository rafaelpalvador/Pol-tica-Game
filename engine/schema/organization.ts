import { z } from 'zod';
import { AccessMode, CountryId, OrgId, SlugId } from './common.ts';

export const MemberSpec = z.object({
  universe: z.literal('UN').optional(),
  regions: z.array(SlugId).optional(),
  list: z.array(CountryId).optional(),
  include: z.array(CountryId).optional(),
  exclude: z.array(CountryId).optional(),
}).strict().refine((m) => m.universe || m.regions || m.list, 'members precisa de universe, regions ou list');

export const BodyDef = z.object({
  id: OrgId,
  name: z.string(),
  kind: z.enum(['assembly', 'council', 'secretariat', 'court', 'commission', 'summit', 'parliament', 'central_bank', 'bank']),
  decisionRule: z.enum(['consensus', 'majority', 'two_thirds', 'qualified_majority', 'unanimity', 'weighted', 'panel', 'appointment', 'collegial']),
  seats: z.number().int().positive().optional(),
  permanentMembers: z.array(CountryId).optional(),
  veto: z.boolean().optional(),
  electedTermYears: z.number().positive().optional(),
  scope: z.array(CountryId).optional(),
  note: z.string().optional(),
}).strict();

export const OrgOfficeDef = z.object({
  id: SlugId,
  title: z.string(),
  termYears: z.number().positive(),
  access: AccessMode,
  selectionBody: OrgId.optional(),
  convention: z.string().optional(),
  perMember: z.boolean().optional(),
}).strict();

export const OrganizationDef = z.object({
  id: OrgId,
  acronym: z.string(),
  name: z.string(),
  kind: z.enum(['universal', 'trade', 'financial', 'regional_bloc', 'military', 'forum', 'cartel']),
  founded: z.number().int(),
  members: MemberSpec,
  /** Membros com direitos suspensos (continuam na lista de membros). */
  suspended: z.array(CountryId).optional(),
  bodies: z.array(BodyDef).min(1),
  offices: z.array(OrgOfficeDef),
  subgroups: z.record(SlugId, z.array(CountryId)).optional(),
  description: z.string(),
}).strict();
export type OrganizationDef = z.infer<typeof OrganizationDef>;

/** Organização com a lista de membros já expandida e ordenada. */
export interface ResolvedOrganization extends OrganizationDef {
  memberIds: string[];
  suspendedIds: string[];
}
