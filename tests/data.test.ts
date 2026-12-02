import { describe, expect, it } from 'vitest';
import { buildRegistry, DataValidationError } from '../engine/index.ts';
import { realBundle, realRegistry } from './helpers.ts';

describe('dados reais', () => {
  const reg = realRegistry();

  it('o mundo inteiro existe: 193 membros da ONU + não membros', () => {
    expect(reg.countries.filter((c) => c.unMember)).toHaveLength(193);
    for (const id of ['TWN', 'PSE', 'XKX', 'VAT']) expect(reg.countryById.get(id)?.unMember).toBe(false);
  });

  it('países ordenados por id e sem duplicados', () => {
    const ids = reg.countries.map((c) => c.id);
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('todos os 12 regimes da SPEC existem e são usados', () => {
    expect(reg.regimes.size).toBe(12);
    const used = new Set(reg.countries.map((c) => c.regime));
    for (const id of reg.regimes.keys()) expect(used.has(id), `regime sem país: ${id}`).toBe(true);
  });

  it('LOD A tem dados profundos; B/C são gerados', () => {
    for (const c of reg.countries) {
      if (c.lod === 'A') {
        expect(c.generated, c.id).not.toContain('economy');
        expect(c.capital, c.id).not.toBeNull();
      } else {
        expect(c.generated, c.id).toContain('economy');
      }
    }
  });

  it('todo país tem câmara baixa com assentos e economia plausível', () => {
    for (const c of reg.countries) {
      expect(c.legislature.lower.seats).toBeGreaterThan(0);
      expect(c.economy.gdpUsdBn).toBeGreaterThan(0);
      expect(c.economy.debtToGdp).toBeGreaterThanOrEqual(0);
    }
  });

  it('dados conhecidos: Brasil, EUA e China', () => {
    const bra = reg.countryById.get('BRA')!;
    expect(bra.regime).toBe('presidential_coalition');
    expect(bra.legislature.lower.seats).toBe(513);
    expect(bra.legislature.upper?.seats).toBe(81);
    expect(bra.headOfGovernment).toBeNull();
    expect(bra.elections.find((e) => e.id === 'executive')).toMatchObject({ system: 'two_round', lastYear: 2026, termYears: 4 });

    const usa = reg.countryById.get('USA')!;
    expect(usa.elections.find((e) => e.id === 'executive')?.system).toBe('electoral_college');
    expect(usa.elections.find((e) => e.id === 'lower')?.intervalYears).toBe(2);

    const chn = reg.countryById.get('CHN')!;
    expect(chn.elections.map((e) => e.id).sort()).toEqual(['lower', 'selectorate']);
  });

  it('regimes sem voto popular não têm eleição executiva', () => {
    for (const c of reg.countries) {
      const fam = reg.regimes.get(c.regime)!.family;
      const exec = c.elections.find((e) => e.id === 'executive');
      if (['absolute_monarchy', 'military_junta', 'one_party_state'].includes(c.regime)) expect(exec, c.id).toBeUndefined();
      if (fam === 'democracy' && c.headOfState.selection === 'eleicao_direta') expect(exec, c.id).toBeDefined();
    }
  });

  it('organizações: P5 na ONU, UE com 27, OTAN com 32, suspensos continuam membros', () => {
    const un = reg.organizationById.get('UN')!;
    expect(un.memberIds).toHaveLength(193);
    const sc = un.bodies.find((b) => b.id === 'UNSC')!;
    expect(sc.permanentMembers).toEqual(['USA', 'GBR', 'FRA', 'RUS', 'CHN']);
    expect(reg.organizationById.get('EU')!.memberIds).toHaveLength(27);
    expect(reg.organizationById.get('NATO')!.memberIds).toHaveLength(32);
    const au = reg.organizationById.get('AU')!;
    for (const s of au.suspendedIds) expect(au.memberIds).toContain(s);
    expect(reg.organizationById.get('WTO')!.memberIds).toContain('TWN');
  });

  it('geração estruturada é determinística (mesmo hash de dados)', () => {
    expect(buildRegistry(realBundle()).dataHash).toBe(reg.dataHash);
  });

  it('a semente de conteúdo muda os países gerados, mas não os profundos', () => {
    const b = realBundle();
    (b.world.data as { contentSeed: string }).contentSeed = 'outra';
    const other = buildRegistry(b);
    expect(other.dataHash).not.toBe(reg.dataHash);
    expect(other.countryById.get('BRA')).toEqual(reg.countryById.get('BRA'));
    expect(other.countryById.get('BOL')!.economy).not.toEqual(reg.countryById.get('BOL')!.economy);
  });
});

describe('validação de dados quebrados', () => {
  function issuesOf(mutate: (b: ReturnType<typeof realBundle>) => void): string[] {
    const b = realBundle();
    mutate(b);
    try { buildRegistry(b); } catch (e) {
      if (e instanceof DataValidationError) return e.issues.map((i) => `${i.source}|${i.path}|${i.message}`);
      throw e;
    }
    return [];
  }
  const table = (b: ReturnType<typeof realBundle>) => (b.worldTable.data as { countries: Array<Record<string, unknown>> }).countries;

  it('regime desconhecido', () => {
    const issues = issuesOf((b) => { table(b).find((c) => c.id === 'BOL')!.regime = 'anarquia'; });
    expect(issues.some((i) => i.includes('regime desconhecido: anarquia'))).toBe(true);
  });

  it('país duplicado', () => {
    const issues = issuesOf((b) => { table(b).push({ ...table(b)[0]! }); });
    expect(issues.some((i) => i.includes('país duplicado'))).toBe(true);
  });

  it('membro de organização inexistente', () => {
    const issues = issuesOf((b) => {
      const nato = b.organizations.find((o) => o.source.endsWith('nato.json'))!.data as { members: { list: string[] } };
      nato.members.list.push('ZZZ');
    });
    expect(issues.some((i) => i.includes('nato.json') && i.includes('ZZZ'))).toBe(true);
  });

  it('país LOD A sem arquivo profundo', () => {
    const issues = issuesOf((b) => { table(b).find((c) => c.id === 'BOL')!.lod = 'A'; });
    expect(issues.some((i) => i.includes('BOL é LOD A mas não tem arquivo'))).toBe(true);
  });

  it('erro de esquema aponta arquivo e campo', () => {
    const issues = issuesOf((b) => {
      const bra = b.deepCountries.find((d) => d.source.endsWith('BRA.json'))!.data as { checks: { pressFreedom: number } };
      bra.checks.pressFreedom = 7;
    });
    expect(issues.some((i) => i.includes('BRA.json|checks.pressFreedom|'))).toBe(true);
  });

  it('acumula vários problemas de uma vez', () => {
    const issues = issuesOf((b) => {
      table(b).find((c) => c.id === 'BOL')!.region = 'atlantida';
      table(b).find((c) => c.id === 'PRY')!.regime = 'anarquia';
    });
    expect(issues.length).toBeGreaterThanOrEqual(2);
  });
});
