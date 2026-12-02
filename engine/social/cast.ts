/**
 * Elenco inicial do mundo (SPEC §27): todo país nasce com sua classe política
 * e seus viveiros de talento. Pacotes de elenco (pessoas reais ou inspiradas)
 * substituem os gerados para os papéis que trazem; traços ocultos são sempre
 * sorteados pela semente da PARTIDA.
 */
import { dateToTurn } from '../core/time.ts';
import { deriveRng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import type { CastEntry } from '../schema/characters.ts';
import type { WorldState } from '../state/types.ts';
import { addCharacter, ageYears, familySummaryFor, generateCharacter, generateFamily } from './characters.ts';

export interface CastOptions {
  /** Pacote de /data/cast a usar (nenhum = tudo procedural). */
  castPack?: string;
  /** 'inspired' (padrão) usa nomes alterados; 'real' usa nomes reais quando o pacote tiver. */
  nameMode?: 'inspired' | 'real';
}

export function populateInitialCast(world: WorldState, registry: Registry, options: CastOptions = {}): void {
  const cb = registry.balance.characters;
  const pack: readonly CastEntry[] = options.castPack ? registry.castPacks.get(options.castPack) ?? [] : [];
  if (options.castPack && !registry.castPacks.has(options.castPack)) throw new Error(`pacote de elenco desconhecido: ${options.castPack}`);
  const turn = world.turn;
  const W = registry.world.weeksPerYear;

  for (const def of registry.countries) {
    const state = world.countries[def.id]!;
    const rng = deriveRng(world.seed, 'cast', def.id);
    const counts: Record<string, number> = { ...cb.castByLod[state.lod] };
    // Regime sem chefe de governo separado: o chefe de Estado acumula.
    if (!def.headOfGovernment) counts.head_of_government = 0;
    const fullFamily = cb.familyGenerationLods.includes(state.lod);

    const heads: Array<{ id: string; role: string }> = [];
    for (const entry of pack.filter((e) => e.countryId === def.id)) {
      if ((counts[entry.role] ?? 0) > 0) counts[entry.role]! -= 1;
      const names = options.nameMode === 'real' && entry.names.real ? entry.names.real : entry.names.inspired;
      const month = rng.int(1, 12);
      const c = generateCharacter(world, registry, {
        countryId: def.id, role: entry.role, turn, rng, sex: entry.sex,
        age: Math.max(0, (turn - dateToTurn(registry.world.start, entry.birthYear, month, W)) / W),
        given: names.given, family: names.family,
        ...(entry.ideology ? { ideologyCenter: entry.ideology } : {}),
      });
      if (entry.ideology) c.ideology = { ...entry.ideology };
      // Traços públicos são fatos notórios; os demais (inclusive ocultos) já vieram sorteados pela semente da partida.
      for (const t of entry.publicTraits ?? []) {
        const opp = registry.traits.get(t)?.opposite;
        c.traits = c.traits.filter((x) => x.id !== t && x.id !== opp);
        c.traits.unshift({ id: t, hidden: false });
      }
      c.castKey = entry.key;
      addCharacter(world, c);
      heads.push({ id: c.id, role: c.role });
    }

    for (const [roleId, n] of Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))) {
      for (let i = 0; i < n; i++) {
        const c = addCharacter(world, generateCharacter(world, registry, { countryId: def.id, role: roleId, turn, rng }));
        heads.push({ id: c.id, role: roleId });
      }
    }

    for (const h of heads) {
      const c = world.characters[h.id]!;
      if (fullFamily || cb.familyGenerationRoles.includes(h.role)) generateFamily(world, registry, c, turn, rng);
      else c.familySummary = familySummaryFor(registry, ageYears(c, turn, W), rng);
    }
  }
}
