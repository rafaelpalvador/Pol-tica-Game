/**
 * Visões somente-leitura do estado para interfaces (CLI, Observatório, UI
 * final). A UI nunca muda estado: lê estas visões e envia comandos (SPEC §29).
 * Traços ocultos só aparecem para o próprio personagem ou se descobertos.
 */
import { round } from '../core/math.ts';
import { formatDate, turnToDate } from '../core/time.ts';
import type { Registry } from '../data/registry.ts';
import { ATTRIBUTE_IDS } from '../schema/characters.ts';
import { ageYears, displayName } from '../social/characters.ts';
import { effectiveHolder, isPopularOffice, playerEligibility, seatsOf } from '../offices/seats.ts';
import { agendaOverview, appointableSeats, blocksFor, delegationCapacity } from '../player/agenda.ts';
import type { Character, GameEvent, OfficeSeat, PollEntry, WorldState } from '../state/types.ts';
import { playerCampaign } from '../player/agenda.ts';
import { legislatureView } from './legislature.ts';
import { isExecutive, isLegislator } from '../legislature/player.ts';

export function dateOf(registry: Registry, turn: number): string {
  return formatDate(turnToDate(registry.world.start, turn, registry.world.weeksPerYear));
}

export interface PersonRef { id: string; name: string; role: string; roleName: string; countryId: string; age: number; alive: boolean; party: string | null }

export function personRef(world: WorldState, registry: Registry, c: Character): PersonRef {
  return {
    id: c.id, name: displayName(c), role: c.role, roleName: registry.roles.get(c.role)?.name ?? c.role, countryId: c.countryId,
    age: Math.floor(ageYears(c, world.turn, registry.world.weeksPerYear)), alive: c.alive,
    party: c.partyId ? world.parties[c.partyId]?.short ?? null : null,
  };
}

export interface SeatView {
  seatId: string; officeId: string; officeName: string; title: string;
  holder: PersonRef | null; acting: PersonRef | null; elect: PersonRef | null;
  since: string | null; termEnds: string | null; inauguration: string | null; interimUntil: string | null;
  consecutiveTerms: number; performance: number;
}

function officeTitle(registry: Registry, world: WorldState, seat: OfficeSeat): string {
  const def = registry.countryById.get(seat.countryId)!;
  if (seat.officeId === 'head_of_state') return def.headOfState.title;
  if (seat.officeId === 'head_of_government') return def.headOfGovernment?.title ?? def.headOfState.title;
  if (seat.officeId === 'vice_president') return def.viceHeadOfState?.title ?? 'Vice';
  if (seat.officeId === 'legislator') return `Parlamentar (${def.legislature.lower.name})`;
  void world;
  return registry.offices.get(seat.officeId)!.name;
}

export function seatView(world: WorldState, registry: Registry, seat: OfficeSeat): SeatView {
  const ref = (id: string | null) => {
    const c = id ? world.characters[id] : undefined;
    return c ? personRef(world, registry, c) : null;
  };
  const d = (t: number | null) => (t === null ? null : dateOf(registry, t));
  return {
    seatId: seat.id, officeId: seat.officeId, officeName: registry.offices.get(seat.officeId)!.name, title: officeTitle(registry, world, seat),
    holder: ref(seat.holderId), acting: ref(seat.actingId), elect: ref(seat.electId),
    since: d(seat.sinceTurn), termEnds: d(seat.termEndTurn), inauguration: d(seat.inaugurationTurn), interimUntil: d(seat.interimUntilTurn),
    consecutiveTerms: seat.consecutiveTerms, performance: Math.round(seat.performance),
  };
}

export function worldSummary(world: WorldState, registry: Registry) {
  const alive = Object.values(world.characters).filter((c) => c.alive);
  const seats = Object.values(world.offices);
  const me = world.playerId ? world.characters[world.playerId] : undefined;
  return {
    turn: world.turn,
    date: dateOf(registry, world.turn),
    seed: world.seed,
    countries: registry.countries.length,
    lod: { A: 0, B: 0, C: 0, ...Object.values(world.countries).reduce<Record<string, number>>((a, c) => ((a[c.lod] = (a[c.lod] ?? 0) + 1), a), {}) },
    charactersAlive: alive.length,
    graveyard: world.graveyard.length,
    seats: seats.length,
    seatsFilled: seats.filter((s) => s.holderId).length,
    seatsActing: seats.filter((s) => !s.holderId && s.actingId).length,
    favorsOpen: Object.values(world.favors).filter((f) => f.status === 'open').length,
    player: me ? personRef(world, registry, me) : null,
    clampHits: world.diagnostics.clampHits,
  };
}

