import { CONTRACT_VERSION } from './contract.js';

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

// Read-only checks plus one write attempt with an invalid body (rejected before any write).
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

  return checks;
}
