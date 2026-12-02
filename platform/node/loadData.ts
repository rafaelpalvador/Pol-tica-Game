/** Lê /data do disco e monta o RawDataBundle que o motor valida. */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RawDataBundle, Sourced } from '../../engine/index.ts';

export const DEFAULT_DATA_DIR = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../data');

function readJson(root: string, file: string): Sourced {
  const path = join(root, file);
  const source = relative(root, path);
  let text: string;
  try { text = readFileSync(path, 'utf8'); } catch { return { source, data: undefined }; }
  try { return { source, data: JSON.parse(text) }; } catch (e) {
    throw new Error(`JSON inválido em ${source}: ${(e as Error).message}`);
  }
}

function readDir(root: string, dir: string): Sourced[] {
  const full = join(root, dir);
  if (!existsSync(full)) return [];
  return readdirSync(full).filter((f) => f.endsWith('.json')).sort().map((f) => readJson(root, join(dir, f)));
}

export function loadDataBundle(dataDir: string = DEFAULT_DATA_DIR): RawDataBundle {
  return {
    world: readJson(dataDir, 'world.json'),
    regions: readJson(dataDir, 'regions.json'),
    norms: readJson(dataDir, 'norms.json'),
    structuralTraits: readJson(dataDir, 'structural-traits.json'),
    goods: readJson(dataDir, 'goods.json'),
    worldTable: readJson(dataDir, 'countries/world-table.json'),
    regimes: readDir(dataDir, 'regimes'),
    deepCountries: readDir(dataDir, 'countries/deep'),
    organizations: readDir(dataDir, 'organizations'),
    balance: { provisionalMacro: readJson(dataDir, 'balance/provisional-macro.json') },
  };
}
