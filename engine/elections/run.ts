/**
 * Eleições de verdade (M4): votos por região → sistema eleitoral → cadeiras e
 * vencedores → agenda de posse (o fluxo eleito → posse → mandato do M3 segue
 * igual). Substitui o sorteio provisório.
 */
import { clamp, round } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import type { CountryDef, ElectionCycleId } from '../schema/country.ts';
import type { ElectoralSystem } from '../schema/common.ts';
import type { Character, CampaignState, CountryState, ElectionRecord, OfficeSeat, WorldState } from '../state/types.ts';
import type { SystemContext } from '../sim/pipeline.ts';
import { ageYears, displayName } from '../social/characters.ts';
import { getRelation } from '../social/relations.ts';
import {
  electoralScore, generateOutsider, meetsAge, playerBonus, seatKey, seatsOf, selectorateScore, type PoolIndex,
} from '../offices/seats.ts';
import {
  districtPlurality, districtTwoRound, electoralCollege, formCoalition, instantRunoff, largestRemainder, listPR,
  mixedMemberProportional, parallelMixed, plurality, ranking, twoRound, type Seats, type Votes,
} from './systems.ts';
import { candidateVotesByRegion, ideologyDistance, nationalShares, partyVotesByRegion, turnout, type Contender, type RegionVotes } from './vote.ts';
import { governmentAround, partiesOf } from './parties.ts';
import { createFavor } from '../social/favors.ts';

export interface ElectionHost {
  readonly ctx: SystemContext;
  readonly pool: PoolIndex;
  rng(...k: Array<string | number>): Rng;
  schedule(seat: OfficeSeat, winner: Character, via: string): void;
  vacate(seat: OfficeSeat, reason: string): void;
  termLimitOk(seat: OfficeSeat): boolean;
}

const EXECUTIVE_POPULAR = new Set<ElectoralSystem>(['two_round', 'plurality', 'instant_runoff', 'electoral_college']);

/** Este ciclo é decidido nas urnas pelo modelo de voto? */
export function isPopularCycle(registry: Registry, def: CountryDef, cycleId: ElectionCycleId, world: WorldState): boolean {
  if (!(world.countries[def.id]?.partyIds.length)) return false;
  const cyc = def.elections.find((e) => e.id === cycleId);
  if (!cyc) return false;
  if (cycleId === 'lower' || cycleId === 'upper') return true;
  return EXECUTIVE_POPULAR.has(cyc.system);
}

function campaignOf(state: CountryState, cycleId: string): CampaignState | undefined {
  return state.campaigns.find((c) => c.cycle === cycleId);
}

/** Vantagem do governo em regimes não plenamente democráticos. */
export function governmentTilt(registry: Registry, state: CountryState): number {
  const reg = registry.regimes.get(state.regime);
  if (!reg || reg.family === 'democracy') return 0;
  return (1 - reg.electoralCompetitiveness) * registry.balance.elections.vote.autocracyTilt;
}

/** Filtro de candidaturas (teocracia): partidos longe demais do governo não concorrem. */
export function excludedParties(world: WorldState, registry: Registry, state: CountryState): Set<string> {
  const out = new Set<string>();
  if (state.regime !== 'theocratic_hybrid') return out;
  const gov = state.government.partyIds[0] ? world.parties[state.government.partyIds[0]] : undefined;
  if (!gov) return out;
  const b = registry.balance.elections;
  for (const p of partiesOf(world, state.id)) if (ideologyDistance(b, gov.ideology, p.ideology) > b.vote.theocraticFilterDistance) out.add(p.id);
  return out;
}

/** Expectativa de voto (sem ruído): base das pesquisas e das decisões de campanha. */
export function expectedPartyShares(world: WorldState, registry: Registry, state: CountryState): Record<string, number> {
  const camp = state.campaigns[0];
  return nationalShares(partyVotesByRegion(world, registry, state, {
    momentum: camp?.momentum ?? {}, excluded: excludedParties(world, registry, state), tilt: governmentTilt(registry, state),
  }));
}

/* ------------------------------------------------------------------ */
/* Cadeiras                                                              */
/* ------------------------------------------------------------------ */

