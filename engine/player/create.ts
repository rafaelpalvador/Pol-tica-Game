/**
 * Criação do personagem do jogador (SPEC §6.4): origem, atributos por pontos,
 * traços escolhidos, ideologia e profissão. Jovens começam como estudantes,
 * em modo Mês (juventude jogável).
 */
import { z } from 'zod';
import { clamp, round } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import { ATTRIBUTE_IDS, AttributeId, IDEOLOGY_AXES } from '../schema/characters.ts';
import { CountryId, SlugId } from '../schema/common.ts';
import { addCharacter, gdpPerCapitaK, generateCharacter } from '../social/characters.ts';
import { adjustRelation } from '../social/relations.ts';
import { ensureSeats } from '../offices/seats.ts';
import type { Character, PlayerState, WorldState } from '../state/types.ts';
import { blocksFor } from './agenda.ts';

const Axis = z.number().min(-1).max(1);

export const PlayerSpec = z.object({
  given: z.string().trim().min(1).max(40),
  family: z.string().trim().min(1).max(40),
  sex: z.enum(['f', 'm']),
  countryId: CountryId,
  age: z.number().int(),
  originClass: z.enum(['poor', 'working', 'middle', 'upper']),
  /** Pontos distribuídos sobre a base. */
  attributes: z.record(AttributeId, z.number().int().min(0)).default({}),
  traits: z.array(SlugId).max(6).default([]),
  ideology: z.object({ economic: Axis, social: Axis, national: Axis }).strict(),
  /** Profissão inicial (adultos). Jovens começam como estudantes. */
  profession: SlugId.optional(),
  /** Pai ou mãe influente (custa pontos): abre portas e cria expectativas. */
  influentialParent: z.boolean().default(false),
}).strict();
export type PlayerSpec = z.infer<typeof PlayerSpec>;
export type PlayerSpecInput = z.input<typeof PlayerSpec>;

/** Profissões que o jogador pode escolher (viveiros civis, exceto estudante). */
export function professionOptions(registry: Registry): string[] {
  return [...registry.roles.values()].filter((r) => r.nursery && r.id !== 'student').map((r) => r.id).sort();
}

export function validatePlayerSpec(registry: Registry, spec: PlayerSpec): string[] {
  const errs: string[] = [];
  const cr = registry.balance.player.creation;
  if (!registry.countryById.has(spec.countryId)) errs.push(`país desconhecido: ${spec.countryId}`);
  if (spec.age < cr.minAge || spec.age > cr.maxAge) errs.push(`idade deve estar entre ${cr.minAge} e ${cr.maxAge}`);
  const budget = cr.pointsByClass[spec.originClass] - (spec.influentialParent ? cr.influentialParentCost : 0);
  const spent = Object.values(spec.attributes).reduce((a, b) => a + (b ?? 0), 0);
  if (spent > budget) errs.push(`pontos de atributo: ${spent} gastos, máximo ${budget}`);
  for (const [k, v] of Object.entries(spec.attributes)) if (cr.attributeBase + (v ?? 0) > cr.attributeMax) errs.push(`${k} acima de ${cr.attributeMax}`);
  if (spec.traits.length > cr.maxChosenTraits) errs.push(`no máximo ${cr.maxChosenTraits} traços`);
  const ids = new Set(spec.traits);
  if (ids.size !== spec.traits.length) errs.push('traço repetido');
  for (const t of spec.traits) {
    const def = registry.traits.get(t);
    if (!def) errs.push(`traço desconhecido: ${t}`);
    else if (def.opposite && ids.has(def.opposite)) errs.push(`traços opostos: ${t}/${def.opposite}`);
  }
  const young = spec.age < cr.youthUntilAge;
  if (!young && !spec.profession) errs.push('adulto precisa escolher uma profissão');
  if (spec.profession && !professionOptions(registry).includes(spec.profession)) errs.push(`profissão inválida: ${spec.profession}`);
  return errs;
}

/** Promove um país para um nível de detalhe maior (SPEC §4.2): mais assentos e elenco. */
export function promoteCountry(world: WorldState, registry: Registry, countryId: string, lod: 'A' | 'B', turn: number): boolean {
  const st = world.countries[countryId]!;
  const rank = { A: 3, B: 2, C: 1 } as const;
  if (rank[st.lod] >= rank[lod]) return false;
  st.lod = lod;
  ensureSeats(world, registry, countryId, turn);
  return true;
}

