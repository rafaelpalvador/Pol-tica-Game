/**
 * Sistema de cargos (fase 8, depois do calendário): posses, mandatos,
 * interinidade, regência, herança, nomeações e reformas ministeriais.
 *
 * Pleitos populares passam pelo M4 (engine/elections); seleções sem voto
 * popular (seletorado, junta, herança, nomeação) seguem as regras daqui.
 */
import { clamp, halfLifeFactor } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import type { CountryDef, ElectionCycleId } from '../schema/country.ts';
import { holdElection, isPopularCycle } from '../elections/run.ts';
import { bestPartyFor, governmentAround } from '../elections/parties.ts';
import type { OfficeDef } from '../schema/offices.ts';
import { ageYears, generateFamily, setRole } from '../social/characters.ts';
import { getRelation } from '../social/relations.ts';
import { characterSalience } from '../social/life.ts';
import type { Character, CountryState, OfficeSeat } from '../state/types.ts';
import { Phase, type SimSystem, type SystemContext } from '../sim/pipeline.ts';
import {
  appointmentScore, buildPoolIndex, candidatesFor, computeTermEnd, cycleForOffice, effectiveHolder, electoralScore, findHeir, generateOutsider,
  installHolder, isPopularOffice, meetsAge, officeAccess, pickBest, playerBonus, seatKey, seatsOf, selectorateScore, vacateSeat,
  type InstallOptions, type PoolIndex,
} from './seats.ts';

/** Cargo que chefia o governo no país (forma o gabinete). */
export function executiveHeadOffice(def: CountryDef): 'head_of_government' | 'head_of_state' {
  return def.headOfGovernment ? 'head_of_government' : 'head_of_state';
}

class OfficeRun {
  private idx: PoolIndex | undefined;
  private readonly formations = new Set<string>();
  constructor(readonly ctx: SystemContext) {}

  get pool(): PoolIndex { return (this.idx ??= buildPoolIndex(this.ctx.world, this.ctx.registry)); }
  rng(...k: Array<string | number>): Rng { return this.ctx.rng('offices', ...k); }
  def(seat: OfficeSeat): CountryDef { return this.ctx.registry.countryById.get(seat.countryId)!; }
  office(seat: OfficeSeat): OfficeDef { return this.ctx.registry.offices.get(seat.officeId)!; }
  char(id: string | null | undefined): Character | undefined { return id ? this.ctx.world.characters[id] : undefined; }

  emit(type: string, seat: OfficeSeat, c: Character | undefined, data: Record<string, unknown> = {}): void {
    const sal = c ? characterSalience(this.ctx.world, this.ctx.registry, c) : 0.2;
    this.ctx.emit({ type, countryId: seat.countryId, salience: sal, data: { seatId: seat.id, officeId: seat.officeId, characterId: c?.id ?? null, ...data } });
  }

  install(seat: OfficeSeat, c: Character, via: string, opts: InstallOptions = {}): void {
    const before = seat.holderId;
    const outgoing = this.char(before);
    installHolder(this.ctx.world, this.ctx.registry, seat, c, this.ctx.turn, opts);
    this.pool.busy.add(c.id);
    // Quem chega a cargo político sem partido costuma se filiar ao mais próximo.
    if (!c.partyId && c.id !== this.ctx.world.playerId && this.ctx.registry.roles.get(c.role)?.kind === 'political' && this.rng('join', c.id).chance(this.ctx.registry.balance.elections.parties.politicianMembership)) {
      c.partyId = bestPartyFor(this.ctx.world, this.ctx.registry, c.countryId, c.ideology)?.id ?? null;
    }
    if (outgoing && outgoing.id !== c.id && outgoing.id === this.ctx.world.playerId) this.emit('player.office_lost', seat, outgoing, { reason: via });
    this.emit(before === c.id ? 'office.renewed' : 'office.filled', seat, c, { via });
    const def = this.def(seat);
    if (before !== c.id && seat.officeId === executiveHeadOffice(def)) this.formations.add(seat.countryId);
  }

