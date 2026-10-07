import { CONTRACT_VERSION, SOURCE_RELIABILITY, SOURCE_RIGHTS } from './contract.js';

export interface SuiteCheck { name: string; ok: boolean; detail?: string }

interface Ctx { apiUrl: string; key: string; fetch: typeof fetch }

async function call(ctx: Ctx, path: string, init: RequestInit = {}, key: string | null = ctx.key) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key !== null) headers['x-sentrisk-ci-key'] = key;
  const res = await ctx.fetch(ctx.apiUrl.replace(/\/$/, '') + path, { ...init, headers });
  let body: unknown = null;
  try { body = await res.json(); } catch { /* non-JSON */ }
  return { status: res.status, body: body as Record<string, unknown> | null };
}

const rec = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const asList = (v: unknown): unknown[] | null => (Array.isArray(v) ? v : null);
const includes = (xs: readonly string[], v: unknown) => typeof v === 'string' && xs.includes(v);

function isSourceItem(v: unknown): boolean {
  const s = rec(v);
  return !!s && typeof s.id === 'string' && typeof s.title === 'string' && typeof s.citation === 'string' &&
    includes(SOURCE_RELIABILITY, s.reliability) && includes(SOURCE_RIGHTS, s.rights) &&
    (s.author === undefined || typeof s.author === 'string') && (s.year === undefined || Number.isInteger(s.year));
}

