import type { Capability, Draft, DraftResult, NewPage, NewPageResult, Patch, PatchField, PatchResult, PostDetail, Storage, WriteMode } from './contract.js';
import { ContractError } from './errors.js';
import { applyFormChange, parseFormMarkers } from './markers.js';
import type { ProposalInput, ProposalStore, Row, Table } from './table-storage.js';

export interface MemoryProposal { id: string; post_id: string; fields: Record<string, unknown> }

export function samplePost(overrides: Partial<PostDetail> = {}): PostDetail {
  return {
    id: 'sv:/om-oss', title: 'Om oss', url: 'https://example.com/om-oss', slug: 'om-oss', status: 'publish',
    type: 'page', date: '2026-01-01', modified: '2026-01-02', seo_title: 'Om oss | Example', meta_description: 'Vi är Example.',
    focus_keyword: '', word_count: 3, editor_type: 'sentrisk-adapter', lang: 'sv', pair_id: null,
    content: '<p>Vi är Example.</p>', excerpt: 'Vi är Example.', components: [],
    ...overrides,
  };
}

const ALL: Capability[] = ['posts', 'pages', 'resolve', 'patch', 'drafts', 'publish', 'new_page', 'components'];

export function createMemoryStorage(opts: { posts: PostDetail[]; writeMode?: WriteMode; capabilities?: Capability[] }): Storage & { proposals: MemoryProposal[] } {
  const posts = opts.posts.map((p) => structuredClone(p));
  const writeMode = opts.writeMode ?? 'direct';
  const proposals: MemoryProposal[] = [];
  const find = (id: string) => {
    const p = posts.find((x) => x.id === id);
    if (!p) throw new ContractError('not_found');
    return p;
  };
  const capabilities = opts.capabilities ?? (writeMode === 'queue' ? ALL.filter((c) => c !== 'publish' && c !== 'new_page') : ALL);
  const withComponents = (p: PostDetail): PostDetail => ({
    ...structuredClone(p),
    components: parseFormMarkers(p.content).map((form_id) => ({ type: 'form' as const, placement: 'inline' as const, form_id })),
    ...(capabilities.includes('h1') ? { h1: p.h1 ?? '' } : {}),
  });
  const queue = (post_id: string, fields: Record<string, unknown>) => {
    const id = `p${proposals.length + 1}`;
    proposals.push({ id, post_id, fields });
    return { queued: true as const, proposal_id: id };
  };

  return {
    name: 'memory',
    writeMode,
    capabilities,
    languages: [...new Set(posts.map((p) => p.lang))],
    proposals,
    async listPosts({ page, perPage, type, lang }) {
      const all = posts.filter((p) => (!type || p.type === type) && (!lang || p.lang === lang));
      const slice = all.slice((page - 1) * perPage, page * perPage).map(({ content: _c, excerpt: _e, components: _k, ...s }) => s);
      return { posts: slice, total: all.length };
    },
    async getPost(id) {
      const p = posts.find((x) => x.id === id);
      return p ? withComponents(p) : null;
    },
    async listPages() {
      return posts.map((p) => ({ id: p.id, title: p.title, url: p.url, type: p.type, lang: p.lang }));
    },
    async resolve(url) {
      const path = new URL(url, 'https://placeholder.invalid').pathname;
      const p = posts.find((x) => x.url === url || new URL(x.url).pathname === path);
      return p ? { post_id: p.id, post_type: p.type, status: p.status, seo_title: p.seo_title, meta_description: p.meta_description, seo_plugin: 'sentrisk-adapter' } : null;
    },
    async patch(id, patch: Patch): Promise<PatchResult> {
      const p = find(id);
      const fields: Record<string, unknown> = {};
      const updated: PatchField[] = [];
      if (patch.seo_title !== undefined && patch.seo_title !== p.seo_title) { fields.seo_title = patch.seo_title; updated.push('seo_title'); }
      if (patch.meta_description !== undefined && patch.meta_description !== p.meta_description) { fields.meta_description = patch.meta_description; updated.push('meta_description'); }
      if (patch.h1 !== undefined && patch.h1 !== (p.h1 ?? '')) { fields.h1 = patch.h1; updated.push('h1'); }
      if (patch.form_id !== undefined) {
        const r = applyFormChange(p.content, patch.form_id, patch.replace_form ?? false);
        if (r.changed) { fields.content = r.html; updated.push('form'); }
      }
      if (updated.length && writeMode === 'queue') return queue(id, fields);
      Object.assign(p, fields);
      return { updated, url: p.url };
    },
    async createDraft(d: Draft): Promise<DraftResult> {
      if (writeMode === 'direct' && d.mode === 'new') throw new ContractError('not_supported');
      const p = find(d.post_id);
      const fields: Record<string, unknown> = {};
      if (d.title !== undefined) fields.title = d.title;
      if (d.seo_title !== undefined) fields.seo_title = d.seo_title;
      if (d.meta_description !== undefined) fields.meta_description = d.meta_description;
      if (d.content !== undefined || d.form_id !== undefined) {
        let html = d.content ?? p.content;
        if (d.form_id !== undefined) html = applyFormChange(html, d.form_id, false).html;
        fields.content = html;
      }
      // body_html: one body per language; another language is the paired post. Queued as body_{lang}.
      const queued: Record<string, unknown> = { ...fields };
      const bodies: Array<[PostDetail, string]> = [];
      for (const [lang, html] of Object.entries(d.body_html ?? {})) {
        const target = lang === p.lang ? p : posts.find((x) => x.id === p.pair_id && x.lang === lang);
        if (!target) throw new ContractError('not_found');
        queued[`body_${lang}`] = html;
        bodies.push([target, html]);
      }
      if (writeMode === 'queue') return queue(d.post_id, queued);
      for (const [target, html] of bodies) target.content = html;
      Object.assign(p, fields);
      return { draft_id: p.id, original_post_id: p.id, mode: 'overwrite' };
    },
    async publish(id) {
      const p = find(id);
      return { published: true as const, post_id: p.id, url: p.url };
    },
    async createPage(np: NewPage): Promise<NewPageResult> {
      const slug = np.slug ?? `page-${posts.length + 1}`;
      const id = `sv:/${slug}`;
      posts.push({ ...samplePost(), id, title: np.title, content: np.content, url: `https://example.com/${slug}` });
      const mode = np.publish_mode ?? 'draft';
      return { page_id: id, post_type: np.post_type ?? 'page', publish_mode: mode, status: mode, post_url: mode === 'publish' ? `https://example.com/${slug}` : null };
    },
  };
}

