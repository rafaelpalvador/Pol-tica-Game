/**
 * Snapshot canônico do mundo (SPEC §3.2): JSON versionado. O SQLite e o
 * armazenamento do navegador guardam este mesmo texto.
 */
import { hashValue } from '../core/hash.ts';
import type { Registry } from '../data/registry.ts';
import { STATE_SCHEMA_VERSION, type WorldState } from './types.ts';

export const SAVE_FORMAT = 'mandato-save';

export interface SaveFile {
  format: typeof SAVE_FORMAT;
  schemaVersion: number;
  dataHash: string;
  worldHash: string;
  world: WorldState;
}

export function hashWorld(world: WorldState): string {
  return hashValue(world);
}

export function serializeWorld(world: WorldState): string {
  const file: SaveFile = { format: SAVE_FORMAT, schemaVersion: world.schemaVersion, dataHash: world.dataHash, worldHash: hashWorld(world), world };
  // JSON.stringify (não o canônico): preserva a ordem de inserção das chaves,
  // da qual dependem as iterações dos sistemas. O hash continua canônico.
  return JSON.stringify(file);
}

export class SaveError extends Error {
  constructor(message: string) { super(message); this.name = 'SaveError'; }
}

export interface LoadOptions {
  /** Aceita save feito com dados diferentes (mods/versões). Padrão: false. */
  allowDataMismatch?: boolean;
}

export function deserializeWorld(text: string, registry: Registry, options: LoadOptions = {}): WorldState {
  let file: SaveFile;
  try { file = JSON.parse(text) as SaveFile; } catch { throw new SaveError('save corrompido: JSON inválido'); }
  if (file.format !== SAVE_FORMAT) throw new SaveError('arquivo não é um save do MANDATO');
  if (file.schemaVersion !== STATE_SCHEMA_VERSION) {
    throw new SaveError(`versão de save ${file.schemaVersion} não suportada (esperado ${STATE_SCHEMA_VERSION}); migrações entram quando o esquema mudar`);
  }
  if (hashWorld(file.world) !== file.worldHash) throw new SaveError('save corrompido: hash não confere');
  if (file.dataHash !== registry.dataHash && !options.allowDataMismatch) {
    throw new SaveError('save feito com outros dados (mod ou versão diferente); use allowDataMismatch para carregar mesmo assim');
  }
  return file.world;
}
