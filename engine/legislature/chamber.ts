/**
 * Câmaras em votação (SPEC §13.2): quem vota, com que peso, e a apuração.
 *
 * Parlamentares individuais são os titulares de assentos de parlamentar (o
 * elenco nomeado); cada um fala por uma fração da bancada do seu partido
 * (parlamentar representativo). Cada cadeira representada sorteia seu próprio
 * ruído, com a utilidade do representante. Partidos com cadeiras e sem
 * ninguém nomeado votam como bloco sintético (ideologia do partido). A câmara
 * alta, que não tem assentos nomeados, vota só por blocos.
 */
import { clamp } from '../core/math.ts';
import { deriveRng, type Rng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import { IDEOLOGY_AXES, type Ideology, type TraitDef } from '../schema/characters.ts';
import { largestRemainder } from '../elections/systems.ts';
import { effectiveHolder, seatKey, seatsOf } from '../offices/seats.ts';
import { effectiveWeight } from '../social/favors.ts';
import { hasTrait } from '../social/characters.ts';
import { getRelation } from '../social/relations.ts';
import type { BillState, Character, CountryState, VoteChoice, VoteKind, VoteRecord, VoteTally, WorldState } from '../state/types.ts';
import {
  decide, expectedYes, spatialGain, utility, voterSigma, voterWeights,
  type BillContext, type VoterBillContext, type VoterProfile,
} from './formula.ts';
import { applyClauses, policyNorm, policyPosition } from './policy.ts';

export type ChamberId = 'lower' | 'upper';

export interface Member {
  /** Personagem (null = bloco sintético do partido). */
  characterId: string | null;
  partyId: string;
  /** Cadeiras que este membro representa (≥ 1). */
  seats: number;
  profile: VoterProfile;
}

const mix = (a: Ideology, b: Ideology, t: number): Ideology => ({
  economic: a.economic * (1 - t) + b.economic * t, social: a.social * (1 - t) + b.social * t, national: a.national * (1 - t) + b.national * t,
});

function traitDefs(registry: Registry, c: Character | undefined): Array<TraitDef | undefined> {
  return c ? c.traits.map((t) => registry.traits.get(t.id)) : [];
}

/** Dependência de cada setor: carreira no setor e um patrono sorteado por pessoa (fixo na partida). */
export function sectorDependence(world: WorldState, registry: Registry, c: Character): Record<string, number> {
  const out: Record<string, number> = {};
  const roles = new Set([c.role, ...c.career.map((e) => e.role)]);
  for (const s of registry.sectors) if (s.roles.some((r) => roles.has(r))) out[s.id] = 0.6;
  const rng = deriveRng(world.seed, 'sector', c.id);
  const s = registry.sectors[rng.int(0, registry.sectors.length - 1)]!;
  out[s.id] = (out[s.id] ?? 0) + rng.range(0.2, 0.5);
  return out;
}

/** Semanas até a próxima eleição da câmara baixa (para a proximidade eleitoral). */
function weeksToElection(state: CountryState, turn: number): number {
  const e = state.elections.find((x) => x.id === 'lower');
  return e ? Math.max(0, e.nextTurn - turn) : 9999;
}

export function patronageOf(registry: Registry, state: CountryState, characterId: string, turn: number): number {
  const p = state.patronage[characterId];
  if (!p) return 0;
  return p.value * Math.pow(0.5, Math.max(0, turn - p.turn) / registry.balance.legislature.patronage.halfLifeWeeks);
}

/** Perfil de voto de um personagem (ou do bloco do partido, sem personagem). */
export function voterProfile(world: WorldState, registry: Registry, state: CountryState, partyId: string, c: Character | undefined, turn: number): VoterProfile {
  const b = registry.balance.legislature;
  const party = world.parties[partyId];
  const partyIdeo = party?.ideology ?? state.electorate;
  const traits = traitDefs(registry, c);
  const disc = state.checks.partyDiscipline;
  const leader = party?.leaderId ? world.characters[party.leaderId] : undefined;
  let loyalty = 1;
  if (c && leader && leader.id !== c.id) {
    const r = getRelation(c, leader.id);
    loyalty = b.loyalty.base + b.loyalty.opinion * r.opinion + b.loyalty.trust * (r.trust - 30)
      + (hasTrait(c, 'loyal') ? b.loyalty.loyal : 0) + (hasTrait(c, 'treacherous') ? b.loyalty.treacherous : 0);
  } else if (c) loyalty = 0.9;
  const punishment = b.loyalty.punishmentBase + b.loyalty.punishmentDiscipline * disc;
  const notoriety = c?.notoriety ?? 40;
  const inGov = state.government.partyIds.includes(partyId);
  const weeks = weeksToElection(state, turn);
  return {
    ideal: c?.ideology ?? partyIdeo,
    baseIdeal: mix(partyIdeo, state.electorate, b.base.partyVoterMix),
    weights: voterWeights(b, disc, traits),
    sigma: voterSigma(b, traits),
    discipline: clamp(clamp(loyalty, 0, 1) * Math.min(1, punishment), 0, 1),
    groupDependence: c ? sectorDependence(world, registry, c) : {},
    patronage: Math.min(b.patronage.max, (c ? patronageOf(registry, state, c.id, turn) : 0) + (inGov ? b.patronage.coalitionBaseline : 0)),
    exposure: (b.exposure.base + b.exposure.notoriety * notoriety / 100) * (c && leader?.id === c.id ? 1.3 : 1),
    riskExposure: b.risk.base + (c && hasTrait(c, 'corruptible') ? b.risk.corruptible : 0) + (c && hasTrait(c, 'honest') ? b.risk.honest : 0),
    proximity: 1 + (b.base.electionProximityMax - 1) * Math.max(0, 1 - weeks / b.base.proximityWindowWeeks),
  };
}

/** Membros de uma câmara, com o peso de cada um. */
export function chamberMembers(world: WorldState, registry: Registry, countryId: string, chamber: ChamberId, turn: number): Member[] {
  const state = world.countries[countryId]!;
  const ch = state.chambers[chamber];
  if (!ch || ch.total <= 0) return [];
  const byParty = new Map<string, Character[]>();
  if (chamber === 'lower') {
    for (const seat of seatsOf(world, countryId, 'legislator')) {
      const c = effectiveHolder(world, seat);
      if (!c?.alive || !c.partyId || !(ch.seats[c.partyId]! > 0)) continue;
      const l = byParty.get(c.partyId); if (l) l.push(c); else byParty.set(c.partyId, [c]);
    }
  }
  const out: Member[] = [];
  for (const pid of Object.keys(ch.seats).sort()) {
    const s = ch.seats[pid]!;
    if (s <= 0) continue;
    const people = byParty.get(pid) ?? [];
    if (!people.length) {
      out.push({ characterId: null, partyId: pid, seats: s, profile: voterProfile(world, registry, state, pid, undefined, turn) });
      continue;
    }
    const share = largestRemainder(Object.fromEntries(people.map((c) => [c.id, 1])), s);
    for (const c of people) if (share[c.id]! > 0) out.push({ characterId: c.id, partyId: pid, seats: share[c.id]!, profile: voterProfile(world, registry, state, pid, c, turn) });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* O projeto visto de fora                                              */
/* ------------------------------------------------------------------ */

export function billSalience(registry: Registry, bill: BillState): number {
  let m = 0, n = 0;
  for (const c of bill.clauses) {
    const d = registry.policies.get(c.policyId);
    if (!d) continue;
    if (!c.jabuti) { m = Math.max(m, d.salience); n++; }
  }
  return clamp(m * (1 + 0.15 * Math.max(0, n - 1)), 0, 1);
}

export function governmentStance(world: WorldState, registry: Registry, state: CountryState, bill: BillState, sq: Ideology, next: Ideology): number {
  if (bill.government) return 1;
  const def = registry.countryById.get(state.id)!;
  const exec = effectiveHolder(world, world.offices[seatKey(state.id, def.headOfGovernment ? 'head_of_government' : 'head_of_state', 0)]);
  if (!exec) return 0;
  const g = spatialGain(exec.ideology, sq, next, registry.balance.elections.vote.axisWeights, registry.balance.legislature.policy.shiftScale);
  return g > 0.3 ? 1 : g < -0.3 ? -1 : 0;
}

export function billContext(world: WorldState, registry: Registry, bill: BillState, clauses = bill.clauses): BillContext {
  const state = world.countries[bill.countryId]!;
  const after = applyClauses(registry, state.policies, clauses);
  const sq = policyPosition(registry, state.policies);
  const next = policyPosition(registry, after);
  const sectorPositions: Record<string, number> = {};
  let oversight = 0;
  for (const c of clauses) {
    const d = registry.policies.get(c.policyId);
    if (!d) continue;
    const dn = policyNorm(d, after[c.policyId]!) - policyNorm(d, state.policies[c.policyId] ?? d.default);
    const sign = Math.sign(c.delta);
    for (const [s, v] of Object.entries(d.sectors)) sectorPositions[s] = (sectorPositions[s] ?? 0) + v * sign * Math.min(1, Math.abs(dn) * 2);
    if (c.jabuti) sectorPositions[c.jabuti] = (sectorPositions[c.jabuti] ?? 0) + 1;
    oversight += d.oversight * sign;
  }
  // Peso de cada grupo na pressão sobre os parlamentares: sua influência atual (M6).
  const ref = registry.balance.economy.groups.groupInfluenceOnVote;
  for (const k of Object.keys(sectorPositions)) {
    const g = state.groups?.[k];
    sectorPositions[k] = clamp(sectorPositions[k]! * (g ? g.influence / ref : 1), -1, 1);
  }
  const axisWeights = registry.balance.elections.vote.axisWeights;
  const shiftScale = registry.balance.legislature.policy.shiftScale;
  return {
    sq, next, axisWeights, shiftScale,
    salience: billSalience(registry, bill),
    publicOpinion: spatialGain(state.electorate, sq, next, axisWeights, shiftScale),
    sectorPositions,
    oversight: clamp(oversight, -1, 1),
    govStance: governmentStance(world, registry, state, bill, sq, next),
  };
}

/** Orientação de cada partido (−1/0/+1): o líder (ou a linha do partido) decide; jogador pode fixar. */
export function partyOrientations(world: WorldState, registry: Registry, bill: BillState, ctx: BillContext): Record<string, number> {
  const b = registry.balance.legislature.orientation;
  const state = world.countries[bill.countryId]!;
  const out: Record<string, number> = {};
  for (const pid of state.partyIds) {
    const p = world.parties[pid]!;
    if (p.dissolvedTurn !== null) continue;
    if (bill.fixedOrientations[pid] !== undefined) { out[pid] = bill.fixedOrientations[pid]!; continue; }
    const leader = p.leaderId ? world.characters[p.leaderId] : undefined;
    let g = spatialGain(leader?.ideology ?? p.ideology, ctx.sq, ctx.next, ctx.axisWeights, ctx.shiftScale) * 0.5 + spatialGain(p.ideology, ctx.sq, ctx.next, ctx.axisWeights, ctx.shiftScale) * 0.5;
    const inGov = state.government.partyIds.includes(pid);
    if (bill.government) g += inGov ? b.governmentBillBonus : -b.oppositionPenalty;
    if (bill.sponsorPartyId === pid) g += 0.4;
    out[pid] = Math.abs(g) < b.freeVoteBand ? 0 : Math.sign(g);
  }
  return out;
}

export function voterBillContext(world: WorldState, registry: Registry, bill: BillState, characterId: string | null, orientation: number): VoterBillContext {
  let favor = 0;
  let pressure = 1;
  if (characterId) {
    const c = world.characters[characterId];
    for (const call of bill.favorCalls) {
      if (call.debtorId !== characterId) continue;
      const f = world.favors[call.favorId];
      if (!f || f.status !== 'open') continue;
      const grudge = c ? getRelation(c, call.creditorId).grudge : 0;
      favor += call.direction * effectiveWeight(registry, f, world.turn) * (1 - clamp(grudge, 0, 100) / 100);
    }
    pressure = 1 + (bill.pressure[characterId] ?? 0);
  }
  return { orientation, favor, favorSaturation: registry.balance.legislature.favor.calledSaturation, coercion: 0, pressure };
}

/* ------------------------------------------------------------------ */
/* Apuração                                                             */
/* ------------------------------------------------------------------ */

export function thetaFor(registry: Registry, kind: VoteKind): number {
  const t = registry.balance.legislature.decision.theta;
  return kind === 'override' ? t.qualified : t[kind];
}

/** Votos de "sim" necessários (ou null para maioria simples dos presentes). */
export function requiredYes(registry: Registry, state: CountryState, kind: VoteKind, total: number): number | null {
  const proc = registry.regimes.get(state.regime)!.legislativeProcedure;
  switch (kind) {
    case 'simple': return null;
    case 'absolute': return Math.floor(total / 2) + 1;
    case 'qualified': return Math.ceil(proc.qualifiedMajority * total - 1e-9);
    case 'override': return proc.overrideMajority === null ? total + 1 : Math.ceil(proc.overrideMajority * total - 1e-9);
  }
}

export function passes(registry: Registry, state: CountryState, kind: VoteKind, t: VoteTally, total: number): boolean {
  const req = requiredYes(registry, state, kind, total);
  if (req !== null) return t.yes >= req;
  // Maioria simples, com quórum de metade da casa presente.
  return t.yes > t.no && t.yes + t.no + t.abstain > total / 2;
}

/** Escolha do jogador parlamentar, se houver. */
function playerChoice(world: WorldState, bill: BillState, characterId: string | null, orientation: number): VoteChoice | null {
  if (!characterId || characterId !== world.playerId || !world.player) return null;
  const v = world.player.billVotes[bill.id] ?? 'follow';
  if (v === 'follow') return orientation > 0 ? 'yes' : orientation < 0 ? 'no' : 'abstain';
  return v;
}

export function castVotes(world: WorldState, registry: Registry, bill: BillState, chamber: ChamberId, kind: VoteKind, rng: Rng, turn: number): VoteRecord {
  const state = world.countries[bill.countryId]!;
  const ctx = billContext(world, registry, bill);
  const orient = partyOrientations(world, registry, bill, ctx);
  const d = registry.balance.legislature.decision;
  const theta = thetaFor(registry, kind);
  const members = chamberMembers(world, registry, bill.countryId, chamber, turn);
  const total = state.chambers[chamber]!.total;
  const tally: VoteTally = { yes: 0, no: 0, abstain: 0, absent: 0 };
  const byParty: Record<string, VoteTally> = {};
  const roll: Record<string, VoteChoice> = {};
  for (const m of members) {
    const o = orient[m.partyId] ?? 0;
    const u = utility(m.profile, ctx, voterBillContext(world, registry, bill, m.characterId, o));
    const bp = (byParty[m.partyId] ??= { yes: 0, no: 0, abstain: 0, absent: 0 });
    for (let k = 0; k < m.seats; k++) {
      const v = (k === 0 ? playerChoice(world, bill, m.characterId, o) : null) ?? decide(u, theta, m.profile.sigma, d, rng);
      if (k === 0 && m.characterId) roll[m.characterId] = v;
      tally[v]++; bp[v]++;
    }
  }
  return { turn, chamber, kind, total, ...tally, passed: passes(registry, state, kind, tally, total), byParty, roll, orientations: orient };
}

export interface Projection {
  total: number;
  expectedYes: number;
  /** Necessário para aprovar (null = maioria simples dos presentes). */
  required: number | null;
  members: Array<{ characterId: string | null; partyId: string; seats: number; utility: number; pYes: number }>;
  orientations: Record<string, number>;
}

/** Placar esperado (sem sorteio) — base do placar projetado e da negociação do governo. */
export function projectVote(world: WorldState, registry: Registry, bill: BillState, chamber: ChamberId, kind: VoteKind, turn: number): Projection | null {
  const state = world.countries[bill.countryId]!;
  if (!state.chambers[chamber] || state.chambers[chamber]!.total <= 0) return null;
  const ctx = billContext(world, registry, bill);
  const orient = partyOrientations(world, registry, bill, ctx);
  const d = registry.balance.legislature.decision;
  const theta = thetaFor(registry, kind);
  const members = chamberMembers(world, registry, bill.countryId, chamber, turn).map((m) => {
    const o = orient[m.partyId] ?? 0;
    const u = utility(m.profile, ctx, voterBillContext(world, registry, bill, m.characterId, o));
    const pc = playerChoice(world, bill, m.characterId, o);
    const p = expectedYes(u, theta, m.profile.sigma, d);
    return { characterId: m.characterId, partyId: m.partyId, seats: m.seats, utility: u - theta, pYes: pc ? (pc === 'yes' ? 1 : 0) / m.seats + p * (m.seats - 1) / m.seats : p };
  });
  const total = state.chambers[chamber]!.total;
  return { total, expectedYes: members.reduce((a, m) => a + m.pYes * m.seats, 0), required: requiredYes(registry, state, kind, total), members, orientations: orient };
}

void IDEOLOGY_AXES;
