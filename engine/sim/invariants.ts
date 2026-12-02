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
  // --- Personagens -----------------------------------------------------
  const hos = new Set<string>();
  for (const [id, c] of Object.entries(world.characters)) {
    const p = `characters.${id}`;
    if (c.id !== id) out.push({ path: p, message: 'id não confere com a chave' });
    if (!world.countries[c.countryId]) out.push({ path: p, message: `país desconhecido: ${c.countryId}` });
    if (!registry.roles.has(c.role)) out.push({ path: p, message: `papel desconhecido: ${c.role}` });
    if (c.birthTurn > world.turn) out.push({ path: p, message: 'nasceu no futuro' });
    if (c.alive !== (c.deathTurn === null)) out.push({ path: p, message: 'alive e deathTurn inconsistentes' });
    for (const [k, v] of Object.entries(c.attributes)) inRange(out, `${p}.attributes.${k}`, v, 0, 100);
    for (const k of ['health', 'stress', 'popularity', 'rejection', 'notoriety'] as const) inRange(out, `${p}.${k}`, c[k], 0, 100);
    if (c.wealth < 0) out.push({ path: `${p}.wealth`, message: 'riqueza negativa' });
    for (const [k, v] of Object.entries(c.ideology)) inRange(out, `${p}.ideology.${k}`, v, -1, 1);
    const ids = new Set<string>();
    for (const t of c.traits) {
      if (!registry.traits.has(t.id)) out.push({ path: p, message: `traço desconhecido: ${t.id}` });
      if (ids.has(t.id)) out.push({ path: p, message: `traço repetido: ${t.id}` });
      ids.add(t.id);
    }
    for (const t of c.traits) {
      const opp = registry.traits.get(t.id)?.opposite;
      if (opp && ids.has(opp)) out.push({ path: p, message: `traços opostos juntos: ${t.id}/${opp}` });
    }
    if (c.relations[c.id]) out.push({ path: p, message: 'relação consigo mesmo' });
    if (Object.keys(c.relations).length > registry.balance.characters.relations.maxPerCharacter) out.push({ path: p, message: 'relações acima do limite' });
    if (c.alive && c.spouseId) {
      const s = world.characters[c.spouseId];
      if (s?.alive && s.spouseId !== c.id) out.push({ path: p, message: 'casamento não é recíproco' });
    }
    if (c.alive && c.role === 'head_of_state') hos.add(c.countryId);
  }
  for (const def of registry.countries) if (!hos.has(def.id)) out.push({ path: `countries.${def.id}`, message: 'sem chefe de Estado vivo' });

  // --- Favores -----------------------------------------------------------
  for (const [id, f] of Object.entries(world.favors)) {
    if (f.creditorId === f.debtorId) out.push({ path: `favors.${id}`, message: 'credor = devedor' });
    if (f.status === 'open') {
      for (const who of [f.creditorId, f.debtorId]) {
        if (!world.characters[who]?.alive) out.push({ path: `favors.${id}`, message: `favor aberto com personagem morto/ausente: ${who}` });
      }
    } else if (f.resolvedTurn === null) out.push({ path: `favors.${id}`, message: 'favor resolvido sem turno de resolução' });
  }

  for (const e of world.events) if (e.turn >= world.turn) out.push({ path: `events.${e.seq}`, message: 'evento no futuro' });
  return out;
}
