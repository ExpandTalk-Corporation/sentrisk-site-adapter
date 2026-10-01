import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'supabase/index': 'src/supabase/index.ts',
    'react/index': 'src/react/index.ts',
    testing: 'src/testing.ts',
    'cli/index': 'src/cli/index.ts',
  },
  format: ['esm'],
  dts: true,
  clean: true,
  external: ['react'],
});
