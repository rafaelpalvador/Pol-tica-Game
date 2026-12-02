/**
 * Grupos de Interesse (SPEC §15.2): influência (regime + Pops representados),
 * lealdade ao governo (políticas, economia, ideologia), demanda principal,
 * linhas vermelhas e crises com efeitos agendados na fila de atraso.
 */
import { clamp, halfLifeFactor, round } from '../core/math.ts';
import type { Registry } from '../data/registry.ts';
import type { InterestGroupDef } from '../schema/economy.ts';
import type { CountryState, GroupState, WorldState } from '../state/types.ts';
import { policyNorm } from '../legislature/policy.ts';
import { executiveHead } from '../legislature/bills.ts';
import { Phase, type SimSystem } from '../sim/pipeline.ts';
import { governmentIdeology, ideologyAlignment } from './shared.ts';

function family(registry: Registry, state: CountryState): 'democracy' | 'hybrid' | 'autocracy' {
  return (registry.regimes.get(state.regime)?.family ?? 'hybrid') as 'democracy' | 'hybrid' | 'autocracy';
}

/** Influência-alvo: base do regime + peso dos Pops que o grupo representa. */
export function groupInfluenceTarget(registry: Registry, state: CountryState, g: InterestGroupDef): number {
  let v = g.influence[family(registry, state)];
  for (const p of state.pops) {
    v += p.share * ((g.pops[p.cls] ?? 0) + (p.sector ? g.pops[p.sector] ?? 0 : 0));
  }
  return clamp(v, 0, 100);
}

/** Saldo das políticas vigentes para o grupo (−1…+1), pelas apostas do catálogo. */
export function groupPolicyScore(registry: Registry, state: CountryState, groupId: string): number {
  let s = 0, w = 0;
  for (const def of registry.policies.values()) {
    const k = def.sectors[groupId];
    if (!k) continue;
    s += k * policyNorm(def, state.policies[def.id] ?? def.default);
    w += Math.abs(k);
  }
  return w > 0 ? clamp(s / Math.sqrt(w), -1, 1) : 0;
}

/** Desempenho macro do ponto de vista do grupo (−1…+1). */
export function groupMacroScore(state: CountryState, g: InterestGroupDef): number {
  const e = state.economy;
  const dev = {
    inflation: Math.tanh((e.inflation - e.inflationTarget) * 10),
    growth: Math.tanh((e.growth - e.potentialGrowth) * 25),
    unemployment: Math.tanh((e.unemployment - e.naturalUnemployment) * 15),
    debt: Math.tanh((e.debtToGdp - e.referenceDebtToGdp) * 2),
    riskPremium: Math.tanh((e.riskPremium - e.baseRiskPremium) * 25),
  };
  let s = 0;
  for (const k of Object.keys(dev) as Array<keyof typeof dev>) s += g.macro[k] * dev[k];
  return clamp(s, -1, 1);
}

/** Linha vermelha cruzada (a primeira), se houver. */
export function crossedRedLine(registry: Registry, state: CountryState, g: InterestGroupDef): string | null {
  for (const r of g.redLines) {
    const def = registry.policies.get(r.policyId);
    const lvl = state.policies[r.policyId] ?? def?.default ?? 0;
    if ((r.op === 'above' && lvl > r.value) || (r.op === 'below' && lvl < r.value)) return r.name;
  }
  return null;
}

/** Política que o grupo mais quer mover (e para onde), se a distância for relevante. */
export function groupDemand(registry: Registry, state: CountryState, groupId: string): GroupState['demand'] {
  const gap = registry.balance.economy.groups.demandGap;
  let best: GroupState['demand'] = null, bestV = gap;
  for (const def of registry.policies.values()) {
    const k = def.sectors[groupId];
    if (!k) continue;
    const dir = k > 0 ? 1 : -1;
    const n = policyNorm(def, state.policies[def.id] ?? def.default);
    const v = Math.abs(k) * (1 - dir * n) / 2;
    if (v > bestV + 1e-9) { bestV = v; best = { policyId: def.id, direction: dir }; }
  }
  return best;
}

