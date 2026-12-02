import { halfLifeFactor } from '../../core/math.ts';
import { Phase, type SimSystem } from '../pipeline.ts';

/**
 * Demografia agregada: população cresce à taxa do país, que deriva lentamente
 * para a taxa de longo prazo (transição demográfica). Coortes e personagens
 * chegam no Módulo 2.
 */
export const demographySystem: SimSystem = {
  id: 'm1.demography',
  phase: Phase.Society,
  run(ctx) {
    const b = ctx.registry.balance.economy.demography;
    const W = ctx.registry.world.weeksPerYear;
    const k = halfLifeFactor(b.popGrowthDriftHalfLifeYears * W);
    for (const { state } of ctx.countries()) {
      state.popGrowth += k * (b.popGrowthLongRun - state.popGrowth);
      state.populationM *= Math.pow(1 + state.popGrowth, 1 / W);
    }
  },
};
