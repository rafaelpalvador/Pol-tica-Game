/**
 * Tramitação (SPEC §13.1): apresentação → comissão (relator, emendas,
 * jabutis) → plenário da câmara baixa → câmara alta (decide ou só revisa) →
 * sanção ou veto (total/parcial) → derrubada do veto → lei. O rito vem do
 * regime (`legislativeProcedure`). Governo e parlamentares NPC apresentam
 * projetos; o governo libera verba para indecisos antes das votações.
 * Efeitos econômicos das políticas chegam com a rede causal (M7); aqui a lei
 * muda o nível da política e mexe com a imagem de quem a patrocinou.
 */
import { clamp, round } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import type { Ideology } from '../schema/characters.ts';
import type { CountryDef } from '../schema/country.ts';
import { effectiveHolder, seatKey, seatsOf } from '../offices/seats.ts';
import { displayName } from '../social/characters.ts';
import { settleFavorCall } from '../social/favors.ts';
import { clausesPrimaryEffect, desiredPrimary, fiscalAccounts } from '../economy/budget.ts';
import { Phase, type SimSystem, type SystemContext } from '../sim/pipeline.ts';
import { pushCard } from '../player/cards.ts';
import type {
  BillClause, BillOutcome, BillStage, BillState, Character, CountryState, VoteKind, VoteRecord, WorldState,
} from '../state/types.ts';
import { spatialGain } from './formula.ts';
import { billContext, castVotes, patronageOf, projectVote, sectorDependence as sectorDep, type ChamberId } from './chamber.ts';
import { applyClauses, idealNorm, levelFromNorm, policyNorm, policyPosition, snap } from './policy.ts';

/* ------------------------------------------------------------------ */
/* Consultas                                                            */
/* ------------------------------------------------------------------ */

export function procedureOf(registry: Registry, state: CountryState) {
  return registry.regimes.get(state.regime)!.legislativeProcedure;
}

/** A câmara alta vota neste país? */
export function upperVotes(registry: Registry, state: CountryState): boolean {
  return procedureOf(registry, state).upperRole !== 'none' && !!state.chambers.upper && state.chambers.upper.total > 0;
}

export function executiveHead(world: WorldState, def: CountryDef): Character | undefined {
  return effectiveHolder(world, world.offices[seatKey(def.id, def.headOfGovernment ? 'head_of_government' : 'head_of_state', 0)]);
}

export function headOfState(world: WorldState, def: CountryDef): Character | undefined {
  return effectiveHolder(world, world.offices[seatKey(def.id, 'head_of_state', 0)]);
}

/** Tipo de votação: emenda constitucional exige maioria qualificada. */
export function voteKindFor(registry: Registry, bill: BillState): VoteKind {
  return bill.clauses.some((c) => registry.policies.get(c.policyId)?.constitutional) ? 'qualified' : 'simple';
}

