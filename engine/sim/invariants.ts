/**
 * Invariantes do mundo (SPEC §30). Rodam nos testes headless e, em modo
 * debug, ao fim de cada turno.
 */
import type { Registry } from '../data/registry.ts';
import type { WorldState } from '../state/types.ts';

export interface Violation { path: string; message: string }

function scanNumbers(value: unknown, path: string, out: Violation[]): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) out.push({ path, message: `número não finito: ${value}` });
    return;
  }
  if (Array.isArray(value)) { value.forEach((v, i) => scanNumbers(v, `${path}[${i}]`, out)); return; }
  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) scanNumbers(v, path ? `${path}.${k}` : k, out);
  }
}

function inRange(out: Violation[], path: string, x: number, lo: number, hi: number): void {
  if (!(x >= lo && x <= hi)) out.push({ path, message: `${x} fora de [${lo}, ${hi}]` });
}

export function checkInvariants(world: WorldState, registry: Registry): Violation[] {
  const out: Violation[] = [];
  scanNumbers(world, '', out);
  const b = registry.balance.provisionalMacro.bounds;

  for (const def of registry.countries) {
    const c = world.countries[def.id];
    if (!c) { out.push({ path: `countries.${def.id}`, message: 'país sumiu do estado' }); continue; }
    const p = `countries.${def.id}`;
    if (!(c.populationM > 0)) out.push({ path: `${p}.populationM`, message: 'população não positiva' });
    if (!(c.economy.gdpRealUsdBn > 0)) out.push({ path: `${p}.economy.gdpRealUsdBn`, message: 'PIB não positivo' });
    inRange(out, `${p}.economy.inflation`, c.economy.inflation, b.inflation[0], b.inflation[1]);
    inRange(out, `${p}.economy.unemployment`, c.economy.unemployment, b.unemployment[0], b.unemployment[1]);
    inRange(out, `${p}.economy.debtToGdp`, c.economy.debtToGdp, b.debtToGdp[0], b.debtToGdp[1]);
    inRange(out, `${p}.economy.policyRate`, c.economy.policyRate, b.policyRate[0], b.policyRate[1]);
    inRange(out, `${p}.economy.growth`, c.economy.growth, b.growth[0], b.growth[1]);
    for (const [k, v] of Object.entries(c.checks)) inRange(out, `${p}.checks.${k}`, v, 0, 1);
    for (const [k, v] of Object.entries(c.normStrength)) inRange(out, `${p}.normStrength.${k}`, v, 0, 1);
    for (const e of c.elections) {
      if (e.nextTurn < world.turn) out.push({ path: `${p}.elections.${e.id}`, message: `eleição atrasada (próxima no turno ${e.nextTurn}, agora ${world.turn})` });
    }
  }
  for (const item of world.lagQueue) {
    if (item.dueTurn < world.turn) out.push({ path: `lagQueue.${item.seq}`, message: `efeito vencido não aplicado (turno ${item.dueTurn})` });
  }
  for (let i = 1; i < world.lagQueue.length; i++) {
    const a = world.lagQueue[i - 1]!, z = world.lagQueue[i]!;
    if (a.dueTurn > z.dueTurn || (a.dueTurn === z.dueTurn && a.seq > z.seq)) out.push({ path: 'lagQueue', message: 'fila fora de ordem' });
  }
  for (const e of world.events) if (e.turn >= world.turn) out.push({ path: `events.${e.seq}`, message: 'evento no futuro' });
  return out;
}
