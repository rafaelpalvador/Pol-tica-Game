import { z } from 'zod';

/** Código ISO 3166-1 alfa-3 (ou código de usuário como XKX). */
export const CountryId = z.string().regex(/^[A-Z]{3}$/, 'id de país deve ter 3 letras maiúsculas (ISO3)');
export const SlugId = z.string().regex(/^[a-z][a-z0-9_]*$/, 'id deve ser snake_case minúsculo');
export const OrgId = z.string().regex(/^[A-Z][A-Z0-9_]*$/, 'id de organização deve ser MAIÚSCULO');
export const Unit = z.number().min(0).max(1);

/** Formas de acesso a um cargo (SPEC §10). */
export const AccessMode = z.enum([
  'eleicao_direta', 'eleicao_indireta', 'nomeacao', 'indicacao_com_sabatina', 'voto_parlamentar',
  'selecao_partidaria', 'heranca', 'cooptacao', 'eleicao_por_estados', 'rotacao',
]);
export type AccessMode = z.infer<typeof AccessMode>;

/** Sistemas eleitorais (SPEC §12.2). */
export const ElectoralSystem = z.enum([
  'plurality', 'plurality_staggered', 'two_round', 'instant_runoff', 'open_list_pr', 'closed_list_pr',
  'mixed_member_proportional', 'parallel_mixed', 'electoral_college', 'indirect_parliamentary', 'indirect',
  'appointed', 'party_selectorate', 'royal_succession', 'junta_cooptation',
]);
export type ElectoralSystem = z.infer<typeof ElectoralSystem>;

/** Sistemas que não são decididos por voto popular. */
export const NON_POPULAR_SYSTEMS: ReadonlySet<ElectoralSystem> = new Set([
  'appointed', 'royal_succession', 'junta_cooptation', 'indirect',
]);

/** Freios e contrapesos (SPEC §11.2). São estado: mudam em jogo. */
export const Checks = z.object({
  centralBankIndependence: Unit,
  judiciaryAutonomy: Unit,
  pressFreedom: Unit,
  militaryCivilianControl: Unit,
  federalism: Unit,
  partyDiscipline: Unit,
}).strict();
export type Checks = z.infer<typeof Checks>;

export const LOD = z.enum(['A', 'B', 'C']);
export type LOD = z.infer<typeof LOD>;

/** Trilhas de carreira (SPEC §10). */
export const TRACKS = ['electoral', 'party', 'bureaucratic', 'diplomatic', 'judicial', 'military', 'business', 'civil'] as const;
export const Track = z.enum(TRACKS);
export type Track = z.infer<typeof Track>;

/** Regras de herança dinástica. */
export const HeirRule = z.enum(['absolute_primogeniture', 'male_preference', 'agnatic']);
export type HeirRule = z.infer<typeof HeirRule>;

export const ViceSpec = z.object({
  title: z.string().min(1),
  /** running_mate: eleito na chapa; nomeacao: escolhido pelo titular. */
  selection: z.enum(['running_mate', 'nomeacao']),
}).strict();
export type ViceSpec = z.infer<typeof ViceSpec>;

export const OfficeOverrideSpec = z.object({
  recruitFrom: z.array(SlugId).optional(),
}).strict();
