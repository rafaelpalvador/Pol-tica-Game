/**
 * Geração estruturada (SPEC §4.2): preenche, de forma determinística, os campos
 * que os dados não trazem. Países A vêm quase completos do arquivo profundo;
 * B e C são derivados do arquétipo do regime + médias regionais + semente de
 * conteúdo do país. O resultado é idêntico em toda partida.
 */
import { clamp, round } from '../core/math.ts';
import { deriveRng } from '../core/rng.ts';
import { NON_POPULAR_SYSTEMS, type Checks } from '../schema/common.ts';
import type {
  CountryDef, DeepCountry, ElectionCycleDef, EconomyInput, ResolvedChamber, ResolvedOffice, WorldTableRow,
} from '../schema/country.ts';
import type { RegimeDef } from '../schema/regime.ts';
import type { RegionDef, WorldConfig } from '../schema/world.ts';

/** Lei do cubo de Taagepera: tamanho típico da câmara baixa ≈ população^(1/3). */
export function cubeRootSeats(populationM: number): number {
  return clamp(Math.round(Math.cbrt(populationM * 1e6)), 15, 700);
}

function jitter(rng: ReturnType<typeof deriveRng>, base: number, spread: number, min: number, max: number, digits = 3): number {
  return round(clamp(base + rng.range(-spread, spread), min, max), digits);
}

function generateChecks(regime: RegimeDef, rng: ReturnType<typeof deriveRng>): Checks {
  const c = regime.defaultChecks;
  return {
    centralBankIndependence: jitter(rng, c.centralBankIndependence, 0.08, 0, 1, 2),
    judiciaryAutonomy: jitter(rng, c.judiciaryAutonomy, 0.08, 0, 1, 2),
    pressFreedom: jitter(rng, c.pressFreedom, 0.08, 0, 1, 2),
    militaryCivilianControl: jitter(rng, c.militaryCivilianControl, 0.08, 0, 1, 2),
    federalism: jitter(rng, c.federalism, 0.08, 0, 1, 2),
    partyDiscipline: jitter(rng, c.partyDiscipline, 0.08, 0, 1, 2),
  };
}

function generateEconomy(row: WorldTableRow, regime: RegimeDef, region: RegionDef, rng: ReturnType<typeof deriveRng>): EconomyInput {
  const gdpPerCapitaK = row.gdpUsdBn / row.populationM; // milhares de US$
  const highIncome = gdpPerCapitaK >= 30;
  const lowIncome = gdpPerCapitaK < 4;
  const autocracyPenalty = regime.family === 'autocracy' ? 1.5 : regime.family === 'hybrid' ? 1.25 : 1;
  const inflation = jitter(rng, region.inflation * autocracyPenalty, region.inflation * 0.4, -0.01, 5, 3);
  const inflationTarget = highIncome ? 0.02 : lowIncome ? 0.05 : 0.03;
  const potentialGrowth = jitter(rng, highIncome ? Math.min(region.potentialGrowth, 0.02) : region.potentialGrowth, 0.01, -0.01, 0.09, 3);
  return {
    gdpUsdBn: row.gdpUsdBn,
    debtToGdp: jitter(rng, region.debtToGdp, region.debtToGdp * 0.35, 0.05, 3, 2),
    inflation,
    inflationTarget,
    policyRate: round(clamp(0.015 + Math.max(inflation, inflationTarget), 0, 2), 3),
    unemployment: jitter(rng, region.unemployment, region.unemployment * 0.3, 0.01, 0.45, 3),
    gini: jitter(rng, region.gini, 0.04, 0.2, 0.7, 3),
    potentialGrowth,
    primaryBalance: jitter(rng, region.primaryBalance, 0.015, -0.12, 0.12, 3),
    popGrowth: jitter(rng, region.popGrowth, 0.004, -0.03, 0.05, 4),
  };
}

function resolveChamber(
  spec: RegimeDef['legislature']['lower'],
  override: DeepCountry['legislature']['lower'] | undefined,
  defaultSeats: number,
): ResolvedChamber {
  return {
    name: override?.name ?? spec.name,
    seats: override?.seats ?? defaultSeats,
    electoral: override?.electoral ?? spec.electoral,
    termYears: override?.termYears !== undefined ? override.termYears : spec.termYears,
    fixedTerm: override?.fixedTerm ?? spec.fixedTerm,
  };
}

const POPULAR_EXECUTIVE = new Set(['eleicao_direta']);

