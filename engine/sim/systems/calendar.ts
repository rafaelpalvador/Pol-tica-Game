import { Phase, type SimSystem } from '../pipeline.ts';

const SALIENCE_BY_LOD = { A: 0.8, B: 0.5, C: 0.2 } as const;

/**
 * Calendário institucional (fase 8): dispara as eleições/seleções que vencem
 * no turno e agenda a próxima. A resolução da eleição (votos, vencedores)
 * entra no Módulo 4; aqui o evento `election.due` já circula pelo mundo todo.
 */
export const calendarSystem: SimSystem = {
  id: 'core.calendar',
  phase: Phase.Calendar,
  run(ctx) {
    for (const { state } of ctx.countries()) {
      for (const cycle of state.elections) {
        if (cycle.nextTurn !== ctx.turn) continue;
        const bonus = cycle.id === 'executive' || cycle.id === 'selectorate' ? 0.1 : 0;
        ctx.emit({
          type: 'election.due',
          countryId: state.id,
          salience: Math.min(1, SALIENCE_BY_LOD[state.lod] + bonus),
          data: { cycle: cycle.id, system: cycle.system, year: ctx.date.year, month: ctx.date.month },
        });
        cycle.lastTurn = ctx.turn;
        cycle.held += 1;
        cycle.nextTurn = ctx.turn + cycle.intervalWeeks;
      }
    }
  },
};
