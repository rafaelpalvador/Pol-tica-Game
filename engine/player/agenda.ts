/**
 * Agenda por blocos (SPEC §7): 3–5 blocos por ciclo, ações de 1–3 blocos,
 * deslocamento cobrado só em viagens relevantes, delegação ao chefe de
 * gabinete. Estas funções são consultas puras: validam e calculam custos.
 */
import { z } from 'zod';
import type { Registry } from '../data/registry.ts';
import { AgendaActionId, type AgendaActionDef } from '../schema/player.ts';
import { AttributeId } from '../schema/characters.ts';
import type { OfficePower } from '../schema/offices.ts';
import { ageYears } from '../social/characters.ts';
import {
  effectiveHolder, isPopularOffice, playerEligibility, seatKey,
} from '../offices/seats.ts';
import { BILL_OFFERS, BILL_TACTICS, checkLegislative } from '../legislature/player.ts';
import type { CampaignState, Character, OfficeSeat, Place, PlayerState, WorldState } from '../state/types.ts';

export const AgendaInput = z.object({
  actionId: AgendaActionId,
  targetId: z.string().optional(),
  /** Cargo (office id) para pleitos/candidaturas; assento (seat id) para nomear/exonerar. */
  officeId: z.string().optional(),
  seatId: z.string().optional(),
  countryId: z.string().optional(),
  favorId: z.string().optional(),
  attribute: AttributeId.optional(),
  role: z.string().optional(),
  partyId: z.string().optional(),
  /** Nome do partido a fundar. */
  name: z.string().min(3).max(60).optional(),
  /** Legislativo: projeto, política e mudança (em unidades da política), moeda da negociação, voto pedido, tática. */
  billId: z.string().optional(),
  policyId: z.string().optional(),
  delta: z.number().finite().optional(),
  offer: z.enum(BILL_OFFERS).optional(),
  stance: z.enum(['yes', 'no']).optional(),
  tactic: z.enum(BILL_TACTICS).optional(),
  delegate: z.boolean().default(false),
}).strict();
export type AgendaInput = z.infer<typeof AgendaInput>;

/** Papéis que não se filiam (neutralidade institucional). */
export const NON_PARTISAN_ROLES = new Set(['judge', 'central_banker', 'military_officer', 'student']);

/** Campanha ao Executivo em curso em que o jogador é o candidato do partido. */
export function playerCampaign(world: WorldState, c: Character): CampaignState | undefined {
  if (!c.partyId) return undefined;
  return world.countries[c.countryId]?.campaigns.find((x) => x.nominees[c.partyId!] === c.id);
}

export function playerCharacter(world: WorldState): Character | undefined {
  return world.playerId ? world.characters[world.playerId] : undefined;
}

export function playerSeat(world: WorldState, c: Character | undefined): OfficeSeat | undefined {
  return c?.seatId ? world.offices[c.seatId] : undefined;
}

export function powersOf(world: WorldState, registry: Registry, c: Character | undefined): Set<OfficePower> {
  const seat = playerSeat(world, c);
  return new Set(seat ? registry.offices.get(seat.officeId)?.powers ?? [] : []);
}

/** Onde fica a base de alguém: na capital se exerce cargo nacional. */
export function basePlaceOf(world: WorldState, registry: Registry, c: Character): Place {
  const seat = playerSeat(world, c);
  return seat && registry.offices.get(seat.officeId)?.national ? 'capital' : 'base';
}

function samePlace(world: WorldState, registry: Registry, me: Character, a: { countryId: string; place: Place }, b: { countryId: string; place: Place }): boolean {
  if (a.countryId !== b.countryId) return false;
  if (a.place === b.place) return true;
  // Para quem mora na capital, "base" e "capital" são o mesmo lugar.
  return a.countryId === me.countryId && basePlaceOf(world, registry, me) === 'capital';
}

