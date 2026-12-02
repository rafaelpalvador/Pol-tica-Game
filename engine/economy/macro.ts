/**
 * Macroeconomia completa (SPEC §15.3, M6) — substitui a provisória do M1.
 *
 * Produto: potencial (instituições, educação, infraestrutura, risco) + hiato
 * movido pela demanda (impulso fiscal, juro real, câmbio, confiança).
 * Inflação: Phillips com expectativas ancoradas pela credibilidade do BC +
 * repasse cambial + choque de impostos. BC: regra de Taylor ponderada pela
 * independência. Risco soberano: dívida, inflação, déficit e instituições.
 * Câmbio real, saldo comercial, reservas, desemprego (Okun), salários, Gini.
 * Estabilidade: reversão à média com meia-vida explícita, tanh nas
 * respostas, limites contados como batidas.
 */
import { clamp, halfLifeFactor, round } from '../core/math.ts';
import type { EconomyBalance } from '../schema/economy.ts';
import type { Registry } from '../data/registry.ts';
import type { CountryDef } from '../schema/country.ts';
import type { CountryState, EconomyState, WorldState } from '../state/types.ts';
import { policyNorm } from '../legislature/policy.ts';
import { Phase, type SimSystem } from '../sim/pipeline.ts';
import { stepBudget } from './budget.ts';
import { businessConfidence } from './groups.ts';
import { ministerOf } from './shared.ts';

export interface MacroInputs {
  /** Independência do banco central (0–1). */
  cbi: number;
  /** Resultado primário executado (sem o componente cíclico), % do PIB. */
  structuralPrimary: number;
  /** Receita (para o componente cíclico). */
  revenue: number;
  /** Confiança empresarial em [−1, 1] (lealdade de mercado e indústria). */
  confidence: number;
  /** Normas das políticas (−1…+1 em relação ao padrão). */
  education: number;
  infrastructure: number;
  /** Instituições: variação de (autonomia judicial + controle civil)/2 desde o início. */
  institutions: number;
  /** Credibilidade da Fazenda (−1…+1: competência do ministro). */
  financeCredibility: number;
  /** Variação do imposto sobre consumo nesta semana (pontos percentuais / 100). */
  consumptionTaxChange: number;
  /** Desvios normalizados (policyNorm atual − inicial) de tarifa, flexibilidade, salário mínimo e IR do topo. */
  tariff: number;
  labourFlexibility: number;
  minimumWage: number;
  topIncomeTax: number;
  /** Transferências: variação em fração do PIB desde o início. */
  cashTransfers: number;
  /** Gini de referência (início). */
  baseGini: number;
}

export interface MacroShocks { growth: number; inflation: number }

type Bump = (name: string) => void;

function bounded(bump: Bump | undefined, name: string, x: number, [lo, hi]: readonly [number, number]): number {
  if (x < lo || x > hi) { bump?.(name); return clamp(x, lo, hi); }
  return x;
}

function stepSd(stationarySd: number, k: number): number {
  const phi = 1 - k;
  return stationarySd * Math.sqrt(1 - phi * phi);
}

