/**
 * Calendário do jogo: 1 turno = 1 semana; o ano de jogo tem `weeksPerYear` semanas
 * (52 por padrão). O mês é derivado da semana. Simplificação deliberada: não há
 * anos bissextos nem semana 53 — o calendário de jogo é estável e determinístico.
 */
export interface StartDate { year: number; week: number }

export interface GameDate {
  turn: number;
  year: number;
  /** 1..weeksPerYear */
  week: number;
  /** 1..12 */
  month: number;
}

export function turnToDate(start: StartDate, turn: number, weeksPerYear = 52): GameDate {
  const abs = start.week - 1 + turn;
  const year = start.year + Math.floor(abs / weeksPerYear);
  const week = (((abs % weeksPerYear) + weeksPerYear) % weeksPerYear) + 1;
  return { turn, year, week, month: weekToMonth(week, weeksPerYear) };
}

/** Primeira semana do mês indicado. */
export function monthToWeek(month: number, weeksPerYear = 52): number {
  return Math.floor(((month - 1) * weeksPerYear) / 12) + 1;
}

/** Mês ao qual a semana pertence (inverso exato de monthToWeek). */
export function weekToMonth(week: number, weeksPerYear = 52): number {
  for (let m = 12; m > 1; m--) if (monthToWeek(m, weeksPerYear) <= week) return m;
  return 1;
}

/** Turno da primeira semana de (ano, mês). Pode ser negativo (passado). */
export function dateToTurn(start: StartDate, year: number, month: number, weeksPerYear = 52): number {
  const week = monthToWeek(month, weeksPerYear);
  return (year - start.year) * weeksPerYear + (week - start.week);
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export function formatDate(d: GameDate): string {
  return `${MESES[d.month - 1]}/${d.year} (sem. ${d.week})`;
}