export function countryList(world: WorldState, registry: Registry) {
  return registry.countries.map((def) => {
    const st = world.countries[def.id]!;
    const head = effectiveHolder(world, world.offices[`${def.id}.head_of_state.0`]);
    return {
      id: def.id, name: def.name, lod: st.lod, regime: registry.regimes.get(st.regime)?.name ?? st.regime,
      gdpUsdBn: Math.round(st.economy.gdpRealUsdBn), populationM: round(st.populationM, 1), inflation: round(st.economy.inflation, 4),
      headOfState: head ? displayName(head) : null,
    };
  });
}

export function countryView(world: WorldState, registry: Registry, id: string) {
  const def = registry.countryById.get(id);
  const st = world.countries[id];
  if (!def || !st) return null;
  const seats: SeatView[] = [];
  for (const office of registry.offices.values()) for (const s of seatsOf(world, id, office.id)) seats.push(seatView(world, registry, s));
  return {
    id, name: def.name, lod: st.lod, region: def.region, capital: def.capital, regime: registry.regimes.get(st.regime)?.name ?? st.regime,
    headOfStateTitle: def.headOfState.title, headOfGovernmentTitle: def.headOfGovernment?.title ?? null,
    legislature: def.legislature, checks: st.checks, zeitgeist: st.zeitgeist,
    economy: st.economy, populationM: st.populationM,
    elections: st.elections.map((e) => ({ id: e.id, system: e.system, next: dateOf(registry, e.nextTurn), held: e.held })),
    seats,
    politics: politicsView(world, registry, id),
    congress: legislatureView(world, registry, id),
    generated: def.generated,
  };
}

/** Média simples das últimas pesquisas de um tipo (com a margem média). */
function pollAverage(polls: readonly PollEntry[], kind: PollEntry['kind'], n = 4) {
  const ps = polls.filter((x) => x.kind === kind).slice(-n);
  if (!ps.length) return null;
  const keys = new Set(ps.flatMap((x) => Object.keys(x.shares)));
  const shares: Record<string, number> = {};
  for (const k of keys) shares[k] = round(ps.reduce((a, x) => a + (x.shares[k] ?? 0), 0) / ps.length, 4);
  return { shares, margin: round(ps.reduce((a, x) => a + x.margin, 0) / ps.length, 4), polls: ps.length, lastTurn: ps[ps.length - 1]!.turn };
}

/** Partidos, câmaras, governo, campanhas, pesquisas e resultados de um país (M4). */
export function politicsView(world: WorldState, registry: Registry, id: string) {
  const st = world.countries[id];
  if (!st) return null;
  const ref = (x: string | null | undefined) => { const o = x ? world.characters[x] : undefined; return o ? personRef(world, registry, o) : null; };
  const short = (pid: string) => world.parties[pid]?.short ?? pid;
  const gov = new Set(st.government.partyIds);
  const members = new Map<string, number>();
  for (const c of Object.values(world.characters)) if (c.alive && c.partyId && c.countryId === id) members.set(c.partyId, (members.get(c.partyId) ?? 0) + 1);
  const parties = st.partyIds.map((pid) => world.parties[pid]!).filter((p) => p.dissolvedTurn === null).map((p) => ({
    id: p.id, name: p.name, short: p.short, ideology: p.ideology, leader: ref(p.leaderId), lastShare: round(p.lastShare, 4),
    inGovernment: gov.has(p.id), isolated: p.isolated, members: members.get(p.id) ?? 0,
    lowerSeats: st.chambers.lower?.seats[p.id] ?? 0, upperSeats: st.chambers.upper?.seats[p.id] ?? 0,
    founded: p.foundedTurn > 0 ? dateOf(registry, p.foundedTurn) : null,
  })).sort((a, b) => b.lowerSeats - a.lowerSeats || b.lastShare - a.lastShare);
  const chamber = (c: typeof st.chambers.lower) => (c && c.total > 0 ? {
    total: c.total, elected: dateOf(registry, c.electedTurn),
    seats: Object.entries(c.seats).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([pid, n]) => ({ partyId: pid, short: short(pid), seats: n, inGovernment: gov.has(pid) })),
    governmentSeats: Object.entries(c.seats).filter(([pid]) => gov.has(pid)).reduce((a, [, n]) => a + n, 0),
  } : null);
  const nameOf = (k: string) => world.characters[k] ? displayName(world.characters[k]!) : short(k);
  return {
    government: { parties: st.government.partyIds.map((pid) => ({ id: pid, short: short(pid) })), majority: st.government.majority },
    parties,
    chambers: { lower: chamber(st.chambers.lower), upper: chamber(st.chambers.upper) },
    campaigns: st.campaigns.map((c) => ({
      cycle: c.cycle, election: dateOf(registry, c.electionTurn), weeksLeft: c.electionTurn - world.turn,
      nominees: Object.entries(c.nominees).map(([pid, cid]) => ({ partyId: pid, short: short(pid), person: ref(cid), withdrawnFor: c.alliances[pid] ? short(c.alliances[pid]!) : null })),
      momentum: Object.fromEntries(Object.entries(c.momentum).filter(([, m]) => Math.abs(m) > 0.005).map(([pid, m]) => [short(pid), round(m, 3)])),
      debates: c.debatesHeld,
    })),
    polls: {
      party: pollAverage(st.polls, 'party'),
      executive: (() => { const a = pollAverage(st.polls, 'executive'); return a ? { ...a, names: Object.fromEntries(Object.keys(a.shares).map((k) => [k, nameOf(k)])) } : null; })(),
      latest: st.polls.slice(-6).map((x) => ({ ...x, date: dateOf(registry, x.turn) })),
    },
    results: st.results.slice(-4).reverse().map((x) => ({
      ...x, date: dateOf(registry, x.turn),
      names: Object.fromEntries(Object.keys(x.shares).map((k) => [k, nameOf(k)])),
      winner: x.winnerId ? nameOf(x.winnerId) : null, winnerParty: x.winnerPartyId ? short(x.winnerPartyId) : null,
    })),
  };
}

