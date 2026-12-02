import { z } from 'zod';
import { SlugId, Unit } from './common.ts';
import { OfficePower } from './offices.ts';

/** Ações da agenda que o motor sabe executar (engine/player/actions.ts). */
export const AGENDA_ACTION_IDS = [
  'study', 'rest', 'family_time', 'meet', 'network', 'speech', 'offer_help', 'call_favor', 'seek_office', 'declare_candidacy',
  'campaign', 'build_support', 'state_trip', 'cabinet_routine', 'press_response', 'youth_activism', 'internship', 'appoint',
  'dismiss', 'change_track', 'hire_chief_of_staff', 'join_party', 'leave_party', 'found_party', 'negotiate_alliance', 'debate_prep',
  'propose_bill', 'amend_bill', 'negotiate_vote', 'bill_tactic',
] as const;
export const AgendaActionId = z.enum(AGENDA_ACTION_IDS);
export type AgendaActionId = z.infer<typeof AgendaActionId>;

export const AgendaActionDef = z.object({
  id: AgendaActionId,
  name: z.string().min(1),
  description: z.string().min(1),
  blocks: z.number().int().min(1).max(3),
  minTier: z.number().int().min(0).max(3),
  requiresPower: OfficePower.optional(),
  youthOnly: z.boolean().optional(),
  notForYouth: z.boolean().optional(),
  target: z.enum(['none', 'character', 'country', 'office', 'favor', 'role', 'attribute', 'party', 'policy', 'bill']),
  /** Onde a ação acontece: define o custo de deslocamento. */
  place: z.enum(['base', 'capital', 'target', 'any']),
  delegable: z.boolean(),
  params: z.record(z.string(), z.number()),
}).strict();
export type AgendaActionDef = z.infer<typeof AgendaActionDef>;
export const AgendaActionsFile = z.object({ note: z.string().optional(), actions: z.array(AgendaActionDef).min(1) }).strict();

export const TIME_MODES = ['scene', 'week', 'month', 'leap'] as const;
export const TimeMode = z.enum(TIME_MODES);
export type TimeMode = z.infer<typeof TimeMode>;

export const CARD_KINDS = ['invitation', 'family_demand', 'press_question', 'favor_request', 'graduation', 'bill_vote', 'bill_sanction', 'budget_proposal', 'minister_request'] as const;
export const CardKind = z.enum(CARD_KINDS);
export type CardKind = z.infer<typeof CardKind>;

const Class4 = <T extends z.ZodTypeAny>(t: T) => z.object({ poor: t, working: t, middle: t, upper: t }).strict();

export const PlayerBalance = z.object({
  note: z.string().optional(),
  agenda: z.object({
    baseBlocks: z.number().int(), staffBonus: z.number().int(), fitBonus: z.number().int(), fitHealthMin: z.number(), fitStressMax: z.number(),
    stressPenalty: z.number().int(), stressPenaltyAt: z.number(), familyCrisisPenalty: z.number().int(), minBlocks: z.number().int().min(1), maxBlocks: z.number().int(),
    travelOtherPlace: z.number().int().min(0), travelOtherCountry: z.number().int().min(0), travelOtherContinent: z.number().int().min(0),
  }).strict(),
  delegation: z.object({
    minTier: z.number().int(),
    maxPerCycleFromStaff: z.boolean(),
    outcomes: z.object({ success: Unit, partial: Unit, error: Unit, leak: Unit, rogueDeal: Unit }).strict(),
    competenceWeight: z.number(),
    loyaltyWeight: z.number(),
  }).strict(),
  creation: z.object({
    minAge: z.number().int(), maxAge: z.number().int(), youthUntilAge: z.number().int(),
    attributeBase: z.number(), attributeMax: z.number(),
    pointsByClass: Class4(z.number().int().min(0)),
    wealthByClass: Class4(z.number().min(0)),
    maxChosenTraits: z.number().int().min(0),
    influentialParentCost: z.number().int().min(0),
  }).strict(),
  cards: z.object({
    weeklyChance: z.record(CardKind, Unit),
    expiryWeeks: z.number().int().min(1),
    maxOpen: z.number().int().min(1),
    ignoredFamilyStress: z.number(), ignoredFamilyOpinion: z.number(), ignoredPressPopularity: z.number(),
    refusedRequestOpinion: z.number(), acceptedInvitationOpinion: z.number(), acceptedInvitationNotoriety: z.number(),
  }).strict(),
  time: z.object({
    cycleWeeks: z.object({ scene: z.number().int().min(1), week: z.number().int().min(1), month: z.number().int().min(1), leap: z.number().int().min(1) }).strict(),
    leapMaxWeeks: z.number().int().min(1),
    autoPause: z.record(SlugId, z.array(z.string().min(1))),
    defaultAutoPause: z.array(SlugId),
  }).strict(),
}).strict();
export type PlayerBalance = z.infer<typeof PlayerBalance>;
