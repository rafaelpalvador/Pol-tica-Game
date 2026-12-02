/**
 * Pops (SPEC §15.1): segmentos classe × setor com renda, ideologia,
 * satisfação e radicalização. A satisfação média ponderada é a aprovação do
 * governo, que alimenta o voto (M4) e a popularidade do chefe do Executivo.
 */
import { clamp, halfLifeFactor, round } from '../core/math.ts';
import type { Registry } from '../data/registry.ts';
import { IDEOLOGY_AXES, type Ideology } from '../schema/characters.ts';
import type { CountryState, PopState, WorldState } from '../state/types.ts';
import { policyNorm } from '../legislature/policy.ts';
import { Phase, type SimSystem } from '../sim/pipeline.ts';
import { governmentIdeology, ideologyAlignment } from './shared.ts';

/** Interpolação pelo log do PIB per capita entre as âncoras pobre e rica. */
export function anchored(registry: Registry, v: { poor: number; rich: number }, gdpPcK: number): number {
  const a = registry.pops.anchors;
  const t = clamp((Math.log(Math.max(0.1, gdpPcK)) - Math.log(a.poorGdpPcK)) / (Math.log(a.richGdpPcK) - Math.log(a.poorGdpPcK)), 0, 1);
  return v.poor + (v.rich - v.poor) * t;
}

export function gdpPerCapitaK(state: CountryState): number {
  return state.economy.gdpRealUsdBn / Math.max(0.0005, state.populationM);
}

/** Participação de cada classe, dada a renda per capita e o Gini. */
export function classShares(registry: Registry, gdpPcK: number, gini: number): Record<string, number> {
  const out: Record<string, number> = {};
  const min = registry.balance.economy.pops.classMinShare;
  let sum = 0;
  for (const c of registry.pops.classes) {
    const v = Math.max(min, anchored(registry, c.share, gdpPcK) + c.giniSensitivity * (gini - 0.35) * 0.5);
    out[c.id] = v; sum += v;
  }
  for (const k of Object.keys(out)) out[k] = out[k]! / sum;
  return out;
}

export function sectorShares(registry: Registry, gdpPcK: number): Record<string, number> {
  const out: Record<string, number> = {};
  let sum = 0;
  for (const s of registry.pops.sectors) { const v = Math.max(0.001, anchored(registry, s.share, gdpPcK)); out[s.id] = v; sum += v; }
  for (const k of Object.keys(out)) out[k] = out[k]! / sum;
  return out;
}

/** Distribuição conjunta classe × setor por ajuste proporcional iterativo (IPF) sobre as afinidades. */
export function jointShares(registry: Registry, cls: Record<string, number>, sec: Record<string, number>): Record<string, number> {
  const C = registry.pops.classes, S = registry.pops.sectors;
  const m: number[][] = C.map((c) => S.map((s) => (s.classAffinity[c.id] ?? 1) * cls[c.id]! * sec[s.id]!));
  for (let it = 0; it < 30; it++) {
    C.forEach((c, i) => { const r = m[i]!.reduce((a, b) => a + b, 0); if (r > 0) m[i] = m[i]!.map((x) => x * cls[c.id]! / r); });
    S.forEach((s, j) => { const col = m.reduce((a, row) => a + row[j]!, 0); if (col > 0) m.forEach((row) => { row[j] = row[j]! * sec[s.id]! / col; }); });
  }
  const out: Record<string, number> = {};
  C.forEach((c, i) => S.forEach((s, j) => { out[`${c.id}.${s.id}`] = m[i]![j]!; }));
  return out;
}

function popIdeology(registry: Registry, state: CountryState, cls: string, sector: string | null): Ideology {
  const c = registry.pops.classes.find((x) => x.id === cls)!;
  const s = sector ? registry.pops.sectors.find((x) => x.id === sector) : undefined;
  const out = {} as Ideology;
  for (const ax of IDEOLOGY_AXES) out[ax] = round(clamp(state.electorate[ax] + c.ideology[ax] + (s?.ideology[ax] ?? 0), -1, 1), 4);
  return out;
}