export function resolveCountry(
  row: WorldTableRow,
  deep: DeepCountry | undefined,
  regime: RegimeDef,
  region: RegionDef,
  world: WorldConfig,
): CountryDef {
  const generated: string[] = [];
  const rng = (topic: string) => deriveRng(world.contentSeed, 'country', row.id, topic);

  // --- Executivo -----------------------------------------------------
  const headOfState: ResolvedOffice = deep?.headOfState ?? { ...regime.headOfState };
  const hogSpec = deep?.headOfGovernment ?? regime.headOfGovernment;
  const headOfGovernment: ResolvedOffice | null = hogSpec.sameAsHeadOfState
    ? null
    : { title: hogSpec.title, selection: hogSpec.selection, termYears: hogSpec.termYears };

  // --- Legislativo ---------------------------------------------------
  const lowerSeatsDefault = cubeRootSeats(deep?.populationM ?? row.populationM);
  if (!deep?.legislature.lower.seats) generated.push('legislature.lower.seats');
  const lower = resolveChamber(regime.legislature.lower, deep?.legislature.lower, lowerSeatsDefault);
  let upper: ResolvedChamber | null = null;
  const upperSpec = regime.legislature.upper;
  if (upperSpec || deep?.legislature.upper) {
    const base = upperSpec ?? { name: 'Câmara Alta', electoral: 'indirect' as const, termYears: null, fixedTerm: false };
    if (!deep?.legislature.upper?.seats) generated.push('legislature.upper.seats');
    upper = resolveChamber(base, deep?.legislature.upper, Math.max(10, Math.round(lower.seats * 0.3)));
  }

  // --- Freios, normas, economia ---------------------------------------
  const checks = deep?.checks ?? generateChecks(regime, rng('checks'));
  if (!deep) generated.push('checks');
  const norms = deep?.norms ?? [...regime.defaultNorms];
  const economy = deep?.economy ?? generateEconomy(row, regime, region, rng('economy'));
  if (!deep) generated.push('economy');

  // --- Calendário eleitoral --------------------------------------------
  const elections: ElectionCycleDef[] = [];
  const cal = deep?.calendar ?? {};
  const calRng = rng('calendar');
  const startYear = world.start.year;
  const addCycle = (
    id: ElectionCycleDef['id'], system: ElectionCycleDef['system'], termYears: number | null,
    fixedTerm: boolean, given: { last: number; month: number; staggerYears?: number } | undefined,
    staggerYears?: number,
  ) => {
    if (termYears === null) return;
    if (NON_POPULAR_SYSTEMS.has(system) && id !== 'headOfState' && id !== 'upper') return;
    const intervalYears = given?.staggerYears ?? staggerYears ?? termYears;
    let lastYear: number; let month: number;
    if (given) { lastYear = given.last; month = given.month; } else {
      // Última eleição em algum ano do intervalo anterior ao início, sem atrasar.
      lastYear = startYear - 1 - calRng.int(0, Math.max(0, Math.ceil(intervalYears) - 1));
      month = calRng.int(1, 12);
      generated.push(`elections.${id}`);
    }
    elections.push({ id, system, termYears, intervalYears, lastYear, month, fixedTerm });
  };

  const executiveElectoral = deep?.executiveElectoral ?? regime.executiveElectoral;
  if (POPULAR_EXECUTIVE.has(headOfState.selection) || executiveElectoral === 'electoral_college') {
    addCycle('executive', executiveElectoral, headOfState.termYears, true, cal.executive);
  } else if (headOfGovernment && POPULAR_EXECUTIVE.has(headOfGovernment.selection)) {
    addCycle('executive', executiveElectoral, headOfGovernment.termYears, true, cal.executive);
  }
  if (headOfState.selection === 'eleicao_indireta' && executiveElectoral !== 'electoral_college' && headOfState.termYears) {
    addCycle('headOfState', 'indirect', headOfState.termYears, true, cal.headOfState);
  }
  if (lower.electoral !== 'appointed' && lower.electoral !== 'party_selectorate') {
    addCycle('lower', lower.electoral, lower.termYears, lower.fixedTerm, cal.lower, deep?.legislature.lower.staggerYears);
  } else if (lower.electoral === 'party_selectorate' && lower.termYears) {
    addCycle('lower', 'party_selectorate', lower.termYears, true, cal.lower);
  }
  if (upper && upper.electoral !== 'appointed' && upper.termYears) {
    addCycle('upper', upper.electoral, upper.termYears, upper.fixedTerm, cal.upper, deep?.legislature.upper?.staggerYears);
  }
  if (regime.selectorate?.cycleYears) {
    addCycle('selectorate', 'party_selectorate', regime.selectorate.cycleYears, true, cal.selectorate);
  }

  return {
    id: row.id,
    name: deep?.name ?? row.name,
    region: row.region,
    lod: deep ? 'A' : row.lod,
    unMember: row.unMember ?? true,
    regime: regime.id,
    capital: deep?.capital ?? null,
    currency: deep?.currency ?? null,
    federal: deep?.federal ?? false,
    populationM: deep?.populationM ?? row.populationM,
    headOfState,
    headOfGovernment,
    viceHeadOfState: deep?.viceHeadOfState !== undefined ? deep.viceHeadOfState : regime.viceHeadOfState ?? null,
    heirRule: deep?.heirRule ?? regime.heirRule ?? null,
    officeOverrides: regime.officeOverrides ?? {},
    executiveElectoral,
    reelectionLimit: deep?.reelectionLimit !== undefined ? deep.reelectionLimit : regime.executive.reelectionLimit,
    confidence: deep?.confidence ?? regime.executive.confidence,
    legislature: { lower, upper },
    checks,
    norms,
    structuralTraits: deep?.structuralTraits ?? [],
    economy,
    elections,
    generated,
  };
}
