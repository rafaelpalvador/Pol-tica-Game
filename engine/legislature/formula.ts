/**
 * Fórmula de voto do parlamentar (SPEC §13.2), em funções puras:
 *
 *   U_i(b) = Σ_k w_k(i)·F_k(i,b) − w_risk(i)·F_risk(i,b) + C_i(b) + ε_i
 *   P(sim) = sigmoid((U_i − θ) / τ); abstém se |U_i − θ| < banda; ausente com P(ausência)
 *
 * Todos os F ∈ [−1, +1]. Os pesos-base vêm de data/balance/legislature.json;
 * o do partido escala com a disciplina do país; os traços multiplicam
 * (voteWeights) e tudo é renormalizado para somar 1.
 */
import { clamp } from '../core/math.ts';
import type { Rng } from '../core/rng.ts';
import { IDEOLOGY_AXES, type Ideology, type TraitDef } from '../schema/characters.ts';
import type { LegislatureBalance } from '../schema/legislature.ts';
import type { VoteChoice } from '../state/types.ts';

export const TERMS = ['ideo', 'base', 'party', 'group', 'favor', 'gov', 'media', 'risk'] as const;
export type Term = (typeof TERMS)[number];
export type Weights = Record<Term, number>;
export type AxisWeights = Ideology;

/** Pesos do parlamentar: base do país, disciplina, traços; soma 1. */
export function voterWeights(b: LegislatureBalance, discipline: number, traits: readonly (TraitDef | undefined)[]): Weights {
  const w = { ...b.weights } as Weights;
  w.party *= (discipline / b.disciplineReference) ** b.disciplineExponent;
  for (const t of traits) for (const [k, m] of Object.entries(t?.voteWeights ?? {})) w[k as Term] *= m;
  const s = TERMS.reduce((a, k) => a + w[k], 0);
  for (const k of TERMS) w[k] = s > 0 ? w[k] / s : 0;
  return w;
}

/** Desvio do ruído de voto: maior para impulsivos, menor para cautelosos (noiseMultiplier dos traços). */
export function voterSigma(b: LegislatureBalance, traits: readonly (TraitDef | undefined)[]): number {
  return traits.reduce((a, t) => a * (t?.noiseMultiplier ?? 1), b.noise.sigma);
}

function dist(a: Ideology, c: Ideology, w: AxisWeights): number {
  let s = 0;
  for (const ax of IDEOLOGY_AXES) s += Math.abs(a[ax] - c[ax]) * w[ax];
  return s;
}

/**
 * Ganho espacial de um projeto para quem tem o ideal `ideal`: quanto ele
 * aproxima (+) ou afasta (−) a posição do país do ideal. Sem `scale`, é
 * relativo ao tamanho do deslocamento (só a direção importa); com `scale`
 * (o deslocamento de uma "reforma grande"), projetos pequenos pesam pouco.
 * Sempre em [−1, +1].
 */
export function spatialGain(ideal: Ideology, sq: Ideology, next: Ideology, w: AxisWeights, scale?: number): number {
  const shift = dist(sq, next, w);
  if (shift < 1e-9) return 0;
  return clamp((dist(ideal, sq, w) - dist(ideal, next, w)) / (scale ?? shift), -1, 1);
}

/** O que o projeto é, visto de fora (igual para todos os parlamentares). */
export interface BillContext {
  sq: Ideology;
  next: Ideology;
  axisWeights: AxisWeights;
  /** Deslocamento de uma "reforma grande" (escala do termo ideológico). */
  shiftScale: number;
  /** 0–1 */
  salience: number;
  /** Opinião pública sobre o projeto (−1…+1). */
  publicOpinion: number;
  /** Efeito do projeto em cada setor (−1…+1). */
  sectorPositions: Readonly<Record<string, number>>;
  /** + aumenta a fiscalização, − afrouxa. */
  oversight: number;
  /** Posição do governo: +1 apoia, −1 combate, 0 neutro. */
  govStance: number;
}

/** O parlamentar (independe do projeto). */
export interface VoterProfile {
  ideal: Ideology;
  /** Ideal da base eleitoral (eleitores do partido / distrito). */
  baseIdeal: Ideology;
  weights: Weights;
  sigma: number;
  /** Disciplina efetiva: lealdade ao líder × expectativa de punição (0–1); a disciplina do país já está no peso. */
  discipline: number;
  groupDependence: Readonly<Record<string, number>>;
  /** Patronagem recebida (cargos, verbas), já com decaimento; 0…max. */
  patronage: number;
  /** Exposição à opinião pública (líderes e cadeiras disputadas, mais). */
  exposure: number;
  /** Rabo preso (+) ou ficha limpa (−). */
  riskExposure: number;
  /** 1…1,5: cresce perto da eleição. */
  proximity: number;
}

/** O que muda para este parlamentar neste projeto. */
export interface VoterBillContext {
  /** Orientação do partido (−1, 0, +1). */
  orientation: number;
  /** Soma assinada dos favores cobrados para este voto (+ sim, − não), já com rancor. */
  favor: number;
  favorSaturation: number;
  /** Kompromat (M12): força × direção exigida. */
  coercion: number;
  /** Multiplicador da exposição (pressão de base/mídia dirigida). */
  pressure: number;
}

export function voteTerms(v: VoterProfile, b: BillContext, c: VoterBillContext): Record<Term, number> {
  return {
    ideo: spatialGain(v.ideal, b.sq, b.next, b.axisWeights, b.shiftScale),
    base: clamp(spatialGain(v.baseIdeal, b.sq, b.next, b.axisWeights, b.shiftScale) * v.proximity, -1, 1),
    party: clamp(c.orientation * v.discipline, -1, 1),
    group: groupTerm(v.groupDependence, b.sectorPositions),
    favor: clamp(c.favor / c.favorSaturation, -1, 1),
    gov: clamp(Math.min(1, v.patronage) * b.govStance, -1, 1),
    media: clamp(b.salience * b.publicOpinion * v.exposure * c.pressure, -1, 1),
    risk: clamp(v.riskExposure * b.oversight, -1, 1),
  };
}

function groupTerm(dep: Readonly<Record<string, number>>, pos: Readonly<Record<string, number>>): number {
  let s = 0, d = 0;
  for (const [k, x] of Object.entries(dep)) { d += x; s += x * (pos[k] ?? 0); }
  return d > 0 ? clamp(s / d, -1, 1) : 0;
}

/** Utilidade sem o ruído. */
export function utility(v: VoterProfile, b: BillContext, c: VoterBillContext): number {
  const f = voteTerms(v, b, c);
  let u = 0;
  for (const k of TERMS) u += (k === 'risk' ? -1 : 1) * v.weights[k] * f[k];
  return u + clamp(c.coercion, -1.5, 1.5);
}

export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/** Sorteia o voto. */
export function decide(u: number, theta: number, sigma: number, d: LegislatureBalance['decision'], rng: Rng): VoteChoice {
  if (rng.chance(d.absence)) return 'absent';
  const x = u + (sigma > 0 ? rng.normal(0, sigma) : 0) - theta;
  if (Math.abs(x) < d.abstentionBand) return 'abstain';
  return rng.chance(sigmoid(x / d.tau)) ? 'yes' : 'no';
}

/** Probabilidade esperada de "sim" (para o placar projetado; sem sorteio). */
export function expectedYes(u: number, theta: number, sigma: number, d: LegislatureBalance['decision']): number {
  return (1 - d.absence) * sigmoid((u - theta) / Math.max(1e-6, d.tau + sigma));
}