/** Um passo semanal da macro. Puro: muda só `e`; choques vêm de fora (normais padrão). */
export function macroStep(e: EconomyState, inp: MacroInputs, b: EconomyBalance, W: number, shocks: MacroShocks, bump?: Bump): void {
  const B = b.bounds;
  const cbi = clamp(inp.cbi, 0, 1);

  // --- Potencial ---------------------------------------------------------
  const kPot = halfLifeFactor(b.potential.driftHalfLifeYears * W);
  e.potentialLongRun += kPot * (b.potential.longRun - e.potentialLongRun);
  const potTarget = clamp(e.potentialLongRun + b.potential.education * inp.education + b.potential.infrastructure * inp.infrastructure
    + b.potential.institutions * inp.institutions + b.potential.risk * (e.riskPremium - e.baseRiskPremium), -0.03, b.potential.max);
  e.potentialGrowth += halfLifeFactor(52) * (potTarget - e.potentialGrowth);

  // --- Demanda e hiato ---------------------------------------------------
  const neutral = e.neutralRealRate + b.monetary.riskToNeutral * (e.riskPremium - e.baseRiskPremium);
  const realRate = e.policyRate - e.expectedInflation;
  const impulse = b.demand.max * Math.tanh((
    b.demand.fiscal * (e.primaryTrend - inp.structuralPrimary)
    - b.demand.rate * (realRate - neutral)
    + b.demand.fx * Math.log(e.exchangeRate)
    + b.demand.confidence * inp.confidence) / b.demand.max);
  const kG = halfLifeFactor(b.growth.halfLifeWeeks);
  const gTarget = e.potentialGrowth + impulse - b.growth.gapPullPerYear * e.outputGap;
  e.growth = bounded(bump, 'growth', e.growth + kG * (gTarget - e.growth) + shocks.growth * stepSd(b.growth.shockAnnualSd, kG), B.growth);
  e.gdpRealUsdBn *= Math.pow(1 + e.growth, 1 / W);
  e.outputGap = clamp(e.outputGap + (e.growth - e.potentialGrowth) / W, -0.25, 0.25);

  // --- Inflação ------------------------------------------------------------
  const kAnchor = halfLifeFactor(b.inflation.anchorHalfLifeWeeks);
  e.inflationInertia += kAnchor * (cbi * (e.inflationTarget - e.inflationInertia) + (1 - cbi) * 0.5 * (e.inflation - e.inflationInertia));
  e.expectedInflation = cbi * e.inflationTarget + (1 - cbi) * e.inflationInertia;
  const kPi = halfLifeFactor(b.inflation.halfLifeWeeksMin + (1 - cbi) * b.inflation.halfLifeWeeksMaxExtra);
  const piTarget = e.expectedInflation + b.inflation.phillips * e.outputGap + b.inflation.passThrough * clamp(e.depreciation, -0.5, 2);
  const piSd = stepSd(b.inflation.shockAnnualSd * (1 + 3 * Math.abs(e.expectedInflation)), kPi);
  e.inflation = bounded(bump, 'inflation', e.inflation + kPi * (piTarget - e.inflation) + shocks.inflation * piSd + b.inflation.consumptionTax * inp.consumptionTaxChange, B.inflation);

  // --- Banco central -------------------------------------------------------
  const taylor = neutral + e.inflation + b.monetary.taylorInflation * (e.inflation - e.inflationTarget) + b.monetary.taylorGap * e.outputGap;
  const captured = neutral + e.inflation + b.monetary.capturedRealRate;
  const rateTarget = clamp(cbi * taylor + (1 - cbi) * captured, B.policyRate[0], B.policyRate[1]);
  e.policyRate = bounded(bump, 'policyRate', e.policyRate + halfLifeFactor(b.monetary.smoothingHalfLifeWeeks) * (rateTarget - e.policyRate), B.policyRate);
  e.implicitRate += halfLifeFactor(b.fiscal.implicitRateHalfLifeWeeks) * (e.policyRate + 0.5 * (e.riskPremium - e.baseRiskPremium) - e.implicitRate);

  // --- Risco soberano --------------------------------------------------------
  const rpTarget = clamp(e.baseRiskPremium
    + b.risk.debt * Math.tanh((e.debtToGdp - e.referenceDebtToGdp) / b.risk.debtScale)
    + b.risk.inflation * Math.max(0, e.inflation - Math.max(b.risk.inflationThreshold, e.inflationTarget + 0.05))
    + b.risk.deficit * clamp(e.baselinePrimaryBalance - inp.structuralPrimary - 0.01, 0, 0.05)
    - b.risk.institutions * inp.institutions - 0.004 * inp.financeCredibility, 0, b.risk.max);
  e.riskPremium = bounded(bump, 'riskPremium', e.riskPremium + halfLifeFactor(b.risk.halfLifeWeeks) * (rpTarget - e.riskPremium), B.riskPremium);

  // --- Câmbio real ------------------------------------------------------------
  const logFx = Math.log(e.exchangeRate);
  const fxTarget = clamp(b.fx.risk * (e.riskPremium - e.baseRiskPremium) - b.fx.rate * (realRate - neutral), -b.fx.maxLog, b.fx.maxLog);
  const nextLog = logFx + halfLifeFactor(b.fx.halfLifeWeeks) * (fxTarget - logFx);
  e.depreciation = round(0.9 * e.depreciation + 0.1 * (nextLog - logFx) * W, 6);
  e.exchangeRate = bounded(bump, 'exchangeRate', Math.exp(nextLog), B.exchangeRate);

  // --- Comércio e reservas ------------------------------------------------------
  const tbTarget = clamp(e.baseTradeBalance + b.trade.fx * Math.log(e.exchangeRate) - b.trade.gap * e.outputGap + b.trade.tariff * inp.tariff, -0.25, 0.25);
  e.tradeBalance += halfLifeFactor(b.trade.halfLifeWeeks) * (tbTarget - e.tradeBalance);
  e.reservesMonths = clamp(e.reservesMonths + halfLifeFactor(b.trade.reservesHalfLifeWeeks) * (clamp(4 + 40 * e.tradeBalance, 0.5, 24) - e.reservesMonths), 0, 36);

  // --- Emprego e salários ----------------------------------------------------------
  const uTarget = e.naturalUnemployment - b.labor.okun * e.outputGap + b.labor.flexibility * inp.labourFlexibility + b.labor.minimumWage * inp.minimumWage;
  e.unemployment = bounded(bump, 'unemployment', e.unemployment + halfLifeFactor(b.labor.unemploymentHalfLifeWeeks) * (uTarget - e.unemployment), B.unemployment);
  const realWageGrowth = 0.8 * e.growth - 0.5 * (e.unemployment - e.naturalUnemployment) - 0.5 * Math.max(0, e.inflation - e.expectedInflation);
  e.realWageIndex = clamp(e.realWageIndex * (1 + realWageGrowth / W), 0.2, 20);

  // --- Contas públicas e dívida ---------------------------------------------------------
  e.primaryTrend += halfLifeFactor(b.fiscal.impulseHalfLifeWeeks) * (inp.structuralPrimary - e.primaryTrend);
  // A âncora fiscal converge para o primário que estabiliza a dívida (no potencial e na meta).
  const stabilizing = clamp((e.implicitRate - (e.potentialGrowth + e.inflationTarget)) * e.debtToGdp, -0.03, b.fiscal.maxStabilizing);
  e.baselinePrimaryBalance += halfLifeFactor(b.fiscal.baselineDriftYears * W) * (stabilizing - e.baselinePrimaryBalance);
  const primary = inp.structuralPrimary + b.fiscal.cyclicalRevenue * inp.revenue * e.outputGap;
  e.primaryBalance = clamp(primary, -0.3, 0.3);
  const nominalGrowth = (1 + e.growth) * (1 + e.inflation) - 1;
  e.interestBill = round(e.implicitRate * e.debtToGdp, 6);
  // Dívida zero é piso físico (sem ativos líquidos no modelo): quitar tudo não é batida de segurança.
  e.debtToGdp = bounded(bump, 'debtToGdp', Math.max(0, e.debtToGdp * (1 + (e.implicitRate - nominalGrowth) / W) - e.primaryBalance / W), B.debtToGdp);

  // --- Desigualdade -------------------------------------------------------------------------
  const giniTarget = clamp(inp.baseGini + b.social.transfers * 100 * inp.cashTransfers + b.social.minimumWage * inp.minimumWage
    + b.social.unemployment * (e.unemployment - e.naturalUnemployment) + b.social.taxProgressivity * inp.topIncomeTax, 0.2, 0.7);
  e.gini = round(e.gini + halfLifeFactor(b.social.giniHalfLifeYears * W) * (giniTarget - e.gini), 6);
}

