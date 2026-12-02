/**
 * Execução das ações da agenda do jogador (fase 0, via comando `agenda.do`).
 * Cada ação lê seus parâmetros de /data/agenda/actions.json; `mult` < 1 quando
 * a delegação sai pela metade.
 */
import { clamp, round } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import type { AgendaActionDef, AgendaActionId } from '../schema/player.ts';
import { ATTRIBUTE_IDS, IDEOLOGY_AXES } from '../schema/characters.ts';
import { resolveFavorCall } from '../npc/actions.ts';
import { ageYears, displayName, hasTrait, setRole } from '../social/characters.ts';
import { createFavor } from '../social/favors.ts';
import { adjustRelation, getRelation } from '../social/relations.ts';
import { effectiveHolder, fallbackRole, installHolder, seatKey, vacateSeat } from '../offices/seats.ts';
import type { Character, PlayerState } from '../state/types.ts';
import type { SystemContext } from '../sim/pipeline.ts';
import { blocksFor, checkAction, playerCampaign, playerCharacter, type AgendaInput } from './agenda.ts';
import { foundParty, joinParty } from '../elections/parties.ts';
import { executiveOfficeForCycle } from '../elections/campaign.ts';
import { expectedPartyShares } from '../elections/run.ts';
import { ideologyDistance } from '../elections/vote.ts';
import { ranking } from '../elections/systems.ts';
import { amendBill, billTactic, negotiateVote, proposeBill } from '../legislature/player.ts';

interface ActionRun {
  ctx: SystemContext;
  me: Character;
  p: PlayerState;
  def: AgendaActionDef;
  input: AgendaInput;
  mult: number;
  rng: Rng;
}

const P = (r: ActionRun, k: string, d = 0) => (r.def.params[k] ?? d) * r.mult;

/** Ganhos de imagem têm retorno decrescente: perto do teto, cada ponto custa mais. */
const DIMINISHING = new Set(['popularity', 'notoriety', 'intlCredibility']);

function bump(c: Character, k: 'popularity' | 'notoriety' | 'stress' | 'health' | 'rejection' | 'intlCredibility', v: number): void {
  const eff = v > 0 && DIMINISHING.has(k) ? v * Math.pow(1 - c[k] / 100, 2) : v;
  c[k] = round(clamp(c[k] + eff, 0, 100), 2);
}

function mutual(r: ActionRun, other: Character, opinion: number, trust = 0): void {
  if (other.id === r.me.id) return;
  const ei = 0.5 + r.me.attributes.emotionalIntelligence / 100;
  adjustRelation(r.ctx.registry, other, r.me.id, { opinion: opinion * ei, trust });
  adjustRelation(r.ctx.registry, r.me, other.id, { opinion: opinion * 0.6, trust: trust * 0.6 });
}

/** Gente do país do jogador (vivos, com vida pública), opcionalmente filtrada por papel. */
function peopleHere(r: ActionRun, roles?: readonly string[]): Character[] {
  const out: Character[] = [];
  for (const c of Object.values(r.ctx.world.characters)) {
    if (!c.alive || c.countryId !== r.me.countryId || c.id === r.me.id) continue;
    const kind = r.ctx.registry.roles.get(c.role)?.kind;
    if (kind === 'private' || c.role === 'retired') continue;
    if (roles && !roles.includes(c.role)) continue;
    out.push(c);
  }
  return out;
}

function sample<T>(rng: Rng, list: readonly T[], n: number): T[] {
  const pool = [...list];
  const out: T[] = [];
  while (out.length < n && pool.length) out.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]!);
  return out;
}

function gainAttribute(c: Character, attr: (typeof ATTRIBUTE_IDS)[number], gain: number): number {
  const before = c.attributes[attr];
  const g = gain * Math.max(0.1, 1 - before / 110);
  c.attributes[attr] = round(clamp(before + g, 1, 99), 2);
  return c.attributes[attr] - before;
}

type Handler = (r: ActionRun) => string;

const leg = (f: typeof proposeBill): Handler => (r) => f({ ctx: r.ctx, me: r.me, def: r.def, input: r.input, mult: r.mult, rng: r.rng });

