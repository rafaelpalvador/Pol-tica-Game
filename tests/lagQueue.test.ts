import { describe, expect, it } from 'vitest';
import { createWorld, Simulation } from '../engine/index.ts';
import { realRegistry } from './helpers.ts';

const reg = realRegistry();
const modify = (id: string, path: string, op: 'add' | 'mul' | 'set', value: number) =>
  ({ kind: 'modify', scope: 'country', id, path, op, value }) as const;

describe('fila de atraso', () => {
  it('aplica o efeito exatamente no turno devido', () => {
    const sim = new Simulation(reg, createWorld(reg), { systems: undefined });
    expect(sim.enqueue({ type: 'debug.scheduleEffect', delayTurns: 3, effect: modify('BRA', 'checks.pressFreedom', 'set', 0.1), source: 'teste' }).ok).toBe(true);
    const applied: number[] = [];
    sim.run(6, (r) => { if (r.events.some((e) => e.type === 'effect.applied')) applied.push(r.turn); });
    expect(applied).toEqual([3]);
    expect(sim.world.countries.BRA!.checks.pressFreedom).toBe(0.1);
  });

  it('efeitos no mesmo turno seguem a ordem de agendamento', () => {
    const sim = new Simulation(reg, createWorld(reg));
    sim.enqueue({ type: 'debug.scheduleEffect', delayTurns: 2, effect: modify('PRT', 'checks.federalism', 'set', 0.5) });
    sim.enqueue({ type: 'debug.scheduleEffect', delayTurns: 2, effect: modify('PRT', 'checks.federalism', 'mul', 0.5) });
    sim.run(3);
    expect(sim.world.countries.PRT!.checks.federalism).toBe(0.25);
  });

  it('cancelar por rótulo remove os pendentes (revogar política)', () => {
    const sim = new Simulation(reg, createWorld(reg));
    for (const d of [5, 10, 20]) {
      sim.enqueue({ type: 'debug.scheduleEffect', delayTurns: d, effect: modify('ARG', 'economy.primaryBalance', 'add', -0.01), tag: 'subsidio' });
    }
    sim.enqueue({ type: 'debug.scheduleEffect', delayTurns: 7, effect: { kind: 'event', event: { type: 'teste.outro', salience: 0.1, data: {} } }, tag: 'outro' });
    sim.run(6);
    expect(sim.world.lagQueue.filter((e) => e.tag === 'subsidio')).toHaveLength(2);
    sim.enqueue({ type: 'lag.cancelTag', tag: 'subsidio' });
    sim.step();
    expect(sim.world.lagQueue.map((e) => e.tag)).toEqual(['outro']);
  });

  it('efeito de evento é emitido no turno devido', () => {
    const sim = new Simulation(reg, createWorld(reg));
    sim.enqueue({ type: 'debug.scheduleEffect', delayTurns: 2, effect: { kind: 'event', event: { type: 'crise.teste', countryId: 'FRA', salience: 0.9, data: { x: 1 } } }, source: 'roteiro' });
    const seen: number[] = [];
    sim.run(4, (r) => { for (const e of r.events) if (e.type === 'crise.teste') { seen.push(r.turn); expect(e.data).toMatchObject({ x: 1, source: 'roteiro' }); } });
    expect(seen).toEqual([2]);
  });

  it('rejeita comandos inválidos na entrada', () => {
    const sim = new Simulation(reg, createWorld(reg));
    expect(sim.enqueue({ type: 'nao.existe' }).ok).toBe(false);
    expect(sim.enqueue({ type: 'debug.scheduleEffect', delayTurns: -1, effect: modify('BRA', 'economy.inflation', 'add', 0) }).ok).toBe(false);
  });

  it('rejeita alvos inexistentes ou não numéricos com evento, sem quebrar o turno', () => {
    const sim = new Simulation(reg, createWorld(reg));
    sim.enqueue({ type: 'debug.scheduleEffect', delayTurns: 1, effect: modify('ZZZ', 'economy.inflation', 'add', 1) });
    sim.enqueue({ type: 'debug.scheduleEffect', delayTurns: 1, effect: modify('BRA', 'elections', 'add', 1) });
    sim.enqueue({ type: 'debug.scheduleEffect', delayTurns: 1, effect: modify('BRA', 'economy.naoExiste', 'add', 1) });
    const r = sim.step();
    expect(r.events.filter((e) => e.type === 'command.rejected')).toHaveLength(3);
    expect(sim.world.lagQueue).toHaveLength(0);
  });
});
