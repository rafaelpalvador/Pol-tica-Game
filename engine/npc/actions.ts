/**
 * Ações de vida/bastidores dos NPCs no Módulo 2. Módulos seguintes acrescentam
 * ações (votar, negociar, campanha...) no mesmo formato.
 */
import { clamp } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import { addCharacter, ageYears, generateCharacter, traitMultiplier, actionTraitMultiplier, getCharacter } from '../social/characters.ts';
import { characterSalience } from '../social/life.ts';
import { createFavor, effectiveWeight, settleFavorCall } from '../social/favors.ts';
import { adjustRelation, getRelation } from '../social/relations.ts';
import type { Character, Favor } from '../state/types.ts';
import type { SystemContext } from '../sim/pipeline.ts';
import { compensatedProduct, type NpcAction, type NpcContext } from './utility.ts';

const roleOf = (ctx: NpcContext, c: Character) => ctx.registry.roles.get(c.role)!;

function sampleOthers(ctx: NpcContext, actor: Character, rng: Rng, n: number, filter?: (c: Character) => boolean): Character[] {
  const pool = ctx.actorsByCountry.get(actor.countryId) ?? [];
  if (pool.length <= 1) return [];
  const out: Character[] = [];
  const seen = new Set<string>([actor.id]);
  for (let tries = 0; tries < n * 4 && out.length < n; tries++) {
    const c = pool[rng.int(0, pool.length - 1)]!;
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    if (!filter || filter(c)) out.push(c);
  }
  return out;
}

const relief = (_ctx: NpcContext, a: Character) => 1 - a.stress / 100;

export const workAction: NpcAction<null> = {
  id: 'work',
  baseWeight: 0.6,
  candidates: () => [null],
  considerations: [{ id: 'energia', score: relief }],
  execute(ctx, a) {
    const role = roleOf(ctx, a);
    a.notoriety = clamp(a.notoriety + 0.1, 0, 100);
    a.stress = clamp(a.stress + 1.5 * traitMultiplier(ctx.registry, a, 'stressMultiplier'), 0, 100);
    a.wealth += role.income * 0.2;
  },
};

export const restAction: NpcAction<null> = {
  id: 'rest',
  baseWeight: 0.8,
  candidates: () => [null],
  considerations: [{ id: 'cansaço', score: (_c, a) => a.stress / 100 }],
  execute(ctx, a) {
    a.stress = clamp(a.stress - ctx.registry.balance.characters.stress.restRelief, 0, 100);
  },
};

export const networkAction: NpcAction<Character> = {
  id: 'network',
  baseWeight: 0.7,
  candidates: (ctx, a, rng) => sampleOthers(ctx, a, rng, 3),
  considerations: [
    { id: 'alvo_relevante', score: (_c, _a, t) => 0.2 + 0.8 * t.notoriety / 100 },
    { id: 'sem_inimizade', score: (_c, a, t) => (getRelation(a, t.id).opinion + 100) / 200 },
    { id: 'energia', score: relief },
  ],
  execute(ctx, a, t) {
    const charm = (a.attributes.charisma + a.attributes.emotionalIntelligence) / 200; // 0–1
    adjustRelation(ctx.registry, a, t.id, { opinion: 3 + 4 * charm, trust: 1 });
    adjustRelation(ctx.registry, t, a.id, { opinion: 2 + 6 * charm, trust: 1 });
    a.notoriety = clamp(a.notoriety + 0.15, 0, 100);
    a.stress = clamp(a.stress + 1, 0, 100);
  },
};

export const doFavorAction: NpcAction<Character> = {
  id: 'do_favor',
  baseWeight: 0.5,
  candidates: (ctx, a, rng) => sampleOthers(ctx, a, rng, 2, (t) =>
    (t.tier > a.tier || t.notoriety > a.notoriety) &&
    !(ctx.favorsByCreditor.get(a.id) ?? []).some((f) => f.debtorId === t.id && f.status === 'open')),
  considerations: [
    { id: 'valor_do_devedor', score: (_c, _a, t) => 0.3 * t.tier / 3 + 0.7 * t.notoriety / 100 },
    { id: 'relação', score: (_c, a, t) => (getRelation(a, t.id).opinion + 100) / 200 },
    { id: 'energia', score: relief },
  ],
  execute(ctx, a, t, rng) {
    const weight = a.tier >= 2 && rng.chance(0.3) ? 'medium' : 'small';
    const f = createFavor(ctx.world, ctx.registry, ctx.turn, {
      creditorId: a.id, debtorId: t.id, weight,
      origin: { type: 'ajuda', description: weight === 'medium' ? 'apoio político' : 'ajuda pessoal' },
      visibility: rng.chance(0.2) ? 'secret' : 'discreet',
    });
    const list = ctx.favorsByCreditor.get(a.id);
    if (list) list.push(f); else ctx.favorsByCreditor.set(a.id, [f]);
    a.stress = clamp(a.stress + 1.5, 0, 100);
  },
};

