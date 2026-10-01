import { describe, expect, it, vi } from 'vitest';
import { createSentriskHandler } from '../src/handler.js';
import { createMemoryStorage, samplePost } from '../src/testing.js';
import { formMarker } from '../src/markers.js';

const KEY = 'sk_ci_test_key';
const FORM = '11111111-1111-4111-8111-111111111111';
const BASE = 'https://ref.supabase.co/functions/v1/sentrisk-ci';

function setup(writeMode: 'direct' | 'queue' = 'direct', key: string | undefined = KEY) {
  const storage = createMemoryStorage({
    posts: [samplePost(), samplePost({ id: 'en:/om-oss', lang: 'en', url: 'https://example.com/en/about', title: 'About' })],
    writeMode,
  });
  const onError = vi.fn();
  const handler = createSentriskHandler({ key, storage, platform: 'vite-react', onError });
  const call = (path: string, init: RequestInit = {}, withKey = true) =>
    handler(new Request(BASE + path, {
      ...init,
      headers: { ...(withKey ? { 'x-sentrisk-ci-key': KEY } : {}), 'Content-Type': 'application/json', ...((init.headers as Record<string, string>) ?? {}) },
    }));
  return { storage, call, onError };
}

const enc = (id: string) => encodeURIComponent(id);

describe('auth', () => {
  it('rejects a missing key header', async () => {
    const res = await setup().call('/ci/health', {}, false);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized' });
  });
  it('rejects a wrong key', async () => {
    expect((await setup().call('/ci/health', { headers: { 'x-sentrisk-ci-key': 'nope' } })).status).toBe(401);
  });
  it('missing key env: fails closed, even for an empty header', async () => {
    const { call, onError } = setup('direct', '');
    expect((await call('/ci/health', { headers: { 'x-sentrisk-ci-key': '' } })).status).toBe(401);
    expect((await call('/ci/health')).status).toBe(401);
    expect(onError).toHaveBeenCalled();
  });
});

describe('health', () => {
  it('reports contract, mode and capabilities', async () => {
    const body = await (await setup('queue').call('/ci/health')).json();
    expect(body).toMatchObject({ contract: '1', adapter: '@sentrisk/site-adapter', platform: 'vite-react', storage: 'memory', write_mode: 'queue' });
    expect(body.capabilities).not.toContain('publish');
    expect(body.languages).toEqual(['sv', 'en']);
  });
});

describe('posts', () => {
  it('lists with clamped pagination', async () => {
    const body = await (await setup().call('/ci/posts?per_page=500&page=0')).json();
    expect(body).toMatchObject({ total: 2, page: 1, per_page: 50, pages: 1 });
    expect(body.posts[0]).not.toHaveProperty('content');
  });
  it('filters by lang', async () => {
    const body = await (await setup().call('/ci/posts?lang=en')).json();
    expect(body.posts.map((p: { id: string }) => p.id)).toEqual(['en:/om-oss']);
  });
  it('encoded id with slash and colon round-trips', async () => {
    const res = await setup().call('/ci/posts/' + enc('sv:/om-oss'));
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe('sv:/om-oss');
  });
  it('returns 404 for an unknown id', async () => {
    expect((await setup().call('/ci/posts/' + enc('sv:/nope'))).status).toBe(404);
  });
  it('returns 400 for a malformed percent-encoding', async () => {
    expect((await setup().call('/ci/posts/%ZZ')).status).toBe(400);
  });
});

describe('resolve', () => {
  it('finds a post by absolute url', async () => {
    const body = await (await setup().call('/ci/resolve?url=' + enc('https://example.com/om-oss'))).json();
    expect(body).toMatchObject({ post_id: 'sv:/om-oss', seo_plugin: 'sentrisk-adapter' });
  });
  it('400 without url', async () => {
    expect((await setup().call('/ci/resolve')).status).toBe(400);
  });
});

describe('patch', () => {
  const path = '/ci/patch/' + enc('sv:/om-oss');
  it('direct: updates and reports fields', async () => {
    const { call, storage } = setup();
    const res = await call(path, { method: 'POST', body: JSON.stringify({ seo_title: 'Ny titel', form_id: FORM }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ updated: ['seo_title', 'form'], url: 'https://example.com/om-oss' });
    const post = await storage.getPost('sv:/om-oss');
    expect(post?.content.endsWith(formMarker(FORM))).toBe(true);
    expect(post?.components).toEqual([{ type: 'form', placement: 'inline', form_id: FORM }]);
  });
  it('queue: answers 202 and does not change content', async () => {
    const { call, storage } = setup('queue');
    const res = await call(path, { method: 'POST', body: JSON.stringify({ seo_title: 'Ny titel' }) });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ queued: true, proposal_id: 'p1' });
    expect((await storage.getPost('sv:/om-oss'))?.seo_title).toBe('Om oss | Example');
  });
  it('400 on invalid body and on invalid JSON', async () => {
    const { call } = setup();
    expect((await call(path, { method: 'POST', body: JSON.stringify({ seo_title: 123 }) })).status).toBe(400);
    expect((await call(path, { method: 'POST', body: '{not json' })).status).toBe(400);
  });
  it('409 form_exists when another form is present', async () => {
    const { call } = setup();
    await call(path, { method: 'POST', body: JSON.stringify({ form_id: FORM }) });
    const res = await call(path, { method: 'POST', body: JSON.stringify({ form_id: '22222222-2222-4222-8222-222222222222' }) });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'form_exists' });
  });
  it('GET on a POST route is 404', async () => {
    expect((await setup().call(path)).status).toBe(404);
  });
});

describe('queue mode guards', () => {
  it('publish and new-page are 405 queue_only', async () => {
    const { call } = setup('queue');
    const pub = await call('/ci/publish/' + enc('sv:/om-oss'), { method: 'POST' });
    expect(pub.status).toBe(405);
    expect(await pub.json()).toEqual({ error: 'queue_only' });
    const np = await call('/ci/new-page', { method: 'POST', body: JSON.stringify({ title: 't', content: 'c' }) });
    expect(await np.json()).toEqual({ error: 'queue_only' });
  });
});

describe('capabilities', () => {
  it('a missing capability is 405 not_supported', async () => {
    const storage = createMemoryStorage({ posts: [samplePost()], capabilities: ['posts'] });
    const handler = createSentriskHandler({ key: KEY, storage, platform: 'x' });
    const res = await handler(new Request(BASE + '/ci/pages', { headers: { 'x-sentrisk-ci-key': KEY } }));
    expect(res.status).toBe(405);
    expect(await res.json()).toEqual({ error: 'not_supported' });
  });
});

describe('errors', () => {
  it('an unexpected storage error is a generic 500 and is reported to onError', async () => {
    const storage = createMemoryStorage({ posts: [] });
    storage.listPages = async () => { throw new Error('db password is hunter2'); };
    const onError = vi.fn();
    const handler = createSentriskHandler({ key: KEY, storage, platform: 'x', onError });
    const res = await handler(new Request(BASE + '/ci/pages', { headers: { 'x-sentrisk-ci-key': KEY } }));
    expect(res.status).toBe(500);
    expect(await res.text()).toBe('{"error":"internal"}');
    expect(onError).toHaveBeenCalled();
  });
  it('unknown route is 404', async () => {
    expect((await setup().call('/ci/unknown')).status).toBe(404);
  });
});