  vacate(seat: OfficeSeat, reason: string): void {
    const c = vacateSeat(this.ctx.world, this.ctx.registry, seat, this.ctx.turn);
    if (c?.id === this.ctx.world.playerId) this.emit('player.office_lost', seat, c, { reason });
    this.emit('office.vacated', seat, c, { reason });
  }

  /* ------------------------------------------------------------- */
  retention(state: CountryState, incumbent: Character): number {
    const pe = this.ctx.registry.balance.offices.provisionalElection;
    const comp = this.ctx.registry.regimes.get(state.regime)?.electoralCompetitiveness ?? 0.5;
    const e = state.economy;
    const p = pe.baseRetention + pe.autocracyBonus * (1 - comp) + (incumbent.popularity - 50) * pe.popularityWeight
      + (e.growth - e.potentialGrowth) * pe.growthWeight - (e.unemployment - e.naturalUnemployment) * pe.unemploymentWeight;
    return clamp(p, pe.minRetention, pe.maxRetention);
  }

  termLimitOk(seat: OfficeSeat): boolean {
    const limit = this.def(seat).reelectionLimit;
    if (limit === null || (seat.officeId !== 'head_of_state' && seat.officeId !== 'head_of_government')) return true;
    return seat.consecutiveTerms < limit + 1;
  }

  /** Quem disputa e vence um pleito/seleção para o assento. */
  /** `electionDay = false` em suplências/seleções no meio do mandato: candidaturas do jogador não contam. */
  chooseWinner(seat: OfficeSeat, popular: boolean, exclude?: string, electionDay = true): Character | undefined {
    const rng = this.rng('winner', seat.id);
    const w = this.ctx.world, r = this.ctx.registry, t = this.ctx.turn;
    const cands = candidatesFor(w, r, this.pool, seat, t, electionDay).filter((c) => c.id !== exclude);
    return pickBest(cands, (c) => (popular ? electoralScore(c, rng) : selectorateScore(c, rng)) + playerBonus(w, r, c, seat.officeId, t, electionDay));
  }

  schedule(seat: OfficeSeat, winner: Character, via: string): void {
    const weeks = this.office(seat).inaugurationWeeks;
    if (weeks === 0) { this.install(seat, winner, via); return; }
    seat.electId = winner.id;
    seat.inaugurationTurn = this.ctx.turn + weeks;
    this.pool.busy.add(winner.id);
    this.emit('office.elected', seat, winner, { via, incumbent: seat.holderId === winner.id, inaugurationTurn: seat.inaugurationTurn });
  }

  /* ------------------------------------------------------------- */
  /* Pleitos do calendário (provisórios)                            */
  /* ------------------------------------------------------------- */
  election(def: CountryDef, state: CountryState, cycleId: string): void {
    const w = this.ctx.world;
    // M4: ciclos decididos nas urnas passam pelo modelo de voto e pelo sistema eleitoral do país.
    if (isPopularCycle(this.ctx.registry, def, cycleId as ElectionCycleId, w)) { holdElection(this, def, state, cycleId as ElectionCycleId); return; }
    for (const office of this.ctx.registry.offices.values()) {
      if (cycleForOffice(def, office.id) !== cycleId) continue;
      if (office.id === 'vice_president' && def.viceHeadOfState?.selection === 'running_mate') continue; // vem na chapa
      const popular = isPopularOffice(this.ctx.registry, def, office) || cycleId === 'executive';
      for (const seat of seatsOf(w, def.id, office.id)) {
        const inc = this.char(seat.holderId);
        const rng = this.rng('election', seat.id);
        const playerInc = inc?.id === w.playerId;
        const runs = !!inc?.alive && !this.pool.busy.has(inc.id) && this.termLimitOk(seat) && meetsAge(this.ctx.registry, inc, office, this.ctx.turn)
          && (!playerInc || !popular || !!w.player?.candidacies.some((c) => c.officeId === office.id));
        if (office.id === 'legislator') {
          const pe = this.ctx.registry.balance.offices.provisionalElection;
          const comp = this.ctx.registry.regimes.get(state.regime)?.electoralCompetitiveness ?? 0.5;
          if (runs && !rng.chance(pe.legislatorTurnover * (0.3 + 0.7 * comp))) { this.schedule(seat, inc!, 'reeleição'); continue; }
        } else if (runs && rng.chance(this.retention(state, inc!))) { this.schedule(seat, inc!, popular ? 'reeleição' : 'recondução'); continue; }
        const winner = this.chooseWinner(seat, popular, inc?.id) ?? generateOutsider(w, this.ctx.registry, seat, this.ctx.turn, rng);
        this.schedule(seat, winner, popular ? 'eleição' : 'seleção');
      }
      // Candidaturas do jogador a este cargo foram resolvidas.
      if (w.player && this.char(w.playerId)?.countryId === def.id) {
        const had = w.player.candidacies.some((c) => c.officeId === office.id);
        if (had) {
          const won = seatsOf(w, def.id, office.id).some((s) => s.electId === w.playerId || (s.holderId === w.playerId && s.electId === null));
          w.player.candidacies = w.player.candidacies.filter((c) => c.officeId !== office.id);
          const pc = this.char(w.playerId);
          this.ctx.emit({ type: 'player.election_result', countryId: def.id, salience: 0.9, data: { officeId: office.id, won, characterId: pc?.id ?? null } });
        }
      }
    }
  }

