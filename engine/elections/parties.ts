/**
 * Partidos vivos (SPEC §12.1): criação a partir dos dados, calibragem da
 * marca, filiação dos políticos, liderança, trocas de partido e deriva do
 * eleitorado. Composição inicial das câmaras e do governo.
 */
import { clamp, round } from '../core/math.ts';
import { deriveRng, type Rng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import { largestRemainder } from './systems.ts';
import { chamberSeats } from './run.ts';
import type { Character, CountryState, PartyState, WorldState } from '../state/types.ts';
import type { Ideology } from '../schema/characters.ts';
import { ideologyDistance, nationalShares, partyVotesByRegion } from './vote.ts';
import { Phase, type SimSystem, type SystemContext } from '../sim/pipeline.ts';
import { addCharacter, ageYears, displayName, generateCharacter } from '../social/characters.ts';
import { getRelation } from '../social/relations.ts';

const NON_PARTISAN_ROLES = new Set(['judge', 'central_banker', 'military_officer', 'clergy', 'student', 'retired', 'private']);

export function partiesOf(world: WorldState, countryId: string): PartyState[] {
  return (world.countries[countryId]?.partyIds ?? []).map((id) => world.parties[id]!).filter((p) => p.dissolvedTurn === null);
}

export function membersOf(world: WorldState, partyId: string): Character[] {
  const p = world.parties[partyId];
  if (!p) return [];
  return Object.values(world.characters).filter((c) => c.alive && c.partyId === partyId);
}

/** Partido mais compatível com uma ideologia (proximidade + tamanho). */
export function bestPartyFor(world: WorldState, registry: Registry, countryId: string, ideo: Ideology, rng?: Rng): PartyState | undefined {
  const b = registry.balance.elections;
  const ps = partiesOf(world, countryId);
  if (!ps.length) return undefined;
  const score = (p: PartyState) => -4 * ideologyDistance(b, ideo, p.ideology) + Math.log(Math.max(0.01, p.lastShare)) + (rng ? rng.range(0, 0.6) : 0);
  return ps.reduce((best, p) => (score(p) > score(best) ? p : best));
}

export function joinParty(world: WorldState, c: Character, partyId: string | null): void {
  const prev = c.partyId ? world.parties[c.partyId] : undefined;
  if (prev && prev.leaderId === c.id && prev.id !== partyId) prev.leaderId = null;
  c.partyId = partyId;
}

/** Sigla a partir das iniciais das palavras relevantes do nome. */
function initials(name: string): string {
  const stop = new Set(['de', 'da', 'do', 'dos', 'das', 'e', 'the', 'of', 'and']);
  return name.split(/\s+/).filter((x) => x && !stop.has(x.toLowerCase())).map((x) => x[0]!.toUpperCase()).join('').slice(0, 6) || 'NP';
}

/**
 * Funda um partido novo (marca fraca: começa abaixo da média do país) com o
 * fundador como líder. Puro em relação ao acaso: o chamador decide o nome.
 */
export function foundParty(world: WorldState, registry: Registry, founder: Character, name: string, turn: number): PartyState {
  const state = world.countries[founder.countryId]!;
  const fb = registry.balance.elections.parties.found;
  const existing = partiesOf(world, state.id);
  const meanBrand = existing.length ? existing.reduce((a, p) => a + p.brand, 0) / existing.length : 0;
  let short = initials(name);
  const taken = new Set(existing.map((p) => p.short));
  for (let i = 2; taken.has(short); i++) short = `${initials(name)}${i}`;
  const id = `${state.id}.p${world.nextPartySeq++}`;
  const p: PartyState = {
    id, countryId: state.id, name, short, ideology: { ...founder.ideology },
    brand: round(meanBrand + fb.brand, 4), brandBase: round(meanBrand + fb.brand, 4), leaderId: founder.id, leaderSinceTurn: turn,
    factions: [], isolated: false, funds: round(Math.min(founder.wealth, fb.wealthK) * 0.5, 1),
    foundedTurn: turn, founderId: founder.id, dissolvedTurn: null, lastShare: 0,
  };
  world.parties[id] = p;
  state.partyIds.push(id);
  joinParty(world, founder, id);
  return p;
}

/** Ajusta as marcas para que a expectativa de voto reproduza a votação dos dados. */
export function calibrateBrands(world: WorldState, registry: Registry, state: CountryState, targets: Record<string, number>): void {
  const ids = state.partyIds;
  if (ids.length < 2) return;
  const tsum = ids.reduce((a, id) => a + Math.max(0.002, targets[id] ?? 0), 0);
  for (let it = 0; it < registry.balance.elections.vote.calibrationIterations; it++) {
    const sh = nationalShares(partyVotesByRegion(world, registry, state));
    for (const id of ids) {
      const t = Math.max(0.002, targets[id] ?? 0) / tsum;
      world.parties[id]!.brand += 0.8 * Math.log(t / Math.max(1e-6, sh[id] ?? 1e-6));
    }
  }
  for (const id of ids) { const p = world.parties[id]!; p.brand = round(p.brand, 4); p.brandBase = p.brand; }
}

/** Escolhe o líder do partido conforme a regra interna do país. */
export function chooseLeader(world: WorldState, registry: Registry, p: PartyState, turn: number, rng: Rng, allMembers?: readonly Character[]): Character | undefined {
  const W = registry.world.weeksPerYear;
  const everyone = (allMembers ?? membersOf(world, p.id)).filter((c) => c.alive && c.id !== world.playerId);
  const members = everyone.filter((c) => ageYears(c, turn, W) >= 25 && c.tier >= 1);
  const pool = members.length ? members : everyone;
  if (!pool.length) return undefined;
  const sel = registry.leaderSelectionByCountry.get(p.countryId) ?? 'convention';
  const prev = p.leaderId ? world.characters[p.leaderId] : undefined;
  const score = (c: Character) => {
    switch (sel) {
      case 'primary': return c.popularity * 0.5 + c.notoriety * 0.4 + c.attributes.charisma * 0.3 + rng.range(0, 15);
      case 'members': return c.attributes.oratory * 0.4 + c.attributes.charisma * 0.3 + c.notoriety * 0.3 + rng.range(0, 15);
      case 'politburo':
      case 'leadership': return c.attributes.articulation * 0.5 + c.tier * 10 + (prev ? getRelation(prev, c.id).opinion * 0.3 : 0) + c.attributes.coldness * 0.2 + rng.range(0, 10);
      default: return c.attributes.articulation * 0.5 + c.notoriety * 0.3 + c.tier * 6 + rng.range(0, 15);
    }
  };
  return pool.reduce((best, c) => (score(c) > score(best) || (score(c) === score(best) && c.id < best.id) ? c : best));
}

/**
 * Partido relevante sem quadros no elenco: surge um(a) dirigente de fora
 * (sociedade civil, notoriedade média), filiado(a) e já na liderança.
 */
export function outsiderLeader(world: WorldState, registry: Registry, p: PartyState, turn: number, rng: Rng): Character | undefined {
  if (p.lastShare < registry.balance.elections.parties.outsiderLeaderMinShare) return undefined;
  const c = addCharacter(world, generateCharacter(world, registry, { countryId: p.countryId, role: 'activist', turn, rng, age: rng.range(40, 66) }));
  c.partyId = p.id;
  for (const ax of ['economic', 'social', 'national'] as const) c.ideology[ax] = round(clamp(p.ideology[ax] + rng.normal(0, 0.1), -1, 1), 3);
  c.notoriety = round(clamp(30 + 60 * p.lastShare + rng.range(0, 15), 0, 100), 2);
  c.popularity = round(clamp(rng.normal(45, 8), 10, 90), 2);
  return c;
}

/** Composição de uma câmara a partir de frações nacionais (sem ruído). */
export function seatsFromShares(shares: Record<string, number>, total: number): Record<string, number> {
  return largestRemainder(shares, total);
}

export function initializeParties(world: WorldState, registry: Registry): void {
  const b = registry.balance.elections;
  const byCountry = new Map<string, Character[]>();
  for (const c of Object.values(world.characters)) {
    if (!c.alive) continue;
    const l = byCountry.get(c.countryId); if (l) l.push(c); else byCountry.set(c.countryId, [c]);
  }
  for (const def of registry.countries) {
    const state = world.countries[def.id]!;
    const resolved = registry.partiesByCountry.get(def.id) ?? [];
    if (!resolved.length) continue;
    for (const rp of resolved) {
      world.parties[rp.id] = {
        id: rp.id, countryId: def.id, name: rp.name, short: rp.short, ideology: { ...rp.ideology },
        brand: 0, brandBase: 0, leaderId: null, leaderSinceTurn: 0, factions: rp.factions.map((f) => ({ ...f })), isolated: rp.isolated,
        funds: round(def.economy.gdpUsdBn * 0.5 * rp.share, 1), foundedTurn: 0, founderId: null, dissolvedTurn: null, lastShare: rp.share,
      };
      state.partyIds.push(rp.id);
      world.nextPartySeq++;
    }
    // Eleitorado: média das ideologias ponderada pela votação.
    const tot = resolved.reduce((a, p) => a + p.share, 0) || 1;
    for (const ax of ['economic', 'social', 'national'] as const) state.electorate[ax] = round(resolved.reduce((a, p) => a + p.ideology[ax] * p.share, 0) / tot, 3);
    // Filiação: políticos quase sempre; parte da sociedade civil.
    const rng = deriveRng(world.seed, 'parties.init', def.id);
    for (const c of byCountry.get(def.id) ?? []) {
      if (!wantsParty(registry, c, rng)) continue;
      c.partyId = bestPartyFor(world, registry, def.id, c.ideology, rng)?.id ?? null;
    }
    // Chefes do Executivo: partido mais próximo entre os maiores (governo inicial).
    const idx = membersIndex(world, def.id, byCountry.get(def.id) ?? []);
    for (const p of partiesOf(world, def.id)) {
      p.leaderId = (chooseLeader(world, registry, p, world.turn, rng, idx.get(p.id) ?? []) ?? outsiderLeader(world, registry, p, world.turn, rng))?.id ?? null;
    }
    // Marcas calibradas já com os líderes: a votação inicial reproduz os dados.
    calibrateBrands(world, registry, state, Object.fromEntries(resolved.map((p) => [p.id, p.share])));
    // Câmaras iniciais: o sistema eleitoral do país aplicado à votação dos dados.
    const regions = partyVotesByRegion(world, registry, state);
    const crng = deriveRng(world.seed, 'parties.chambers', def.id);
    const lower = def.legislature.lower;
    const ls = chamberSeats(world, registry, def, state, lower.electoral, lower.seats, regions, crng);
    state.chambers.lower = { total: Object.values(ls).reduce((a, x) => a + x, 0), seats: ls, electedTurn: 0 };
    const up = def.legislature.upper;
    if (up) {
      const sys = up.electoral === 'plurality_staggered' ? 'plurality' : up.electoral;
      const us = chamberSeats(world, registry, def, state, sys, up.seats, regions, crng);
      state.chambers.upper = { total: Object.values(us).reduce((a, x) => a + x, 0), seats: us, electedTurn: 0 };
    }
    setInitialGovernment(world, registry, def.id);
  }
  void b;
}

function wantsParty(registry: Registry, c: Character, rng: Rng): boolean {
  if (NON_PARTISAN_ROLES.has(c.role)) return false;
  const kind = registry.roles.get(c.role)?.kind;
  const pb = registry.balance.elections.parties;
  if (kind === 'political') return rng.chance(pb.politicianMembership);
  if (pb.membershipRoles.includes(c.role)) return rng.chance(pb.civilMembership);
  return false;
}

/** Governo inicial: partido do chefe do Executivo + aliados contíguos até a maioria. */
export function setInitialGovernment(world: WorldState, registry: Registry, countryId: string): void {
  const def = registry.countryById.get(countryId)!;
  const state = world.countries[countryId]!;
  const headSeat = world.offices[`${countryId}.${def.headOfGovernment ? 'head_of_government' : 'head_of_state'}.0`];
  const head = headSeat?.holderId ? world.characters[headSeat.holderId] : undefined;
  let headParty = head?.partyId ?? null;
  if (head && !headParty && partiesOf(world, countryId).length) {
    // O chefe do Executivo dos dados entra no maior partido próximo dele.
    const ps = partiesOf(world, countryId).filter((p) => p.lastShare >= 0.1);
    const near = (ps.length ? ps : partiesOf(world, countryId)).reduce((best, p) => (ideologyDistance(registry.balance.elections, head.ideology, p.ideology) < ideologyDistance(registry.balance.elections, head.ideology, best.ideology) ? p : best));
    if (!NON_PARTISAN_ROLES.has(head.role)) { head.partyId = near.id; headParty = near.id; }
  }
  state.government = governmentAround(world, registry, countryId, headParty);
}

export function governmentAround(world: WorldState, registry: Registry, countryId: string, headParty: string | null): { partyIds: string[]; majority: boolean } {
  const state = world.countries[countryId]!;
  const ch = state.chambers.lower;
  if (!headParty || !ch) return { partyIds: headParty ? [headParty] : [], majority: false };
  const b = registry.balance.elections;
  const need = Math.floor(ch.total / 2) + 1;
  const head = world.parties[headParty]!;
  const members = [headParty];
  let seats = ch.seats[headParty] ?? 0;
  const others = partiesOf(world, countryId).filter((p) => p.id !== headParty && (ch.seats[p.id] ?? 0) > 0)
    .sort((a, c) => ideologyDistance(b, head.ideology, a.ideology) - ideologyDistance(b, head.ideology, c.ideology) || (a.id < c.id ? -1 : 1));
  for (const p of others) {
    if (seats >= need) break;
    if (p.isolated) continue;
    if (ideologyDistance(b, head.ideology, p.ideology) > 0.6) break;
    members.push(p.id); seats += ch.seats[p.id] ?? 0;
  }
  return { partyIds: members, majority: seats >= need };
}

/* ------------------------------------------------------------------ */
/* Sistema: vida partidária (fase Society)                               */
/* ------------------------------------------------------------------ */

/** Membros vivos por partido (um país). */
export function membersIndex(world: WorldState, countryId: string, people?: readonly Character[]): Map<string, Character[]> {
  const out = new Map<string, Character[]>();
  for (const c of people ?? Object.values(world.characters)) {
    if (!c.alive || !c.partyId || c.countryId !== countryId) continue;
    const l = out.get(c.partyId); if (l) l.push(c); else out.set(c.partyId, [c]);
  }
  return out;
}

function partyLife(ctx: SystemContext): void {
  const { world: w, registry: r, turn: t } = ctx;
  const b = r.balance.elections;
  const W = r.world.weeksPerYear;
  // Pessoas por país, montado uma vez por turno.
  const byCountry = new Map<string, Character[]>();
  for (const c of Object.values(w.characters)) {
    if (!c.alive) continue;
    const l = byCountry.get(c.countryId); if (l) l.push(c); else byCountry.set(c.countryId, [c]);
  }
  for (const { def, state } of ctx.countries()) {
    const ps = partiesOf(w, def.id);
    if (!ps.length) continue;
    const people = byCountry.get(def.id) ?? [];
    let idx: Map<string, Character[]> | undefined;
    const rng = ctx.rng('parties', def.id);
    // Eleitorado deriva devagar em direção ao espírito do tempo.
    for (const ax of ['economic', 'social', 'national'] as const) state.electorate[ax] += (state.zeitgeist[ax] - state.electorate[ax]) * (1 / (W * 30));
    for (const p of ps) {
      p.brand += -b.vote.brandReversion * (p.brand - p.brandBase) + rng.normal(0, b.vote.brandDrift);
      // Liderança: morte, saída do partido ou revisão periódica.
      const l = p.leaderId ? w.characters[p.leaderId] : undefined;
      const review = t - p.leaderSinceTurn >= Math.round(b.parties.leaderReviewYears * W);
      const lost = !l?.alive || l.partyId !== p.id;
      // Sem líder: tenta de novo a cada 13 semanas (partidos sem quadros não travam o turno).
      if ((lost && (p.leaderId !== null || (t - p.leaderSinceTurn) % 13 === 0)) || review) {
        idx ??= membersIndex(w, def.id, people);
        const nl = chooseLeader(w, r, p, t, rng, idx.get(p.id) ?? []) ?? outsiderLeader(w, r, p, t, rng);
        if (!nl) p.leaderId = null;
        if (nl && nl.id !== p.leaderId) {
          p.leaderId = nl.id;
          ctx.emit({ type: 'party.leader_changed', countryId: def.id, salience: 0.35 + 0.4 * p.lastShare, data: { partyId: p.id, characterId: nl.id, name: displayName(nl) } });
        }
        p.leaderSinceTurn = t;
      }
    }
    // Trocas de partido (raras): quem ficou longe da sigla procura outra.
    if (t % 4 === 0) {
      const chance = b.parties.switchChancePerYear * 4 / W;
      for (const c of people) {
        if (c.id === w.playerId || !c.partyId) continue;
        if (!rng.chance(chance)) continue;
        const own = w.parties[c.partyId];
        const best = bestPartyFor(w, r, def.id, c.ideology, rng);
        if (!own || !best || best.id === own.id) continue;
        if (ideologyDistance(b, c.ideology, own.ideology) - ideologyDistance(b, c.ideology, best.ideology) < 0.15) continue;
        if (own.leaderId === c.id) continue;
        c.partyId = best.id;
        ctx.emit({ type: 'party.switched', countryId: def.id, salience: c.tier >= 2 ? 0.5 : 0.25, data: { characterId: c.id, from: own.id, to: best.id } });
      }
    }
    // Quem entra na política sem partido acaba se filiando.
    if (t % 13 === 0) {
      for (const c of people) {
        if (c.partyId || c.id === w.playerId) continue;
        if (r.roles.get(c.role)?.kind !== 'political' || NON_PARTISAN_ROLES.has(c.role)) continue;
        if (rng.chance(b.parties.politicianMembership)) c.partyId = bestPartyFor(w, r, def.id, c.ideology, rng)?.id ?? null;
      }
    }
    for (const p of ps) p.funds = clamp(p.funds, 0, 1e9);
  }
}

export const partyLifeSystem: SimSystem = { id: 'm4.partyLife', phase: Phase.Society, run: partyLife };