function districts(registry: Registry, regions: readonly RegionVotes[], n: number, rng: Rng | undefined): Votes[] {
  const sd = registry.balance.elections.vote.districtNoise;
  const per = largestRemainder(Object.fromEntries(regions.map((r) => [r.regionId, r.weight])), n);
  const out: Votes[] = [];
  for (const r of regions) {
    for (let i = 0; i < (per[r.regionId] ?? 0); i++) {
      const v: Record<string, number> = {};
      for (const [k, s] of Object.entries(r.shares)) v[k] = s * (rng ? Math.exp(rng.normal(0, sd)) : 1);
      out.push(v);
    }
  }
  return out;
}

/** Segundo turno distrital: eleitores dos eliminados vão ao mais próximo ideologicamente (70%). */
function runoffTransfer(world: WorldState, registry: Registry, d: Votes, a: string, c: string): Votes {
  const b = registry.balance.elections;
  const out: Record<string, number> = { [a]: d[a] ?? 0, [c]: d[c] ?? 0 };
  for (const [k, v] of Object.entries(d)) {
    if (k === a || k === c) continue;
    const da = ideologyDistance(b, world.parties[k]!.ideology, world.parties[a]!.ideology);
    const dc = ideologyDistance(b, world.parties[k]!.ideology, world.parties[c]!.ideology);
    out[da <= dc ? a : c]! += v * 0.7;
    out[da <= dc ? c : a]! += v * 0.1;
  }
  return out;
}

function scaleTo(seats: Seats, total: number): Seats {
  const n = Object.values(seats).reduce((x, y) => x + y, 0);
  return n === total ? seats : largestRemainder(seats, total);
}

export function chamberSeats(world: WorldState, registry: Registry, def: CountryDef, state: CountryState, system: ElectoralSystem, total: number, regions: readonly RegionVotes[], rng: Rng | undefined): Seats {
  const rules = registry.balance.elections.rules;
  const nat = nationalShares(regions);
  const method = rules.method[system] ?? 'dhondt';
  const threshold = rules.threshold[system] ?? 0;
  const nd = (share: number) => Math.max(1, Math.min(rules.maxDistricts, Math.round(total * share)));
  switch (system) {
    case 'plurality': return scaleTo(districtPlurality(districts(registry, regions, nd(1), rng)), total);
    case 'two_round': {
      const ds = districts(registry, regions, nd(1), rng);
      return scaleTo(districtTwoRound(ds, (i, a, c) => runoffTransfer(world, registry, ds[i]!, a, c)), total);
    }
    case 'open_list_pr':
    case 'closed_list_pr': {
      const mags = largestRemainder(Object.fromEntries(regions.map((r) => [r.regionId, r.weight])), total);
      return listPR(regions.map((r) => ({ votes: r.shares, magnitude: mags[r.regionId] ?? 0 })), method, threshold);
    }
    case 'mixed_member_proportional': {
      const share = rules.districtShare[system] ?? 0.5;
      const wins = scaleTo(districtPlurality(districts(registry, regions, nd(share), rng)), Math.round(total * share));
      return mixedMemberProportional(nat, wins, total, threshold, method, rules.mmpOverhang);
    }
    case 'parallel_mixed': {
      const share = rules.districtShare[system] ?? 0.6;
      const dSeats = Math.round(total * share);
      const wins = scaleTo(districtPlurality(districts(registry, regions, nd(share), rng)), dSeats);
      return parallelMixed(wins, nat, total - dSeats, threshold, method);
    }
    case 'party_selectorate': {
      const ruling = state.government.partyIds[0] ?? partiesOf(world, def.id)[0]?.id;
      return ruling ? { [ruling]: total } : {};
    }
    case 'appointed': {
      const gov = state.government.partyIds;
      return gov.length ? largestRemainder(Object.fromEntries(gov.map((g) => [g, Math.max(1, state.chambers.lower?.seats[g] ?? 1)])), total) : {};
    }
    case 'indirect': return state.chambers.lower ? largestRemainder(state.chambers.lower.seats, total) : largestRemainder(nat, total);
    default: return largestRemainder(nat, total);
  }
}