export function travelCost(world: WorldState, registry: Registry, me: Character, from: { countryId: string; place: Place }, to: { countryId: string; place: Place }): number {
  const ag = registry.balance.player.agenda;
  if (samePlace(world, registry, me, from, to)) return 0;
  if (from.countryId === to.countryId) return ag.travelOtherPlace;
  const ca = registry.regions.get(registry.countryById.get(from.countryId)!.region)?.continent;
  const cb = registry.regions.get(registry.countryById.get(to.countryId)!.region)?.continent;
  return ca === cb ? ag.travelOtherCountry : ag.travelOtherContinent;
}

/** Blocos do ciclo: base 3, +1 equipe, +1 em forma, −1 estresse alto, −1 crise familiar; limitado a [mín, máx]. */
export function blocksFor(world: WorldState, registry: Registry): number {
  const c = playerCharacter(world);
  const p = world.player;
  if (!c || !p) return 0;
  const ag = registry.balance.player.agenda;
  let b = ag.baseBlocks;
  if (p.chiefOfStaffId && world.characters[p.chiefOfStaffId]?.alive) b += ag.staffBonus;
  if (c.health >= ag.fitHealthMin && c.stress <= ag.fitStressMax) b += ag.fitBonus;
  if (c.stress >= ag.stressPenaltyAt) b -= ag.stressPenalty;
  if (p.cards.filter((x) => x.kind === 'family_demand').length >= 2) b -= ag.familyCrisisPenalty;
  return Math.max(ag.minBlocks, Math.min(ag.maxBlocks, b));
}

export function isYouth(c: Character): boolean { return c.role === 'student'; }

export function delegationCapacity(world: WorldState, registry: Registry, c: Character): number {
  const seat = playerSeat(world, c);
  return seat ? registry.offices.get(seat.officeId)!.staff : 1;
}

/** Assentos que o jogador pode prover (nomear/exonerar). */
export function appointableSeats(world: WorldState, registry: Registry, c: Character): OfficeSeat[] {
  const out: OfficeSeat[] = [];
  for (const office of registry.offices.values()) {
    if (!office.appointedBy?.length) continue;
    for (let i = 0; ; i++) {
      const seat = world.offices[seatKey(c.countryId, office.id, i)];
      if (!seat) break;
      // O primeiro cargo da lista de quem nomeia que estiver ocupado é quem nomeia.
      let appointer: Character | undefined;
      for (const oid of office.appointedBy) {
        appointer = effectiveHolder(world, world.offices[seatKey(c.countryId, oid, 0)]);
        if (appointer) break;
      }
      if (appointer?.id === c.id) out.push(seat);
    }
  }
  return out;
}

export interface ActionCheck {
  ok: boolean;
  reason?: string;
  /** Blocos totais (ação + deslocamento); 0 se delegada. */
  cost: number;
  travel: number;
  destination: { countryId: string; place: Place } | null;
}

function fail(reason: string): ActionCheck { return { ok: false, reason, cost: 0, travel: 0, destination: null }; }

