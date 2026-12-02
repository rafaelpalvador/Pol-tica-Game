import { applyModify, validateEffectTarget } from '../effects.ts';
import { takeDueEffects } from '../lagQueue.ts';
import { Phase, type SimSystem } from '../pipeline.ts';

/** Fase 1: aplica os efeitos agendados que vencem neste turno (SPEC §16.2). */
export const lagQueueSystem: SimSystem = {
  id: 'core.lagQueue',
  phase: Phase.LagQueue,
  run(ctx) {
    for (const item of takeDueEffects(ctx.world, ctx.turn)) {
      const err = validateEffectTarget(ctx.world, item.effect);
      if (err) {
        ctx.emit({ type: 'effect.skipped', salience: 0, data: { source: item.source, reason: err } });
        continue;
      }
      if (item.effect.kind === 'modify') {
        const [before, after] = applyModify(ctx.world, item.effect);
        ctx.emit({
          type: 'effect.applied', countryId: item.effect.id, salience: 0.05,
          data: { source: item.source, path: item.effect.path, before, after },
        });
      } else {
        ctx.emit({ ...item.effect.event, data: { ...(item.effect.event.data ?? {}), source: item.source } });
      }
    }
  },
};
