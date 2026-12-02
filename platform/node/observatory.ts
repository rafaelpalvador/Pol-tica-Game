/**
 * Servidor do Observatório (SPEC §29): página de depuração para ver o mundo
 * rodando. Serve ui/observatory/ e uma API JSON somente-leitura + avançar e
 * enfileirar comandos. Sem dependências: node:http.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  characterView, countryList, countryView, playerDesk, recentEvents, worldSummary, type Simulation,
} from '../../engine/index.ts';

export const OBSERVATORY_UI_DIR = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../ui/observatory');

const MIME: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

export function createObservatoryServer(sim: Simulation, uiDir = OBSERVATORY_UI_DIR): Server {
  const reg = sim.registry;
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const p = url.pathname;
      if (req.method === 'GET' && p === '/api/summary') return json(res, 200, worldSummary(sim.world, reg));
      if (req.method === 'GET' && p === '/api/countries') return json(res, 200, countryList(sim.world, reg));
      if (req.method === 'GET' && p.startsWith('/api/country/')) {
        const v = countryView(sim.world, reg, p.split('/').pop()!.toUpperCase());
        return v ? json(res, 200, v) : json(res, 404, { error: 'país desconhecido' });
      }
      if (req.method === 'GET' && p.startsWith('/api/character/')) {
        const id = p.split('/').pop()!;
        // Observatório é ferramenta de depuração: enxerga traços ocultos.
        const v = characterView(sim.world, reg, id, id);
        return v ? json(res, 200, v) : json(res, 404, { error: 'personagem desconhecido' });
      }
      if (req.method === 'GET' && p === '/api/events') {
        const country = url.searchParams.get('country') ?? undefined;
        const min = Number(url.searchParams.get('min') ?? '0.3');
        const limit = Math.min(500, Number(url.searchParams.get('limit') ?? '100'));
        return json(res, 200, recentEvents(sim.world, reg, { minSalience: min, limit, ...(country ? { countryId: country } : {}) }));
      }
      if (req.method === 'GET' && p === '/api/desk') return json(res, 200, playerDesk(sim.world, reg));
      if (req.method === 'POST' && p === '/api/advance') {
        const body = (await readBody(req)) as { turns?: number };
        const turns = Math.max(1, Math.min(520, Math.floor(body.turns ?? 1)));
        const t0 = performance.now();
        sim.run(turns);
        return json(res, 200, { turns, ms: Math.round(performance.now() - t0), summary: worldSummary(sim.world, reg) });
      }
      if (req.method === 'POST' && p === '/api/command') {
        const body = (await readBody(req)) as { command?: unknown };
        const r = sim.enqueue(body.command);
        return json(res, r.ok ? 200 : 400, r);
      }
      if (req.method === 'GET' && !p.startsWith('/api/')) {
        const file = p === '/' ? 'index.html' : p.slice(1);
        if (file.includes('..')) return json(res, 400, { error: 'caminho inválido' });
        const ext = file.split('.').pop() ?? '';
        try {
          const body = readFileSync(join(uiDir, file));
          res.writeHead(200, { 'content-type': MIME[ext] ?? 'application/octet-stream' });
          return res.end(body);
        } catch { return json(res, 404, { error: 'não encontrado' }); }
      }
      return json(res, 404, { error: 'rota desconhecida' });
    } catch (e) {
      return json(res, 500, { error: (e as Error).message });
    }
  });
}
