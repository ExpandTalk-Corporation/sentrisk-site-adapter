import { describe, expect, it } from 'vitest';
import { runContractSuite } from '../src/contract-suite.js';
import { createSentriskHandler } from '../src/handler.js';
import { withRules } from '../src/rules.js';
import { withSources, type SourceInput, type SourcesProvider } from '../src/sources.js';
import { withStaticPages } from '../src/static-pages.js';
import { createMemoryStorage, samplePost } from '../src/testing.js';
import type { Storage } from '../src/contract.js';

const KEY = 'sk_ci_suite_v2';
const API = 'https://ref.supabase.co/functions/v1/sentrisk-ci';

const SOURCE: SourceInput = { id: 's1', title: 'Ansgars liv', author: 'Rimbert', year: 870, reliability: 'secondary', rights: 'public_domain', citation: 'Rimbert 870' };
const PROVIDER: SourcesProvider = {
  search: async () => [SOURCE],
  get: async (id) => (id === 's1' ? SOURCE : null),
  excerpts: async (id) => [{ id: 'e1', source_id: id, field: 'translation_sv', text: 'Ansgar kom till Birka.', translation_kind: null }],
};

function fullStorage(): Storage {
  const inner = createMemoryStorage({
    posts: [samplePost({ h1: 'Om oss' })],
    writeMode: 'queue',
    capabilities: ['posts', 'pages', 'resolve', 'patch', 'drafts', 'components', 'h1', 'body'],
  });
  return withSources(withRules(inner, { name: 'Regler', documents: [{ id: 'guide', title: 'Guide', markdown: '# Guide' }] }), PROVIDER);
}

function fetchFor(handler: (r: Request) => Promise<Response>): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) => handler(new Request(input, init))) as typeof fetch;
}

async function suite(storage: Storage) {
  const handler = createSentriskHandler({ key: KEY, storage, platform: 'test', onError: () => {} });
  return runContractSuite({ apiUrl: API, key: KEY, fetch: fetchFor(handler) });
}

describe('runContractSuite: 0.2.0 capabilities', () => {
  it('runs and passes the rules, sources, h1 and body checks when they are announced', async () => {
    const checks = await suite(fullStorage());
    expect(checks.filter((c) => !c.ok)).toEqual([]);
    expect(checks.map((c) => c.name)).toEqual(expect.arrayContaining([
      'post has h1', 'rejects an invalid h1', 'rejects an invalid body_html',
      'serves rules', 'rules version is stable',
      'sources requires q', 'searches sources', '404 for an unknown source', 'gets one source', 'lists source excerpts',
    ]));
  });

  it('skips them when they are not announced (0.1.0 adapters and WordPress)', async () => {
    const checks = await suite(createMemoryStorage({ posts: [samplePost()] }));
    expect(checks.map((c) => c.name)).not.toContain('serves rules');
    expect(checks.map((c) => c.name)).not.toContain('searches sources');
    expect(checks.filter((c) => !c.ok)).toEqual([]);
  });

  it('fails "serves rules" when the version is not a sha-256 hex', async () => {
    const storage = fullStorage();
    storage.getRules = async () => ({ name: 'x', version: 'v1', documents: [{ id: 'a', title: 'A', markdown: 'm' }] });
    const checks = await suite(storage);
    expect(checks.find((c) => c.name === 'serves rules')?.ok).toBe(false);
  });

  it('fails "searches sources" when an item has an unknown reliability', async () => {
    const storage = fullStorage();
    storage.searchSources = async () => [{ id: 's1', title: 'T', reliability: 'mythical' as 'primary', rights: 'public_domain', citation: 'c' }];
    const checks = await suite(storage);
    expect(checks.find((c) => c.name === 'searches sources')?.ok).toBe(false);
  });

  it('passes through withStaticPages wrapped around the full storage', async () => {
    const storage = withStaticPages(fullStorage(), [{ path: '/kontakt', lang: 'sv', title: 'Kontakt', slots: ['kontakt'] }], { baseUrl: 'https://example.com' });
    expect(storage.capabilities).toEqual(expect.arrayContaining(['rules', 'sources', 'h1', 'body', 'components']));
    const checks = await suite(storage);
    expect(checks.filter((c) => !c.ok)).toEqual([]);
    expect(checks.map((c) => c.name)).toContain('lists source excerpts');
  });
});
