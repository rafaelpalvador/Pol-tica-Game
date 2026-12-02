import { resolveFavorCall } from '../../npc/actions.ts';
import { createPlayer } from '../../player/create.ts';
import { executeAgenda } from '../../player/actions.ts';
import { resolveCard } from '../../player/cards.ts';
import { getCharacter } from '../../social/characters.ts';
import { createFavor, transferFavor } from '../../social/favors.ts';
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
          resolveFavorCall(ctx, f);
          break;
        }
        case 'favor.transfer': {
          const f = ctx.world.favors[cmd.favorId];
          if (!f || f.status !== 'open' || f.creditorId !== cmd.actorId) { reject(cmd.type, 'só o credor pode repassar um favor aberto'); break; }
          try { transferFavor(ctx.world, ctx.registry, f, cmd.toId); } catch (e) { reject(cmd.type, (e as Error).message); break; }
          ctx.emit({ type: 'favor.transferred', salience: 0.2, data: { favorId: f.id, toId: cmd.toId } });
          break;
        }
        case 'player.create': {
          try {
            const c = createPlayer(ctx.world, ctx.registry, cmd.spec, ctx.turn, ctx.rng('player.create'));
            ctx.emit({ type: 'player.created', countryId: c.countryId, salience: 1, data: { characterId: c.id } });
          } catch (e) { reject(cmd.type, (e as Error).message); }
          break;
        }
        case 'agenda.do': {
          const { type: _t, ...input } = cmd;
          const err = executeAgenda(ctx, input);
          if (err) reject(cmd.type, `${input.actionId}: ${err}`);
          break;
        }
        case 'card.resolve': {
          const card = ctx.world.player?.cards.find((c) => c.id === cmd.cardId);
          if (!card) { reject(cmd.type, 'cartão inexistente'); break; }
          const err = resolveCard(ctx, card, cmd.option);
          if (err) reject(cmd.type, err);
          break;
        }
        case 'order.add': {
          const p = ctx.world.player;
          if (!p) { reject(cmd.type, 'sem jogador'); break; }
          p.standingOrders.push({ id: `o${p.nextOrderSeq++}`, cardKind: cmd.cardKind, option: cmd.option, fromRoles: cmd.fromRoles, sameCountryOnly: cmd.sameCountryOnly });
          break;
        }
        case 'order.remove': {
          const p = ctx.world.player;
          if (!p || !p.standingOrders.some((o) => o.id === cmd.orderId)) { reject(cmd.type, 'ordem inexistente'); break; }
          p.standingOrders = p.standingOrders.filter((o) => o.id !== cmd.orderId);
          break;
        }
        case 'time.setMode': {
          if (!ctx.world.player) { reject(cmd.type, 'sem jogador'); break; }
          ctx.world.player.timeMode = cmd.mode;
          break;
        }
        case 'time.setAutoPause': {
          const p = ctx.world.player;
          if (!p) { reject(cmd.type, 'sem jogador'); break; }
          const known = ctx.registry.balance.player.time.autoPause;
          const bad = cmd.categories.filter((c) => !known[c]);
          if (bad.length) { reject(cmd.type, `categorias desconhecidas: ${bad.join(', ')}`); break; }
          p.autoPause = [...cmd.categories];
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