const HANDLERS: Record<AgendaActionId, Handler> = {
  propose_bill: leg(proposeBill),
  amend_bill: leg(amendBill),
  negotiate_vote: leg(negotiateVote),
  bill_tactic: leg(billTactic),
  study(r) {
    const a = r.input.attribute!;
    const g = gainAttribute(r.me, a, P(r, 'gain') * (r.me.role === 'student' ? r.def.params.youthMultiplier ?? 1 : 1) * (0.6 + r.me.attributes.intellect / 125));
    return `+${g.toFixed(1)} em ${a}`;
  },
  rest(r) { bump(r.me, 'stress', P(r, 'stress')); bump(r.me, 'health', P(r, 'health')); return 'estresse menor'; },
  family_time(r) {
    bump(r.me, 'stress', P(r, 'stress'));
    const fam = [r.me.spouseId, ...r.me.childrenIds, ...r.me.parentIds].map((id) => (id ? r.ctx.world.characters[id] : undefined)).filter((c): c is Character => !!c?.alive);
    for (const f of fam) mutual(r, f, P(r, 'opinion'), 2);
    const before = r.p.cards.length;
    r.p.cards = r.p.cards.filter((c) => c.kind !== 'family_demand');
    return `família atendida (${before - r.p.cards.length} demanda(s) resolvida(s))`;
  },
  meet(r) {
    const t = r.ctx.world.characters[r.input.targetId!]!;
    mutual(r, t, P(r, 'opinion'), P(r, 'trust'));
    const hidden = t.traits.filter((x) => x.hidden && !(r.p.revealed[t.id] ?? []).includes(x.id));
    let extra = '';
    if (hidden.length && r.rng.chance(P(r, 'revealChance') * (0.5 + r.me.attributes.emotionalIntelligence / 100))) {
      const found = r.rng.pick(hidden);
      (r.p.revealed[t.id] ??= []).push(found.id);
      extra = `; você percebeu: ${r.ctx.registry.traits.get(found.id)?.name ?? found.id}`;
      r.ctx.emit({ type: 'player.trait_revealed', countryId: t.countryId, salience: 0.4, data: { characterId: t.id, trait: found.id } });
    }
    return `reunião com ${displayName(t)}${extra}`;
  },
  network(r) {
    const pool = peopleHere(r).filter((c) => !r.me.relations[c.id]);
    const met = sample(r.rng, pool.length ? pool : peopleHere(r), Math.round(P(r, 'contacts', 1)) || 1);
    for (const c of met) mutual(r, c, P(r, 'opinion'));
    bump(r.me, 'notoriety', P(r, 'notoriety'));
    return `novos contatos: ${met.map(displayName).join(', ') || 'ninguém'}`;
  },
  speech(r) {
    const skill = (r.me.attributes.oratory * 0.7 + r.me.attributes.charisma * 0.3) / 50;
    const gaffe = r.def.params.gaffeChance! * (hasTrait(r.me, 'impulsive') ? 2 : 1) * (1.5 - skill / 2);
    if (r.rng.chance(clamp(gaffe, 0, 0.5))) {
      bump(r.me, 'popularity', -(r.def.params.gaffePenalty ?? 3));
      bump(r.me, 'rejection', 2);
      bump(r.me, 'notoriety', P(r, 'notoriety'));
      r.ctx.emit({ type: 'action.gaffe', countryId: r.me.countryId, salience: 0.5, data: { characterId: r.me.id } });
      return 'gafe! a frase virou meme';
    }
    bump(r.me, 'popularity', P(r, 'popularity') * skill);
    bump(r.me, 'notoriety', P(r, 'notoriety'));
    return `discurso bem recebido (+${(P(r, 'popularity') * skill).toFixed(1)} de popularidade)`;
  },
  offer_help(r) {
    const t = r.ctx.world.characters[r.input.targetId!]!;
    const f = createFavor(r.ctx.world, r.ctx.registry, r.ctx.turn, { creditorId: r.me.id, debtorId: t.id, weight: 'small', origin: { type: 'ajuda', description: 'ajuda pedida na agenda' } });
    bump(r.me, 'stress', P(r, 'cost'));
    mutual(r, t, P(r, 'opinion'));
    return `${displayName(t)} agora te deve um favor (${f.id})`;
  },
  call_favor(r) {
    const f = r.ctx.world.favors[r.input.favorId!]!;
    const { paid } = resolveFavorCall(r.ctx, f);
    return paid ? 'favor pago' : 'calote: o devedor recusou';
  },
  seek_office(r) {
    const office = r.ctx.registry.offices.get(r.input.officeId!)!;
    let owed = 0;
    for (const oid of office.appointedBy ?? []) {
      const ap = effectiveHolder(r.ctx.world, r.ctx.world.offices[seatKey(r.me.countryId, oid, 0)]);
      if (!ap) continue;
      for (const f of Object.values(r.ctx.world.favors)) if (f.status === 'open' && f.creditorId === r.me.id && f.debtorId === ap.id) owed++;
      owed += Math.max(0, getRelation(ap, r.me.id).opinion) / 20;
      break;
    }
    const strength = round((r.me.attributes.articulation - 50) / 4 + r.me.notoriety / 8 + owed * 3, 2);
    r.p.bids = r.p.bids.filter((b) => b.officeId !== office.id);
    r.p.bids.push({ officeId: office.id, untilTurn: r.ctx.turn + Math.round(r.def.params.weeks ?? 26), strength });
    return `pleito por ${office.name} registrado (força ${strength.toFixed(1)})`;
  },
  declare_candidacy(r) {
    const office = r.ctx.registry.offices.get(r.input.officeId!)!;
    r.p.candidacies.push({ officeId: office.id, sinceTurn: r.ctx.turn });
    bump(r.me, 'notoriety', 2);
    // Campanha ao Executivo já em curso: o líder do partido (ou partido sem nome) assume a cabeça de chapa.
    let note = '';
    const w = r.ctx.world;
    const def = r.ctx.registry.countryById.get(r.me.countryId)!;
    for (const camp of w.countries[r.me.countryId]!.campaigns) {
      if (executiveOfficeForCycle(def, camp.cycle) !== office.id || !r.me.partyId) continue;
      const cur = camp.nominees[r.me.partyId];
      const party = w.parties[r.me.partyId]!;
      if (!cur || party.leaderId === r.me.id) { camp.nominees[r.me.partyId] = r.me.id; note = '; você é o(a) candidato(a) do partido nesta campanha'; }
      else note = `; nesta campanha o partido já tem candidato(a): ${displayName(w.characters[cur]!)}`;
    }
    if (note) r.ctx.emit({ type: 'player.nominee', countryId: r.me.countryId, salience: 0.5, data: { characterId: r.me.id, officeId: office.id, note } });
    r.ctx.emit({ type: 'player.candidacy', countryId: r.me.countryId, salience: 0.6, data: { characterId: r.me.id, officeId: office.id } });
    return `candidatura a ${office.name} registrada${note}`;
  },
  campaign(r) {
    const skill = (r.me.attributes.charisma + r.me.attributes.oratory) / 100;
    bump(r.me, 'popularity', P(r, 'popularity') * skill);
    bump(r.me, 'notoriety', P(r, 'notoriety'));
    bump(r.me, 'stress', P(r, 'stress'));
    // Embalo para o partido nas campanhas em curso no país.
    let push = '';
    if (r.me.partyId) {
      for (const camp of r.ctx.world.countries[r.me.countryId]!.campaigns) {
        const m = P(r, 'momentum') * skill * (camp.nominees[r.me.partyId] === r.me.id ? 2 : 1);
        camp.momentum[r.me.partyId] = round((camp.momentum[r.me.partyId] ?? 0) + m, 4);
        push = '; embalo para o partido';
      }
    }
    return `campanha nas ruas (+${(P(r, 'popularity') * skill).toFixed(1)} de popularidade)${push}`;
  },
  join_party(r) {
    const w = r.ctx.world;
    const to = w.parties[r.input.partyId!]!;
    const from = r.me.partyId ? w.parties[r.me.partyId] : undefined;
    if (from) {
      const fl = from.leaderId ? w.characters[from.leaderId] : undefined;
      if (fl?.alive && fl.id !== r.me.id) adjustRelation(r.ctx.registry, fl, r.me.id, { opinion: -P(r, 'grudge'), grudge: P(r, 'grudge') });
      bump(r.me, 'popularity', P(r, 'switchPopularity'));
    }
    joinParty(w, r.me, to.id);
    const leader = to.leaderId ? w.characters[to.leaderId] : undefined;
    if (leader?.alive && leader.id !== r.me.id) mutual(r, leader, P(r, 'opinion'));
    r.ctx.emit({ type: from ? 'party.switched' : 'party.joined', countryId: r.me.countryId, salience: 0.45, data: { characterId: r.me.id, name: displayName(r.me), from: from?.id ?? null, to: to.id, party: to.short } });
    return from ? `trocou o ${from.short} pelo ${to.short}` : `filiado(a) ao ${to.name} (${to.short})`;
  },
  leave_party(r) {
    const w = r.ctx.world;
    const from = w.parties[r.me.partyId!]!;
    const fl = from.leaderId ? w.characters[from.leaderId] : undefined;
    if (fl?.alive && fl.id !== r.me.id) adjustRelation(r.ctx.registry, fl, r.me.id, { opinion: -P(r, 'grudge'), grudge: P(r, 'grudge') });
    bump(r.me, 'popularity', P(r, 'popularity'));
    joinParty(w, r.me, null);
    // Sem legenda, candidaturas caem.
    r.p.candidacies = [];
    for (const camp of w.countries[r.me.countryId]!.campaigns) if (camp.nominees[from.id] === r.me.id) delete camp.nominees[from.id];
    r.ctx.emit({ type: 'party.left', countryId: r.me.countryId, salience: 0.4, data: { characterId: r.me.id, name: displayName(r.me), from: from.id, party: from.short } });
    return `deixou o ${from.short}`;
  },
  found_party(r) {
    const fb = r.ctx.registry.balance.elections.parties.found;
    r.me.wealth = round(r.me.wealth - fb.wealthK * 0.5, 1);
    const old = r.me.partyId ? r.ctx.world.parties[r.me.partyId] : undefined;
    if (old) {
      const fl = old.leaderId ? r.ctx.world.characters[old.leaderId] : undefined;
      if (fl?.alive && fl.id !== r.me.id) adjustRelation(r.ctx.registry, fl, r.me.id, { opinion: -15, grudge: 15 });
    }
    const p = foundParty(r.ctx.world, r.ctx.registry, r.me, r.input.name!, r.ctx.turn);
    bump(r.me, 'notoriety', P(r, 'notoriety'));
    r.ctx.emit({ type: 'party.founded', countryId: r.me.countryId, salience: 0.6, data: { characterId: r.me.id, name: displayName(r.me), partyId: p.id, party: p.short, partyName: p.name } });
    return `fundou o ${p.name} (${p.short})`;
  },
  negotiate_alliance(r) {
    const w = r.ctx.world;
    const b = r.ctx.registry.balance.elections;
    const target = w.parties[r.input.partyId!]!;
    const mine = w.parties[r.me.partyId!]!;
    const camp = playerCampaign(w, r.me)!;
    const leader = target.leaderId ? w.characters[target.leaderId] : undefined;
    const exp = expectedPartyShares(w, r.ctx.registry, w.countries[r.me.countryId]!);
    const order = ranking(exp);
    const owed = leader ? Object.values(w.favors).filter((f) => f.status === 'open' && f.creditorId === r.me.id && f.debtorId === leader.id).length : 0;
    let chance = P(r, 'base') + (r.me.attributes.articulation - 50) * (r.def.params.articulation ?? 0)
      - (r.def.params.distance ?? 0) * ideologyDistance(b, mine.ideology, target.ideology)
      + owed * (r.def.params.favorBonus ?? 0) + (leader ? getRelation(leader, r.me.id).opinion / 400 : 0);
    // Quem lidera ou está em segundo não desiste.
    if (order.slice(0, 2).includes(target.id)) chance -= 0.5;
    if ((exp[target.id] ?? 0) < (exp[mine.id] ?? 0)) chance += 0.15;
    chance = clamp(chance, 0.02, 0.9);
    if (!r.rng.chance(chance)) {
      if (leader?.alive) mutual(r, leader, 2);
      return `o ${target.short} recusou o apoio (chance era ${(chance * 100).toFixed(0)}%)`;
    }
    camp.alliances[target.id] = mine.id;
    if (leader?.alive) createFavor(w, r.ctx.registry, r.ctx.turn, { creditorId: leader.id, debtorId: r.me.id, weight: 'large', origin: { type: 'aliança eleitoral', description: `apoio do ${target.short} na eleição` }, visibility: 'public' });
    r.ctx.emit({ type: 'campaign.withdrawal', countryId: r.me.countryId, salience: 0.55, data: { partyId: target.id, to: mine.id, party: target.short, toParty: mine.short, byPlayer: true } });
    return `o ${target.short} retirou a candidatura e apoia você${leader ? `; você deve um favor grande a ${displayName(leader)}` : ''}`;
  },
  debate_prep(r) {
    const camp = playerCampaign(r.ctx.world, r.me)!;
    camp.playerDebateStance = 'preparado';
    bump(r.me, 'stress', P(r, 'stress'));
    return 'equipe de debate a postos (vantagem no próximo debate)';
  },
  build_support(r) {
    const people = sample(r.rng, peopleHere(r, ['legislator', 'party_leader', 'governor']), Math.round(P(r, 'people', 1)) || 1);
    for (const c of people) mutual(r, c, P(r, 'opinion') * (0.5 + r.me.attributes.articulation / 100));
    return `conversas com ${people.map(displayName).join(', ') || 'ninguém'}`;
  },
  state_trip(r) {
    const host = effectiveHolder(r.ctx.world, r.ctx.world.offices[seatKey(r.input.countryId!, 'head_of_state', 0)]);
    bump(r.me, 'intlCredibility', P(r, 'credibility'));
    bump(r.me, 'notoriety', 1);
    bump(r.me, 'stress', 4);
    if (host) mutual(r, host, P(r, 'opinion'), 5);
    return `visita a ${r.ctx.registry.countryById.get(r.input.countryId!)!.name}${host ? `, recebido(a) por ${displayName(host)}` : ''}`;
  },
  cabinet_routine(r) {
    const seat = r.ctx.world.offices[r.me.seatId!]!;
    const g = P(r, 'performance') * (r.me.attributes.management / 60);
    seat.performance = clamp(seat.performance + g, 0, 100);
    return `desempenho no cargo +${g.toFixed(1)}`;
  },
  press_response(r) {
    bump(r.me, 'notoriety', P(r, 'notoriety'));
    bump(r.me, 'popularity', P(r, 'popularity') * (r.me.attributes.oratory / 60));
    const n = r.p.cards.filter((c) => c.kind === 'press_question').length;
    r.p.cards = r.p.cards.filter((c) => c.kind !== 'press_question');
    return `imprensa atendida (${n} pergunta(s))`;
  },
  youth_activism(r) {
    const met = sample(r.rng, peopleHere(r, ['activist', 'student', 'union_leader']), Math.round(P(r, 'contacts', 1)) || 1);
    for (const c of met) {
      mutual(r, c, P(r, 'opinion'));
      for (const ax of IDEOLOGY_AXES) r.me.ideology[ax] = round(clamp(r.me.ideology[ax] + (c.ideology[ax] - r.me.ideology[ax]) * P(r, 'ideologyPull'), -1, 1), 3);
    }
    bump(r.me, 'notoriety', P(r, 'notoriety'));
    return `militância: ${met.map(displayName).join(', ') || 'assembleia vazia'}`;
  },
  internship(r) {
    gainAttribute(r.me, 'management', P(r, 'gain'));
    const met = sample(r.rng, peopleHere(r, ['businessperson', 'civil_servant', 'lawyer']), Math.round(P(r, 'contacts', 1)) || 1);
    for (const c of met) mutual(r, c, P(r, 'opinion'));
    r.me.wealth = round(r.me.wealth + P(r, 'wealth'), 1);
    return `estágio com ${met.map(displayName).join(', ') || 'a equipe'}`;
  },
  appoint(r) {
    const seat = r.ctx.world.offices[r.input.seatId!]!;
    const t = r.ctx.world.characters[r.input.targetId!]!;
    installHolder(r.ctx.world, r.ctx.registry, seat, t, r.ctx.turn, { keepTermEnd: true });
    adjustRelation(r.ctx.registry, t, r.me.id, { opinion: P(r, 'opinion'), trust: 5 });
    createFavor(r.ctx.world, r.ctx.registry, r.ctx.turn, { creditorId: r.me.id, debtorId: t.id, weight: 'medium', origin: { type: 'nomeação', description: `nomeação para ${seat.officeId}` }, visibility: 'public' });
    r.ctx.emit({ type: 'office.appointed', countryId: seat.countryId, salience: 0.6, data: { seatId: seat.id, officeId: seat.officeId, characterId: t.id, by: r.me.id } });
    return `${displayName(t)} nomeado(a) para ${r.ctx.registry.offices.get(seat.officeId)!.name}`;
  },
  dismiss(r) {
    const seat = r.ctx.world.offices[r.input.seatId!]!;
    const t = vacateSeat(r.ctx.world, r.ctx.registry, seat, r.ctx.turn)!;
    adjustRelation(r.ctx.registry, t, r.me.id, { opinion: -P(r, 'grudge'), grudge: P(r, 'grudge') });
    r.ctx.emit({ type: 'office.dismissed', countryId: seat.countryId, salience: 0.6, data: { seatId: seat.id, officeId: seat.officeId, characterId: t.id, by: r.me.id } });
    return `${displayName(t)} exonerado(a)`;
  },
  change_track(r) {
    const from = r.me.role;
    setRole(r.ctx.world, r.ctx.registry, r.me, r.input.role!, r.ctx.turn);
    r.me.notoriety = round(r.me.notoriety * (r.def.params.notorietyKept ?? 0.6), 2);
    return `de ${r.ctx.registry.roles.get(from)!.name} para ${r.ctx.registry.roles.get(r.me.role)!.name}`;
  },
  hire_chief_of_staff(r) {
    const t = r.ctx.world.characters[r.input.targetId!]!;
    const prev = r.p.chiefOfStaffId ? r.ctx.world.characters[r.p.chiefOfStaffId] : undefined;
    if (prev?.alive && prev.role === 'chief_of_staff') setRole(r.ctx.world, r.ctx.registry, prev, fallbackRole(r.ctx.registry, prev), r.ctx.turn);
    setRole(r.ctx.world, r.ctx.registry, t, 'chief_of_staff', r.ctx.turn);
    r.p.chiefOfStaffId = t.id;
    mutual(r, t, P(r, 'opinion'), 10);
    return `${displayName(t)} é seu chefe de gabinete`;
  },
};

