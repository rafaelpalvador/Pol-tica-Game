/**
 * Personagens (SPEC §6): geração procedural, consultas e ciclo de vida básico.
 * Toda criação usa um Rng passado de fora (derivado da semente da partida).
 */
import { clamp, round } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import type { Registry } from '../data/registry.ts';
import { ATTRIBUTE_IDS, IDEOLOGY_AXES, type Attributes, type Ideology, type RoleDef } from '../schema/characters.ts';
import type { Character, CharacterTrait, WorldState } from '../state/types.ts';

export function weeksPerYear(registry: Registry): number {
  return registry.world.weeksPerYear;
}

export function ageYears(c: Pick<Character, 'birthTurn'>, turn: number, weeks = 52): number {
  return (turn - c.birthTurn) / weeks;
}

export function displayName(c: Pick<Character, 'given' | 'family' | 'familyFirst'>): string {
  return c.familyFirst ? `${c.family} ${c.given}` : `${c.given} ${c.family}`;
}

export function hasTrait(c: Character, id: string): boolean {
  return c.traits.some((t) => t.id === id);
}

export function visibleTraits(c: Character): string[] {
  return c.traits.filter((t) => !t.hidden).map((t) => t.id);
}

/** Produto dos multiplicadores de um campo numérico dos traços (ex.: grudgeMultiplier). */
export function traitMultiplier(registry: Registry, c: Character, field: 'noiseMultiplier' | 'grudgeMultiplier' | 'stressMultiplier'): number {
  let m = 1;
  for (const t of c.traits) m *= registry.traits.get(t.id)?.[field] ?? 1;
  return m;
}

/** Multiplicador de traços para uma ação de NPC (SPEC §25). */
export function actionTraitMultiplier(registry: Registry, c: Character, actionId: string): number {
  let m = 1;
  for (const t of c.traits) m *= registry.traits.get(t.id)?.actionWeights[actionId] ?? 1;
  return m;
}

export function gdpPerCapitaK(world: WorldState, countryId: string): number {
  const c = world.countries[countryId];
  if (!c) return 10;
  return Math.max(0.3, c.economy.gdpRealUsdBn / Math.max(0.0005, c.populationM));
}

export function getCharacter(world: WorldState, id: string | null | undefined): Character | undefined {
  return id ? world.characters[id] : undefined;
}

export interface GenerateParams {
  countryId: string;
  role: string;
  turn: number;
  rng: Rng;
  /** Força uma idade (anos). */
  age?: number;
  sex?: 'f' | 'm';
  family?: string;
  given?: string;
  familyFirst?: boolean;
  ideologyCenter?: Ideology;
  originClass?: Character['originClass'];
}

function drawTraits(registry: Registry, rng: Rng, count: number, forced: string[] = []): CharacterTrait[] {
  const all = [...registry.traits.values()];
  const chosen: CharacterTrait[] = forced.map((id) => ({ id, hidden: false }));
  const blocked = new Set<string>();
  for (const id of forced) { blocked.add(id); const o = registry.traits.get(id)?.opposite; if (o) blocked.add(o); }
  // Embaralhamento determinístico (Fisher-Yates).
  const pool = [...all];
  for (let i = pool.length - 1; i > 0; i--) { const j = rng.int(0, i); [pool[i], pool[j]] = [pool[j]!, pool[i]!]; }
  for (const t of pool) {
    if (chosen.length >= count + forced.length) break;
    if (blocked.has(t.id)) continue;
    chosen.push({ id: t.id, hidden: rng.chance(t.hiddenChance) });
    blocked.add(t.id);
    if (t.opposite) blocked.add(t.opposite);
  }
  return chosen;
}

function drawAttributes(registry: Registry, rng: Rng, role: RoleDef, traits: CharacterTrait[]): Attributes {
  const a = {} as Attributes;
  for (const id of ATTRIBUTE_IDS) {
    let v = rng.normal(45, 14) + (role.attributeBonus[id] ?? 0);
    for (const t of traits) v += registry.traits.get(t.id)?.attributeBonus?.[id] ?? 0;
    a[id] = Math.round(clamp(v, 1, 99));
  }
  return a;
}

