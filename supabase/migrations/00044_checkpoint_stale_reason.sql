-- UNIFY — FR-16: why a source is stale, and since when.
-- No RLS change: the 00004 policies on `checkpoints` are row-level and cover
-- new columns.
alter table public.checkpoints
  add column stale_reason text,
  add column stale_since  timestamptz;
