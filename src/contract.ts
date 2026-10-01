import { z } from 'zod';

export const CONTRACT_VERSION = '1';
export const CAPABILITIES = ['posts', 'pages', 'resolve', 'patch', 'drafts', 'publish', 'new_page', 'components'] as const;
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
export type PatchField = 'seo_title' | 'meta_description' | 'form';
export type PatchResult = { updated: PatchField[]; url: string } | QueuedResult;
export type DraftResult = { draft_id: string; original_post_id: string; mode: 'overwrite' | 'new' } | QueuedResult;
export interface PublishResult { published: true; post_id: string; url: string }
export interface NewPageResult { page_id: string; post_type: string; publish_mode: string; status: string; post_url: string | null }

// The values SentriSK saw when it read the post. A field whose current value differs gives 409 conflict,
// so a change made on the site after SentriSK read the page is never overwritten silently.
export const ExpectedSchema = z.object({
  title: z.string().optional(),
  seo_title: z.string().optional(),
  meta_description: z.string().optional(),
}).optional();
export type Expected = z.infer<typeof ExpectedSchema>;

export const PatchSchema = z.object({
  seo_title: z.string().max(300).optional(),
  meta_description: z.string().max(1000).optional(),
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
