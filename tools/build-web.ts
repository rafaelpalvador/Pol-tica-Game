/**
 * npm run build:web [-- --saida dist/web]
 * Empacota o motor para o navegador (esbuild), junta os dados de /data e o
 * andamento do ROADMAP, e copia a página de ui/web. O resultado é uma pasta
 * estática: abra index.html por um servidor qualquer ou publique como artefato.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDataBundle } from '../platform/node/loadData.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--saida');
const out = resolve(root, i >= 0 ? process.argv[i + 1]! : 'dist/web');
mkdirSync(out, { recursive: true });

execFileSync(join(root, 'node_modules/.bin/esbuild'), [
  join(root, 'ui/web/entry.ts'), '--bundle', '--format=iife', '--global-name=Mandato', '--minify', '--target=es2022', `--outfile=${join(out, 'mandato.js')}`,
], { stdio: 'inherit' });

writeFileSync(join(out, 'data.json'), JSON.stringify(loadDataBundle()));

// Andamento: "### M3 · Nome 🟢" + itens "- ..." até o próximo cabeçalho.
const md = readFileSync(join(root, 'docs/ROADMAP.md'), 'utf8');
const modules: Array<{ id: string; name: string; status: string; items: string[] }> = [];
for (const line of md.split('\n')) {
  const h = /^### (M\d+) · (.+?) (🟢|🟡|⚪)\s*$/.exec(line);
  if (h) { modules.push({ id: h[1]!, name: h[2]!, status: h[3] === '🟢' ? 'done' : h[3] === '🟡' ? 'doing' : 'todo', items: [] }); continue; }
  if (line.startsWith('## ')) continue;
  const it = /^- (.+)$/.exec(line);
  if (it && modules.length) modules[modules.length - 1]!.items.push(it[1]!.replace(/\*\*/g, '').replace(/`/g, ''));
}
const d = new Date();
const builtAt = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
writeFileSync(join(out, 'roadmap.json'), JSON.stringify({ builtAt, modules }));

copyFileSync(join(root, 'ui/web/index.html'), join(out, 'index.html'));
console.log(`pronto: ${out} (${modules.length} módulos no roteiro)`);
