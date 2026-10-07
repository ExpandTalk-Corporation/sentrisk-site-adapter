# @sentrisk/site-adapter

Connects a site built with Claude Code or Codex to [SentriSK](https://www.sentrisk.se). This is the counterpart of the SentriSK WordPress plugin.

The adapter exposes the SentriSK site contract v1. SentriSK uses it to read your pages, propose SEO and content changes, and place forms. You decide whether SentriSK writes directly or only proposes.

## Install (Supabase sites)

1. In SentriSK: Settings → Websites → connect an **AI site (SentriSK adapter)**. Copy the key that is shown once.
2. In the site repo, run `npx @sentrisk/site-adapter init`. Or give your coding agent the text SentriSK shows. Until the package is on npm, install it from the release tarball: `npm install https://github.com/ExpandTalk-Corporation/sentrisk-site-adapter/releases/download/v0.2.0/sentrisk-site-adapter-0.2.0.tgz`, and run the CLI with `npx --yes --package=<that URL> sentrisk-site-adapter <command>`.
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

## Content rules (`withRules`)

A site with its own writing rules (style guide, honesty rules) can hand them to SentriSK, which checks every proposal against them:

```ts
import { withRules } from '@sentrisk/site-adapter';

const storageWithRules = withRules(storage, {
  name: 'Vikingage content rules',
  documents: [
    { id: 'tonalitetsguide', title: 'Tonalitetsguide', markdown: TONALITY_MD },   // embedded at build time
    { id: 'hederlighet', title: 'Hederlighet och källkritik', markdown: HONESTY_MD },
  ],
});
```

- `GET /ci/rules` → `{ name, version, documents: [{ id, title, markdown }] }`. `version` is the lowercase hex sha-256 of `JSON.stringify(documents.map(({ id, title, markdown }) => ({ id, title, markdown })))`; SentriSK stores it on each proposal.
- Document ids use `a-z 0-9 . _ -`; 1–20 documents. A change in the rules needs a new deploy.

## Sources (`withSources`)

A site with its own source database lets SentriSK cite only what the site allows. Implement three functions against your tables:

```ts
import { withSources } from '@sentrisk/site-adapter';

const storageWithSources = withSources(storageWithRules, {
  search: async ({ q, limit }) => /* citable sources matching q */ [],
  get: async (id) => /* one source, blocked ones too, or null */ null,
  excerpts: async (sourceId, { q, limit }) => /* passages of that source matching q */ [],
});
```

| Route | Answer |
|---|---|
| `GET /ci/sources?q=<text>&limit=<1..20>` | `{ items: [{ id, title, author?, year?, reliability, rights, citation }] }` — never blocked sources |
| `GET /ci/sources/{id}` | one source with `blocked: false`, or `blocked: true` with `reason` (`do_not_cite`, `retracted`, `superseded`) and `superseded_by?`; `404` when unknown |
| `GET /ci/sources/{id}/excerpts?q=<text>&limit=<1..12>` | `{ items: [{ id, source_id, field, text, translation_kind }] }`; `403 source_blocked` for a blocked source |

`reliability` is `primary | secondary | tertiary | legendary`; `rights` is `public_domain | cc0 | cc_by | cc_by_sa | permission_granted | copyrighted | unknown`. Database `null`s are fine. A source with `reason`, `superseded_by` or `blocked: true` is treated as blocked and dropped from search even if `search` returns it.

`get` and `excerpts` receive whatever string came in the URL, including the contract suite's verification request for an id that does not exist (`sentrisk-verify-does-not-exist`). A site whose ids are `uuid` or `integer` columns must return `null` from `get` for an id it cannot parse as that type, rather than letting the database call throw — an uncaught throw there becomes a `500`, not a `404`.

Excerpts are filtered by comparing each excerpt's `source_id` to the id `get()` returned for that source: return ids in the same form (same case, string vs number) from both `get` and `excerpts`, or the comparison never matches and `excerpts` comes back empty.

## H1 and body

- Map `h1` in every language to announce `h1`: `languages: { sv: { …, h1: 'h1_sv' }, en: { …, h1: 'h1_en' } }`. `patch` then accepts `h1` (guarded by `expected.h1`).
- Set `body: true` to announce `body`: `drafts` accepts `body_html: { sv: '<p>…</p>', en: '<p>…</p>' }` (guarded by `expected.body_html`). In queue mode this is one proposal with the content columns, for example `fields: { body_sv, body_en }`.
- An adapter that does not announce `h1` or `body` answers `405 not_supported` to those fields.

## Deno without npm (vendored build)

`dist/deno/mod.js` is the whole package in one ES module with zod bundled in and no imports. For a Supabase Edge Function that cannot install from npm, extract `package/dist/deno/` from the release tarball into `supabase/functions/<fn>/vendor/site-adapter/` and import from `./vendor/site-adapter/mod.js`. The `README.md` next to it states the version, the source URL and the sha-256 of `mod.js`.

## Other platforms

`createSentriskHandler` takes a Web `Request` and returns a `Response`, so it runs in Astro endpoints, Vercel, Netlify and Cloudflare Workers too. Implement `Storage`, or use `createTableStorage` with your own `Table`. `@sentrisk/site-adapter/testing` has a memory storage for tests.

A custom storage passed to `withRules` or `withSources` must be a plain object (`{ ... }`), not a class instance: both wrappers build the returned storage with object spread (`{ ...inner, ... }`), which only copies own enumerable properties, so a class-based storage would lose any methods defined on its prototype.
