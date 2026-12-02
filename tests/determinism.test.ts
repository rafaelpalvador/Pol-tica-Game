import { describe, expect, it } from 'vitest';
import { createWorld, deserializeWorld, hashWorld, SaveError, serializeWorld, Simulation } from '../engine/index.ts';
import { realRegistry } from './helpers.ts';

const reg = realRegistry();

function runHash(seed: string, turns: number): string {
  const sim = new Simulation(reg, createWorld(reg, { seed }));
  sim.run(turns);
  return hashWorld(sim.world);
}

describe('determinismo e saves', () => {
  it('mesma semente ⇒ mesmo hash, turno a turno', () => {
    const a = new Simulation(reg, createWorld(reg, { seed: 'replay' }));
    const b = new Simulation(reg, createWorld(reg, { seed: 'replay' }));
    for (let i = 0; i < 60; i++) {
      a.step(); b.step();
      if (i % 10 === 9) expect(hashWorld(a.world)).toBe(hashWorld(b.world));
    }
  });

  it('sementes diferentes ⇒ mundos diferentes', () => {
    expect(runHash('a', 30)).not.toBe(runHash('b', 30));
  });

  it('salvar no meio e continuar = rodar direto', () => {
    const direct = runHash('save', 80);
    const sim = new Simulation(reg, createWorld(reg, { seed: 'save' }));
    sim.run(50);
    const text = serializeWorld(sim.world);
    const resumed = new Simulation(reg, deserializeWorld(text, reg));
    resumed.run(30);
    expect(hashWorld(resumed.world)).toBe(direct);
  });

  it('comandos entram no replay', () => {
    const go = () => {
      const sim = new Simulation(reg, createWorld(reg, { seed: 'cmd' }));
      sim.run(5);
      sim.enqueue({ type: 'debug.scheduleEffect', delayTurns: 4, effect: { kind: 'modify', scope: 'country', id: 'BRA', path: 'economy.inflation', op: 'add', value: 0.05 } });
      sim.run(20);
      return hashWorld(sim.world);
    };
    expect(go()).toBe(go());
    expect(go()).not.toBe(runHash('cmd', 25));
  });

  it('save adulterado é recusado', () => {
    const sim = new Simulation(reg, createWorld(reg));
    sim.run(3);
    const text = serializeWorld(sim.world).replace('"turn":3', '"turn":4');
    expect(() => deserializeWorld(text, reg)).toThrow(SaveError);
  });

  it('save de outros dados exige permissão explícita', () => {
    const w = createWorld(reg);
    w.dataHash = 'outro';
    const text = serializeWorld(w);
    expect(() => deserializeWorld(text, reg)).toThrow(/outros dados/);
    expect(deserializeWorld(text, reg, { allowDataMismatch: true }).dataHash).toBe('outro');
  });
});
