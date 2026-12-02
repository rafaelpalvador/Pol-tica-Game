/**
 * Cartões do jogador (SPEC §7.3): convites, demandas da família, perguntas da
 * imprensa, pedidos de favor e escolhas de carreira. Não ocupam blocos até
 * serem atendidos; ignorar tem consequência. Ordens permanentes respondem
 * sozinhas.
 */
import { clamp, round } from '../core/math.ts';
import type { CardKind } from '../schema/player.ts';
import { ageYears, displayName, setRole } from '../social/characters.ts';
import { createFavor } from '../social/favors.ts';
import { adjustRelation } from '../social/relations.ts';
import { fallbackRole } from '../offices/seats.ts';
import type { CardState, Character, PlayerState } from '../state/types.ts';
import { Phase, type SimSystem, type SystemContext } from '../sim/pipeline.ts';
import { playerCharacter } from './agenda.ts';
import { professionOptions } from './create.ts';
import { openCycle } from './actions.ts';
import { resolveCabinetCard } from '../economy/cabinet.ts';

/** Custo em blocos de cada resposta. */
const OPTION_COST: Record<string, number> = { accept: 1, attend: 1, answer: 1, grant: 1 };

export function optionCost(option: string): number { return OPTION_COST[option] ?? 0; }

const OPTIONS: Record<Exclude<CardKind, 'graduation' | 'bill_vote' | 'bill_sanction' | 'budget_proposal' | 'minister_request'>, string[]> = {
  invitation: ['decline', 'accept'],
  family_demand: ['ignore', 'attend'],
  press_question: ['ignore', 'answer', 'no_comment'],
  favor_request: ['refuse', 'grant'],
};

function family(ctx: SystemContext, me: Character): Character[] {
  return [me.spouseId, ...me.childrenIds, ...me.parentIds]
    .map((id) => (id ? ctx.world.characters[id] : undefined)).filter((c): c is Character => !!c?.alive);
}

/** Aplica a resposta a um cartão. Devolve erro (string) se inválida. */
export function resolveCard(ctx: SystemContext, card: CardState, option: string, auto = false): string | null {
  const p = ctx.world.player!;
  const me = playerCharacter(ctx.world)!;
  const cb = ctx.registry.balance.player.cards;
  if (!card.options.includes(option)) return `opção inválida: ${option}`;
  const cost = optionCost(option);
  if (cost > p.agenda.blocksTotal - p.agenda.blocksUsed) return `faltam blocos (custa ${cost})`;
  const from = card.fromId ? ctx.world.characters[card.fromId] : undefined;
  p.agenda.blocksUsed += cost;
  const reg = ctx.registry;
  switch (`${card.kind}:${option}`) {
    case 'invitation:accept':
      if (from?.alive) { adjustRelation(reg, from, me.id, { opinion: cb.acceptedInvitationOpinion }); adjustRelation(reg, me, from.id, { opinion: cb.acceptedInvitationOpinion / 2 }); }
      me.notoriety = round(clamp(me.notoriety + cb.acceptedInvitationNotoriety, 0, 100), 2);
      break;
    case 'invitation:decline':
      if (from?.alive) adjustRelation(reg, from, me.id, { opinion: -2 });
      break;
    case 'family_demand:attend':
      me.stress = clamp(me.stress - 4, 0, 100);
      for (const f of family(ctx, me)) adjustRelation(reg, f, me.id, { opinion: 6 });
      break;
    case 'family_demand:ignore':
      me.stress = clamp(me.stress + cb.ignoredFamilyStress, 0, 100);
      for (const f of family(ctx, me)) adjustRelation(reg, f, me.id, { opinion: cb.ignoredFamilyOpinion });
      break;
    case 'press_question:answer':
      me.popularity = round(clamp(me.popularity + 1 * (me.attributes.oratory / 60), 0, 100), 2);
      me.notoriety = round(clamp(me.notoriety + 0.5, 0, 100), 2);
      break;
    case 'press_question:no_comment':
      break;
    case 'press_question:ignore':
      me.popularity = round(clamp(me.popularity + cb.ignoredPressPopularity, 0, 100), 2);
      break;
    case 'favor_request:grant':
      if (from?.alive) createFavor(ctx.world, reg, ctx.turn, { creditorId: me.id, debtorId: from.id, weight: 'small', origin: { type: 'pedido', description: String(card.data.request ?? 'pedido atendido') } });
      me.stress = clamp(me.stress + 2, 0, 100);
      break;
    case 'favor_request:refuse':
      if (from?.alive) adjustRelation(reg, from, me.id, { opinion: cb.refusedRequestOpinion });
      break;
    default:
      // Legislativo (M5): a escolha vale na hora da votação/sanção.
      if (card.kind === 'bill_vote') p.billVotes[String(card.data.billId)] = option as 'follow' | 'yes' | 'no' | 'abstain';
      if (card.kind === 'bill_sanction') p.billSanctions[String(card.data.billId)] = option as 'sign' | 'veto' | 'veto_partial';
      if (card.kind === 'budget_proposal' || card.kind === 'minister_request') resolveCabinetCard(ctx, card, option);
      if (card.kind === 'graduation') {
        setRole(ctx.world, reg, me, option, ctx.turn);
        ctx.emit({ type: 'player.graduated', countryId: me.countryId, salience: 0.8, data: { characterId: me.id, role: option } });
        if (p.timeMode === 'month') p.timeMode = 'week';
      }
  }
  p.cards = p.cards.filter((c) => c.id !== card.id);
  ctx.emit({ type: auto ? 'card.auto_resolved' : 'card.resolved', countryId: me.countryId, salience: 0.2, data: { cardId: card.id, kind: card.kind, option } });
  return null;
}

