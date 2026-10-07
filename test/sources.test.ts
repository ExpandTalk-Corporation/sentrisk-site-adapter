import { describe, expect, it, vi } from 'vitest';
import { withSources, type ExcerptInput, type SourceInput, type SourcesProvider } from '../src/sources.js';
import { createSentriskHandler } from '../src/handler.js';
import { createMemoryStorage, samplePost } from '../src/testing.js';

const KEY = 'sk_ci_sources';
const BASE = 'https://ref.supabase.co/functions/v1/sentrisk-ci';

const EDDA: SourceInput = { id: 's-edda', title: 'Poetiska Eddan', author: null, year: 1270, reliability: 'legendary', rights: 'public_domain', citation: 'Codex Regius, ca 1270' };
const RIMBERT: SourceInput = { id: 's-rimbert', title: 'Ansgars liv', author: 'Rimbert', year: 870, reliability: 'secondary', rights: 'public_domain', citation: 'Rimbert, Vita Ansgarii 870' };
const OLD: SourceInput = { id: 's-old', title: 'Gammal tolkning', author: 'X', year: 1901, reliability: 'tertiary', rights: 'copyrighted', citation: 'X 1901', superseded_by: 's-rimbert' };
const NOCITE: SourceInput = { id: 's-nocite', title: 'Ej citerbar', reliability: 'tertiary', rights: 'unknown', citation: 'Y', blocked: true, reason: 'do_not_cite' };
const ALL = [EDDA, RIMBERT, OLD, NOCITE];

const EXCERPTS: ExcerptInput[] = [
  { id: 'e1', source_id: 's-rimbert', field: 'translation_sv', text: 'Ansgar kom till Birka.', translation_kind: 'AI (ogranskad)' },
  { id: 'e2', source_id: 's-rimbert', field: 'original', text: 'Venit Bircam.' },
  { id: 'e3', source_id: 's-other', field: 'original', text: 'belongs to another source' },
];

function provider(overrides: Partial<SourcesProvider> = {}): SourcesProvider {
  return {
    search: vi.fn(async () => ALL),
    get: vi.fn(async (id: string) => ALL.find((s) => s.id === id) ?? null),
    excerpts: vi.fn(async () => EXCERPTS),
    ...overrides,
  };
}

function setup(p: SourcesProvider = provider()) {
  const onError = vi.fn();
  const storage = withSources(createMemoryStorage({ posts: [samplePost()], writeMode: 'queue' }), p);
  const handler = createSentriskHandler({ key: KEY, storage, platform: 'test', onError });
  const get = (path: string) => handler(new Request(BASE + path, { headers: { 'x-sentrisk-ci-key': KEY } }));
  return { storage, get, onError, provider: p };
}

describe('withSources: search', () => {
  it('adds the sources capability', () => {
    expect(setup().storage.capabilities).toContain('sources');
  });

  it('returns citable sources only, without nulls, in the contract shape', async () => {
    const res = await setup().get('/ci/sources?q=Ansgar');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      items: [
        { id: 's-edda', title: 'Poetiska Eddan', year: 1270, reliability: 'legendary', rights: 'public_domain', citation: 'Codex Regius, ca 1270' },
        { id: 's-rimbert', title: 'Ansgars liv', author: 'Rimbert', year: 870, reliability: 'secondary', rights: 'public_domain', citation: 'Rimbert, Vita Ansgarii 870' },
      ],
    });
  });

  it('passes the trimmed q and the clamped limit to the site, and caps the answer at limit', async () => {
    const { get, provider: p } = setup();
    const body = await (await get('/ci/sources?q=%20Ansgar%20&limit=1')).json();
    expect(p.search).toHaveBeenCalledWith({ q: 'Ansgar', limit: 1 });
    expect(body.items).toHaveLength(1);
    await get('/ci/sources?q=a&limit=500');
    expect(p.search).toHaveBeenLastCalledWith({ q: 'a', limit: 20 });
    await get('/ci/sources?q=a');
    expect(p.search).toHaveBeenLastCalledWith({ q: 'a', limit: 10 });
  });

  it('400 for a missing, blank or too long q', async () => {
    const { get } = setup();
    expect((await get('/ci/sources')).status).toBe(400);
    expect((await get('/ci/sources?q=%20%20')).status).toBe(400);
    expect((await get('/ci/sources?q=' + 'a'.repeat(201))).status).toBe(400);
  });

  it('an invalid row from the site is a generic 500 reported to onError', async () => {
    const bad = provider({ search: async () => [{ ...EDDA, reliability: 'mythical' as SourceInput['reliability'] }] });
    const { get, onError } = setup(bad);
    const res = await get('/ci/sources?q=a');
    expect(res.status).toBe(500);
    expect(await res.text()).toBe('{"error":"internal"}');
    expect(onError).toHaveBeenCalled();
  });
});