/** Cria (ou reconstrói) os Pops de um país. Países C: só classes. */
export function buildPops(registry: Registry, state: CountryState, keep?: readonly PopState[]): PopState[] {
  const pc = gdpPerCapitaK(state);
  const cls = classShares(registry, pc, state.economy.gini);
  const prev = new Map((keep ?? []).map((p) => [p.id, p]));
  const out: PopState[] = [];
  if (state.lod === 'C') {
    for (const c of registry.pops.classes) {
      const p = prev.get(c.id);
      out.push({ id: c.id, cls: c.id, sector: null, share: round(cls[c.id]!, 5), income: c.income, ideology: popIdeology(registry, state, c.id, null), satisfaction: p?.satisfaction ?? 0.5, radicalization: p?.radicalization ?? 0 });
    }
    return out;
  }
  const joint = jointShares(registry, cls, sectorShares(registry, pc));
  for (const c of registry.pops.classes) for (const s of registry.pops.sectors) {
    const id = `${c.id}.${s.id}`;
    const share = joint[id]!;
    if (share < 0.002) continue;
    const p = prev.get(id);
    out.push({ id, cls: c.id, sector: s.id, share: round(share, 5), income: c.income, ideology: popIdeology(registry, state, c.id, s.id), satisfaction: p?.satisfaction ?? 0.5, radicalization: p?.radicalization ?? 0 });
  }
  const sum = out.reduce((a, p) => a + p.share, 0);
  for (const p of out) p.share = round(p.share / sum, 5);
  return out;
}

export function initializePops(world: WorldState, registry: Registry): void {
  for (const id of Object.keys(world.countries).sort()) {
    const st = world.countries[id]!;
    st.pops = buildPops(registry, st);
    st.economy.poverty = round(st.pops.filter((p) => p.cls === registry.pops.classes[0]!.id).reduce((a, p) => a + p.share, 0), 4);
  }
}

/** Saldo das políticas vigentes para um Pop (−1…+1). */
export function popPolicyScore(registry: Registry, state: CountryState, pop: PopState): number {
  let s = 0, w = 0;
  for (const [pid, stakes] of Object.entries(registry.pops.policyStakes)) {
    const k = (stakes[pop.cls] ?? 0) + (pop.sector ? stakes[pop.sector] ?? 0 : 0);
    if (!k) continue;
    const def = registry.policies.get(pid);
    if (!def) continue;
    // Pesa mais a mudança desde o início (o eleitor sente o que mudou) que o nível absoluto.
    const cur = policyNorm(def, state.policies[pid] ?? def.default);
    const ref = policyNorm(def, state.budget.reference[pid] ?? state.policies[pid] ?? def.default);
    s += k * (cur - ref + 0.3 * cur);
    w += Math.abs(k);
  }
  return w > 0 ? clamp(s / Math.sqrt(w), -1, 1) : 0;
}

/** Satisfação-alvo de um Pop dada a economia, as políticas e o governo. */
export function popTarget(registry: Registry, state: CountryState, pop: PopState, gov: Ideology | null): number {
  const b = registry.balance.economy.pops;
  const e = state.economy;
  const c = registry.pops.classes.find((x) => x.id === pop.cls)!;
  const sec = pop.sector ? registry.pops.sectors.find((x) => x.id === pop.sector) : undefined;
  const uExp = sec?.unemploymentExposure ?? 1;
  let t = 0.5
    + b.policy * popPolicyScore(registry, state, pop)
    + b.income * (e.growth - e.potentialGrowth + 0.5 * (e.realWageIndex - 1) * 0.1)
    - b.inflation * c.inflationExposure * Math.min(0.12, Math.max(0, e.inflation - e.inflationTarget - 0.01))
    - b.unemployment * uExp * (e.unemployment - e.naturalUnemployment);
  // Alinhamento centrado: metade do caminho entre idênticos e opostos é neutro.
  if (gov) t += b.ideology * (ideologyAlignment(registry, pop.ideology, gov) - 0.5) * 2;
  return clamp(t, 0, 1);
}

export const popSystem: SimSystem = {
  id: 'm6.pops',
  phase: Phase.Society,
  run(ctx) {
    const { registry: r, world: w, turn } = ctx;
    const b = r.balance.economy.pops;
    const k = halfLifeFactor(b.satisfactionHalfLifeWeeks);
    const kr = halfLifeFactor(b.radicalizationHalfLifeWeeks);
    for (const { def, state } of ctx.countries()) {
      // Estrutura de classes acompanha renda e desigualdade (trimestral).
      if (turn % 13 === 0) state.pops = buildPops(r, state, state.pops);
      const gov = governmentIdeology(w, r, def, state);
      let approval = 0;
      for (const p of state.pops) {
        p.satisfaction = round(p.satisfaction + k * (popTarget(r, state, p, gov) - p.satisfaction), 5);
        const radTarget = p.satisfaction < b.radicalizationThreshold ? (b.radicalizationThreshold - p.satisfaction) / b.radicalizationThreshold : 0;
        p.radicalization = round(p.radicalization + kr * (radTarget - p.radicalization), 5);
        approval += p.share * p.satisfaction;
      }
      state.approval = round(approval, 5);
      state.economy.poverty = round(state.pops.filter((p) => p.cls === r.pops.classes[0]!.id).reduce((a, p) => a + p.share, 0), 4);
    }
  },
};
