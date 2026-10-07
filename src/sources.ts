import { z } from 'zod';
import {
  SOURCE_BLOCK_REASONS, SOURCE_RELIABILITY, SOURCE_RIGHTS,
  type SourceBlockReason, type SourceDetail, type SourceExcerpt, type SourceItem, type SourceReliability, type SourceRights, type SourceQuery, type Storage,
} from './contract.js';
import { addCapabilities } from './capabilities.js';
import { ContractError } from './errors.js';

// What the site's own functions return. Database nulls are accepted and left out of the response.
export interface SourceInput {
  id: string | number;
  title: string;
  author?: string | null;
  year?: number | null;
  reliability: SourceReliability;
  rights: SourceRights;
  citation: string;
  blocked?: boolean | null;
  reason?: SourceBlockReason | null;
  superseded_by?: string | number | null;
}
export interface ExcerptInput { id: string | number; source_id: string | number; field: string; text: string; translation_kind?: string | null }

export interface SourcesProvider {
  // Citable sources matching q. The site leaves out sources that must not be cited.
  search(q: SourceQuery): Promise<SourceInput[]>;
  // One source by id, blocked ones included (with blocked / reason / superseded_by); null when unknown.
  get(id: string): Promise<SourceInput | null>;
  // Excerpts of one source matching q.
  excerpts(sourceId: string, q: SourceQuery): Promise<ExcerptInput[]>;
}

const Id = z.union([z.string().min(1), z.number()]).transform(String);

const SourceInputSchema = z.object({
  id: Id,
  title: z.string(),
  author: z.string().nullish(),
  year: z.number().int().nullish(),
  reliability: z.enum(SOURCE_RELIABILITY),
  rights: z.enum(SOURCE_RIGHTS),
  citation: z.string(),
  blocked: z.boolean().nullish(),
  reason: z.enum(SOURCE_BLOCK_REASONS).nullish(),
  superseded_by: Id.nullish(),
});
type ParsedSource = z.infer<typeof SourceInputSchema>;

const ExcerptInputSchema = z.object({
  id: Id,
  source_id: Id,
  field: z.string(),
  text: z.string(),
  translation_kind: z.string().nullish(),
});

// A provider that returns the wrong shape is a bug on the site: it becomes a 500 'internal'
// with the details sent to onError, never to SentriSK.
function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, value: unknown, what: string): T {
  const r = schema.safeParse(value);
  if (!r.success) {
    throw new Error(`withSources: ${what} returned an invalid value: ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  }
  return r.data;
}

function item(s: ParsedSource): SourceItem {
  return {
    id: s.id,
    title: s.title,
    ...(s.author ? { author: s.author } : {}),
    ...(typeof s.year === 'number' ? { year: s.year } : {}),
    reliability: s.reliability,
    rights: s.rights,
    citation: s.citation,
  };
}

function reasonOf(s: ParsedSource): SourceBlockReason | null {
  if (s.reason) return s.reason;
  if (s.superseded_by) return 'superseded';
  return s.blocked ? 'do_not_cite' : null;
}

function detail(s: ParsedSource): SourceDetail {
  const reason = reasonOf(s);
  if (!reason) return { ...item(s), blocked: false };
  return { ...item(s), blocked: true, reason, ...(reason === 'superseded' && s.superseded_by ? { superseded_by: s.superseded_by } : {}) };
}

// Adds the 'sources' capability: GET /ci/sources, /ci/sources/{id} and /ci/sources/{id}/excerpts,
// backed by three functions the site implements against its own tables. The package validates
// what they return, drops blocked sources from search, caps every list at the requested limit and
// drops excerpts that belong to another source.
export function withSources(inner: Storage, provider: SourcesProvider): Storage {
  async function getSource(id: string): Promise<SourceDetail | null> {
    const raw = await provider.get(id);
    return raw === null || raw === undefined ? null : detail(parse(SourceInputSchema, raw, 'get()'));
  }
  return {
    ...inner,
    capabilities: addCapabilities(inner.capabilities, 'sources'),
    async searchSources(q) {
      const parsed = parse(z.array(SourceInputSchema), await provider.search(q), 'search()');
      return parsed.filter((s) => reasonOf(s) === null).slice(0, q.limit).map(item);
    },
    getSource,
    async sourceExcerpts(sourceId, q) {
      const source = await getSource(sourceId);
      if (!source) throw new ContractError('not_found');
      if (source.blocked) throw new ContractError('source_blocked');
      const parsed = parse(z.array(ExcerptInputSchema), await provider.excerpts(sourceId, q), 'excerpts()');
      return parsed
        .filter((e) => e.source_id === source.id)
        .slice(0, q.limit)
        .map((e): SourceExcerpt => ({ id: e.id, source_id: e.source_id, field: e.field, text: e.text, translation_kind: e.translation_kind ?? null }));
    },
  };
}
