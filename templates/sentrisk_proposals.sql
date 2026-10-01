-- SentriSK proposal queue (installed by @sentrisk/site-adapter init).
-- SentriSK writes proposals here when the adapter runs with writeMode 'queue'.
-- Nothing applies them automatically: a human reviews each one.
CREATE TABLE IF NOT EXISTS public.sentrisk_proposals (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id        TEXT NOT NULL,
  lang           TEXT NOT NULL,
  fields         JSONB NOT NULL,
  original       JSONB NOT NULL,
  enhancement_id TEXT,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'rejected')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_sentrisk_proposals_status ON public.sentrisk_proposals (status, created_at DESC);
ALTER TABLE public.sentrisk_proposals ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: only the service role (the sentrisk-ci function) can read or write.

-- Rollback:
-- DROP TABLE IF EXISTS public.sentrisk_proposals;
