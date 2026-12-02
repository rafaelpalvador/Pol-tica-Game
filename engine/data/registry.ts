/**
 * Registro de dados: valida o pacote bruto (esquema + referências cruzadas),
 * resolve todos os países (dados + geração estruturada) e expõe consultas
 * imutáveis. É a única porta de entrada de conteúdo no motor.
 */
import type { ZodType } from 'zod';
import { hashValue } from '../core/hash.ts';
import { CountryId } from '../schema/common.ts';
import { DeepCountry, WorldTableFile, type CountryDef } from '../schema/country.ts';
import { OrganizationDef, type ResolvedOrganization } from '../schema/organization.ts';
import { RegimeDef } from '../schema/regime.ts';
import {
  GoodsFile, NormsFile, ProvisionalMacroBalance, RegionsFile, StructuralTraitsFile, WorldConfig,
  type GoodDef, type NormDef, type RegionDef,
} from '../schema/world.ts';
import { DataValidationError, type DataIssue, type RawDataBundle, type Sourced } from './bundle.ts';
import { resolveCountry } from './generate.ts';

export interface Registry {
  readonly world: WorldConfig;
  readonly regions: ReadonlyMap<string, RegionDef>;
  readonly regimes: ReadonlyMap<string, RegimeDef>;
  /** Todos os países, ordenados por id. */
  readonly countries: readonly CountryDef[];
  readonly countryById: ReadonlyMap<string, CountryDef>;
  readonly organizations: readonly ResolvedOrganization[];
  readonly organizationById: ReadonlyMap<string, ResolvedOrganization>;
  readonly goods: readonly GoodDef[];
  readonly norms: ReadonlyMap<string, NormDef>;
  readonly structuralTraits: ReadonlySet<string>;
  readonly balance: { readonly provisionalMacro: ProvisionalMacroBalance };
  /** Hash do conteúdo resolvido: vai no save para detectar dados diferentes. */
  readonly dataHash: string;
}

function parse<T>(schema: ZodType<T>, s: Sourced, issues: DataIssue[]): T | undefined {
  const r = schema.safeParse(s.data);
  if (r.success) return r.data;
  for (const e of r.error.issues) issues.push({ source: s.source, path: e.path.join('.'), message: e.message });
  return undefined;
}

function checkUnique(ids: string[], source: string, what: string, issues: DataIssue[]): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) issues.push({ source, path: id, message: `${what} duplicado: ${id}` });
    seen.add(id);
  }
}

