/**
 * npm run observatory -- [--porta 5173] [--semente S] [--anos N] [--carregar x.sqlite]
 * Abre o Observatório (depuração) em http://localhost:5173
 */
import { buildRegistry, createWorld, Simulation } from '../engine/index.ts';
import { loadDataBundle } from '../platform/node/loadData.ts';
import { createObservatoryServer } from '../platform/node/observatory.ts';
import { SqliteSaveStore } from '../platform/node/sqliteStore.ts';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const registry = buildRegistry(loadDataBundle());
let world;
const load = arg('carregar');
if (load) {
  const store = new SqliteSaveStore(load);
  world = store.load(store.latestId()!, registry);
  store.close();
} else world = createWorld(registry, { seed: arg('semente') ?? registry.world.defaultSeed });
const sim = new Simulation(registry, world);
const years = Number(arg('anos') ?? 0);
if (years > 0) sim.run(years * registry.world.weeksPerYear);
const port = Number(arg('porta') ?? 5173);
createObservatoryServer(sim).listen(port, () => console.log(`Observatório em http://localhost:${port}`));
