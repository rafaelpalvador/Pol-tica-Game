/**
 * Visão da economia nacional (M6): macro, contas públicas por função e por
 * tributo, ministérios e titulares, Pops e Grupos de Interesse. Somente leitura.
 */
import { round } from '../core/math.ts';
import type { Registry } from '../data/registry.ts';
import { desiredPrimary, fiscalAccounts, stabilizingPrimary } from '../economy/budget.ts';
import { ministerOf } from '../economy/shared.ts';
import type { CountryState, WorldState } from '../state/types.ts';
import { personRef, type PersonRef } from './views.ts';

export interface EconomyView {
  countryId: string;
  macro: ReturnType<typeof macroOf>;
  fiscal: {
    revenue: number; spending: number; primary: number; interest: number; nominalBalance: number;
    desiredPrimary: number; stabilizingPrimary: number; execution: number;
    revenues: Array<{ id: string; name: string; value: number }>;
    functions: Array<{ id: string; name: string; value: number; rigidity: number; ministry: string; supplement: number }>;
    lastBudgetYear: number; budgetBill: { id: string; stage: string } | null;
  };
  ministries: Array<{ id: string; name: string; minister: PersonRef | null }>;
  pops: Array<{ id: string; name: string; share: number; satisfaction: number; radicalization: number }>;
  approval: number;
  groups: Array<{ id: string; name: string; influence: number; loyalty: number; demand: string | null; redLine: string | null; lastCrisisTurn: number | null; crisis: string }>;
}

const pct = (x: number) => round(x * 100, 2);

function macroOf(e: CountryState['economy']) {
  return {
      growth: pct(e.growth), potentialGrowth: pct(e.potentialGrowth), outputGap: pct(e.outputGap),
      inflation: pct(e.inflation), inflationTarget: pct(e.inflationTarget), expectedInflation: pct(e.expectedInflation),
      policyRate: pct(e.policyRate), riskPremium: pct(e.riskPremium), unemployment: pct(e.unemployment),
      debtToGdp: pct(e.debtToGdp), exchangeRate: round(e.exchangeRate, 3), tradeBalance: pct(e.tradeBalance),
      reservesMonths: round(e.reservesMonths, 1), realWageIndex: round(e.realWageIndex, 3), gini: round(e.gini, 3), poverty: pct(e.poverty),
      gdpUsdBn: round(e.gdpRealUsdBn, 0),
  };
}

export function economyView(world: WorldState, registry: Registry, countryId: string): EconomyView | null {
  const state = world.countries[countryId];
  if (!state) return null;
  const e = state.economy;
  const acc = fiscalAccounts(registry, state);
  const cls = new Map(registry.pops.classes.map((c) => [c.id, c.name]));
  const sec = new Map(registry.pops.sectors.map((s) => [s.id, s.name]));
  const bill = state.budget.lastBudgetBillId ? state.bills.find((b) => b.id === state.budget.lastBudgetBillId) : undefined;
  return {
    countryId,
    macro: macroOf(e),
    fiscal: {
      revenue: pct(acc.revenue), spending: pct(acc.spending), primary: pct(e.primaryBalance), interest: pct(e.interestBill),
      nominalBalance: pct(e.primaryBalance - e.interestBill),
      desiredPrimary: pct(desiredPrimary(registry, state)), stabilizingPrimary: pct(stabilizingPrimary(state)), execution: round(state.budget.execution, 3),
      revenues: registry.budget.revenues.map((r) => ({ id: r.id, name: r.name, value: pct(acc.revenueBy[r.id] ?? 0) })),
      functions: registry.budget.functions.map((f) => ({ id: f.id, name: f.name, value: pct(acc.spendingBy[f.id] ?? 0), rigidity: f.rigidity, ministry: f.ministry, supplement: pct(state.budget.supplements[f.id] ?? 0) })),
      lastBudgetYear: state.budget.lastBudgetYear,
      budgetBill: bill ? { id: bill.id, stage: bill.stage } : null,
    },
    ministries: registry.budget.ministries.map((m) => {
      const c = ministerOf(world, registry, countryId, m.id);
      return { id: m.id, name: m.name, minister: c ? personRef(world, registry, c) : null };
    }),
    pops: [...state.pops].sort((a, b) => b.share - a.share).map((p) => ({
      id: p.id, name: p.sector ? `${cls.get(p.cls)} · ${sec.get(p.sector)}` : cls.get(p.cls) ?? p.cls,
      share: pct(p.share), satisfaction: round(p.satisfaction, 3), radicalization: round(p.radicalization, 3),
    })),
    approval: round(state.approval, 3),
    groups: registry.groups.map((g) => {
      const gs = state.groups[g.id];
      const d = gs?.demand ? registry.policies.get(gs.demand.policyId) : undefined;
      return {
        id: g.id, name: g.name, influence: round(gs?.influence ?? 0, 1), loyalty: round(gs?.loyalty ?? 0, 1),
        demand: d && gs?.demand ? `${gs.demand.direction > 0 ? 'subir' : 'baixar'} ${d.name}` : null,
        redLine: gs?.redLine ?? null, lastCrisisTurn: gs?.lastCrisisTurn ?? null, crisis: g.crisis.name,
      };
    }).sort((a, b) => b.influence - a.influence),
  };
}
