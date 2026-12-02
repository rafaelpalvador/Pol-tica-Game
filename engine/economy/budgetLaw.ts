/**
 * Lei Orçamentária Anual (SPEC §14.1): na semana do orçamento o Executivo
 * manda ao Legislativo um projeto que mexe em gastos e tributos para levar o
 * primário ao desejado. Sem Legislativo (ou com o Legislativo fechado), o
 * decreto vale direto. Se o jogador chefia o governo, a postura vem dele
 * (cartão `budget_proposal`).
 */
import { round } from '../core/math.ts';
import type { Registry } from '../data/registry.ts';
import type { CountryState, PlayerState } from '../state/types.ts';
import { applyClauses } from '../legislature/policy.ts';
import { executiveHead, introduceBill } from '../legislature/bills.ts';
import { Phase, type SimSystem } from '../sim/pipeline.ts';
import { draftBudget } from './budget.ts';
import { governmentIdeology } from './shared.ts';

export function stanceValue(registry: Registry, stance: PlayerState['budgetStance'] | undefined): number {
  const s = registry.balance.economy.fiscal.stanceStep;
  return stance === 'austere' ? s : stance === 'expansionary' ? -s : 0;
}

function hasLegislature(state: CountryState): boolean {
  return !!state.chambers.lower && state.chambers.lower.total > 0;
}

export const budgetLawSystem: SimSystem = {
  id: 'm6.budgetLaw',
  phase: Phase.Institutions,
  run(ctx) {
    const { registry: r, world: w } = ctx;
    if (ctx.date.week !== r.balance.economy.fiscal.budgetWeek) return;
    for (const { def, state } of ctx.countries()) {
      if (state.budget.lastBudgetYear >= ctx.date.year) continue;
      state.budget.lastBudgetYear = ctx.date.year;
      const head = executiveHead(w, def);
      const isPlayer = !!head && head.id === w.playerId;
      const gov = governmentIdeology(w, r, def, state);
      const stance = isPlayer ? stanceValue(r, w.player?.budgetStance) : 0;
      const rng = ctx.rng('budget', state.id);
      const clauses = draftBudget(r, state, gov?.economic ?? 0, stance, rng);
      const year = ctx.date.year + 1;
      if (!clauses.length) {
        ctx.emit({ type: 'budget.proposed', countryId: state.id, salience: state.lod === 'A' ? 0.3 : 0.15, data: { year, changes: 0, player: isPlayer } });
        continue;
      }
      if (hasLegislature(state)) {
        const bill = introduceBill(ctx, state, { sponsor: head ?? null, government: true, clauses, title: `Lei Orçamentária Anual ${year}`, urgency: true, area: 'budget' }, rng);
        if (isPlayer) bill.playerInvolved = true;
        state.budget.lastBudgetBillId = bill.id;
        ctx.emit({ type: 'budget.proposed', countryId: state.id, salience: state.lod === 'A' ? 0.45 : 0.25, data: { year, billId: bill.id, changes: clauses.length, player: isPlayer } });
      } else {
        state.policies = applyClauses(r, state.policies, clauses);
        ctx.emit({ type: 'budget.decreed', countryId: state.id, salience: state.lod === 'A' ? 0.4 : 0.2, data: { year, changes: clauses.length, clauses: clauses.map((c) => ({ policyId: c.policyId, delta: round(c.delta, 3) })), player: isPlayer } });
      }
    }
  },
};