export function newPlayerState(world: WorldState, registry: Registry, c: Character, turn: number, young: boolean): PlayerState {
  const pb = registry.balance.player;
  const mode = young ? 'month' : 'week';
  const p: PlayerState = {
    characterId: c.id,
    timeMode: mode,
    autoPause: [...pb.time.defaultAutoPause],
    location: { countryId: c.countryId, place: 'base' },
    agenda: { cycleStartTurn: turn, cycleWeeks: pb.time.cycleWeeks[mode], blocksTotal: 0, blocksUsed: 0, delegatedUsed: 0, log: [] },
    chiefOfStaffId: null,
    standingOrders: [],
    nextOrderSeq: 0,
    cards: [],
    nextCardSeq: 0,
    candidacies: [],
    bids: [],
    revealed: {},
    billVotes: {},
    billSanctions: {},
    budgetStance: 'balanced',
  };
  world.player = p;
  world.playerId = c.id;
  p.agenda.blocksTotal = blocksFor(world, registry);
  return p;
}

/** Cria o personagem do jogador e o põe no mundo. Lança erro com a lista de problemas. */
export function createPlayer(world: WorldState, registry: Registry, input: PlayerSpecInput, turn: number, rng: Rng): Character {
  const spec = PlayerSpec.parse(input);
  const errs = validatePlayerSpec(registry, spec);
  if (world.playerId) errs.push('já existe um personagem do jogador');
  if (errs.length) throw new Error(`personagem inválido: ${errs.join('; ')}`);
  const cr = registry.balance.player.creation;
  promoteCountry(world, registry, spec.countryId, 'B', turn);
  const young = spec.age < cr.youthUntilAge;
  const c = generateCharacter(world, registry, {
    countryId: spec.countryId, role: young ? 'student' : spec.profession!, turn, rng, age: spec.age + 0.01,
    sex: spec.sex, given: spec.given, family: spec.family, originClass: spec.originClass, ideologyCenter: spec.ideology,
  });
  for (const a of ATTRIBUTE_IDS) c.attributes[a] = clamp(cr.attributeBase + (spec.attributes[a] ?? 0), 1, 99);
  c.traits = spec.traits.map((id) => ({ id, hidden: (registry.traits.get(id)?.hiddenChance ?? 0) >= 0.5 }));
  for (const ax of IDEOLOGY_AXES) c.ideology[ax] = round(spec.ideology[ax], 3);
  c.ambitions = [];
  c.wealth = round(cr.wealthByClass[spec.originClass] * Math.max(0.2, gdpPerCapitaK(world, spec.countryId) / 12), 1);
  c.notoriety = spec.influentialParent ? 8 : 1;
  c.popularity = 5;
  c.rejection = 1;
  c.intlCredibility = 0;
  c.stress = 10;
  c.health = Math.min(c.health, 100);
  addCharacter(world, c);

  // Pais: dão família (demandas) e, se influentes, contatos.
  const parentAge = spec.age + rng.range(24, 34);
  for (const sex of ['f', 'm'] as const) {
    const influential = spec.influentialParent && sex === (rng.chance(0.5) ? 'f' : 'm');
    const role = parentAge > 72 ? 'retired' : influential ? (spec.originClass === 'upper' ? 'businessperson' : 'union_leader') : 'private';
    const parent = addCharacter(world, generateCharacter(world, registry, {
      countryId: spec.countryId, role, turn, rng, age: parentAge + rng.range(-3, 3), sex,
      ...(sex === 'm' || rng.chance(0.5) ? { family: spec.family } : {}), originClass: spec.originClass, ideologyCenter: spec.ideology,
    }));
    if (influential) parent.notoriety = clamp(parent.notoriety + 20, 0, 100);
    parent.childrenIds.push(c.id);
    c.parentIds.push(parent.id);
    adjustRelation(registry, c, parent.id, { opinion: 50, trust: 50 });
    adjustRelation(registry, parent, c.id, { opinion: 60, trust: 50 });
  }
  const [mom, dad] = c.parentIds.map((id) => world.characters[id]!);
  if (mom && dad && rng.chance(0.8)) { mom.spouseId = dad.id; dad.spouseId = mom.id; }
  newPlayerState(world, registry, c, turn, young);
  return c;
}
