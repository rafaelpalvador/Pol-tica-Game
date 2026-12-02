/**
 * Gabinete (SPEC §14): quando o jogador chefia o governo, recebe a proposta
 * orçamentária para definir a postura e pedidos de reforço dos ministros
 * (atender gasta orçamento e agrada; negar desagrada). Governos de NPC
 * seguem a regra fiscal e a ideologia (budgetLaw.ts).
 */
import { round } from '../core/math.ts';
import type { CardState } from '../state/types.ts';
import { adjustRelation } from '../social/relations.ts';
import { executiveHead } from '../legislature/bills.ts';
import { pushCard } from '../player/cards.ts';
import { Phase, type SimSystem, type SystemContext } from '../sim/pipeline.ts';
import { ministerOf } from './shared.ts';

export const BUDGET_STANCES = ['balanced', 'austere', 'expansionary'] as const;

/** Aplica a resposta a um cartão do gabinete (chamado por resolveCard). */
export function resolveCabinetCard(ctx: SystemContext, card: CardState, option: string): void {
  const w = ctx.world, r = ctx.registry, p = w.player;
  if (!p) return;
  if (card.kind === 'budget_proposal') {
    if ((BUDGET_STANCES as readonly string[]).includes(option)) p.budgetStance = option as (typeof BUDGET_STANCES)[number];
    return;
  }
  if (card.kind !== 'minister_request') return;
  const me = p.characterId ? w.characters[p.characterId] : undefined;
  const state = me ? w.countries[me.countryId] : undefined;
  const minister = card.fromId ? w.characters[card.fromId] : undefined;
  const cb = r.balance.economy.cabinet;
  if (!state) return;
  if (option === 'grant') {
    const fn = String(card.data.functionId);
    state.budget.supplements[fn] = round((state.budget.supplements[fn] ?? 0) + cb.supplement, 6);
    if (minister?.alive) adjustRelation(r, minister, me!.id, { opinion: cb.grantOpinion });
  } else if (minister?.alive) adjustRelation(r, minister, me!.id, { opinion: cb.refuseOpinion });
}

export const cabinetSystem: SimSystem = {
  id: 'm6.cabinet',
  phase: Phase.Society,
  run(ctx) {
    const w = ctx.world, r = ctx.registry, p = w.player;
    if (!p) return;
    const me = w.characters[p.characterId];
    if (!me?.alive) return;
    const def = r.countryById.get(me.countryId);
    if (!def || executiveHead(w, def)?.id !== me.id) return;
    const state = w.countries[me.countryId]!;
    const cb = r.balance.economy.cabinet;
    const fb = r.balance.economy.fiscal;
    const rng = ctx.rng('cabinet', me.id);
    // Proposta orçamentária: algumas semanas antes do envio da LOA.
    if (ctx.date.week === fb.budgetWeek - cb.proposalLeadWeeks && !p.cards.some((c) => c.kind === 'budget_proposal')) {
      pushCard(ctx, p, 'budget_proposal', ministerOf(w, r, me.countryId, 'finance')?.id ?? null, [...BUDGET_STANCES], { year: ctx.date.year + 1 }, cb.proposalLeadWeeks);
    }
    // Pedidos de reforço dos ministros.
    if (!rng.chance(cb.cardsPerYear / r.world.weeksPerYear)) return;
    const fns = r.budget.functions.filter((f) => f.policyId);
    const fn = rng.pick(fns);
    const minister = ministerOf(w, r, me.countryId, fn.ministry);
    if (!minister || minister.id === me.id || p.cards.some((c) => c.kind === 'minister_request')) return;
    const ministry = r.budget.ministries.find((m) => m.id === fn.ministry)!;
    pushCard(ctx, p, 'minister_request', minister.id, ['refuse', 'grant'], { ministry: ministry.name, functionId: fn.id, function: fn.name, amount: round(cb.supplement * 100, 2) });
    void state;
  },
};
