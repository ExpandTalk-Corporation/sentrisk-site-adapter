import { describe, expect, it } from 'vitest';
import { createTableStorage, type TableStorageConfig } from '../src/table-storage.js';
import { memoryProposals, memoryTable } from '../src/testing.js';
import { formMarker } from '../src/markers.js';
import { ContractError } from '../src/errors.js';

const FORM = '11111111-1111-4111-8111-111111111111';

function rows() {
  return [
    { url: '/om-oss', en_url: '/en/about', h1_sv: 'Om oss', h1_en: 'About', seo_title_sv: 'Om oss', seo_title_en: null, meta_description_sv: 'Sv', meta_description_en: 'En', body_sv: '<p>Hej på dig</p>', body_en: '<p>Hi</p>', updated_at: '2026-09-01' },
    { url: '/kontakt', en_url: null, h1_sv: 'Kontakt', h1_en: null, seo_title_sv: 'Kontakt', seo_title_en: null, meta_description_sv: '', meta_description_en: null, body_sv: '<p>Ring</p>', body_en: null, updated_at: '2026-09-02' },
    { url: '/vrak', en_url: '/en/wrecks', h1_sv: 'Vrak', h1_en: 'Wrecks', seo_title_sv: 'Vrak', seo_title_en: 'Wrecks', meta_description_sv: '', meta_description_en: '', body_sv: '', body_en: '', updated_at: '2026-09-03' },
  ];
}

function setup(writeMode: 'direct' | 'queue' = 'direct', extra: Partial<TableStorageConfig> = {}) {
  const table = memoryTable(rows());
  const proposals = memoryProposals();
  const storage = createTableStorage({
    table, proposals, writeMode, key: 'url', baseUrl: 'https://vikingage.se', modified: 'updated_at',
    languages: {
      sv: { url: 'url', title: 'h1_sv', seo_title: 'seo_title_sv', meta_description: 'meta_description_sv', content: 'body_sv' },
      en: { url: 'en_url', title: 'h1_en', seo_title: 'seo_title_en', meta_description: 'meta_description_en', content: 'body_en' },
    },
    ...extra,
  });
  return { table, proposals, storage };
}

