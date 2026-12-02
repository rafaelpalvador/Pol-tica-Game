/**
 * Contas públicas (SPEC §14.1): receitas por tributo, despesas por função com
 * rigidez, contingenciamento e a lei orçamentária anual (que passa pelo
 * Legislativo do M5). Níveis em fração do PIB.
 */
import { clamp, round } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import type { PolicyDef } from '../schema/legislature.ts';
import type { BillClause, BudgetState, CountryState, WorldState } from '../state/types.ts';
import { snap } from '../legislature/policy.ts';
import { anchored, gdpPerCapitaK } from './pops.ts';

/** Fator de arrecadação de um tributo na alíquota `level` (curva de Laffer suave). */
export function taxYield(level: number, reference: number, elasticity: number): number {
  const x = level / reference;
  return Math.max(0, x * (1 - elasticity * (x - 1)));
}

/** Nível de uma política como fração do PIB (as de gasto estão em "% do PIB"). */
function pct(state: CountryState, def: PolicyDef | undefined): number {
  return def ? (state.policies[def.id] ?? def.default) / 100 : 0;
}

export function pensionsOf(registry: Registry, state: CountryState): number {
  const b = state.budget, f = registry.balance.economy.fiscal;
  const age = state.policies.pension_age ?? b.pensionAgeRef;
  return Math.max(0, b.pensionBase * b.pensionAging * (1 - f.pensionAgeEffect * (age - b.pensionAgeRef)));
}

export interface FiscalAccounts {
  revenue: number;
  revenueBy: Record<string, number>;
  /** Despesa por função, com execução e reforços aplicados. */
  spendingBy: Record<string, number>;
  /** Despesa com 100% de execução (para medir o espaço de contingenciamento). */
  fullSpending: number;
  discretionary: number;
  spending: number;
  primary: number;
}

/** Contas do ano corrente a partir das políticas vigentes (sem o componente cíclico). */
export function fiscalAccounts(registry: Registry, state: CountryState): FiscalAccounts {
  const bf = registry.budget;
  const b = state.budget;
  const revenueBy: Record<string, number> = {};
  let revenue = 0;
  for (const r of bf.revenues) {
    const v = (b.taxBase[r.id] ?? 0) * taxYield(state.policies[r.policyId] ?? registry.policies.get(r.policyId)!.default, r.reference, r.elasticity);
    revenueBy[r.id] = round(v, 6); revenue += v;
  }
  const spendingBy: Record<string, number> = {};
  let full = 0, disc = 0, spending = 0;
  for (const f of bf.functions) {
    let v: number;
    if (f.policyId) v = pct(state, registry.policies.get(f.policyId));
    else if (f.id === 'payroll') v = b.payroll;
    else if (f.id === 'pensions') v = pensionsOf(registry, state);
    else v = b.other;
    v += b.supplements[f.id] ?? 0;
    full += v;
    const d = v * (1 - f.rigidity);
    disc += d;
    const executed = v - d * (1 - b.execution);
    spendingBy[f.id] = round(executed, 6);
    spending += executed;
  }
  return { revenue, revenueBy, spendingBy, fullSpending: full, discretionary: disc, spending, primary: revenue - spending };
}

/**
 * Calibra o orçamento inicial: receita-alvo pela renda per capita, gastos das
 * políticas escalados pela capacidade de arrecadar, folha e previdência, e
 * bases tributárias que fecham o primário observado.
 */
