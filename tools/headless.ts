/**
 * npm run sim -- [--turns N] [--seed S] [--save arquivo.sqlite] [--watch BRA,USA]
 * Roda o mundo inteiro sem interface e verifica invariantes no fim.
 */
import { buildRegistry, checkInvariants, createWorld, displayName, effectiveHolder, formatDate, hashWorld, seatTargets, Simulation, turnToDate } from '../engine/index.ts';
import { loadDataBundle } from '../platform/node/loadData.ts';
import { SqliteSaveStore } from '../platform/node/sqliteStore.ts';

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const turns = Number(arg('turns', '260'));
const registry = buildRegistry(loadDataBundle());
const seed = arg('seed', registry.world.defaultSeed)!;
const watch = (arg('watch', 'BRA,USA,CHN,ARG,JPN') ?? '').split(',').filter(Boolean);
const sim = new Simulation(registry, createWorld(registry, { seed }));

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
function snapshot(label: string) {
  console.log(`\n== ${label} — ${formatDate(sim.date)} ==`);
  console.log('país  PIB(US$bi)  cresc.  inflação  juros  desemp.  dívida/PIB  pop(mi)');
  for (const id of watch) {
    const c = sim.world.countries[id];
    if (!c) continue;
    const e = c.economy;
    console.log(`${id}  ${e.gdpRealUsdBn.toFixed(0).padStart(10)}  ${pct(e.growth).padStart(6)}  ${pct(e.inflation).padStart(8)}  ${pct(e.policyRate).padStart(5)}  ${pct(e.unemployment).padStart(7)}  ${pct(e.debtToGdp).padStart(10)}  ${c.populationM.toFixed(1).padStart(7)}`);
  }
}

function rulers(label: string) {
  console.log(`${label}:`);
  for (const id of watch) {
    const parts: string[] = [];
    for (const o of ['head_of_state', 'vice_president', 'head_of_government']) {
      const seat = sim.world.offices[`${id}.${o}.0`];
      if (!seat) continue;
      const h = effectiveHolder(sim.world, seat);
      const acting = h && seat.holderId !== h.id ? ' (interino)' : '';
      parts.push(`${registry.offices.get(o)!.name}: ${h ? displayName(h) : '—'}${acting}${seat.consecutiveTerms > 1 ? ` [${seat.consecutiveTerms}º mandato]` : ''}`);
    }
    console.log(`  ${id}  ${parts.join(' · ')}`);
  }
}
snapshot('Início');
rulers('Governantes (fictícios)');
const t0 = performance.now();
let elections = 0;
const allEvents: string[] = [];
sim.run(turns, (r) => {
  for (const e of r.events) allEvents.push(e.type);
  for (const e of r.events) if (e.type === 'election.due') {
    elections++;
    if (e.salience >= 0.8) console.log(`  [${formatDate(turnToDate(registry.world.start, e.turn))}] ${e.countryId}: ${String(e.data.cycle)} (${String(e.data.system)})`);
  }
});
const ms = performance.now() - t0;
snapshot(`Após ${turns} turnos`);
rulers('Governantes agora');

function people(label: string) {
  const all = Object.values(sim.world.characters);
  const alive = all.filter((c) => c.alive);
  const W = registry.world.weeksPerYear;
  const ages = alive.map((c) => (sim.world.turn - c.birthTurn) / W);
  const meanAge = ages.reduce((a, b) => a + b, 0) / Math.max(1, ages.length);
  const favors = Object.values(sim.world.favors);
  const open = favors.filter((f) => f.status === 'open').length;
  console.log(`${label}: ${alive.length} personagens vivos (idade média ${meanAge.toFixed(1)}), ${sim.world.graveyard.length} no cemitério, favores no livro ${favors.length} (abertos ${open})`);
}
people('Personagens');
{
  const W = registry.world.weeksPerYear;
  const act = Object.values(sim.world.characters).filter((c) => c.alive && !['private', 'retired'].includes(c.role));
  const target = registry.countries.reduce((n, d) => n + Object.values(seatTargets(registry, d, sim.world.countries[d.id]!.lod)).reduce((a, b) => a + b, 0), 0);
  const seats = Object.values(sim.world.offices);
  console.log(`Cargos: ${seats.length} assentos, ${seats.filter((s) => s.holderId).length} com titular, ${seats.filter((s) => !s.holderId && s.actingId).length} com interino, ${seats.filter((s) => s.electId).length} aguardando posse`);
  const meanAct = act.reduce((a, c) => a + (sim.world.turn - c.birthTurn) / W, 0) / Math.max(1, act.length);
  console.log(`Classe ativa: ${act.length} (alvo ${target}), idade média ${meanAct.toFixed(1)}`);
}
const counts: Record<string, number> = {};
for (const ev of allEvents) counts[ev] = (counts[ev] ?? 0) + 1;
console.log(`Eventos: ${Object.entries(counts).sort().map(([k, v]) => `${k}=${v}`).join(' · ')}`);
const violations = checkInvariants(sim.world, registry);
console.log(`\n${turns} turnos em ${ms.toFixed(0)} ms (${(ms / turns).toFixed(2)} ms/turno) · ${elections} eleições/seleções no mundo`);
console.log(`Batidas em limites de segurança: ${JSON.stringify(sim.world.diagnostics.clampHits)}`);
console.log(`Hash do estado: ${hashWorld(sim.world)}`);
const savePath = arg('save');
if (savePath) {
  const store = new SqliteSaveStore(savePath);
  const id = store.save(`headless-${seed}-${turns}`, sim.world);
  store.close();
  console.log(`Salvo em ${savePath} (id ${id})`);
}
if (violations.length) {
  console.error(`\n${violations.length} violação(ões) de invariantes:`);
  for (const v of violations.slice(0, 30)) console.error(`  ${v.path}: ${v.message}`);
  process.exit(1);
}
console.log('Invariantes OK ✔');
