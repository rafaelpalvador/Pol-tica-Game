/**
 * Campanha (SPEC §12.4) e pesquisas (base do M11). Fase Calendar, antes dos
 * cargos: abre campanhas N semanas antes do pleito, escolhe candidatos,
 * movimenta o embalo (esforço, debates, fato novo), retira candidaturas
 * inviáveis (voto útil) e publica pesquisas com margem de erro.
 */
import { round } from '../core/math.ts';
import { deriveRng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import type { CountryDef } from '../schema/country.ts';
import type { CampaignState, CountryState, OfficeSeat, PollEntry, WorldState } from '../state/types.ts';
import { Phase, type SimSystem, type SystemContext } from '../sim/pipeline.ts';
import { buildPoolIndex, seatKey } from '../offices/seats.ts';
import { displayName } from '../social/characters.ts';
import { chooseNominees, excludedParties, expectedPartyShares, governmentTilt, isPopularCycle, type ElectionHost } from './run.ts';
import { candidateVotesByRegion, ideologyDistance, nationalShares, partyVotesByRegion } from './vote.ts';
import { partiesOf } from './parties.ts';
import { ranking } from './systems.ts';

function termLimitOk(registry: Registry, def: CountryDef, seat: OfficeSeat): boolean {
  const limit = def.reelectionLimit;
  if (limit === null || (seat.officeId !== 'head_of_state' && seat.officeId !== 'head_of_government')) return true;
  return seat.consecutiveTerms < limit + 1;
}

/** Ciclo com candidatos ao Executivo (presidencial direto ou candidato a premiê). */
export function executiveOfficeForCycle(def: CountryDef, cycleId: string): 'head_of_state' | 'head_of_government' | null {
  if (cycleId === 'executive' || cycleId === 'headOfState') return 'head_of_state';
  if (cycleId === 'lower' && def.headOfGovernment?.selection === 'voto_parlamentar') return 'head_of_government';
  return null;
}

function startCampaign(ctx: SystemContext, host: ElectionHost, def: CountryDef, state: CountryState, cycleId: string, electionTurn: number): CampaignState {
  const exp = expectedPartyShares(ctx.world, ctx.registry, state);
  const office = executiveOfficeForCycle(def, cycleId);
  const nominees = office ? chooseNominees(host, def, state, exp, office) : {};
  const camp: CampaignState = {
    cycle: cycleId, electionTurn, startTurn: ctx.turn, nominees,
    momentum: Object.fromEntries(state.partyIds.map((id) => [id, 0])), alliances: {}, debatesHeld: 0, lateEventDone: false, playerDebateStance: null,
  };
  state.campaigns.push(camp);
  const names = Object.values(nominees).map((id) => ctx.world.characters[id]).filter(Boolean).map((c) => displayName(c!));
  ctx.emit({ type: 'campaign.started', countryId: def.id, salience: state.lod === 'A' ? 0.6 : 0.4, data: { cycle: cycleId, electionTurn, nominees: names.join(', ') } });
  return camp;
}

function debate(ctx: SystemContext, def: CountryDef, state: CountryState, camp: CampaignState): void {
  const { world: w, registry: r } = ctx;
  const b = r.balance.elections.campaign;
  const rng = ctx.rng('debate', def.id, camp.cycle, camp.debatesHeld);
  const exp = expectedPartyShares(w, r, state);
  const debaters = Object.entries(camp.nominees).filter(([pid, id]) => w.characters[id]?.alive && !camp.alliances[pid])
    .sort((a, c) => (exp[c[0]] ?? 0) - (exp[a[0]] ?? 0)).slice(0, 4);
  if (debaters.length < 2) return;
  const scored = debaters.map(([pid, id]) => {
    const c = w.characters[id]!;
    let s = c.attributes.oratory * 0.5 + c.attributes.charisma * 0.3 + c.attributes.intellect * 0.2 + rng.range(-12, 12) - c.stress * 0.1;
    if (id === w.playerId && camp.playerDebateStance) s += 10;
    return { pid, id, s };
  }).sort((a, c) => c.s - a.s);
  const winner = scored[0]!, loser = scored[scored.length - 1]!;
  camp.momentum[winner.pid] = (camp.momentum[winner.pid] ?? 0) + b.debateEffect;
  camp.momentum[loser.pid] = (camp.momentum[loser.pid] ?? 0) - b.debateEffect * 0.5;
  camp.debatesHeld++;
  if (scored.some((x) => x.id === w.playerId)) camp.playerDebateStance = null;
  ctx.emit({ type: 'campaign.debate', countryId: def.id, salience: state.lod === 'A' ? 0.6 : 0.45, data: { winnerId: winner.id, loserId: loser.id, winner: displayName(w.characters[winner.id]!), loser: displayName(w.characters[loser.id]!) } });
}

const LATE_EVENTS = ['vazamento de áudio', 'denúncia na imprensa', 'apoio inesperado de uma celebridade', 'gafe em entrevista', 'pesquisa interna vazada', 'atentado frustrado'];

function weekOfCampaign(ctx: SystemContext, def: CountryDef, state: CountryState, camp: CampaignState): void {
  const { world: w, registry: r, turn: t } = ctx;
  const b = r.balance.elections.campaign;
  const rng = ctx.rng('campaign', def.id, camp.cycle);
  // Embalo decai a cada semana (a campanha esquece) e recebe o choque da
  // semana: acertos e erros de campanha, com amplitude maior para quem tem
  // líder articulado. A vantagem estrutural (caixa, tamanho) já está na marca.
  const ids = Object.keys(camp.momentum).filter((id) => w.parties[id]?.dissolvedTurn === null);
  const push: Record<string, number> = {};
  for (const id of ids) {
    const p = w.parties[id]!;
    const l = p.leaderId ? w.characters[p.leaderId] : undefined;
    push[id] = b.npcEffort * rng.normal(0, 1) * (0.6 + (l ? l.attributes.articulation / 100 : 0.3));
  }
  const mean = ids.reduce((a, id) => a + push[id]!, 0) / Math.max(1, ids.length);
  for (const id of ids) camp.momentum[id] = round((camp.momentum[id] ?? 0) * b.momentumDecay + push[id]! - mean, 5);
  const weeksLeft = camp.electionTurn - t;
  // Debates (só com candidatos ao Executivo, países A/B).
  if (Object.keys(camp.nominees).length >= 2 && state.lod !== 'C' && b.debateWeeksBefore.includes(weeksLeft)) debate(ctx, def, state, camp);
  // Fato novo na reta final.
  if (!camp.lateEventDone && weeksLeft <= b.lateEventWeeks && weeksLeft > 0) {
    camp.lateEventDone = true;
    if (rng.chance(b.lateEventChance)) {
      const exp = expectedPartyShares(w, r, state);
      const top = ranking(exp).slice(0, 3);
      const target = rng.pick(top.length ? top : ids);
      const sign = rng.chance(0.6) ? -1 : 1;
      camp.momentum[target] = (camp.momentum[target] ?? 0) + sign * b.lateEventEffect;
      ctx.emit({ type: 'campaign.late_event', countryId: def.id, salience: state.lod === 'A' ? 0.65 : 0.4, data: { partyId: target, effect: sign, what: rng.pick(LATE_EVENTS), party: w.parties[target]!.short } });
    }
  }
  // Voto útil: candidaturas inviáveis desistem e apoiam o mais próximo entre os viáveis.
  if (Object.keys(camp.nominees).length > 2 && weeksLeft <= 4) {
    const exp = expectedPartyShares(w, r, state);
    const viable = ranking(exp).filter((id) => camp.nominees[id] && !camp.alliances[id]).slice(0, 2);
    for (const [pid, cid] of Object.entries(camp.nominees)) {
      if (camp.alliances[pid] || viable.includes(pid) || cid === w.playerId || (exp[pid] ?? 0) >= b.withdrawBelowShare) continue;
      if (!rng.chance(b.withdrawChance / 4)) continue;
      const to = viable.reduce((best, v) => (ideologyDistance(r.balance.elections, w.parties[pid]!.ideology, w.parties[v]!.ideology) < ideologyDistance(r.balance.elections, w.parties[pid]!.ideology, w.parties[best]!.ideology) ? v : best), viable[0]!);
      if (!to) continue;
      camp.alliances[pid] = to;
      ctx.emit({ type: 'campaign.withdrawal', countryId: def.id, salience: 0.45, data: { partyId: pid, to, party: w.parties[pid]!.short, toParty: w.parties[to]!.short } });
    }
  }
}

/* ------------------------------------------------------------------ */
/* Pesquisas                                                             */
/* ------------------------------------------------------------------ */

function publishPolls(ctx: SystemContext, def: CountryDef, state: CountryState, camp: CampaignState | undefined): void {
  const { world: w, registry: r, turn: t } = ctx;
  const pb = r.balance.elections.polls;
  const n = pb.pollstersByLod[state.lod];
  if (!n) return;
  const regions = partyVotesByRegion(w, r, state, { momentum: camp?.momentum ?? {}, excluded: excludedParties(w, r, state), tilt: governmentTilt(r, state) });
  const truth: Array<{ kind: PollEntry['kind']; shares: Record<string, number> }> = [{ kind: 'party', shares: nationalShares(regions) }];
  if (camp && Object.keys(camp.nominees).length >= 2) {
    const cs = Object.entries(camp.nominees).filter(([pid, id]) => w.characters[id]?.alive && !camp.alliances[pid]).map(([partyId, characterId]) => ({ partyId, characterId }));
    if (cs.length >= 2) truth.push({ kind: 'executive', shares: nationalShares(candidateVotesByRegion(w, r, regions, cs, camp.alliances)) });
  }
  for (let i = 0; i < n; i++) {
    const name = pb.names[(def.id.charCodeAt(0) + def.id.charCodeAt(1) + i) % pb.names.length]!;
    const rng = ctx.rng('poll', def.id, i);
    const sample = rng.int(pb.sample[0], pb.sample[1]);
    for (const tr of truth) {
      const raw: Record<string, number> = {};
      for (const [k, p] of Object.entries(tr.shares)) {
        const house = deriveRng(w.seed, 'house', def.id, i, k).normal(0, pb.houseEffect); // viés fixo do instituto
        raw[k] = Math.max(0, p + house + rng.normal(0, Math.sqrt(Math.max(p * (1 - p), 1e-4) / sample)));
      }
      const tot = Object.values(raw).reduce((a, x) => a + x, 0) || 1;
      const shares = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, round(v / tot, 4)]));
      state.polls.push({ turn: t, pollster: name, sample, margin: round(1.96 * Math.sqrt(0.25 / sample), 4), kind: tr.kind, shares });
    }
  }
  if (state.polls.length > pb.keep) state.polls.splice(0, state.polls.length - pb.keep);
}

