# Scenario matrix without the model, 5 December 2026

Run on a local Supabase (all 39 migrations applied) on a Windows laptop, product
code at `ec812ae`. Method and command: `apps/web/src/scenarios/README.md`.
Output: `run-output.txt`. 15 scenario tests: **12 passed, 3 failed**.

| Scenario | What ran | Result |
|---|---|---|
| T1 explicit-reference chain | Jira webhook, GitHub pull request, link, one queued job per criterion | Passed, up to the queue; the verdict step needs a model |
| T2 Rule 1 positive | Figma baseline, merge, changed frame, two sweeps | Passed: one finding |
| T3 Rule 1 negative | Same, frame unchanged | Passed: no finding |
| T4 Rule 2 positive | Merged change, ticket unfinished; inside and past the grace period | Passed |
| T5 Rule 2 negative | Post-merge state accepted in the workspace map (set directly, not through approval) | Passed: no finding |
| T6 Rule 3 | Not run: no evaluator | Not run |
| T7 duplicate and out-of-order | Every delivery twice; late older ticket; pull request before ticket | Passed |
| T7 | Late older pull-request delivery | **Failed** |
| T8 outage | Lost edit recovered once, finding raised once, second pass replays nothing | Passed |
| T8 | Failed search of the whole Jira site marks the source stale | **Failed** |
| T8 | Two edits lost in one outage are both on record | **Failed** |
| T9 role routing | Member assignee notified in the application; non-member recorded as unroutable | Passed |
| T10 fabricated citation | Not part of this run; recorded earlier with a stub model | Earlier |
| T11 incremental against full rescan | Not run: no full-rescan mode | Not run |

## The three failures

1. **A late pull-request delivery reverts a merged pull request to open.**
   `link_pull_request_event` (migration 00037) overwrites the node's status,
   version and time with whatever arrives, with no ordering check. Jira has one
   (migration 00038). Affects NFR-01 and Rule 2, which reads that status.
2. **A Jira outage that fails the whole search marks nothing stale.** Already
   stated as a limit in the report (FR-16): the failure names no project. During
   such an outage, findings are not held back.
3. **Intermediate edits are not recovered.** Jira reconciliation asks for the
   current issue, so of two edits lost in one outage only the latest state is
   recorded. The final state is correct; NFR-02 asks that all events be present.

## Limits

Vendors are stand-ins with the payload shapes the adapters read. No live
provider, hosted database or model was involved.

## After the fixes, same day

All three were fixed and the 15 scenarios re-run on a reset local database with
migration `00048` applied: **15 passed** (`run-output-after-fixes.txt`). Unit
suites: contracts 123, web 295, worker 136. The results above are the record
from before.

1. Migration `00048_pull_request_version_order.sql`: a pull-request delivery
   older than the stored state is recorded and linked but changes no state. Role
   edges and verification jobs are not updated from it either.
2. A failed Jira search marks every project the workspace has ingested from as
   stale. The next successful search clears those, and only those.
3. Jira reconciliation reads each issue's changelog and records the edits made
   since the stored version as events, without applying them to the graph. The
   scenario was changed to answer with a changelog, as the real API does when
   asked; that parameter has not been tried against live Jira.

Still open: GitHub reconciliation lists only open pull requests, so a merge or
close lost with its webhook is not recovered. Migration `00048` has not been
applied to the live project.

## GitHub merges lost with their webhook

Closed the gap listed as still open above: reconciliation now also lists pull
requests closed or merged and updated in the last seven days, and replays any
whose merge, close or reopening the graph does not hold. A sixteenth scenario
covers a lost merge; **16 of 16 passed** on a reset local database
(`run-output-after-github-fix.txt`). Unit suites: contracts 123, web 299,
worker 136. Not tried against live GitHub.

Limits: a loss older than seven days is not looked for; only the current state
is recovered, not the pushes in between; and for a recovered merge the design
version recorded as "built against" is the one held at recovery, so Rule 1 can
miss a design change made during the outage.
