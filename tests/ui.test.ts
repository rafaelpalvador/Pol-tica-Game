import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorld, playerDesk, Simulation, type PlayerSpecInput } from '../engine/index.ts';
import { parseLine, renderDesk } from '../ui/cli/text.ts';
import { createObservatoryServer } from '../platform/node/observatory.ts';
import { realRegistry } from './helpers.ts';

const reg = realRegistry();
const spec: PlayerSpecInput = {
  given: 'Ana', family: 'Teixeira', sex: 'f', countryId: 'BRA', age: 35, originClass: 'middle',
  attributes: { oratory: 20, articulation: 20, charisma: 20, management: 20 }, traits: [],
  ideology: { economic: 0, social: 0, national: 0 }, profession: 'lawyer',
};
const world = createWorld(reg, { seed: 'ui', player: spec });

describe('CLI de texto', () => {
  it('interpreta comandos em português', () => {
    expect(parseLine('fazer estudar', world, reg).kind).toBe('error');
    expect(parseLine('fazer study oratory', world, reg)).toEqual({ kind: 'commands', commands: [{ type: 'agenda.do', actionId: 'study', delegate: false, attribute: 'oratory' }] });
    expect(parseLine('fazer meet c1 --delegar', world, reg)).toMatchObject({ commands: [{ actionId: 'meet', targetId: 'c1', delegate: true }] });
    expect(parseLine('fazer appoint BRA.minister.0 c5', world, reg)).toMatchObject({ commands: [{ seatId: 'BRA.minister.0', targetId: 'c5' }] });
    expect(parseLine('modo salto', world, reg)).toEqual({ kind: 'mode', mode: 'leap' });
    expect(parseLine('', world, reg)).toEqual({ kind: 'advance' });
    expect(parseLine('pais xyz', world, reg).kind).toBe('error');
    expect(parseLine('pais bra', world, reg).kind).toBe('text');
    expect(parseLine('xpto', world, reg).kind).toBe('error');
  });

  it('a mesa mostra o personagem, os blocos e as ações', () => {
    const text = renderDesk(playerDesk(world, reg)!, reg);
    expect(text).toContain('Ana Teixeira');
    expect(text).toMatch(/[Bb]locos/);
  });
});

describe('Observatório (API)', () => {
  const sim = new Simulation(reg, createWorld(reg, { seed: 'obs' }));
  const server = createObservatoryServer(sim);
  let base = '';
  beforeAll(async () => {
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((ok) => server.close(() => ok())));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const get = async (path: string, init?: RequestInit): Promise<any> => (await fetch(`${base}${path}`, init)).json();

  it('resume, lista países, mostra pessoa e avança', async () => {
    const summary = await get(`/api/summary`);
    expect(summary.turn).toBe(0);
    const countries = await get(`/api/countries`);
    expect(countries.length).toBeGreaterThan(190);
    const bra = await get(`/api/country/BRA`);
    const hosId = bra.seats.find((o: { officeId: string }) => o.officeId === 'head_of_state').holder.id;
    const hos = await get(`/api/character/${hosId}`);
    expect(hos.id).toBe(hosId);
    const adv = await get(`/api/advance`, { method: 'POST', body: JSON.stringify({ turns: 2 }) });
    expect(adv.summary.turn).toBe(2);
    expect((await fetch(`${base}/api/country/ZZZ`)).status).toBe(404);
    expect((await fetch(`${base}/`)).status).toBe(200);
  });
});