/** Câmara alta renovada por partes: só a fração em disputa muda. */
function staggeredUpper(world: WorldState, registry: Registry, def: CountryDef, state: CountryState, regions: readonly RegionVotes[], rng: Rng): Seats {
  const up = def.legislature.upper!;
  const cyc = def.elections.find((e) => e.id === 'upper')!;
  const frac = clamp(cyc.intervalYears / Math.max(cyc.intervalYears, cyc.termYears), 0.2, 1);
  const contested = Math.max(regions.length, Math.round(up.seats * frac));
  const prev = state.chambers.upper?.seats ?? {};
  const kept = largestRemainder(prev, up.seats - contested);
  const won = scaleTo(districtPlurality(districts(registry, regions, Math.min(contested, registry.balance.elections.rules.maxDistricts), rng)), contested);
  const out: Seats = { ...kept };
  for (const [k, v] of Object.entries(won)) out[k] = (out[k] ?? 0) + v;
  void world;
  return out;
}

/* ------------------------------------------------------------------ */
/* Candidatos                                                            */
/* ------------------------------------------------------------------ */

const NOMINEE_ROLES = new Set(['head_of_state', 'head_of_government', 'vice_president', 'minister', 'legislator', 'governor', 'party_leader', 'local_politician', 'businessperson', 'lawyer', 'academic', 'activist', 'union_leader', 'journalist', 'diplomat', 'civil_servant', 'chief_of_staff']);