export function characterView(world: WorldState, registry: Registry, id: string, viewerId: string | null = world.playerId) {
  const c = world.characters[id];
  if (!c) return null;
  const self = viewerId === id;
  const revealed = world.player?.revealed[id] ?? [];
  const ref = (x: string | null | undefined) => { const o = x ? world.characters[x] : undefined; return o ? personRef(world, registry, o) : null; };
  const relations = Object.entries(c.relations)
    .map(([oid, r]) => ({ person: ref(oid), ...r }))
    .filter((x) => x.person)
    .sort((a, b) => Math.abs(b.opinion) - Math.abs(a.opinion))
    .slice(0, 12);
  const favors = Object.values(world.favors).filter((f) => f.status === 'open' && (f.creditorId === id || f.debtorId === id))
    .map((f) => ({ id: f.id, weight: f.weight, owedToMe: f.creditorId === id, other: ref(f.creditorId === id ? f.debtorId : f.creditorId), description: f.origin.description, since: dateOf(registry, f.createdTurn) }));
  const seat = c.seatId ? world.offices[c.seatId] : undefined;
  return {
    ...personRef(world, registry, c),
    sex: c.sex, originClass: c.originClass, tier: c.tier, track: registry.roles.get(c.role)?.track ?? null,
    seat: seat ? seatView(world, registry, seat) : null,
    attributes: Object.fromEntries(ATTRIBUTE_IDS.map((a) => [a, Math.round(c.attributes[a])])),
    traits: c.traits.filter((t) => self || !t.hidden || revealed.includes(t.id)).map((t) => ({ id: t.id, name: registry.traits.get(t.id)?.name ?? t.id, hidden: t.hidden })),
    hiddenTraitsUnknown: self ? 0 : c.traits.filter((t) => t.hidden && !revealed.includes(t.id)).length,
    ideology: c.ideology,
    health: Math.round(c.health), stress: Math.round(c.stress), popularity: Math.round(c.popularity), rejection: Math.round(c.rejection),
    notoriety: Math.round(c.notoriety), intlCredibility: Math.round(c.intlCredibility), wealthK: Math.round(c.wealth),
    spouse: ref(c.spouseId), children: c.childrenIds.map(ref).filter(Boolean), parents: c.parentIds.map(ref).filter(Boolean),
    familySummary: c.familySummary,
    relations, favors,
    career: c.career.map((e) => ({ role: registry.roles.get(e.role)?.name ?? e.role, countryId: e.countryId, from: dateOf(registry, e.fromTurn), to: e.toTurn === null ? null : dateOf(registry, e.toTurn) })),
    death: c.alive ? null : { date: dateOf(registry, c.deathTurn ?? 0), cause: c.deathCause },
  };
}

