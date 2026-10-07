// Entry of the Deno vendor build (dist/deno/mod.js): one self-contained ES module with zod bundled
// in and no bare, npm: or node: imports, for Supabase Edge Functions that cannot install from npm.
export * from './index.js';
export { supabaseProposals, supabaseStorage, supabaseTable, type SupabaseLike, type SupabaseStorageConfig } from './supabase/index.js';
export { createMemoryStorage, memoryProposals, memoryTable, samplePost, type MemoryProposal } from './testing.js';