  /* ------------------------------------------------------------- */
  /* Vacância                                                       */
  /* ------------------------------------------------------------- */
  actingFor(def: CountryDef, seat: OfficeSeat): Character | undefined {
    const w = this.ctx.world;
    const order = seat.officeId === 'head_of_government' ? ['minister'] : ['head_of_government', 'minister', 'legislator'];
    for (const oid of order) {
      for (const s of seatsOf(w, def.id, oid)) {
        const h = this.char(s.holderId);
        if (h?.alive && !this.pool.busy.has(h.id) && h.id !== seat.holderId) return h;
      }
    }
    return undefined;
  }

  startInterim(def: CountryDef, seat: OfficeSeat, weeks: number, reason: string): void {
    const acting = this.actingFor(def, seat) ?? generateOutsider(this.ctx.world, this.ctx.registry, seat, this.ctx.turn, this.rng('acting', seat.id));
    seat.actingId = acting.id;
    seat.interimUntilTurn = this.ctx.turn + weeks;
    this.pool.busy.add(acting.id);
    this.emit('office.interim', seat, acting, { reason, untilTurn: seat.interimUntilTurn });
  }

  appointerFor(def: CountryDef, office: OfficeDef): Character | undefined {
    for (const oid of office.appointedBy ?? []) {
      const h = effectiveHolder(this.ctx.world, this.ctx.world.offices[seatKey(def.id, oid, 0)]);
      if (h) return h;
    }
    return undefined;
  }

  appoint(def: CountryDef, seat: OfficeSeat, via = 'nomeação'): void {
    const w = this.ctx.world, r = this.ctx.registry, t = this.ctx.turn;
    const office = this.office(seat);
    const appointer = this.appointerFor(def, office);
    // O jogador nomeia pela agenda; se deixar a vaga parada, a equipe resolve.
    if (appointer && appointer.id === w.playerId) {
      if (seat.vacantSinceTurn === t) this.emit('office.vacancy_for_player', seat, undefined, {});
      if ((seat.vacantSinceTurn ?? t) + r.balance.offices.interimWeeks > t) return;
    }
    const rng = this.rng('appoint', seat.id);
    const cands = candidatesFor(w, r, this.pool, seat, t).filter((c) => c.id !== appointer?.id);
    const pick = appointer
      ? pickBest(cands, (c) => appointmentScore(this.pool, r, appointer, c, rng) + playerBonus(w, r, c, seat.officeId, t))
      : pickBest(cands, (c) => selectorateScore(c, rng) + playerBonus(w, r, c, seat.officeId, t));
    this.install(seat, pick ?? generateOutsider(w, r, seat, t, rng), via, { keepTermEnd: true });
  }

