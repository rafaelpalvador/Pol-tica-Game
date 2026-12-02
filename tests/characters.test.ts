import { describe, expect, it } from 'vitest';
import { buildRegistry, createWorld, DataValidationError, hashWorld } from '../engine/index.ts';
import { ageYears } from '../engine/social/characters.ts';
import { realBundle, realRegistry } from './helpers.ts';

const reg = realRegistry();
const world = createWorld(reg, { seed: 'elenco' });
const alive = Object.values(world.characters).filter((c) => c.alive);

describe('elenco inicial', () => {
  it('todo país tem exatamente um chefe de Estado; chefe de governo só onde o regime separa', () => {
    for (const def of reg.countries) {
      const hos = alive.filter((c) => c.countryId === def.id && c.role === 'head_of_state');
      const hog = alive.filter((c) => c.countryId === def.id && c.role === 'head_of_government');
      expect(hos, def.id).toHaveLength(1);
      expect(hog.length, def.id).toBe(def.headOfGovernment ? 1 : 0);
    }
  });

  it('quantidade por LOD segue o balanceamento', () => {
    const bra = alive.filter((c) => c.countryId === 'BRA' && c.role === 'legislator');
    expect(bra).toHaveLength(reg.balance.characters.castByLod.A.legislator!);
    const bol = alive.filter((c) => c.countryId === 'BOL' && c.role === 'minister');
    expect(bol).toHaveLength(reg.balance.characters.castByLod.C.minister!);
  });

  it('nomes vêm da cultura do país; China/Japão/Coreia com sobrenome primeiro', () => {
    const luso = reg.nameCultures.get('lusophone')!;
    for (const c of alive.filter((x) => x.countryId === 'BRA').slice(0, 50)) {
      expect([...luso.female, ...luso.male]).toContain(c.given);
    }
    expect(alive.find((c) => c.countryId === 'CHN')!.familyFirst).toBe(true);
    expect(alive.find((c) => c.countryId === 'FRA')!.familyFirst).toBe(false);
  });

  it('idades dentro da faixa do papel; traços sem opostos', () => {
    for (const c of alive) {
      const role = reg.roles.get(c.role)!;
      if (role.kind === 'private') continue;
      const age = ageYears(c, world.turn);
      expect(age, `${c.id} ${c.role}`).toBeGreaterThanOrEqual(role.ageRange[0] - 0.01);
      expect(age, `${c.id} ${c.role}`).toBeLessThan(role.ageRange[1] + 1);
      const ids = new Set(c.traits.map((t) => t.id));
      for (const t of c.traits) expect(ids.has(reg.traits.get(t.id)!.opposite ?? '-'), c.id).toBe(false);
    }
  });

  it('famílias completas nos países A; resumo nos demais', () => {
    const braLeg = alive.filter((c) => c.countryId === 'BRA' && c.role === 'legislator');
    expect(braLeg.some((c) => c.spouseId && world.characters[c.spouseId]?.spouseId === c.id)).toBe(true);
    expect(braLeg.every((c) => c.familySummary === null)).toBe(true);
    const bolMin = alive.filter((c) => c.countryId === 'BOL' && c.role === 'minister');
    expect(bolMin.every((c) => c.familySummary !== null && c.spouseId === null)).toBe(true);
    // Chefes de Estado ganham família completa em qualquer país.
    const bolHead = alive.find((c) => c.countryId === 'BOL' && c.role === 'head_of_state')!;
    expect(bolHead.familySummary).toBeNull();
  });

  it('filhos levam o sobrenome e apontam para os pais', () => {
    const parent = alive.find((c) => c.childrenIds.length > 0 && c.countryId === 'PRT')!;
    for (const id of parent.childrenIds) {
      const child = world.characters[id]!;
      expect(child.family).toBe(parent.family);
      expect(child.parentIds).toContain(parent.id);
      expect(child.birthTurn).toBeGreaterThan(parent.birthTurn);
    }
  });

  it('mesma semente = mesmo elenco; outra semente = outro elenco', () => {
    expect(hashWorld(createWorld(reg, { seed: 'elenco' }))).toBe(hashWorld(world));
    const other = createWorld(reg, { seed: 'outra' });
    const name = (w: typeof world) => Object.values(w.characters).find((c) => c.countryId === 'BRA' && c.role === 'head_of_state')!.given;
    expect(Object.keys(other.characters).length).toBeGreaterThan(5000);
    expect(hashWorld(other)).not.toBe(hashWorld(world));
    void name;
  });
});

describe('pacotes de elenco (pessoas reais / inspiradas)', () => {
  function withPack(entries: unknown[]) {
    const b = realBundle();
    b.cast.push({ source: 'cast/teste/teste.json', data: { pack: 'teste', description: 'pacote de teste', entries } });
    return buildRegistry(b);
  }
  const entry = {
    key: 'presidenta_br', countryId: 'BRA', role: 'head_of_state', sex: 'f', birthYear: 1970,
    names: { inspired: { given: 'Helena', family: 'Duarte' }, real: { given: 'Nome', family: 'Real' } },
    ideology: { economic: -0.3, social: -0.2, national: 0.1 }, publicTraits: ['charismatic'],
  };

  it('substitui o gerado no papel, com nome inspirado por padrão', () => {
    const r = withPack([entry]);
    const w = createWorld(r, { seed: 's', castPack: 'teste' });
    const heads = Object.values(w.characters).filter((c) => c.countryId === 'BRA' && c.role === 'head_of_state');
    expect(heads).toHaveLength(1);
    expect(heads[0]).toMatchObject({ given: 'Helena', family: 'Duarte', castKey: 'presidenta_br', sex: 'f' });
    expect(Math.floor(ageYears(heads[0]!, 0))).toBe(56);
    expect(heads[0]!.ideology).toEqual(entry.ideology);
    expect(heads[0]!.traits[0]).toEqual({ id: 'charismatic', hidden: false });
  });

  it('modo real usa o nome real; traços ocultos mudam com a semente da partida', () => {
    const r = withPack([entry]);
    const pick = (seed: string) => Object.values(createWorld(r, { seed, castPack: 'teste', nameMode: 'real' }).characters).find((c) => c.castKey)!;
    expect(pick('a')).toMatchObject({ given: 'Nome', family: 'Real' });
    const sets = new Set(['a', 'b', 'c', 'd', 'e', 'f'].map((s) => pick(s).traits.map((t) => t.id).sort().join(',')));
    expect(sets.size).toBeGreaterThan(1);
  });

  it('recusa traço tipicamente oculto (ex.: corruptível) atribuído a pessoa real', () => {
    expect(() => withPack([{ ...entry, publicTraits: ['corruptible'] }])).toThrow(DataValidationError);
  });

  it('pacote inexistente é erro claro', () => {
    expect(() => createWorld(reg, { castPack: 'nao_existe' })).toThrow(/pacote de elenco desconhecido/);
  });
});
