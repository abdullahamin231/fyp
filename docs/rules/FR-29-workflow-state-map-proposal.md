# FR-29: workflow state map and default grace period (proposal)

Owner: Mishal Fatima. Status: **proposal for PM approval, no code.** Written 1 December 2026
against `main` at `9311eb2`. Delivers the FR-29 item in `TODO_FYP1` section 3 ("propose the
workflow state map and default grace period for PM approval"); building it stays FYP-2, as the
traceability matrix records. Use case: UC-05 in Chapter 4.

## 1. Why Rule 2 needs it

Rule 2's record (`packages/contracts/src/rules.ts`) fires when a pull request is merged or
closed and the ticket's canonical state is **not** in `workspace.workflowStateMap.acceptableAfterMerge`.
No workspace has a map today, so the evaluator (`workflowCase` in `pipeline.ts`) falls back to
Jira's status category: a merged change is inconsistent with every ticket outside the `done`
category. Two consequences:

- **T5 cannot pass.** A team whose tickets go *Merged -> In QA -> Done* gets a finding for
  every ticket sitting in QA longer than the grace period, which is their normal process.
- **The PM would have to write the map by hand**, which is the involvement FR-29 exists to remove.

## 2. What is proposed

The system proposes a map and a grace period from the workspace's own history; the PM
approves, edits or rejects the proposal (UC-05). Nothing is applied without that approval.

### 2.1 Canonical states

Every Jira status in the workspace is mapped to one of six canonical states:

| Canonical state | Meaning | Default when no history decides (Jira `statusCategory` + name) |
|---|---|---|
| `TODO` | not started | category `new` |
| `IN_PROGRESS` | being built | category `indeterminate`, unless the name matches below |
| `IN_REVIEW` | code under review | names containing *review*, *PR* |
| `VERIFYING` | built, being checked or released | names containing *QA*, *test*, *verify*, *staging*, *ready for release* |
| `DONE` | finished | category `done` |
| `WONT_DO` | abandoned | names containing *won't*, *cancel*, *duplicate*, *invalid* |

Proposed `acceptableAfterMerge` = { `VERIFYING`, `DONE` }. Proposed `acceptableAfterClose`
(pull request closed **without** merging) = { `TODO`, `IN_PROGRESS`, `IN_REVIEW`, `WONT_DO` }:
an abandoned change is only inconsistent with a ticket that claims the work is finished.

### 2.2 Deriving the map from history

Inputs already stored: Jira transition events (`events.state_before` -> `events.state_after`,
`occurred_at`) and pull-request merge or close times, joined through active `TRACKS` links.

1. For each status, take the default row above.
2. Override it from history where there is enough evidence: a status that tickets enter
   **after** their linked pull request merged, and leave for `DONE` without going back to
   `IN_PROGRESS`, in at least 80% of at least 5 observed cases, is proposed as `VERIFYING`.
   A status entered before merge in at least 80% of at least 5 cases is proposed as
   `IN_PROGRESS` or `IN_REVIEW`.
3. Statuses with too little history keep the default and are flagged "not observed" in the
   preview, so the PM knows which rows are guesses.

### 2.3 Default grace period

Proposed grace period = the 90th percentile of the time from merge to the ticket reaching an
acceptable state, over the last 90 days, rounded up to a whole hour and clamped to 4-72 hours.
With fewer than 20 merged links, keep the record's current 4 hours and say so. The same
calculation, measured from the ticket reaching `DONE`, gives the period for the reverse case
(ticket done, pull request still open).

## 3. Approval

The PM sees, before approving: the proposed map with each row marked *observed* or *default*,
the proposed grace period with the sample size, and a preview of the findings Rule 2 would
have raised over the last 30 days under the current and the proposed configuration. Approving
stores a new `RULE_2` version through the existing policy-versioning path (FR-19), so the
change is audited and reversible like any other rule edit. Rejecting keeps the current version.

## 4. Effect on the rules once built

- Rule 2 compares the mapped canonical state instead of the status category, which lets T5
  pass and handles the closed-without-merge case the record already lists.
- The record's `delta.completedAt unchanged_for 4h` guard reads the approved grace period.
- Nothing changes for Rule 1.

## 5. Questions for the PM and team

- [ ] Are `VERIFYING` and `DONE` the right acceptable states after merge, or should
      `IN_REVIEW` count too (teams that merge to a review branch)?
- [ ] Is the 90th percentile, clamped to 4-72 hours, the right default? A higher percentile
      means fewer and later findings.
- [ ] Should the map be per Jira project or per workspace? Per workspace is simpler; per project
      is more accurate when projects use different workflows.
- [ ] Who approves when a workspace has no PM role assigned?
