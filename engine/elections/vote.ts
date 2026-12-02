/**
 * Modelo de voto do eleitor (SPEC §12.3). Até o M6 (Pops), o eleitorado de
 * cada país é dividido em segmentos região × renda; cada segmento escolhe
 * por softmax de utilidades:
 *   u = −a1·distância ideológica + marca do partido + embalo de campanha
 *       + a2·economia·incumbência + a3·imagem − a4·rejeição + a6·máquina regional
 * Puro: recebe estado e devolve números; o acaso (ruído eleitoral) entra por
 * um `Rng` opcional.
 */
import { clamp } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import type { ElectionBalance } from '../schema/parties.ts';
import type { Character, CountryState, PartyState, WorldState } from '../state/types.ts';
import type { Ideology } from '../schema/characters.ts';

export interface Segment { regionId: string; cls: 'low' | 'middle' | 'high'; weight: number; ideology: Ideology }

export function segmentsOf(registry: Registry, state: CountryState): Segment[] {
  const vb = registry.balance.elections.vote;
  const out: Segment[] = [];
  for (const r of registry.regionsByCountry.get(state.id) ?? []) {
    for (const cls of ['low', 'middle', 'high'] as const) {
      const lean = r.lean * vb.leanScale;
      out.push({
        regionId: r.id, cls, weight: r.populationShare * vb.classShares[cls],
        ideology: {
          economic: clamp(state.electorate.economic + lean + vb.classEconomicShift[cls], -1, 1),
          social: clamp(state.electorate.social + lean * 0.8, -1, 1),
          national: clamp(state.electorate.national + lean * 0.6, -1, 1),
        },
      });
    }
  }
  return out;
}

export function ideologyDistance(b: ElectionBalance, a: Ideology, c: Ideology): number {
  const w = b.vote.axisWeights;
  return (Math.abs(a.economic - c.economic) * w.economic + Math.abs(a.social - c.social) * w.social + Math.abs(a.national - c.national) * w.national)
    / (w.economic + w.social + w.national);
}

/** Desempenho econômico percebido (positivo = bom para quem governa). */
export function economicMood(state: CountryState): number {
  const e = state.economy;
  // Aprovação do governo (satisfação média dos Pops, M6) soma-se ao desempenho macro.
  return (e.growth - e.potentialGrowth) - 1.2 * (e.unemployment - e.naturalUnemployment) - 0.5 * Math.max(0, e.inflation - e.inflationTarget - 0.02)
    + 0.08 * ((state.approval ?? 0.5) - 0.5);
}

export interface PartyVoteOptions {
  /** Ruído da eleição (partido × região). Sem rng = expectativa (pesquisas sem erro). */
  rng?: Rng;
  momentum?: Record<string, number>;
  /** Partidos impedidos de concorrer (filtro de candidaturas, cassação). */
  excluded?: ReadonlySet<string>;
  /** Vantagem estrutural do governo em autocracias (0 em democracias plenas). */
  tilt?: number;
}

function leaderOf(world: WorldState, p: PartyState): Character | undefined {
  return p.leaderId ? world.characters[p.leaderId] : undefined;
}

/** Utilidade base de cada partido (sem o termo ideológico, que depende do segmento). */
export function partyBase(world: WorldState, registry: Registry, state: CountryState, opts: PartyVoteOptions = {}): Map<string, number> {
  const vb = registry.balance.elections.vote;
  const mood = economicMood(state);
  const gov = new Set(state.government.partyIds);
  const out = new Map<string, number>();
  for (const id of state.partyIds) {
    const p = world.parties[id]!;
    if (opts.excluded?.has(id)) continue;
    const l = leaderOf(world, p);
    let u = p.brand + (opts.momentum?.[id] ?? 0);
    if (gov.has(id)) u += vb.economyWeight * mood + (opts.tilt ?? 0);
    // Imagem do líder centrada num político típico (popularidade 45, rejeição 15).
    if (l) u += vb.imageWeight * (l.popularity - 45) - vb.rejectionWeight * (l.rejection - 15);
    out.set(id, u);
  }
  return out;
}

function softmax(us: number[], t: number): number[] {
  const m = Math.max(...us);
  const ex = us.map((u) => Math.exp((u - m) / t));
  const s = ex.reduce((a, b) => a + b, 0);
  return ex.map((x) => x / s);
}

export interface RegionVotes { regionId: string; weight: number; shares: Record<string, number> }

