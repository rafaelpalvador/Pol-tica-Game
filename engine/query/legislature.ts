/**
 * Visão do Legislativo (M5): políticas vigentes, projetos em tramitação,
 * placar projetado com informação imperfeita, leis e índice de unidade
 * partidária. Somente leitura.
 */
import { clamp, round } from '../core/math.ts';
import { deriveRng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import { projectVote } from '../legislature/chamber.ts';
import { policyNorm } from '../legislature/policy.ts';
import { procedureOf, upperVotes, voteKindFor } from '../legislature/bills.ts';
import { getRelation } from '../social/relations.ts';
import type { BillClause, BillStage, BillState, BillSummary, CountryState, VoteRecord, WorldState } from '../state/types.ts';
import { dateOf, personRef } from './views.ts';

export const STAGE_LABELS: Record<BillStage, string> = {
  committee: 'Comissão', floor_lower: 'Plenário (câmara baixa)', floor_upper: 'Câmara alta', lower_review: 'Volta à câmara baixa',
  sanction: 'Sanção', override: 'Análise do veto',
};

export const OUTCOME_LABELS: Record<BillSummary['outcome'], string> = {
  enacted: 'Virou lei', rejected: 'Rejeitado', vetoed: 'Vetado', withdrawn: 'Retirado', archived: 'Arquivado',
};

/**
 * Índice de Rice por partido: média de |sim − não| / (sim + não) nas votações
 * registradas (1 = bancada unida, 0 = rachada ao meio).
 */
export function partyUnity(state: CountryState, chamber: 'lower' | 'upper' = 'lower'): Record<string, { rice: number; votes: number }> {
  const acc: Record<string, { s: number; n: number }> = {};
  const recs: VoteRecord[] = [...state.legislativeRecord.flatMap((b) => b.votes), ...state.bills.flatMap((b) => b.votes)];
  for (const v of recs) {
    if (v.chamber !== chamber) continue;
    for (const [pid, t] of Object.entries(v.byParty)) {
      const d = t.yes + t.no;
      if (d < 2) continue;
      const a = (acc[pid] ??= { s: 0, n: 0 });
      a.s += Math.abs(t.yes - t.no) / d; a.n++;
    }
  }
  return Object.fromEntries(Object.entries(acc).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, a]) => [k, { rice: round(a.s / a.n, 3), votes: a.n }]));
}

function clauseView(world: WorldState, registry: Registry, state: CountryState, c: BillClause) {
  const p = registry.policies.get(c.policyId);
  const cur = state.policies[c.policyId] ?? p?.default ?? 0;
  const by = c.addedById ? world.characters[c.addedById] : undefined;
  return {
    policyId: c.policyId, name: p?.name ?? c.policyId, unit: p?.unit ?? '', delta: c.delta, current: cur, after: round(cur + c.delta, 4),
    jabuti: c.jabuti, constitutional: !!p?.constitutional, addedBy: by ? personRef(world, registry, by) : null,
  };
}

function voteView(world: WorldState, registry: Registry, v: VoteRecord) {
  return {
    date: dateOf(registry, v.turn), chamber: v.chamber, kind: v.kind, total: v.total, passed: v.passed,
    yes: v.yes, no: v.no, abstain: v.abstain, absent: v.absent,
    byParty: Object.entries(v.byParty).sort((a, b) => (b[1].yes + b[1].no) - (a[1].yes + a[1].no)).map(([pid, t]) => ({ partyId: pid, short: world.parties[pid]?.short ?? pid, orientation: v.orientations[pid] ?? 0, ...t })),
  };
}

/**
 * Placar projetado como o jogador o enxerga: cada parlamentar tem uma faixa
 * de incerteza que encolhe com a relação (confiança/opinião); líderes
 * declaram a orientação da bancada, às vezes mentindo.
 */
