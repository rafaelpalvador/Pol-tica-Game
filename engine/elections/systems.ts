/**
 * Sistemas eleitorais da SPEC §12.2 como funções puras: recebem votos
 * (números) e devolvem cadeiras/vencedores. Sem estado, sem acaso — o
 * motor decide os votos (vote.ts) e estas funções aplicam as regras.
 * Empates são decididos por votos e depois pelo id (determinístico).
 */

export type Votes = Readonly<Record<string, number>>;
export type Seats = Record<string, number>;

const total = (v: Votes) => Object.values(v).reduce((a, b) => a + Math.max(0, b), 0);
const byVotesThenId = (v: Votes) => (a: string, b: string) => (v[b]! - v[a]!) || (a < b ? -1 : a > b ? 1 : 0);

/** Ordena candidatos do mais ao menos votado. */
export function ranking(votes: Votes): string[] {
  return Object.keys(votes).sort(byVotesThenId(votes));
}

/** Maioria simples (FPTP): o mais votado leva. */
export function plurality(votes: Votes): string | null {
  return ranking(votes)[0] ?? null;
}

/** Partidos que passam na cláusula de barreira (fração dos votos válidos). */
export function passThreshold(votes: Votes, threshold: number): Votes {
  const t = total(votes);
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(votes)) if (t > 0 && v / t >= threshold && v > 0) out[k] = v;
  return out;
}

/**
 * Médias mais altas: D'Hondt (divisores 1, 2, 3…) ou Sainte-Laguë (1, 3, 5…).
 * A cláusula de barreira é aplicada antes da distribuição.
 */
export function highestAverages(votes: Votes, seats: number, method: 'dhondt' | 'sainte_lague' = 'dhondt', threshold = 0): Seats {
  const eligible = passThreshold(votes, threshold);
  const out: Seats = Object.fromEntries(Object.keys(votes).map((k) => [k, 0]));
  const ids = Object.keys(eligible).sort();
  if (!ids.length || seats <= 0) return out;
  const div = (n: number) => (method === 'dhondt' ? n + 1 : 2 * n + 1);
  for (let s = 0; s < seats; s++) {
    let best = ids[0]!; let bestQ = -1;
    for (const id of ids) {
      const q = eligible[id]! / div(out[id]!);
      if (q > bestQ + 1e-12 || (Math.abs(q - bestQ) <= 1e-12 && (eligible[id]! > eligible[best]! || (eligible[id] === eligible[best] && id < best)))) { best = id; bestQ = q; }
    }
    out[best]!++;
  }
  return out;
}

/** Maiores restos (cota Hare): reparte cadeiras/pesos de forma proporcional. */
export function largestRemainder(weights: Votes, seats: number): Seats {
  const t = total(weights);
  const out: Seats = Object.fromEntries(Object.keys(weights).map((k) => [k, 0]));
  if (t <= 0 || seats <= 0) return out;
  const rema: Array<[string, number]> = [];
  let used = 0;
  for (const [k, w] of Object.entries(weights)) {
    const q = (Math.max(0, w) / t) * seats;
    out[k] = Math.floor(q); used += out[k]!;
    rema.push([k, q - Math.floor(q)]);
  }
  rema.sort((a, b) => (b[1] - a[1]) || ((weights[b[0]] ?? 0) - (weights[a[0]] ?? 0)) || (a[0] < b[0] ? -1 : 1));
  for (let i = 0; used < seats; i++, used++) out[rema[i % rema.length]![0]]!++;
  return out;
}

export interface RoundResult { winner: string | null; rounds: Votes[] }

/**
 * Dois turnos: maioria absoluta no 1º turno, senão os dois primeiros vão ao
 * 2º turno. `runoff(a, b)` devolve os votos do segundo turno (o motor
 * recalcula as preferências com só dois nomes na urna).
 */
export function twoRound(first: Votes, runoff: (a: string, b: string) => Votes, majority = 0.5): RoundResult {
  const order = ranking(first);
  if (order.length <= 1) return { winner: order[0] ?? null, rounds: [first] };
  const t = total(first);
  if (t > 0 && first[order[0]!]! / t > majority) return { winner: order[0]!, rounds: [first] };
  const second = runoff(order[0]!, order[1]!);
  return { winner: plurality(second), rounds: [first, second] };
}

