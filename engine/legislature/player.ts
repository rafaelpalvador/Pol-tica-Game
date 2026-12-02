/**
 * O jogador no Legislativo (SPEC §13): propor, emendar, negociar votos e
 * manobrar a tramitação. Validação (`checkLegislative`) é pura; os handlers
 * rodam na fase 0 via comando `agenda.do`.
 */
import { round } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import type { AgendaActionDef } from '../schema/player.ts';
import type { PolicyDef } from '../schema/legislature.ts';
import { displayName } from '../social/characters.ts';
import { createFavor } from '../social/favors.ts';
import { adjustRelation } from '../social/relations.ts';
import type { SystemContext } from '../sim/pipeline.ts';
import type { BillClause, BillState, Character, CountryState, WorldState } from '../state/types.ts';
import { snap } from './policy.ts';
import { endBill, executiveHead, givePatronage, introduceBill } from './bills.ts';

export const BILL_OFFERS = ['verba', 'cargo', 'favor', 'pressao'] as const;
export type BillOffer = (typeof BILL_OFFERS)[number];
export const BILL_TACTICS = ['adiar', 'desidratar', 'retirar', 'urgencia', 'orientar_sim', 'orientar_nao', 'liberar'] as const;
export type BillTactic = (typeof BILL_TACTICS)[number];

export interface LegislativeInput {
  targetId?: string;
  billId?: string;
  policyId?: string;
  delta?: number;
  offer?: BillOffer;
  stance?: 'yes' | 'no';
  tactic?: BillTactic;
}

/** Ocupa uma cadeira de parlamentar no seu país? */
export function isLegislator(c: Character): boolean {
  return !!c.seatId && c.seatId.startsWith(`${c.countryId}.legislator.`);
}

/** Chefe do Executivo do seu país (quem fala pelo governo). */
export function isExecutive(world: WorldState, registry: Registry, c: Character): boolean {
  const def = registry.countryById.get(c.countryId);
  return !!def && executiveHead(world, def)?.id === c.id;
}

function isPartyLeader(world: WorldState, c: Character): boolean {
  return !!c.partyId && world.parties[c.partyId]?.leaderId === c.id;
}

const FLOOR_STAGES = new Set(['committee', 'floor_lower', 'floor_upper', 'lower_review']);

/** Delta válido: múltiplo do passo, não nulo, dentro do limite, e muda de fato o nível. */
export function checkDelta(def: PolicyDef, current: number, delta: number | undefined, maxSteps: number): string | null {
  if (delta === undefined || !Number.isFinite(delta) || delta === 0) return 'informe a mudança (delta)';
  const steps = delta / def.step;
  if (Math.abs(steps - Math.round(steps)) > 1e-6) return `a mudança deve ser múltiplo de ${def.step}`;
  if (Math.abs(Math.round(steps)) > maxSteps) return `no máximo ${maxSteps} passos por cláusula`;
  if (snap(def, current + delta) === current) return 'a política já está no limite';
  return null;
}

function billOf(world: WorldState, c: Character, billId: string | undefined): BillState | undefined {
  return billId ? world.countries[c.countryId]?.bills.find((b) => b.id === billId) : undefined;
}