describe('createTableStorage', () => {
  it('requires a proposal store in queue mode', () => {
    expect(() => createTableStorage({ ...setupCfg(), writeMode: 'queue', proposals: undefined })).toThrow(/proposals/);
  });

  it('one row with two languages gives two posts with pair ids', async () => {
    const { storage } = setup();
    const { posts, total } = await storage.listPosts({ page: 1, perPage: 50 });
    expect(total).toBe(5); // 3 sv + 2 en
    const sv = posts.find((p) => p.id === 'sv:/om-oss');
    expect(sv).toMatchObject({ url: 'https://vikingage.se/om-oss', lang: 'sv', pair_id: 'en:/om-oss', title: 'Om oss', slug: 'om-oss', word_count: 3, modified: '2026-09-01', type: 'page' });
    expect(posts.find((p) => p.id === 'sv:/kontakt')?.pair_id).toBeNull();
  });

  it('paginates across the language boundary', async () => {
    const { storage } = setup();
    const page2 = await storage.listPosts({ page: 2, perPage: 2 });
    const page3 = await storage.listPosts({ page: 3, perPage: 2 });
    // Ordered by key: sv = /kontakt, /om-oss, /vrak; en = /om-oss, /vrak (/kontakt has no en_url).
    expect(page2.posts.map((p) => p.id)).toEqual(['sv:/vrak', 'en:/om-oss']);
    expect(page3.posts.map((p) => p.id)).toEqual(['en:/vrak']);
  });

  it('filters by lang and ignores an unknown type', async () => {
    const { storage } = setup();
    expect((await storage.listPosts({ page: 1, perPage: 50, lang: 'en' })).total).toBe(2);
    expect((await storage.listPosts({ page: 1, perPage: 50, type: 'post' })).total).toBe(0);
  });

  it('getPost returns content, excerpt and inline + slot components', async () => {
    const { storage, table } = setup('direct', { slots: () => ['kontakt'] });
    (table.rows[0] as Record<string, unknown>).body_sv = '<p>Hej</p>\n\n' + formMarker(FORM);
    const post = await storage.getPost('sv:/om-oss');
    expect(post?.content).toContain('sentrisk:form');
    expect(post?.components).toEqual([
      { type: 'form', placement: 'inline', form_id: FORM },
      { type: 'form', placement: 'slot', slot: 'kontakt' },
    ]);
  });

  it('getPost is null for a language the row lacks, a bad id and an unknown language', async () => {
    const { storage } = setup();
    expect(await storage.getPost('en:/kontakt')).toBeNull();
    expect(await storage.getPost('nocolon')).toBeNull();
    expect(await storage.getPost('de:/om-oss')).toBeNull();
  });

  it('resolve matches absolute urls, trailing slashes and the second language', async () => {
    const { storage } = setup();
    expect((await storage.resolve('https://vikingage.se/om-oss/'))?.post_id).toBe('sv:/om-oss');
    expect((await storage.resolve('https://vikingage.se/en/about'))?.post_id).toBe('en:/om-oss');
    expect(await storage.resolve('https://vikingage.se/finns-inte')).toBeNull();
  });

  it('direct patch writes only changed fields with a guard', async () => {
    const { storage, table } = setup();
    const r = await storage.patch('en:/om-oss', { seo_title: 'About us', meta_description: 'En' });
    expect(r).toEqual({ updated: ['seo_title'], url: 'https://vikingage.se/en/about' });
    expect(table.rows[0]?.seo_title_en).toBe('About us');
  });

  it('direct patch reports conflict when the guarded value changed underneath', async () => {
    const { storage, table } = setup();
    const original = table.updateGuarded.bind(table);
    table.updateGuarded = async (k, key, changes, guard) => {
      (table.rows[0] as Record<string, unknown>).seo_title_sv = 'changed by someone else';
      return original(k, key, changes, guard);
    };
    await expect(storage.patch('sv:/om-oss', { seo_title: 'Ny' })).rejects.toMatchObject({ code: 'conflict' });
  });

  it('queue patch inserts a proposal with original values and leaves the row', async () => {
    const { storage, table, proposals } = setup('queue');
    const r = await storage.patch('sv:/om-oss', { seo_title: 'Ny titel', form_id: FORM });
    expect(r).toEqual({ queued: true, proposal_id: 'prop-1' });
    expect(proposals.items[0]).toMatchObject({
      post_id: 'sv:/om-oss', lang: 'sv',
      fields: { seo_title_sv: 'Ny titel', body_sv: '<p>Hej på dig</p>\n\n' + formMarker(FORM) },
      original: { seo_title_sv: 'Om oss', body_sv: '<p>Hej på dig</p>' },
      enhancement_id: null,
    });
    expect(table.rows[0]?.seo_title_sv).toBe('Om oss');
  });

  it('a patch that changes nothing writes nothing', async () => {
    const { storage, proposals } = setup('queue');
    expect(await storage.patch('sv:/om-oss', { seo_title: 'Om oss' })).toEqual({ updated: [], url: 'https://vikingage.se/om-oss' });
    expect(proposals.items).toHaveLength(0);
  });

  it('form patch without a content column is not_supported', async () => {
    const cfg = setupCfg();
    delete cfg.languages.sv!.content;
    delete cfg.languages.en!.content;
    const storage = createTableStorage(cfg);
    await expect(storage.patch('sv:/om-oss', { form_id: FORM })).rejects.toBeInstanceOf(ContractError);
    expect(storage.capabilities).not.toContain('components');
  });

  it('createDraft in queue mode carries the enhancement id', async () => {
    const { storage, proposals } = setup('queue');
    const r = await storage.createDraft({ post_id: 'sv:/vrak', seo_title: 'Vrak i Östersjön', enhancement_id: 'enh-9' });
    expect(r).toEqual({ queued: true, proposal_id: 'prop-1' });
    expect(proposals.items[0]?.enhancement_id).toBe('enh-9');
  });

  it('createDraft mode "new" is not supported in direct mode', async () => {
    const { storage } = setup();
    await expect(storage.createDraft({ post_id: 'sv:/vrak', mode: 'new' })).rejects.toMatchObject({ code: 'not_supported' });
  });

  it('listPages lists both languages', async () => {
    const { storage } = setup();
    const pages = await storage.listPages();
    expect(pages).toHaveLength(5);
    expect(pages[0]).toEqual({ id: 'sv:/kontakt', title: 'Kontakt', url: 'https://vikingage.se/kontakt', type: 'page', lang: 'sv' });
  });
});

function setupCfg(): TableStorageConfig {
  return {
    table: memoryTable(rows()), proposals: memoryProposals(), writeMode: 'direct', key: 'url', baseUrl: 'https://vikingage.se',
    languages: {
      sv: { url: 'url', title: 'h1_sv', seo_title: 'seo_title_sv', meta_description: 'meta_description_sv', content: 'body_sv' },
      en: { url: 'en_url', title: 'h1_en', seo_title: 'seo_title_en', meta_description: 'meta_description_en', content: 'body_en' },
    },
  };
}
