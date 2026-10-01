import { describe, expect, it } from 'vitest';
import { supabaseProposals, supabaseStorage, supabaseTable } from '../src/supabase/index.js';

type Call = [string, unknown[]];

function fakeClient(result: Record<string, unknown>) {
  const calls: Call[] = [];
  const builder: Record<string, unknown> = new Proxy({}, {
    get(_t, prop: string) {
      if (prop === 'then') return (resolve: (v: unknown) => void) => resolve(result);
      return (...args: unknown[]) => { calls.push([prop, args]); return builder; };
    },
  });
  return { calls, client: { from: (t: string) => { calls.push(['from', [t]]); return builder; } } };
}

describe('supabaseTable', () => {
  it('null guard uses is(), other guards use eq()', async () => {
    const { client, calls } = fakeClient({ data: [{ url: '/a' }], error: null });
    const n = await supabaseTable(client, 'content_pages').updateGuarded('url', '/a', { seo_title_sv: 'Ny' }, { seo_title_sv: null, meta: 'x' });
    expect(n).toBe(1);
    expect(calls).toContainEqual(['update', [{ seo_title_sv: 'Ny' }]]);
    expect(calls).toContainEqual(['eq', ['url', '/a']]);
    expect(calls).toContainEqual(['is', ['seo_title_sv', null]]);
    expect(calls).toContainEqual(['eq', ['meta', 'x']]);
    expect(calls.at(-1)).toEqual(['select', ['url']]);
  });

  it('updateGuarded returns 0 when no row matched', async () => {
    const { client } = fakeClient({ data: [], error: null });
    expect(await supabaseTable(client, 't').updateGuarded('url', '/a', { a: 1 }, { a: 0 })).toBe(0);
  });

  it('count uses a head count over non-null rows', async () => {
    const { client, calls } = fakeClient({ count: 7, error: null });
    expect(await supabaseTable(client, 't').count('en_url')).toBe(7);
    expect(calls).toContainEqual(['select', ['en_url', { count: 'exact', head: true }]]);
    expect(calls).toContainEqual(['not', ['en_url', 'is', null]]);
  });

  it('list orders and uses an inclusive range', async () => {
    const { client, calls } = fakeClient({ data: [{ url: '/a' }], error: null });
    await supabaseTable(client, 't').list({ columns: ['url', 'h1'], notNullColumn: 'url', offset: 20, limit: 10, orderBy: 'url' });
    expect(calls).toContainEqual(['select', ['url,h1']]);
    expect(calls).toContainEqual(['order', ['url', { ascending: true }]]);
    expect(calls).toContainEqual(['range', [20, 29]]);
  });

  it('throws on a database error without leaking it into contract responses', async () => {
    const { client } = fakeClient({ data: null, error: { message: 'permission denied' } });
    await expect(supabaseTable(client, 't').findOne('url', '/a', ['url'])).rejects.toThrow(/permission denied/);
  });
});

describe('supabaseProposals', () => {
  it('inserts with status pending and returns the id', async () => {
    const { client, calls } = fakeClient({ data: { id: 'uuid-1' }, error: null });
    const id = await supabaseProposals(client).insert({ post_id: 'sv:/a', lang: 'sv', fields: { a: 1 }, original: { a: 0 }, enhancement_id: null });
    expect(id).toBe('uuid-1');
    expect(calls[0]).toEqual(['from', ['sentrisk_proposals']]);
    expect(calls).toContainEqual(['insert', [{ post_id: 'sv:/a', lang: 'sv', fields: { a: 1 }, original: { a: 0 }, enhancement_id: null, status: 'pending' }]]);
  });
});

describe('supabaseStorage', () => {
  it('is named supabase and keeps the table storage capabilities', () => {
    const { client } = fakeClient({ data: [], error: null });
    const s = supabaseStorage({
      client, table: 'content_pages', writeMode: 'queue', key: 'url', baseUrl: 'https://vikingage.se',
      languages: { sv: { url: 'url', title: 'h1_sv', seo_title: 'seo_title_sv', meta_description: 'meta_description_sv', content: 'body_sv' } },
    });
    expect(s.name).toBe('supabase');
    expect(s.capabilities).toContain('components');
  });
});
