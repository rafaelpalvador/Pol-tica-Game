import { buildRegistry, type RawDataBundle, type Registry } from '../engine/index.ts';
import { loadDataBundle } from '../platform/node/loadData.ts';

let cached: Registry | undefined;

/** Registro com os dados reais de /data (carregado uma vez por arquivo de teste). */
export function realRegistry(): Registry {
  cached ??= buildRegistry(loadDataBundle());
  return cached;
}

/** Cópia profunda do pacote real, para testes que corrompem dados de propósito. */
export function realBundle(): RawDataBundle {
  return structuredClone(loadDataBundle());
}
