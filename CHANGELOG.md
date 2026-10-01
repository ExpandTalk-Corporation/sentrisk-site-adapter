# Changelog

## 0.1.0 — 2026-10-01

First public release.

- `createSentriskHandler()` — SentriSK site contract v1 (`/ci/health`, posts, pages, resolve, patch, drafts, publish, new-page) on Web-standard `Request`/`Response`, with a constant-time key check and Zod validation.
- `createTableStorage()` and `supabaseStorage()` — map any table with one or more languages to the contract; `queue` mode writes proposals to `sentrisk_proposals`, `direct` mode writes guarded by the values SentriSK read (`409 conflict` when stale).
- `withStaticPages()` — code-only pages (for example `/kontakt`) with form slots, for any storage.
- `<SentriskForm>` (`/react`) — form by id, or by site + slot.
- Inline form markers: `renderSentriskMarkers()`, `parseFormMarkers()`, `applyFormChange()`.
- CLI: `init`, `verify` (runs the contract suite against a live adapter, WordPress included) and `forms`.
- Templates: Supabase edge function, `sentrisk_proposals` migration, agent instructions for `CLAUDE.md`/`AGENTS.md`.
