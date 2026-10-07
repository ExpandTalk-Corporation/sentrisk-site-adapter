import { describe, expect, it } from 'vitest';
import { withStaticPages, type StaticPage } from '../src/static-pages.js';
import { createMemoryStorage, samplePost } from '../src/testing.js';
import { createSentriskHandler } from '../src/handler.js';
import { runContractSuite } from '../src/contract-suite.js';
import { withRules } from '../src/rules.js';

const BASE_URL = 'https://example.com';
const KEY = 'sk_ci_static_pages';

const PAGES: StaticPage[] = [
  { path: '/kontakt', lang: 'sv', title: 'Kontakt', pair: '/en/contact', slots: ['kontakt'] },
  { path: '/en/contact', lang: 'en', title: 'Contact', pair: '/kontakt', slots: ['kontakt'] },
];

function innerStorage() {
  return createMemoryStorage({
    posts: [
      samplePost(),
      samplePost({ id: 'sv:/vrak', title: 'Vrak', url: 'https://example.com/vrak', slug: 'vrak' }),
      samplePost({ id: 'sv:/kungar', title: 'Kungar', url: 'https://example.com/kungar', slug: 'kungar' }),
    ],
  });
}

function setup() {
  const inner = innerStorage();
  const storage = withStaticPages(inner, PAGES, { baseUrl: BASE_URL });
  return { inner, storage };
}

describe('withStaticPages', () => {
  it('listPosts: inner posts first, then static pages, with a combined total', async () => {
    const { storage } = setup();
    const page1 = await storage.listPosts({ page: 1, perPage: 2 });
    expect(page1.total).toBe(5);
    expect(page1.posts.map((p) => p.id)).toEqual(['sv:/om-oss', 'sv:/vrak']);

    const page2 = await storage.listPosts({ page: 2, perPage: 2 });
    expect(page2.total).toBe(5);
    expect(page2.posts.map((p) => p.id)).toEqual(['sv:/kungar', 'static:sv:/kontakt']);

    const page3 = await storage.listPosts({ page: 3, perPage: 2 });
    expect(page3.posts.map((p) => p.id)).toEqual(['static:en:/en/contact']);
  });

  it('getPost: a static id returns slots as components and the paired id', async () => {
    const { storage } = setup();
    const post = await storage.getPost('static:sv:/kontakt');
    expect(post).toMatchObject({
      id: 'static:sv:/kontakt',
      content: '',
      excerpt: '',
      word_count: 0,
      status: 'publish',
      editor_type: 'static',
      seo_title: '',
      meta_description: '',
      focus_keyword: '',
      pair_id: 'static:en:/en/contact',
      components: [{ type: 'form', placement: 'slot', slot: 'kontakt' }],
    });
  });

  it('getPost: an unknown static id is null, a normal id delegates to inner', async () => {
    const { storage } = setup();
    expect(await storage.getPost('static:sv:/does-not-exist')).toBeNull();
    expect((await storage.getPost('sv:/om-oss'))?.id).toBe('sv:/om-oss');
  });

  it('resolve: a static page wins over the inner storage', async () => {
    const { storage } = setup();
    const result = await storage.resolve('https://example.com/kontakt/?x=1');
    expect(result).toEqual({
      post_id: 'static:sv:/kontakt', post_type: 'static', status: 'publish',
      seo_title: '', meta_description: '', seo_plugin: 'none',
    });
  });

  it('resolve: falls through to inner for a non-static url', async () => {
    const { storage } = setup();
    const result = await storage.resolve('https://example.com/om-oss');
    expect(result?.post_id).toBe('sv:/om-oss');
  });

  it('patch and createDraft reject a static id with not_supported', async () => {
    const { storage } = setup();
    await expect(storage.patch('static:sv:/kontakt', {})).rejects.toMatchObject({ code: 'not_supported' });
    await expect(storage.createDraft({ post_id: 'static:sv:/kontakt' })).rejects.toMatchObject({ code: 'not_supported' });
  });

  it('patch on an inner id still works', async () => {
    const { storage } = setup();
    const result = await storage.patch('sv:/om-oss', { seo_title: 'Ny titel' });
    expect(result).toEqual({ updated: ['seo_title'], url: 'https://example.com/om-oss' });
  });

  it('capabilities add "components" to the inner set', async () => {
    const inner = createMemoryStorage({ posts: [samplePost()], capabilities: ['posts', 'resolve'] });
    const storage = withStaticPages(inner, PAGES, { baseUrl: BASE_URL });
    expect(storage.capabilities).toEqual(expect.arrayContaining(['posts', 'resolve', 'components']));
  });

  it('getPost: a static page includes h1 when the inner storage announces it, omits it otherwise', async () => {
    const innerWithH1 = createMemoryStorage({
      posts: [samplePost({ h1: 'Om oss' })],
      capabilities: ['posts', 'patch', 'drafts', 'h1'],
    });
    const withH1 = withStaticPages(innerWithH1, PAGES, { baseUrl: BASE_URL });
    const postWithH1 = await withH1.getPost('static:sv:/kontakt');
    expect(postWithH1?.h1).toBe('');

    const { storage } = setup();
    const postWithoutH1 = await storage.getPost('static:sv:/kontakt');
    expect(postWithoutH1).not.toHaveProperty('h1');
  });

  it('passes the rules of the inner storage through (site-wide, not per page)', async () => {
    const inner = withRules(innerStorage(), { name: 'Regler', documents: [{ id: 'guide', title: 'Guide', markdown: '# Guide' }] });
    const storage = withStaticPages(inner, PAGES, { baseUrl: BASE_URL });
    expect(storage.capabilities).toContain('rules');
    const handler = createSentriskHandler({ key: KEY, storage, platform: 'test' });
    const res = await handler(new Request(BASE_URL + '/functions/v1/sentrisk-ci/ci/rules', { headers: { 'x-sentrisk-ci-key': KEY } }));
    expect(res.status).toBe(200);
    expect((await res.json()).name).toBe('Regler');
  });

  it('runContractSuite passes against a handler built on withStaticPages', async () => {
    const { storage } = setup();
    const handler = createSentriskHandler({ key: KEY, storage, platform: 'test' });
    const fetchFor = ((input: RequestInfo | URL, init?: RequestInit) => handler(new Request(input, init))) as typeof fetch;
    const checks = await runContractSuite({ apiUrl: BASE_URL + '/functions/v1/sentrisk-ci', key: KEY, fetch: fetchFor });
    expect(checks.filter((c) => !c.ok)).toEqual([]);
  });

  it('handler: a static id with a slash and a colon round-trips through URL-encoding', async () => {
    const { storage } = setup();
    const handler = createSentriskHandler({ key: KEY, storage, platform: 'test' });
    const id = 'static:sv:/kontakt';
    const res = await handler(new Request(BASE_URL + '/functions/v1/sentrisk-ci/ci/posts/' + encodeURIComponent(id), {
      headers: { 'x-sentrisk-ci-key': KEY },
    }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe(id);
    expect(body.components).toEqual([{ type: 'form', placement: 'slot', slot: 'kontakt' }]);
  });
});