export function initializeBudget(world: WorldState, registry: Registry): void {
  const bf = registry.budget;
  for (const id of Object.keys(world.countries).sort()) {
    const st = world.countries[id]!;
    const pc = gdpPerCapitaK(st);
    const R = anchored(registry, bf.revenueShare, pc);
    // Gastos por política proporcionais ao tamanho do Estado (o nível "padrão" é de um país rico).
    const scale = R / 0.33;
    for (const f of bf.functions) {
      if (!f.policyId) continue;
      const def = registry.policies.get(f.policyId)!;
      st.policies[def.id] = snap(def, (st.policies[def.id] ?? def.default) * scale);
    }
    const payroll = bf.payrollShareOfRevenue * R;
    const pensions = anchored(registry, bf.pensionShare, pc);
    let explicit = payroll + pensions;
    for (const f of bf.functions) if (f.policyId) explicit += pct(st, registry.policies.get(f.policyId));
    const primary0 = st.economy.primaryBalance;
    let other = R - primary0 - explicit;
    let revenue = R;
    if (other < bf.otherMinShare) { other = bf.otherMinShare; revenue = explicit + other + primary0; }
    const yields = bf.revenues.map((r) => ({ r, y: taxYield(st.policies[r.policyId] ?? registry.policies.get(r.policyId)!.default, r.reference, r.elasticity) }));
    const wActive = yields.filter((x) => x.y > 0).reduce((a, x) => a + x.r.weight, 0) || 1;
    const taxBase: Record<string, number> = {};
    // Base de cada tributo: sua fatia da receita como se a alíquota fosse ao menos metade da de
    // referência (alíquota inicial quase nula não pode gerar base gigante); depois, reescala para fechar.
    let collected = 0;
    for (const { r, y } of yields) {
      const floor = Math.max(y, taxYield(0.5 * r.reference, r.reference, r.elasticity));
      taxBase[r.id] = (y > 0 ? revenue * r.weight / wActive : 0) / floor + (y > 0 ? 0 : revenue * r.weight / wActive);
      collected += taxBase[r.id]! * y;
    }
    const k = collected > 0 ? revenue / collected : 1;
    for (const id of Object.keys(taxBase)) taxBase[id] = round(taxBase[id]! * k, 6);
    st.budget = {
      payroll: round(payroll, 6), payrollBase: round(payroll, 6), pensionBase: round(pensions, 6), pensionAging: 1,
      pensionAgeRef: st.policies.pension_age ?? 62, other: round(other, 6), taxBase, execution: 1, supplements: {},
      reference: { ...st.policies }, lastConsumptionTax: st.policies.consumption_tax ?? 0,
      lastBudgetYear: 0, lastBudgetBillId: null,
    };
    const acc = fiscalAccounts(registry, st);
    st.economy.revenue = round(acc.revenue, 5);
    st.economy.primarySpending = round(acc.spending, 5);
    st.economy.primaryBalance = round(acc.primary, 5);
    st.economy.baselinePrimaryBalance = st.economy.primaryBalance;
    st.economy.primaryTrend = st.economy.primaryBalance;
  }
}

/** Primário desejado pela regra fiscal (Bohn + prêmio de risco) e pela postura do governo. */
export function desiredPrimary(registry: Registry, state: CountryState, stance = 0): number {
  const f = registry.balance.economy.fiscal, e = state.economy;
  return clamp(e.baselinePrimaryBalance + f.bohn * (e.debtToGdp - e.referenceDebtToGdp) + f.riskResponse * (e.riskPremium - e.baseRiskPremium) + stance, -0.04, f.maxDesiredPrimary);
}

/** Primário que estabiliza a dívida/PIB no crescimento potencial e na meta de inflação. */
export function stabilizingPrimary(state: CountryState): number {
  const e = state.economy;
  return (e.implicitRate - (e.potentialGrowth + e.inflationTarget)) * e.debtToGdp;
}

