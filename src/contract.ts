import { z } from 'zod';

export const CONTRACT_VERSION = '1';
export const CAPABILITIES = ['posts', 'pages', 'resolve', 'patch', 'drafts', 'publish', 'new_page', 'components', 'rules', 'sources', 'h1', 'body'] as const;
export type Capability = (typeof CAPABILITIES)[number];
export type WriteMode = 'direct' | 'queue';

export interface ComponentRef {
  type: 'form';
  placement: 'inline' | 'slot';
  slot?: string;
  form_id?: string;
}

export interface PostSummary {
  id: string;
  title: string;
  url: string;
  slug: string;
  status: string;
  type: string;
  date: string;
  modified: string;
  seo_title: string;
  meta_description: string;
  focus_keyword: string;
  word_count: number;
  editor_type: string;
  lang: string;
  pair_id: string | null;
}

export interface PostDetail extends PostSummary {
  content: string;
  excerpt: string;
  components: ComponentRef[];
  // Present (string, '' when empty) when the storage announces the 'h1' capability.
  h1?: string;
}

export interface PageRef { id: string; title: string; url: string; type: string; lang?: string }

export interface ResolveResult {
  post_id: string;
  post_type: string;
  status: string;
  seo_title: string;
  meta_description: string;
  seo_plugin: string;
}

export interface ListQuery { page: number; perPage: number; type?: string; lang?: string }
export interface QueuedResult { queued: true; proposal_id: string }
export type PatchField = 'seo_title' | 'meta_description' | 'h1' | 'form';
export type PatchResult = { updated: PatchField[]; url: string } | QueuedResult;
export type DraftResult = { draft_id: string; original_post_id: string; mode: 'overwrite' | 'new' } | QueuedResult;
export interface PublishResult { published: true; post_id: string; url: string }
export interface NewPageResult { page_id: string; post_type: string; publish_mode: string; status: string; post_url: string | null }

// The values SentriSK saw when it read the post. A field whose current value differs gives 409 conflict,
// so a change made on the site after SentriSK read the page is never overwritten silently.
// Language code used as a key in body_html, e.g. 'sv', 'en', 'pt-BR'.
export const LANG_KEY = /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/;
export const MAX_BODY_HTML = 500_000;
const BodyHtmlRecord = z.record(z.string().regex(LANG_KEY), z.string().max(MAX_BODY_HTML));
// Drafts write whole bodies, so an empty string would silently erase the page body; expected.body_html
// (the value SentriSK last saw) must keep allowing '' for a page that is genuinely empty.
const DraftBodyHtmlRecord = z.record(z.string().regex(LANG_KEY), z.string().min(1).max(MAX_BODY_HTML));

export const ExpectedSchema = z.object({
  title: z.string().optional(),
  seo_title: z.string().optional(),
  meta_description: z.string().optional(),
  h1: z.string().optional(),
  body_html: BodyHtmlRecord.optional(),
}).optional();
export type Expected = z.infer<typeof ExpectedSchema>;

export const PatchSchema = z.object({
  seo_title: z.string().max(300).optional(),
  meta_description: z.string().max(1000).optional(),
  h1: z.string().max(300).optional(),
  form_id: z.string().uuid().nullable().optional(),
  replace_form: z.boolean().optional(),
  expected: ExpectedSchema,
});
export type Patch = z.infer<typeof PatchSchema>;

export const DraftSchema = z.object({
  post_id: z.union([z.string().min(1), z.number()]).transform(String),
  title: z.string().max(500).optional(),
  content: z.string().max(500_000).optional(),
  seo_title: z.string().max(300).optional(),
  meta_description: z.string().max(1000).optional(),
  enhancement_id: z.string().max(100).optional(),
  mode: z.enum(['new', 'overwrite', 'publish_now']).optional(),
  form_id: z.string().uuid().nullable().optional(),
  body_html: DraftBodyHtmlRecord.refine((r) => Object.keys(r).length > 0, 'body_html needs at least one language').optional(),
  expected: ExpectedSchema,
});
export type Draft = z.infer<typeof DraftSchema>;

