/**
 * Efeitos agendados (fila de atraso, SPEC §16.2). São DADOS serializáveis,
 * nunca funções: o save guarda a fila inteira e o replay é determinístico.
 */
import { z } from 'zod';
import { CountryId } from '../schema/common.ts';
import type { CountryState, WorldState } from '../state/types.ts';

export const EffectSpec = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('modify'),
    scope: z.literal('country'),
    id: CountryId,
    /** Caminho numérico dentro do estado do país, ex.: "economy.inflation", "checks.pressFreedom". */
    path: z.string().regex(/^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/),
    op: z.enum(['add', 'mul', 'set']),
    value: z.number().finite(),
  }).strict(),
  z.object({
    kind: z.literal('event'),
    event: z.object({
      type: z.string().min(1),
      countryId: CountryId.optional(),
      salience: z.number().min(0).max(1),
      data: z.record(z.unknown()).default({}),
    }).strict(),
  }).strict(),
]);
export type EffectSpec = z.infer<typeof EffectSpec>;

export interface ScheduledEffect {
  seq: number;
  dueTurn: number;
  effect: EffectSpec;
  /** Origem legível (ex.: "política:subsidio_combustivel"). */
  source: string;
  /** Rótulo para cancelamento em grupo (ex.: revogar a política cancela os efeitos pendentes). */
  tag?: string;
}

/** Raízes do estado de país que efeitos podem alterar. */
const MODIFIABLE_ROOTS = new Set(['economy', 'checks', 'normStrength', 'populationM', 'popGrowth']);

function resolveNumericSlot(country: CountryState, path: string): { obj: Record<string, unknown>; key: string } | string {
  const parts = path.split('.');
  if (!MODIFIABLE_ROOTS.has(parts[0]!)) return `raiz não modificável: ${parts[0]}`;
  let obj: Record<string, unknown> = country as unknown as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) {
    const next = obj[parts[i]!];
    if (next === null || typeof next !== 'object' || Array.isArray(next)) return `caminho inválido: ${path}`;
    obj = next as Record<string, unknown>;
  }
  const key = parts[parts.length - 1]!;
  if (typeof obj[key] !== 'number') return `não é um número: ${path}`;
  return { obj, key };
}

/** Verifica se o efeito pode ser aplicado agora (ids e caminhos existem). */
export function validateEffectTarget(world: WorldState, effect: EffectSpec): string | null {
  if (effect.kind !== 'modify') {
    if (effect.event.countryId && !world.countries[effect.event.countryId]) return `país desconhecido: ${effect.event.countryId}`;
    return null;
  }
  const c = world.countries[effect.id];
  if (!c) return `país desconhecido: ${effect.id}`;
  const slot = resolveNumericSlot(c, effect.path);
  return typeof slot === 'string' ? slot : null;
}

/** Aplica um efeito `modify`. Devolve [antes, depois]. */
export function applyModify(world: WorldState, effect: Extract<EffectSpec, { kind: 'modify' }>): [number, number] {
  const c = world.countries[effect.id];
  if (!c) throw new Error(`país desconhecido: ${effect.id}`);
  const slot = resolveNumericSlot(c, effect.path);
  if (typeof slot === 'string') throw new Error(slot);
  const before = slot.obj[slot.key] as number;
  const after = effect.op === 'add' ? before + effect.value : effect.op === 'mul' ? before * effect.value : effect.value;
  slot.obj[slot.key] = after;
  return [before, after];
}
