import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('regras de arquitetura (SPEC §3)', () => {
  const engineFiles = files(join(root, 'engine'));

  it('engine não importa ai, ui, platform, tools nem módulos do Node', () => {
    const bad: string[] = [];
    for (const f of engineFiles) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
        const spec = m[1]!;
        if (spec.startsWith('node:') || /(^|\/)(ai|ui|platform|tools)\//.test(spec) || spec === 'fs' || spec === 'path') {
          bad.push(`${relative(root, f)} → ${spec}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('engine não usa acaso nem relógio do sistema', () => {
    const bad: string[] = [];
    for (const f of engineFiles) {
      const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      for (const pat of [/Math\.random/, /Date\.now/, /new Date\(/, /performance\.now/, /process\./]) {
        if (pat.test(src)) bad.push(`${relative(root, f)}: ${pat}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('fronteira pública do motor', () => {
  it('ui/, platform/ e tools/ só importam o motor via engine/index.ts', () => {
    const bad: string[] = [];
    for (const dir of ['ui', 'platform', 'tools']) {
      for (const f of files(join(root, dir))) {
        const src = readFileSync(f, 'utf8');
        for (const m of src.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
          const spec = m[1]!;
          if (/(^|\/)engine\//.test(spec) && !/(^|\/)engine\/index\.ts$/.test(spec)) bad.push(`${relative(root, f)} → ${spec}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