/**
 * Voto preferencial (instant runoff): elimina o último colocado e recalcula
 * as preferências entre os que restam até alguém ter maioria.
 */
export function instantRunoff(candidates: readonly string[], votesAmong: (remaining: readonly string[]) => Votes): RoundResult {
  let remaining = [...candidates].sort();
  const rounds: Votes[] = [];
  while (remaining.length > 0) {
    const v = votesAmong(remaining);
    rounds.push(v);
    const order = ranking(v);
    const t = total(v);
    if (order.length === 1 || (t > 0 && v[order[0]!]! / t > 0.5)) return { winner: order[0]!, rounds };
    const loser = order[order.length - 1]!;
    remaining = remaining.filter((c) => c !== loser);
  }
  return { winner: null, rounds };
}

/** Soma vitórias distritais (cada distrito elege um, por maioria simples). */
export function districtPlurality(districts: readonly Votes[]): Seats {
  const out: Seats = {};
  for (const d of districts) {
    for (const k of Object.keys(d)) out[k] ??= 0;
    const w = plurality(d);
    if (w) out[w]!++;
  }
  return out;
}

/** Distritos em dois turnos (Assembleia francesa). */
export function districtTwoRound(districts: readonly Votes[], runoff: (district: number, a: string, b: string) => Votes): Seats {
  const out: Seats = {};
  districts.forEach((d, i) => {
    for (const k of Object.keys(d)) out[k] ??= 0;
    const r = twoRound(d, (a, b) => runoff(i, a, b));
    if (r.winner) out[r.winner]!++;
  });
  return out;
}

/** Lista proporcional por distrito (cada distrito com sua magnitude); cláusula nacional. */
export function listPR(districts: ReadonlyArray<{ votes: Votes; magnitude: number }>, method: 'dhondt' | 'sainte_lague', nationalThreshold = 0): Seats {
  const national: Record<string, number> = {};
  for (const d of districts) for (const [k, v] of Object.entries(d.votes)) national[k] = (national[k] ?? 0) + v;
  const pass = new Set(Object.keys(passThreshold(national, nationalThreshold)));
  const out: Seats = Object.fromEntries(Object.keys(national).map((k) => [k, 0]));
  for (const d of districts) {
    const v = Object.fromEntries(Object.entries(d.votes).filter(([k]) => pass.has(k)));
    for (const [k, s] of Object.entries(highestAverages(v, d.magnitude, method))) out[k]! += s;
  }
  return out;
}

/**
 * Misto com compensação (MMP): o total proporcional se calcula pelo voto de
 * lista. Com `overhang` (modelo clássico, Nova Zelândia), cada partido recebe
 * o maior entre a cota e os distritos que ganhou e as sobras aumentam a
 * câmara; sem ele (Alemanha desde 2023), vale só a cota proporcional e
 * distritos excedentes não dão cadeira.
 */
export function mixedMemberProportional(listVotes: Votes, districtWins: Seats, totalSeats: number, threshold: number, method: 'dhondt' | 'sainte_lague' = 'sainte_lague', overhang = true): Seats {
  const prop = highestAverages(listVotes, totalSeats, method, threshold);
  const out: Seats = {};
  for (const k of new Set([...Object.keys(prop), ...Object.keys(districtWins)])) out[k] = overhang ? Math.max(prop[k] ?? 0, districtWins[k] ?? 0) : prop[k] ?? 0;
  return out;
}

/** Misto paralelo (Japão, Rússia): distritos e lista somam-se sem compensação. */
export function parallelMixed(districtWins: Seats, listVotes: Votes, listSeats: number, threshold: number, method: 'dhondt' | 'sainte_lague' = 'dhondt'): Seats {
  const list = highestAverages(listVotes, listSeats, method, threshold);
  const out: Seats = {};
  for (const k of new Set([...Object.keys(list), ...Object.keys(districtWins)])) out[k] = (list[k] ?? 0) + (districtWins[k] ?? 0);
  return out;
}