describe('withSources: one source', () => {
  it('a citable source has blocked: false', async () => {
    const body = await (await setup().get('/ci/sources/s-rimbert')).json();
    expect(body).toEqual({ id: 's-rimbert', title: 'Ansgars liv', author: 'Rimbert', year: 870, reliability: 'secondary', rights: 'public_domain', citation: 'Rimbert, Vita Ansgarii 870', blocked: false });
  });

  it('a superseded source answers 200 with blocked, reason and superseded_by', async () => {
    const body = await (await setup().get('/ci/sources/s-old')).json();
    expect(body).toMatchObject({ id: 's-old', blocked: true, reason: 'superseded', superseded_by: 's-rimbert' });
  });

  it('a do_not_cite source answers 200 with blocked and reason', async () => {
    const body = await (await setup().get('/ci/sources/s-nocite')).json();
    expect(body).toMatchObject({ blocked: true, reason: 'do_not_cite' });
    expect(body).not.toHaveProperty('superseded_by');
  });

  it('blocked: true without a reason is reported as do_not_cite', async () => {
    const p = provider({ get: async () => ({ ...RIMBERT, blocked: true }) });
    expect(await (await setup(p).get('/ci/sources/s-rimbert')).json()).toMatchObject({ blocked: true, reason: 'do_not_cite' });
  });

  it('404 for an unknown source; an encoded id round-trips', async () => {
    const { get, provider: p } = setup();
    expect((await get('/ci/sources/nope')).status).toBe(404);
    await get('/ci/sources/' + encodeURIComponent('a/b:c'));
    expect(p.get).toHaveBeenLastCalledWith('a/b:c');
  });
});

describe('withSources: excerpts', () => {
  it('returns the source\'s own excerpts with translation_kind null when missing', async () => {
    const { get, provider: p } = setup();
    const body = await (await get('/ci/sources/s-rimbert/excerpts?q=Birka')).json();
    expect(p.excerpts).toHaveBeenCalledWith('s-rimbert', { q: 'Birka', limit: 6 });
    expect(body).toEqual({
      items: [
        { id: 'e1', source_id: 's-rimbert', field: 'translation_sv', text: 'Ansgar kom till Birka.', translation_kind: 'AI (ogranskad)' },
        { id: 'e2', source_id: 's-rimbert', field: 'original', text: 'Venit Bircam.', translation_kind: null },
      ],
    });
  });

  it('clamps limit to 12 and caps the answer', async () => {
    const { get, provider: p } = setup();
    await get('/ci/sources/s-rimbert/excerpts?q=a&limit=99');
    expect(p.excerpts).toHaveBeenLastCalledWith('s-rimbert', { q: 'a', limit: 12 });
    const body = await (await get('/ci/sources/s-rimbert/excerpts?q=a&limit=1')).json();
    expect(body.items).toHaveLength(1);
  });

  it('404 for an unknown source, 403 source_blocked for a blocked one, 400 without q', async () => {
    const { get, provider: p } = setup();
    expect((await get('/ci/sources/nope/excerpts?q=a')).status).toBe(404);
    const blocked = await get('/ci/sources/s-old/excerpts?q=a');
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toEqual({ error: 'source_blocked' });
    expect(p.excerpts).not.toHaveBeenCalled();
    expect((await get('/ci/sources/s-rimbert/excerpts')).status).toBe(400);
  });
});

describe('sources routes without the capability', () => {
  it('405 not_supported on a storage without sources', async () => {
    const handler = createSentriskHandler({ key: KEY, storage: createMemoryStorage({ posts: [] }), platform: 'test' });
    const res = await handler(new Request(BASE + '/ci/sources?q=a', { headers: { 'x-sentrisk-ci-key': KEY } }));
    expect(res.status).toBe(405);
    expect(await res.json()).toEqual({ error: 'not_supported' });
  });

  it('/excerpts on any other route is 404', async () => {
    const { get } = setup();
    expect((await get('/ci/posts/' + encodeURIComponent('sv:/om-oss') + '/excerpts')).status).toBe(404);
  });

  it('GET /ci/pages/x/excerpts on a storage without the pages capability is 404 not_found (ruling: sub-route check runs before the capability gate)', async () => {
    const handler = createSentriskHandler({ key: KEY, storage: createMemoryStorage({ posts: [], capabilities: [] }), platform: 'test' });
    const res = await handler(new Request(BASE + '/ci/pages/x/excerpts', { headers: { 'x-sentrisk-ci-key': KEY } }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });
});
