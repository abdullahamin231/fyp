# Scenario matrix re-run, 6 December 2026 (NFR-01, NFR-02, FR-02)

Local Supabase (CLI 3.5.0, all 40 migration files applied, including 00046-00048),
product code at `35f0fa5`, Windows laptop, Docker Desktop. Method:
`apps/web/src/scenarios/README.md`. Output: `run-output.txt`.

**16 scenario tests: 16 passed, 0 failed.** The 5 December run (`../2026-12-05-scenarios`)
had 3 failures; the fixes D-16 (late older pull-request delivery), D-17 (failed
search marks sources stale) and the Jira changelog recovery now pass:

- an older pull-request delivery arriving late ends in the same state;
- a failed search of the whole Jira site marks the source stale;
- two edits lost in one outage are both on record after recovery.

Not covered, so NFR-02 stays "Partly": intermediate GitHub changes (pushes between
passes), GitHub losses older than seven days, and any live vendor. Vendors are
stand-ins; the harness fails on any other outbound request. T6 and T11 are not in
this run (no Rule 3 evaluator, no full-rescan mode).

## Addendum: pushes lost between two passes (NFR-02, GitHub half)

Reconciliation now lists a pull request's commits when the graph's known head is behind the
current one, and replays each head it never saw, oldest first, through the webhook path (id
`reconcile:<repo>#<n>@<sha>`, so a real webhook for the same head is a duplicate). Capped at 20
heads per pull request per pass; if the known head is not in the commit list (a force push) only
the latest head is replayed. Scenario "pushes lost between two passes": head b known, GitHub
shows b, c, d, e; after reconciliation events for c, d and e exist, the node is at e, and a second
pass replays nothing. **25 of 25 scenarios pass** on the local Supabase (`apps/web` suite
at that point; the real-pull-request file made it 28 in later runs). Still not covered: a
loss older than the seven-day window, and any live vendor.