/** Valida uma ação legislativa (sem mudar nada). Devolve o motivo do bloqueio ou null. */
export function checkLegislative(world: WorldState, registry: Registry, c: Character, def: AgendaActionDef, input: LegislativeInput): string | null {
  const state = world.countries[c.countryId];
  if (!state?.chambers.lower || state.chambers.lower.total <= 0) return 'seu país não tem Legislativo';
  const lb = registry.balance.legislature;
  const maxSteps = lb.bills.stepsPerClause[1] * 2;
  const leg = isLegislator(c);
  const exec = isExecutive(world, registry, c);
  if (def.id === 'propose_bill') {
    if (!leg && !exec) return 'só parlamentares ou o chefe do governo propõem leis';
    const p = input.policyId ? registry.policies.get(input.policyId) : undefined;
    if (!p) return 'escolha uma política';
    const mine = state.bills.filter((b) => b.sponsorId === c.id).length;
    if (mine >= (def.params.maxActive ?? 3)) return 'você já tem projetos demais tramitando';
    return checkDelta(p, state.policies[p.id] ?? p.default, input.delta, maxSteps);
  }
  const bill = billOf(world, c, input.billId);
  if (!bill) return 'escolha um projeto em tramitação';
  if (def.id === 'amend_bill') {
    if (!leg && bill.rapporteurId !== c.id) return 'só parlamentares emendam';
    if (bill.stage !== 'committee' && bill.stage !== 'floor_lower') return 'fase de emendas encerrada';
    const p = input.policyId ? registry.policies.get(input.policyId) : undefined;
    if (!p) return 'escolha uma política';
    if (bill.clauses.length >= (def.params.maxClauses ?? 6) && !bill.clauses.some((x) => x.policyId === p.id)) return 'o projeto já tem cláusulas demais';
    return checkDelta(p, state.policies[p.id] ?? p.default, input.delta, maxSteps);
  }
  if (def.id === 'negotiate_vote') {
    if (!FLOOR_STAGES.has(bill.stage)) return 'o projeto não está em votação';
    const t = input.targetId ? world.characters[input.targetId] : undefined;
    if (!t?.alive || !isLegislator(t) || t.countryId !== c.countryId) return 'escolha um parlamentar do seu país';
    if (t.id === c.id) return 'não dá para negociar consigo mesmo';
    if (!input.offer) return 'escolha a moeda (verba, cargo, favor ou pressão)';
    if (input.offer === 'verba' || input.offer === 'cargo') {
      if (!exec) return 'só o governo tem verba e cargos para oferecer';
      if (input.offer === 'verba' && state.verbaPool < 1) return 'a verba de emendas acabou';
    }
    if (input.offer === 'favor') {
      if (!input.stance) return 'diga como quer o voto (sim ou não)';
      const open = Object.values(world.favors).some((f) => f.status === 'open' && f.creditorId === c.id && f.debtorId === t.id && !bill.favorCalls.some((x) => x.favorId === f.id));
      if (!open) return `${displayName(t)} não lhe deve favor livre`;
    }
    if (input.offer === 'pressao' && c.notoriety < (def.params.pressureNotoriety ?? 30)) return `exige notoriedade ${def.params.pressureNotoriety ?? 30}+`;
    return null;
  }
  if (def.id === 'bill_tactic') {
    const tac = input.tactic;
    if (!tac) return 'escolha a tática';
    if (!FLOOR_STAGES.has(bill.stage)) return 'o projeto já saiu do Legislativo';
    const sponsor = bill.sponsorId === c.id;
    const rap = bill.rapporteurId === c.id;
    switch (tac) {
      case 'adiar': return sponsor || rap || (bill.government && exec) || isPartyLeader(world, c) ? null : 'só autor, relator, governo ou líder adiam';
      case 'desidratar': {
        if (!sponsor && !rap) return 'só o autor ou o relator desidratam';
        if (!input.policyId || !bill.clauses.some((x) => x.policyId === input.policyId)) return 'escolha a cláusula a desidratar';
        return null;
      }
      case 'retirar': return sponsor || (bill.government && exec) ? null : 'só o autor retira o projeto';
      case 'urgencia':
        if (bill.urgency) return 'o projeto já tramita em urgência';
        return (bill.government && exec) || (sponsor && isPartyLeader(world, c)) ? null : 'urgência é pedido do governo ou de líder autor';
      default:
        if (!isPartyLeader(world, c)) return 'só o líder do partido orienta a bancada';
        return null;
    }
  }
  return null;
}

/** Setor que mais ganha com a mudança (para rotular um jabuti). */
function sectorFor(p: PolicyDef, delta: number): string | null {
  let best: string | null = null;
  let v = 0;
  for (const [s, w] of Object.entries(p.sectors).sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const g = Math.sign(delta) * w;
    if (g > v) { v = g; best = s; }
  }
  return best;
}

export interface LegRun { ctx: SystemContext; me: Character; def: AgendaActionDef; input: LegislativeInput; mult: number; rng: Rng }

function stateOf(r: LegRun): CountryState { return r.ctx.world.countries[r.me.countryId]!; }

export function proposeBill(r: LegRun): string {
  const { ctx, me, input } = r;
  const state = stateOf(r);
  const gov = isExecutive(ctx.world, ctx.registry, me);
  const clause: BillClause = { policyId: input.policyId!, delta: input.delta!, jabuti: null, addedById: me.id };
  const bill = introduceBill(ctx, state, { sponsor: me, government: gov, clauses: [clause] }, r.rng);
  bill.playerInvolved = true;
  me.notoriety = round(Math.min(100, me.notoriety + (r.def.params.notoriety ?? 1) * r.mult), 2);
  return `${bill.title} protocolado${gov ? ' (projeto do governo)' : ''}`;
}