/** Votação dos partidos por região (frações; pesos = população da região). */
export function partyVotesByRegion(world: WorldState, registry: Registry, state: CountryState, opts: PartyVoteOptions = {}): RegionVotes[] {
  const b = registry.balance.elections;
  const base = partyBase(world, registry, state, opts);
  const ids = [...base.keys()];
  if (!ids.length) return [];
  const regionNoise = new Map<string, number>();
  const nationalNoise = new Map<string, number>();
  if (opts.rng) for (const id of ids) nationalNoise.set(id, opts.rng.normal(0, b.vote.electionNoise));
  const out = new Map<string, RegionVotes>();
  for (const seg of segmentsOf(registry, state)) {
    const us = ids.map((id) => {
      const p = world.parties[id]!;
      let u = base.get(id)! - b.vote.ideologyWeight * ideologyDistance(b, seg.ideology, p.ideology) + (nationalNoise.get(id) ?? 0);
      if (opts.rng) {
        const k = `${seg.regionId}|${id}`;
        if (!regionNoise.has(k)) regionNoise.set(k, opts.rng.normal(0, b.vote.electionNoise * 0.6));
        u += regionNoise.get(k)!;
      }
      return u;
    });
    const sh = softmax(us, b.vote.temperature);
    let rv = out.get(seg.regionId);
    if (!rv) { rv = { regionId: seg.regionId, weight: 0, shares: Object.fromEntries(ids.map((id) => [id, 0])) }; out.set(seg.regionId, rv); }
    rv.weight += seg.weight;
    ids.forEach((id, i) => { rv!.shares[id]! += sh[i]! * seg.weight; });
  }
  for (const rv of out.values()) for (const id of ids) rv.shares[id]! /= rv.weight;
  return [...out.values()];
}

export function nationalShares(regions: readonly RegionVotes[]): Record<string, number> {
  const out: Record<string, number> = {};
  const tw = regions.reduce((a, r) => a + r.weight, 0) || 1;
  for (const r of regions) for (const [k, v] of Object.entries(r.shares)) out[k] = (out[k] ?? 0) + (v * r.weight) / tw;
  return out;
}

/* ------------------------------------------------------------------ */
/* Candidatos ao Executivo                                              */
/* ------------------------------------------------------------------ */

export interface Contender { characterId: string; partyId: string }

/** Apelo pessoal do candidato (pontos de utilidade ≈ −1…+1). */
export function personalAppeal(c: Character): number {
  return clamp(((c.popularity - 50) * 0.5 + (c.attributes.charisma - 50) * 0.3 + (c.notoriety - 30) * 0.2 - c.rejection * 0.4) / 100, -0.6, 0.6);
}

/**
 * Votos em candidatos: o eleitor do partido do candidato tende a segui-lo
 * (lealdade cresce com o apelo pessoal); o eleitor de partido sem candidato,
 * ou que desgarra, escolhe entre os candidatos por proximidade e apelo. O
 * apoio formal (aliança) leva parte dos votos do partido aliado.
 */
export function candidateVotesByRegion(world: WorldState, registry: Registry, partyRegions: readonly RegionVotes[], contenders: readonly Contender[], alliances: Readonly<Record<string, string>>): RegionVotes[] {
  const b = registry.balance.elections;
  const byParty = new Map(contenders.map((c) => [c.partyId, c]));
  const people = contenders.map((c) => world.characters[c.characterId]!);
  const state = world.countries[world.characters[contenders[0]!.characterId]!.countryId]!;
  const segs = segmentsOf(registry, state);
  return partyRegions.map((rv) => {
    const shares: Record<string, number> = Object.fromEntries(contenders.map((c) => [c.characterId, 0]));
    const segsHere = segs.filter((s) => s.regionId === rv.regionId);
    const sw = segsHere.reduce((a, s) => a + s.weight, 0) || 1;
    for (const seg of segsHere) {
      const f = seg.weight / sw;
      const us = contenders.map((c, i) => {
        const p = people[i]!;
        const ideo = { economic: (p.ideology.economic + world.parties[c.partyId]!.ideology.economic) / 2, social: (p.ideology.social + world.parties[c.partyId]!.ideology.social) / 2, national: (p.ideology.national + world.parties[c.partyId]!.ideology.national) / 2 };
        return -b.vote.ideologyWeight * ideologyDistance(b, seg.ideology, ideo) + personalAppeal(p);
      });
      const floatShare = softmax(us, b.vote.temperature);
      for (const [pid, s] of Object.entries(rv.shares)) {
        const mass = s * f;
        const own = byParty.get(pid);
        let floating = mass;
        if (own) {
          const loyal = clamp(0.88 + 0.1 * personalAppeal(world.characters[own.characterId]!), 0.6, 0.97);
          shares[own.characterId]! += mass * loyal;
          floating = mass * (1 - loyal);
        } else if (alliances[pid] && byParty.has(alliances[pid]!)) {
          const ally = byParty.get(alliances[pid]!)!;
          shares[ally.characterId]! += mass * b.campaign.allianceTransfer;
          floating = mass * (1 - b.campaign.allianceTransfer);
        }
        contenders.forEach((c, i) => { shares[c.characterId]! += floating * floatShare[i]!; });
      }
    }
    const t = Object.values(shares).reduce((a, x) => a + x, 0) || 1;
    for (const k of Object.keys(shares)) shares[k]! /= t;
    return { regionId: rv.regionId, weight: rv.weight, shares };
  });
}

/** Comparecimento (fração): sobe com competitividade e disputa apertada. */
export function turnout(registry: Registry, state: CountryState, topMargin: number): number {
  const t = registry.balance.elections.turnout;
  const comp = registry.regimes.get(state.regime)?.electoralCompetitiveness ?? 0.5;
  return clamp(t.base + t.competitiveWeight * (comp - 0.5) + t.closeRaceBonus * (1 - Math.min(1, topMargin * 5)), t.min, t.max);
}
