/**
 * Framework de Utility AI (SPEC §25), no estilo "Infinite Axis":
 * cada opção = ação + argumentos; nota = produto das considerações (0–1) com
 * fator de compensação, × peso-base da ação × multiplicador dos traços.
 * Escolha: top-k ponderado (aleatoriedade controlada e determinística).
 */
import type { Rng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import type { SystemContext } from '../sim/pipeline.ts';
import { actionTraitMultiplier } from '../social/characters.ts';
import type { Character, Favor } from '../state/types.ts';

export interface NpcContext extends SystemContext {
  /** Atores (não privados, vivos, adultos) por país, em ordem de criação. */
  readonly actorsByCountry: ReadonlyMap<string, readonly Character[]>;
  /** Favores abertos por credor (montado no início da fase de atores). */
  readonly favorsByCreditor: Map<string, Favor[]>;
}

export interface Consideration<A> {
  readonly id: string;
  /** Deve devolver um valor em [0, 1]. */
  score(ctx: NpcContext, actor: Character, args: A): number;
}

export interface NpcAction<A = unknown> {
  readonly id: string;
  /** Peso-base fixo ou lido do balanceamento em /data. */
  readonly baseWeight: number | ((registry: Registry) => number);
  /** Lista de argumentos possíveis (alvos, favores...). Vazia = ação indisponível. */
  candidates(ctx: NpcContext, actor: Character, rng: Rng): A[];
  readonly considerations: ReadonlyArray<Consideration<A>>;
  execute(ctx: NpcContext, actor: Character, args: A, rng: Rng): void;
}

export interface ScoredOption { action: NpcAction<unknown>; args: unknown; score: number }

/** Produto compensado: evita que muitas considerações derrubem a nota só por serem muitas. */
export function compensatedProduct(scores: readonly number[]): number {
  if (scores.length === 0) return 1;
  const mod = 1 - 1 / scores.length;
  let total = 1;
  for (const raw of scores) {
    const s = Math.min(1, Math.max(0, raw));
    total *= s + (1 - s) * mod * s;
    if (total === 0) return 0;
  }
  return total;
}

export function scoreOptions(ctx: NpcContext, registry: Registry, actor: Character, actions: readonly NpcAction<unknown>[], rng: Rng): ScoredOption[] {
  const out: ScoredOption[] = [];
  for (const action of actions) {
    const base = typeof action.baseWeight === 'number' ? action.baseWeight : action.baseWeight(registry);
    const mult = actionTraitMultiplier(registry, actor, action.id) * base;
    if (mult <= 0) continue;
    const cons = action.considerations;
    const mod = cons.length > 0 ? 1 - 1 / cons.length : 0;
    for (const args of action.candidates(ctx, actor, rng)) {
      // Produto compensado inline (sem alocar arrays no laço quente).
      let total = 1;
      for (let i = 0; i < cons.length && total > 0; i++) {
        const raw = cons[i]!.score(ctx, actor, args);
        const v = raw < 0 ? 0 : raw > 1 ? 1 : raw;
        total *= v + (1 - v) * mod * v;
      }
      const s = total * mult;
      if (s > 0) out.push({ action, args, score: s });
    }
  }
  return out;
}

/**
 * Escolhe entre as `topK` melhores opções, proporcional à nota. A opção "não
 * fazer nada" (idleScore) concorre sempre; devolve null se ela vencer.
 */
export function chooseOption(options: ScoredOption[], idleScore: number, topK: number, rng: Rng): ScoredOption | null {
  const ranked = [...options].sort((a, b) => b.score - a.score);
  const pool: Array<ScoredOption | null> = ranked.slice(0, topK);
  pool.push(null);
  return rng.weighted(pool, (o) => (o ? o.score : idleScore));
}
