/** API pública do motor. `ai`, `ui`, `platform` e `tools` importam só daqui. */
export * from './schema/index.ts';
export { Rng, deriveRng } from './core/rng.ts';
export { clamp, halfLifeFactor, round } from './core/math.ts';
export { canonicalStringify, hashValue } from './core/hash.ts';
export { turnToDate, dateToTurn, formatDate, type GameDate, type StartDate } from './core/time.ts';
export { DataValidationError, type DataIssue, type RawDataBundle, type Sourced } from './data/bundle.ts';
export { buildRegistry, type Registry } from './data/registry.ts';
export { cubeRootSeats } from './data/generate.ts';
export * from './state/types.ts';
export { createWorld, type CreateWorldOptions } from './state/create.ts';
export { serializeWorld, deserializeWorld, hashWorld, SaveError, type SaveFile } from './state/save.ts';
export { EffectSpec, type ScheduledEffect } from './sim/effects.ts';
export { Command, parseCommand, type CommandInput } from './sim/commands.ts';
export { Phase, type SimSystem, type SystemContext } from './sim/pipeline.ts';
export { defaultSystems } from './sim/systems/index.ts';
export { checkInvariants, type Violation } from './sim/invariants.ts';
export { Simulation, type TurnReport, type SimulationOptions } from './sim/simulation.ts';
// M2 — personagens, relações, favores, Utility AI
export {
  ageYears, displayName, hasTrait, visibleTraits, getCharacter, generateCharacter, addCharacter, setRole,
  generateFamily, gdpPerCapitaK, traitMultiplier, actionTraitMultiplier, type GenerateParams,
} from './social/characters.ts';
export { getRelation, adjustRelation, decayRelations, NEUTRAL as NEUTRAL_RELATION } from './social/relations.ts';
export {
  createFavor, effectiveWeight, isExpired, openFavorsOwedTo, openFavorsOwedBy, settleFavorCall, transferFavor,
  voidFavorsOf, politicalCapital, type CreateFavorInput, type CallOutcome,
} from './social/favors.ts';
export { killCharacter, characterSalience } from './social/life.ts';
export { populateInitialCast, type CastOptions } from './social/cast.ts';
export { compensatedProduct, scoreOptions, chooseOption, type NpcContext, type NpcAction, type Consideration, type ScoredOption } from './npc/utility.ts';
export { M2_ACTIONS, payFavorProbability } from './npc/actions.ts';
// M3 — cargos e carreira
export {
  seatTargets, seatKey, seatsOf, officeAccess, cycleForOffice, effectiveHolder, isPopularOffice, playerEligibility, recruitRoles, fallbackRole,
} from './offices/seats.ts';
export { executiveHeadOffice, officeSystem, officePerformanceSystem } from './offices/system.ts';
// M3 — jogador, tempo e visões
export { PlayerSpec, createPlayer, validatePlayerSpec, professionOptions, promoteCountry, type PlayerSpecInput } from './player/create.ts';
export { AgendaInput, checkAction, agendaOverview, blocksFor, travelCost, appointableSeats, playerCharacter, type ActionCheck } from './player/agenda.ts';
export { delegationOdds, executeAgenda, type DelegationOutcome } from './player/actions.ts';
export { resolveCard, optionCost } from './player/cards.ts';
export { GameSession, isRelevantToPlayer, type AdvanceResult, type StopReason, type Scene } from './session/session.ts';
export { worldSummary, countryList, countryView, characterView, playerDesk, recentEvents, seatView, personRef, dateOf, politicsView } from './query/views.ts';
// M4 — partidos e eleições
export * as electoral from './elections/systems.ts';
export { segmentsOf, partyVotesByRegion, nationalShares, candidateVotesByRegion, personalAppeal, economicMood } from './elections/vote.ts';
export { partiesOf, foundParty, joinParty, bestPartyFor, partyLifeSystem } from './elections/parties.ts';
export { holdElection, expectedPartyShares, isPopularCycle } from './elections/run.ts';
export { campaignSystem, raceView, executiveOfficeForCycle } from './elections/campaign.ts';
// M5 — Legislativo
export { policyNorm, policyPosition, applyClauses, idealNorm } from './legislature/policy.ts';
export { spatialGain, voteTerms, utility, voterWeights, expectedYes, decide } from './legislature/formula.ts';
export { chamberMembers, castVotes, projectVote, partyOrientations, billContext, type Projection } from './legislature/chamber.ts';
export { legislatureSystem, introduceBill, draftClauses, procedureOf, executiveHead, voteKindFor } from './legislature/bills.ts';
export { BILL_OFFERS, BILL_TACTICS, checkLegislative, isLegislator, isExecutive } from './legislature/player.ts';
export { legislatureView, projectedScoreboard, partyUnity, STAGE_LABELS, OUTCOME_LABELS } from './query/legislature.ts';
// M6 — Executivo e economia nacional
export { macroStep, macroSystem, macroInputs, financeCredibility, type MacroInputs } from './economy/macro.ts';
export { fiscalAccounts, desiredPrimary, stabilizingPrimary, draftBudget, taxYield, initializeBudget } from './economy/budget.ts';
export { buildPops, popTarget, popPolicyScore, popSystem } from './economy/pops.ts';
export { groupSystem, groupLoyaltyTarget, groupInfluenceTarget, crossedRedLine, groupDemand, businessConfidence } from './economy/groups.ts';
export { budgetLawSystem, stanceValue } from './economy/budgetLaw.ts';
export { cabinetSystem, BUDGET_STANCES } from './economy/cabinet.ts';
export { ministerOf, governmentIdeology } from './economy/shared.ts';
export { economyView, type EconomyView } from './query/economy.ts';