const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);

export function memoryTable(rows: Row[]): Table & { rows: Row[] } {
  const data = rows.map((r) => ({ ...r }));
  const pick = (r: Row, cols: string[]) => Object.fromEntries(cols.map((c) => [c, r[c] ?? null]));
  return {
    rows: data,
    async count(col) { return data.filter((r) => r[col] != null).length; },
    async list({ columns, notNullColumn, offset, limit, orderBy }) {
      return data
        .filter((r) => r[notNullColumn] != null)
        .sort((a, b) => String(a[orderBy] ?? '').localeCompare(String(b[orderBy] ?? '')))
        .slice(offset, offset + limit)
        .map((r) => pick(r, columns));
    },
    async findOne(col, value, columns) {
      const r = data.find((x) => x[col] === value);
      return r ? pick(r, columns) : null;
    },
    async updateGuarded(keyCol, key, changes, guard) {
      const hits = data.filter((r) => r[keyCol] === key && Object.entries(guard).every(([c, v]) => same(r[c], v)));
      for (const r of hits) Object.assign(r, changes);
      return hits.length;
    },
  };
}

export function memoryProposals(): ProposalStore & { items: Array<ProposalInput & { id: string }> } {
  const items: Array<ProposalInput & { id: string }> = [];
  return {
    items,
    async insert(p) {
      const id = `prop-${items.length + 1}`;
      items.push({ ...p, id });
      return id;
    },
  };
}