export function pushCard(ctx: SystemContext, p: PlayerState, kind: CardKind, fromId: string | null, options: string[], data: Record<string, string | number>, weeks?: number): void {
  const card: CardState = {
    id: `k${p.nextCardSeq++}`, kind, createdTurn: ctx.turn, expiresTurn: ctx.turn + (weeks ?? ctx.registry.balance.player.cards.expiryWeeks),
    fromId, options, data,
  };
  const me = playerCharacter(ctx.world)!;
  const from = fromId ? ctx.world.characters[fromId] : undefined;
  // Ordens permanentes (SPEC §7.2) respondem na hora, se houver blocos.
  for (const o of p.standingOrders) {
    if (o.cardKind !== kind || !options.includes(o.option)) continue;
    if (o.fromRoles.length && (!from || !o.fromRoles.includes(from.role))) continue;
    if (o.sameCountryOnly && from && from.countryId !== me.countryId) continue;
    p.cards.push(card);
    if (resolveCard(ctx, card, o.option, true) === null) return;
    p.cards = p.cards.filter((c) => c.id !== card.id);
    break;
  }
  p.cards.push(card);
  ctx.emit({ type: 'card.created', countryId: me.countryId, salience: 0.5, data: { cardId: card.id, kind, fromId, ...data } });
}

const REQUESTS = ['uma carta de recomendação', 'uma palavra com um secretário', 'apoio a um projeto local', 'presença num evento do setor', 'uma indicação para um cargo técnico'];

/** Fase 6: gera, expira e (via ordens permanentes) resolve cartões. */
export const playerCardsSystem: SimSystem = {
  id: 'm3.playerCards',
  phase: Phase.Society,
  run(ctx) {
    const p = ctx.world.player;
    const me = playerCharacter(ctx.world);
    if (!p || !me?.alive) return;
    const cb = ctx.registry.balance.player.cards;
    const W = ctx.registry.world.weeksPerYear;
    // Vencidos: resposta padrão (a primeira opção).
    for (const card of [...p.cards]) {
      if (card.expiresTurn > ctx.turn) continue;
      resolveCard(ctx, card, card.options[0]!, true); // a resposta padrão nunca custa blocos
      ctx.emit({ type: 'card.expired', countryId: me.countryId, salience: 0.2, data: { cardId: card.id, kind: card.kind } });
    }
    const rng = ctx.rng('cards', me.id);
    const age = ageYears(me, ctx.turn, W);
    // Formatura: escolha de profissão.
    if (me.role === 'student' && age >= ctx.registry.balance.player.creation.youthUntilAge && !p.cards.some((c) => c.kind === 'graduation')) {
      const opts = professionOptions(ctx.registry);
      const best = fallbackRole(ctx.registry, me);
      pushCard(ctx, p, 'graduation', null, [opts.includes(best) ? best : opts[0]!, ...opts.filter((o) => o !== best)], {}, 8);
    }
    if (p.cards.length >= cb.maxOpen) return;
    const here: Character[] = [];
    for (const c of Object.values(ctx.world.characters)) {
      if (c.alive && c.countryId === me.countryId && c.id !== me.id && c.role !== 'private' && c.role !== 'retired' && c.role !== 'student') here.push(c);
    }
    const scale = 0.5 + me.notoriety / 80 + me.tier * 0.25;
    for (const kind of ['invitation', 'family_demand', 'press_question', 'favor_request'] as const) {
      const chance = (cb.weeklyChance[kind] ?? 0) * (kind === 'family_demand' ? 1 : scale);
      if (!rng.chance(clamp(chance, 0, 0.9))) continue;
      if (kind === 'family_demand') {
        const fam = family(ctx, me);
        if (!fam.length) continue;
        const who = rng.pick(fam);
        pushCard(ctx, p, kind, who.id, OPTIONS[kind], { about: displayName(who) });
      } else if (kind === 'press_question') {
        if (me.notoriety < 20 && me.tier === 0) continue;
        const journalists = here.filter((c) => c.role === 'journalist');
        pushCard(ctx, p, kind, journalists.length ? rng.pick(journalists).id : null, OPTIONS[kind], { topic: rng.pick(['sua trajetória', 'uma polêmica da semana', 'a economia', 'seus planos', 'um aliado seu']) });
      } else {
        const known = here.filter((c) => me.relations[c.id]);
        const pool = kind === 'favor_request' && known.length ? known : here;
        if (!pool.length) continue;
        const who = rng.pick(pool);
        pushCard(ctx, p, kind, who.id, OPTIONS[kind], kind === 'favor_request' ? { request: rng.pick(REQUESTS) } : { event: rng.pick(['jantar', 'seminário', 'inauguração', 'culto', 'churrasco', 'congresso']) });
      }
    }
  },
};

/** Fase 11: fecha o ciclo de decisão e abre o próximo. */
export const playerCycleSystem: SimSystem = {
  id: 'm3.playerCycle',
  phase: Phase.Bookkeeping,
  run(ctx) {
    const p = ctx.world.player;
    if (!p) return;
    const next = ctx.turn + 1;
    if (next >= p.agenda.cycleStartTurn + p.agenda.cycleWeeks) openCycle(ctx, next);
  },
};
