import { describe, expect, it } from 'vitest';
import { checkInvariants, createWorld, Simulation } from '../engine/index.ts';
import { realRegistry } from './helpers.ts';

const reg = realRegistry();
const LONG = process.env.MANDATO_LONG === '1';

function simulate(seed: string, turns: number) {
  const sim = new Simulation(reg, createWorld(reg, { seed }));
  let elections = 0;
  sim.run(turns, (r) => { elections += r.events.filter((e) => e.type === 'election.due').length; });
  return { sim, elections };
}

describe('simulação mundial headless', () => {
  for (const seed of ['alfa', 'beta', 'gama']) {
    it(`260 turnos (5 anos) sem violar invariantes — semente ${seed}`, () => {
      const { sim, elections } = simulate(seed, 260);
      expect(checkInvariants(sim.world, reg)).toEqual([]);
      expect(sim.world.turn).toBe(260);
      expect(elections).toBeGreaterThan(250);
      const hits = Object.values(sim.world.diagnostics.clampHits).reduce((a, b) => a + b, 0);
      // Limites são rede de segurança: no máximo 0,1% das atualizações país-semana.
      expect(hits).toBeLessThan(0.001 * 260 * reg.countries.length);
    });
  }

  it('invariantes valem a cada turno (modo debug)', () => {
    const sim = new Simulation(reg, createWorld(reg, { seed: 'debug' }), { debugInvariants: true });
    sim.run(104, (r) => expect(r.violations).toEqual([]));
  });

  it('a economia se move mas não diverge (5 anos)', () => {
    const { sim } = simulate('economia', 260);
    for (const c of Object.values(sim.world.countries)) {
      const start = reg.countryById.get(c.id)!;
      const ratio = c.economy.gdpRealUsdBn / start.economy.gdpUsdBn;
      expect(ratio, c.id).toBeGreaterThan(0.6);
      expect(ratio, c.id).toBeLessThan(2.2);
      expect(c.populationM / start.populationM, c.id).toBeLessThan(1.25);
    }
  });

  it.runIf(LONG)('2600 turnos (50 anos) — rode com MANDATO_LONG=1', { timeout: 900_000 }, () => {
    const { sim } = simulate('longa', 2600);
    expect(checkInvariants(sim.world, reg)).toEqual([]);
  });
});