function drawIdeology(registry: Registry, rng: Rng, center: Ideology, traits: CharacterTrait[]): Ideology {
  const spread = registry.balance.characters.zeitgeist.spread;
  const out = {} as Ideology;
  for (const ax of IDEOLOGY_AXES) {
    let v = rng.normal(center[ax], spread);
    for (const t of traits) v += registry.traits.get(t.id)?.ideologyShift?.[ax] ?? 0;
    out[ax] = round(clamp(v, -1, 1), 3);
  }
  return out;
}

const CLASS_WEALTH = { poor: 0.3, working: 1, middle: 3, upper: 12 } as const;

export function generateCharacter(world: WorldState, registry: Registry, p: GenerateParams): Character {
  const role = registry.roles.get(p.role);
  if (!role) throw new Error(`papel desconhecido: ${p.role}`);
  const { rng } = p;
  const W = registry.world.weeksPerYear;
  const cb = registry.balance.characters;
  const cultureId = registry.cultureByCountry.get(p.countryId);
  const culture = cultureId ? registry.nameCultures.get(cultureId) : undefined;
  if (!culture) throw new Error(`sem cultura de nomes para ${p.countryId}`);

  const sex = p.sex ?? (rng.chance(cb.femaleShareByRoleKind[role.kind]) ? 'f' : 'm');
  const age = p.age ?? rng.range(role.ageRange[0], role.ageRange[1] + 0.99);
  const birthTurn = p.turn - Math.floor(age * W);
  const gdppc = gdpPerCapitaK(world, p.countryId);
  const originClass = p.originClass ?? rng.weighted(['poor', 'working', 'middle', 'upper'] as const, (c) =>
    role.kind === 'political' || role.kind === 'institutional'
      ? { poor: 0.5, working: 2, middle: 4, upper: 3 }[c]
      : { poor: gdppc < 5 ? 4 : 1.5, working: 4, middle: 3, upper: 1 }[c]);
  const traits = drawTraits(registry, rng, rng.int(2, 3));
  const attributes = drawAttributes(registry, rng, role, traits);
  const zeit = world.countries[p.countryId]?.zeitgeist ?? { economic: 0, social: 0, national: 0 };
  const ideology = drawIdeology(registry, rng, p.ideologyCenter ?? zeit, traits);
  const ambitions = role.kind === 'private' ? [] : [rng.pick(registry.ambitions)];
  if (role.kind === 'political' && rng.chance(0.5) && !ambitions.includes('head_of_government')) ambitions.push('head_of_government');
  const yearsWorked = Math.max(0, age - 22);
  const wealth = round(gdppc * (0.5 + role.income) * Math.min(yearsWorked, 30) * 0.3 * CLASS_WEALTH[originClass] * rng.range(0.5, 1.5), 1);
  const health = Math.round(clamp(100 - Math.max(0, age - cb.health.agingStartAge) * 1.2 + rng.normal(0, 6), 15, 100));
  const political = role.kind === 'political' || role.kind === 'institutional';
  const id = `c${world.nextCharacterSeq++}`;
  const interval = cb.decisionIntervalByLod[world.countries[p.countryId]?.lod ?? 'C'];

  return {
    id,
    given: p.given ?? rng.pick(sex === 'f' ? culture.female : culture.male),
    family: p.family ?? rng.pick(culture.family),
    familyFirst: p.familyFirst ?? culture.familyFirst ?? false,
    sex,
    birthTurn,
    countryId: p.countryId,
    alive: true,
    deathTurn: null,
    deathCause: null,
    originClass,
    attributes,
    traits,
    ideology,
    ambitions,
    role: role.id,
    seatId: null,
    partyId: null,
    tier: role.tier,
    career: role.kind === 'private' ? [] : [{ role: role.id, countryId: p.countryId, fromTurn: p.turn, toTurn: null }],
    wealth: Math.max(0, wealth),
    illicitWealth: 0,
    health,
    stress: Math.round(clamp(role.stress * 0.6 + rng.normal(0, 8), 0, 90)),
    popularity: political ? Math.round(clamp(rng.normal(40, 12), 5, 85)) : Math.round(clamp(rng.normal(20, 10), 0, 60)),
    rejection: political ? Math.round(clamp(rng.normal(25, 10), 0, 70)) : Math.round(clamp(rng.normal(8, 5), 0, 40)),
    notoriety: Math.round(clamp(role.notoriety + rng.normal(0, 8), 0, 100)),
    intlCredibility: Math.round(clamp(role.tier * 10 + rng.normal(10, 6), 0, 60)),
    reneged: 0,
    spouseId: null,
    childrenIds: [],
    parentIds: [],
    familySummary: null,
    relations: {},
    castKey: null,
    nextDecisionTurn: p.turn + rng.int(0, interval - 1),
  };
}

