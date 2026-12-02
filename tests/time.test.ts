import { describe, expect, it } from 'vitest';
import { dateToTurn, turnToDate } from '../engine/index.ts';

const start = { year: 2027, week: 1 };

describe('calendário', () => {
  it('turno 0 é a 1ª semana de janeiro de 2027', () => {
    expect(turnToDate(start, 0)).toEqual({ turn: 0, year: 2027, week: 1, month: 1 });
  });

  it('52 turnos = 1 ano', () => {
    expect(turnToDate(start, 52)).toMatchObject({ year: 2028, week: 1, month: 1 });
    expect(turnToDate(start, 51)).toMatchObject({ year: 2027, week: 52, month: 12 });
  });

  it('dateToTurn e turnToDate são inversos no mês', () => {
    for (let y = 2027; y < 2035; y++) {
      for (let m = 1; m <= 12; m++) {
        const t = dateToTurn(start, y, m);
        expect(turnToDate(start, t)).toMatchObject({ year: y, month: m });
      }
    }
  });

  it('todo mês tem pelo menos 4 semanas', () => {
    const counts = new Array(12).fill(0);
    for (let t = 0; t < 52; t++) counts[turnToDate(start, t).month - 1]++;
    for (const c of counts) expect(c).toBeGreaterThanOrEqual(4);
  });
});
