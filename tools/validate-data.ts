/** npm run validate — valida /data e mostra um resumo do mundo resolvido. */
import { buildRegistry, DataValidationError } from '../engine/index.ts';
import { loadDataBundle } from '../platform/node/loadData.ts';

try {
  const reg = buildRegistry(loadDataBundle(process.argv[2]));
  const byLod = { A: 0, B: 0, C: 0 };
  for (const c of reg.countries) byLod[c.lod]++;
  const un = reg.countries.filter((c) => c.unMember).length;
  const cycles = reg.countries.reduce((n, c) => n + c.elections.length, 0);
  console.log('Dados válidos ✔');
  console.log(`  Países: ${reg.countries.length} (membros da ONU: ${un}) — LOD A ${byLod.A}, B ${byLod.B}, C ${byLod.C}`);
  console.log(`  Regimes: ${reg.regimes.size} · Organizações: ${reg.organizations.length} · Bens globais: ${reg.goods.length} · Normas: ${reg.norms.size}`);
  console.log(`  Ciclos eleitorais/seletivos agendados: ${cycles}`);
  for (const o of reg.organizations) console.log(`    ${o.acronym.padEnd(9)} ${String(o.memberIds.length).padStart(3)} membros`);
  console.log(`  Hash dos dados: ${reg.dataHash}`);
} catch (e) {
  if (e instanceof DataValidationError) { console.error(e.message); process.exit(1); }
  throw e;
}
