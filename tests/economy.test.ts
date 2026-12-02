import { beforeAll, describe, expect, it } from 'vitest';
import {
  createWorld, crossedRedLine, draftBudget, economyView, fiscalAccounts, groupLoyaltyTarget, groupSystem, macroStep, popTarget,
  Rng, Simulation, type MacroInputs, type WorldState,
} from '../engine/index.ts';
import { createContext } from '../engine/sim/pipeline.ts';
import { governmentIdeology } from '../engine/economy/shared.ts';
import { parseLine } from '../ui/cli/text.ts';
import type { EconomyState } from '../engine/state/types.ts';
import { realRegistry } from './helpers.ts';

const reg = realRegistry();
const b = reg.balance.economy;
const W = reg.world.weeksPerYear;
const ZERO = { growth: 0, inflation: 0 };

let world: WorldState;
beforeAll(() => { world = createWorld(reg, { seed: 'economia' }); });

function baseInputs(e: EconomyState): MacroInputs {
  return {
    cbi: 0.7, structuralPrimary: e.baselinePrimaryBalance, revenue: 0.35, confidence: 0, education: 0, infrastructure: 0, institutions: 0,
    financeCredibility: 0, consumptionTaxChange: 0, tariff: 0, labourFlexibility: 0, minimumWage: 0, topIncomeTax: 0, cashTransfers: 0, baseGini: e.gini,
  };
}

/** Roda a macro pura `weeks` semanas sem choques, com uma perturbação inicial opcional. */
function run(weeks: number, tweak: (e: EconomyState, inp: MacroInputs) => void = () => {}): EconomyState {
  const e = structuredClone(world.countries.USA!.economy);
  const inp = baseInputs(e);
  tweak(e, inp);
  for (let i = 0; i < weeks; i++) macroStep(e, inp, b, W, ZERO);
  return e;
}

describe('macroeconomia (SPEC §15.3): respostas com o sinal certo', () => {
  it('sem choques e sem mudanças, fica perto do ponto de partida', () => {
    const e = run(260);
    const e0 = world.countries.USA!.economy;
    expect(Math.abs(e.unemployment - e0.unemployment)).toBeLessThan(0.02);
    expect(Math.abs(e.inflation - e0.inflationTarget)).toBeLessThan(0.02);
  });

  it('juro mais alto derruba a inflação', () => {
    const base = run(26), tight = run(26, (e) => { e.policyRate += 0.04; });
    expect(tight.inflation).toBeLessThan(base.inflation);
    expect(tight.outputGap).toBeLessThan(base.outputGap);
  });

  it('expansão fiscal acelera o crescimento e aumenta a dívida', () => {
    const base = run(52), loose = run(52, (e, inp) => { inp.structuralPrimary -= 0.03; });
    expect(loose.growth).toBeGreaterThan(base.growth);
    expect(loose.debtToGdp).toBeGreaterThan(base.debtToGdp);
  });

  it('dívida mais alta eleva o prêmio de risco', () => {
    const base = run(39), heavy = run(39, (e) => { e.debtToGdp += 0.8; });
    expect(heavy.riskPremium).toBeGreaterThan(base.riskPremium);
  });

  it('depreciação do câmbio passa para a inflação', () => {
    const base = run(13), weak = run(13, (e) => { e.exchangeRate = 1.4; e.depreciation = 0.35; });
    expect(weak.inflation).toBeGreaterThan(base.inflation);
  });

  it('BC sem independência deixa a inflação mais alta', () => {
    const indep = run(260, (e) => { e.inflation = 0.08; }), captured = run(260, (e, inp) => { e.inflation = 0.08; inp.cbi = 0.05; });
    expect(captured.inflation).toBeGreaterThan(indep.inflation);
  });

  it('transferências de renda reduzem o Gini', () => {
    const base = run(520), more = run(520, (_e, inp) => { inp.cashTransfers = 0.02; });
    expect(more.gini).toBeLessThan(base.gini);
  });
});

