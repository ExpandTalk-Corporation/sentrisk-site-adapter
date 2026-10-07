import { describe, expect, it } from 'vitest';
import { createTableStorage, type TableStorageConfig } from '../src/table-storage.js';
import { createSentriskHandler } from '../src/handler.js';
import { createMemoryStorage, memoryProposals, memoryTable, samplePost } from '../src/testing.js';
import { formMarker } from '../src/markers.js';

const KEY = 'sk_ci_h1_body';
const BASE = 'https://ref.supabase.co/functions/v1/sentrisk-ci';
const FORM = '11111111-1111-4111-8111-111111111111';

// Shaped like vikingage content_pages: separate title, h1 and body columns per language.
function rows() {
  return [
    { url: '/sv/ledung', en_url: '/en/leidang', title_sv: 'Ledung', title_en: 'Leidang', h1_sv: 'Ledungen', h1_en: 'The leidang', seo_title_sv: 'Ledung | Vikingage', seo_title_en: 'Leidang | Vikingage', meta_description_sv: 'Sv', meta_description_en: 'En', body_sv: '<p>Ledungen var omstridd.</p>', body_en: '<p>The leidang was disputed.</p>', updated_at: '2026-10-01' },
    { url: '/sv/segel', en_url: null, title_sv: 'Segel', title_en: null, h1_sv: 'Segel', h1_en: null, seo_title_sv: 'Segel', seo_title_en: null, meta_description_sv: '', meta_description_en: null, body_sv: '<p>Segel.</p>', body_en: null, updated_at: '2026-10-02' },
  ];
}

const LANGS: TableStorageConfig['languages'] = {
  sv: { url: 'url', title: 'title_sv', h1: 'h1_sv', seo_title: 'seo_title_sv', meta_description: 'meta_description_sv', content: 'body_sv' },
  en: { url: 'en_url', title: 'title_en', h1: 'h1_en', seo_title: 'seo_title_en', meta_description: 'meta_description_en', content: 'body_en' },
};

