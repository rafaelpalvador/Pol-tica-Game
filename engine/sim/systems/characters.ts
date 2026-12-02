/**
 * Sistemas do Módulo 2: decisões de NPCs, ciclo de vida, viveiros de talento,
 * espírito do tempo (a sucessão nos cargos é do M3: engine/offices), manutenção do Livro de Favores e
 * cemitério (compactação de mortos).
 */
import { clamp, halfLifeFactor } from '../../core/math.ts';
import { M2_ACTIONS } from '../../npc/actions.ts';
import { chooseOption, scoreOptions, type NpcContext } from '../../npc/utility.ts';
import {
  actionTraitMultiplier, addCharacter, ageYears, gdpPerCapitaK, generateCharacter, setRole, traitMultiplier,
} from '../../social/characters.ts';
import { isExpired } from '../../social/favors.ts';
import { seatTargets } from '../../offices/seats.ts';
import { characterSalience, killCharacter, toGraveyard } from '../../social/life.ts';
import { decayRelations } from '../../social/relations.ts';
import type { Character, Favor } from '../../state/types.ts';
import { Phase, type SimSystem, type SystemContext } from '../pipeline.ts';

function isActor(ctx: SystemContext, c: Character): boolean {
  if (!c.alive) return false;
  const kind = ctx.registry.roles.get(c.role)?.kind;
  return kind !== 'private' && c.role !== 'retired';
}

/* --------------------------------------------------------------- */
/* Fase 2 — decisões dos NPCs                                       */
/* --------------------------------------------------------------- */
export const npcDecisionSystem: SimSystem = {
  id: 'm2.npcDecisions',
  phase: Phase.Actors,
  run(ctx) {
    const cb = ctx.registry.balance.characters;
    const actorsByCountry = new Map<string, Character[]>();
    for (const c of Object.values(ctx.world.characters)) {
      if (!isActor(ctx, c)) continue;
      const l = actorsByCountry.get(c.countryId);
      if (l) l.push(c); else actorsByCountry.set(c.countryId, [c]);
    }
    const favorsByCreditor = new Map<string, Favor[]>();
    for (const f of Object.values(ctx.world.favors)) {
      if (f.status !== 'open') continue;
      const l = favorsByCreditor.get(f.creditorId);
      if (l) l.push(f); else favorsByCreditor.set(f.creditorId, [f]);
    }
    const npc: NpcContext = Object.assign(Object.create(ctx) as SystemContext, { actorsByCountry, favorsByCreditor });
    for (const [countryId, list] of actorsByCountry) {
      const rng = ctx.rng('npc', countryId);
      for (const actor of list) {
        if (!actor.alive || actor.nextDecisionTurn > ctx.turn) continue;
        if (actor.id === ctx.world.playerId) continue; // o jogador decide por comandos
        const lod = ctx.world.countries[actor.countryId]?.lod ?? 'C';
        actor.nextDecisionTurn = ctx.turn + cb.decisionIntervalByLod[lod];
        const options = scoreOptions(npc, ctx.registry, actor, M2_ACTIONS, rng);
        const choice = chooseOption(options, cb.idleScore, cb.topK, rng);
        if (choice) choice.action.execute(npc, actor, choice.args, rng);
      }
    }
  },
};

