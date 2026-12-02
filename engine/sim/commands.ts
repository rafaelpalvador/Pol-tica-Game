/**
 * Comandos: a ÚNICA forma de jogador e NPCs alterarem o mundo (SPEC §3.4).
 * Cada módulo acrescenta variantes. Comandos vêm de fora do motor, então são
 * validados por esquema antes de entrar na fila.
 */
import { z } from 'zod';
import { EffectSpec } from './effects.ts';

export const Command = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('debug.scheduleEffect'),
    delayTurns: z.number().int().min(0).max(52 * 100),
    effect: EffectSpec,
    source: z.string().default('debug'),
    tag: z.string().optional(),
  }).strict(),
  z.object({
    type: z.literal('lag.cancelTag'),
    tag: z.string().min(1),
  }).strict(),
]);
export type Command = z.infer<typeof Command>;
export type CommandInput = z.input<typeof Command>;

export function parseCommand(input: unknown): { ok: true; command: Command } | { ok: false; error: string } {
  const r = Command.safeParse(input);
  if (r.success) return { ok: true, command: r.data };
  return { ok: false, error: r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
}