/** Mesa do jogador: tudo o que a tela principal precisa. */
export function playerDesk(world: WorldState, registry: Registry) {
  const p = world.player;
  const me = world.playerId ? world.characters[world.playerId] : undefined;
  if (!p || !me) return null;
  const def = registry.countryById.get(me.countryId)!;
  const cos = p.chiefOfStaffId ? world.characters[p.chiefOfStaffId] : undefined;
  const careerOptions = [...registry.offices.values()].map((o) => {
    const why = playerEligibility(world, registry, me, o, world.turn);
    return { officeId: o.id, name: o.name, popular: isPopularOffice(registry, def, o), eligible: why === null, reason: why };
  });
  const people = Object.values(world.characters)
    .filter((c) => c.alive && c.countryId === me.countryId && c.id !== me.id && c.role !== 'private')
    .sort((a, b) => (Math.abs(me.relations[b.id]?.opinion ?? 0) - Math.abs(me.relations[a.id]?.opinion ?? 0)) || b.notoriety - a.notoriety)
    .slice(0, 15).map((c) => ({ ...personRef(world, registry, c), opinionOfMe: Math.round(c.relations[me.id]?.opinion ?? 0), myOpinion: Math.round(me.relations[c.id]?.opinion ?? 0) }));
  return {
    date: dateOf(registry, world.turn),
    me: characterView(world, registry, me.id, me.id)!,
    mode: p.timeMode,
    autoPause: p.autoPause,
    location: { ...p.location, countryName: registry.countryById.get(p.location.countryId)?.name ?? p.location.countryId },
    agenda: {
      ...p.agenda, blocksLeft: p.agenda.blocksTotal - p.agenda.blocksUsed, nextBlocks: blocksFor(world, registry),
      cycleEnds: dateOf(registry, p.agenda.cycleStartTurn + p.agenda.cycleWeeks),
      delegation: { chiefOfStaff: cos ? personRef(world, registry, cos) : null, capacity: delegationCapacity(world, registry, me), used: p.agenda.delegatedUsed },
      log: p.agenda.log.slice(-10),
    },
    actions: agendaOverview(world, registry).map((a) => ({
      id: a.def.id, name: a.def.name, description: a.def.description, blocks: a.def.blocks, target: a.def.target, delegable: a.def.delegable,
      available: a.check.ok, reason: a.check.reason ?? null,
    })),
    cards: p.cards.map((c) => ({ ...c, from: c.fromId && world.characters[c.fromId] ? personRef(world, registry, world.characters[c.fromId]!) : null, expires: dateOf(registry, c.expiresTurn) })),
    standingOrders: p.standingOrders,
    candidacies: p.candidacies,
    bids: p.bids.map((b) => ({ ...b, until: dateOf(registry, b.untilTurn) })),
    appointable: appointableSeats(world, registry, me).map((s) => seatView(world, registry, s)),
    careerOptions,
    people,
    legislative: {
      legislator: isLegislator(me), executive: isExecutive(world, registry, me),
      partyLeader: !!me.partyId && world.parties[me.partyId]?.leaderId === me.id,
      bills: (world.countries[me.countryId]?.bills ?? []).map((b) => ({ id: b.id, title: b.title, stage: b.stage, government: b.government, mine: b.sponsorId === me.id || b.rapporteurId === me.id, rapporteur: b.rapporteurId === me.id })),
      favorsOwedToMe: Object.values(world.favors).filter((f) => f.status === 'open' && f.creditorId === me.id).map((f) => ({ id: f.id, debtorId: f.debtorId, debtor: world.characters[f.debtorId] ? displayName(world.characters[f.debtorId]!) : f.debtorId, weight: f.weight })),
    },
    party: me.partyId && world.parties[me.partyId] ? (() => { const pt = world.parties[me.partyId!]!; return { id: pt.id, name: pt.name, short: pt.short, leader: pt.leaderId && world.characters[pt.leaderId] ? personRef(world, registry, world.characters[pt.leaderId]!) : null, iAmLeader: pt.leaderId === me.id }; })() : null,
    partyOptions: (world.countries[me.countryId]?.partyIds ?? []).map((pid) => world.parties[pid]!).filter((x) => x.dissolvedTurn === null).map((x) => ({ id: x.id, name: x.name, short: x.short, ideology: x.ideology, lastShare: round(x.lastShare, 3) })),
    myCampaign: (() => { const c = playerCampaign(world, me); return c ? { cycle: c.cycle, election: dateOf(registry, c.electionTurn), weeksLeft: c.electionTurn - world.turn, debatePrepared: c.playerDebateStance !== null, rivals: Object.entries(c.nominees).filter(([pid]) => pid !== me.partyId && !c.alliances[pid]).map(([pid, cid]) => ({ partyId: pid, short: world.parties[pid]?.short ?? pid, person: world.characters[cid] ? personRef(world, registry, world.characters[cid]!) : null })) } : null; })(),
  };
}

export function recentEvents(world: WorldState, registry: Registry, opts: { sinceSeq?: number; countryId?: string; minSalience?: number; limit?: number } = {}) {
  const out: Array<GameEvent & { date: string }> = [];
  for (let i = world.events.length - 1; i >= 0 && out.length < (opts.limit ?? 100); i--) {
    const e = world.events[i]!;
    if (opts.sinceSeq !== undefined && e.seq <= opts.sinceSeq) break;
    if (opts.countryId && e.countryId !== opts.countryId) continue;
    if (opts.minSalience !== undefined && e.salience < opts.minSalience) continue;
    out.push({ ...e, date: dateOf(registry, e.turn) });
  }
  return out.reverse();
}