/* --------------------------------------------------------------- */
/* Fase 7 — vida: saúde, estresse, doença, morte, aposentadoria...   */
/* --------------------------------------------------------------- */
export const lifeSystem: SimSystem = {
  id: 'm2.life',
  phase: Phase.Risk,
  run(ctx) {
    const cb = ctx.registry.balance.characters;
    const W = ctx.registry.world.weeksPerYear;
    const kRecover = halfLifeFactor(cb.health.recoveryHalfLifeWeeks);
    const kStress = halfLifeFactor(cb.stress.decayHalfLifeWeeks);
    const kNot = halfLifeFactor(52);
    const wealthDecay = cb.wealthDecayAnnual / W;
    const newborns: Character[] = [];
    // Um fluxo aleatório por país e turno (determinístico; muito mais barato que um por personagem).
    const rngs = new Map<string, ReturnType<typeof ctx.rng>>();
    const gdppc = new Map<string, number>();
    for (const { state } of ctx.countries()) {
      rngs.set(state.id, ctx.rng('life', state.id));
      gdppc.set(state.id, gdpPerCapitaK(ctx.world, state.id));
    }
    const sal = (c: Character) => characterSalience(ctx.world, ctx.registry, c);

    for (const c of Object.values(ctx.world.characters)) {
      if (!c.alive) continue;
      const rng = rngs.get(c.countryId)!;
      const role = ctx.registry.roles.get(c.role)!;
      const age = ageYears(c, ctx.turn, W);
      const countryGdppc = gdppc.get(c.countryId)!;

      // Estresse: tende ao nível do papel (ajustado pelos traços).
      const stressTarget = role.stress * traitMultiplier(ctx.registry, c, 'stressMultiplier');
      c.stress = clamp(c.stress + kStress * (stressTarget - c.stress), 0, 100);
      if (c.stress > cb.stress.breakdownThreshold) {
        c.health = clamp(c.health - 5, 0, 100);
        c.stress = clamp(c.stress - 30, 0, 100);
        ctx.emit({ type: 'character.breakdown', countryId: c.countryId, salience: sal(c) * 0.6, data: { characterId: c.id } });
      }

      // Saúde: teto cai com a idade; recuperação até o teto; estresse crônico machuca.
      const cap = 100 - Math.max(0, age - cb.health.agingStartAge) * cb.health.agingPerYear * (1 + Math.max(0, age - cb.health.agingStartAge) / 40);
      c.health += kRecover * (clamp(cap, 5, 100) - c.health);
      if (c.stress > cb.health.stressDamageThreshold) c.health -= cb.health.stressDamagePerWeek * (c.stress - cb.health.stressDamageThreshold) / 10;
      const illnessAnnual = cb.health.illnessAnnualChanceAt60 * Math.exp(0.06 * (age - 60));
      if (rng.chance(clamp(illnessAnnual, 0, 0.9) / W)) {
        const sev = rng.range(cb.health.illnessSeverity[0], cb.health.illnessSeverity[1]);
        c.health -= sev;
        if (sev > 25) ctx.emit({ type: 'character.ill', countryId: c.countryId, salience: sal(c) * 0.7, data: { characterId: c.id, severity: Math.round(sev) } });
      }
      c.health = clamp(c.health, 0, 100);

      // Mortalidade (Gompertz), agravada por saúde ruim e país pobre.
      let q = cb.mortality.gompertzA * Math.exp(cb.mortality.gompertzB * age);
      if (c.health < 40) q *= 1 + (cb.mortality.lowHealthMultiplier - 1) * (40 - c.health) / 40;
      if (countryGdppc < cb.mortality.lowIncomeGdpPerCapitaK) q *= cb.mortality.lowIncomeMultiplier;
      if (c.health <= 0 || rng.chance(q < 0.05 ? q / W : 1 - Math.pow(1 - clamp(q, 0, 1), 1 / W))) {
        killCharacter(ctx.world, c, ctx.turn, c.health < 40 ? 'doença' : 'causas naturais');
        ctx.emit({ type: 'character.died', countryId: c.countryId, salience: sal(c), data: { characterId: c.id, role: c.role, age: Math.floor(age), cause: c.deathCause } });
        continue;
      }

      // Aposentadoria (chance anual crescente com a idade; traços pesam).
      if (role.kind !== 'private' && c.role !== 'retired' && c.role !== 'student' && age >= cb.retirement.minAge && c.id !== ctx.world.playerId) {
        const annual = (cb.retirement.baseAnnualChance + cb.retirement.perYearOver * (age - cb.retirement.minAge) + (c.health < 50 ? 0.1 : 0))
          * actionTraitMultiplier(ctx.registry, c, 'retire');
        if (rng.chance(clamp(annual, 0, 1) / W)) {
          const from = c.role;
          setRole(ctx.world, ctx.registry, c, 'retired', ctx.turn);
          ctx.emit({ type: 'character.retired', countryId: c.countryId, salience: sal(c) * 0.6, data: { characterId: c.id, from, age: Math.floor(age) } });
        }
      }

      // Estudante que passa da idade vira profissional de um viveiro.
      if (c.role === 'student' && age >= 25 && c.id !== ctx.world.playerId) {
        const weights = cb.nursery.roleWeights;
        const options = Object.keys(weights).filter((r) => r !== 'student').sort();
        setRole(ctx.world, ctx.registry, c, rng.weighted(options, (r) => weights[r] ?? 0), ctx.turn);
      }

      // Maioridade: filhos de notáveis podem entrar no viveiro (dinastias).
      if (c.role === 'private' && c.parentIds.length > 0 && Math.floor(age) === cb.comingOfAge.age && Math.floor(age - 1 / W) < cb.comingOfAge.age) {
        const notableParent = c.parentIds.some((pid) => (ctx.world.characters[pid]?.tier ?? 0) >= 1);
        if (notableParent && rng.chance(cb.comingOfAge.talentChanceIfNotableParent)) {
          setRole(ctx.world, ctx.registry, c, 'student', ctx.turn);
          ctx.emit({ type: 'character.came_of_age', countryId: c.countryId, salience: 0.1, data: { characterId: c.id, parents: c.parentIds } });
        }
      }

      // Nascimentos em famílias completas (casal jovem).
      const fert = cb.fertility;
      if (c.sex === 'f' && c.spouseId && age >= fert.minAge && age <= fert.maxAge && c.childrenIds.length < fert.maxChildren && rng.chance(fert.annualChanceMarried / W)) {
        const partner = ctx.world.characters[c.spouseId];
        if (partner?.alive) {
          const anchor = partner.tier >= c.tier ? partner : c;
          const baby = generateCharacter(ctx.world, ctx.registry, {
            countryId: c.countryId, role: 'private', turn: ctx.turn, rng, age: 0,
            family: anchor.family, familyFirst: anchor.familyFirst, originClass: anchor.originClass, ideologyCenter: anchor.ideology,
          });
          baby.parentIds = [c.id, partner.id];
          c.childrenIds.push(baby.id); partner.childrenIds.push(baby.id);
          newborns.push(baby);
        }
      }

      // Renda, consumo e notoriedade voltando ao nível do papel.
      c.wealth = Math.max(0, c.wealth * (1 - wealthDecay) + role.income * countryGdppc / W);
      c.notoriety = clamp(c.notoriety + kNot * (role.notoriety - c.notoriety), 0, 100);

      // Relações decaem a cada 4 semanas (escalonado pelo id para espalhar o custo).
      if ((ctx.turn + Number(c.id.slice(1))) % 4 === 0) decayRelations(ctx.world, ctx.registry, c, 4);
    }
    for (const b of newborns) {
      addCharacter(ctx.world, b);
      ctx.emit({ type: 'character.born', countryId: b.countryId, salience: 0.05, data: { characterId: b.id, parents: b.parentIds } });
    }
  },
};

