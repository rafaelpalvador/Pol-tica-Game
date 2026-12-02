/**
 * Comandos: a ÚNICA forma de jogador e NPCs alterarem o mundo (SPEC §3.4).
 * Cada módulo acrescenta variantes. Comandos vêm de fora do motor, então são
 * validados por esquema antes de entrar na fila.
 */
import { z } from 'zod';
import { FavorWeight } from '../schema/characters.ts';
import { EffectSpec } from './effects.ts';
import { CardKind, TimeMode } from '../schema/player.ts';
import { PlayerSpec } from '../player/create.ts';
import { AgendaInput } from '../player/agenda.ts';

export const Command = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('debug.scheduleEffect'),
    delayTurns: z.number().int().min(0).max(52 * 100),
    effect: EffectSpec,
    source: z.string().default('debug'),
    tag: z.string().optional(),
  }).strict(),
  z.object({
    type: z.literal('favor.create'),
    creditorId: z.string(),
    debtorId: z.string(),
    weight: FavorWeight,
    description: z.string().default('acordo'),
    visibility: z.enum(['public', 'discreet', 'secret']).default('discreet'),
    transferable: z.boolean().default(true),
  }).strict(),
  z.object({
    type: z.literal('favor.call'),
    favorId: z.string(),
    /** Quem cobra; precisa ser o credor. */
    actorId: z.string(),
  }).strict(),
  z.object({
    type: z.literal('favor.transfer'),
    favorId: z.string(),
    actorId: z.string(),
    toId: z.string(),
  }).strict(),
  z.object({
    type: z.literal('lag.cancelTag'),
    tag: z.string().min(1),
  }).strict(),
  // --- M3: jogador -------------------------------------------------------
  z.object({ type: z.literal('player.create'), spec: PlayerSpec }).strict(),
  AgendaInput.extend({ type: z.literal('agenda.do') }).strict(),
  z.object({ type: z.literal('card.resolve'), cardId: z.string(), option: z.string() }).strict(),
  z.object({
    type: z.literal('order.add'),
    cardKind: CardKind,
    option: z.string(),
    fromRoles: z.array(z.string()).default([]),
    sameCountryOnly: z.boolean().default(false),
  }).strict(),
  z.object({ type: z.literal('order.remove'), orderId: z.string() }).strict(),
  z.object({ type: z.literal('time.setMode'), mode: TimeMode }).strict(),
  z.object({ type: z.literal('time.setAutoPause'), categories: z.array(z.string()) }).strict(),
]);
export type Command = z.infer<typeof Command>;
export type CommandInput = z.input<typeof Command>;

export function parseCommand(input: unknown): { ok: true; command: Command } | { ok: false; error: string } {
  const r = Command.safeParse(input);
  if (r.success) return { ok: true, command: r.data };
  return { ok: false, error: r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
}