export const NewPageSchema = z.object({
  title: z.string().min(1).max(500),
  content: z.string().min(1).max(500_000),
  slug: z.string().max(200).optional(),
  seo_title: z.string().max(300).optional(),
  meta_description: z.string().max(1000).optional(),
  post_type: z.enum(['page', 'post']).optional(),
  publish_mode: z.enum(['draft', 'pending', 'publish']).optional(),
  schema_json: z.record(z.unknown()).optional(),
});
export type NewPage = z.infer<typeof NewPageSchema>;

// --- rules (capability 'rules') ---
export interface RuleDocument { id: string; title: string; markdown: string }
// GET /ci/rules. version = lowercase hex sha-256 of the documents (see rulesVersion()).
export interface RulesDocument { name: string; version: string; documents: RuleDocument[] }

// --- sources (capability 'sources') ---
export const SOURCE_RELIABILITY = ['primary', 'secondary', 'tertiary', 'legendary'] as const;
export type SourceReliability = (typeof SOURCE_RELIABILITY)[number];
export const SOURCE_RIGHTS = ['public_domain', 'cc0', 'cc_by', 'cc_by_sa', 'permission_granted', 'copyrighted', 'unknown'] as const;
export type SourceRights = (typeof SOURCE_RIGHTS)[number];
export const SOURCE_BLOCK_REASONS = ['do_not_cite', 'retracted', 'superseded'] as const;
export type SourceBlockReason = (typeof SOURCE_BLOCK_REASONS)[number];

export const SOURCES_DEFAULT_LIMIT = 10;
export const SOURCES_MAX_LIMIT = 20;
export const EXCERPTS_DEFAULT_LIMIT = 6;
export const EXCERPTS_MAX_LIMIT = 12;
export const SOURCE_QUERY_MAX_LENGTH = 200;

// An item of GET /ci/sources: always citable (never blocked).
export interface SourceItem {
  id: string;
  title: string;
  author?: string;
  year?: number;
  reliability: SourceReliability;
  rights: SourceRights;
  citation: string;
}
// GET /ci/sources/{id}: also answers for blocked sources, so SentriSK can explain why.
export interface SourceDetail extends SourceItem {
  blocked: boolean;
  reason?: SourceBlockReason;   // present iff blocked
  superseded_by?: string;       // only with reason 'superseded', when the replacement is known
}
export interface SourceExcerpt { id: string; source_id: string; field: string; text: string; translation_kind: string | null }
export interface SourceQuery { q: string; limit: number }
export interface SourcesListResponse { items: SourceItem[] }
export interface SourceExcerptsResponse { items: SourceExcerpt[] }

export interface Storage {
  name: string;
  writeMode: WriteMode;
  capabilities: Capability[];
  languages: string[];
  listPosts(q: ListQuery): Promise<{ posts: PostSummary[]; total: number }>;
  getPost(id: string): Promise<PostDetail | null>;
  listPages(): Promise<PageRef[]>;
  resolve(url: string): Promise<ResolveResult | null>;
  patch(id: string, p: Patch): Promise<PatchResult>;
  createDraft(d: Draft): Promise<DraftResult>;
  publish?(id: string): Promise<PublishResult>;
  createPage?(p: NewPage): Promise<NewPageResult>;
  // Optional, added by withRules() / withSources(). Present iff the matching capability is announced.
  getRules?(): Promise<RulesDocument>;
  searchSources?(q: SourceQuery): Promise<SourceItem[]>;
  getSource?(id: string): Promise<SourceDetail | null>;
  // Throws ContractError 'not_found' for an unknown source and 'source_blocked' for a blocked one.
  sourceExcerpts?(sourceId: string, q: SourceQuery): Promise<SourceExcerpt[]>;
}

// Response of SentriSK's `site-components` action `list` (implemented in Plan B).
export interface SiteComponent {
  page_url: string;
  form_id: string | null;
  form_name: string | null;
  template_type: string | null;
  placement: 'inline' | 'slot';
  slot: string | null;
  status: 'pending' | 'assigned' | 'removed';
  last_seen_at: string | null;
}
export interface SiteComponentsListResponse { components: SiteComponent[] }