/* --------------------------------------------------------------- */
/* Fase 6 — espírito do tempo e viveiros de talentos                */
/* --------------------------------------------------------------- */
export const zeitgeistSystem: SimSystem = {
  id: 'm2.zeitgeist',
  phase: Phase.Society,
  run(ctx) {
    const z = ctx.registry.balance.characters.zeitgeist;
    const k = halfLifeFactor(z.halfLifeWeeks);
    for (const { state } of ctx.countries()) {
      const e = state.economy;
      const inflationShock = clamp((e.inflation - z.inflationThreshold) / 0.3, 0, 1);
      const jobsShock = clamp((e.unemployment - z.unemploymentThreshold) / 0.1, 0, 1);
      // Inflação alta gera geração "ortodoxa" (economia à direita); desemprego, estatista e nacionalista.
      const target = { economic: 0.45 * inflationShock - 0.35 * jobsShock, social: 0, national: 0.35 * jobsShock };
      state.zeitgeist.economic += k * (target.economic - state.zeitgeist.economic);
      state.zeitgeist.social += k * (target.social - state.zeitgeist.social);
      state.zeitgeist.national += k * (target.national - state.zeitgeist.national);
    }
  },
};

function countryTargets(ctx: SystemContext, countryId: string): Record<string, number> {
  return seatTargets(ctx.registry, ctx.registry.countryById.get(countryId)!, ctx.world.countries[countryId]!.lod);
}