function setup(writeMode: 'direct' | 'queue' = 'queue', extra: Partial<TableStorageConfig> = {}) {
  const table = memoryTable(rows());
  const proposals = memoryProposals();
  const storage = createTableStorage({ table, proposals, writeMode, key: 'url', baseUrl: 'https://vikingage.se', modified: 'updated_at', languages: LANGS, body: true, ...extra });
  const handler = createSentriskHandler({ key: KEY, storage, platform: 'test' });
  const post = (path: string, body: unknown) => handler(new Request(BASE + path, {
    method: 'POST', headers: { 'x-sentrisk-ci-key': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
  const get = (path: string) => handler(new Request(BASE + path, { headers: { 'x-sentrisk-ci-key': KEY } }));
  return { table, proposals, storage, post, get };
}

const enc = encodeURIComponent;

describe('table storage: capabilities', () => {
  it('announces h1 when every language maps h1, and body when body: true', () => {
    expect(setup().storage.capabilities).toEqual(expect.arrayContaining(['h1', 'body']));
  });
  it('announces neither without the new config (0.1.0 behaviour)', () => {
    const langs = { sv: { url: 'url', title: 'title_sv', seo_title: 'seo_title_sv', meta_description: 'meta_description_sv', content: 'body_sv' } };
    const s = createTableStorage({ table: memoryTable(rows()), writeMode: 'direct', key: 'url', baseUrl: 'https://vikingage.se', languages: langs });
    expect(s.capabilities).toEqual(['posts', 'pages', 'resolve', 'patch', 'drafts', 'components']);
  });
  it('rejects h1 mapped for only some languages, and body: true without a content column', () => {
    const base = { table: memoryTable(rows()), writeMode: 'direct' as const, key: 'url', baseUrl: 'https://vikingage.se' };
    expect(() => createTableStorage({ ...base, languages: { sv: LANGS.sv!, en: { ...LANGS.en!, h1: undefined } } })).toThrow(/h1/);
    expect(() => createTableStorage({ ...base, body: true, languages: { sv: { ...LANGS.sv!, content: undefined } } })).toThrow(/content/);
  });
});

describe('h1', () => {
  it('getPost includes h1', async () => {
    const body = await (await setup().get('/ci/posts/' + enc('en:/sv/ledung'))).json();
    expect(body.h1).toBe('The leidang');
  });

  it('queue patch with h1 becomes a proposal with the h1 column and its original', async () => {
    const { post, proposals, table } = setup();
    const res = await post('/ci/patch/' + enc('sv:/sv/ledung'), { seo_title: 'Ledungen | Vikingage', h1: 'Ledungen i Sverige', expected: { h1: 'Ledungen', seo_title: 'Ledung | Vikingage' } });
    expect(res.status).toBe(202);
    expect(proposals.items[0]).toMatchObject({
      post_id: 'sv:/sv/ledung', lang: 'sv',
      fields: { seo_title_sv: 'Ledungen | Vikingage', h1_sv: 'Ledungen i Sverige' },
      original: { seo_title_sv: 'Ledung | Vikingage', h1_sv: 'Ledungen' },
    });
    expect(table.rows[0]?.h1_sv).toBe('Ledungen');
  });

  it('direct patch reports h1 in updated', async () => {
    const { storage, table } = setup('direct');
    expect(await storage.patch('sv:/sv/ledung', { h1: 'Ny rubrik' })).toEqual({ updated: ['h1'], url: 'https://vikingage.se/sv/ledung' });
    expect(table.rows[0]?.h1_sv).toBe('Ny rubrik');
  });

  it('a stale expected.h1 is 409 conflict and writes nothing', async () => {
    const { post, proposals } = setup();
    const res = await post('/ci/patch/' + enc('sv:/sv/ledung'), { h1: 'X', expected: { h1: 'something else' } });
    expect(res.status).toBe(409);
    expect(proposals.items).toHaveLength(0);
  });

  it('h1 on a storage without the h1 capability is 405 not_supported, not silently dropped', async () => {
    const storage = createMemoryStorage({ posts: [samplePost()] });
    const handler = createSentriskHandler({ key: KEY, storage, platform: 'test' });
    const res = await handler(new Request(BASE + '/ci/patch/' + enc('sv:/om-oss'), {
      method: 'POST', headers: { 'x-sentrisk-ci-key': KEY }, body: JSON.stringify({ seo_title: 'Ny', h1: 'Ny' }),
    }));
    expect(res.status).toBe(405);
    expect((await storage.getPost('sv:/om-oss'))?.seo_title).toBe('Om oss | Example');
  });
});

describe('body', () => {
  it('queue draft with body_html for both languages is one proposal with body_sv and body_en', async () => {
    const { post, proposals } = setup();
    const res = await post('/ci/drafts', {
      post_id: 'sv:/sv/ledung', enhancement_id: 'enh-1',
      body_html: { sv: '<p>Ny svensk text.</p>', en: '<p><em>AI translation (unreviewed) of the Swedish text.</em></p><p>New.</p>' },
      expected: { body_html: { sv: '<p>Ledungen var omstridd.</p>', en: '<p>The leidang was disputed.</p>' } },
    });
    expect(res.status).toBe(202);
    expect(proposals.items).toHaveLength(1);
    expect(proposals.items[0]).toMatchObject({
      post_id: 'sv:/sv/ledung', lang: 'sv', enhancement_id: 'enh-1',
      fields: { body_sv: '<p>Ny svensk text.</p>', body_en: '<p><em>AI translation (unreviewed) of the Swedish text.</em></p><p>New.</p>' },
      original: { body_sv: '<p>Ledungen var omstridd.</p>', body_en: '<p>The leidang was disputed.</p>' },
    });
  });

  it('a stale expected.body_html is 409 conflict', async () => {
    const { post, proposals } = setup();
    const res = await post('/ci/drafts', { post_id: 'sv:/sv/ledung', body_html: { sv: '<p>X</p>' }, expected: { body_html: { sv: '<p>changed on the site</p>' } } });
    expect(res.status).toBe(409);
    expect(proposals.items).toHaveLength(0);
  });

  it('a language the page lacks is 404; a language the site lacks is 400', async () => {
    const { post } = setup();
    expect((await post('/ci/drafts', { post_id: 'sv:/sv/segel', body_html: { en: '<p>Sail</p>' } })).status).toBe(404);
    expect((await post('/ci/drafts', { post_id: 'sv:/sv/segel', body_html: { de: '<p>Segel</p>' } })).status).toBe(400);
  });

  it('body_html together with content or form_id is 400', async () => {
    const { post } = setup();
    expect((await post('/ci/drafts', { post_id: 'sv:/sv/ledung', body_html: { sv: '<p>A</p>' }, content: '<p>B</p>' })).status).toBe(400);
    expect((await post('/ci/drafts', { post_id: 'sv:/sv/ledung', body_html: { sv: '<p>A</p>' }, form_id: FORM })).status).toBe(400);
  });

  it('direct draft with body_html writes the body columns', async () => {
    const { storage, table } = setup('direct');
    await storage.createDraft({ post_id: 'en:/sv/ledung', body_html: { sv: '<p>S</p>', en: '<p>E</p>' } });
    expect(table.rows[0]).toMatchObject({ body_sv: '<p>S</p>', body_en: '<p>E</p>' });
  });

  it('body_html on a storage without body is 405 not_supported', async () => {
    const { post } = setup('queue', { body: false });
    expect((await post('/ci/drafts', { post_id: 'sv:/sv/ledung', body_html: { sv: '<p>A</p>' } })).status).toBe(405);
  });

  it('body_html with an empty string value is 400 invalid_body, not an erased body', async () => {
    const { post, table } = setup();
    const res = await post('/ci/drafts', { post_id: 'sv:/sv/ledung', body_html: { sv: '' } });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_body');
    expect(table.rows[0]?.body_sv).toBe('<p>Ledungen var omstridd.</p>');
  });

  it('expected.body_html with an empty string value still passes schema (guards a page expected to be empty)', async () => {
    const { post } = setup();
    const res = await post('/ci/drafts', { post_id: 'sv:/sv/ledung', body_html: { sv: '<p>New</p>' }, expected: { body_html: { sv: '' } } });
    // body_sv is not actually empty, so this proves the schema let '' through and the conflict guard caught it.
    expect(res.status).toBe(409);
  });

  it('body_html is stored exactly as sent (an existing form marker is the caller\'s responsibility)', async () => {
    const { storage, proposals } = setup();
    await storage.createDraft({ post_id: 'sv:/sv/ledung', body_html: { sv: '<p>A</p>\n\n' + formMarker(FORM) } });
    expect(proposals.items[0]?.fields).toEqual({ body_sv: '<p>A</p>\n\n' + formMarker(FORM) });
  });
});

describe('memory storage (testing helper)', () => {
  it('supports h1 and body_html when the capabilities are given', async () => {
    const storage = createMemoryStorage({
      posts: [samplePost({ h1: 'Om oss', pair_id: 'en:/om-oss' }), samplePost({ id: 'en:/om-oss', lang: 'en', url: 'https://example.com/en/about', pair_id: 'sv:/om-oss' })],
      writeMode: 'queue',
      capabilities: ['posts', 'patch', 'drafts', 'h1', 'body'],
    });
    expect((await storage.getPost('en:/om-oss'))?.h1).toBe('');
    expect(await storage.patch('sv:/om-oss', { h1: 'Om oss och vikingar' })).toEqual({ queued: true, proposal_id: 'p1' });
    await storage.createDraft({ post_id: 'sv:/om-oss', body_html: { sv: '<p>S</p>', en: '<p>E</p>' } });
    expect(storage.proposals[1]).toEqual({ id: 'p2', post_id: 'sv:/om-oss', fields: { body_sv: '<p>S</p>', body_en: '<p>E</p>' } });
  });
});

// Controller ruling: expected.h1 / expected.body_html must also be gated on the matching capability,
// on both patch and drafts, rather than silently passed through to a storage that cannot honour them.
describe('expected guards without the matching capability', () => {
  const storageWithoutH1OrBody = () => createMemoryStorage({ posts: [samplePost()] });

  it('patch with expected.h1 on a storage without h1 is 405 not_supported', async () => {
    const storage = storageWithoutH1OrBody();
    const handler = createSentriskHandler({ key: KEY, storage, platform: 'test' });
    const res = await handler(new Request(BASE + '/ci/patch/' + enc('sv:/om-oss'), {
      method: 'POST', headers: { 'x-sentrisk-ci-key': KEY }, body: JSON.stringify({ seo_title: 'Ny', expected: { h1: 'Gammal rubrik' } }),
    }));
    expect(res.status).toBe(405);
  });

  it('patch with expected.body_html on a storage without body is 405 not_supported', async () => {
    const storage = storageWithoutH1OrBody();
    const handler = createSentriskHandler({ key: KEY, storage, platform: 'test' });
    const res = await handler(new Request(BASE + '/ci/patch/' + enc('sv:/om-oss'), {
      method: 'POST', headers: { 'x-sentrisk-ci-key': KEY }, body: JSON.stringify({ seo_title: 'Ny', expected: { body_html: { sv: '<p>Gammal</p>' } } }),
    }));
    expect(res.status).toBe(405);
  });

  it('drafts with expected.h1 on a storage without h1 is 405 not_supported', async () => {
    const storage = storageWithoutH1OrBody();
    const handler = createSentriskHandler({ key: KEY, storage, platform: 'test' });
    const res = await handler(new Request(BASE + '/ci/drafts', {
      method: 'POST', headers: { 'x-sentrisk-ci-key': KEY }, body: JSON.stringify({ post_id: 'sv:/om-oss', title: 'Ny titel', expected: { h1: 'Gammal rubrik' } }),
    }));
    expect(res.status).toBe(405);
  });

  it('drafts with expected.body_html (no top-level body_html) on a storage without body is 405 not_supported', async () => {
    const storage = storageWithoutH1OrBody();
    const handler = createSentriskHandler({ key: KEY, storage, platform: 'test' });
    const res = await handler(new Request(BASE + '/ci/drafts', {
      method: 'POST', headers: { 'x-sentrisk-ci-key': KEY }, body: JSON.stringify({ post_id: 'sv:/om-oss', title: 'Ny titel', expected: { body_html: { sv: '<p>Gammal</p>' } } }),
    }));
    expect(res.status).toBe(405);
  });
});
