import { describe, expect, it } from 'vitest';
import { checkInvariants, createWorld, Simulation } from '../engine/index.ts';
import { generateCharacter } from '../engine/social/characters.ts';
import { bookkeepingSystem } from '../engine/sim/systems/bookkeeping.ts';
import { zeitgeistSystem } from '../engine/sim/systems/characters.ts';
import { Rng } from '../engine/index.ts';
import { realRegistry } from './helpers.ts';

const reg = realRegistry();
const LONG = process.env.MANDATO_LONG === '1';

function activeStats(sim: Simulation) {
  const W = reg.world.weeksPerYear;
  const act = Object.values(sim.world.characters).filter((c) => c.alive && c.role !== 'private' && c.role !== 'retired');
  const meanAge = act.reduce((a, c) => a + (sim.world.turn - c.birthTurn) / W, 0) / act.length;
  return { count: act.length, meanAge };
}

function target() {
  return reg.countries.reduce((n, d) => n + Object.entries(reg.balance.characters.castByLod[d.lod])
    .reduce((a, [r, v]) => a + (r === 'head_of_government' && !d.headOfGovernment ? 0 : v), 0), 0);
}

function runYears(seed: string, years: number) {
  const sim = new Simulation(reg, createWorld(reg, { seed }));
  const counts: Record<string, number> = {};
  for (let y = 0; y < years; y++) {
    sim.run(52, (r) => { for (const e of r.events) counts[e.type] = (counts[e.type] ?? 0) + 1; });
    expect(checkInvariants(sim.world, reg), `ano ${y + 1}`).toEqual([]);
  }
  return { sim, counts };
}

describe('demografia dos personagens', () => {
  it('10 anos: classe política estável, sucessões acontecem, ninguém some', () => {
    const { sim, counts } = runYears('demo', 10);
    const s = activeStats(sim);
    expect(s.count / target()).toBeGreaterThan(0.85);
    expect(s.count / target()).toBeLessThan(1.2);
    expect(s.meanAge).toBeGreaterThan(40);
    expect(s.meanAge).toBeLessThan(56);
    for (const ev of ['character.died', 'character.retired', 'character.promoted', 'character.emerged', 'character.born', 'favor.paid', 'favor.refused']) {
      expect(counts[ev] ?? 0, ev).toBeGreaterThan(0);
    }
    expect(sim.world.graveyard.length).toBeGreaterThan(0);
  });

  it.runIf(LONG)('50 anos: pirâmide da classe ativa estável', { timeout: 900_000 }, () => {
    const { sim } = runYears('demo50', 50);
    const s = activeStats(sim);
    expect(s.count / target()).toBeGreaterThan(0.85);
    expect(s.count / target()).toBeLessThan(1.2);
    expect(s.meanAge).toBeGreaterThan(40);
    expect(s.meanAge).toBeLessThan(56);
  });
});

describe('espírito do tempo (geração moldada pelas crises)', () => {
  it('inflação alta persistente empurra a nova geração para a ortodoxia econômica', () => {
    const world = createWorld(reg, { seed: 'zeit' });
    const sim = new Simulation(reg, world, { systems: [zeitgeistSystem, bookkeepingSystem] });
    world.countries.ARG!.economy.inflation = 0.8;
    world.countries.ARG!.zeitgeist = { economic: 0, social: 0, national: 0 };
    sim.run(520);
    expect(world.countries.ARG!.zeitgeist.economic).toBeGreaterThan(0.25);
    const rng = new Rng('jovens');
    const youth = Array.from({ length: 300 }, () => generateCharacter(world, reg, { countryId: 'ARG', role: 'student', turn: world.turn, rng, ideologyCenter: world.countries.ARG!.zeitgeist }));
    const mean = youth.reduce((a, c) => a + c.ideology.economic, 0) / youth.length;
    expect(mean).toBeGreaterThan(0.15);
  });

  it('desemprego alto puxa estatismo e nacionalismo', () => {
    const world = createWorld(reg, { seed: 'zeit2' });
    const sim = new Simulation(reg, world, { systems: [zeitgeistSystem, bookkeepingSystem] });
    world.countries.ZAF!.economy.unemployment = 0.3;
    world.countries.ZAF!.economy.inflation = 0.03;
    world.countries.ZAF!.zeitgeist = { economic: 0, social: 0, national: 0 };
    sim.run(520);
    expect(world.countries.ZAF!.zeitgeist.economic).toBeLessThan(-0.15);
    expect(world.countries.ZAF!.zeitgeist.national).toBeGreaterThan(0.15);
  });
});
