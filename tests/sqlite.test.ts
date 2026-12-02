import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createWorld, hashWorld, Simulation } from '../engine/index.ts';
import { SqliteSaveStore } from '../platform/node/sqliteStore.ts';
import { realRegistry } from './helpers.ts';

const dir = mkdtempSync(join(tmpdir(), 'mandato-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('persistência SQLite', () => {
  it('salva, lista e carrega o mesmo mundo', () => {
    const reg = realRegistry();
    const sim = new Simulation(reg, createWorld(reg, { seed: 'sql' }));
    sim.run(20);
    const store = new SqliteSaveStore(join(dir, 'saves.sqlite'));
    const id = store.save('teste', sim.world);
    expect(store.list()).toMatchObject([{ id, name: 'teste', turn: 20, dataHash: reg.dataHash }]);
    const loaded = store.load(id, reg);
    expect(hashWorld(loaded)).toBe(hashWorld(sim.world));
    store.close();
  });
});
