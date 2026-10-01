import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTableStorage } from '../src/table-storage.js';
import { memoryProposals, memoryTable } from '../src/testing.js';
import { runContractSuite } from '../src/contract-suite.js';
import { runInit } from '../src/cli/init.js';
import type { Row } from '../src/table-storage.js';

const FORM = '11111111-1111-4111-8111-111111111111';

function storage(writeMode: 'direct' | 'queue', body: string, withModified = true) {
  const table = memoryTable([{ url: '/a', h1: 'A', seo: 'Old', meta: 'M', body, updated_at: '2026-09-01T00:00:00Z' }]);
  const guards: Row[] = [];
  const original = table.updateGuarded.bind(table);
  table.updateGuarded = async (k, key, changes, guard) => { guards.push(guard); return original(k, key, changes, guard); };
  const proposals = memoryProposals();
  const s = createTableStorage({
    table, proposals, writeMode, key: 'url', baseUrl: 'https://x.se', ...(withModified ? { modified: 'updated_at' } : {}),
    languages: { sv: { url: 'url', title: 'h1', seo_title: 'seo', meta_description: 'meta', content: 'body' } },
  });
  return { s, guards, table, proposals };
}

describe('Important 1: large columns are never guarded by value', () => {
  it('guards a long content column via the modified column instead', async () => {
    const { s, guards } = storage('direct', 'x'.repeat(5000));
    await s.patch('sv:/a', { form_id: FORM });
    expect(guards[0]).not.toHaveProperty('body');
    expect(guards[0]).toEqual({ updated_at: '2026-09-01T00:00:00Z' });
  });
  it('still guards short columns by value', async () => {
    const { s, guards } = storage('direct', 'short');
    await s.patch('sv:/a', { seo_title: 'New' });
    expect(guards[0]).toEqual({ seo: 'Old' });
  });
});

describe('Important 2: expected values give 409 when the site changed since SentriSK read it', () => {
  it('patch with a stale expected seo_title is a conflict and writes nothing', async () => {
    const { s, table } = storage('direct', 'b');
    await expect(s.patch('sv:/a', { seo_title: 'New', expected: { seo_title: 'What SentriSK saw' } })).rejects.toMatchObject({ code: 'conflict' });
    expect(table.rows[0]?.seo).toBe('Old');
  });
  it('patch with a matching expected value goes through', async () => {
    const { s, table } = storage('direct', 'b');
    await s.patch('sv:/a', { seo_title: 'New', expected: { seo_title: 'Old' } });
    expect(table.rows[0]?.seo).toBe('New');
  });
  it('queue mode also refuses a stale proposal', async () => {
    const { s, proposals } = storage('queue', 'b');
    await expect(s.createDraft({ post_id: 'sv:/a', meta_description: 'N', expected: { meta_description: 'stale' } })).rejects.toMatchObject({ code: 'conflict' });
    expect(proposals.items).toHaveLength(0);
  });
});

describe('Important 3: the verify_jwt trap', () => {
  it('verify names --no-verify-jwt when health answers 401', async () => {
    const f = (async () => new Response('{"code":401,"message":"Invalid JWT"}', { status: 401 })) as unknown as typeof fetch;
    const checks = await runContractSuite({ apiUrl: 'https://x.test/fn', key: 'k', fetch: f });
    expect(checks[0]?.ok).toBe(false);
    expect(checks[0]?.detail).toContain('--no-verify-jwt');
  });
  it('init adds verify_jwt = false to supabase/config.toml', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sentrisk-jwt-'));
    mkdirSync(join(dir, 'supabase', 'migrations'), { recursive: true });
    writeFileSync(join(dir, 'supabase', 'config.toml'), 'project_id = "abc"\n');
    await runInit({ dir, log: () => {} });
    const toml = readFileSync(join(dir, 'supabase', 'config.toml'), 'utf8');
    expect(toml.startsWith('project_id = "abc"\n')).toBe(true);
    expect(toml).toContain('[functions.sentrisk-ci]\nverify_jwt = false');
  });
  it('init does not duplicate an existing sentrisk-ci block', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sentrisk-jwt-'));
    mkdirSync(join(dir, 'supabase', 'migrations'), { recursive: true });
    const existing = '[functions.sentrisk-ci]\nverify_jwt = false\n';
    writeFileSync(join(dir, 'supabase', 'config.toml'), existing);
    await runInit({ dir, log: () => {} });
    expect(readFileSync(join(dir, 'supabase', 'config.toml'), 'utf8')).toBe(existing);
  });
});