/* ------------------------------------------------------------------ */
/* Delegação (SPEC §7.2)                                               */
/* ------------------------------------------------------------------ */

export type DelegationOutcome = 'success' | 'partial' | 'error' | 'leak' | 'rogueDeal';

/** Chances de cada desfecho conforme competência e lealdade do delegado. */
export function delegationOdds(ctx: SystemContext, me: Character, cos: Character): Record<DelegationOutcome, number> {
  const d = ctx.registry.balance.player.delegation;
  const competence = (cos.attributes.management + cos.attributes.emotionalIntelligence) / 2;
  const rel = getRelation(cos, me.id);
  let loyalty = 50 + rel.opinion * 0.3 + (rel.trust - 30) * 0.4 - rel.grudge * 0.5;
  if (hasTrait(cos, 'loyal')) loyalty += 20;
  if (hasTrait(cos, 'treacherous')) loyalty -= 30;
  const qc = (competence - 50) * d.competenceWeight;
  const ql = (clamp(loyalty, 0, 100) - 50) * d.loyaltyWeight;
  const o = d.outcomes;
  const w: Record<DelegationOutcome, number> = {
    success: o.success * Math.max(0.05, 1 + qc + ql),
    partial: o.partial,
    error: o.error * Math.max(0.05, 1 - 2 * qc),
    leak: o.leak * Math.max(0.05, 1 - 2 * ql),
    rogueDeal: o.rogueDeal * Math.max(0.05, 1 - 2 * ql) * (hasTrait(cos, 'ambitious') ? 1.5 : 1),
  };
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  for (const k of Object.keys(w) as DelegationOutcome[]) w[k] /= total;
  return w;
}