export interface CollegeResult { winner: string | null; electors: Seats; majority: number; byState: Record<string, string> }

/** Colégio eleitoral: o mais votado de cada estado leva todos os delegados; vence quem passa da metade. */
export function electoralCollege(states: ReadonlyArray<{ id: string; electors: number; votes: Votes }>): CollegeResult {
  const electors: Seats = {};
  const byState: Record<string, string> = {};
  let all = 0;
  for (const s of states) {
    all += s.electors;
    for (const k of Object.keys(s.votes)) electors[k] ??= 0;
    const w = plurality(s.votes);
    if (w) { electors[w]! += s.electors; byState[s.id] = w; }
  }
  const majority = Math.floor(all / 2) + 1;
  const top = ranking(electors)[0] ?? null;
  return { winner: top && electors[top]! >= majority ? top : null, electors, majority, byState };
}

export interface PartyPosition { id: string; seats: number; position: number; isolated?: boolean }
export interface CoalitionResult { formateur: string | null; parties: string[]; seats: number; majority: boolean }

/**
 * Eleição indireta parlamentar: o maior partido tenta a menor coalizão
 * vencedora ideologicamente contígua (Axelrod) que o inclua. Sem maioria
 * possível, governa em minoria.
 */
export function formCoalition(parties: readonly PartyPosition[], totalSeats: number): CoalitionResult {
  const all = parties.filter((p) => p.seats > 0);
  if (!all.length) return { formateur: null, parties: [], seats: 0, majority: false };
  // Partidos isolados (cordão sanitário) não entram em coalizões alheias.
  const formateur = [...all].sort((a, b) => b.seats - a.seats || (a.id < b.id ? -1 : 1))[0]!;
  const ps = all.filter((p) => !p.isolated || p.id === formateur.id).sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1));
  const need = Math.floor(totalSeats / 2) + 1;
  if (formateur.seats >= need) return { formateur: formateur.id, parties: [formateur.id], seats: formateur.seats, majority: true };
  const fi = ps.indexOf(formateur);
  let best: { from: number; to: number; seats: number; span: number; n: number } | null = null;
  for (let from = 0; from <= fi; from++) {
    for (let to = fi; to < ps.length; to++) {
      const seats = ps.slice(from, to + 1).reduce((a, p) => a + p.seats, 0);
      if (seats < need) continue;
      const span = ps[to]!.position - ps[from]!.position, n = to - from + 1;
      if (!best || n < best.n || (n === best.n && seats < best.seats) || (n === best.n && seats === best.seats && span < best.span)) best = { from, to, seats, span, n };
      break; // alargar mais à direita só piora
    }
  }
  if (!best) return { formateur: formateur.id, parties: [formateur.id], seats: formateur.seats, majority: false };
  const members = ps.slice(best.from, best.to + 1).map((p) => p.id);
  return { formateur: formateur.id, parties: members, seats: best.seats, majority: true };
}

/** Seletorado (partido único, junta, família real): o de maior apoio entre os eleitores internos. */
export function selectorate(support: Votes): string | null {
  return plurality(support);
}

/** Número efetivo de partidos (Laakso–Taagepera). */
export function effectiveNumberOfParties(shares: Votes): number {
  const t = total(shares);
  if (t <= 0) return 0;
  const s = Object.values(shares).reduce((a, v) => a + (v / t) ** 2, 0);
  return s > 0 ? 1 / s : 0;
}

/** Índice de desproporcionalidade de Gallagher (votos × cadeiras, em %). */
export function gallagher(votes: Votes, seats: Votes): number {
  const tv = total(votes), ts = total(seats);
  if (tv <= 0 || ts <= 0) return 0;
  let sum = 0;
  for (const k of new Set([...Object.keys(votes), ...Object.keys(seats)])) sum += (((votes[k] ?? 0) / tv) * 100 - ((seats[k] ?? 0) / ts) * 100) ** 2;
  return Math.sqrt(sum / 2);
}
