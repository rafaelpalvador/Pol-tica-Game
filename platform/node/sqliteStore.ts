/**
 * Persistência em SQLite (node:sqlite, Node ≥ 22.5). Guarda o snapshot canônico
 * (texto) + metadados consultáveis. Módulos futuros acrescentam tabelas para
 * consultas históricas (votos, eventos, evidências) sem mudar o snapshot.
 */
import { DatabaseSync } from 'node:sqlite';
import { deserializeWorld, hashWorld, serializeWorld, type Registry, type WorldState } from '../../engine/index.ts';

export interface SaveRow { id: number; name: string; turn: number; createdAt: string; dataHash: string; worldHash: string }

export class SqliteSaveStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT OR IGNORE INTO meta(key, value) VALUES ('store_version', '1');
      CREATE TABLE IF NOT EXISTS saves (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        turn INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        data_hash TEXT NOT NULL,
        world_hash TEXT NOT NULL,
        snapshot TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS saves_name ON saves(name);
    `);
  }

  save(name: string, world: WorldState): number {
    const r = this.db.prepare(
      'INSERT INTO saves(name, turn, created_at, data_hash, world_hash, snapshot) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(name, world.turn, new Date().toISOString(), world.dataHash, hashWorld(world), serializeWorld(world));
    return Number(r.lastInsertRowid);
  }

  list(): SaveRow[] {
    return this.db.prepare(
      'SELECT id, name, turn, created_at AS createdAt, data_hash AS dataHash, world_hash AS worldHash FROM saves ORDER BY id',
    ).all() as unknown as SaveRow[];
  }

  load(id: number, registry: Registry, allowDataMismatch = false): WorldState {
    const row = this.db.prepare('SELECT snapshot FROM saves WHERE id = ?').get(id) as { snapshot: string } | undefined;
    if (!row) throw new Error(`save ${id} não encontrado`);
    return deserializeWorld(row.snapshot, registry, { allowDataMismatch });
  }

  /** Id do save mais recente (opcionalmente por nome). */
  latestId(name?: string): number | undefined {
    const row = (name
      ? this.db.prepare('SELECT id FROM saves WHERE name = ? ORDER BY id DESC LIMIT 1').get(name)
      : this.db.prepare('SELECT id FROM saves ORDER BY id DESC LIMIT 1').get()) as { id: number } | undefined;
    return row?.id;
  }

  close(): void {
    this.db.close();
  }
}