describe('contas públicas e lei orçamentária', () => {
  it('o orçamento inicial fecha com o primário observado', () => {
    for (const id of ['BRA', 'USA', 'JPN']) {
      const s = world.countries[id]!;
      const acc = fiscalAccounts(reg, s);
      expect(acc.primary).toBeCloseTo(s.economy.primaryBalance, 3);
      expect(acc.revenue).toBeGreaterThan(0.1);
    }
  });

  it('rombo grande gera ajuste; cortes respeitam a rigidez', () => {
    const s = structuredClone(world.countries.BRA!);
    s.economy.debtToGdp += 1.2; // a regra fiscal pede um primário bem maior
    for (const ideology of [-0.6, 0.6]) {
      const clauses = draftBudget(reg, s, ideology, 0, new Rng('loa'));
      expect(clauses.length).toBeGreaterThan(0);
      let gain = 0;
      for (const c of clauses) {
        const fn = reg.budget.functions.find((f) => f.policyId === c.policyId);
        const lvl = s.policies[c.policyId]!;
        if (fn && c.delta < 0) expect(-c.delta).toBeLessThanOrEqual(lvl * b.fiscal.maxAnnualCut * (1 - fn.rigidity) + 1e-9);
        gain += c.delta;
      }
      expect(gain).not.toBe(0);
      // Esquerda tributa primeiro; direita corta primeiro.
      const isTax = (id: string) => reg.budget.revenues.some((r) => r.policyId === id);
      expect(isTax(clauses[0]!.policyId)).toBe(ideology < 0);
    }
  });

  it('a LOA é enviada na semana do orçamento e tramita no Legislativo', () => {
    const w = createWorld(reg, { seed: 'loa' });
    const sim = new Simulation(reg, w);
    sim.run(b.fiscal.budgetWeek + 1);
    const proposed = w.events.filter((e) => e.type === 'budget.proposed' || e.type === 'budget.decreed');
    expect(new Set(proposed.map((e) => e.countryId)).size).toBe(Object.keys(w.countries).length);
    const viaCongress = proposed.filter((e) => e.type === 'budget.proposed' && e.data.billId);
    for (const e of viaCongress) {
      const s = w.countries[e.countryId!]!;
      const bill = s.bills.find((x) => x.id === e.data.billId) ?? s.legislativeRecord.find((x) => x.id === e.data.billId);
      expect(bill?.title).toMatch(/Lei Orçamentária Anual/);
      expect(bill?.area).toBe('budget');
    }
  });
});

describe('Pops e Grupos de Interesse (SPEC §15)', () => {
  it('Pops somam 1 e países C têm só classes', () => {
    for (const s of Object.values(world.countries)) {
      expect(s.pops.reduce((a, p) => a + p.share, 0)).toBeCloseTo(1, 2);
      if (s.lod === 'C') expect(s.pops.every((p) => p.sector === null)).toBe(true);
    }
  });

  it('transferências de renda deixam os mais pobres mais satisfeitos', () => {
    const s = structuredClone(world.countries.BRA!);
    const poor = s.pops.find((p) => p.cls === 'extreme_poor')!;
    const before = popTarget(reg, s, poor, null);
    s.policies.cash_transfers = (s.policies.cash_transfers ?? 1) + 2;
    expect(popTarget(reg, s, poor, null)).toBeGreaterThan(before);
  });

  it('cruzar a linha vermelha derruba a lealdade do grupo', () => {
    const s = structuredClone(world.countries.BRA!);
    const def = reg.countryById.get('BRA')!;
    const media = reg.groups.find((g) => g.id === 'media')!;
    const gov = governmentIdeology(world, reg, def, s);
    s.policies.media_control = 10;
    const ok = groupLoyaltyTarget(world, reg, s, media, gov);
    expect(crossedRedLine(reg, s, media)).toBeNull();
    s.policies.media_control = 90;
    expect(crossedRedLine(reg, s, media)).not.toBeNull();
    expect(groupLoyaltyTarget(world, reg, s, media, gov)).toBeLessThan(ok - b.groups.redLinePenalty / 2);
  });

  it('grupo influente e hostil dispara crise com efeitos na fila de atraso', () => {
    const w = createWorld(reg, { seed: 'crise' });
    const g = w.countries.BRA!.groups.unions!;
    g.influence = 95; g.loyalty = -99; g.cooldownUntil = 0; // sem a carência do início
    const queued = w.lagQueue.length;
    groupSystem.run(createContext(w, reg));
    const ev = w.events.find((e) => e.type === 'group.crisis' && e.countryId === 'BRA');
    expect(ev?.data.group).toBe('unions');
    expect(w.lagQueue.length).toBeGreaterThan(queued);
    expect(g.cooldownUntil).toBeGreaterThan(w.turn);
  });

  it('visão e comando "economia" da CLI', () => {
    const v = economyView(world, reg, 'BRA')!;
    expect(v.groups.length).toBe(reg.groups.length);
    expect(v.fiscal.functions.length).toBe(reg.budget.functions.length);
    const out = parseLine('economia BRA', world, reg);
    expect(out.kind).toBe('text');
    if (out.kind === 'text') expect(out.text).toMatch(/Grupos de interesse/);
  });
});
