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
  GoodsFile, NormsFile, RegionsFile, StructuralTraitsFile, WorldConfig,
  type GoodDef, type NormDef, type RegionDef,
} from '../schema/world.ts';
import {
  AmbitionsFile, CastFile, CharacterBalance, CultureMapFile, FavorBalance, NameCulture, NPC_ACTION_IDS, RolesFile, TraitsFile,
  type CastEntry, type NameCulture as NameCultureT, type RoleDef, type TraitDef,
} from '../schema/characters.ts';
import { OfficeBalance, OfficesFile, type OfficeDef } from '../schema/offices.ts';
import { ElectionBalance, PartiesFile, SubnationalFile, type LeaderSelection, type ResolvedParty, type ResolvedRegion } from '../schema/parties.ts';
import { LegislatureBalance, PolicyCatalog, type PolicyDef } from '../schema/legislature.ts';
import { BudgetFile, EconomyBalance, InterestGroupsFile, PopsFile, type InterestGroupDef } from '../schema/economy.ts';
import { defaultLeaderSelection, generateParties, generateRegions } from '../elections/generate.ts';
import { AgendaActionsFile, PlayerBalance, type AgendaActionDef } from '../schema/player.ts';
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
  readonly balance: {
    readonly economy: EconomyBalance;
    readonly characters: CharacterBalance;
    readonly favors: FavorBalance;
    readonly offices: OfficeBalance;
    readonly player: PlayerBalance;
    readonly elections: ElectionBalance;
    readonly legislature: LegislatureBalance;
  };
  /** Políticas (alavancas dos projetos de lei), por id e em ordem de id. */
  readonly policies: ReadonlyMap<string, PolicyDef>;
  readonly policyList: readonly PolicyDef[];
  readonly policyAreas: PolicyCatalog['areas'];
  /** Grupos de Interesse vistos pelo Legislativo (id, nome, papéis). */
  readonly sectors: ReadonlyArray<{ id: string; name: string; roles: string[] }>;
  readonly pops: PopsFile;
  readonly groups: readonly InterestGroupDef[];
  readonly groupById: ReadonlyMap<string, InterestGroupDef>;
  readonly budget: BudgetFile;
  /** Partidos iniciais de cada país (dados nos A, gerados nos demais). */
  readonly partiesByCountry: ReadonlyMap<string, readonly ResolvedParty[]>;
  /** Regiões eleitorais de cada país. */
  readonly regionsByCountry: ReadonlyMap<string, readonly ResolvedRegion[]>;
  readonly leaderSelectionByCountry: ReadonlyMap<string, LeaderSelection>;
  /** Cargos formais, por id (= id do papel ocupado). */
  readonly offices: ReadonlyMap<string, OfficeDef>;
  readonly officeByRole: ReadonlyMap<string, OfficeDef>;
  readonly agendaActions: ReadonlyMap<string, AgendaActionDef>;
  readonly traits: ReadonlyMap<string, TraitDef>;
  readonly ambitions: readonly string[];
  readonly roles: ReadonlyMap<string, RoleDef>;
  readonly nameCultures: ReadonlyMap<string, NameCultureT>;
  /** Cultura de nomes de cada país (já resolvida com o padrão regional). */
  readonly cultureByCountry: ReadonlyMap<string, string>;
  /** Pacotes de elenco disponíveis: pacote → entradas. */
  readonly castPacks: ReadonlyMap<string, readonly CastEntry[]>;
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

