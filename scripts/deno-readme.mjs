// Writes dist/deno/README.md: version, source and checksum of the vendored build.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const mod = readFileSync(new URL('../dist/deno/mod.js', import.meta.url));
const sha256 = createHash('sha256').update(mod).digest('hex');
const tarball = `https://github.com/ExpandTalk-Corporation/sentrisk-site-adapter/releases/download/v${pkg.version}/sentrisk-site-adapter-${pkg.version}.tgz`;

const text = `# Vendored @sentrisk/site-adapter ${pkg.version}

Generated file. Do not edit: replace the whole folder to update.

- Package: @sentrisk/site-adapter ${pkg.version} (MIT)
- Source: ${tarball} (folder \`package/dist/deno/\`)
- mod.js sha-256: ${sha256}

## Use in a Supabase Edge Function

Copy this folder to \`supabase/functions/<function>/vendor/site-adapter/\` and import by relative path:

\`\`\`ts
import { createSentriskHandler, supabaseStorage, withRules, withSources } from './vendor/site-adapter/mod.js';
\`\`\`

mod.js has no imports at all (zod is bundled in), so it needs neither npm nor network access.
Types are inferred from the JavaScript; the exact types are in the package's \`dist/index.d.ts\`.

## Update

1. Download the tarball of the new release and extract \`package/dist/deno/\`.
2. Replace this folder with it and check that the sha-256 above matches \`mod.js\`.
3. Deploy the function again.
`;
writeFileSync(new URL('../dist/deno/README.md', import.meta.url), text);
console.log(`dist/deno/README.md written (mod.js sha-256 ${sha256})`);
