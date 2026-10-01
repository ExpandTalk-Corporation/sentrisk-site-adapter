#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { runForms } from './forms.js';
import { runInit } from './init.js';
import { runVerify } from './verify.js';

const USAGE = `Usage:
  sentrisk-site-adapter init [--dir <path>]
  sentrisk-site-adapter verify <adapter url> --key <key>
  sentrisk-site-adapter forms --site <SentriSK project id> --key <key> [--api <url>]`;

async function main(): Promise<number> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { key: { type: 'string' }, site: { type: 'string' }, api: { type: 'string' }, dir: { type: 'string' } },
  });
  const [cmd, arg] = positionals;
  if (cmd === 'init') {
    const r = await runInit({ dir: values.dir ?? process.cwd() });
    return r.error || r.conflicts.length ? 1 : 0;
  }
  if (cmd === 'verify' && arg && values.key) return runVerify({ apiUrl: arg, key: values.key });
  if (cmd === 'forms' && values.site && values.key) return runForms({ site: values.site, key: values.key, apiUrl: values.api });
  console.log(USAGE);
  return cmd ? 1 : 0;
}

main().then((code) => process.exit(code), (e) => { console.error(e); process.exit(1); });