export const nurserySystem: SimSystem = {
  id: 'm2.nursery',
  phase: Phase.Society,
  run(ctx) {
    const cb = ctx.registry.balance.characters;
    const k = halfLifeFactor(cb.nursery.refillHalfLifeWeeks);
    const active = new Map<string, number>();
    for (const c of Object.values(ctx.world.characters)) if (isActor(ctx, c)) active.set(c.countryId, (active.get(c.countryId) ?? 0) + 1);
    const weights = cb.nursery.roleWeights;
    const roles = Object.keys(weights).sort();
    for (const { def, state } of ctx.countries()) {
      const target = Object.values(countryTargets(ctx, def.id)).reduce((a, b) => a + b, 0);
      const deficit = target - (active.get(def.id) ?? 0);
      if (deficit <= 0) continue;
      const rng = ctx.rng('nursery', def.id);
      const expected = deficit * k;
      const n = Math.floor(expected) + (rng.chance(expected - Math.floor(expected)) ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const role = rng.weighted(roles, (r) => weights[r] ?? 0);
        const [lo, hi] = role === 'student' ? [18, 24] : [Math.max(22, cb.nursery.spawnAgeRange[0]), cb.nursery.spawnAgeRange[1]];
        const c = addCharacter(ctx.world, generateCharacter(ctx.world, ctx.registry, {
          countryId: def.id, role, turn: ctx.turn, rng, age: rng.range(lo, hi + 0.99), ideologyCenter: state.zeitgeist,
        }));
        if (!cb.familyGenerationLods.includes(state.lod)) c.familySummary = { married: false, children: 0 };
        ctx.emit({ type: 'character.emerged', countryId: def.id, salience: 0.05, data: { characterId: c.id, role } });
      }
    }
  },
};

/* --------------------------------------------------------------- */
/* Fase 6 — Livro de Favores: expiração e poda                      */
/* --------------------------------------------------------------- */
export const favorMaintenanceSystem: SimSystem = {
  id: 'm2.favors',
  phase: Phase.Society,
  run(ctx) {
    const prune = ctx.registry.balance.characters.favorPruneAfterWeeks;
    for (const [id, f] of Object.entries(ctx.world.favors)) {
      if (isExpired(ctx.registry, f, ctx.turn)) { f.status = 'expired'; f.resolvedTurn = ctx.turn; }
      if (f.status !== 'open' && f.resolvedTurn !== null && ctx.turn - f.resolvedTurn > prune) delete ctx.world.favors[id];
    }
  },
};

/* --------------------------------------------------------------- */
/* Fase 11 — cemitério: mortos saem do estado ativo após um tempo    */
/* --------------------------------------------------------------- */
export const graveyardSystem: SimSystem = {
  id: 'm2.graveyard',
  phase: Phase.Bookkeeping,
  run(ctx) {
    const after = ctx.registry.balance.characters.graveyardAfterWeeks;
    for (const [id, c] of Object.entries(ctx.world.characters)) {
      if (c.alive || c.deathTurn === null || ctx.turn - c.deathTurn < after) continue;
      if (c.tier >= 1 || c.castKey) ctx.world.graveyard.push(toGraveyard(c));
      delete ctx.world.characters[id];
    }
  },
};