function checkEconomyRefs(catalog: PolicyCatalog, pops: PopsFile, groups: { groups: InterestGroupDef[] }, budget: BudgetFile, bundle: RawDataBundle, issues: DataIssue[]): void {
  const pol = new Set(catalog.policies.map((p) => p.id));
  const popIds = new Set([...pops.classes.map((c) => c.id), ...pops.sectors.map((s) => s.id)]);
  const classIds = new Set(pops.classes.map((c) => c.id));
  const bad = (source: string, path: string, message: string) => issues.push({ source, path, message });
  for (const [pid, stakes] of Object.entries(pops.policyStakes)) {
    if (!pol.has(pid)) bad(bundle.pops.source, `policyStakes.${pid}`, 'política desconhecida');
    for (const k of Object.keys(stakes)) if (!popIds.has(k)) bad(bundle.pops.source, `policyStakes.${pid}.${k}`, 'classe/setor desconhecido');
  }
  for (const s of pops.sectors) for (const k of Object.keys(s.classAffinity)) if (!classIds.has(k)) bad(bundle.pops.source, `sectors.${s.id}`, `classe desconhecida: ${k}`);
  const seen = new Set<string>();
  for (const g of groups.groups) {
    if (seen.has(g.id)) bad(bundle.interestGroups.source, g.id, 'grupo duplicado'); seen.add(g.id);
    for (const k of Object.keys(g.pops)) if (!popIds.has(k)) bad(bundle.interestGroups.source, g.id, `classe/setor desconhecido: ${k}`);
    for (const r of g.redLines) if (!pol.has(r.policyId)) bad(bundle.interestGroups.source, g.id, `política desconhecida: ${r.policyId}`);
    for (const e of g.crisis.effects) if (!/^(economy|checks)\./.test(e.path)) bad(bundle.interestGroups.source, g.id, `efeito fora de economy/checks: ${e.path}`);
  }
  const ministries = new Set(budget.ministries.map((m) => m.id));
  for (const m of budget.ministries) for (const g of m.groups) if (!seen.has(g)) bad(bundle.budget.source, `ministries.${m.id}`, `grupo desconhecido: ${g}`);
  for (const f of budget.functions) {
    if (f.policyId && !pol.has(f.policyId)) bad(bundle.budget.source, `functions.${f.id}`, `política desconhecida: ${f.policyId}`);
    if (!ministries.has(f.ministry)) bad(bundle.budget.source, `functions.${f.id}`, `pasta desconhecida: ${f.ministry}`);
  }
  for (const r of budget.revenues) if (!pol.has(r.policyId)) bad(bundle.budget.source, `revenues.${r.id}`, `política desconhecida: ${r.policyId}`);
}

