-- UNIFY — FR-14: one live notification per finding, recipient and channel.
--
-- Partial on purpose: a `delivered` row no longer holds the slot, so a finding
-- that is resolved and later reopened can notify the same person again.
--
-- The index will not build while live duplicates exist. Check first; do not
-- delete rows to make it apply (see supabase/README.md).
create unique index notifications_live_identity_uidx
  on public.notifications (finding_id, recipient_id, channel)
  where delivery_status in ('pending', 'sent');
