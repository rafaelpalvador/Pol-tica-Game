import { beforeAll, describe, expect, it } from 'vitest';
import {
  castVotes, checkInvariants, createWorld, expectedYes, joinParty, partyUnity, Rng, Simulation, spatialGain, utility, voterWeights,
  legislatureView, type BillState, type WorldState,
} from '../engine/index.ts';
import { installHolder, vacateSeat } from '../engine/offices/seats.ts';
import { voterProfile } from '../engine/legislature/chamber.ts';
import { parseLine } from '../ui/cli/text.ts';
import { realRegistry } from './helpers.ts';

const reg = realRegistry();
const lb = reg.balance.legislature;
const axis = reg.balance.elections.vote.axisWeights;

describe('fórmula de voto (SPEC §13.2)', () => {
  it('pesos somam 1 e a disciplina do país aumenta o peso do partido', () => {
    const lo = voterWeights(lb, 0.35, []);
    const hi = voterWeights(lb, 0.9, []);
    for (const w of [lo, hi]) expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(hi.party).toBeGreaterThan(lo.party);
    const careful = voterWeights(lb, 0.7, [reg.traits.get('loyal')]);
    expect(Object.values(careful).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });

  it('ganho espacial fica em [−1, 1], é zero sem deslocamento e tem o sinal certo', () => {
    const rng = new Rng('espaço');
    const p = () => ({ economic: rng.range(-1, 1), social: rng.range(-1, 1), national: rng.range(-1, 1) });
    for (let i = 0; i < 500; i++) {
      const g = spatialGain(p(), p(), p(), axis, i % 2 ? lb.policy.shiftScale : undefined);
      expect(g).toBeGreaterThanOrEqual(-1); expect(g).toBeLessThanOrEqual(1);
    }
    const sq = { economic: 0, social: 0, national: 0 };
    expect(spatialGain(p(), sq, sq, axis)).toBe(0);
    const right = { economic: 0.1, social: 0, national: 0 };
    expect(spatialGain({ economic: 1, social: 0, national: 0 }, sq, right, axis)).toBeGreaterThan(0);
    expect(spatialGain({ economic: -1, social: 0, national: 0 }, sq, right, axis)).toBeLessThan(0);
  });

  it('probabilidade de sim cresce com a utilidade; θ qualificado exige mais', () => {
    const d = lb.decision;
    let last = -1;
    for (let u = -1; u <= 1; u += 0.05) { const p = expectedYes(u, 0, 0.1, d); expect(p).toBeGreaterThanOrEqual(last); last = p; }
    expect(expectedYes(0.03, d.theta.qualified, 0.1, d)).toBeLessThan(expectedYes(0.03, d.theta.simple, 0.1, d));
    expect(expectedYes(5, 0, 0.1, d)).toBeLessThanOrEqual(1 - d.absence + 1e-9);
  });
});

describe('tramitação ao longo de três anos', () => {
  let world: WorldState;
  beforeAll(() => {
    world = createWorld(reg, { seed: 'legislativo' });
    const sim = new Simulation(reg, world);
    sim.run(156);
  }, 240_000);

  it('leis são aprovadas, há jabutis e as políticas ficam nos limites', () => {
    const records = Object.values(world.countries).flatMap((s) => s.legislativeRecord);
    expect(records.filter((r) => r.outcome === 'enacted').length).toBeGreaterThan(50);
    expect(records.some((r) => r.clauses.some((c) => c.jabuti))).toBe(true);
    expect(records.some((r) => r.outcome === 'rejected')).toBe(true);
    for (const s of Object.values(world.countries)) for (const p of reg.policyList) {
      const v = s.policies[p.id]!;
      expect(v).toBeGreaterThanOrEqual(p.min); expect(v).toBeLessThanOrEqual(p.max);
    }
    expect(checkInvariants(world, reg)).toEqual([]);
  });

  it('placar: cada votação soma o total da câmara, inclusive por partido', () => {
    for (const s of Object.values(world.countries)) for (const b of s.legislativeRecord) for (const v of b.votes) {
      expect(v.yes + v.no + v.abstain + v.absent).toBe(v.total);
      const sum = Object.values(v.byParty).reduce((a, t) => a + t.yes + t.no + t.abstain + t.absent, 0);
      expect(sum).toBe(v.total);
    }
  });

  it('em países presidencialistas há vetos', () => {
    const vetoes = Object.entries(world.countries).filter(([, s]) => reg.regimes.get(s.regime)!.legislativeProcedure.veto !== 'none')
      .flatMap(([, s]) => s.legislativeRecord).filter((r) => r.outcome === 'vetoed' || r.votes.some((v) => v.kind === 'override'));
    expect(vetoes.length).toBeGreaterThan(0);
  });

  it('disciplina partidária: bancadas britânicas mais unidas que as brasileiras', () => {
    const avg = (id: string) => {
      const u = Object.values(partyUnity(world.countries[id]!)).filter((x) => x.votes >= 3);
      const n = u.reduce((a, x) => a + x.votes, 0);
      return u.reduce((a, x) => a + x.rice * x.votes, 0) / n;
    };
    expect(avg('GBR')).toBeGreaterThan(avg('BRA'));
  });

  it('a visão do Legislativo mostra políticas, projetos e placar projetado', () => {
    const v = legislatureView(world, reg, 'BRA')!;
    expect(v.policies.length).toBe(reg.policyList.length);
    expect(v.record.length).toBeGreaterThan(0);
    for (const b of v.bills) if (b.scoreboard) expect(b.scoreboard.range[0]).toBeLessThanOrEqual(b.scoreboard.range[1]);
  });
});

describe('apuração de uma votação', () => {
  it('votos individuais somam o total; utilidade finita para todos', () => {
    const world = createWorld(reg, { seed: 'apuracao' });
    const st = world.countries.DEU!;
    const bill: BillState = {
      id: 'bx', countryId: 'DEU', title: 'teste', area: 'tax', sponsorId: null, sponsorPartyId: null, government: true,
      clauses: [{ policyId: 'income_tax_top', delta: 5, jabuti: null, addedById: null }], stage: 'floor_lower', stageUntilTurn: 0, introducedTurn: 0,
      rapporteurId: null, urgency: false, votes: [], fixedOrientations: {}, favorCalls: [], pressure: {}, vetoedClauses: [], playerInvolved: false,
    };
    for (const ch of ['lower', 'upper'] as const) {
      const rec = castVotes(world, reg, bill, ch, 'simple', new Rng('v'), 0);
      expect(rec.yes + rec.no + rec.abstain + rec.absent).toBe(st.chambers[ch]!.total);
    }
    const anyLeg = Object.values(world.characters).find((c) => c.alive && c.countryId === 'DEU' && c.partyId && c.role === 'legislator')!;
    const prof = voterProfile(world, reg, st, anyLeg.partyId!, anyLeg, 0);
    expect(Number.isFinite(utility(prof, { sq: st.electorate, next: st.electorate, axisWeights: axis, shiftScale: 0.06, salience: 0.5, publicOpinion: 0, govStance: 1, oversight: 0, sectorPositions: {} }, { orientation: 1, favor: 0, favorSaturation: 2.5, coercion: 0, pressure: 1 }))).toBe(true);
  });
});

describe('o jogador no Legislativo', () => {
  function legislatorGame(seed: string) {
    const world = createWorld(reg, {
      seed, player: {
        given: 'Rui', family: 'Prado', sex: 'm', countryId: 'BRA', age: 40, originClass: 'middle',
        attributes: { oratory: 20, articulation: 20, charisma: 20, management: 20 }, traits: ['ambitious'],
        ideology: { economic: -0.2, social: -0.1, national: 0 }, profession: 'lawyer',
      },
    });
    const me = world.characters[world.playerId!]!;
    joinParty(world, me, 'BRA.pt');
    const seat = world.offices['BRA.legislator.0']!;
    vacateSeat(world, reg, seat, 0);
    installHolder(world, reg, seat, me, 0);
    me.notoriety = 60;
    return { world, me, sim: new Simulation(reg, world) };
  }

  it('não parlamentar não propõe; parlamentar propõe, emenda e o projeto tramita até o fim', () => {
    const { world, me, sim } = legislatorGame('propor');
    sim.enqueue({ type: 'agenda.do', actionId: 'propose_bill', policyId: 'income_tax_top', delta: 3 });
    expect(sim.step().events.find((e) => e.type === 'command.rejected')?.data.reason).toMatch(/múltiplo/);
    sim.enqueue({ type: 'agenda.do', actionId: 'propose_bill', policyId: 'income_tax_top', delta: 2.5 });
    sim.step();
    const bill = world.countries.BRA!.bills.find((b) => b.sponsorId === me.id)!;
    expect(bill).toBeDefined();
    expect(bill.government).toBe(false);
    expect(bill.playerInvolved).toBe(true);
    sim.enqueue({ type: 'agenda.do', actionId: 'amend_bill', billId: bill.id, policyId: 'corporate_tax', delta: 1 });
    sim.step();
    expect(bill.clauses.map((c) => c.policyId)).toContain('corporate_tax');
    // Só o líder orienta a bancada.
    sim.enqueue({ type: 'agenda.do', actionId: 'bill_tactic', billId: bill.id, tactic: 'orientar_sim' });
    expect(sim.step().events.find((e) => e.type === 'command.rejected')?.data.reason).toMatch(/líder/);
    let ended: Record<string, unknown> | undefined;
    for (let i = 0; i < 80 && !ended; i++) ended = sim.step().events.find((e) => (e.type === 'law.enacted' || e.type === 'bill.ended') && e.data.billId === bill.id)?.data;
    expect(ended).toBeDefined();
    expect(ended!.player).toBe(true);
    expect(world.countries.BRA!.legislativeRecord.some((r) => r.id === bill.id)).toBe(true);
    expect(checkInvariants(world, reg)).toEqual([]);
  }, 60_000);

  it('o governo negocia com verba; favor cobrado vira compromisso de voto', () => {
    const { world, me, sim } = legislatorGame('governar');
    const seat = world.offices['BRA.head_of_state.0']!;
    // O jogador passa a chefiar o governo (a cadeira de parlamentar fica com outro).
    vacateSeat(world, reg, world.offices[me.seatId!]!, 0);
    vacateSeat(world, reg, seat, 0);
    installHolder(world, reg, seat, me, 0);
    sim.enqueue({ type: 'agenda.do', actionId: 'propose_bill', policyId: 'health_spending', delta: 0.25 });
    sim.step();
    const bill = world.countries.BRA!.bills.find((b) => b.sponsorId === me.id)!;
    expect(bill.government).toBe(true);
    const target = Object.values(world.characters).find((c) => c.alive && c.countryId === 'BRA' && c.seatId?.startsWith('BRA.legislator.') && c.id !== me.id)!;
    const pool = world.countries.BRA!.verbaPool = 10;
    sim.enqueue({ type: 'agenda.do', actionId: 'negotiate_vote', billId: bill.id, targetId: target.id, offer: 'verba' });
    sim.step();
    expect(world.countries.BRA!.verbaPool).toBeLessThan(pool + 1);
    expect(world.countries.BRA!.patronage[target.id]!.value).toBeGreaterThan(0);
    sim.enqueue({ type: 'agenda.do', actionId: 'negotiate_vote', billId: bill.id, targetId: target.id, offer: 'favor', stance: 'yes' });
    expect(sim.step().events.find((e) => e.type === 'command.rejected')?.data.reason).toMatch(/favor/);
    sim.enqueue({ type: 'agenda.do', actionId: 'bill_tactic', billId: bill.id, tactic: 'urgencia' });
    sim.step();
    expect(bill.urgency).toBe(true);
  }, 60_000);

  it('CLI: fazer propose_bill aceita vírgula decimal; congresso renderiza', () => {
    const { world } = legislatorGame('cli');
    const p = parseLine('fazer propose_bill income_tax_top 2,5', world, reg);
    expect(p).toMatchObject({ kind: 'commands', commands: [{ type: 'agenda.do', actionId: 'propose_bill', policyId: 'income_tax_top', delta: 2.5 }] });
    const n = parseLine('fazer negotiate_vote b1 c9 favor nao', world, reg);
    expect(n).toMatchObject({ kind: 'commands', commands: [{ billId: 'b1', targetId: 'c9', offer: 'favor', stance: 'no' }] });
    const t = parseLine('congresso tudo', world, reg);
    expect(t.kind).toBe('text');
    expect((t as { text: string }).text).toMatch(/POLÍTICAS VIGENTES/);
  });
});
