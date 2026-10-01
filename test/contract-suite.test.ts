import { describe, expect, it } from 'vitest';
import { runContractSuite } from '../src/contract-suite.js';
import { createSentriskHandler } from '../src/handler.js';
import { createMemoryStorage, samplePost } from '../src/testing.js';

const KEY = 'sk_ci_suite';
const API = 'https://ref.supabase.co/functions/v1/sentrisk-ci';

function fetchFor(handler: (r: Request) => Promise<Response>): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) => handler(new Request(input, init))) as typeof fetch;
}

describe('runContractSuite', () => {
  it('passes every check against a correct adapter', async () => {
    const handler = createSentriskHandler({ key: KEY, storage: createMemoryStorage({ posts: [samplePost()] }), platform: 'test' });
    const checks = await runContractSuite({ apiUrl: API, key: KEY, fetch: fetchFor(handler) });
    expect(checks.filter((c) => !c.ok)).toEqual([]);
    expect(checks.length).toBeGreaterThanOrEqual(7);
  });

  it('flags an adapter that accepts any key', async () => {
    const real = createSentriskHandler({ key: KEY, storage: createMemoryStorage({ posts: [samplePost()] }), platform: 'test' });
    const leaky = (req: Request) => {
      const h = new Headers(req.headers);
      h.set('x-sentrisk-ci-key', KEY);
      return real(new Request(req, { headers: h }));
    };
    const checks = await runContractSuite({ apiUrl: API, key: KEY, fetch: fetchFor(leaky) });
    expect(checks.find((c) => c.name === 'rejects a wrong key')?.ok).toBe(false);
  });

  it('reports a missing /ci/health (e.g. WordPress plugin < 2.9.0) as a failed check, not a crash', async () => {
    const notFound = async () => new Response('{"code":"rest_no_route"}', { status: 404 });
    const checks = await runContractSuite({ apiUrl: API, key: KEY, fetch: notFound as unknown as typeof fetch });
    expect(checks[0]).toMatchObject({ name: 'health', ok: false });
  });
});