  vacancy(def: CountryDef, seat: OfficeSeat): void {
    const w = this.ctx.world, r = this.ctx.registry, t = this.ctx.turn;
    const office = this.office(seat);
    const { access } = officeAccess(r, def, office);
    const ob = r.balance.offices;
    const rng = this.rng('vacancy', seat.id);

    if (office.id === 'head_of_state') {
      if (access === 'heranca') {
        const monarch = this.char(seat.lastHolderId);
        let heir = findHeir(w, def, monarch);
        if (!heir) {
          heir = generateOutsider(w, r, seat, t, rng, monarch?.family, def.heirRule === 'absolute_primogeniture' ? undefined : 'm');
          this.emit('office.distant_heir', seat, heir);
        }
        const age = ageYears(heir, t, r.world.weeksPerYear);
        if (age >= ob.regencyAge) {
          if (heir.childrenIds.length === 0 && heir.spouseId === null) generateFamily(w, r, heir, t, rng);
          this.install(seat, heir, 'herança', { termEnd: null });
        } else {
          seat.electId = heir.id;
          seat.inaugurationTurn = t + Math.ceil((ob.regencyAge - age) * r.world.weeksPerYear);
          this.pool.busy.add(heir.id);
          this.startInterim(def, seat, seat.inaugurationTurn - t, 'regência');
          seat.interimUntilTurn = null; // a regência termina na posse do herdeiro
        }
        return;
      }
      const vice = effectiveHolder(w, w.offices[seatKey(def.id, 'vice_president', 0)]);
      if (vice && !this.pool.busy.has(vice.id)) {
        this.install(seat, vice, 'sucessão constitucional', { keepTermEnd: true });
        this.emit('office.succeeded', seat, vice, { from: 'vice_president' });
        return;
      }
      this.startInterim(def, seat, isPopularOffice(r, def, office) ? ob.snapElectionWeeks : ob.interimWeeks, 'vacância');
      return;
    }
    if (office.id === 'head_of_government' && access !== 'nomeacao') {
      this.startInterim(def, seat, access === 'eleicao_direta' ? ob.snapElectionWeeks : ob.interimWeeks, 'vacância');
      return;
    }
    if (office.id === 'vice_president' && def.viceHeadOfState?.selection === 'running_mate') return; // fica vago até a próxima chapa

    switch (access) {
      case 'nomeacao':
      case 'indicacao_com_sabatina':
        this.appoint(def, seat);
        return;
      case 'eleicao_direta': {
        // Suplente / substituto: assume até o fim do mandato.
        const pick = this.chooseWinner(seat, true, undefined, false) ?? generateOutsider(w, r, seat, t, rng);
        this.install(seat, pick, 'suplência', { keepTermEnd: true });
        return;
      }
      default: {
        const pick = this.chooseWinner(seat, false, undefined, false) ?? generateOutsider(w, r, seat, t, rng);
        this.install(seat, pick, 'seleção', { keepTermEnd: true });
      }
    }
  }

  /** Fim da interinidade: escolhe o titular (eleição-tampão ou seleção). */
  endInterim(def: CountryDef, seat: OfficeSeat): void {
    const office = this.office(seat);
    const popular = isPopularOffice(this.ctx.registry, def, office);
    const acting = this.char(seat.actingId);
    if (acting) this.pool.busy.delete(acting.id);
    const pick = this.chooseWinner(seat, popular) ?? acting ?? generateOutsider(this.ctx.world, this.ctx.registry, seat, this.ctx.turn, this.rng('interim', seat.id));
    this.install(seat, pick, popular ? 'eleição suplementar' : 'seleção', { keepTermEnd: true });
  }

