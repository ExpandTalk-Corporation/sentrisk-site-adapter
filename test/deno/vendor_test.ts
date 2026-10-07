// Deno test for the vendored build. Run with `npm run test:deno` after `npm run build`.
// It imports dist/deno/mod.js by relative path, exactly as a Supabase Edge Function imports its
// vendor/site-adapter/mod.js copy, with --no-remote --no-npm so any external import fails.
import {
  ADAPTER_VERSION, CONTRACT_VERSION, createMemoryStorage, createSentriskHandler, samplePost, withRules, withSources,
} from '../../dist/deno/mod.js';

const KEY = 'sk_ci_deno';
const BASE = 'https://ref.supabase.co/functions/v1/sentrisk-ci';

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
}

Deno.test('mod.js has no import or require of any module', async () => {
  const src = await Deno.readTextFile(new URL('../../dist/deno/mod.js', import.meta.url));
  const staticImports = [...src.matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']/gm)].map((m) => m[1]);
  const sideEffectImports = [...src.matchAll(/^\s*import\s*["']([^"']+)["']/gm)].map((m) => m[1]);
  const dynamicImports = [...src.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]);
  const all = [...staticImports, ...sideEffectImports, ...dynamicImports];
  assert(all.length === 0, `unexpected imports: ${all.join(', ')}`);
  assert(!/\brequire\(\s*["']/.test(src), 'require() found');
});

Deno.test('handler with rules and sources answers on Deno', async () => {
  const source = { id: 's1', title: 'Ansgars liv', author: 'Rimbert', year: 870, reliability: 'secondary', rights: 'public_domain', citation: 'Rimbert 870' };
  const storage = withSources(
    withRules(createMemoryStorage({ posts: [samplePost()], writeMode: 'queue' }), {
      name: 'Regler',
      documents: [{ id: 'guide', title: 'Guide', markdown: '# Guide: belagt eller markerat obelagt, aldrig påhittat' }],
    }),
    {
      search: async () => [source],
      get: async (id: string) => (id === 's1' ? source : null),
      excerpts: async (id: string) => [{ id: 'e1', source_id: id, field: 'translation_sv', text: 'Ansgar kom till Birka.', translation_kind: null }],
    },
  );
  const handler = createSentriskHandler({ key: KEY, storage, platform: 'deno-test' });
  const get = (path: string) => handler(new Request(BASE + path, { headers: { 'x-sentrisk-ci-key': KEY } }));

  const health = await (await get('/ci/health')).json();
  assert(health.contract === CONTRACT_VERSION && CONTRACT_VERSION === '1', `contract ${health.contract}`);
  assert(health.adapter_version === ADAPTER_VERSION, `adapter_version ${health.adapter_version}`);
  assert(health.capabilities.includes('rules') && health.capabilities.includes('sources'), `capabilities ${health.capabilities}`);

  const rules = await (await get('/ci/rules')).json();
  // Same value as Node's createHash('sha256') over the same UTF-8 JSON (see test/rules.test.ts).
  assert(rules.version === 'b4f67e3ede25c5648a4845e5ed51a1fc35eebfbc8f20ecda48ba720b5baa96d0', `rules version ${rules.version}`);

  const sources = await (await get('/ci/sources?q=Ansgar')).json();
  assert(sources.items.length === 1 && sources.items[0].id === 's1', JSON.stringify(sources));

  const excerpts = await (await get('/ci/sources/s1/excerpts?q=Birka')).json();
  assert(excerpts.items[0].translation_kind === null, JSON.stringify(excerpts));

  const unauthorized = await handler(new Request(BASE + '/ci/health'));
  assert(unauthorized.status === 401, `status ${unauthorized.status}`);
});
