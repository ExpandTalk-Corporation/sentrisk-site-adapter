import type { Capability, Draft, DraftResult, Expected, PageRef, Patch, PatchField, PatchResult, PostDetail, PostSummary, QueuedResult, Storage, WriteMode } from './contract.js';
import { ContractError } from './errors.js';
import { applyFormChange, parseFormMarkers } from './markers.js';

export type Row = Record<string, unknown>;

export interface Table {
  count(notNullColumn: string): Promise<number>;
  list(q: { columns: string[]; notNullColumn: string; offset: number; limit: number; orderBy: string }): Promise<Row[]>;
  findOne(column: string, value: string, columns: string[]): Promise<Row | null>;
  // Updates rows where keyColumn = key AND every guard column equals its value (null means IS NULL).
  // Returns the number of rows updated.
  updateGuarded(keyColumn: string, key: unknown, changes: Row, guard: Row): Promise<number>;
}

export interface ProposalInput { post_id: string; lang: string; fields: Row; original: Row; enhancement_id: string | null }
export interface ProposalStore { insert(p: ProposalInput): Promise<string> }

export interface LanguageColumns { url: string; title: string; seo_title: string; meta_description: string; content?: string; h1?: string }

export interface TableStorageConfig {
  table: Table;
  proposals?: ProposalStore;
  writeMode: WriteMode;
  key: string;
  baseUrl: string;
  languages: Record<string, LanguageColumns>;
  modified?: string;
  type?: string;
  slots?: (row: Row, lang: string) => string[];
  // Opt in to the 'body' capability: SentriSK may propose whole page bodies (drafts with body_html).
  // Requires a content column for every language.
  body?: boolean;
}

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const stripTags = (html: string) => html.replace(/<[^>]*>/g, ' ');
const countWords = (html: string) => stripTags(html).trim().split(/\s+/).filter(Boolean).length;
const unique = <T>(xs: T[]) => [...new Set(xs)];
const MAX_GUARD_LENGTH = 512;

// Candidate strings a stored URL/path column might equal for a given target url: the raw target,
// its pathname, the pathname with trailing slashes trimmed, and that trimmed form with one slash
// added back. Shared by createTableStorage's resolve() and withStaticPages() so both accept the
// same with/without-trailing-slash and absolute/relative variations. Returns null for an unparsable target.
export function urlResolveCandidates(target: string, baseUrl: string): string[] | null {
  let path: string;
  try { path = new URL(target, baseUrl).pathname; } catch { return null; }
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return unique([target, path, trimmed, trimmed === '/' ? '/' : trimmed + '/']);
}