/** Atualização semanal de folha, previdência, reforços e contingenciamento. */
export function stepBudget(registry: Registry, state: CountryState, W: number): FiscalAccounts {
  const f = registry.balance.economy.fiscal, e = state.economy, b = state.budget;
  const nominalWageGrowth = (state.policies.public_pay ?? 3) / 100;
  const nominalGdpGrowth = (1 + e.growth) * (1 + e.inflation) - 1;
  b.payroll += b.payroll * (nominalWageGrowth - nominalGdpGrowth) / W + (b.payrollBase - b.payroll) / (f.payrollReversionYears * W);
  b.payroll = clamp(b.payroll, 0.2 * b.payrollBase, 3 * b.payrollBase);
  b.pensionAging = Math.min(1.8, b.pensionAging * (1 + f.pensionAgingPerYear * (1.8 - b.pensionAging) / 0.8 / W));
  for (const k of Object.keys(b.supplements)) { b.supplements[k] = b.supplements[k]! * (1 - 1 / W); if (b.supplements[k]! < 1e-5) delete b.supplements[k]; }
  // Contingenciamento: a Fazenda segura a parte discricionária quando o primário fica abaixo do desejado.
  const save = b.execution;
  b.execution = 1;
  const full = fiscalAccounts(registry, state);
  const shortfall = desiredPrimary(registry, state) - full.primary;
  // Sob estresse de dívida (muito acima da referência), a Fazenda pode segurar mais.
  const stress = clamp((e.debtToGdp - e.referenceDebtToGdp) / f.stressDebt, 0, 1);
  const floor = f.executionMin - f.stressExecution * stress;
  const target = clamp(1 - f.executionGain * Math.max(0, shortfall) / Math.max(0.005, full.discretionary) * 0.2, floor, 1);
  b.execution = save + (target - save) * (1 - Math.pow(0.5, 1 / f.executionHalfLifeWeeks));
  return fiscalAccounts(registry, state);
}

/** Ganho no primário (fração do PIB) de mover uma política `steps` passos na direção `dir`. */
export function primaryGain(registry: Registry, state: CountryState, def: PolicyDef, dir: number, steps = 1): number {
  const before = fiscalAccounts(registry, state).primary;
  const cur = state.policies[def.id] ?? def.default;
  const next = snap(def, cur + dir * steps * def.step);
  if (next === cur) return 0;
  const saved = state.policies[def.id];
  state.policies[def.id] = next;
  const after = fiscalAccounts(registry, state).primary;
  if (saved === undefined) delete state.policies[def.id]; else state.policies[def.id] = saved;
  return after - before;
}

/** Efeito no primário de um conjunto de cláusulas (positivo = melhora). */
export function clausesPrimaryEffect(registry: Registry, state: CountryState, clauses: readonly BillClause[]): number {
  const before = fiscalAccounts(registry, state).primary;
  const saved = state.policies;
  const next = { ...saved };
  for (const c of clauses) {
    const def = registry.policies.get(c.policyId);
    if (def) next[c.policyId] = snap(def, (next[c.policyId] ?? def.default) + c.delta);
  }
  state.policies = next;
  const after = fiscalAccounts(registry, state).primary;
  state.policies = saved;
  return after - before;
}

/**
 * Lei orçamentária anual: o Executivo propõe mudanças nas políticas de gasto
 * e nos tributos para levar o primário ao desejado, com ajuste anual máximo.
 * A ideologia ordena os instrumentos (esquerda tributa primeiro, direita
 * corta primeiro); cada um anda os passos que o rombo pede. Rigidez limita
 * cortes; folga só é usada quando a dívida não está subindo.
 */