export function groupLoyaltyTarget(world: WorldState, registry: Registry, state: CountryState, g: InterestGroupDef, gov: ReturnType<typeof governmentIdeology>): number {
  const b = registry.balance.economy.groups;
  let t = b.policy * groupPolicyScore(registry, state, g.id) + b.macro * groupMacroScore(state, g);
  if (gov) t += b.ideology * ideologyAlignment(registry, g.ideology, gov);
  if (crossedRedLine(registry, state, g)) t -= b.redLinePenalty;
  void world;
  return clamp(t, -100, 100);
}

export function initializeGroups(world: WorldState, registry: Registry): void {
  for (const id of Object.keys(world.countries).sort()) {
    const state = world.countries[id]!;
    const def = registry.countries.find((c) => c.id === id)!;
    const gov = governmentIdeology(world, registry, def, state);
    state.groups = {};
    for (const g of registry.groups) {
      state.groups[g.id] = {
        influence: round(groupInfluenceTarget(registry, state, g), 3),
        // Ninguém começa a partida em crise: lealdade inicial acima do gatilho e carência de meio ciclo.
        loyalty: round(Math.max(registry.balance.economy.groups.crisisLoyalty + 15, 0.5 * groupLoyaltyTarget(world, registry, state, g, gov)), 3),
        demand: groupDemand(registry, state, g.id),
        redLine: crossedRedLine(registry, state, g),
        cooldownUntil: Math.round(registry.balance.economy.groups.crisisCooldownWeeks / 2),
        lastCrisisTurn: null,
      };
    }
  }
}

/** Confiança empresarial (−1…+1): lealdade do mercado e da indústria ponderada pela influência. */
export function businessConfidence(state: CountryState): number {
  let s = 0, w = 0;
  for (const id of ['finance', 'industry', 'agro']) {
    const g = state.groups[id];
    if (!g) continue;
    s += g.loyalty / 100 * g.influence; w += g.influence;
  }
  return w > 0 ? clamp(s / w, -1, 1) : 0;
}

export const groupSystem: SimSystem = {
  id: 'm6.groups',
  phase: Phase.Society,
  run(ctx) {
    const { registry: r, world: w, turn } = ctx;
    const b = r.balance.economy.groups;
    const kL = halfLifeFactor(b.loyaltyHalfLifeWeeks);
    const kI = halfLifeFactor(b.influenceHalfLifeWeeks);
    for (const { def, state } of ctx.countries()) {
      const gov = governmentIdeology(w, r, def, state);
      for (const g of r.groups) {
        const gs = state.groups[g.id];
        if (!gs) continue;
        gs.influence = round(gs.influence + kI * (groupInfluenceTarget(r, state, g) - gs.influence), 4);
        gs.loyalty = round(gs.loyalty + kL * (groupLoyaltyTarget(w, r, state, g, gov) - gs.loyalty), 4);
        if (turn % 4 === 0) gs.demand = groupDemand(r, state, g.id);
        const red = crossedRedLine(r, state, g);
        if (red && red !== gs.redLine) {
          ctx.emit({ type: 'group.red_line', countryId: state.id, salience: 0.6, data: { group: g.id, name: g.name, line: red } });
        }
        gs.redLine = red;
        if (gs.influence > b.crisisInfluence && gs.loyalty < b.crisisLoyalty && turn >= gs.cooldownUntil) {
          gs.cooldownUntil = turn + b.crisisCooldownWeeks;
          gs.lastCrisisTurn = turn;
          for (const ef of g.crisis.effects) {
            ctx.schedule(Math.max(1, ef.delayWeeks), { kind: 'modify', scope: 'country', id: state.id, path: ef.path, op: ef.op, value: ef.value }, `group:${g.id}`, `crisis:${state.id}:${g.id}`);
          }
          const head = executiveHead(w, def);
          if (head) head.popularity = round(clamp(head.popularity + g.crisis.popularity, 0, 100), 2);
          ctx.emit({ type: 'group.crisis', countryId: state.id, salience: 0.7, data: { group: g.id, name: g.name, crisis: g.crisis.type, label: g.crisis.name, influence: round(gs.influence, 1), loyalty: round(gs.loyalty, 1) } });
        }
      }
    }
  },
};