/** Executa uma ação da agenda. Devolve a mensagem de rejeição, se houver. */
export function executeAgenda(ctx: SystemContext, input: AgendaInput): string | null {
  const check = checkAction(ctx.world, ctx.registry, input);
  if (!check.ok) return check.reason ?? 'ação inválida';
  const me = playerCharacter(ctx.world)!;
  const p = ctx.world.player!;
  const def = ctx.registry.agendaActions.get(input.actionId)!;
  const rng = ctx.rng('agenda', p.agenda.log.length, input.actionId);
  const run: ActionRun = { ctx, me, p, def, input, mult: 1, rng };
  let outcome: DelegationOutcome | 'done' = 'done';
  let summary: string;
  if (input.delegate) {
    const cos = ctx.world.characters[p.chiefOfStaffId!]!;
    const odds = delegationOdds(ctx, me, cos);
    outcome = rng.weighted(Object.keys(odds) as DelegationOutcome[], (k) => odds[k]);
    p.agenda.delegatedUsed += 1;
    switch (outcome) {
      case 'success': summary = HANDLERS[def.id](run); break;
      case 'partial': run.mult = 0.5; summary = `${HANDLERS[def.id](run)} (pela metade)`; break;
      case 'error':
        bump(me, 'stress', 3);
        summary = `${displayName(cos)} se atrapalhou: nada feito`;
        ctx.emit({ type: 'delegation.error', countryId: me.countryId, salience: 0.3, data: { characterId: me.id, chiefOfStaffId: cos.id, actionId: def.id } });
        break;
      case 'leak':
        bump(me, 'popularity', -3);
        summary = 'vazou para a imprensa: a conversa saiu nos jornais';
        ctx.emit({ type: 'delegation.leak', countryId: me.countryId, salience: 0.6, data: { characterId: me.id, chiefOfStaffId: cos.id, actionId: def.id } });
        break;
      case 'rogueDeal': {
        summary = HANDLERS[def.id](run);
        const others = Object.values(ctx.world.characters).filter((c) => c.alive && c.countryId === me.countryId && c.tier >= 1 && c.id !== me.id && c.id !== cos.id);
        if (others.length) {
          const creditor = rng.pick(others);
          const f = createFavor(ctx.world, ctx.registry, ctx.turn, { creditorId: creditor.id, debtorId: me.id, weight: 'small', origin: { type: 'acordo do gabinete', description: `${displayName(cos)} prometeu em seu nome` }, visibility: 'secret' });
          summary += `; e ${displayName(cos)} prometeu um favor seu a ${displayName(creditor)} (${f.id})`;
          ctx.emit({ type: 'delegation.rogue_deal', countryId: me.countryId, salience: 0.6, data: { characterId: me.id, chiefOfStaffId: cos.id, favorId: f.id, creditorId: creditor.id } });
        }
        break;
      }
    }
  } else {
    summary = HANDLERS[def.id](run);
    p.agenda.blocksUsed += check.cost;
    if (check.destination) p.location = { ...check.destination };
  }
  p.agenda.log.push({ turn: ctx.turn, actionId: def.id, blocks: check.cost, delegated: input.delegate, outcome, summary });
  if (p.agenda.log.length > 40) p.agenda.log.splice(0, p.agenda.log.length - 40);
  ctx.emit({ type: 'agenda.action', countryId: me.countryId, salience: 0.3, data: { characterId: me.id, actionId: def.id, delegated: input.delegate, outcome, summary, blocks: check.cost } });
  return null;
}

/** Abre um novo ciclo de decisão (blocos zerados, volta para a base). */
export function openCycle(ctx: SystemContext, startTurn: number): void {
  const p = ctx.world.player!;
  const me = playerCharacter(ctx.world);
  p.agenda.cycleStartTurn = startTurn;
  p.agenda.cycleWeeks = ctx.registry.balance.player.time.cycleWeeks[p.timeMode];
  p.agenda.blocksUsed = 0;
  p.agenda.delegatedUsed = 0;
  p.agenda.blocksTotal = blocksFor(ctx.world, ctx.registry);
  if (me) p.location = { countryId: me.countryId, place: 'base' };
  p.bids = p.bids.filter((b) => b.untilTurn >= startTurn);
  void ageYears;
}