/* ------------------------------------------------------------------ */

function run(ctx: SystemContext): void {
  const { world: w, registry: r, turn: t } = ctx;
  const b = r.balance.elections;
  let pool: ReturnType<typeof buildPoolIndex> | undefined;
  for (const { def, state } of ctx.countries()) {
    if (!state.partyIds.length) continue;
    // Campanhas encerradas sem eleição (adiamento, ciclo removido) são descartadas.
    state.campaigns = state.campaigns.filter((c) => c.electionTurn === t || (c.electionTurn > t && state.elections.some((e) => e.id === c.cycle && e.nextTurn === c.electionTurn)));
    for (const cyc of state.elections) {
      const left = cyc.nextTurn - t;
      if (left <= 0 || left > b.campaign.weeks) continue;
      if (!isPopularCycle(r, def, cyc.id, w)) continue;
      let camp = state.campaigns.find((c) => c.cycle === cyc.id);
      if (!camp) {
        pool ??= buildPoolIndex(w, r);
        const host = {
          ctx, pool, rng: (...k: Array<string | number>) => ctx.rng('campaign.host', ...k),
          termLimitOk: (seat: OfficeSeat) => termLimitOk(r, def, seat),
          schedule: () => { throw new Error('campanha não agenda posses'); },
          vacate: () => { throw new Error('campanha não abre vagas'); },
        } as ElectionHost;
        camp = startCampaign(ctx, host, def, state, cyc.id, cyc.nextTurn);
      }
      weekOfCampaign(ctx, def, state, camp);
    }
    const inCampaign = state.campaigns[0];
    const every = inCampaign ? b.polls.campaignEveryWeeks : b.polls.everyWeeks;
    const reg = r.regimes.get(state.regime);
    if (partiesOf(w, def.id).length >= 2 && reg?.family !== 'autocracy' && t % every === (def.id.charCodeAt(2) % every)) publishPolls(ctx, def, state, inCampaign);
  }
  void seatKey;
}

export const campaignSystem: SimSystem = { id: 'm4.campaign', phase: Phase.Calendar, run };

/** Situação da corrida para a UI e para a agenda do jogador. */
export function raceView(world: WorldState, registry: Registry, countryId: string) {
  const state = world.countries[countryId];
  if (!state) return null;
  return { campaigns: state.campaigns, polls: state.polls.slice(-8), results: state.results.slice(-4) };
}