export function draftBudget(registry: Registry, state: CountryState, economicIdeology: number, stance: number, rng: Rng): BillClause[] {
  const f = registry.balance.economy.fiscal;
  const acc = fiscalAccounts(registry, state);
  const gap = clamp(desiredPrimary(registry, state, stance) - acc.primary, -f.maxAnnualAdjustment, f.maxAnnualAdjustment);
  const clauses: BillClause[] = [];
  const spendFns = registry.budget.functions.filter((x) => x.policyId).map((x) => ({ fn: x, def: registry.policies.get(x.policyId!)! }));
  const taxes = registry.budget.revenues.map((r) => ({ r, def: registry.policies.get(r.policyId)! }));
  const social = new Set(['health_spending', 'education_spending', 'cash_transfers']);
  const security = new Set(['defense_spending', 'security_spending']);
  const maxCutSteps = (def: PolicyDef, rigidity: number) => Math.floor((state.policies[def.id] ?? def.default) * f.maxAnnualCut * (1 - rigidity) / def.step + 1e-9);
  // Candidatos: [política, direção, passos máximos].
  type Cand = { def: PolicyDef; dir: 1 | -1; max: number };
  let cands: Cand[] = [];
  if (gap > f.deficitTolerance) {
    const tax = taxes.filter((t) => t.r.weight >= 0.05).map((t) => ({ def: t.def, dir: 1 as const, max: f.maxStepsPerClause }));
    const cuts = spendFns.map((x) => ({ def: x.def, dir: -1 as const, max: maxCutSteps(x.def, x.fn.rigidity), protectedBy: social.has(x.def.id) ? -1 : security.has(x.def.id) ? 1 : 0 }));
    const left = economicIdeology < 0;
    // A esquerda poupa o social; a direita, a segurança.
    const cutOrder = cuts.filter((c) => c.protectedBy !== (left ? -1 : 1)).sort((a, b) => (state.policies[b.def.id] ?? 0) - (state.policies[a.def.id] ?? 0));
    const taxOrder = left ? tax.sort((a, b) => (a.def.id === 'consumption_tax' ? 1 : 0) - (b.def.id === 'consumption_tax' ? 1 : 0)) : tax.filter((t) => t.def.id === 'consumption_tax');
    // Intercala para um pacote misto (mais palatável): o primeiro instrumento é o preferido.
    const first = left ? taxOrder : cutOrder, second = left ? cutOrder : taxOrder;
    for (let i = 0; i < Math.max(first.length, second.length); i++) { if (first[i]) cands.push(first[i]!); if (second[i]) cands.push(second[i]!); }
  } else if (gap < -f.deficitTolerance * 2 && acc.primary > stabilizingPrimary(state)) {
    cands = economicIdeology < 0
      ? [...spendFns.filter((x) => social.has(x.def.id) || x.def.id === 'infrastructure_spending').map((x) => ({ def: x.def, dir: 1 as const, max: f.maxStepsPerClause })), ...taxes.filter((t) => t.def.id === 'consumption_tax').map((t) => ({ def: t.def, dir: -1 as const, max: f.maxStepsPerClause }))]
      : [...taxes.filter((t) => t.r.weight >= 0.05).map((t) => ({ def: t.def, dir: -1 as const, max: f.maxStepsPerClause })), ...spendFns.filter((x) => security.has(x.def.id) || x.def.id === 'infrastructure_spending').map((x) => ({ def: x.def, dir: 1 as const, max: f.maxStepsPerClause }))];
    // Ordem aleatória nas expansões (não há pressa).
    const pool = [...cands]; cands = [];
    while (pool.length) cands.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]!);
  } else return clauses;
  let remaining = Math.abs(gap);
  const sign = gap > 0 ? 1 : -1;
  for (const c of cands) {
    if (clauses.length >= f.budgetSteps || remaining <= f.deficitTolerance / 2) break;
    if (c.max < 1) continue;
    const g1 = sign * primaryGain(registry, state, c.def, c.dir, 1);
    if (Math.abs(g1) < f.minGainPerStep) continue;
    const steps = Math.min(c.max, Math.ceil(remaining / g1));
    const cur = state.policies[c.def.id] ?? c.def.default;
    const next = snap(c.def, cur + c.dir * steps * c.def.step);
    if (next === cur) continue;
    clauses.push({ policyId: c.def.id, delta: round(next - cur, 4), jabuti: null, addedById: null });
    remaining -= Math.abs(primaryGain(registry, state, c.def, c.dir, steps));
  }
  return clauses;
}
