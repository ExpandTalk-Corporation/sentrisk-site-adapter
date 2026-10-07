import type { Capability, ComponentRef, Draft, DraftResult, NewPage, Patch, PatchResult, PageRef, PostDetail, PostSummary, ResolveResult, Storage } from './contract.js';
import { ContractError } from './errors.js';
import { urlResolveCandidates } from './table-storage.js';

export interface StaticPage {
  path: string;
  lang: string;
  title: string;
  slots: string[];
  pair?: string;
  type?: string;
}

const PREFIX = 'static:';

const staticId = (lang: string, path: string): string => `${PREFIX}${lang}:${path}`;
const isStaticId = (id: string): boolean => id.startsWith(PREFIX);
const effectiveType = (p: StaticPage): string => p.type ?? 'static';

function matchesQuery(p: StaticPage, type: string | undefined, lang: string | undefined): boolean {
  return (!type || effectiveType(p) === type) && (!lang || p.lang === lang);
}

// Wraps a Storage with code-only pages that have no row in the inner storage: a /kontakt that
// exists only as a component in the site's source. They are read-only from SentriSK's side —
// only a form slot can be placed on them, which is a database change in SentriSK, not a write
// to the site. See spec §3.3b.
export function withStaticPages(inner: Storage, pages: StaticPage[], opts: { baseUrl: string }): Storage {
  const absUrl = (path: string) => new URL(path, opts.baseUrl).toString();

  const pairId = (p: StaticPage): string | null => {
    if (!p.pair) return null;
    const target = pages.find((x) => x.path === p.pair);
    return target ? staticId(target.lang, target.path) : null;
  };

  function summary(p: StaticPage): PostSummary {
    const segments = p.path.split('/').filter(Boolean);
    return {
      id: staticId(p.lang, p.path),
      title: p.title,
      url: absUrl(p.path),
      slug: segments.at(-1) ?? '',
      status: 'publish',
      type: effectiveType(p),
      date: '',
      modified: '',
      seo_title: '',
      meta_description: '',
      focus_keyword: '',
      word_count: 0,
      editor_type: 'static',
      lang: p.lang,
      pair_id: pairId(p),
    };
  }

  function detail(p: StaticPage): PostDetail {
    const components: ComponentRef[] = p.slots.map((slot) => ({ type: 'form', placement: 'slot', slot }));
    return { ...summary(p), content: '', excerpt: '', components, ...(inner.capabilities.includes('h1') ? { h1: '' } : {}) };
  }

  const byId = new Map(pages.map((p) => [staticId(p.lang, p.path), p]));

  const wrapped: Storage = {
    name: inner.name,
    writeMode: inner.writeMode,
    capabilities: [...new Set([...inner.capabilities, 'components'])] as Capability[],
    languages: inner.languages,

    async listPosts(q) {
      const { page, perPage, type, lang } = q;
      const page1 = await inner.listPosts({ page: 1, perPage, type, lang });
      const innerTotal = page1.total;
      const staticSummaries = pages.filter((p) => matchesQuery(p, type, lang)).map(summary);
      const total = innerTotal + staticSummaries.length;
      const offset = (page - 1) * perPage;

      if (offset >= innerTotal) {
        const staticOffset = offset - innerTotal;
        return { posts: staticSummaries.slice(staticOffset, staticOffset + perPage), total };
      }

      const innerPosts = page === 1 ? page1.posts : (await inner.listPosts({ page, perPage, type, lang })).posts;
      if (offset + perPage <= innerTotal) return { posts: innerPosts, total };

      const need = perPage - innerPosts.length;
      return { posts: [...innerPosts, ...staticSummaries.slice(0, need)], total };
    },

    async getPost(id): Promise<PostDetail | null> {
      if (isStaticId(id)) {
        const p = byId.get(id);
        return p ? detail(p) : null;
      }
      return inner.getPost(id);
    },

    async listPages(): Promise<PageRef[]> {
      const innerPages = await inner.listPages();
      const staticPages = pages.map((p): PageRef => {
        const s = summary(p);
        return { id: s.id, title: s.title, url: s.url, type: s.type, lang: s.lang };
      });
      return [...innerPages, ...staticPages];
    },

    async resolve(url): Promise<ResolveResult | null> {
      const candidates = urlResolveCandidates(url, opts.baseUrl);
      if (candidates) {
        const hit = pages.find((p) => candidates.includes(p.path));
        if (hit) {
          const s = summary(hit);
          return { post_id: s.id, post_type: 'static', status: s.status, seo_title: '', meta_description: '', seo_plugin: 'none' };
        }
      }
      return inner.resolve(url);
    },

    async patch(id, p: Patch): Promise<PatchResult> {
      if (isStaticId(id)) throw new ContractError('not_supported');
      return inner.patch(id, p);
    },

    async createDraft(d: Draft): Promise<DraftResult> {
      if (isStaticId(d.post_id)) throw new ContractError('not_supported');
      return inner.createDraft(d);
    },
  };

  if (inner.publish) {
    const innerPublish = inner.publish.bind(inner);
    wrapped.publish = async (id: string) => {
      if (isStaticId(id)) throw new ContractError('not_supported');
      return innerPublish(id);
    };
  }

  if (inner.createPage) {
    const innerCreatePage = inner.createPage.bind(inner);
    wrapped.createPage = (p: NewPage) => innerCreatePage(p);
  }

  // Rules and sources are site-wide, not per page: pass them through unchanged.
  if (inner.getRules) wrapped.getRules = inner.getRules.bind(inner);
  if (inner.searchSources) wrapped.searchSources = inner.searchSources.bind(inner);
  if (inner.getSource) wrapped.getSource = inner.getSource.bind(inner);
  if (inner.sourceExcerpts) wrapped.sourceExcerpts = inner.sourceExcerpts.bind(inner);

  return wrapped;
}