export function addCharacter(world: WorldState, c: Character): Character {
  if (world.characters[c.id]) throw new Error(`personagem duplicado: ${c.id}`);
  world.characters[c.id] = c;
  return c;
}

/** Troca de papel registrando a carreira. */
export function setRole(world: WorldState, registry: Registry, c: Character, roleId: string, turn: number): void {
  const role = registry.roles.get(roleId);
  if (!role) throw new Error(`papel desconhecido: ${roleId}`);
  // Deixar o papel do cargo libera o assento (o sistema de cargos trata a vaga).
  if (c.seatId) {
    const seat = world.offices[c.seatId];
    if (seat && registry.offices.get(seat.officeId)?.role !== roleId) {
      if (seat.holderId === c.id) { seat.holderId = null; seat.lastHolderId = c.id; seat.vacantSinceTurn = turn; }
      c.seatId = null;
    }
  }
  const open = c.career[c.career.length - 1];
  if (open && open.toTurn === null) open.toTurn = turn;
  c.role = roleId;
  c.tier = Math.max(c.tier, role.tier);
  if (role.kind !== 'private') c.career.push({ role: roleId, countryId: c.countryId, fromTurn: turn, toTurn: null });
}

/** Gera cônjuge e filhos como personagens (países/papéis com família completa). */
export function generateFamily(world: WorldState, registry: Registry, head: Character, turn: number, rng: Rng): Character[] {
  const cb = registry.balance.characters;
  const W = registry.world.weeksPerYear;
  const created: Character[] = [];
  const age = ageYears(head, turn, W);
  if (age >= 22 && rng.chance(cb.marriageChance)) {
    const spouse = generateCharacter(world, registry, {
      countryId: head.countryId, role: 'private', turn, rng,
      sex: rng.chance(0.95) ? (head.sex === 'f' ? 'm' : 'f') : head.sex,
      age: clamp(age + rng.normal(-1, 5), 20, 95),
      originClass: head.originClass,
      ideologyCenter: head.ideology,
    });
    spouse.spouseId = head.id; head.spouseId = spouse.id;
    created.push(addCharacter(world, spouse));
  }
  const nChildren = age >= 24 ? rng.int(0, cb.childrenMax) : 0;
  for (let i = 0; i < nChildren; i++) {
    const childAge = age - rng.range(22, Math.min(45, age - 1));
    if (childAge < 0) continue;
    const child = generateCharacter(world, registry, {
      countryId: head.countryId, role: childAge >= 18 && childAge < 25 ? 'student' : 'private', turn, rng,
      age: childAge, family: head.family, familyFirst: head.familyFirst, originClass: head.originClass,
      ideologyCenter: head.ideology,
    });
    child.parentIds = [head.id, ...(head.spouseId ? [head.spouseId] : [])];
    head.childrenIds.push(child.id);
    const spouse = getCharacter(world, head.spouseId);
    if (spouse) spouse.childrenIds.push(child.id);
    created.push(addCharacter(world, child));
  }
  return created;
}

export function familySummaryFor(registry: Registry, age: number, rng: Rng): { married: boolean; children: number } {
  const cb = registry.balance.characters;
  return { married: age >= 22 && rng.chance(cb.marriageChance), children: age >= 24 ? rng.int(0, cb.childrenMax) : 0 };
}

export { ATTRIBUTE_IDS };