/** Parlamentares individuais vivos de um país. */
export function legislators(world: WorldState, countryId: string): Character[] {
  const out: Character[] = [];
  for (const s of seatsOf(world, countryId, 'legislator')) {
    const c = effectiveHolder(world, s);
    if (c?.alive) out.push(c);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Redação de projetos                                                  */
/* ------------------------------------------------------------------ */

/** Cláusulas que levam a política na direção do ideal (sem passar dele). */
export function draftClauses(registry: Registry, state: CountryState, ideal: Ideology, rng: Rng): BillClause[] {
  const b = registry.balance.legislature.bills;
  const gaps = registry.policyList.map((p) => {
    const cur = state.policies[p.id] ?? p.default;
    const gap = idealNorm(registry, p, ideal) - policyNorm(p, cur);
    return { p, gap, cur, score: Math.abs(gap) * p.salience * (p.constitutional ? b.constitutionalDraftWeight : 1) * rng.range(0.5, 1.5) };
  }).filter((x) => Math.abs(x.gap) >= 0.12).sort((a, c) => c.score - a.score || (a.p.id < c.p.id ? -1 : 1));
  const top = gaps[0];
  if (!top) return [];
  const n = rng.int(b.clauses[0], b.clauses[1]);
  const chosen = [top, ...gaps.filter((x) => x !== top && x.p.area === top.p.area)].slice(0, Math.max(1, n));
  const out: BillClause[] = [];
  for (const x of chosen) {
    const target = levelFromNorm(x.p, idealNorm(registry, x.p, ideal));
    const maxSteps = Math.max(1, Math.round(Math.abs(target - x.cur) / x.p.step));
    const steps = Math.min(maxSteps, rng.int(b.stepsPerClause[0], b.stepsPerClause[1]));
    const delta = round(Math.sign(x.gap) * steps * x.p.step, 4);
    if (snap(x.p, x.cur + delta) !== x.cur) out.push({ policyId: x.p.id, delta, jabuti: null, addedById: null });
  }
  return out;
}

function titleFor(ctx: SystemContext, area: string, rng: Rng, seq: number): string {
  const a = ctx.registry.policyAreas[area];
  return `${a ? rng.pick(a.titles) : 'Projeto de lei'} nº ${seq}/${ctx.date.year}`;
}

function chooseRapporteur(world: WorldState, state: CountryState, bill: BillState, rng: Rng): string | null {
  const people = legislators(world, state.id).filter((c) => c.partyId && c.id !== bill.sponsorId);
  if (!people.length) return null;
  const lower = state.chambers.lower;
  // Quem controla a pauta escolhe: a base do governo, se tiver maioria; senão a maior bancada.
  let pool = state.government.majority ? people.filter((c) => state.government.partyIds.includes(c.partyId!)) : [];
  if (!pool.length && lower) {
    const biggest = Object.entries(lower.seats).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
    pool = people.filter((c) => c.partyId === biggest);
  }
  if (!pool.length) pool = people;
  const top = [...pool].sort((a, b) => b.notoriety - a.notoriety || (a.id < b.id ? -1 : 1)).slice(0, 3);
  return rng.pick(top).id;
}

export interface NewBill {
  sponsor: Character | null;
  government: boolean;
  clauses: BillClause[];
  title?: string;
  urgency?: boolean;
  /** Área temática (padrão: a da primeira cláusula). */
  area?: string;
}

/** Protocola um projeto (de NPC ou do jogador). */
export function introduceBill(ctx: SystemContext, state: CountryState, input: NewBill, rng: Rng): BillState {
  const { world: w, registry: r, turn: t } = ctx;
  const b = r.balance.legislature.bills;
  const proc = procedureOf(r, state);
  const area = input.area ?? r.policies.get(input.clauses[0]!.policyId)!.area;
  const seq = ++w.nextBillSeq;
  const bill: BillState = {
    id: `b${seq}`, countryId: state.id, title: input.title ?? titleFor(ctx, area, rng, seq), area,
    sponsorId: input.sponsor?.id ?? null, sponsorPartyId: input.sponsor?.partyId ?? null, government: input.government,
    clauses: input.clauses.map((c) => ({ ...c, addedById: c.addedById ?? input.sponsor?.id ?? null })),
    stage: 'committee', stageUntilTurn: t, introducedTurn: t, rapporteurId: null, urgency: !!input.urgency, votes: [],
    fixedOrientations: {}, favorCalls: [], pressure: {}, vetoedClauses: [], playerInvolved: !!input.sponsor && input.sponsor.id === w.playerId,
  };
  if (proc.committee) {
    bill.rapporteurId = chooseRapporteur(w, state, bill, rng);
    const weeks = rng.int(b.committeeWeeks[0], b.committeeWeeks[1]);
    bill.stageUntilTurn = t + Math.max(1, Math.round(weeks * (bill.urgency ? b.urgencyFactor : 1)));
  } else toFloor(ctx, state, bill, 'floor_lower', rng);
  state.bills.push(bill);
  const ctxB = billContext(w, r, bill);
  ctx.emit({
    type: 'bill.introduced', countryId: state.id, salience: (state.lod === 'A' ? 0.35 : 0.25) + 0.3 * ctxB.salience,
    data: { billId: bill.id, title: bill.title, government: bill.government, sponsorId: bill.sponsorId, sponsor: input.sponsor ? displayName(input.sponsor) : null, player: bill.playerInvolved },
  });
  return bill;
}

function npcBill(ctx: SystemContext, def: CountryDef, state: CountryState, government: boolean, rng: Rng): void {
  const w = ctx.world;
  let sponsor: Character | undefined;
  let ideal: Ideology;
  if (government) {
    sponsor = executiveHead(w, def);
    if (!sponsor || sponsor.id === w.playerId) return; // o jogador governa: ele propõe
    const gov = state.government.partyIds.map((id) => w.parties[id]).filter((p) => !!p);
    const mean = gov.length ? gov.reduce((a, p) => ({ economic: a.economic + p!.ideology.economic / gov.length, social: a.social + p!.ideology.social / gov.length, national: a.national + p!.ideology.national / gov.length }), { economic: 0, social: 0, national: 0 }) : sponsor.ideology;
    ideal = { economic: (sponsor.ideology.economic + mean.economic) / 2, social: (sponsor.ideology.social + mean.social) / 2, national: (sponsor.ideology.national + mean.national) / 2 };
  } else {
    const people = legislators(w, def.id).filter((c) => c.id !== w.playerId && c.partyId);
    if (!people.length) return;
    sponsor = rng.pick(people);
    ideal = sponsor.ideology;
  }
  let clauses = draftClauses(ctx.registry, state, ideal, rng);
  // Responsabilidade fiscal (M6): com o primário abaixo do desejado, o governo não manda cláusula que piore as contas.
  // Com folga grande, simetricamente, não manda cláusula que aperte ainda mais as contas.
  if (government) {
    const gapP = desiredPrimary(ctx.registry, state) - fiscalAccounts(ctx.registry, state).primary;
    const tol = ctx.registry.balance.economy.fiscal.deficitTolerance;
    if (gapP > tol) clauses = clauses.filter((c) => clausesPrimaryEffect(ctx.registry, state, [c]) >= -1e-5);
    else if (gapP < -4 * tol) clauses = clauses.filter((c) => clausesPrimaryEffect(ctx.registry, state, [c]) <= 1e-5);
  }
  if (!clauses.length) return;
  if (government && !viable(ctx, state, sponsor, clauses)) {
    // Articulação prévia: o governo desidrata a proposta antes de mandá-la;
    // se nem assim passa, costuma engavetá-la.
    clauses = clauses.map((c) => ({ ...c, delta: Math.sign(c.delta) * ctx.registry.policies.get(c.policyId)!.step }));
    if (!viable(ctx, state, sponsor, clauses) && rng.chance(ctx.registry.balance.legislature.bills.shelveChance)) return;
  }
  introduceBill(ctx, state, { sponsor, government, clauses }, rng);
}

/** O governo conta votos antes de propor: o placar esperado na câmara baixa basta? */
function viable(ctx: SystemContext, state: CountryState, sponsor: Character, clauses: BillClause[]): boolean {
  const draft: BillState = {
    id: 'draft', countryId: state.id, title: '', area: '', sponsorId: sponsor.id, sponsorPartyId: sponsor.partyId ?? null, government: true,
    clauses, stage: 'committee', stageUntilTurn: ctx.turn, introducedTurn: ctx.turn, rapporteurId: null, urgency: false, votes: [],
    fixedOrientations: {}, favorCalls: [], pressure: {}, vetoedClauses: [], playerInvolved: false,
  };
  const proj = projectVote(ctx.world, ctx.registry, draft, 'lower', voteKindFor(ctx.registry, draft), ctx.turn);
  if (!proj) return true;
  return proj.expectedYes >= (proj.required ?? proj.total * (1 - ctx.registry.balance.legislature.decision.absence) / 2);
}

/* ------------------------------------------------------------------ */
/* Etapas                                                               */
/* ------------------------------------------------------------------ */

function toFloor(ctx: SystemContext, state: CountryState, bill: BillState, stage: BillStage, rng: Rng, weeks?: number): void {
  const b = ctx.registry.balance.legislature.bills;
  bill.stage = stage;
  const wk = weeks ?? (stage === 'floor_upper' ? rng.int(b.upperWeeks[0], b.upperWeeks[1]) : rng.int(b.floorDelayWeeks[0], b.floorDelayWeeks[1]));
  bill.stageUntilTurn = ctx.turn + Math.max(1, Math.round(wk * (bill.urgency ? b.urgencyFactor : 1)));
  // Jogador parlamentar: cartão para escolher o voto (padrão: seguir a orientação).
  const w = ctx.world;
  const me = w.playerId ? w.characters[w.playerId] : undefined;
  const p = w.player;
  if (p && me?.alive && me.countryId === state.id && stage !== 'floor_upper' && me.seatId?.startsWith(`${state.id}.legislator.`)) {
    p.billVotes[bill.id] = 'follow';
    pushCard(ctx, p, 'bill_vote', bill.sponsorId, ['follow', 'yes', 'no', 'abstain'], { billId: bill.id, title: bill.title }, bill.stageUntilTurn - ctx.turn);
  }
}

function toSanction(ctx: SystemContext, def: CountryDef, state: CountryState, bill: BillState, rng: Rng): void {
  const proc = procedureOf(ctx.registry, state);
  if (proc.veto === 'none') { enact(ctx, state, bill, bill.clauses, 'enacted'); return; }
  bill.stage = 'sanction';
  bill.stageUntilTurn = ctx.turn + ctx.registry.balance.legislature.bills.sanctionWeeks;
  const hos = headOfState(ctx.world, def);
  const p = ctx.world.player;
  if (p && hos && hos.id === ctx.world.playerId) {
    p.billSanctions[bill.id] = 'sign';
    pushCard(ctx, p, 'bill_sanction', bill.sponsorId, proc.veto === 'partial' ? ['sign', 'veto', 'veto_partial'] : ['sign', 'veto'], { billId: bill.id, title: bill.title }, bill.stageUntilTurn - ctx.turn);
  }
  void rng;
}

/** Relator: pode desidratar cláusulas de que discorda e pendurar um jabuti para o seu setor. */
function committee(ctx: SystemContext, state: CountryState, bill: BillState, rng: Rng): void {
  const { world: w, registry: r } = ctx;
  const b = r.balance.legislature.bills;
  const rap = bill.rapporteurId ? w.characters[bill.rapporteurId] : undefined;
  if (rap?.alive && rap.id !== w.playerId) {
    const axis = r.balance.elections.vote.axisWeights;
    const sq = policyPosition(r, state.policies);
    for (const c of [...bill.clauses]) {
      if (c.jabuti) continue;
      const g = spatialGain(rap.ideology, sq, policyPosition(r, applyClauses(r, state.policies, [c])), axis);
      if (g < -0.5 && rng.chance(b.dehydrateChance)) {
        const def = r.policies.get(c.policyId)!;
        const smaller = round(c.delta - Math.sign(c.delta) * def.step, 4);
        if (Math.abs(smaller) < def.step / 2) bill.clauses = bill.clauses.filter((x) => x !== c); else c.delta = smaller;
        ctx.emit({ type: 'bill.amended', countryId: state.id, salience: 0.3, data: { billId: bill.id, title: bill.title, by: rap.id, name: displayName(rap), kind: 'desidratação', policyId: c.policyId } });
      }
    }
    if (rng.chance(b.jabutiChance)) {
      const j = jabutiFor(r, w, state, bill, rap, rng);
      if (j) {
        bill.clauses.push(j);
        ctx.emit({ type: 'bill.amended', countryId: state.id, salience: 0.4, data: { billId: bill.id, title: bill.title, by: rap.id, name: displayName(rap), kind: 'jabuti', policyId: j.policyId, sector: j.jabuti } });
      }
    }
  }
  if (!bill.clauses.some((c) => !c.jabuti)) { end(ctx, state, bill, 'withdrawn', []); return; }
  toFloor(ctx, state, bill, 'floor_lower', rng);
}

/** Jabuti: cláusula de outra área que favorece o setor de quem a pendura. */
export function jabutiFor(registry: Registry, world: WorldState, state: CountryState, bill: BillState, author: Character, rng: Rng, sectorId?: string): BillClause | null {
  const deps = Object.entries(sectorDep(world, registry, author)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const sector = sectorId ?? deps[0]?.[0];
  if (!sector) return null;
  const options = registry.policyList.filter((p) => p.area !== bill.area && (p.sectors[sector] ?? 0) !== 0 && !p.constitutional
    && !bill.clauses.some((c) => c.policyId === p.id));
  if (!options.length) return null;
  const p = rng.pick(options);
  const cur = state.policies[p.id] ?? p.default;
  const delta = round(Math.sign(p.sectors[sector]!) * p.step, 4);
  if (snap(p, cur + delta) === cur) return null;
  return { policyId: p.id, delta, jabuti: sector, addedById: author.id };
}


/** O governo libera verba a indecisos quando o placar está apertado. */
function governmentWhip(ctx: SystemContext, def: CountryDef, state: CountryState, bill: BillState, chamber: ChamberId, kind: VoteKind): void {
  const { world: w, registry: r, turn: t } = ctx;
  if (!bill.government || chamber !== 'lower') return;
  const head = executiveHead(w, def);
  if (!head || head.id === w.playerId) return;
  const proj = projectVote(w, r, bill, chamber, kind, t);
  if (!proj) return;
  const need = proj.required ?? proj.total * 0.5;
  if (proj.expectedYes >= need + 0.03 * proj.total) return;
  const nb = r.balance.legislature.npcNegotiation;
  const targets = proj.members.filter((m) => m.characterId && m.characterId !== w.playerId && m.utility > -nb.swingBand && m.utility < 0.02)
    .sort((a, b) => Math.abs(a.utility) - Math.abs(b.utility) || (a.characterId! < b.characterId! ? -1 : 1)).slice(0, nb.targetsPerVote);
  let given = 0;
  for (const m of targets) {
    if (state.verbaPool < 1) break;
    givePatronage(r, state, m.characterId!, r.balance.legislature.patronage.verba, t);
    state.verbaPool = round(state.verbaPool - 1, 3);
    given++;
  }
  if (given) ctx.emit({ type: 'bill.patronage', countryId: state.id, salience: 0.3, data: { billId: bill.id, title: bill.title, count: given } });
}

export function givePatronage(registry: Registry, state: CountryState, characterId: string, amount: number, turn: number): void {
  const cur = patronageOf(registry, state, characterId, turn);
  state.patronage[characterId] = { value: round(Math.min(registry.balance.legislature.patronage.max, cur + amount), 4), turn };
}

function vote(ctx: SystemContext, def: CountryDef, state: CountryState, bill: BillState, chamber: ChamberId, kind: VoteKind, rng: Rng): VoteRecord {
  governmentWhip(ctx, def, state, bill, chamber, kind);
  const rec = castVotes(ctx.world, ctx.registry, bill, chamber, kind, rng, ctx.turn);
  bill.votes.push(rec);
  settleCalls(ctx, bill, rec);
  const p = ctx.world.player;
  if (p) {
    p.cards = p.cards.filter((c) => !(c.kind === 'bill_vote' && c.data.billId === bill.id));
    delete p.billVotes[bill.id];
  }
  const sal = billContext(ctx.world, ctx.registry, bill).salience;
  ctx.emit({
    type: 'bill.vote', countryId: state.id, salience: (state.lod === 'A' ? 0.4 : 0.3) + 0.3 * sal + (rec.passed ? 0 : 0.05),
    data: { billId: bill.id, title: bill.title, chamber, kind, yes: rec.yes, no: rec.no, abstain: rec.abstain, absent: rec.absent, total: rec.total, passed: rec.passed, player: bill.playerInvolved },
  });
  return rec;
}

/** Favores cobrados para este voto: pagos se o devedor votou como pedido; calote se não. */
function settleCalls(ctx: SystemContext, bill: BillState, rec: VoteRecord): void {
  const keep = [];
  for (const call of bill.favorCalls) {
    const v = rec.roll[call.debtorId];
    const f = ctx.world.favors[call.favorId];
    if (!v || !f || f.status !== 'open') { if (f?.status === 'open' && !v) keep.push(call); continue; }
    if (v === 'absent') { keep.push(call); continue; }
    const paid = call.direction > 0 ? v === 'yes' : v === 'no' || v === 'abstain';
    settleFavorCall(ctx.world, ctx.registry, f, ctx.turn, paid);
    ctx.emit({ type: paid ? 'favor.paid' : 'favor.refused', countryId: bill.countryId, salience: paid ? 0.25 : 0.4, data: { favorId: f.id, creditorId: call.creditorId, debtorId: call.debtorId, billId: bill.id } });
  }
  bill.favorCalls = keep;
}

function sanction(ctx: SystemContext, def: CountryDef, state: CountryState, bill: BillState, rng: Rng): void {
  const { world: w, registry: r } = ctx;
  const proc = procedureOf(r, state);
  const hos = headOfState(w, def);
  let decision: 'sign' | 'veto' | 'veto_partial' = 'sign';
  let vetoed: number[] = [];
  const axis = r.balance.elections.vote.axisWeights;
  const sq = policyPosition(r, state.policies);
  if (hos && hos.id === w.playerId) {
    decision = w.player?.billSanctions[bill.id] ?? 'sign';
    if (decision === 'veto_partial') vetoed = bill.clauses.map((c, i) => ({ c, i })).filter(({ c }) => c.jabuti || spatialGain(hos.ideology, sq, policyPosition(r, applyClauses(r, state.policies, [c])), axis) < 0).map((x) => x.i);
  } else if (hos) {
    const ctxB = billContext(w, r, bill);
    const head = executiveHead(w, def);
    let g = spatialGain(hos.ideology, ctxB.sq, ctxB.next, axis, ctxB.shiftScale);
    if (bill.government && head && (head.id === hos.id || state.government.partyIds.includes(hos.partyId ?? ''))) g += r.balance.legislature.orientation.governmentBillBonus;
    if (g < -0.25) decision = 'veto';
    else if (proc.veto === 'partial') {
      vetoed = bill.clauses.map((c, i) => ({ c, i, g: spatialGain(hos.ideology, sq, policyPosition(r, applyClauses(r, state.policies, [c])), axis) }))
        .filter((x) => (x.c.jabuti && rng.chance(0.5)) || x.g < -0.6).map((x) => x.i);
      if (vetoed.length && vetoed.length < bill.clauses.length) decision = 'veto_partial';
      else vetoed = [];
    }
  }
  if (w.player) { delete w.player.billSanctions[bill.id]; w.player.cards = w.player.cards.filter((c) => !(c.kind === 'bill_sanction' && c.data.billId === bill.id)); }
  if (decision === 'veto_partial' && (!vetoed.length || vetoed.length >= bill.clauses.length)) decision = vetoed.length ? 'veto' : 'sign';
  if (decision === 'sign') { enact(ctx, state, bill, bill.clauses, 'enacted'); return; }
  ctx.emit({
    type: 'bill.vetoed', countryId: state.id, salience: state.lod === 'A' ? 0.6 : 0.45,
    data: { billId: bill.id, title: bill.title, partial: decision === 'veto_partial', clauses: decision === 'veto_partial' ? vetoed.length : bill.clauses.length, by: hos?.id ?? null, name: hos ? displayName(hos) : null, player: bill.playerInvolved },
  });
  if (decision === 'veto_partial') {
    // A parte sancionada vira lei já; o resto espera a derrubada.
    applyLaw(ctx, state, bill, bill.clauses.filter((_, i) => !vetoed.includes(i)));
    bill.vetoedClauses = vetoed;
  } else bill.vetoedClauses = bill.clauses.map((_, i) => i);
  if (proc.overrideMajority === null) { end(ctx, state, bill, decision === 'veto_partial' ? 'enacted' : 'vetoed', decision === 'veto_partial' ? bill.clauses.filter((_, i) => !vetoed.includes(i)) : []); return; }
  bill.stage = 'override';
  bill.stageUntilTurn = ctx.turn + r.balance.legislature.bills.overrideWeeks;
}

function override(ctx: SystemContext, def: CountryDef, state: CountryState, bill: BillState, rng: Rng): void {
  const vetoed = bill.clauses.filter((_, i) => bill.vetoedClauses.includes(i));
  const sanctioned = bill.clauses.filter((_, i) => !bill.vetoedClauses.includes(i));
  // Vota-se a manutenção do texto vetado.
  const probe: BillState = { ...bill, clauses: vetoed };
  const lower = vote(ctx, def, state, probe, 'lower', 'override', rng);
  bill.votes = probe.votes; bill.favorCalls = probe.favorCalls;
  let ok = lower.passed;
  if (ok && procedureOf(ctx.registry, state).upperRole === 'full' && upperVotes(ctx.registry, state)) {
    const upper = vote(ctx, def, state, probe, 'upper', 'override', rng);
    bill.votes = probe.votes;
    ok = upper.passed;
  }
  if (ok) {
    applyLaw(ctx, state, bill, vetoed);
    ctx.emit({ type: 'bill.veto_overridden', countryId: state.id, salience: 0.6, data: { billId: bill.id, title: bill.title, player: bill.playerInvolved } });
    end(ctx, state, bill, 'enacted', bill.clauses);
  } else end(ctx, state, bill, sanctioned.length ? 'enacted' : 'vetoed', sanctioned);
}

/** Aplica cláusulas às políticas do país e a reação pública a quem patrocinou. */
function applyLaw(ctx: SystemContext, state: CountryState, bill: BillState, clauses: readonly BillClause[]): void {
  if (!clauses.length) return;
  const { world: w, registry: r } = ctx;
  const ctxB = billContext(w, r, bill, [...clauses]);
  state.policies = applyClauses(r, state.policies, clauses);
  const pr = r.balance.legislature.publicReaction;
  const def = r.countryById.get(state.id)!;
  const effect = ctxB.salience * ctxB.publicOpinion;
  if (bill.government) {
    const head = executiveHead(w, def);
    if (head) head.popularity = round(clamp(head.popularity + pr.popularity * effect, 0, 100), 2);
    for (const pid of state.government.partyIds) { const p = w.parties[pid]; if (p) p.brand = round(p.brand + pr.brand * effect, 4); }
  }
  const sponsor = bill.sponsorId ? w.characters[bill.sponsorId] : undefined;
  if (sponsor?.alive) {
    sponsor.notoriety = round(clamp(sponsor.notoriety + 1 + 2 * ctxB.salience, 0, 100), 2);
    if (!bill.government) sponsor.popularity = round(clamp(sponsor.popularity + pr.popularity * 0.5 * effect, 0, 100), 2);
  }
}

function enact(ctx: SystemContext, state: CountryState, bill: BillState, clauses: readonly BillClause[], outcome: BillOutcome): void {
  applyLaw(ctx, state, bill, clauses);
  end(ctx, state, bill, outcome, [...clauses]);
}

function end(ctx: SystemContext, state: CountryState, bill: BillState, outcome: BillOutcome, enacted: BillClause[]): void {
  state.bills = state.bills.filter((b) => b !== bill);
  state.legislativeRecord.push({
    id: bill.id, title: bill.title, area: bill.area, government: bill.government, sponsorId: bill.sponsorId, sponsorPartyId: bill.sponsorPartyId,
    introducedTurn: bill.introducedTurn, endedTurn: ctx.turn, outcome, enacted: enacted.map((c) => ({ ...c })), clauses: bill.clauses.map((c) => ({ ...c })), votes: bill.votes,
  });
  const max = ctx.registry.balance.legislature.bills.lawHistory;
  if (state.legislativeRecord.length > max) state.legislativeRecord.splice(0, state.legislativeRecord.length - max);
  const p = ctx.world.player;
  if (p) {
    p.cards = p.cards.filter((c) => !((c.kind === 'bill_vote' || c.kind === 'bill_sanction') && c.data.billId === bill.id));
    delete p.billVotes[bill.id]; delete p.billSanctions[bill.id];
  }
  const sal = billContext(ctx.world, ctx.registry, { ...bill, clauses: bill.clauses }).salience;
  ctx.emit({
    type: outcome === 'enacted' ? 'law.enacted' : 'bill.ended', countryId: state.id,
    salience: (state.lod === 'A' ? 0.45 : 0.3) + 0.35 * sal,
    data: { billId: bill.id, title: bill.title, outcome, government: bill.government, sponsorId: bill.sponsorId, clauses: enacted.length, player: bill.playerInvolved },
  });
}

function advance(ctx: SystemContext, def: CountryDef, state: CountryState, bill: BillState, rng: Rng): void {
  const r = ctx.registry;
  const proc = procedureOf(r, state);
  const kind = voteKindFor(r, bill);
  switch (bill.stage) {
    case 'committee': committee(ctx, state, bill, rng); return;
    case 'floor_lower': {
      const rec = vote(ctx, def, state, bill, 'lower', kind, rng);
      if (!rec.passed) { end(ctx, state, bill, 'rejected', []); return; }
      if (upperVotes(r, state)) toFloor(ctx, state, bill, 'floor_upper', rng);
      else toSanction(ctx, def, state, bill, rng);
      return;
    }
    case 'floor_upper': {
      const rec = vote(ctx, def, state, bill, 'upper', kind, rng);
      if (rec.passed) { toSanction(ctx, def, state, bill, rng); return; }
      if (proc.upperRole === 'full') { end(ctx, state, bill, 'rejected', []); return; }
      // Câmara revisora: a baixa pode insistir por maioria absoluta.
      toFloor(ctx, state, bill, 'lower_review', rng);
      return;
    }
    case 'lower_review': {
      const rec = vote(ctx, def, state, bill, 'lower', kind === 'qualified' ? 'qualified' : 'absolute', rng);
      if (rec.passed) toSanction(ctx, def, state, bill, rng); else end(ctx, state, bill, 'rejected', []);
      return;
    }
    case 'sanction': sanction(ctx, def, state, bill, rng); return;
    case 'override': override(ctx, def, state, bill, rng); return;
  }
}

/* ------------------------------------------------------------------ */
/* Sistema                                                              */
/* ------------------------------------------------------------------ */

function run(ctx: SystemContext): void {
  const { world: w, registry: r, turn: t } = ctx;
  const lb = r.balance.legislature;
  for (const { def, state } of ctx.countries()) {
    if (!state.chambers.lower || state.chambers.lower.total <= 0) continue;
    const lod = state.lod;
    state.verbaPool = round(Math.min(2 * lb.npcNegotiation.verbaPerYear[lod], state.verbaPool + lb.npcNegotiation.verbaPerYear[lod] / r.world.weeksPerYear), 3);
    const rng = ctx.rng('legislature', def.id);
    if (state.bills.length < lb.bills.maxActive[lod] && rng.chance(lb.bills.governmentPerYear[lod] / r.world.weeksPerYear)) npcBill(ctx, def, state, true, rng);
    if (state.bills.length < lb.bills.maxActive[lod] && rng.chance(lb.bills.memberPerYear[lod] / r.world.weeksPerYear)) npcBill(ctx, def, state, false, rng);
    for (const bill of [...state.bills]) {
      if (!state.bills.includes(bill)) continue;
      if (t - bill.introducedTurn > lb.bills.staleWeeks && (bill.stage === 'committee' || bill.stage === 'floor_lower')) { end(ctx, state, bill, 'archived', []); continue; }
      if (bill.stageUntilTurn <= t) advance(ctx, def, state, bill, ctx.rng('bill', bill.id, bill.stage, bill.votes.length));
    }
    // Limpeza da patronagem já evaporada (e de quem morreu).
    if (t % 13 === 0) {
      for (const [id, p] of Object.entries(state.patronage)) {
        if (!w.characters[id]?.alive || p.value * Math.pow(0.5, (t - p.turn) / lb.patronage.halfLifeWeeks) < 0.02) delete state.patronage[id];
      }
    }
  }
}

export const legislatureSystem: SimSystem = { id: 'm5.legislature', phase: Phase.Institutions, run };

export { advance as advanceBill, end as endBill };
