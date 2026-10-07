import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { rulesVersion, withRules, type RulesInput } from '../src/rules.js';
import { createSentriskHandler } from '../src/handler.js';
import { createMemoryStorage, samplePost } from '../src/testing.js';

const KEY = 'sk_ci_rules';
const BASE = 'https://ref.supabase.co/functions/v1/sentrisk-ci';

const RULES: RulesInput = {
  name: 'Vikingage innehållsregler',
  documents: [
    { id: 'tonalitetsguide', title: 'Tonalitetsguide', markdown: '# Tonalitet\n\n| Undvik | Skriv i stället |\n|---|---|\n| episk | stor |' },
    { id: 'hederlighet', title: 'Hederlighet och källkritik', markdown: 'Belagt eller markerat obelagt, aldrig påhittat.' },
  ],
};

const expectedVersion = (input: RulesInput) =>
  createHash('sha256').update(JSON.stringify(input.documents.map(({ id, title, markdown }) => ({ id, title, markdown }))), 'utf8').digest('hex');

function setup(rules: RulesInput = RULES) {
  const storage = withRules(createMemoryStorage({ posts: [samplePost()], writeMode: 'queue' }), rules);
  const handler = createSentriskHandler({ key: KEY, storage, platform: 'test' });
  const get = (path: string) => handler(new Request(BASE + path, { headers: { 'x-sentrisk-ci-key': KEY } }));
  return { storage, handler, get };
}

describe('rulesVersion', () => {
  it('is the hex sha-256 of the canonical documents', async () => {
    expect(await rulesVersion(RULES.documents)).toBe(expectedVersion(RULES));
    expect(await rulesVersion(RULES.documents)).toMatch(/^[0-9a-f]{64}$/);
  });
  it('changes when one character of a document changes, and ignores extra properties', async () => {
    const changed = RULES.documents.map((d, i) => (i === 1 ? { ...d, markdown: d.markdown + '!' } : d));
    expect(await rulesVersion(changed)).not.toBe(await rulesVersion(RULES.documents));
    const extra = RULES.documents.map((d) => ({ ...d, note: 'x' }));
    expect(await rulesVersion(extra)).toBe(await rulesVersion(RULES.documents));
  });
});

describe('rulesVersion test vector', () => {
  it('matches the value asserted by the Deno vendor test (UTF-8, same JSON)', async () => {
    const documents = [{ id: 'guide', title: 'Guide', markdown: '# Guide: belagt eller markerat obelagt, aldrig påhittat' }];
    expect(await rulesVersion(documents)).toBe('b4f67e3ede25c5648a4845e5ed51a1fc35eebfbc8f20ecda48ba720b5baa96d0');
  });
});

describe('withRules', () => {
  it('adds the rules capability and keeps the inner capabilities', () => {
    const { storage } = setup();
    expect(storage.capabilities).toContain('rules');
    expect(storage.capabilities).toContain('posts');
    expect(storage.capabilities.filter((c) => c === 'rules')).toHaveLength(1);
  });

  it('GET /ci/rules returns name, version and the documents', async () => {
    const res = await setup().get('/ci/rules');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: 'Vikingage innehållsregler', version: expectedVersion(RULES), documents: RULES.documents });
  });

  it('health announces rules', async () => {
    const body = await (await setup().get('/ci/health')).json();
    expect(body.capabilities).toContain('rules');
  });

  it('the inner storage still serves posts', async () => {
    expect((await setup().get('/ci/posts/' + encodeURIComponent('sv:/om-oss'))).status).toBe(200);
  });

  it('rejects an invalid configuration at startup', () => {
    const inner = createMemoryStorage({ posts: [] });
    expect(() => withRules(inner, { name: '', documents: RULES.documents })).toThrow(/name/);
    expect(() => withRules(inner, { name: 'x', documents: [] })).toThrow(/documents/);
    expect(() => withRules(inner, { name: 'x', documents: [{ id: 'Bad Id', title: 't', markdown: 'm' }] })).toThrow(/id/);
    expect(() => withRules(inner, { name: 'x', documents: [{ id: 'a', title: 't', markdown: 'm' }, { id: 'a', title: 't', markdown: 'm' }] })).toThrow(/duplicate/);
    expect(() => withRules(inner, { name: 'x', documents: [{ id: 'a', title: 't', markdown: '   ' }] })).toThrow(/markdown/);
  });
});

describe('/ci/rules without the capability', () => {
  it('is 405 not_supported on a storage without rules', async () => {
    const handler = createSentriskHandler({ key: KEY, storage: createMemoryStorage({ posts: [] }), platform: 'test' });
    const res = await handler(new Request(BASE + '/ci/rules', { headers: { 'x-sentrisk-ci-key': KEY } }));
    expect(res.status).toBe(405);
    expect(await res.json()).toEqual({ error: 'not_supported' });
  });
  it('POST /ci/rules is 404', async () => {
    const { handler } = setup();
    expect((await handler(new Request(BASE + '/ci/rules', { method: 'POST', headers: { 'x-sentrisk-ci-key': KEY } }))).status).toBe(404);
  });
});