  /* ------------------------------------------------------------- */
  /* Mandatos próprios (governadores, BC, embaixadores)              */
  /* ------------------------------------------------------------- */
  termEnded(def: CountryDef, state: CountryState, seat: OfficeSeat): void {
    const r = this.ctx.registry, t = this.ctx.turn;
    const office = this.office(seat);
    const holder = this.char(seat.holderId)!;
    if (cycleForOffice(def, office.id)) {
      // O pleito do calendário normalmente cuida; se o eleito sumiu (assumiu outro cargo), escolhe de novo agora.
      const popular = isPopularOffice(r, def, office);
      const leaving = this.pool.busy.has(holder.id); // eleito para outro cargo, aguardando posse
      const pick = this.chooseWinner(seat, popular, holder.id) ?? (leaving ? generateOutsider(this.ctx.world, r, seat, t, this.rng('term', seat.id)) : holder);
      if (pick.id === holder.id) seat.termEndTurn = computeTermEnd(this.ctx.world, r, seat, t);
      else this.schedule(seat, pick, popular ? 'eleição suplementar' : 'seleção');
      return;
    }
    const rng = this.rng('term', seat.id);
    const { access } = officeAccess(r, def, office);
    if (access === 'eleicao_direta') {
      const runs = holder.id !== this.ctx.world.playerId || !!this.ctx.world.player?.candidacies.some((c) => c.officeId === office.id);
      if (runs && !this.pool.busy.has(holder.id) && meetsAge(r, holder, office, t) && rng.chance(this.retention(state, holder))) { this.install(seat, holder, 'reeleição'); return; }
      const w = this.chooseWinner(seat, true, holder.id) ?? generateOutsider(this.ctx.world, r, seat, t, rng);
      this.schedule(seat, w, 'eleição');
      return;
    }
    const independence = state.checks.centralBankIndependence;
    const keep = r.balance.offices.reappointBase + (office.id === 'central_banker' ? (independence - 0.5) * r.balance.offices.reappointIndependenceWeight : 0)
      + (seat.performance - 50) * r.balance.offices.cabinet.performanceWeight;
    if (!this.pool.busy.has(holder.id) && meetsAge(r, holder, office, t) && rng.chance(clamp(keep, 0.05, 0.95))) { this.install(seat, holder, 'recondução'); return; }
    this.vacate(seat, 'fim de mandato');
    this.appoint(def, seat);
  }

  /* ------------------------------------------------------------- */
  /* Governo: formação do gabinete e reformas                        */
  /* ------------------------------------------------------------- */
  formGovernment(def: CountryDef): void {
    const w = this.ctx.world, r = this.ctx.registry;
    const head = effectiveHolder(w, w.offices[seatKey(def.id, executiveHeadOffice(def), 0)]);
    if (!head) return;
    // Novo chefe do Executivo: o governo passa a ser o partido dele e aliados (coalizão parlamentar se mantém se ele faz parte).
    const st = w.countries[def.id]!;
    if (!(head.partyId && st.government.partyIds.includes(head.partyId))) st.government = governmentAround(w, r, def.id, head.partyId);
    const cab = r.balance.offices.cabinet;
    const rng = this.rng('cabinet', def.id);
    let replaced = 0;
    for (const seat of seatsOf(w, def.id, 'minister')) {
      const m = this.char(seat.holderId);
      if (!m) continue;
      if (head.id === w.playerId) continue; // o jogador monta o próprio gabinete pela agenda
      const keep = cab.keepBase + getRelation(head, m.id).opinion * cab.keepOpinionWeight + (seat.performance - 50) * cab.performanceWeight;
      if (rng.chance(clamp(keep, 0.05, 0.95))) continue;
      this.vacate(seat, 'novo governo');
      this.appoint(def, seat, 'novo governo');
      replaced++;
    }
    this.ctx.emit({ type: 'office.government_formed', countryId: def.id, salience: characterSalience(w, r, head), data: { headId: head.id, replaced } });
  }

  reshuffle(def: CountryDef): void {
    const w = this.ctx.world, r = this.ctx.registry;
    const head = effectiveHolder(w, w.offices[seatKey(def.id, executiveHeadOffice(def), 0)]);
    if (!head || head.id === w.playerId) return;
    const rng = this.rng('reshuffle', def.id);
    if (!rng.chance(r.balance.offices.cabinet.annualReshuffleChance / r.world.weeksPerYear)) return;
    const worst = seatsOf(w, def.id, 'minister').filter((s) => s.holderId && s.holderId !== w.playerId)
      .sort((a, b) => a.performance - b.performance || a.id.localeCompare(b.id))[0];
    if (!worst) return;
    this.vacate(worst, 'reforma ministerial');
    this.appoint(def, worst, 'reforma ministerial');
  }