// Read-only checks plus write attempts with invalid bodies (rejected before any write).
// Checks for rules, sources, h1 and body run only when /ci/health announces them.
export async function runContractSuite(opts: { apiUrl: string; key: string; fetch?: typeof fetch }): Promise<SuiteCheck[]> {
  const ctx: Ctx = { apiUrl: opts.apiUrl, key: opts.key, fetch: opts.fetch ?? fetch };
  const checks: SuiteCheck[] = [];
  const check = (name: string, ok: boolean, detail?: string) => checks.push({ name, ok, ...(detail ? { detail } : {}) });

  const health = await call(ctx, '/ci/health');
  const caps = Array.isArray(health.body?.capabilities) ? (health.body?.capabilities as string[]) : [];
  check('health',
    health.status === 200 && health.body?.contract === CONTRACT_VERSION && ['direct', 'queue'].includes(String(health.body?.write_mode)),
    health.status === 200
      ? `contract=${String(health.body?.contract)} write_mode=${String(health.body?.write_mode)}`
      : health.status === 401
        ? 'HTTP 401: the key was rejected, or the Supabase function was deployed without --no-verify-jwt'
        : `HTTP ${health.status}: /ci/health missing (WordPress plugin < 2.9.0, or adapter not deployed)`);
  if (health.status !== 200) return checks;

  const noKey = await call(ctx, '/ci/health', {}, null);
  check('rejects a missing key', noKey.status === 401 && noKey.body?.error === 'unauthorized', `HTTP ${noKey.status}`);
  const badKey = await call(ctx, '/ci/health', {}, ctx.key + 'x');
  check('rejects a wrong key', badKey.status === 401, `HTTP ${badKey.status}`);

  let first: { id: string; url: string } | null = null;
  let firstDetail: Record<string, unknown> | null = null;
  if (caps.includes('posts')) {
    const list = await call(ctx, '/ci/posts?per_page=2');
    const posts = Array.isArray(list.body?.posts) ? (list.body?.posts as Array<Record<string, unknown>>) : null;
    const shapeOk = !!posts && typeof list.body?.total === 'number' &&
      posts.every((p) => ['string', 'number'].includes(typeof p.id) && typeof p.url === 'string' && typeof p.title === 'string');
    check('lists posts', list.status === 200 && shapeOk, `HTTP ${list.status}, ${posts?.length ?? 0} posts`);
    if (posts && posts[0]) first = { id: String(posts[0].id), url: String(posts[0].url) };

    if (first) {
      const one = await call(ctx, '/ci/posts/' + encodeURIComponent(first.id));
      check('gets one post', one.status === 200 && typeof one.body?.content === 'string', `HTTP ${one.status}`);
      if (one.status === 200) firstDetail = one.body;
      if (caps.includes('components')) {
        check('post lists components', Array.isArray(one.body?.components));
      }
    }
    const missing = await call(ctx, '/ci/posts/' + encodeURIComponent('sentrisk-verify-does-not-exist'));
    check('404 for an unknown post', missing.status === 404, `HTTP ${missing.status}`);
  }

  if (first && caps.includes('resolve')) {
    const r = await call(ctx, '/ci/resolve?url=' + encodeURIComponent(first.url));
    check('resolves a post url', r.status === 200 && String(r.body?.post_id) === first.id, `HTTP ${r.status}`);
  }

  if (first && caps.includes('patch')) {
    const bad = await call(ctx, '/ci/patch/' + encodeURIComponent(first.id), { method: 'POST', body: JSON.stringify({ seo_title: 123 }) });
    check('rejects an invalid patch body', bad.status === 400, `HTTP ${bad.status}`);
  }

  if (caps.includes('h1')) {
    if (firstDetail) check('post has h1', typeof firstDetail.h1 === 'string', `h1 is ${typeof firstDetail.h1}`);
    if (first && caps.includes('patch')) {
      const bad = await call(ctx, '/ci/patch/' + encodeURIComponent(first.id), { method: 'POST', body: JSON.stringify({ h1: 123 }) });
      check('rejects an invalid h1', bad.status === 400, `HTTP ${bad.status}`);
    }
  }

  if (caps.includes('body') && first && caps.includes('drafts')) {
    const bad = await call(ctx, '/ci/drafts', { method: 'POST', body: JSON.stringify({ post_id: first.id, body_html: { sv: 123 } }) });
    check('rejects an invalid body_html', bad.status === 400, `HTTP ${bad.status}`);
  }

  if (caps.includes('rules')) {
    const r1 = await call(ctx, '/ci/rules');
    const docs = asList(r1.body?.documents);
    const docsOk = !!docs && docs.length > 0 && docs.every((d) => {
      const x = rec(d);
      return !!x && typeof x.id === 'string' && typeof x.title === 'string' && typeof x.markdown === 'string';
    });
    check('serves rules', r1.status === 200 && typeof r1.body?.name === 'string' && /^[0-9a-f]{64}$/.test(String(r1.body?.version)) && docsOk,
      `HTTP ${r1.status}, ${docs?.length ?? 0} documents`);
    const r2 = await call(ctx, '/ci/rules');
    check('rules version is stable', r2.status === 200 && r2.body?.version === r1.body?.version);
  }

  if (caps.includes('sources')) {
    const noQ = await call(ctx, '/ci/sources');
    check('sources requires q', noQ.status === 400, `HTTP ${noQ.status}`);
    const found = await call(ctx, '/ci/sources?q=a&limit=1');
    const items = asList(found.body?.items);
    check('searches sources', found.status === 200 && !!items && items.length <= 1 && items.every(isSourceItem), `HTTP ${found.status}, ${items?.length ?? 0} items`);
    const missing = await call(ctx, '/ci/sources/' + encodeURIComponent('sentrisk-verify-does-not-exist'));
    check('404 for an unknown source', missing.status === 404, `HTTP ${missing.status}`);
    const firstSource = rec(items?.[0]);
    if (firstSource && typeof firstSource.id === 'string') {
      const sid = firstSource.id;
      const one = await call(ctx, '/ci/sources/' + encodeURIComponent(sid));
      check('gets one source', one.status === 200 && one.body?.id === sid && one.body?.blocked === false, `HTTP ${one.status}`);
      const ex = await call(ctx, '/ci/sources/' + encodeURIComponent(sid) + '/excerpts?q=a&limit=1');
      const exItems = asList(ex.body?.items);
      check('lists source excerpts', ex.status === 200 && !!exItems && exItems.length <= 1 && exItems.every((e) => {
        const x = rec(e);
        return !!x && typeof x.id === 'string' && x.source_id === sid && typeof x.field === 'string' && typeof x.text === 'string' &&
          (x.translation_kind === null || typeof x.translation_kind === 'string');
      }), `HTTP ${ex.status}, ${exItems?.length ?? 0} items`);
    } else {
      check('gets one source', true, 'skipped: no source matched q=a');
      check('lists source excerpts', true, 'skipped: no source matched q=a');
    }
  }

  return checks;
}
