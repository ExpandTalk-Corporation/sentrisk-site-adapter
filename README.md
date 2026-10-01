# @sentrisk/site-adapter

Connects a site built with Claude Code or Codex to [SentriSK](https://www.sentrisk.se). This is the counterpart of the SentriSK WordPress plugin.

The adapter exposes the SentriSK site contract v1. SentriSK uses it to read your pages, propose SEO and content changes, and place forms. You decide whether SentriSK writes directly or only proposes.

## Install (Supabase sites)

1. In SentriSK: Settings → Websites → connect an **AI site (SentriSK adapter)**. Copy the key that is shown once.
2. In the site repo, run `npx @sentrisk/site-adapter init`. Or give your coding agent the text SentriSK shows.
3. Map your content table in `supabase/functions/sentrisk-ci/index.ts`.
4. Set the secret and deploy:
   ```bash
   npx supabase secrets set SENTRISK_CI_KEY=<key>
   npx supabase db push
   npx supabase functions deploy sentrisk-ci --no-verify-jwt
   ```
5. Check: `npx @sentrisk/site-adapter verify https://<ref>.supabase.co/functions/v1/sentrisk-ci --key <key>`.
6. In SentriSK, click **Test connection**.

## Write modes

- `queue`: SentriSK proposals are stored in `sentrisk_proposals` and never applied automatically.
- `direct`: SentriSK writes. SentriSK sends the values it saw (`expected`); a title, SEO title or meta description that changed on the site since then gives `409 conflict`. Each write is also guarded against a change between read and write; long content is guarded through the `modified` column, so configure it.

## Forms

```tsx
import { SentriskForm } from '@sentrisk/site-adapter/react';

<SentriskForm id="<form uuid>" locale="sv" />           // a fixed form
<SentriskForm site="<project id>" slot="contact" />      // the form chosen for this slot in SentriSK
```

Inline forms placed from SentriSK appear in content as `<!-- sentrisk:form id="…" -->`. Render them with `renderSentriskMarkers(html)` and load `https://www.sentrisk.se/sentrisk-embed.js`.

List the forms on your site with `npx @sentrisk/site-adapter forms --site <project id> --key <key>`.

## Pages from the code (`withStaticPages`)

Many sites have pages that only exist in the code, for example `/kontakt`, and still need a form. `withStaticPages` wraps any `Storage` so those pages show up alongside its real posts, with no new row needed on the site's side:

```ts
import { withStaticPages } from '@sentrisk/site-adapter';

const storage = withStaticPages(supabaseStorage({ /* … */ }), [
  { path: '/kontakt', lang: 'sv', title: 'Kontakt', pair: '/en/contact', slots: ['kontakt'] },
  { path: '/en/contact', lang: 'en', title: 'Contact', pair: '/kontakt', slots: ['kontakt'] },
], { baseUrl: 'https://example.com' });
```

- The id is `static:{lang}:{path}`. These pages appear in `listPosts`, `listPages`, `resolve` and `getPost`, with `type: 'static'`, empty content and `components` listing each slot.
- They cannot be written to: `patch`, `createDraft` and `publish` give `405 not_supported` for a static id. Placing a form on one is a SentriSK database change only — render `<SentriskForm site="<project id>" slot="kontakt" />` in the page template and the site needs no rebuild.

## Other platforms

`createSentriskHandler` takes a Web `Request` and returns a `Response`, so it runs in Astro endpoints, Vercel, Netlify and Cloudflare Workers too. Implement `Storage`, or use `createTableStorage` with your own `Table`. `@sentrisk/site-adapter/testing` has a memory storage for tests.
