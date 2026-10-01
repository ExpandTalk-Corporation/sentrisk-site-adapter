import { runContractSuite } from '../contract-suite.js';

export async function runVerify(opts: { apiUrl: string; key: string; fetch?: typeof fetch; log?: (s: string) => void }): Promise<number> {
  const log = opts.log ?? console.log;
  let checks;
  try {
    checks = await runContractSuite({ apiUrl: opts.apiUrl, key: opts.key, fetch: opts.fetch });
  } catch (e) {
    log(`Could not reach ${opts.apiUrl}: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
  for (const c of checks) log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail ? `  (${c.detail})` : ''}`);
  const failed = checks.filter((c) => !c.ok).length;
  log(failed ? `${failed} of ${checks.length} checks failed.` : `All ${checks.length} checks passed.`);
  return failed ? 1 : 0;
}