/** Valida uma ação da agenda agora (sem mudar nada). */
export function checkAction(world: WorldState, registry: Registry, input: AgendaInput): ActionCheck {
  const c = playerCharacter(world);
  const p = world.player as PlayerState | null;
  if (!c?.alive || !p) return fail('não há personagem do jogador vivo');
  const def = registry.agendaActions.get(input.actionId) as AgendaActionDef | undefined;
  if (!def) return fail(`ação desconhecida: ${input.actionId}`);
  if (c.tier < def.minTier) return fail(`exige carreira de nível ${def.minTier}+`);
  if (def.youthOnly && !isYouth(c)) return fail('só para estudantes');
  if (def.notForYouth && isYouth(c)) return fail('termine os estudos primeiro');
  const powers = powersOf(world, registry, c);
  if (def.requiresPower && !powers.has(def.requiresPower)) return fail('seu cargo não dá esse poder');
  const W = registry.world.weeksPerYear;

  let destination: { countryId: string; place: Place } | null = null;
  const base = { countryId: c.countryId, place: basePlaceOf(world, registry, c) };
  if (def.place === 'base') destination = base;
  if (def.place === 'capital') destination = { countryId: c.countryId, place: 'capital' };

  switch (def.target) {
    case 'attribute':
      if (!input.attribute) return fail('escolha um atributo');
      break;
    case 'character': {
      const t = input.targetId ? world.characters[input.targetId] : undefined;
      if (!t?.alive) return fail('pessoa inexistente ou morta');
      if (t.id === c.id) return fail('não dá para fazer isso consigo mesmo');
      if (def.id === 'hire_chief_of_staff') {
        if (t.countryId !== c.countryId) return fail('contrate alguém do seu país');
        if (t.seatId) return fail('a pessoa ocupa um cargo');
        if (ageYears(t, world.turn, W) < 21) return fail('jovem demais');
        if (t.role === 'retired' && ageYears(t, world.turn, W) > 75) return fail('aposentado(a) e idoso(a) demais');
      }
      if (def.place === 'target') {
        const seat = playerSeat(world, t);
        destination = { countryId: t.countryId, place: seat && registry.offices.get(seat.officeId)?.national ? 'capital' : 'base' };
      }
      break;
    }
    case 'country': {
      if (!input.countryId || !registry.countryById.has(input.countryId)) return fail('país desconhecido');
      if (input.countryId === c.countryId) return fail('escolha outro país');
      destination = { countryId: input.countryId, place: 'capital' };
      break;
    }
    case 'favor': {
      const f = input.favorId ? world.favors[input.favorId] : undefined;
      if (!f || f.status !== 'open') return fail('favor inexistente ou já resolvido');
      if (f.creditorId !== c.id) return fail('só o credor pode cobrar');
      break;
    }
    case 'role': {
      if (!input.role || !registry.roles.get(input.role)?.nursery || input.role === 'student') return fail('escolha uma profissão');
      if (input.role === c.role) return fail('você já está nessa trilha');
      if (c.seatId) return fail('deixe o cargo antes de mudar de trilha');
      break;
    }
    case 'office': {
      if (def.id === 'appoint' || def.id === 'dismiss') {
        const seat = input.seatId ? world.offices[input.seatId] : undefined;
        if (!seat) return fail('assento desconhecido');
        if (!appointableSeats(world, registry, c).some((s) => s.id === seat.id)) return fail('você não provê este cargo');
        if (def.id === 'appoint') {
          if (seat.holderId) return fail('o cargo está ocupado (exonere antes)');
          const t = input.targetId ? world.characters[input.targetId] : undefined;
          if (!t?.alive || t.countryId !== c.countryId || t.id === c.id) return fail('indicado inválido');
          const office = registry.offices.get(seat.officeId)!;
          if (ageYears(t, world.turn, W) < office.minAge) return fail(`idade mínima ${office.minAge}`);
          if (t.role === 'student' || registry.roles.get(t.role)?.kind === 'private') return fail('indicado sem trajetória pública');
          if (t.seatId && registry.roles.get(t.role)!.rank >= registry.roles.get(office.role)!.rank) return fail('seria um rebaixamento para o indicado');
        } else if (!seat.holderId || seat.holderId === c.id) return fail('ninguém para exonerar');
        break;
      }
      const office = input.officeId ? registry.offices.get(input.officeId) : undefined;
      if (!office) return fail('cargo desconhecido');
      const why = playerEligibility(world, registry, c, office, world.turn);
      if (why) return fail(why);
      const popular = isPopularOffice(registry, registry.countryById.get(c.countryId)!, office);
      if (def.id === 'declare_candidacy') {
        if (!popular) return fail('cargo não é eletivo: pleiteie a indicação');
        if (p.candidacies.some((x) => x.officeId === office.id)) return fail('candidatura já registrada');
      }
      if (def.id === 'seek_office' && popular) return fail('cargo eletivo: lance candidatura');
      break;
    }
    case 'party': {
      const party = input.partyId ? world.parties[input.partyId] : undefined;
      if (!party || party.dissolvedTurn !== null || party.countryId !== c.countryId) return fail('escolha um partido do seu país');
      if (def.id === 'join_party' && c.partyId === party.id) return fail('você já é filiado a ele');
      if (def.id === 'negotiate_alliance') {
        const camp = playerCampaign(world, c);
        if (!camp) return fail('só com sua candidatura ao Executivo em campanha');
        if (party.id === c.partyId) return fail('escolha outro partido');
        if (!camp.nominees[party.id]) return fail('esse partido não tem candidato nesta eleição');
        if (camp.alliances[party.id]) return fail('esse partido já declarou apoio');
      }
      break;
    }
    case 'policy':
    case 'bill': {
      const why = checkLegislative(world, registry, c, def, input);
      if (why) return fail(why);
      break;
    }
    case 'none':
      break;
  }
  const hasParties = (world.countries[c.countryId]?.partyIds.length ?? 0) > 0;
  if (def.id === 'join_party' && NON_PARTISAN_ROLES.has(c.role)) return fail('sua função exige neutralidade partidária');
  if (def.id === 'leave_party' && !c.partyId) return fail('você não é filiado');
  if (def.id === 'found_party') {
    const fb = registry.balance.elections.parties.found;
    if (!hasParties) return fail('o regime não admite partidos');
    if (registry.regimes.get(world.countries[c.countryId]!.regime)?.family === 'autocracy') return fail('o regime não permite novos partidos');
    if (c.notoriety < fb.notoriety) return fail(`exige notoriedade ${fb.notoriety}+`);
    if (c.wealth < fb.wealthK) return fail(`exige US$ ${fb.wealthK} mil`);
    if (!input.name) return fail('dê um nome ao partido');
    if (Object.values(world.parties).some((x) => x.countryId === c.countryId && x.dissolvedTurn === null && x.name.toLowerCase() === input.name!.toLowerCase())) return fail('já existe partido com esse nome');
  }
  if (def.id === 'declare_candidacy' && hasParties && !c.partyId) return fail('filie-se a um partido antes');
  if (def.id === 'debate_prep' && !playerCampaign(world, c)) return fail('só com sua candidatura ao Executivo em campanha');
  if (def.id === 'campaign' && p.candidacies.length === 0) return fail('sem candidatura registrada');
  if (def.id === 'cabinet_routine' && !c.seatId) return fail('sem cargo');
  if (def.id === 'family_time' && !c.spouseId && c.childrenIds.length === 0 && c.parentIds.every((id) => !world.characters[id]?.alive)) return fail('sem família por perto');

  if (input.delegate) {
    if (!def.delegable) return fail('esta ação não pode ser delegada');
    if (c.tier < registry.balance.player.delegation.minTier) return fail('delegação exige carreira de nível 1+');
    if (!p.chiefOfStaffId || !world.characters[p.chiefOfStaffId]?.alive) return fail('sem chefe de gabinete');
    if (p.agenda.delegatedUsed >= delegationCapacity(world, registry, c)) return fail('sua equipe já está ocupada neste ciclo');
    return { ok: true, cost: 0, travel: 0, destination: null };
  }
  const travel = destination ? travelCost(world, registry, c, p.location, destination) : 0;
  const cost = def.blocks + travel;
  const left = p.agenda.blocksTotal - p.agenda.blocksUsed;
  if (cost > left) return { ok: false, reason: `faltam blocos (custa ${cost}, restam ${left})`, cost, travel, destination };
  return { ok: true, cost, travel, destination };
}

export interface ActionOption { def: AgendaActionDef; check: ActionCheck }

/** Ações da agenda com custo-base e motivo de bloqueio (sem alvo escolhido). */
export function agendaOverview(world: WorldState, registry: Registry): ActionOption[] {
  const out: ActionOption[] = [];
  for (const def of registry.agendaActions.values()) {
    const needsTarget = def.target !== 'none';
    const check = needsTarget ? (() => {
      const r = checkAction(world, registry, { actionId: def.id, delegate: false });
      // Sem alvo, só interessa se a ação em si está liberada.
      return r.reason && /escolha|desconhecid|inexistente|inválid|ninguém/.test(r.reason) ? { ok: true, cost: def.blocks, travel: 0, destination: null } : r;
    })() : checkAction(world, registry, { actionId: def.id, delegate: false });
    out.push({ def, check });
  }
  return out;
}