  run(): void {
    const { world: w, registry: r, turn: t } = this.ctx;
    for (const { def, state } of this.ctx.countries()) {
      for (const cycle of state.elections) if (cycle.lastTurn === t) this.election(def, state, cycle.id);
      this.reshuffle(def);
    }
    for (const seat of Object.values(w.offices)) {
      const def = this.def(seat);
      const state = w.countries[seat.countryId]!;
      const office = this.office(seat);
      // Posse
      if (seat.inaugurationTurn !== null && seat.inaugurationTurn <= t) {
        const elect = this.char(seat.electId);
        const wasActing = seat.actingId;
        seat.inaugurationTurn = null;
        if (elect?.alive) {
          const previous = seat.holderId;
          seat.electId = null;
          this.install(seat, elect, 'posse');
          this.emit('office.inaugurated', seat, elect, { previousId: previous });
          if (wasActing) this.pool.busy.delete(wasActing);
          if (office.id === 'head_of_state' && previous !== elect.id) this.newTicket(def, elect);
        } else {
          seat.electId = null;
        }
      }
      let holder = this.char(seat.holderId);
      // Mandato vencido
      if (holder?.alive && seat.termEndTurn !== null && seat.termEndTurn <= t && seat.electId === null) this.termEnded(def, state, seat);
      // Aposentadoria compulsória (cortes)
      holder = this.char(seat.holderId);
      if (holder?.alive && office.mandatoryRetirementAge !== undefined && ageYears(holder, t, r.world.weeksPerYear) >= office.mandatoryRetirementAge) {
        setRole(w, r, holder, 'retired', t);
        this.emit('office.vacated', seat, holder, { reason: 'aposentadoria compulsória' });
      }
      // Interinidade vencida
      if (!seat.holderId && seat.interimUntilTurn !== null && seat.interimUntilTurn <= t) this.endInterim(def, seat);
      // Interino morreu / sumiu
      if (!seat.holderId && (seat.electId || seat.interimUntilTurn !== null) && !this.char(seat.actingId)?.alive) {
        const until = seat.interimUntilTurn;
        this.startInterim(def, seat, until !== null ? Math.max(1, until - t) : 1, 'troca de interino');
        if (until === null) seat.interimUntilTurn = null;
      }
      // Vaga
      if (!seat.holderId && !seat.electId && seat.interimUntilTurn === null) this.vacancy(def, seat);
    }
    for (const id of [...this.formations].sort()) this.formGovernment(this.ctx.registry.countryById.get(id)!);
  }

  /** Novo chefe de Estado eleito em chapa: troca o vice. */
  newTicket(def: CountryDef, head: Character): void {
    if (def.viceHeadOfState?.selection !== 'running_mate') return;
    const vseat = this.ctx.world.offices[seatKey(def.id, 'vice_president', 0)];
    if (!vseat) return;
    if (vseat.holderId) this.vacate(vseat, 'nova chapa');
    const rng = this.rng('ticket', def.id);
    const w = this.ctx.world, r = this.ctx.registry;
    const pick = pickBest(candidatesFor(w, r, this.pool, vseat, this.ctx.turn).filter((c) => c.id !== head.id), (c) => appointmentScore(this.pool, r, head, c, rng));
    this.install(vseat, pick ?? generateOutsider(w, r, vseat, this.ctx.turn, rng), 'chapa');
  }
}

export const officeSystem: SimSystem = {
  id: 'm3.offices',
  phase: Phase.Calendar,
  run(ctx) { new OfficeRun(ctx).run(); },
};

/** Fase 6: desempenho no cargo converge para a competência do titular. */
export const officePerformanceSystem: SimSystem = {
  id: 'm3.officePerformance',
  phase: Phase.Society,
  run(ctx) {
    const k = halfLifeFactor(ctx.registry.balance.offices.performance.driftHalfLifeWeeks);
    for (const seat of Object.values(ctx.world.offices)) {
      const h = seat.holderId ? ctx.world.characters[seat.holderId] : undefined;
      if (!h) continue;
      const target = 20 + 0.7 * (h.attributes.management * 0.6 + h.attributes.intellect * 0.4) - h.stress * 0.2;
      seat.performance = clamp(seat.performance + (1 - k) * (target - seat.performance), 0, 100);
    }
  },
};
