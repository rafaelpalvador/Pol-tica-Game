import { applyModify, validateEffectTarget } from '../effects.ts';
import { cancelByTag } from '../lagQueue.ts';
import { Phase, type SimSystem } from '../pipeline.ts';

/** Fase 0: aplica os comandos pendentes (já validados por esquema). */
export const commandsSystem: SimSystem = {
  id: 'core.commands',
  phase: Phase.Commands,
  run(ctx) {
    const cmds = ctx.world.pendingCommands;
    ctx.world.pendingCommands = [];
    for (const cmd of cmds) {
      switch (cmd.type) {
        case 'debug.scheduleEffect': {
          const err = validateEffectTarget(ctx.world, cmd.effect);
          if (err) { ctx.emit({ type: 'command.rejected', salience: 0, data: { command: cmd.type, reason: err } }); break; }
          if (cmd.delayTurns === 0) {
            if (cmd.effect.kind === 'modify') applyModify(ctx.world, cmd.effect);
            else ctx.emit({ ...cmd.effect.event, data: cmd.effect.event.data ?? {} });
          } else {
            ctx.schedule(cmd.delayTurns, cmd.effect, cmd.source, cmd.tag);
          }
          break;
        }
        case 'lag.cancelTag': {
          const n = cancelByTag(ctx.world, cmd.tag);
          ctx.emit({ type: 'lag.cancelled', salience: 0, data: { tag: cmd.tag, count: n } });
          break;
        }
      }
    }
  },
};
