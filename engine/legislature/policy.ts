/**
 * Políticas e posições (SPEC §13.1). Cada política tem um nível; o "normal"
 * é o padrão do catálogo. A posição ideológica de um conjunto de níveis é a
 * média, por eixo, dos desvios normalizados (−1…+1) ponderados pela direção
 * ideológica de cada política. Um projeto desloca essa posição.
 * Puro: o acaso entra só por `Rng` explícito.
 */
import { clamp, round } from '../core/math.ts';
import { deriveRng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import { IDEOLOGY_AXES, type Ideology } from '../schema/characters.ts';
import type { PolicyDef } from '../schema/legislature.ts';
import type { BillClause, WorldState } from '../state/types.ts';

/** Desvio normalizado do nível em relação ao padrão: −1 (mínimo) … 0 (padrão) … +1 (máximo). */
export function policyNorm(def: PolicyDef, level: number): number {
  if (level >= def.default) return def.max > def.default ? (level - def.default) / (def.max - def.default) : 0;
  return def.default > def.min ? (level - def.default) / (def.default - def.min) : 0;
}

/** Inverso de `policyNorm`, já no passo da política e dentro da faixa. */
export function levelFromNorm(def: PolicyDef, norm: number): number {
  const n = clamp(norm, -1, 1);
  const raw = n >= 0 ? def.default + n * (def.max - def.default) : def.default + n * (def.default - def.min);
  return snap(def, raw);
}

export function snap(def: PolicyDef, level: number): number {
  const steps = Math.round((level - def.min) / def.step);
  return round(clamp(def.min + steps * def.step, def.min, def.max), 4);
}

const axisMass = new WeakMap<Registry, Ideology>();
function mass(registry: Registry): Ideology {
  let m = axisMass.get(registry);
  if (!m) {
    m = { economic: 0, social: 0, national: 0 };
    for (const p of registry.policyList) for (const ax of IDEOLOGY_AXES) m[ax] += Math.abs(p.ideology[ax]);
    axisMass.set(registry, m);
  }
  return m;
}

/** Posição ideológica (−1…+1 por eixo) de um conjunto de níveis. */
export function policyPosition(registry: Registry, levels: Readonly<Record<string, number>>): Ideology {
  const m = mass(registry);
  const k = registry.balance.legislature.policy.positionScale;
  const out: Ideology = { economic: 0, social: 0, national: 0 };
  for (const p of registry.policyList) {
    const n = policyNorm(p, levels[p.id] ?? p.default);
    for (const ax of IDEOLOGY_AXES) out[ax] += p.ideology[ax] * n;
  }
  for (const ax of IDEOLOGY_AXES) out[ax] = clamp(m[ax] > 0 ? (k * out[ax]) / m[ax] : 0, -1, 1);
  return out;
}

/** Níveis depois de aplicar cláusulas (sem mexer no original). */
export function applyClauses(registry: Registry, levels: Readonly<Record<string, number>>, clauses: readonly BillClause[]): Record<string, number> {
  const out = { ...levels };
  for (const c of clauses) {
    const def = registry.policies.get(c.policyId);
    if (!def) continue;
    out[c.policyId] = snap(def, (out[c.policyId] ?? def.default) + c.delta);
  }
  return out;
}

/** Nível "ideal" de uma política para quem tem esta ideologia (norma −1…+1). */
export function idealNorm(registry: Registry, def: PolicyDef, ideo: Ideology): number {
  const l1 = Math.abs(def.ideology.economic) + Math.abs(def.ideology.social) + Math.abs(def.ideology.national);
  if (l1 === 0) return 0;
  const dot = def.ideology.economic * ideo.economic + def.ideology.social * ideo.social + def.ideology.national * ideo.national;
  return clamp((registry.balance.legislature.policy.initialGain * dot) / l1, -1, 1);
}

/** Níveis iniciais: o país começa perto do que o seu eleitorado prefere, com ruído próprio. */
export function initializePolicies(world: WorldState, registry: Registry): void {
  const noise = registry.balance.legislature.policy.initialNoise;
  for (const def of registry.countries) {
    const state = world.countries[def.id]!;
    const rng = deriveRng(world.seed, 'policies.init', def.id);
    for (const p of registry.policyList) {
      state.policies[p.id] = levelFromNorm(p, idealNorm(registry, p, state.electorate) + rng.normal(0, noise));
    }
  }
}
