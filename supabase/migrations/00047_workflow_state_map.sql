-- =============================================================================
-- UNIFY — 00047: workspace workflow state map (FR-29)
--
-- Stores the PM-approved workflow state map used by Rule 2 to suppress
-- false-positive findings for acceptable post-merge ticket states (e.g.
-- "In Review" or "QA"). Proposed from observed project history and written
-- only after explicit PM approval.
-- =============================================================================

alter table public.workspaces
  add column if not exists workflow_state_map jsonb not null default '{"acceptableAfterMerge": []}'::jsonb;

comment on column public.workspaces.workflow_state_map is
  'FR-29 PM-approved workflow state map: {"acceptableAfterMerge": ["In Review", ...]}.';
