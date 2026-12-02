/**
 * npm run play -- [opções]
 *   --nome "Ana Teixeira" --pais BRA --idade 17 --sexo f --classe middle --profissao lawyer
 *   --semente S          semente da partida
 *   --carregar x.sqlite  continua o save mais recente do arquivo
 *   --salvar x.sqlite    arquivo para o comando `salvar` (padrão: mandato-save.sqlite)
 *   --script arquivo     lê os comandos de um arquivo (uma linha por comando) em vez do teclado
 * Jogo em texto: mesa, agenda por blocos, cartões e tempo flexível.
 */
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import {
  buildRegistry, createWorld, GameSession, playerDesk, recentEvents, Simulation, type PlayerSpecInput, type Registry,
} from '../engine/index.ts';
import { loadDataBundle } from '../platform/node/loadData.ts';
import { SqliteSaveStore } from '../platform/node/sqliteStore.ts';
import { parseLine, renderDesk, HELP } from '../ui/cli/text.ts';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function specFromArgs(registry: Registry): PlayerSpecInput {
  const [given, ...rest] = (arg('nome') ?? 'Alex Moreira').split(' ');
  const age = Number(arg('idade') ?? 17);
  const countryId = (arg('pais') ?? 'BRA').toUpperCase();
  const originClass = (arg('classe') ?? 'middle') as PlayerSpecInput['originClass'];
  const budget = registry.balance.player.creation.pointsByClass[originClass];
  const share = Math.floor(budget / 7);
  return {
    given: given!, family: rest.join(' ') || 'Moreira', sex: (arg('sexo') ?? 'f') as 'f' | 'm', countryId, age, originClass,
    attributes: { oratory: share, articulation: share, management: share, emotionalIntelligence: share, coldness: share, intellect: share, charisma: share },
    traits: (arg('tracos') ?? 'ambitious').split(',').filter(Boolean),
    ideology: { economic: 0, social: 0, national: 0 },
    ...(age >= registry.balance.player.creation.youthUntilAge ? { profession: arg('profissao') ?? 'lawyer' } : {}),
  };
}

const registry = buildRegistry(loadDataBundle());
const savePath = arg('salvar') ?? 'mandato-save.sqlite';
let world;
const load = arg('carregar');
if (load) {
  const store = new SqliteSaveStore(load);
  const id = store.latestId();
  if (id === undefined) throw new Error(`nenhum save em ${load}`);
  world = store.load(id, registry);
  store.close();
} else {
  world = createWorld(registry, { seed: arg('semente') ?? registry.world.defaultSeed, player: specFromArgs(registry) });
}
const sim = new Simulation(registry, world);
const session = new GameSession(sim);
const script = arg('script');
const lines = script ? readFileSync(script, 'utf8').split('\n') : null;
const rl = lines ? null : createInterface({ input: process.stdin, output: process.stdout });

async function next(): Promise<string | null> {
  if (lines) {
    const l = lines.shift();
    if (l === undefined) return null;
    console.log(`> ${l}`);
    return l;
  }
  try { return await rl!.question('> '); } catch { return null; }
}

console.log('MANDATO — jogo em texto (M3). Digite "ajuda" para os comandos.\n');
console.log(renderDesk(playerDesk(sim.world, registry)!, registry));
let lastSeq = sim.world.nextEventSeq - 1;
for (;;) {
  const line = await next();
  if (line === null) break;
  const r = parseLine(line, sim.world, registry);
  if (r.kind === 'quit') break;
  if (r.kind === 'error') { console.log(`! ${r.message}`); continue; }
  if (r.kind === 'text') { console.log(r.text); continue; }
  if (r.kind === 'save') {
    const store = new SqliteSaveStore(savePath);
    const id = store.save('partida', sim.world);
    store.close();
    console.log(`salvo em ${savePath} (#${id})`);
    continue;
  }
  if (r.kind === 'mode') { session.setMode(r.mode); console.log(`modo: ${r.mode} (vale a partir do próximo turno)`); continue; }
  if (r.kind === 'commands') {
    for (const c of r.commands) {
      const res = sim.enqueue(c);
      console.log(res.ok ? `  ✓ na agenda: ${c.type}${'actionId' in c ? ` ${String(c.actionId)}` : ''}` : `  ! ${res.error}`);
    }
    console.log('  (as decisões valem ao avançar o tempo)');
    continue;
  }
  // avançar
  const res = session.advance();
  const evs = recentEvents(sim.world, registry, { sinceSeq: lastSeq, limit: 400 });
  lastSeq = sim.world.nextEventSeq - 1;
  for (const e of evs) {
    if (e.type === 'command.rejected') console.log(`  ! recusado: ${String(e.data.reason)}`);
    else if (e.type === 'agenda.action') console.log(`  ✓ ${String(e.data.summary)}`);
  }
  const me = sim.world.playerId ? sim.world.characters[sim.world.playerId] : undefined;
  const relevant = evs.filter((e) => e.type !== 'agenda.action' && e.type !== 'command.rejected' && (e.countryId === me?.countryId || e.type.startsWith('player.')) && e.salience >= 0.45).slice(-12);
  for (const e of relevant) console.log(`  · ${e.date} ${e.type} ${JSON.stringify(e.data).slice(0, 100)}`);
  console.log(`\n[${res.turnsRun} semana(s); parada: ${res.stop}${res.pauseCategory ? ` — ${res.pauseCategory}: ${res.pauseEvent?.type}` : ''}]`);
  if (res.stop === 'player_dead') { console.log('Seu personagem morreu. Fim da partida (herdeiros entram no M18).'); break; }
  console.log(renderDesk(playerDesk(sim.world, registry)!, registry));
}
rl?.close();
void HELP;
