/**
 * Macroeconomia AGREGADA PROVISÓRIA do Módulo 1 (será substituída no Módulo 6).
 * Existe para que o mundo inteiro já se mova e para que os testes headless
 * provem desde o início que o motor não explode.
 *
 * Desenho de estabilidade (SPEC §15.3): toda variável reverte à média com
 * meia-vida explícita, choques têm variância estacionária conhecida, e a regra
 * fiscal reage à dívida (regra de Bohn), o que torna a dívida sustentável.
 * Os limites de `bounds` são rede de segurança; cada batida é contada em
 * diagnostics.clampHits e os testes exigem que sejam raras.
 */
import { clamp, halfLifeFactor } from '../../core/math.ts';
import { Phase, type SimSystem, type SystemContext } from '../pipeline.ts';

function bounded(ctx: SystemContext, name: string, x: number, [lo, hi]: readonly [number, number]): number {
  if (x < lo || x > hi) { ctx.bumpClamp(name); return clamp(x, lo, hi); }
  return x;
}

/** Desvio do choque por passo para que o AR(1) tenha o desvio estacionário pedido. */
function stepSd(stationarySd: number, k: number): number {
  const phi = 1 - k;
  return stationarySd * Math.sqrt(1 - phi * phi);
}

export const provisionalMacroSystem: SimSystem = {
  id: 'm1.provisionalMacro',
  phase: Phase.Economy,
  run(ctx) {
    const b = ctx.registry.balance.provisionalMacro;
    const W = ctx.registry.world.weeksPerYear;
    const kG = halfLifeFactor(b.growthHalfLifeWeeks);
    const kU = halfLifeFactor(b.unemploymentHalfLifeWeeks);
    const kR = halfLifeFactor(b.policyRateSmoothingHalfLifeWeeks);
    const kPB = halfLifeFactor(b.primaryBalanceHalfLifeWeeks);
    const kIR = halfLifeFactor(b.implicitRateHalfLifeWeeks);
    const kInertia = halfLifeFactor(520);
    const kPot = halfLifeFactor(b.potentialGrowthDriftHalfLifeYears * W);

    for (const { state } of ctx.countries()) {
      const e = state.economy;
      const rng = ctx.rng('macro', state.id);
      const cbi = state.checks.centralBankIndependence;

      // Convergência lenta do potencial (emergentes desaceleram, ricos estabilizam).
      e.potentialGrowth += kPot * (b.potentialGrowthLongRun - e.potentialGrowth);

      // Crescimento: volta ao potencial; juro real acima do neutro freia.
      const realRate = e.policyRate - e.inflation;
      const gTarget = e.potentialGrowth - 0.3 * clamp(realRate - e.neutralRealRate, -0.1, 0.1);
      e.growth = bounded(ctx, 'growth', e.growth + kG * (gTarget - e.growth) + rng.normal(0, stepSd(b.growthShockAnnualSd, kG)), b.bounds.growth);
      e.gdpRealUsdBn *= Math.pow(1 + e.growth, 1 / W);

      // Inflação: âncora = meta (peso da credibilidade) + inércia; pressão de demanda.
      e.inflationInertia += kInertia * cbi * (e.inflationTarget - e.inflationInertia);
      const anchor = cbi * e.inflationTarget + (1 - cbi) * e.inflationInertia;
      const kPi = halfLifeFactor(b.inflationHalfLifeWeeksMin + (1 - cbi) * b.inflationHalfLifeWeeksMaxExtra);
      const piTarget = anchor + 0.2 * (e.growth - e.potentialGrowth);
      const piSd = stepSd(b.inflationShockAnnualSd * (1 + 3 * Math.abs(anchor)), kPi);
      e.inflation = bounded(ctx, 'inflation', e.inflation + kPi * (piTarget - e.inflation) + rng.normal(0, piSd), b.bounds.inflation);

      // Juros: Taylor ponderada pela independência do BC (BC capturado mantém juro real baixo).
      const taylor = e.neutralRealRate + e.inflation + b.taylorInflationWeight * (e.inflation - e.inflationTarget)
        + b.taylorGapWeight * (e.growth - e.potentialGrowth);
      const captured = e.neutralRealRate + e.inflation - 0.01;
      const rateTarget = clamp(cbi * taylor + (1 - cbi) * captured, b.bounds.policyRate[0], b.bounds.policyRate[1]);
      e.policyRate = bounded(ctx, 'policyRate', e.policyRate + kR * (rateTarget - e.policyRate), b.bounds.policyRate);
      e.implicitRate += kIR * (e.policyRate - e.implicitRate);

      // Desemprego: taxa natural + Okun.
      const du = kU * (e.naturalUnemployment - e.unemployment) - b.okunCoefficient * (e.growth - e.potentialGrowth) / W;
      e.unemployment = bounded(ctx, 'unemployment', e.unemployment + du, b.bounds.unemployment);

      // Fiscal: regra de Bohn (primário reage à dívida) e dinâmica da dívida.
      const pbTarget = e.baselinePrimaryBalance + b.fiscalDebtResponse * (e.debtToGdp - e.referenceDebtToGdp);
      e.primaryBalance = clamp(e.primaryBalance + kPB * (pbTarget - e.primaryBalance) + rng.normal(0, 0.0005), -0.2, 0.2);
      const nominalGrowth = (1 + e.growth) * (1 + e.inflation) - 1;
      const nextDebt = e.debtToGdp * (1 + (e.implicitRate - nominalGrowth) / W) - e.primaryBalance / W;
      e.debtToGdp = bounded(ctx, 'debtToGdp', nextDebt, b.bounds.debtToGdp);
    }
  },
};