export function amendBill(r: LegRun): string {
  const { ctx, me, input } = r;
  const bill = billOf(ctx.world, me, input.billId)!;
  const p = ctx.registry.policies.get(input.policyId!)!;
  const existing = bill.clauses.find((c) => c.policyId === p.id);
  if (existing) { existing.delta = input.delta!; existing.addedById = me.id; }
  else bill.clauses.push({ policyId: p.id, delta: input.delta!, jabuti: p.area === bill.area ? null : sectorFor(p, input.delta!) ?? 'outros', addedById: me.id });
  bill.playerInvolved = true;
  ctx.emit({ type: 'bill.amended', countryId: me.countryId, salience: 0.35, data: { billId: bill.id, title: bill.title, by: me.id, name: displayName(me), kind: existing ? 'emenda' : p.area === bill.area ? 'emenda' : 'jabuti', policyId: p.id, player: true } });
  return `${existing ? 'cláusula alterada' : 'cláusula incluída'} em ${bill.title}: ${p.name} ${input.delta! > 0 ? '+' : ''}${input.delta}`;
}

export function negotiateVote(r: LegRun): string {
  const { ctx, me, input } = r;
  const w = ctx.world;
  const reg = ctx.registry;
  const state = stateOf(r);
  const bill = billOf(w, me, input.billId)!;
  const t = w.characters[input.targetId!]!;
  bill.playerInvolved = true;
  const pb = reg.balance.legislature.patronage;
  switch (input.offer!) {
    case 'verba':
      givePatronage(reg, state, t.id, pb.verba * r.mult, ctx.turn);
      state.verbaPool = round(state.verbaPool - 1, 3);
      adjustRelation(reg, t, me.id, { opinion: 2 });
      return `verba liberada para a base de ${displayName(t)} (pesa a favor do governo)`;
    case 'cargo': {
      givePatronage(reg, state, t.id, pb.cargo * r.mult, ctx.turn);
      createFavor(w, reg, ctx.turn, { creditorId: t.id, debtorId: me.id, weight: 'medium', origin: { type: 'promessa de cargo', description: `cargo prometido pelo voto em ${bill.title}` }, visibility: 'secret' });
      adjustRelation(reg, t, me.id, { opinion: 4, trust: 2 });
      return `cargo prometido a ${displayName(t)}: você passa a dever um favor médio`;
    }
    case 'favor': {
      const f = Object.values(w.favors).find((x) => x.status === 'open' && x.creditorId === me.id && x.debtorId === t.id && !bill.favorCalls.some((y) => y.favorId === x.id))!;
      bill.favorCalls.push({ favorId: f.id, debtorId: t.id, creditorId: me.id, direction: input.stance === 'no' ? -1 : 1 });
      return `favor ${f.id} cobrado: ${displayName(t)} deve votar ${input.stance === 'no' ? 'não' : 'sim'}`;
    }
    case 'pressao':
      bill.pressure[t.id] = round((bill.pressure[t.id] ?? 0) + (r.def.params.pressure ?? 0.6) * r.mult, 3);
      adjustRelation(reg, t, me.id, { opinion: -(r.def.params.pressureGrudge ?? 3) });
      return `pressão pública sobre ${displayName(t)} (a opinião do eleitorado pesa mais no voto dele)`;
  }
}

export function billTactic(r: LegRun): string {
  const { ctx, me, input } = r;
  const w = ctx.world;
  const state = stateOf(r);
  const bill = billOf(w, me, input.billId)!;
  const lb = ctx.registry.balance.legislature.bills;
  bill.playerInvolved = true;
  switch (input.tactic!) {
    case 'adiar':
      bill.stageUntilTurn += lb.postponeWeeks;
      return `${bill.title} adiado em ${lb.postponeWeeks} semanas`;
    case 'urgencia':
      bill.urgency = true;
      bill.stageUntilTurn = ctx.turn + Math.max(1, Math.ceil((bill.stageUntilTurn - ctx.turn) * lb.urgencyFactor));
      return `${bill.title} em regime de urgência`;
    case 'retirar':
      endBill(ctx, state, bill, 'withdrawn', []);
      return `${bill.title} retirado de pauta`;
    case 'desidratar': {
      const c = bill.clauses.find((x) => x.policyId === input.policyId)!;
      const step = ctx.registry.policies.get(c.policyId)!.step;
      const smaller = round(c.delta - Math.sign(c.delta) * step, 4);
      if (Math.abs(smaller) < step / 2) bill.clauses = bill.clauses.filter((x) => x !== c); else c.delta = smaller;
      if (!bill.clauses.some((x) => !x.jabuti)) { endBill(ctx, state, bill, 'withdrawn', []); return `${bill.title} esvaziado e retirado`; }
      return `${bill.title} desidratado (${c.policyId})`;
    }
    default: {
      const v = input.tactic === 'orientar_sim' ? 1 : input.tactic === 'orientar_nao' ? -1 : 0;
      bill.fixedOrientations[me.partyId!] = v;
      const party = w.parties[me.partyId!]!;
      return `${party.short} orientado a ${v > 0 ? 'votar sim' : v < 0 ? 'votar não' : 'votar livremente'} em ${bill.title}`;
    }
  }
}
