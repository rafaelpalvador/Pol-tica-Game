import type { WorldState } from '../state/types.ts';
import type { EffectSpec, ScheduledEffect } from './effects.ts';

/** Insere mantendo a fila ordenada por (dueTurn, seq): mesmo turno = ordem de agendamento. */
export function scheduleEffect(world: WorldState, dueTurn: number, effect: EffectSpec, source: string, tag?: string): ScheduledEffect {
  const item: ScheduledEffect = { seq: world.nextEffectSeq++, dueTurn, effect, source };
  if (tag !== undefined) item.tag = tag;
  const q = world.lagQueue;
  let lo = 0, hi = q.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const m = q[mid]!;
    if (m.dueTurn < dueTurn || (m.dueTurn === dueTurn && m.seq < item.seq)) lo = mid + 1; else hi = mid;
  }
  q.splice(lo, 0, item);
  return item;
}

/** Remove e devolve os efeitos com vencimento até `turn` (inclusive), em ordem. */
export function takeDueEffects(world: WorldState, turn: number): ScheduledEffect[] {
  let n = 0;
  while (n < world.lagQueue.length && world.lagQueue[n]!.dueTurn <= turn) n++;
  return world.lagQueue.splice(0, n);
}

/** Cancela todos os efeitos pendentes com o rótulo. Devolve quantos foram cancelados. */
export function cancelByTag(world: WorldState, tag: string): number {
  const before = world.lagQueue.length;
  world.lagQueue = world.lagQueue.filter((e) => e.tag !== tag);
  return before - world.lagQueue.length;
}