/** Desvio normalizado de uma política em relação ao nível do início da partida. */
function normDelta(registry: Registry, state: CountryState, id: string): number {
  const def = registry.policies.get(id);
  if (!def) return 0;
  const ref = state.budget.reference[id] ?? def.default;
  return policyNorm(def, state.policies[id] ?? def.default) - policyNorm(def, ref);
}

/** Credibilidade da Fazenda (−1…+1) pela gestão e intelecto do(a) ministro(a). */
export function financeCredibility(world: WorldState, registry: Registry, countryId: string): number {
  const m = ministerOf(world, registry, countryId, 'finance');
  if (!m) return 0;
  return clamp((m.attributes.management + m.attributes.intellect - 100) / 60, -1, 1);
}

export function macroInputs(world: WorldState, registry: Registry, def: CountryDef, state: CountryState, acc: { primary: number; revenue: number }): MacroInputs {
  const p = state.policies, ref = state.budget.reference;
  const inst = (c: { judiciaryAutonomy: number; militaryCivilianControl: number }) => (c.judiciaryAutonomy + c.militaryCivilianControl) / 2;
  return {
    cbi: state.checks.centralBankIndependence,
    structuralPrimary: acc.primary,
    revenue: acc.revenue,
    confidence: businessConfidence(state),
    education: normDelta(registry, state, 'education_spending'),
    infrastructure: normDelta(registry, state, 'infrastructure_spending'),
    institutions: inst(state.checks) - inst(def.checks),
    financeCredibility: financeCredibility(world, registry, state.id),
    consumptionTaxChange: ((p.consumption_tax ?? 0) - state.budget.lastConsumptionTax) / 100,
    tariff: normDelta(registry, state, 'import_tariff'),
    labourFlexibility: normDelta(registry, state, 'labor_flexibility'),
    minimumWage: normDelta(registry, state, 'minimum_wage'),
    topIncomeTax: normDelta(registry, state, 'income_tax_top'),
    cashTransfers: ((p.cash_transfers ?? 0) - (ref.cash_transfers ?? p.cash_transfers ?? 0)) / 100,
    baseGini: def.economy.gini,
  };
}

export const macroSystem: SimSystem = {
  id: 'm6.macro',
  phase: Phase.Economy,
  run(ctx) {
    const r = ctx.registry;
    const b = r.balance.economy;
    const W = r.world.weeksPerYear;
    for (const { def, state } of ctx.countries()) {
      const e = state.economy;
      for (const k of Object.keys(state.checks) as Array<keyof typeof state.checks>) state.checks[k] = clamp(state.checks[k], 0, 1);
      const acc = stepBudget(r, state, W);
      const rng = ctx.rng('macro', state.id);
      const inp = macroInputs(ctx.world, r, def, state, acc);
      macroStep(e, inp, b, W, { growth: rng.normal(0, 1), inflation: rng.normal(0, 1) }, (n) => ctx.bumpClamp(n));
      state.budget.lastConsumptionTax = state.policies.consumption_tax ?? 0;
      e.revenue = round(acc.revenue, 6);
      e.primarySpending = round(acc.spending, 6);
    }
  },
};
