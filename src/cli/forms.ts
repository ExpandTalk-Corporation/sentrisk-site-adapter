import type { SiteComponentsListResponse } from '../contract.js';
import { DEFAULT_API_URL } from '../embed-url.js';

export async function runForms(opts: { site: string; key: string; apiUrl?: string; fetch?: typeof fetch; log?: (s: string) => void }): Promise<number> {
  const log = opts.log ?? console.log;
  const f = opts.fetch ?? fetch;
  const url = `${(opts.apiUrl ?? DEFAULT_API_URL).replace(/\/$/, '')}/site-components`;
  let res: Response;
  try {
    res = await f(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sentrisk-ci-key': opts.key },
      body: JSON.stringify({ action: 'list', site: opts.site }),
    });
  } catch (e) {
    log(`Could not reach SentriSK: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
  if (res.status === 401) { log('SentriSK rejected the key. Check --key and --site (the key belongs to one site).'); return 1; }
  if (res.status === 404) { log('SentriSK does not know this site, or site-components is not deployed yet.'); return 1; }
  if (!res.ok) { log(`SentriSK answered HTTP ${res.status}.`); return 1; }
  const body = (await res.json()) as SiteComponentsListResponse;
  const rows = body.components.filter((c) => c.status !== 'removed');
  if (rows.length === 0) { log('No forms are placed on this site yet.'); return 0; }
  for (const c of rows) {
    const where = c.placement === 'slot' ? `slot "${c.slot}"` : 'inline';
    const seen = c.last_seen_at ? `seen ${c.last_seen_at}` : 'never seen';
    log(`${c.page_url}  ${c.form_name ?? c.form_id ?? '(empty)'}  [${where}, ${c.status}, ${seen}]`);
  }
  return 0;
}
