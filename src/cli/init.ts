import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

const TEMPLATES = new URL('../../templates/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, TEMPLATES), 'utf8');

function timestamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

export async function runInit(opts: { dir: string; now?: Date; log?: (s: string) => void }) {
  const log = opts.log ?? console.log;
  const written: string[] = [];
  if (!existsSync(join(opts.dir, 'supabase'))) {
    const error = 'No supabase/ directory found. init supports sites with Supabase in v0.1; see the README for other platforms.';
    log(error);
    return { written, conflicts: [] as string[], error };
  }

  const fnPath = 'supabase/functions/sentrisk-ci/index.ts';
  const migDir = 'supabase/migrations';
  const conflicts: string[] = [];
  if (existsSync(join(opts.dir, fnPath))) conflicts.push(fnPath);
  if (existsSync(join(opts.dir, migDir))) {
    for (const f of readdirSync(join(opts.dir, migDir))) if (f.endsWith('_sentrisk_proposals.sql')) conflicts.push(`${migDir}/${f}`);
  }
  if (conflicts.length) {
    log('Nothing was written. These files already exist:');
    for (const c of conflicts) log(`  ${c}`);
    return { written, conflicts };
  }

  mkdirSync(join(opts.dir, 'supabase/functions/sentrisk-ci'), { recursive: true });
  writeFileSync(join(opts.dir, fnPath), read('edge-function.ts.txt'));
  written.push(fnPath);

  mkdirSync(join(opts.dir, migDir), { recursive: true });
  const migPath = `${migDir}/${timestamp(opts.now ?? new Date())}_sentrisk_proposals.sql`;
  writeFileSync(join(opts.dir, migPath), read('sentrisk_proposals.sql'));
  written.push(migPath);

  // SentriSK calls the function without a Supabase JWT; config.toml keeps that true for every later deploy.
  const tomlPath = join(opts.dir, 'supabase', 'config.toml');
  const tomlBlock = '[functions.sentrisk-ci]\nverify_jwt = false\n';
  const toml = existsSync(tomlPath) ? readFileSync(tomlPath, 'utf8') : null;
  if (toml === null) log('No supabase/config.toml found: deploy sentrisk-ci with --no-verify-jwt every time.');
  else if (!/^\[functions\.sentrisk-ci\]\s*$/m.test(toml)) {
    appendFileSync(tomlPath, (toml.endsWith('\n') ? '\n' : '\n\n') + tomlBlock);
    written.push('supabase/config.toml');
  }

  const section = read('agent-section.md');
  for (const file of ['CLAUDE.md', 'AGENTS.md']) {
    const path = join(opts.dir, file);
    if (!existsSync(path)) { writeFileSync(path, section); written.push(file); continue; }
    const text = readFileSync(path, 'utf8');
    if (/^## SentriSK\s*$/m.test(text)) continue;
    appendFileSync(path, (text.endsWith('\n') ? '\n' : '\n\n') + section);
    written.push(file);
  }

  log('Written:');
  for (const w of written) log(`  ${w}`);
  log('Next: map your content table in ' + fnPath + ', then deploy with --no-verify-jwt and run verify.');
  return { written, conflicts };
}