/** Escolhe o candidato de cada partido ao Executivo (primária, convenção, direção). */
export function chooseNominees(host: ElectionHost, def: CountryDef, state: CountryState, expected: Record<string, number>, officeId = 'head_of_state'): Record<string, string> {
  const { world: w, registry: r, turn: t } = host.ctx;
  const office = r.offices.get(officeId)!;
  const W = r.world.weeksPerYear;
  const seat = w.offices[seatKey(def.id, officeId, 0)];
  const incumbent = seat?.holderId ? w.characters[seat.holderId] : undefined;
  const targetRank = r.roles.get(office.role)!.rank;
  const parties = ranking(expected).filter((id) => (expected[id] ?? 0) >= 0.03).slice(0, 6);
  if (parties.length < 2) parties.splice(0, parties.length, ...ranking(expected).slice(0, 2));
  const sel = r.leaderSelectionByCountry.get(def.id) ?? 'convention';
  const rng = host.rng('nominee', def.id, officeId);
  const byParty = new Map<string, Character[]>();
  for (const c of host.pool.byCountry.get(def.id) ?? []) {
    if (!c.partyId || !c.alive || host.pool.busy.has(c.id)) continue;
    if (!NOMINEE_ROLES.has(c.role) || !meetsAge(r, c, office, t) || ageYears(c, t, W) > 82) continue;
    // Quem já ocupa cargo de hierarquia igual ou maior não disputa (o chefe de Estado não vira premiê).
    if (c.id !== incumbent?.id && (r.roles.get(c.role)?.rank ?? 0) >= targetRank) continue;
    if (c.id === w.playerId && !w.player?.candidacies.some((x) => x.officeId === officeId)) continue;
    const l = byParty.get(c.partyId); if (l) l.push(c); else byParty.set(c.partyId, [c]);
  }
  // Jogador candidato: o partido dele entra na disputa; se lidera o partido, é o cabeça de chapa.
  const me = w.playerId ? w.characters[w.playerId] : undefined;
  const playerRuns = !!me?.alive && me.countryId === def.id && !!me.partyId && !!w.player?.candidacies.some((x) => x.officeId === officeId) && !host.pool.busy.has(me.id);
  if (playerRuns && !parties.includes(me!.partyId!)) parties.push(me!.partyId!);
  const out: Record<string, string> = {};
  const taken = new Set<string>();
  for (const pid of parties) {
    if (playerRuns && me!.partyId === pid && w.parties[pid]?.leaderId === me!.id) { out[pid] = me!.id; taken.add(me!.id); continue; }
    if (incumbent?.alive && incumbent.partyId === pid && seat && host.termLimitOk(seat) && incumbent.id !== w.playerId) { out[pid] = incumbent.id; taken.add(incumbent.id); continue; }
    const leader = w.parties[pid]?.leaderId ? w.characters[w.parties[pid]!.leaderId!] : undefined;
    const pool = (byParty.get(pid) ?? []).filter((c) => !taken.has(c.id) && !(incumbent && c.id === incumbent.id && seat && !host.termLimitOk(seat)));
    if (!pool.length) continue;
    const score = (c: Character) => {
      const base = sel === 'primary' ? c.popularity * 0.6 + c.notoriety * 0.5 + c.attributes.charisma * 0.3
        : sel === 'leadership' || sel === 'politburo' ? c.attributes.articulation * 0.5 + c.tier * 12 + (leader ? getRelation(leader, c.id).opinion * 0.3 : 0)
        : c.notoriety * 0.5 + c.popularity * 0.3 + c.attributes.articulation * 0.3 + c.tier * 6;
      return base + (c.id === leader?.id ? 8 : 0) + rng.range(0, 12) + playerBonus(w, r, c, officeId, t);
    };
    const best = pool.reduce((a, c) => (score(c) > score(a) || (score(c) === score(a) && c.id < a.id) ? c : a));
    out[pid] = best.id; taken.add(best.id);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Legisladores: quem ocupa as cadeiras representativas                   */
/* ------------------------------------------------------------------ */

function fillLegislators(host: ElectionHost, def: CountryDef, system: ElectoralSystem, seats: Seats, rng: Rng): void {
  const { world: w, registry: r, turn: t } = host.ctx;
  const office = r.offices.get('legislator')!;
  const list = seatsOf(w, def.id, 'legislator');
  if (!list.length) return;
  const rep = largestRemainder(seats, list.length);
  const closed = system === 'closed_list_pr' || system === 'party_selectorate' || system === 'appointed';
  const incumbents = new Set(list.map((s) => s.holderId).filter((x): x is string => !!x));
  const byParty = new Map<string, Character[]>();
  for (const c of host.pool.byCountry.get(def.id) ?? []) {
    if (!c.partyId || !c.alive || (host.pool.busy.has(c.id) && !incumbents.has(c.id))) continue;
    const isInc = incumbents.has(c.id);
    if (!isInc && !['legislator', 'local_politician', 'party_leader', 'lawyer', 'businessperson', 'union_leader', 'activist', 'academic', 'journalist', 'civil_servant', 'clergy', 'military_officer'].includes(c.role)) continue;
    if (!meetsAge(r, c, office, t)) continue;
    if (c.id === w.playerId && !w.player?.candidacies.some((x) => x.officeId === 'legislator')) continue;
    const l = byParty.get(c.partyId); if (l) l.push(c); else byParty.set(c.partyId, [c]);
  }
  const winners: Character[] = [];
  for (const pid of Object.keys(rep).sort()) {
    const k = rep[pid]!;
    if (k <= 0) continue;
    const leader = w.parties[pid]?.leaderId ? w.characters[w.parties[pid]!.leaderId!] : undefined;
    const score = (c: Character) => (closed
      ? selectorateScore(c, rng) + (leader ? getRelation(leader, c.id).opinion * 0.2 : 0)
      : electoralScore(c, rng)) + (incumbents.has(c.id) ? 15 : 0) + playerBonus(w, r, c, 'legislator', t);
    const ranked = (byParty.get(pid) ?? []).map((c) => ({ c, s: score(c) })).sort((a, b) => b.s - a.s || (a.c.id < b.c.id ? -1 : 1)).map((x) => x.c);
    for (let i = 0; i < k; i++) {
      if (ranked[i]) winners.push(ranked[i]!);
      else {
        const o = generateOutsider(w, r, list[0]!, t, host.rng('outsider', def.id, pid, i));
        o.partyId = pid;
        winners.push(o);
      }
    }
  }
  const winSet = new Set(winners.map((c) => c.id));
  const remaining = winners.filter((c) => !list.some((s) => s.holderId === c.id));
  for (const seat of list) {
    if (seat.holderId && winSet.has(seat.holderId)) host.schedule(seat, w.characters[seat.holderId]!, 'reeleição');
    else {
      const nx = remaining.shift();
      if (nx) host.schedule(seat, nx, 'eleição');
    }
  }
}

/* ------------------------------------------------------------------ */
/* Eleição de um ciclo                                                    */
/* ------------------------------------------------------------------ */

function record(state: CountryState, rec: ElectionRecord): void {
  state.results.push(rec);
  if (state.results.length > 8) state.results.splice(0, state.results.length - 8);
}

function topShares(shares: Record<string, number>, n = 6): Record<string, number> {
  return Object.fromEntries(ranking(shares).slice(0, n).map((k) => [k, round(shares[k]!, 4)]));
}

export function holdElection(host: ElectionHost, def: CountryDef, state: CountryState, cycleId: ElectionCycleId): void {
  const { world: w, registry: r, turn: t } = host.ctx;
  const cyc = def.elections.find((e) => e.id === cycleId)!;
  const camp = campaignOf(state, cycleId);
  const rng = host.rng('election', def.id, cycleId);
  const regions = partyVotesByRegion(w, r, state, {
    rng, momentum: camp?.momentum ?? {}, excluded: excludedParties(w, r, state), tilt: governmentTilt(r, state),
  });
  if (!regions.length) return;
  const nat = nationalShares(regions);
  const order = ranking(nat);
  const margin = (nat[order[0]!] ?? 0) - (nat[order[1]!] ?? 0);
  const to = round(turnout(r, state, margin), 3);
  const salience = state.lod === 'A' ? 0.85 : state.lod === 'B' ? 0.6 : 0.4;

  if (cycleId === 'lower' || cycleId === 'upper') {
    const ch = cycleId === 'lower' ? def.legislature.lower : def.legislature.upper;
    if (!ch) return;
    const seats = cycleId === 'upper' && ch.electoral === 'plurality_staggered'
      ? staggeredUpper(w, r, def, state, regions, rng)
      : chamberSeats(w, r, def, state, ch.electoral, ch.seats, regions, rng);
    const total = Object.values(seats).reduce((a, b) => a + b, 0);
    state.chambers[cycleId] = { total, seats, electedTurn: t };
    if (cycleId === 'lower') for (const p of partiesOf(w, def.id)) p.lastShare = round(nat[p.id] ?? 0, 4);
    record(state, { turn: t, cycle: cycleId, system: ch.electoral, turnout: to, shares: topShares(nat, 10), seats, winnerId: null, winnerPartyId: null, rounds: 1 });
    host.ctx.emit({ type: 'election.result', countryId: def.id, salience, data: { cycle: cycleId, system: ch.electoral, turnout: to, shares: topShares(nat, 5), seats: topShares(seats, 6) } });
    if (cycleId === 'lower') {
      fillLegislators(host, def, ch.electoral, seats, rng);
      afterLowerElection(host, def, state, seats);
    }
  } else {
    executiveElection(host, def, state, cycleId, cyc.system, regions, camp, to, salience, rng);
  }
  // Campanha encerrada: parte do embalo fica na marca.
  if (camp) {
    for (const [pid, m] of Object.entries(camp.momentum)) { const p = w.parties[pid]; if (p) p.brand += 0.15 * m; }
    state.campaigns = state.campaigns.filter((c) => c !== camp);
  }
  playerResults(host, def, cycleId);
}

/** Depois da câmara baixa: maioria parlamentar escolhe o chefe de governo (ou força coabitação). */
function afterLowerElection(host: ElectionHost, def: CountryDef, state: CountryState, seats: Seats): void {
  const { world: w, registry: r, turn: t } = host.ctx;
  const b = r.balance.elections;
  const total = Object.values(seats).reduce((a, x) => a + x, 0);
  const pos = (id: string) => { const i = w.parties[id]!.ideology; return i.economic + 0.5 * i.social + 0.3 * i.national; };
  const sel = def.headOfGovernment?.selection;
  if (sel === 'voto_parlamentar') {
    const coal = formCoalition(Object.entries(seats).map(([id, s]) => ({ id, seats: s, position: pos(id), isolated: w.parties[id]!.isolated })), total);
    if (!coal.formateur) return;
    state.government = { partyIds: coal.parties, majority: coal.majority };
    const seat = w.offices[seatKey(def.id, 'head_of_government', 0)];
    if (!seat) return;
    const holder = seat.holderId ? w.characters[seat.holderId] : undefined;
    if (holder?.alive && holder.partyId === coal.formateur && holder.id !== w.playerId) { host.schedule(seat, holder, 'recondução'); return; }
    const camp = state.campaigns.find((c) => c.cycle === 'lower');
    const hogRank = r.roles.get(r.offices.get('head_of_government')!.role)!.rank;
    const campNominee = camp?.nominees[coal.formateur];
    const stillOk = campNominee && (r.roles.get(w.characters[campNominee]!.role)?.rank ?? 0) < hogRank;
    const nominee = (stillOk ? campNominee : undefined) ?? chooseNominees(host, def, state, { [coal.formateur]: 1, ...Object.fromEntries(Object.keys(seats).filter((k) => k !== coal.formateur).map((k) => [k, 0])) }, 'head_of_government')[coal.formateur];
    const c = nominee ? w.characters[nominee] : undefined;
    if (c?.alive && !host.pool.busy.has(c.id)) {
      host.schedule(seat, c, 'voto parlamentar');
      host.ctx.emit({ type: 'election.government_formed', countryId: def.id, salience: 0.7, data: { partyIds: coal.parties, majority: coal.majority, headId: c.id, name: displayName(c) } });
    }
    return;
  }
  // Semipresidencialismo: se o primeiro-ministro perdeu a maioria, o presidente nomeia outro (coabitação).
  if (def.headOfGovernment && r.regimes.get(state.regime)?.executive.confidence !== 'none') {
    const coal = formCoalition(Object.entries(seats).map(([id, s]) => ({ id, seats: s, position: pos(id), isolated: w.parties[id]!.isolated })), total);
    if (!coal.formateur) return;
    state.government = { partyIds: coal.parties, majority: coal.majority };
    const seat = w.offices[seatKey(def.id, 'head_of_government', 0)];
    const pm = seat?.holderId ? w.characters[seat.holderId] : undefined;
    if (seat && pm && (!pm.partyId || !coal.parties.includes(pm.partyId))) host.vacate(seat, 'nova maioria parlamentar');
    return;
  }
  // Presidencialismo: o governo mantém o partido do presidente e busca maioria.
  const head = w.offices[seatKey(def.id, 'head_of_state', 0)]?.holderId;
  const hp = head ? w.characters[head]?.partyId ?? null : null;
  state.government = governmentAround(w, r, def.id, hp);
  void t; void b;
}

function executiveElection(host: ElectionHost, def: CountryDef, state: CountryState, cycleId: ElectionCycleId, system: ElectoralSystem, regions: readonly RegionVotes[], camp: CampaignState | undefined, to: number, salience: number, rng: Rng): void {
  const { world: w, registry: r, turn: t } = host.ctx;
  const officeId = cycleId === 'executive' && def.headOfGovernment?.selection === 'eleicao_direta' && def.headOfState.selection !== 'eleicao_direta' && def.executiveElectoral !== 'electoral_college' ? 'head_of_government' : 'head_of_state';
  const seat = w.offices[seatKey(def.id, officeId, 0)];
  if (!seat) return;
  const nat = nationalShares(regions);
  let nominees = camp && Object.keys(camp.nominees).length ? { ...camp.nominees } : chooseNominees(host, def, state, nat, officeId);
  // Indicados que morreram ou assumiram outro posto saem; quem desistiu também.
  nominees = Object.fromEntries(Object.entries(nominees).filter(([pid, id]) => w.characters[id]?.alive && !host.pool.busy.has(id) && !(camp && camp.alliances[pid])));
  let contenders: Contender[] = Object.entries(nominees).map(([partyId, characterId]) => ({ partyId, characterId }));
  if (!contenders.length) return;
  const alliances = camp?.alliances ?? {};
  const votes = (cs: readonly Contender[]) => candidateVotesByRegion(w, r, regions, cs, alliances);
  const first = votes(contenders);
  const firstNat = nationalShares(first);
  let winner: string | null = null;
  let rounds = 1;
  switch (system) {
    case 'two_round': {
      const res = twoRound(firstNat, (a, b) => nationalShares(votes(contenders.filter((c) => c.characterId === a || c.characterId === b))));
      winner = res.winner; rounds = res.rounds.length;
      break;
    }
    case 'instant_runoff': {
      const res = instantRunoff(contenders.map((c) => c.characterId), (rem) => nationalShares(votes(contenders.filter((c) => rem.includes(c.characterId)))));
      winner = res.winner; rounds = res.rounds.length;
      break;
    }
    case 'electoral_college': {
      const regs = r.regionsByCountry.get(def.id) ?? [];
      const states = first.map((rv) => ({ id: rv.regionId, electors: regs.find((x) => x.id === rv.regionId)?.electors ?? 1, votes: rv.shares }));
      const res = electoralCollege(states);
      winner = res.winner;
      if (!winner) {
        // Sem maioria: a câmara baixa decide (o partido com mais cadeiras entre os três primeiros).
        const top3 = ranking(res.electors).slice(0, 3);
        const lower = state.chambers.lower?.seats ?? {};
        winner = top3.sort((a, b) => (lower[w.characters[b]!.partyId ?? ''] ?? 0) - (lower[w.characters[a]!.partyId ?? ''] ?? 0))[0] ?? null;
      }
      break;
    }
    default: winner = plurality(firstNat);
  }
  contenders = contenders.filter((c) => c.characterId === winner);
  const wc = winner ? w.characters[winner] : undefined;
  record(state, { turn: t, cycle: cycleId, system, turnout: to, shares: topShares(firstNat), seats: null, winnerId: winner, winnerPartyId: wc?.partyId ?? null, rounds });
  host.ctx.emit({
    type: 'election.result', countryId: def.id, salience: Math.min(1, salience + 0.1),
    data: { cycle: cycleId, system, turnout: to, shares: topShares(firstNat, 5), winnerId: winner, winner: wc ? displayName(wc) : null, rounds },
  });
  if (!wc) return;
  const incumbent = seat.holderId === wc.id;
  host.schedule(seat, wc, incumbent ? 'reeleição' : 'eleição');
  // Coalizão da campanha: o partido do eleito e quem o apoiou; o resto busca maioria.
  const allies = Object.entries(alliances).filter(([, to2]) => to2 === wc.partyId).map(([from]) => from);
  const gov = governmentAround(w, r, def.id, wc.partyId);
  state.government = { partyIds: [...new Set([...(wc.partyId ? [wc.partyId] : []), ...allies, ...gov.partyIds])], majority: gov.majority };
  // Apoio em campanha cria dívida política (SPEC §12.4: coligação com conta para a posse).
  for (const from of allies) {
    const l = w.parties[from]?.leaderId ? w.characters[w.parties[from]!.leaderId!] : undefined;
    if (!l?.alive || l.id === wc.id) continue;
    createFavor(w, r, t, { creditorId: l.id, debtorId: wc.id, weight: 'large', origin: { type: 'coligação', description: `apoio de ${w.parties[from]!.short} na eleição` }, visibility: 'public' });
    host.ctx.emit({ type: 'campaign.alliance_debt', countryId: def.id, salience: 0.3, data: { creditorId: l.id, debtorId: wc.id, partyId: from } });
  }
  void rng;
}

function playerResults(host: ElectionHost, def: CountryDef, cycleId: ElectionCycleId): void {
  const { world: w, registry: r } = host.ctx;
  const p = w.player;
  const me = w.playerId ? w.characters[w.playerId] : undefined;
  if (!p || !me || me.countryId !== def.id) return;
  for (const cand of [...p.candidacies]) {
    const office = r.offices.get(cand.officeId);
    if (!office) continue;
    const cyc = cand.officeId === 'legislator' ? 'lower' : cand.officeId === 'head_of_state' || cand.officeId === 'head_of_government' ? (def.elections.some((e) => e.id === 'executive') ? 'executive' : 'headOfState') : null;
    if (cyc !== cycleId && !(cand.officeId === 'head_of_government' && cycleId === 'lower')) continue;
    const won = seatsOf(w, def.id, office.id).some((s) => s.electId === me.id || (s.holderId === me.id && s.electId === null));
    p.candidacies = p.candidacies.filter((c) => c !== cand);
    host.ctx.emit({ type: 'player.election_result', countryId: def.id, salience: 0.9, data: { officeId: office.id, won, characterId: me.id } });
  }
}