/** Utilidade de o devedor PAGAR um favor cobrado (vs recusar). */
export function payFavorProbability(ctx: NpcContext, debtor: Character, creditor: Character, favor: Favor): number {
  const rel = getRelation(debtor, creditor.id);
  const value = ctx.registry.balance.favors.weights[favor.weight].value;
  const pay = compensatedProduct([
    0.5 + 0.5 * (rel.opinion + 100) / 200,      // gosta do credor
    0.6 + 0.4 * rel.fear / 100,                // medo de não pagar
    clamp(1 - debtor.reneged * 0.1, 0.3, 1),    // quem já deu calote dá de novo
    0.5 + 0.5 * clamp(creditor.tier - debtor.tier + 1, 0, 2) / 2, // credor poderoso
  ]) * actionTraitMultiplier(ctx.registry, debtor, 'pay_favor');
  const refuse = 0.12 * (1 + value / 5);
  return pay / (pay + refuse);
}

export const callFavorAction: NpcAction<Favor> = {
  id: 'call_favor',
  baseWeight: 0.6,
  candidates: (ctx, a) => (ctx.favorsByCreditor.get(a.id) ?? []).filter((f) => f.status === 'open' && ctx.world.characters[f.debtorId]?.alive),
  considerations: [
    { id: 'urgência', score: (ctx, _a, f) => {
      const base = ctx.registry.balance.favors.weights[f.weight].value;
      return 0.2 + 0.8 * (1 - effectiveWeight(ctx.registry, f, ctx.turn) / base);
    } },
    { id: 'ambição', score: (_c, a) => (a.ambitions.length > 0 ? 0.8 : 0.3) },
  ],
  execute(ctx, a, f, rng) {
    const debtor = getCharacter(ctx.world, f.debtorId)!;
    const paid = rng.chance(payFavorProbability(ctx, debtor, a, f));
    const { value } = settleFavorCall(ctx.world, ctx.registry, f, ctx.turn, paid);
    if (paid) {
      a.notoriety = clamp(a.notoriety + value * 1.2, 0, 100);
      a.popularity = clamp(a.popularity + value * 0.4, 0, 100);
      debtor.stress = clamp(debtor.stress + value, 0, 100);
    }
    const sal = Math.max(characterSalience(ctx.world, ctx.registry, a), characterSalience(ctx.world, ctx.registry, debtor)) * 0.5;
    ctx.emit({ type: paid ? 'favor.paid' : 'favor.refused', countryId: a.countryId, salience: sal, data: { favorId: f.id, creditorId: a.id, debtorId: debtor.id, value } });
  },
};

export const marryAction: NpcAction<null> = {
  id: 'marry',
  baseWeight: (registry) => registry.balance.characters.marriageWeight,
  candidates: (ctx, a) => {
    if (a.spouseId || a.familySummary) return [];
    const age = ageYears(a, ctx.turn, ctx.registry.world.weeksPerYear);
    return age >= 22 && age <= 55 ? [null] : [];
  },
  considerations: [{ id: 'idade', score: (ctx, a) => {
    const age = ageYears(a, ctx.turn, ctx.registry.world.weeksPerYear);
    return clamp(1 - Math.abs(age - 30) / 25, 0.05, 1);
  } }],
  execute(ctx, a, _args, rng) {
    const age = ageYears(a, ctx.turn, ctx.registry.world.weeksPerYear);
    const spouse = generateCharacter(ctx.world, ctx.registry, {
      countryId: a.countryId, role: 'private', turn: ctx.turn, rng,
      sex: rng.chance(0.95) ? (a.sex === 'f' ? 'm' : 'f') : a.sex,
      age: clamp(age + rng.normal(0, 4), 20, 90), originClass: a.originClass, ideologyCenter: a.ideology,
    });
    spouse.spouseId = a.id; a.spouseId = spouse.id;
    addCharacter(ctx.world, spouse);
    adjustRelation(ctx.registry, a, spouse.id, { opinion: 60, trust: 40 });
    adjustRelation(ctx.registry, spouse, a.id, { opinion: 60, trust: 40 });
    ctx.emit({ type: 'character.married', countryId: a.countryId, salience: characterSalience(ctx.world, ctx.registry, a) * 0.4, data: { characterId: a.id, spouseId: spouse.id } });
  },
};

export const M2_ACTIONS: ReadonlyArray<NpcAction<any>> = [workAction, restAction, networkAction, doFavorAction, callFavorAction, marryAction];


/** Cobrança de um favor fora da IA (comando do jogador/agenda): sorteia, liquida e emite o evento. */
export function resolveFavorCall(ctx: SystemContext, f: Favor): { paid: boolean; value: number } {
  const creditor = getCharacter(ctx.world, f.creditorId)!, debtor = getCharacter(ctx.world, f.debtorId)!;
  const npc = Object.assign(Object.create(ctx) as SystemContext, { actorsByCountry: new Map(), favorsByCreditor: new Map() }) as NpcContext;
  const paid = ctx.rng('favor.call', f.id).chance(payFavorProbability(npc, debtor, creditor, f));
  const { value } = settleFavorCall(ctx.world, ctx.registry, f, ctx.turn, paid);
  ctx.emit({ type: paid ? 'favor.paid' : 'favor.refused', countryId: creditor.countryId, salience: 0.5, data: { favorId: f.id, creditorId: creditor.id, debtorId: debtor.id, value } });
  return { paid, value };
}