export function createTableStorage(cfg: TableStorageConfig): Storage {
  if (cfg.writeMode === 'queue' && !cfg.proposals) throw new Error('writeMode "queue" requires a proposals store');
  const langs = Object.keys(cfg.languages);
  if (langs.length === 0) throw new Error('at least one language mapping is required');
  const cols = (lang: string) => cfg.languages[lang] as LanguageColumns;
  const type = cfg.type ?? 'page';
  const columns = unique([
    cfg.key,
    ...(cfg.modified ? [cfg.modified] : []),
    ...langs.flatMap((l) => Object.values(cols(l)).filter((c): c is string => typeof c === 'string')),
  ]);
  const hasComponents = langs.some((l) => !!cols(l).content) || !!cfg.slots;
  const h1Langs = langs.filter((l) => !!cols(l).h1);
  if (h1Langs.length > 0 && h1Langs.length !== langs.length) throw new Error('h1 must be mapped for every language or for none');
  const hasH1 = h1Langs.length > 0;
  if (cfg.body && langs.some((l) => !cols(l).content)) throw new Error('body: true requires a content column for every language');
  const capabilities: Capability[] = [
    'posts', 'pages', 'resolve', 'patch', 'drafts',
    ...(hasComponents ? (['components'] as const) : []),
    ...(hasH1 ? (['h1'] as const) : []),
    ...(cfg.body ? (['body'] as const) : []),
  ];

  const makeId = (lang: string, row: Row) => `${lang}:${str(row[cfg.key])}`;
  const absUrl = (path: string) => new URL(path, cfg.baseUrl).toString();

  function parseId(id: string): { lang: string; key: string } {
    const i = id.indexOf(':');
    const lang = i > 0 ? id.slice(0, i) : '';
    const key = i > 0 ? id.slice(i + 1) : '';
    if (!cfg.languages[lang] || !key) throw new ContractError('not_found');
    return { lang, key };
  }

  function summary(row: Row, lang: string): PostSummary {
    const c = cols(lang);
    const path = str(row[c.url]);
    const content = c.content ? str(row[c.content]) : '';
    const pair = langs.find((l) => l !== lang && row[cols(l).url] != null && row[cols(l).url] !== '');
    const modified = cfg.modified ? str(row[cfg.modified]) : '';
    const segments = new URL(path, cfg.baseUrl).pathname.split('/').filter(Boolean);
    return {
      id: makeId(lang, row), title: str(row[c.title]), url: absUrl(path), slug: segments.at(-1) ?? '',
      status: 'publish', type, date: modified, modified,
      seo_title: str(row[c.seo_title]), meta_description: str(row[c.meta_description]), focus_keyword: '',
      word_count: countWords(content), editor_type: 'sentrisk-adapter', lang, pair_id: pair ? makeId(pair, row) : null,
    };
  }

  async function load(id: string) {
    const { lang, key } = parseId(id);
    const row = await cfg.table.findOne(cfg.key, key, columns);
    if (!row || row[cols(lang).url] == null || row[cols(lang).url] === '') throw new ContractError('not_found');
    return { lang, key, row };
  }

  function checkExpected(row: Row, c: LanguageColumns, expected: Expected) {
    if (!expected) return;
    const fields: Array<['title' | 'seo_title' | 'meta_description' | 'h1', string]> = [['title', c.title], ['seo_title', c.seo_title], ['meta_description', c.meta_description]];
    if (c.h1) fields.push(['h1', c.h1]);
    for (const [field, col] of fields) {
      const want = expected[field];
      if (want !== undefined && want !== str(row[col])) throw new ContractError('conflict');
    }
    for (const [lang, want] of Object.entries(expected.body_html ?? {})) {
      const col = cfg.languages[lang]?.content;
      if (!col) throw new ContractError('invalid_body');
      if (want !== str(row[col])) throw new ContractError('conflict');
    }
  }

  // Queue mode: insert a proposal. Direct mode: guarded update; returns null on success.
  // Long values (page content) are never guarded by value: PostgREST filters travel in the URL.
  // They are covered by the modified column when one is configured.
  async function write(id: string, lang: string, key: string, row: Row, changes: Row, enhancementId: string | null): Promise<QueuedResult | null> {
    const original: Row = {};
    for (const col of Object.keys(changes)) original[col] = row[col] ?? null;
    if (cfg.writeMode === 'queue') {
      const proposal_id = await (cfg.proposals as ProposalStore).insert({ post_id: id, lang, fields: changes, original, enhancement_id: enhancementId });
      return { queued: true, proposal_id };
    }
    const guard: Row = {};
    let skippedLong = false;
    for (const [col, val] of Object.entries(original)) {
      if (typeof val === 'string' && val.length > MAX_GUARD_LENGTH) skippedLong = true;
      else guard[col] = val;
    }
    if (skippedLong && cfg.modified) guard[cfg.modified] = row[cfg.modified] ?? null;
    const n = await cfg.table.updateGuarded(cfg.key, key, changes, guard);
    if (n === 0) throw new ContractError('conflict');
    return null;
  }

  return {
    name: 'table',
    writeMode: cfg.writeMode,
    capabilities,
    languages: langs,

    async listPosts({ page, perPage, type: wanted, lang }) {
      if (wanted && wanted !== type) return { posts: [], total: 0 };
      const use = lang ? (cfg.languages[lang] ? [lang] : []) : langs;
      const counts = await Promise.all(use.map((l) => cfg.table.count(cols(l).url)));
      const total = counts.reduce((a, b) => a + b, 0);
      let offset = (page - 1) * perPage;
      let remaining = perPage;
      const posts: PostSummary[] = [];
      for (let i = 0; i < use.length && remaining > 0; i++) {
        const l = use[i] as string;
        const count = counts[i] as number;
        if (offset >= count) { offset -= count; continue; }
        const rows = await cfg.table.list({ columns, notNullColumn: cols(l).url, offset, limit: remaining, orderBy: cfg.key });
        posts.push(...rows.map((r) => summary(r, l)));
        remaining -= rows.length;
        offset = 0;
      }
      return { posts, total };
    },

    async getPost(id): Promise<PostDetail | null> {
      let loaded;
      try { loaded = await load(id); } catch (e) {
        if (e instanceof ContractError && e.code === 'not_found') return null;
        throw e;
      }
      const { lang, row } = loaded;
      const c = cols(lang);
      const content = c.content ? str(row[c.content]) : '';
      return {
        ...summary(row, lang),
        content,
        excerpt: stripTags(content).replace(/\s+/g, ' ').trim().slice(0, 300),
        ...(c.h1 ? { h1: str(row[c.h1]) } : {}),
        components: [
          ...parseFormMarkers(content).map((form_id) => ({ type: 'form' as const, placement: 'inline' as const, form_id })),
          ...(cfg.slots?.(row, lang) ?? []).map((slot) => ({ type: 'form' as const, placement: 'slot' as const, slot })),
        ],
      };
    },

    async listPages(): Promise<PageRef[]> {
      const out: PageRef[] = [];
      for (const l of langs) {
        const rows = await cfg.table.list({ columns, notNullColumn: cols(l).url, offset: 0, limit: 1000, orderBy: cfg.key });
        for (const r of rows) {
          const s = summary(r, l);
          out.push({ id: s.id, title: s.title, url: s.url, type: s.type, lang: l });
        }
      }
      return out;
    },

    async resolve(target) {
      const candidates = urlResolveCandidates(target, cfg.baseUrl);
      if (!candidates) return null;
      for (const l of langs) {
        for (const candidate of candidates) {
          const row = await cfg.table.findOne(cols(l).url, candidate, columns);
          if (row) {
            const s = summary(row, l);
            return { post_id: s.id, post_type: s.type, status: s.status, seo_title: s.seo_title, meta_description: s.meta_description, seo_plugin: 'sentrisk-adapter' };
          }
        }
      }
      return null;
    },

    async patch(id, p: Patch): Promise<PatchResult> {
      const { lang, key, row } = await load(id);
      const c = cols(lang);
      checkExpected(row, c, p.expected);
      const changes: Row = {};
      const updated: PatchField[] = [];
      if (p.seo_title !== undefined && p.seo_title !== str(row[c.seo_title])) { changes[c.seo_title] = p.seo_title; updated.push('seo_title'); }
      if (p.meta_description !== undefined && p.meta_description !== str(row[c.meta_description])) { changes[c.meta_description] = p.meta_description; updated.push('meta_description'); }
      if (p.h1 !== undefined) {
        if (!c.h1) throw new ContractError('not_supported');
        if (p.h1 !== str(row[c.h1])) { changes[c.h1] = p.h1; updated.push('h1'); }
      }
      if (p.form_id !== undefined) {
        if (!c.content) throw new ContractError('not_supported');
        const next = applyFormChange(str(row[c.content]), p.form_id, p.replace_form ?? false);
        if (next.changed) { changes[c.content] = next.html; updated.push('form'); }
      }
      const url = absUrl(str(row[c.url]));
      if (updated.length === 0) return { updated, url };
      return (await write(id, lang, key, row, changes, null)) ?? { updated, url };
    },

    async createDraft(d: Draft): Promise<DraftResult> {
      if (cfg.writeMode === 'direct' && d.mode === 'new') throw new ContractError('not_supported');
      const { lang, key, row } = await load(d.post_id);
      const c = cols(lang);
      checkExpected(row, c, d.expected);
      const changes: Row = {};
      if (d.title !== undefined && d.title !== str(row[c.title])) changes[c.title] = d.title;
      if (d.seo_title !== undefined && d.seo_title !== str(row[c.seo_title])) changes[c.seo_title] = d.seo_title;
      if (d.meta_description !== undefined && d.meta_description !== str(row[c.meta_description])) changes[c.meta_description] = d.meta_description;
      if (d.content !== undefined || d.form_id !== undefined) {
        if (!c.content) throw new ContractError('not_supported');
        let html = d.content ?? str(row[c.content]);
        if (d.form_id !== undefined) html = applyFormChange(html, d.form_id, false).html;
        if (html !== str(row[c.content])) changes[c.content] = html;
      }
      if (d.body_html) {
        // Defence in depth: the handler already gates body_html on the 'body' capability and on
        // valid languages, but createDraft is also called directly (tests, wrappers), so repeat it here.
        if (!cfg.body) throw new ContractError('not_supported');
        if (d.content !== undefined || d.form_id !== undefined) throw new ContractError('invalid_body');
        for (const [l, html] of Object.entries(d.body_html)) {
          const lc = cfg.languages[l];
          if (!lc?.content) throw new ContractError('invalid_body');
          if (row[lc.url] == null || row[lc.url] === '') throw new ContractError('not_found');
          if (html !== str(row[lc.content])) changes[lc.content] = html;
        }
      }
      const done: DraftResult = { draft_id: d.post_id, original_post_id: d.post_id, mode: 'overwrite' };
      if (Object.keys(changes).length === 0) return done;
      return (await write(d.post_id, lang, key, row, changes, d.enhancement_id ?? null)) ?? done;
    },
  };
}
