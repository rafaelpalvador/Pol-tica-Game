/**
 * Geração estruturada de partidos e regiões para países sem dados escritos à
 * mão (SPEC §4.2): determinística pela semente de conteúdo + id do país.
 */
import { deriveRng } from '../core/rng.ts';
import { clamp, round } from '../core/math.ts';
import type { CountryDef } from '../schema/country.ts';
import type { RegimeDef } from '../schema/regime.ts';
import type { ElectionBalance, LeaderSelection, ResolvedParty, ResolvedRegion } from '../schema/parties.ts';

function slug(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'p';
}
function initials(name: string): string {
  return name.split(/\s+/).filter((w) => w.length > 2 || /^[A-Z]/.test(w)).map((w) => w[0]!.toUpperCase()).join('').slice(0, 6) || name.slice(0, 3).toUpperCase();
}

export function defaultLeaderSelection(regime: RegimeDef): LeaderSelection {
  if (regime.id === 'one_party_state') return 'politburo';
  if (regime.family === 'autocracy' || regime.family === 'hybrid') return 'leadership';
  return regime.headOfGovernment && 'sameAsHeadOfState' in regime.headOfGovernment && !regime.headOfGovernment.sameAsHeadOfState ? 'members' : 'convention';
}

export function generateParties(def: CountryDef, regime: RegimeDef, b: ElectionBalance, contentSeed: string): ResolvedParty[] {
  const pb = b.parties;
  if (pb.noParties.includes(regime.id)) return [];
  const rng = deriveRng(contentSeed, 'parties', def.id);
  let range = pb.countBySystem[def.executiveElectoral] ?? pb.countBySystem[def.legislature.lower.electoral] ?? pb.countByFamily[regime.family] ?? [3, 5];
  if (regime.id === 'one_party_state') range = [1, 1];
  const n = rng.int(range[0], range[1]);
  const templates = [...pb.templates];
  for (let i = templates.length - 1; i > 0; i--) { const j = rng.int(0, i); [templates[i], templates[j]] = [templates[j]!, templates[i]!]; }
  if (regime.id === 'one_party_state') templates.unshift({ economic: -0.4, social: 0.4, national: 0.7, names: ['Partido Comunista', 'Partido Revolucionário Popular', 'Frente Patriótica Unida'] });
  const used = new Set<string>();
  const usedShort = new Set<string>();
  const out: ResolvedParty[] = [];
  // Pesos de votação: decrescentes, com um partido dominante nas autocracias competitivas.
  const dominant = regime.family !== 'democracy' && regime.electoralCompetitiveness < 0.6;
  const raw = Array.from({ length: n }, (_, i) => rng.range(0.6, 1.4) / (i + 1));
  let sum = raw.reduce((a, x) => a + x, 0);
  const shares = raw.map((x) => x / sum);
  if (dominant && n > 1) {
    const rest = shares.slice(1).reduce((a, x) => a + x, 0);
    shares[0] = pb.dominantShare;
    for (let i = 1; i < n; i++) shares[i] = (shares[i]! / rest) * (1 - pb.dominantShare);
  }
  sum = 1;
  for (let i = 0; i < n; i++) {
    const t = templates[i % templates.length]!;
    let name = rng.pick(t.names);
    for (let k = 0; used.has(name) && k < 5; k++) name = `${rng.pick(t.names)}${k ? ' ' + (k + 1) : ''}`;
    if (used.has(name)) name = `${name} (${i + 1})`;
    used.add(name);
    const localId = slug(name);
    let short = initials(name);
    for (let k = 2; usedShort.has(short); k++) short = `${initials(name)}${k}`;
    usedShort.add(short);
    out.push({
      id: `${def.id}.${localId}`, localId, countryId: def.id, name, short,
      ideology: {
        economic: round(clamp(t.economic + rng.range(-0.15, 0.15), -1, 1), 2),
        social: round(clamp(t.social + rng.range(-0.15, 0.15), -1, 1), 2),
        national: round(clamp(t.national + rng.range(-0.15, 0.15), -1, 1), 2),
      },
      share: round(shares[i]!, 3), factions: [], isolated: false, generated: true,
    });
  }
  return out;
}

export function generateRegions(def: CountryDef, b: ElectionBalance, contentSeed: string): ResolvedRegion[] {
  const rng = deriveRng(contentSeed, 'regions', def.id);
  const n = def.lod === 'C' ? 3 : rng.int(4, 5);
  const names = [b.parties.regionNames[0]!, ...b.parties.regionNames.slice(1)].slice(0, Math.max(n, 1));
  const w = names.map((_, i) => (i === 0 ? rng.range(0.15, 0.3) : rng.range(0.5, 1.5)));
  const capital = w[0]!; const rest = w.slice(1).reduce((a, x) => a + x, 0);
  return names.map((name, i) => ({
    id: slug(name), name,
    populationShare: round(i === 0 ? capital : (w[i]! / rest) * (1 - capital), 4),
    lean: round(i === 0 ? rng.range(-0.15, 0.05) : rng.range(-0.2, 0.2), 3),
    electors: null,
  }));
}