export function buildRegistry(bundle: RawDataBundle): Registry {
  const issues: DataIssue[] = [];

  const world = parse(WorldConfig, bundle.world, issues);
  const regionsFile = parse(RegionsFile, bundle.regions, issues);
  const normsFile = parse(NormsFile, bundle.norms, issues);
  const traitsFile = parse(StructuralTraitsFile, bundle.structuralTraits, issues);
  const goodsFile = parse(GoodsFile, bundle.goods, issues);
  const table = parse(WorldTableFile, bundle.worldTable, issues);
  const provisionalMacro = parse(ProvisionalMacroBalance, bundle.balance.provisionalMacro, issues);
  const regimeList = bundle.regimes.map((s) => ({ s, v: parse(RegimeDef, s, issues) }));
  const deepList = bundle.deepCountries.map((s) => ({ s, v: parse(DeepCountry, s, issues) }));
  const orgList = bundle.organizations.map((s) => ({ s, v: parse(OrganizationDef, s, issues) }));

  // Sem esquema válido não dá para checar referências com segurança.
  if (issues.length > 0 || !world || !regionsFile || !normsFile || !traitsFile || !goodsFile || !table || !provisionalMacro) {
    throw new DataValidationError(issues);
  }

  const regions = new Map(regionsFile.regions.map((r) => [r.id, r]));
  const norms = new Map(normsFile.norms.map((n) => [n.id, n]));
  const traits = new Set(traitsFile.structuralTraits.map((t) => t.id));
  const regimes = new Map<string, RegimeDef>();
  for (const { v } of regimeList) if (v) regimes.set(v.id, v);

  checkUnique(regionsFile.regions.map((r) => r.id), bundle.regions.source, 'região', issues);
  checkUnique(normsFile.norms.map((n) => n.id), bundle.norms.source, 'norma', issues);
  checkUnique(goodsFile.goods.map((g) => g.id), bundle.goods.source, 'bem', issues);
  checkUnique(regimeList.flatMap(({ v }) => (v ? [v.id] : [])), 'regimes/', 'regime', issues);
  checkUnique(table.countries.map((c) => c.id), bundle.worldTable.source, 'país', issues);
  checkUnique(deepList.flatMap(({ v }) => (v ? [v.id] : [])), 'countries/deep/', 'país profundo', issues);
  checkUnique(orgList.flatMap(({ v }) => (v ? [v.id] : [])), 'organizations/', 'organização', issues);

  for (const { s, v } of regimeList) {
    if (!v) continue;
    for (const n of v.defaultNorms) if (!norms.has(n)) issues.push({ source: s.source, path: 'defaultNorms', message: `norma desconhecida: ${n}` });
  }

  const rows = new Map(table.countries.map((c) => [c.id, c]));
  for (const row of table.countries) {
    if (!regions.has(row.region)) issues.push({ source: bundle.worldTable.source, path: row.id, message: `região desconhecida: ${row.region}` });
    if (!regimes.has(row.regime)) issues.push({ source: bundle.worldTable.source, path: row.id, message: `regime desconhecido: ${row.regime}` });
  }

  const deepById = new Map<string, DeepCountry>();
  for (const { s, v } of deepList) {
    if (!v) continue;
    deepById.set(v.id, v);
    const row = rows.get(v.id);
    if (!row) issues.push({ source: s.source, path: 'id', message: `país ${v.id} não está na tabela mundial` });
    else if (row.lod !== 'A') issues.push({ source: s.source, path: 'lod', message: `${v.id} tem arquivo profundo mas está como LOD ${row.lod} na tabela mundial` });
    if (!regimes.has(v.regime)) issues.push({ source: s.source, path: 'regime', message: `regime desconhecido: ${v.regime}` });
    for (const t of v.structuralTraits) if (!traits.has(t)) issues.push({ source: s.source, path: 'structuralTraits', message: `traço estrutural desconhecido: ${t}` });
    for (const n of v.norms ?? []) if (!norms.has(n)) issues.push({ source: s.source, path: 'norms', message: `norma desconhecida: ${n}` });
  }
  for (const row of table.countries) {
    if (row.lod === 'A' && !deepById.has(row.id)) {
      issues.push({ source: bundle.worldTable.source, path: row.id, message: `${row.id} é LOD A mas não tem arquivo em countries/deep` });
    }
  }

  if (issues.length > 0) throw new DataValidationError(issues);

  // --- Resolver países ---------------------------------------------------
  const countries: CountryDef[] = [...table.countries]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((row) => {
      const deep = deepById.get(row.id);
      const regime = regimes.get(deep?.regime ?? row.regime)!;
      return resolveCountry(row, deep, regime, regions.get(row.region)!, world);
    });
  const countryById = new Map(countries.map((c) => [c.id, c]));
  const unMembers = countries.filter((c) => c.unMember).map((c) => c.id);

  // --- Resolver organizações -------------------------------------------
  const organizations: ResolvedOrganization[] = [];
  for (const { s, v } of orgList) {
    if (!v) continue;
    const refs = (ids: string[] | undefined, path: string) => {
      for (const id of ids ?? []) {
        if (!CountryId.safeParse(id).success || !countryById.has(id)) issues.push({ source: s.source, path, message: `país desconhecido: ${id}` });
      }
    };
    refs(v.members.list, 'members.list');
    refs(v.members.include, 'members.include');
    refs(v.members.exclude, 'members.exclude');
    refs(v.suspended, 'suspended');
    for (const r of v.members.regions ?? []) if (!regions.has(r)) issues.push({ source: s.source, path: 'members.regions', message: `região desconhecida: ${r}` });

    const set = new Set<string>();
    if (v.members.universe === 'UN') unMembers.forEach((id) => set.add(id));
    if (v.members.regions) for (const c of countries) if (v.members.regions.includes(c.region) && c.unMember) set.add(c.id);
    for (const id of v.members.list ?? []) set.add(id);
    for (const id of v.members.include ?? []) set.add(id);
    for (const id of v.members.exclude ?? []) set.delete(id);
    const memberIds = [...set].sort();

    const bodyIds = new Set(v.bodies.map((b) => b.id));
    for (const b of v.bodies) {
      refs(b.permanentMembers, `bodies.${b.id}.permanentMembers`);
      for (const p of b.permanentMembers ?? []) if (!set.has(p)) issues.push({ source: s.source, path: `bodies.${b.id}`, message: `membro permanente ${p} não é membro da organização` });
      for (const p of b.scope ?? []) if (!set.has(p)) issues.push({ source: s.source, path: `bodies.${b.id}.scope`, message: `${p} não é membro da organização` });
      if (b.seats && b.permanentMembers && b.permanentMembers.length > b.seats) issues.push({ source: s.source, path: `bodies.${b.id}`, message: 'mais membros permanentes que assentos' });
    }
    for (const o of v.offices) if (o.selectionBody && !bodyIds.has(o.selectionBody)) issues.push({ source: s.source, path: `offices.${o.id}`, message: `órgão desconhecido: ${o.selectionBody}` });
    for (const [k, ids] of Object.entries(v.subgroups ?? {})) for (const id of ids) if (!set.has(id)) issues.push({ source: s.source, path: `subgroups.${k}`, message: `${id} não é membro da organização` });
    // Suspenso continua membro (sem direito a voto): precisa estar na lista de membros.
    for (const id of v.suspended ?? []) if (!set.has(id)) issues.push({ source: s.source, path: 'suspended', message: `${id} está suspenso mas não é membro` });

    organizations.push({ ...v, memberIds, suspendedIds: [...(v.suspended ?? [])].sort() });
  }
  organizations.sort((a, b) => a.id.localeCompare(b.id));

  if (issues.length > 0) throw new DataValidationError(issues);

  const goods = [...goodsFile.goods].sort((a, b) => a.id.localeCompare(b.id));
  const dataHash = hashValue({ world, regions: regionsFile, regimes: [...regimes.values()], countries, organizations, goods, provisionalMacro });

  return {
    world,
    regions,
    regimes,
    countries,
    countryById,
    organizations,
    organizationById: new Map(organizations.map((o) => [o.id, o])),
    goods,
    norms,
    structuralTraits: traits,
    balance: { provisionalMacro },
    dataHash,
  };
}
