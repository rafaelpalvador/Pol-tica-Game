/**
 * Cargos formais (SPEC §10): assentos por país, forma de acesso e mandato
 * resolvidos a partir do regime, posse, vacância e pools de candidatos.
 * Tudo aqui é função pura sobre o estado; quem chama decide quando.
 */
import type { Rng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import type { AccessMode, LOD } from '../schema/common.ts';
import type { CountryDef, ElectionCycleId } from '../schema/country.ts';
import type { OfficeDef } from '../schema/offices.ts';
import type { Character, OfficeSeat, WorldState } from '../state/types.ts';
import { addCharacter, ageYears, generateCharacter, setRole } from '../social/characters.ts';
import { getRelation } from '../social/relations.ts';

/** Quantos personagens de cada papel um país mantém (cargos = assentos). */
export function seatTargets(registry: Registry, def: CountryDef, lod: LOD): Record<string, number> {
  const counts: Record<string, number> = { ...registry.balance.characters.castByLod[lod] };
  if (!def.headOfGovernment) counts.head_of_government = 0;
  if (!def.viceHeadOfState) counts.vice_president = 0;
  return counts;
}

export function seatKey(countryId: string, officeId: string, n: number): string {
  return `${countryId}.${officeId}.${n}`;
}

const POPULAR = new Set<AccessMode>(['eleicao_direta']);

/** Forma de acesso e mandato do cargo neste país. */
export function officeAccess(registry: Registry, def: CountryDef, office: OfficeDef): { access: AccessMode; termYears: number | null } {
  switch (office.source) {
    case 'head_of_state': return { access: def.headOfState.selection, termYears: def.headOfState.termYears };
    case 'head_of_government': {
      const hog = def.headOfGovernment ?? def.headOfState;
      return { access: hog.selection, termYears: hog.termYears };
    }
    case 'vice_head_of_state':
      return { access: def.viceHeadOfState?.selection === 'nomeacao' ? 'nomeacao' : def.headOfState.selection, termYears: def.headOfState.termYears };
    case 'lower_chamber': {
      const l = def.legislature.lower;
      const access: AccessMode = l.electoral === 'appointed' ? 'nomeacao' : l.electoral === 'party_selectorate' ? 'selecao_partidaria' : 'eleicao_direta';
      return { access, termYears: l.termYears };
    }
    case 'own': return { access: office.access!, termYears: office.termYears ?? null };
  }
  void registry;
}

/** Cargo eletivo popular? (candidatura aberta a qualquer adulto). */
export function isPopularOffice(registry: Registry, def: CountryDef, office: OfficeDef): boolean {
  if (office.source === 'head_of_state' && def.executiveElectoral === 'electoral_college') return true;
  return POPULAR.has(officeAccess(registry, def, office).access);
}

/** Ciclo do calendário que renova este cargo (null = mandato próprio ou sem prazo). */
export function cycleForOffice(def: CountryDef, officeId: string): ElectionCycleId | null {
  const has = (id: ElectionCycleId) => def.elections.some((e) => e.id === id);
  const hosPopular = def.headOfState.selection === 'eleicao_direta' || def.executiveElectoral === 'electoral_college';
  switch (officeId) {
    case 'head_of_state':
    case 'vice_president':
      if (hosPopular && has('executive')) return 'executive';
      if (has('headOfState')) return 'headOfState';
      if (def.headOfState.selection === 'selecao_partidaria' && has('selectorate')) return 'selectorate';
      return null;
    case 'head_of_government': {
      const sel = def.headOfGovernment?.selection;
      if (sel === 'eleicao_direta' && has('executive')) return 'executive';
      if (sel === 'selecao_partidaria' && has('selectorate')) return 'selectorate';
      if (sel === 'voto_parlamentar' && has('lower')) return 'lower';
      return null;
    }
    case 'legislator': return has('lower') ? 'lower' : null;
    default: return null;
  }
}

/** Papéis de onde sai quem ocupa o cargo (o regime pode sobrescrever). */
export function recruitRoles(registry: Registry, def: CountryDef, office: OfficeDef): readonly string[] {
  return def.officeOverrides[office.id]?.recruitFrom ?? registry.roles.get(office.role)?.recruitFrom ?? [];
}

function newSeat(countryId: string, officeId: string, n: number, perfStart: number): OfficeSeat {
  return {
    id: seatKey(countryId, officeId, n), countryId, officeId, seat: n, holderId: null, lastHolderId: null, sinceTurn: null,
    vacantSinceTurn: null, termEndTurn: null, consecutiveTerms: 0, actingId: null, interimUntilTurn: null, electId: null,
    inaugurationTurn: null, performance: perfStart,
  };
}

/** Cria os assentos que faltam no país (idempotente; usado na criação e na promoção de LOD). */
export function ensureSeats(world: WorldState, registry: Registry, countryId: string, turn: number): OfficeSeat[] {
  const def = registry.countryById.get(countryId)!;
  const state = world.countries[countryId]!;
  const targets = seatTargets(registry, def, state.lod);
  const created: OfficeSeat[] = [];
  for (const office of registry.offices.values()) {
    const n = targets[office.role] ?? 0;
    for (let i = 0; i < n; i++) {
      const id = seatKey(countryId, office.id, i);
      if (world.offices[id]) continue;
      const s = newSeat(countryId, office.id, i, registry.balance.offices.performance.start);
      s.vacantSinceTurn = turn;
      world.offices[id] = s;
      created.push(s);
    }
  }
  return created;
}

export function seatsOf(world: WorldState, countryId: string, officeId: string): OfficeSeat[] {
  const out: OfficeSeat[] = [];
  for (let i = 0; ; i++) {
    const s = world.offices[seatKey(countryId, officeId, i)];
    if (!s) return out;
    out.push(s);
  }
}

/** Quem exerce o cargo agora: titular ou interino. */
export function effectiveHolder(world: WorldState, seat: OfficeSeat | undefined): Character | undefined {
  if (!seat) return undefined;
  const h = seat.holderId ? world.characters[seat.holderId] : undefined;
  if (h?.alive) return h;
  const a = seat.actingId ? world.characters[seat.actingId] : undefined;
  return a?.alive ? a : undefined;
}

export function computeTermEnd(world: WorldState, registry: Registry, seat: OfficeSeat, turn: number): number | null {
  const def = registry.countryById.get(seat.countryId)!;
  const cycleId = cycleForOffice(def, seat.officeId);
  if (cycleId) {
    const cycle = world.countries[seat.countryId]!.elections.find((e) => e.id === cycleId);
    if (cycle) return cycle.nextTurn > turn ? cycle.nextTurn : cycle.nextTurn + cycle.intervalWeeks;
  }
  const { termYears } = officeAccess(registry, def, registry.offices.get(seat.officeId)!);
  return termYears ? turn + Math.round(termYears * registry.world.weeksPerYear) : null;
}

export interface InstallOptions {
  /** Mantém o fim de mandato atual (vice que completa o mandato). */
  keepTermEnd?: boolean;
  termEnd?: number | null;
}

/** Posse: o personagem assume o assento (deixando o anterior, se tinha). */
export function installHolder(world: WorldState, registry: Registry, seat: OfficeSeat, c: Character, turn: number, opts: InstallOptions = {}): void {
  if (c.seatId && c.seatId !== seat.id) {
    const other = world.offices[c.seatId];
    if (other?.holderId === c.id) { other.holderId = null; other.lastHolderId = c.id; other.vacantSinceTurn = turn; }
    c.seatId = null;
  }
  // Quem ainda estava no assento sai (fim de mandato).
  if (seat.holderId && seat.holderId !== c.id) vacateSeat(world, registry, seat, turn);
  const office = registry.offices.get(seat.officeId)!;
  // Quem assume aqui desiste de outra posse pendente no país.
  for (const o of registry.offices.values()) {
    for (const s of seatsOf(world, seat.countryId, o.id)) if (s.electId === c.id && s !== seat) { s.electId = null; s.inaugurationTurn = null; }
  }
  if (c.role !== office.role) setRole(world, registry, c, office.role, turn);
  c.seatId = seat.id;
  const continuing = seat.holderId === c.id;
  const prevEnd = seat.termEndTurn;
  seat.holderId = c.id;
  seat.lastHolderId = c.id;
  seat.vacantSinceTurn = null;
  seat.consecutiveTerms = continuing ? seat.consecutiveTerms + 1 : 1;
  if (!continuing) { seat.sinceTurn = turn; seat.performance = registry.balance.offices.performance.start; }
  seat.termEndTurn = opts.termEnd !== undefined ? opts.termEnd
    : opts.keepTermEnd && prevEnd !== null && prevEnd > turn ? prevEnd : computeTermEnd(world, registry, seat, turn);
  seat.actingId = null;
  seat.interimUntilTurn = null;
  seat.electId = null;
  seat.inaugurationTurn = null;
}

/** Para onde vai quem deixa um cargo: a última profissão civil, ou uma coerente com seus atributos. */
export function fallbackRole(registry: Registry, c: Character): string {
  for (let i = c.career.length - 1; i >= 0; i--) {
    const r = c.career[i]!.role;
    const def = registry.roles.get(r);
    if (def?.kind === 'civil' && r !== 'student' && r !== 'chief_of_staff') return r;
  }
  const a = c.attributes;
  const best = (['management', 'articulation', 'oratory', 'intellect', 'charisma'] as const).reduce((x, y) => (a[y] > a[x] ? y : x));
  return { management: 'civil_servant', articulation: 'businessperson', oratory: 'lawyer', intellect: 'academic', charisma: 'journalist' }[best];
}

/** Tira o titular do assento (fim de mandato, exoneração, derrota) e o devolve à vida civil. */
export function vacateSeat(world: WorldState, registry: Registry, seat: OfficeSeat, turn: number): Character | undefined {
  const c = seat.holderId ? world.characters[seat.holderId] : undefined;
  seat.holderId = null;
  seat.vacantSinceTurn = turn;
  if (!c) return undefined;
  seat.lastHolderId = c.id;
  c.seatId = null;
  if (c.alive) setRole(world, registry, c, fallbackRole(registry, c), turn);
  return c;
}

/* ------------------------------------------------------------------ */
/* Pools de candidatos                                                 */
/* ------------------------------------------------------------------ */

export interface PoolIndex {
  byCountry: Map<string, Character[]>;
  /** Favores abertos devidos por X: devedor → credor → quantidade (montado sob demanda). */
  owedBy(debtorId: string): ReadonlyMap<string, number>;
  /** Já escolhidos neste turno ou aguardando posse/interinos: fora dos pools. */
  busy: Set<string>;
  /** +1 se o partido do personagem está no governo do país, −1 se na oposição, 0 sem partido. */
  partyFit(c: Character): number;
}

export function buildPoolIndex(world: WorldState, registry: Registry): PoolIndex {
  const byCountry = new Map<string, Character[]>();
  for (const c of Object.values(world.characters)) {
    if (!c.alive) continue;
    const kind = registry.roles.get(c.role)?.kind;
    if (kind === 'private') continue;
    const l = byCountry.get(c.countryId);
    if (l) l.push(c); else byCountry.set(c.countryId, [c]);
  }
  const busy = new Set<string>();
  for (const s of Object.values(world.offices)) {
    if (s.electId) busy.add(s.electId);
    if (s.actingId) busy.add(s.actingId);
  }
  let owed: Map<string, Map<string, number>> | undefined;
  const EMPTY = new Map<string, number>();
  return {
    byCountry,
    busy,
    partyFit(c) {
      if (!c.partyId) return 0;
      const gov = world.countries[c.countryId]?.government.partyIds ?? [];
      return gov.length === 0 ? 0 : gov.includes(c.partyId) ? 1 : -1;
    },
    owedBy(debtorId) {
      if (!owed) {
        owed = new Map();
        for (const f of Object.values(world.favors)) {
          if (f.status !== 'open') continue;
          let m = owed.get(f.debtorId);
          if (!m) owed.set(f.debtorId, (m = new Map()));
          m.set(f.creditorId, (m.get(f.creditorId) ?? 0) + 1);
        }
      }
      return owed.get(debtorId) ?? EMPTY;
    },
  };
}

export function meetsAge(registry: Registry, c: Character, office: OfficeDef, turn: number): boolean {
  const age = ageYears(c, turn, registry.world.weeksPerYear);
  return age >= office.minAge && (office.mandatoryRetirementAge === undefined || age < office.mandatoryRetirementAge);
}

/** O jogador pode disputar este cargo? (motivo em caso negativo) */
export function playerEligibility(world: WorldState, registry: Registry, c: Character, office: OfficeDef, turn: number): string | null {
  const def = registry.countryById.get(c.countryId)!;
  const targets = seatTargets(registry, def, world.countries[c.countryId]!.lod);
  if ((targets[office.role] ?? 0) === 0) return 'o cargo não existe no seu país';
  if (!meetsAge(registry, c, office, turn)) return `idade mínima ${office.minAge}`;
  const target = registry.roles.get(office.role)!;
  const mine = registry.roles.get(c.role)!;
  if (c.role === office.role) return 'você já ocupa este cargo';
  if (mine.rank >= target.rank && mine.kind !== 'civil') return 'seria um rebaixamento';
  if (c.role === 'student') return 'termine os estudos primeiro';
  if (isPopularOffice(registry, def, office)) return null;
  if (!recruitRoles(registry, def, office).includes(c.role)) return `exige vir de: ${recruitRoles(registry, def, office).join(', ') || '—'}`;
  return null;
}

/** Quanto o jogador busca o cargo (`null` = não busca). Candidaturas só contam em dia de eleição; pleitos (bids) contam sempre. */
function seeksOffice(world: WorldState, officeId: string, turn: number, electionDay = true): number | null {
  const p = world.player;
  if (!p) return null;
  if (electionDay && p.candidacies.some((x) => x.officeId === officeId)) return 0;
  const bid = p.bids.find((b) => b.officeId === officeId && b.untilTurn >= turn);
  return bid ? bid.strength : null;
}

export function candidatesFor(world: WorldState, registry: Registry, idx: PoolIndex, seat: OfficeSeat, turn: number, electionDay = true): Character[] {
  const def = registry.countryById.get(seat.countryId)!;
  const office = registry.offices.get(seat.officeId)!;
  const roles = new Set(recruitRoles(registry, def, office));
  const targetRank = registry.roles.get(office.role)!.rank;
  const out: Character[] = [];
  for (const c of idx.byCountry.get(seat.countryId) ?? []) {
    if (!c.alive || idx.busy.has(c.id) || c.id === world.playerId) continue;
    if (!roles.has(c.role)) continue;
    if (registry.roles.get(c.role)!.rank >= targetRank) continue;
    if (!meetsAge(registry, c, office, turn)) continue;
    out.push(c);
  }
  const player = world.playerId ? world.characters[world.playerId] : undefined;
  if (player?.alive && player.countryId === seat.countryId && !idx.busy.has(player.id) && seeksOffice(world, office.id, turn, electionDay) !== null
    && playerEligibility(world, registry, player, office, turn) === null) out.push(player);
  return out;
}

/* ------------------------------------------------------------------ */
/* Pontuações (provisórias até M4/M5)                                  */
/* ------------------------------------------------------------------ */

export function electoralScore(c: Character, rng: Rng): number {
  return c.notoriety + c.attributes.charisma * 0.5 + c.popularity * 0.5 - c.rejection * 0.3 + rng.range(0, 15);
}

export function selectorateScore(c: Character, rng: Rng): number {
  return c.attributes.articulation + c.notoriety * 0.5 + c.attributes.coldness * 0.3 + rng.range(0, 15);
}

function ideologyDistance(a: Character, b: Character): number {
  return (Math.abs(a.ideology.economic - b.ideology.economic) + Math.abs(a.ideology.social - b.ideology.social) + Math.abs(a.ideology.national - b.ideology.national)) / 3;
}

export function appointmentScore(idx: PoolIndex, registry: Registry, appointer: Character, c: Character, rng: Rng): number {
  const w = registry.balance.offices.appointment;
  const competence = (c.attributes.management + c.attributes.intellect + c.attributes.articulation) / 3;
  const owed = idx.owedBy(appointer.id).get(c.id) ?? 0;
  return getRelation(appointer, c.id).opinion * w.opinionWeight - ideologyDistance(appointer, c) * w.ideologyWeight
    + competence * w.competenceWeight + c.notoriety * w.notorietyWeight + owed * w.favorWeight + idx.partyFit(c) * w.governmentPartyWeight + rng.range(0, w.noise);
}

/** Bônus do jogador por ter pleiteado o cargo (articulação, favores cobrados). */
export function playerBonus(world: WorldState, registry: Registry, c: Character, officeId: string, turn: number, electionDay = true): number {
  if (c.id !== world.playerId) return 0;
  const s = seeksOffice(world, officeId, turn, electionDay);
  return s === null ? 0 : registry.balance.offices.appointment.candidacyBonus + s;
}

export function pickBest(list: readonly Character[], score: (c: Character) => number): Character | undefined {
  let best: Character | undefined; let bestScore = -Infinity;
  for (const c of list) {
    const s = score(c);
    if (s > bestScore || (s === bestScore && best && c.id < best.id)) { best = c; bestScore = s; }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Herança e forasteiros                                                */
/* ------------------------------------------------------------------ */

export function findHeir(world: WorldState, def: CountryDef, monarch: Character | undefined): Character | undefined {
  if (!monarch) return undefined;
  const rule = def.heirRule ?? 'male_preference';
  const order = (ids: readonly string[]) => {
    const kids = ids.map((id) => world.characters[id]).filter((c): c is Character => !!c?.alive && c.id !== monarch.id);
    kids.sort((a, b) => a.birthTurn - b.birthTurn || a.id.localeCompare(b.id));
    if (rule === 'agnatic') return kids.filter((k) => k.sex === 'm');
    if (rule === 'male_preference') return [...kids.filter((k) => k.sex === 'm'), ...kids.filter((k) => k.sex === 'f')];
    return kids;
  };
  const child = order(monarch.childrenIds)[0];
  if (child) return child;
  for (const pid of monarch.parentIds) {
    const parent = world.characters[pid];
    if (!parent) continue;
    const sib = order(parent.childrenIds)[0];
    if (sib) return sib;
  }
  return undefined;
}

/** Ninguém elegível: entra alguém de fora da elite mapeada (tecnocrata, militar, parente distante...). */
export function generateOutsider(world: WorldState, registry: Registry, seat: OfficeSeat, turn: number, rng: Rng, family?: string, sex?: 'f' | 'm'): Character {
  const office = registry.offices.get(seat.officeId)!;
  const c = addCharacter(world, generateCharacter(world, registry, {
    countryId: seat.countryId, role: office.role, turn, rng, ...(family ? { family } : {}), ...(sex ? { sex } : {}),
  }));
  // Até a posse, o forasteiro tem papel civil (papéis políticos exigem assento).
  setRole(world, registry, c, fallbackRole(registry, c), turn);
  return c;
}
