import { describe, expect, it } from 'vitest';
import { createWorld, dateToTurn, Phase, Simulation, type SimSystem } from '../engine/index.ts';
import { realRegistry } from './helpers.ts';

const reg = realRegistry();
const start = reg.world.start;

function electionsOf(sim: Simulation, turns: number) {
  const out: Array<{ turn: number; country: string; cycle: string }> = [];
  sim.run(turns, (r) => {
    for (const e of r.events) if (e.type === 'election.due') out.push({ turn: e.turn, country: e.countryId!, cycle: String(e.data.cycle) });
  });
  return out;
}

describe('motor de turnos', () => {
  it('cria o mundo inteiro no turno 0', () => {
    const w = createWorld(reg, { seed: 's' });
    expect(Object.keys(w.countries)).toHaveLength(reg.countries.length);
    expect(w.turn).toBe(0);
    expect(w.dataHash).toBe(reg.dataHash);
  });

  it('cada step avança uma semana', () => {
    const sim = new Simulation(reg, createWorld(reg));
    const r = sim.step();
    expect(r.turn).toBe(0);
    expect(sim.world.turn).toBe(1);
    expect(sim.date).toMatchObject({ year: 2027, week: 2 });
  });

  it('agenda eleições reais nas datas certas', () => {
    const sim = new Simulation(reg, createWorld(reg));
    const el = electionsOf(sim, 52 * 5);
    const at = (c: string, cycle: string) => el.filter((e) => e.country === c && e.cycle === cycle).map((e) => e.turn);
    expect(at('FRA', 'executive')).toEqual([dateToTurn(start, 2027, 4)]);
    expect(at('ARG', 'executive')).toEqual([dateToTurn(start, 2027, 10), dateToTurn(start, 2031, 10)]);
    expect(at('BRA', 'executive')).toEqual([dateToTurn(start, 2030, 10)]);
    expect(at('USA', 'executive')).toEqual([dateToTurn(start, 2028, 11)]);
    expect(at('USA', 'lower')).toEqual([dateToTurn(start, 2028, 11), dateToTurn(start, 2030, 11)]);
    expect(at('CHN', 'selectorate')).toEqual([dateToTurn(start, 2027, 10)]);
    expect(at('GBR', 'lower')).toEqual([dateToTurn(start, 2029, 7)]);
    expect(at('SAU', 'executive')).toEqual([]);
  });

  it('todo país com ciclo eleitoral tem eleição dentro de um intervalo', () => {
    const sim = new Simulation(reg, createWorld(reg));
    const maxInterval = Math.max(...Object.values(sim.world.countries).flatMap((c) => c.elections.map((e) => e.intervalWeeks)));
    const el = electionsOf(sim, maxInterval);
    for (const c of Object.values(sim.world.countries)) {
      for (const cyc of c.elections) expect(el.some((e) => e.country === c.id && e.cycle === cyc.id), `${c.id}.${cyc.id}`).toBe(true);
    }
  });

  it('sistemas rodam na ordem das fases, independente da ordem de registro', () => {
    const order: string[] = [];
    const mk = (id: string, phase: Phase): SimSystem => ({ id, phase, run: () => { order.push(id); } });
    const sim = new Simulation(reg, createWorld(reg), {
      systems: [mk('c', Phase.Calendar), mk('a', Phase.Commands), mk('e', Phase.Economy), mk('e2', Phase.Economy), mk('z', Phase.Bookkeeping)],
    });
    sim.step();
    expect(order).toEqual(['a', 'e', 'e2', 'c', 'z']);
  });

  it('sistema duplicado é recusado', () => {
    const s: SimSystem = { id: 'x', phase: Phase.Economy, run: () => {} };
    expect(() => new Simulation(reg, createWorld(reg), { systems: [s, s] })).toThrow(/duplicado/);
  });
});
