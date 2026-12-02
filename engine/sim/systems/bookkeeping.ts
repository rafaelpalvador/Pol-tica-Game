import { Phase, type SimSystem } from '../pipeline.ts';

export const MAX_EVENTS_IN_STATE = 5000;

/** Fase 11: compacta o log e avança o relógio. */
export const bookkeepingSystem: SimSystem = {
  id: 'core.bookkeeping',
  phase: Phase.Bookkeeping,
  run(ctx) {
    const ev = ctx.world.events;
    if (ev.length > MAX_EVENTS_IN_STATE) ev.splice(0, ev.length - MAX_EVENTS_IN_STATE);
    ctx.world.turn += 1;
  },
};
