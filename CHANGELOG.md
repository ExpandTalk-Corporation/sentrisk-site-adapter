# Changelog

## 0.2.0 — 2026-10-07

Optional capabilities for sites with their own content rules and source databases. The contract version stays `1`; a storage that does not opt in behaves exactly as in 0.1.0 (the new routes `/ci/rules` and `/ci/sources` answer `405 not_supported`).

- `withRules(storage, { name, documents })` — capability `rules`: `GET /ci/rules` returns the documents and a `version` (sha-256 of the documents, see `rulesVersion()`).
- `withSources(storage, { search, get, excerpts })` — capability `sources`: `GET /ci/sources?q=&limit=` (1–20, never blocked sources), `GET /ci/sources/{id}` (blocked sources answer with `blocked`, `reason`, `superseded_by`), `GET /ci/sources/{id}/excerpts?q=&limit=` (1–12; `403 source_blocked` for a blocked source).
- `h1`: map `h1` in every language of `createTableStorage` / `supabaseStorage`; `getPost` returns it, `patch` accepts it, `expected.h1` guards it.
- `body`: `body: true` in `createTableStorage` / `supabaseStorage`; `drafts` accepts `body_html` per language, `expected.body_html` guards it. In queue mode all languages land in one proposal keyed by the content columns (for example `body_sv`, `body_en`).
- `h1` or `body_html` sent to an adapter without that capability is `405 not_supported` instead of being dropped.
- `withStaticPages` passes rules and sources through.
- `runContractSuite` and `verify` check rules, sources, h1 and body when `/ci/health` announces them.
- Deno vendor build: `dist/deno/mod.js` (one file, zod bundled, no imports) with a README stating version, source and sha-256. Copy it to `supabase/functions/<fn>/vendor/site-adapter/`.
- Distributed as a tarball on the GitHub release `v0.2.0` (not on npm).

## 0.1.0 — 2026-10-01

First public release.

- `createSentriskHandler()` — SentriSK site contract v1 (`/ci/health`, posts, pages, resolve, patch, drafts, publish, new-page) on Web-standard `Request`/`Response`, with a constant-time key check and Zod validation.
- `createTableStorage()` and `supabaseStorage()` — map any table with one or more languages to the contract; `queue` mode writes proposals to `sentrisk_proposals`, `direct` mode writes guarded by the values SentriSK read (`409 conflict` when stale).
- `withStaticPages()` — code-only pages (for example `/kontakt`) with form slots, for any storage.
- `<SentriskForm>` (`/react`) — form by id, or by site + slot.
- Inline form markers: `renderSentriskMarkers()`, `parseFormMarkers()`, `applyFormChange()`.
- CLI: `init`, `verify` (runs the contract suite against a live adapter, WordPress included) and `forms`.
- Templates: Supabase edge function, `sentrisk_proposals` migration, agent instructions for `CLAUDE.md`/`AGENTS.md`.