export function buildRegistry(bundle: RawDataBundle): Registry {
  const issues: DataIssue[] = [];

  const world = parse(WorldConfig, bundle.world, issues);
  const regionsFile = parse(RegionsFile, bundle.regions, issues);
  const normsFile = parse(NormsFile, bundle.norms, issues);
  const traitsFile = parse(StructuralTraitsFile, bundle.structuralTraits, issues);
  const goodsFile = parse(GoodsFile, bundle.goods, issues);
  const table = parse(WorldTableFile, bundle.worldTable, issues);
  const economyBalance = parse(EconomyBalance, bundle.balance.economy, issues);
  const popsFile = parse(PopsFile, bundle.pops, issues);
  const groupsFile = parse(InterestGroupsFile, bundle.interestGroups, issues);
  const budgetFile = parse(BudgetFile, bundle.budget, issues);
  const characterBalance = parse(CharacterBalance, bundle.balance.characters, issues);
  const favorBalance = parse(FavorBalance, bundle.balance.favors, issues);
  const traitsFileC = parse(TraitsFile, bundle.characterTraits, issues);
  const ambitionsFile = parse(AmbitionsFile, bundle.ambitions, issues);
  const officesFile = parse(OfficesFile, bundle.offices, issues);
  const actionsFile = parse(AgendaActionsFile, bundle.agendaActions, issues);
  const officeBalance = parse(OfficeBalance, bundle.balance.offices, issues);
  const playerBalance = parse(PlayerBalance, bundle.balance.player, issues);
  const electionBalance = parse(ElectionBalance, bundle.balance.elections, issues);
  const subnational = parse(SubnationalFile, bundle.subnational, issues);
  const legislatureBalance = parse(LegislatureBalance, bundle.balance.legislature, issues);
  const catalog = parse(PolicyCatalog, bundle.policies, issues);
  if (catalog) {
    const sectorIds = new Set((groupsFile?.groups ?? []).map((x) => x.id));
    const seen = new Set<string>();
    for (const pol of catalog.policies) {
      if (seen.has(pol.id)) issues.push({ source: bundle.policies.source, path: pol.id, message: 'política duplicada' });
      seen.add(pol.id);
      if (!catalog.areas[pol.area]) issues.push({ source: bundle.policies.source, path: pol.id, message: `área desconhecida: ${pol.area}` });
      for (const sid of Object.keys(pol.sectors)) if (!sectorIds.has(sid)) issues.push({ source: bundle.policies.source, path: pol.id, message: `grupo de interesse desconhecido: ${sid}` });
    }
    if (popsFile && groupsFile && budgetFile) checkEconomyRefs(catalog, popsFile, groupsFile, budgetFile, bundle, issues);
  }
  const partyFiles = bundle.parties.map((s) => ({ s, v: parse(PartiesFile, s, issues) }));
  const rolesFile = parse(RolesFile, bundle.roles, issues);
  const cultureMap = parse(CultureMapFile, bundle.cultureMap, issues);
  const cultureList = bundle.nameCultures.map((s) => ({ s, v: parse(NameCulture, s, issues) }));
  const castList = bundle.cast.map((s) => ({ s, v: parse(CastFile, s, issues) }));
  const regimeList = bundle.regimes.map((s) => ({ s, v: parse(RegimeDef, s, issues) }));
  const deepList = bundle.deepCountries.map((s) => ({ s, v: parse(DeepCountry, s, issues) }));
  const orgList = bundle.organizations.map((s) => ({ s, v: parse(OrganizationDef, s, issues) }));

  // Sem esquema válido não dá para checar referências com segurança.
  if (issues.length > 0 || !world || !regionsFile || !normsFile || !traitsFile || !goodsFile || !table || !economyBalance || !popsFile || !groupsFile || !budgetFile
    || !characterBalance || !favorBalance || !traitsFileC || !ambitionsFile || !rolesFile || !cultureMap
    || !officesFile || !actionsFile || !officeBalance || !playerBalance || !electionBalance || !subnational) {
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

  // --- Personagens -----------------------------------------------------
  const traitMap = new Map(traitsFileC.traits.map((t) => [t.id, t]));
  const roleMap = new Map(rolesFile.roles.map((r) => [r.id, r]));
  const cultures = new Map<string, NameCultureT>();
  for (const { v } of cultureList) if (v) cultures.set(v.id, v);
  checkUnique(traitsFileC.traits.map((t) => t.id), bundle.characterTraits.source, 'traço', issues);
  checkUnique(rolesFile.roles.map((r) => r.id), bundle.roles.source, 'papel', issues);
  const actionIds = new Set<string>(NPC_ACTION_IDS);
  for (const t of traitsFileC.traits) {
    if (t.opposite) {
      const o = traitMap.get(t.opposite);
      if (!o) issues.push({ source: bundle.characterTraits.source, path: t.id, message: `traço oposto desconhecido: ${t.opposite}` });
      else if (o.opposite !== t.id) issues.push({ source: bundle.characterTraits.source, path: t.id, message: `oposição não é simétrica com ${o.id}` });
    }
    for (const a of Object.keys(t.actionWeights)) if (!actionIds.has(a)) issues.push({ source: bundle.characterTraits.source, path: `${t.id}.actionWeights`, message: `ação desconhecida: ${a}` });
  }
  for (const lod of ['A', 'B', 'C'] as const) {
    for (const r of Object.keys(characterBalance.castByLod[lod])) if (!roleMap.has(r)) issues.push({ source: bundle.balance.characters.source, path: `castByLod.${lod}`, message: `papel desconhecido: ${r}` });
  }
  for (const r of Object.keys(characterBalance.nursery.roleWeights)) {
    if (!roleMap.get(r)?.nursery) issues.push({ source: bundle.balance.characters.source, path: 'nursery.roleWeights', message: `${r} não é um papel-viveiro` });
  }
  for (const role of rolesFile.roles) for (const f of role.recruitFrom ?? []) if (!roleMap.has(f)) issues.push({ source: bundle.roles.source, path: `${role.id}.recruitFrom`, message: `papel desconhecido: ${f}` });
  for (const r of characterBalance.familyGenerationRoles) if (!roleMap.has(r)) issues.push({ source: bundle.balance.characters.source, path: 'familyGenerationRoles', message: `papel desconhecido: ${r}` });
  for (const req of ['private', 'retired', 'head_of_state', 'head_of_government']) if (!roleMap.has(req)) issues.push({ source: bundle.roles.source, path: req, message: `papel obrigatório ausente: ${req}` });
  for (const r of regionsFile.regions) {
    const c = cultureMap.regionDefaults[r.id];
    if (!c) issues.push({ source: bundle.cultureMap.source, path: 'regionDefaults', message: `região sem cultura padrão: ${r.id}` });
    else if (!cultures.has(c)) issues.push({ source: bundle.cultureMap.source, path: `regionDefaults.${r.id}`, message: `cultura sem arquivo de nomes: ${c}` });
  }
  for (const [id, c] of Object.entries(cultureMap.countries)) {
    if (!rows.has(id)) issues.push({ source: bundle.cultureMap.source, path: `countries.${id}`, message: `país desconhecido: ${id}` });
    if (!cultures.has(c)) issues.push({ source: bundle.cultureMap.source, path: `countries.${id}`, message: `cultura sem arquivo de nomes: ${c}` });
  }
  const castPacks = new Map<string, CastEntry[]>();
  for (const { s, v } of castList) {
    if (!v) continue;
    const list = castPacks.get(v.pack) ?? [];
    for (const e of v.entries) {
      if (!rows.has(e.countryId)) issues.push({ source: s.source, path: e.key, message: `país desconhecido: ${e.countryId}` });
      if (!roleMap.has(e.role)) issues.push({ source: s.source, path: e.key, message: `papel desconhecido: ${e.role}` });
      for (const t of e.publicTraits ?? []) {
        const td = traitMap.get(t);
        if (!td) issues.push({ source: s.source, path: e.key, message: `traço desconhecido: ${t}` });
        else if (td.hiddenChance >= 0.5) issues.push({ source: s.source, path: e.key, message: `traço ${t} é tipicamente oculto e não pode ser atribuído a pessoa real` });
      }
      list.push(e);
    }
    castPacks.set(v.pack, list);
  }
  for (const [pack, list] of castPacks) checkUnique(list.map((e) => e.key), `cast/${pack}`, 'personagem do elenco', issues);

  // --- Cargos e agenda (M3) ----------------------------------------------
  const officeMap = new Map(officesFile.offices.map((o) => [o.id, o]));
  checkUnique(officesFile.offices.map((o) => o.id), bundle.offices.source, 'cargo', issues);
  checkUnique(officesFile.offices.map((o) => o.role), bundle.offices.source, 'papel de cargo', issues);
  for (const o of officesFile.offices) {
    const role = roleMap.get(o.role);
    if (!role) issues.push({ source: bundle.offices.source, path: o.id, message: `papel desconhecido: ${o.role}` });
    else if (role.kind !== 'political' && role.kind !== 'institutional') issues.push({ source: bundle.offices.source, path: o.id, message: `papel ${o.role} não é político/institucional` });
    for (const a of o.appointedBy ?? []) if (!officesFile.offices.some((x) => x.id === a)) issues.push({ source: bundle.offices.source, path: `${o.id}.appointedBy`, message: `cargo desconhecido: ${a}` });
  }
  for (const r of rolesFile.roles) {
    if ((r.kind === 'political' || r.kind === 'institutional') && !officesFile.offices.some((o) => o.role === r.id)) {
      issues.push({ source: bundle.offices.source, path: r.id, message: `papel ${r.kind} sem cargo correspondente: ${r.id}` });
    }
  }
  for (const req of ['head_of_state', 'head_of_government', 'vice_president', 'minister', 'legislator']) if (!officeMap.has(req)) issues.push({ source: bundle.offices.source, path: req, message: `cargo obrigatório ausente: ${req}` });
  if (!roleMap.has('chief_of_staff')) issues.push({ source: bundle.roles.source, path: 'chief_of_staff', message: 'papel obrigatório ausente: chief_of_staff' });
  for (const { s, v } of regimeList) {
    if (!v) continue;
    for (const [oid, ov] of Object.entries(v.officeOverrides ?? {})) {
      if (!officeMap.has(oid)) issues.push({ source: s.source, path: `officeOverrides.${oid}`, message: `cargo desconhecido: ${oid}` });
      for (const r of ov.recruitFrom ?? []) if (!roleMap.has(r)) issues.push({ source: s.source, path: `officeOverrides.${oid}`, message: `papel desconhecido: ${r}` });
    }
  }
  checkUnique(actionsFile.actions.map((a) => a.id), bundle.agendaActions.source, 'ação', issues);
  for (const mode of playerBalance.time.defaultAutoPause) if (!playerBalance.time.autoPause[mode]) issues.push({ source: bundle.balance.player.source, path: 'time.defaultAutoPause', message: `categoria desconhecida: ${mode}` });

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
  for (const c of countries) {
    if (c.headOfState.selection === 'heranca' && !c.heirRule) issues.push({ source: `countries/${c.id}`, path: 'heirRule', message: 'chefe de Estado hereditário exige heirRule (no regime ou no país)' });
  }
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

  // Partidos e regiões: dados nos A, geração estruturada nos demais.
  const partiesByCountry = new Map<string, ResolvedParty[]>();
  const regionsByCountry = new Map<string, ResolvedRegion[]>();
  const leaderSelectionByCountry = new Map<string, LeaderSelection>();
  if (electionBalance && subnational && world) {
    const partyData = new Map<string, NonNullable<(typeof partyFiles)[number]['v']>>();
    for (const { s, v } of partyFiles) {
      if (!v) continue;
      if (!countryById.has(v.countryId)) { issues.push({ source: s.source, path: 'countryId', message: `país desconhecido: ${v.countryId}` }); continue; }
      if (partyData.has(v.countryId)) issues.push({ source: s.source, path: 'countryId', message: `partidos duplicados para ${v.countryId}` });
      checkUnique(v.parties.map((p) => p.id), s.source, 'partido', issues);
      const sum = v.parties.reduce((a, p) => a + p.share, 0);
      if (sum < 0.5 || sum > 1.05) issues.push({ source: s.source, path: 'parties', message: `soma das votações fora de [0,5; 1,05]: ${sum.toFixed(2)}` });
      for (const p of v.parties) if (p.factions && Math.abs(p.factions.reduce((a, f) => a + f.weight, 0) - 1) > 0.02) issues.push({ source: s.source, path: `${p.id}.factions`, message: 'pesos das facções devem somar 1' });
      partyData.set(v.countryId, v);
    }
    for (const [cid, rs] of Object.entries(subnational.countries)) {
      const src = bundle.subnational.source;
      if (!countryById.has(cid)) { issues.push({ source: src, path: cid, message: `país desconhecido: ${cid}` }); continue; }
      checkUnique(rs.map((r) => r.id), src, `região de ${cid}`, issues);
      const sum = rs.reduce((a, r) => a + r.populationShare, 0);
      if (Math.abs(sum - 1) > 0.02) issues.push({ source: src, path: cid, message: `populações somam ${sum.toFixed(3)} (≠ 1)` });
      if (rs.some((r) => r.electors !== undefined) && rs.some((r) => r.electors === undefined)) issues.push({ source: src, path: cid, message: 'delegados: ou todas as regiões têm, ou nenhuma' });
    }
    for (const def of countries) {
      const regime = regimes.get(def.regime)!;
      const pd = partyData.get(def.id);
      partiesByCountry.set(def.id, pd
        ? pd.parties.map((p) => ({ id: `${def.id}.${p.id}`, localId: p.id, countryId: def.id, name: p.name, short: p.short, ideology: p.ideology, share: p.share, factions: p.factions ?? [], isolated: p.isolated ?? false, generated: false }))
        : generateParties(def, regime, electionBalance, world.contentSeed));
      const rs = subnational.countries[def.id];
      regionsByCountry.set(def.id, rs ? rs.map((r) => ({ ...r, electors: r.electors ?? null })) : generateRegions(def, electionBalance, world.contentSeed));
      leaderSelectionByCountry.set(def.id, pd?.leaderSelection ?? defaultLeaderSelection(regime));
      if (def.executiveElectoral === 'electoral_college' && !regionsByCountry.get(def.id)!.every((r) => r.electors !== null)) {
        issues.push({ source: 'countries', path: def.id, message: 'colégio eleitoral exige delegados em todas as regiões (data/countries/subnational.json)' });
      }
    }
  }

  if (issues.length > 0) throw new DataValidationError(issues);

  const goods = [...goodsFile.goods].sort((a, b) => a.id.localeCompare(b.id));
  const cultureByCountry = new Map(countries.map((c) => [c.id, cultureMap.countries[c.id] ?? cultureMap.regionDefaults[c.region]!]));
  const dataHash = hashValue({
    world, regions: regionsFile, regimes: [...regimes.values()], countries, organizations, goods, economyBalance, popsFile, groupsFile, budgetFile,
    characterBalance, favorBalance, officeBalance, playerBalance, electionBalance, legislatureBalance, catalog, offices: officesFile, actions: actionsFile, traits: traitsFileC, roles: rolesFile, cultures: [...cultures.values()], cultureMap,
    cast: [...castPacks.entries()], parties: [...partiesByCountry.entries()], subnationalRegions: [...regionsByCountry.entries()],
  });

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
    balance: { economy: economyBalance, characters: characterBalance, favors: favorBalance, offices: officeBalance, player: playerBalance, elections: electionBalance!, legislature: legislatureBalance! },
    policies: new Map(catalog!.policies.map((x) => [x.id, x])),
    policyList: [...catalog!.policies].sort((a, b) => (a.id < b.id ? -1 : 1)),
    policyAreas: catalog!.areas,
    sectors: groupsFile.groups.map((g) => ({ id: g.id, name: g.name, roles: g.roles })),
    pops: popsFile,
    groups: groupsFile.groups,
    groupById: new Map(groupsFile.groups.map((g) => [g.id, g])),
    budget: budgetFile,
    partiesByCountry, regionsByCountry, leaderSelectionByCountry,
    offices: officeMap,
    officeByRole: new Map(officesFile.offices.map((o) => [o.role, o])),
    agendaActions: new Map(actionsFile.actions.map((a) => [a.id, a])),
    traits: traitMap,
    ambitions: ambitionsFile.ambitions.map((a) => a.id),
    roles: roleMap,
    nameCultures: cultures,
    cultureByCountry,
    castPacks,
    dataHash,
  };
}
