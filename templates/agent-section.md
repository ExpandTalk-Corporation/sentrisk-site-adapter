## SentriSK

This site is connected to SentriSK through `@sentrisk/site-adapter`.

- `supabase/functions/sentrisk-ci` exposes the SentriSK site contract v1. SentriSK calls it with the `x-sentrisk-ci-key` header and no Supabase JWT, so always deploy it with `npx supabase functions deploy sentrisk-ci --no-verify-jwt`. Set the key with `npx supabase secrets set SENTRISK_CI_KEY=<key from SentriSK>`.
- The content mapping (`table`, `key`, `baseUrl`, `languages`) lives in that function. After changing it, run `npx @sentrisk/site-adapter verify https://<project-ref>.supabase.co/functions/v1/sentrisk-ci --key <key>`. Every check must pass.
- With `writeMode: 'queue'`, SentriSK proposals land in `sentrisk_proposals` with `status = 'pending'`. Never apply them automatically. A human reviews each one. Applying means writing `fields` to the content row (check that the row still matches `original`) and setting `status = 'applied'` and `decided_at = now()`. Rejecting means setting `status = 'rejected'`.
- Forms: content may contain `<!-- sentrisk:form id="<uuid>" -->` markers. Render them with `renderSentriskMarkers(html)` from `@sentrisk/site-adapter` and load `https://www.sentrisk.se/sentrisk-embed.js` once on the page. Alternatively render `<SentriskForm id="…" />` from `@sentrisk/site-adapter/react`.
- Slots: `<SentriskForm site="<SentriSK project id>" slot="contact" />` shows the form that is chosen for that slot in SentriSK. Never hard-code a form id into a slot.
- List the forms placed on this site: `npx @sentrisk/site-adapter forms --site <SentriSK project id> --key <key>`.
- Code-only pages (a page with no row in the content table, like `/kontakt`) get forms via `withStaticPages()` plus `<SentriskForm site slot="…" />` in the page template — no rebuild needed to change which form is shown.
- Content rules and sources: if `sentrisk-ci` uses `withRules`, the rule documents are embedded when the function is built, so after changing them deploy `sentrisk-ci` again. `withSources` → `search` must never return sources that may not be cited; `get` returns them too, with `blocked`, `reason` and `superseded_by`. If the function imports `./vendor/site-adapter/mod.js`, update it only by replacing the whole folder from a release tarball (see the README in that folder).
