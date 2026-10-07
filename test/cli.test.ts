import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runInit } from '../src/cli/init.js';
import { runVerify } from '../src/cli/verify.js';
import { runForms } from '../src/cli/forms.js';
import { createSentriskHandler } from '../src/handler.js';
import { createMemoryStorage, samplePost } from '../src/testing.js';

function siteDir(withSupabase = true) {
  const dir = mkdtempSync(join(tmpdir(), 'sentrisk-init-'));
  if (withSupabase) mkdirSync(join(dir, 'supabase', 'migrations'), { recursive: true });
  return dir;
}
const quiet = () => {};

describe('init', () => {
  it('writes the function, migration and agent sections', async () => {
    const dir = siteDir();
    const r = await runInit({ dir, now: new Date('2026-10-01T12:34:56Z'), log: quiet });
    expect(r.conflicts).toEqual([]);
    expect(existsSync(join(dir, 'supabase/functions/sentrisk-ci/index.ts'))).toBe(true);
    expect(readdirSync(join(dir, 'supabase/migrations'))).toEqual(['20261001123456_sentrisk_proposals.sql']);
    for (const f of ['CLAUDE.md', 'AGENTS.md']) expect(readFileSync(join(dir, f), 'utf8')).toContain('## SentriSK');
  });

  it('agent section names --no-verify-jwt', async () => {
    const dir = siteDir();
    await runInit({ dir, log: quiet });
    expect(readFileSync(join(dir, 'AGENTS.md'), 'utf8')).toContain('--no-verify-jwt');
    expect(readFileSync(join(dir, 'supabase/functions/sentrisk-ci/index.ts'), 'utf8')).toContain('--no-verify-jwt');
  });

  it('0.2.0 templates mention rules, sources and the vendored build', async () => {
    const dir = siteDir();
    await runInit({ dir, log: quiet });
    expect(readFileSync(join(dir, 'AGENTS.md'), 'utf8')).toContain('withRules');
    const fn = readFileSync(join(dir, 'supabase/functions/sentrisk-ci/index.ts'), 'utf8');
    expect(fn).toContain('@sentrisk/site-adapter@^0.2.0');
    expect(fn).not.toContain('@^0.1.0');
    expect(fn).toContain('./vendor/site-adapter/mod.js');
  });

  it('appends to an existing CLAUDE.md without touching its content', async () => {
    const dir = siteDir();
    writeFileSync(join(dir, 'CLAUDE.md'), '# Site rules\n\nKeep it honest.\n');
    await runInit({ dir, log: quiet });
    const text = readFileSync(join(dir, 'CLAUDE.md'), 'utf8');
    expect(text.startsWith('# Site rules\n\nKeep it honest.\n')).toBe(true);
    expect(text).toContain('## SentriSK');
  });

  it('aborts without writing anything when the function already exists', async () => {
    const dir = siteDir();
    mkdirSync(join(dir, 'supabase/functions/sentrisk-ci'), { recursive: true });
    writeFileSync(join(dir, 'supabase/functions/sentrisk-ci/index.ts'), '// mine');
    const r = await runInit({ dir, log: quiet });
    expect(r.conflicts).toEqual(['supabase/functions/sentrisk-ci/index.ts']);
    expect(r.written).toEqual([]);
    expect(readFileSync(join(dir, 'supabase/functions/sentrisk-ci/index.ts'), 'utf8')).toBe('// mine');
    expect(existsSync(join(dir, 'AGENTS.md'))).toBe(false);
  });

  it('treats an existing proposals migration as a conflict', async () => {
    const dir = siteDir();
    writeFileSync(join(dir, 'supabase/migrations/20250101000000_sentrisk_proposals.sql'), '-- old');
    const r = await runInit({ dir, log: quiet });
    expect(r.conflicts).toEqual(['supabase/migrations/20250101000000_sentrisk_proposals.sql']);
  });

  it('does not add a second SentriSK section', async () => {
    const dir = siteDir();
    writeFileSync(join(dir, 'AGENTS.md'), '## SentriSK\nalready here\n');
    await runInit({ dir, log: quiet });
    expect(readFileSync(join(dir, 'AGENTS.md'), 'utf8')).toBe('## SentriSK\nalready here\n');
  });

  it('explains when there is no supabase directory', async () => {
    const r = await runInit({ dir: siteDir(false), log: quiet });
    expect(r.error).toMatch(/supabase/);
    expect(r.written).toEqual([]);
  });
});

describe('verify', () => {
  it('exits 0 against a correct adapter and 1 against a broken one', async () => {
    const handler = createSentriskHandler({ key: 'k', storage: createMemoryStorage({ posts: [samplePost()] }), platform: 't' });
    const f = ((i: RequestInfo | URL, init?: RequestInit) => handler(new Request(i, init))) as typeof fetch;
    expect(await runVerify({ apiUrl: 'https://x.test/fn', key: 'k', fetch: f, log: quiet })).toBe(0);
    const down = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    expect(await runVerify({ apiUrl: 'https://x.test/fn', key: 'k', fetch: down, log: quiet })).toBe(1);
  });
});

describe('forms', () => {
  it('prints placements and sends the key and site', async () => {
    const lines: string[] = [];
    let sent: { url: string; init: RequestInit } | null = null;
    const f = (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return new Response(JSON.stringify({ components: [
        { page_url: 'https://vikingage.se/kontakt', form_id: 'f1', form_name: 'Kontakt', template_type: 'contact', placement: 'slot', slot: 'kontakt', status: 'assigned', last_seen_at: null },
      ] }), { status: 200 });
    }) as unknown as typeof fetch;
    const code = await runForms({ site: 'site-1', key: 'k', fetch: f, log: (s) => lines.push(s) });
    expect(code).toBe(0);
    expect(sent!.url).toBe('https://hpbtxvvcgjwjpbvidjef.supabase.co/functions/v1/site-components');
    expect((sent!.init.headers as Record<string, string>)['x-sentrisk-ci-key']).toBe('k');
    expect(JSON.parse(String(sent!.init.body))).toEqual({ action: 'list', site: 'site-1' });
    expect(lines.join('\n')).toContain('https://vikingage.se/kontakt');
    expect(lines.join('\n')).toContain('never seen');
  });

  it('exits 1 with a clear message on 401', async () => {
    const lines: string[] = [];
    const f = (async () => new Response('{"error":"unauthorized"}', { status: 401 })) as unknown as typeof fetch;
    expect(await runForms({ site: 's', key: 'bad', fetch: f, log: (s) => lines.push(s) })).toBe(1);
    expect(lines.join('\n')).toMatch(/key/i);
  });
});
