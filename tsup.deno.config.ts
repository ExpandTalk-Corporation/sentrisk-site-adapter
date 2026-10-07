import { defineConfig } from 'tsup';

// Deno vendor build, run after the main build: dist/deno/mod.js bundles every dependency (zod)
// so a Supabase Edge Function can copy the folder into vendor/ and import it by relative path.
// No .d.ts: the bundled zod types cannot be resolved without npm; Deno infers types from the JS.
export default defineConfig({
  entry: { mod: 'src/deno.ts' },
  outDir: 'dist/deno',
  format: ['esm'],
  platform: 'neutral',
  target: 'es2022',
  splitting: false,
  noExternal: [/.*/],
  dts: false,
  clean: true,
});
