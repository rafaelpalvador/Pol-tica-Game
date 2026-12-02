import { describe, expect, it } from 'vitest';
import { checkInvariants, createWorld, seatTargets, seatsOf, Simulation, type WorldState } from '../engine/index.ts';
import { killCharacter } from '../engine/social/life.ts';
import { ageYears } from '../engine/social/characters.ts';
import { vacateSeat } from '../engine/offices/seats.ts';
import { realRegistry } from './helpers.ts';

const reg = realRegistry();
const seat = (w: WorldState, c: string, o: string, n = 0) => w.offices[`${c}.${o}.${n}`]!;
const holder = (w: WorldState, c: string, o: string) => w.characters[seat(w, c, o).holderId ?? '']!;

describe('cargos: ocupação inicial', () => {
  const world = createWorld(reg, { seed: 'cargos' });
  it('todos os assentos do mundo nascem ocupados, com papel = cargo', () => {
    for (const def of reg.countries) {
      const targets = seatTargets(reg, def, world.countries[def.id]!.lod);
      for (const office of reg.offices.values()) {
        const seats = seatsOf(world, def.id, office.id);
        expect(seats.length, `${def.id} ${office.id}`).toBe(targets[office.role] ?? 0);
        for (const s of seats) expect(world.characters[s.holderId!]?.role, s.id).toBe(office.role);
      }
    }
    expect(checkInvariants(world, reg)).toEqual([]);
  });
  it('vice só onde o regime tem; chefe de governo só onde é separado', () => {
    expect(world.offices['BRA.vice_president.0']).toBeDefined();
    expect(world.offices['MEX.vice_president.0']).toBeUndefined();
    expect(world.offices['GBR.vice_president.0']).toBeUndefined();
    expect(world.offices['BRA.head_of_government.0']).toBeUndefined();
    expect(world.offices['DEU.head_of_government.0']).toBeDefined();
  });
  it('mandatos eletivos terminam no próximo pleito; mandatos próprios começam escalonados', () => {
    const next = world.countries.BRA!.elections.find((e) => e.id === 'executive')!.nextTurn;
    expect(seat(world, 'BRA', 'head_of_state').termEndTurn).toBe(next);
    expect(seat(world, 'GBR', 'head_of_state').termEndTurn).toBeNull();
    const ends = new Set(seatsOf(world, 'BRA', 'governor').map((s) => s.termEndTurn));
    expect(ends.size).toBeGreaterThan(2);
  });
});

describe('cargos: vacância e sucessão por regime', () => {
  it('presidencialismo: o vice assume e completa o mandato; vice fica vago até a próxima chapa', () => {
    const w = createWorld(reg, { seed: 'vice' });
    const sim = new Simulation(reg, w);
    const vice = holder(w, 'BRA', 'vice_president');
    const end = seat(w, 'BRA', 'head_of_state').termEndTurn;
    killCharacter(w, holder(w, 'BRA', 'head_of_state'), 0, 'teste');
    sim.step();
    expect(seat(w, 'BRA', 'head_of_state').holderId).toBe(vice.id);
    expect(seat(w, 'BRA', 'head_of_state').termEndTurn).toBe(end);
    expect(seat(w, 'BRA', 'vice_president').holderId).toBeNull();
    expect(checkInvariants(w, reg)).toEqual([]);
  });

  it('monarquia: o herdeiro assume (agnática = só homens); se for menor, há regência', () => {
    for (const id of ['SAU', 'GBR']) {
      const w = createWorld(reg, { seed: `herança-${id}` });
      const sim = new Simulation(reg, w);
      const king = holder(w, id, 'head_of_state');
      killCharacter(w, king, 0, 'teste');
      sim.step();
      const s = seat(w, id, 'head_of_state');
      const heir = w.characters[s.holderId ?? s.electId!]!;
      expect(heir.family, id).toBe(king.family);
      if (id === 'SAU') expect(heir.sex).toBe('m');
      if (!s.holderId) {
        expect(s.actingId).not.toBeNull();
        expect(ageYears(heir, w.turn)).toBeLessThan(reg.balance.offices.regencyAge);
      }
      expect(checkInvariants(w, reg)).toEqual([]);
    }
  });

  it('parlamentarismo: interino até o parlamento escolher o novo chefe de governo', () => {
    const w = createWorld(reg, { seed: 'parl' });
    const sim = new Simulation(reg, w);
    const old = holder(w, 'DEU', 'head_of_government');
    killCharacter(w, old, 0, 'teste');
    sim.step();
    const s = seat(w, 'DEU', 'head_of_government');
    expect(s.holderId).toBeNull();
    expect(w.characters[s.actingId!]!.role).toBe('minister');
    sim.run(reg.balance.offices.interimWeeks + 1);
    expect(s.holderId).not.toBeNull();
    expect(s.actingId).toBeNull();
  });

  it('junta: o novo chefe sai das Forças Armadas ou do gabinete', () => {
    const w = createWorld(reg, { seed: 'junta' });
    const sim = new Simulation(reg, w);
    killCharacter(w, holder(w, 'MLI', 'head_of_state'), 0, 'teste');
    sim.run(reg.balance.offices.interimWeeks + 2);
    const h = holder(w, 'MLI', 'head_of_state');
    const prev = h.career.slice(0, -1).map((c) => c.role);
    expect(prev.some((r) => r === 'military_officer' || r === 'minister') || h.career.length === 1).toBe(true);
  });

  it('quem deixa o cargo volta para a vida civil (última profissão)', () => {
    const w = createWorld(reg, { seed: 'planície' });
    const s = seat(w, 'BRA', 'minister', 1);
    const m = w.characters[s.holderId!]!;
    vacateSeat(w, reg, s, 0);
    expect(m.seatId).toBeNull();
    expect(reg.roles.get(m.role)!.kind).toBe('civil');
  });
});

describe('cargos: 20 anos de mundo', () => {
  it('limites de reeleição respeitados, posses acontecem, sem vagas esquecidas', () => {
    const w = createWorld(reg, { seed: 'vinte' });
    const sim = new Simulation(reg, w);
    const counts: Record<string, number> = {};
    for (let t = 0; t < 52 * 20; t++) {
      const r = sim.step();
      for (const e of r.events) counts[e.type] = (counts[e.type] ?? 0) + 1;
      if (t % 26 === 0) {
        for (const def of reg.countries) {
          if (def.reelectionLimit === null) continue;
          const s = w.offices[`${def.id}.head_of_state.0`]!;
          if (def.headOfState.selection === 'eleicao_direta') expect(s.consecutiveTerms, def.id).toBeLessThanOrEqual(def.reelectionLimit + 1);
        }
      }
    }
    expect(checkInvariants(w, reg)).toEqual([]);
    for (const k of ['office.elected', 'office.inaugurated', 'office.renewed', 'office.government_formed', 'office.interim']) expect(counts[k] ?? 0, k).toBeGreaterThan(0);
    const seats = Object.values(w.offices);
    // Vagas abertas depois do sistema de cargos no último turno são providas no turno seguinte.
    const vacantLong = seats.filter((s) => !s.holderId && !s.actingId && !s.electId && s.officeId !== 'vice_president' && (s.vacantSinceTurn ?? 0) < w.turn - 1);
    expect(vacantLong).toEqual([]);
  }, 300_000);
});