export function projectedScoreboard(world: WorldState, registry: Registry, bill: BillState, viewerId: string | null) {
  const state = world.countries[bill.countryId]!;
  const chamber = bill.stage === 'floor_upper' ? 'upper' : 'lower';
  const kind = bill.stage === 'lower_review' ? (voteKindFor(registry, bill) === 'qualified' ? 'qualified' : 'absolute') : bill.stage === 'override' ? 'override' : voteKindFor(registry, bill);
  const proj = projectVote(world, registry, bill, chamber, kind, world.turn);
  if (!proj) return null;
  const pb = registry.balance.legislature.projection;
  const viewer = viewerId ? world.characters[viewerId] : undefined;
  let sure = 0, against = 0, undecided = 0;
  const swing: Array<{ person: ReturnType<typeof personRef>; lean: 'sim' | 'não' | 'indeciso' }> = [];
  for (const m of proj.members) {
    const c = m.characterId ? world.characters[m.characterId] : undefined;
    let known = 0;
    if (viewer && c) {
      if (c.id === viewer.id) known = 1;
      else { const r = getRelation(viewer, c.id); known = clamp((Math.max(0, r.opinion) + r.trust) / 150, 0, 1); }
      if (c.partyId && c.partyId === viewer.partyId) known = Math.max(known, 0.5);
    }
    // Incerteza residual mesmo com informação completa: `informationWeight`.
    const u = pb.baseUncertainty * (pb.informationWeight + (1 - pb.informationWeight) * (1 - known));
    const band = clamp(u, 0.05, 0.6) / 2;
    const lean = m.pYes >= 0.5 + band ? 'sim' : m.pYes <= 0.5 - band ? 'não' : 'indeciso';
    if (lean === 'sim') sure += m.seats; else if (lean === 'não') against += m.seats; else undecided += m.seats;
    if (c && lean === 'indeciso' && swing.length < 12) swing.push({ person: personRef(world, registry, c), lean });
  }
  const declarations = Object.entries(proj.orientations).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([pid, o]) => {
    const party = world.parties[pid];
    const leader = party?.leaderId ? world.characters[party.leaderId] : undefined;
    let said = o;
    if (viewer && leader && leader.id !== viewer.id && pid !== viewer.partyId) {
      const trust = getRelation(leader, viewer.id).trust;
      const lie = pb.leaderLieChance * (1 - clamp(trust, 0, 100) / 100);
      if (deriveRng(world.seed, 'declaration', bill.id, bill.votes.length, pid).chance(lie)) said = o > 0 ? -1 : o < 0 ? 1 : 1;
    }
    return { partyId: pid, short: party?.short ?? pid, leader: leader ? personRef(world, registry, leader) : null, declared: said };
  });
  return {
    chamber, kind, total: proj.total, required: proj.required,
    likelyYes: sure, likelyNo: against, undecided,
    range: [sure, sure + undecided] as [number, number],
    swing, declarations,
  };
}

export function legislatureView(world: WorldState, registry: Registry, id: string, viewerId: string | null = world.playerId) {
  const state = world.countries[id];
  if (!state || !state.chambers.lower || state.chambers.lower.total <= 0) return null;
  const proc = procedureOf(registry, state);
  const ref = (x: string | null) => { const c = x ? world.characters[x] : undefined; return c ? personRef(world, registry, c) : null; };
  const unity = partyUnity(state);
  return {
    procedure: { ...proc, upperVotes: upperVotes(registry, state) },
    verbaPool: round(state.verbaPool, 1),
    policies: registry.policyList.map((p) => ({
      id: p.id, name: p.name, area: p.area, areaName: registry.policyAreas[p.area]?.name ?? p.area, unit: p.unit,
      value: state.policies[p.id] ?? p.default, default: p.default, min: p.min, max: p.max, step: p.step,
      norm: round(policyNorm(p, state.policies[p.id] ?? p.default), 3), constitutional: p.constitutional,
    })),
    bills: state.bills.map((b) => ({
      id: b.id, title: b.title, area: b.area, stage: b.stage, stageLabel: STAGE_LABELS[b.stage], next: dateOf(registry, b.stageUntilTurn),
      introduced: dateOf(registry, b.introducedTurn), government: b.government, urgency: b.urgency, sponsor: ref(b.sponsorId), rapporteur: ref(b.rapporteurId),
      clauses: b.clauses.map((c) => clauseView(world, registry, state, c)),
      votes: b.votes.map((v) => voteView(world, registry, v)),
      mine: !!viewerId && (b.sponsorId === viewerId || b.rapporteurId === viewerId),
      scoreboard: b.stage === 'sanction' ? null : projectedScoreboard(world, registry, b, viewerId),
    })),
    record: state.legislativeRecord.slice(-15).reverse().map((b) => ({
      id: b.id, title: b.title, outcome: b.outcome, outcomeLabel: OUTCOME_LABELS[b.outcome], government: b.government, sponsor: ref(b.sponsorId),
      date: dateOf(registry, b.endedTurn), enacted: b.enacted.map((c) => clauseView(world, registry, state, c)), clauses: b.clauses.length,
      lastVote: b.votes.length ? voteView(world, registry, b.votes[b.votes.length - 1]!) : null,
    })),
    unity: Object.entries(unity).map(([pid, u]) => ({ partyId: pid, short: world.parties[pid]?.short ?? pid, ...u })),
  };
}
