import { payFavorProbability } from '../../npc/actions.ts';
import type { NpcContext } from '../../npc/utility.ts';
import { getCharacter } from '../../social/characters.ts';
import { createFavor, settleFavorCall, transferFavor } from '../../social/favors.ts';
import { applyModify, validateEffectTarget } from '../effects.ts';
import { cancelByTag } from '../lagQueue.ts';
import { Phase, type SimSystem } from '../pipeline.ts';

/** Fase 0: aplica os comandos pendentes (já validados por esquema). */
export const commandsSystem: SimSystem = {
  id: 'core.commands',
  phase: Phase.Commands,
  run(ctx) {
    const reject = (command: string, reason: string) => ctx.emit({ type: 'command.rejected', salience: 0, data: { command, reason } });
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
        case 'favor.create': {
          const a = getCharacter(ctx.world, cmd.creditorId), b = getCharacter(ctx.world, cmd.debtorId);
          if (!a?.alive || !b?.alive || a.id === b.id) { reject(cmd.type, 'credor/devedor inválidos'); break; }
          const f = createFavor(ctx.world, ctx.registry, ctx.turn, {
            creditorId: a.id, debtorId: b.id, weight: cmd.weight, origin: { type: 'acordo', description: cmd.description },
            visibility: cmd.visibility, transferable: cmd.transferable,
          });
          ctx.emit({ type: 'favor.created', countryId: a.countryId, salience: 0.1, data: { favorId: f.id } });
          break;
        }
        case 'favor.call': {
          const f = ctx.world.favors[cmd.favorId];
          if (!f || f.status !== 'open') { reject(cmd.type, 'favor inexistente ou já resolvido'); break; }
          if (f.creditorId !== cmd.actorId) { reject(cmd.type, 'só o credor pode cobrar'); break; }
          const creditor = getCharacter(ctx.world, f.creditorId)!, debtor = getCharacter(ctx.world, f.debtorId)!;
          const npc = Object.assign(Object.create(ctx), { actorsByCountry: new Map(), favorsByCreditor: new Map() }) as NpcContext;
          const paid = ctx.rng('favor.call', f.id).chance(payFavorProbability(npc, debtor, creditor, f));
          const { value } = settleFavorCall(ctx.world, ctx.registry, f, ctx.turn, paid);
          ctx.emit({ type: paid ? 'favor.paid' : 'favor.refused', countryId: creditor.countryId, salience: 0.5, data: { favorId: f.id, creditorId: creditor.id, debtorId: debtor.id, value } });
          break;
        }
        case 'favor.transfer': {
          const f = ctx.world.favors[cmd.favorId];
          if (!f || f.status !== 'open' || f.creditorId !== cmd.actorId) { reject(cmd.type, 'só o credor pode repassar um favor aberto'); break; }
          try { transferFavor(ctx.world, ctx.registry, f, cmd.toId); } catch (e) { reject(cmd.type, (e as Error).message); break; }
          ctx.emit({ type: 'favor.transferred', salience: 0.2, data: { favorId: f.id, toId: cmd.toId } });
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
