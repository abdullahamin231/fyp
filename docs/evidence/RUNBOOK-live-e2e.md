# Runbook: one live provider event to a reviewed verdict

Goal: one change, real GitHub, Jira and Figma accounts, through ingestion, the
versioned graph, a packet, the verifier and gate, and a reviewer record, all on
**one build and one run ID**. It uses the Jira issue and Figma file already
connected to the `testing` workspace. The only new thing is a small pull request.

Replace `W` below with the workspace id:
`select id from workspaces where slug = 'testing';`

Pick a run ID now and put it in every name you create: `RUN=e2e-<yyyymmdd>`.

## 0. Pre-flight (30 minutes, nothing is created)

1. **One build.** Note the SHA the deployed Vercel app is built from, and check
   that the poll loop and the worker host run the same SHA (`git rev-parse HEAD`
   on that host). Write the SHA down: it is the demo build for the report.
2. **Processes up.** On the team host: `npm run poll` (apps/web) and the worker
   (`npm run dev --workspace @unify/worker`) both running; Ollama serving
   `inkling-2-mini:26b-a5b` (`ollama list`). Keep both logs open.
3. **Connections.** In the Supabase SQL editor:

```sql
select provider, external_account_name, scopes from integration_connections where workspace_id = 'W';
select repo_full_name from analysis_targets where workspace_id = 'W';
select file_key, file_name, last_polled_at, last_poll_error from figma_watched_files where workspace_id = 'W';
select source_tool, resource_id, source_stale, last_success_at from checkpoints where workspace_id = 'W';
select id, version, active from rules order by id;
```

   You need: a `github` row (the PR leg needs it; the 27 November runs had none),
   the test repo in `analysis_targets`, the Figma file watched with a recent
   `last_polled_at` and `source_stale = false` for Jira and Figma, and RULE_1 to
   RULE_3 active. Fix anything missing before going on.
4. **GitHub webhook.** On the test repo: Settings, Webhooks, payload URL
   `https://<unify-host>/api/webhooks/github/W`, content type JSON, the workspace's
   secret, event "Pull requests". Check "Recent deliveries" shows a green ping.
5. **Jira issue.** Use `SCRUM-5` (two criteria: the Desktop 1 screen is 1418 px
   wide and 1002 px high; it displays the text "text test"; linked to Figma
   frame `10:844`). Open it in Jira and check both criteria are still in the
   description. Its graph record is in `docs/evidence/2026-11-27-jira-figma-graph/`.
6. **Test repo content.** A small repo you own (public is simplest) with one
   commit on `main`. The change under test adds a component that should satisfy
   both criteria:

```tsx
// src/Desktop1.tsx
export function Desktop1() {
  return (
    <div style={{ width: 1418, height: 1002 }}>
      <p>text test</p>
    </div>
  );
}
```

## 1. Make the change (the live event)

1. On the test repo: branch `scrum-5-desktop-1-<RUN>`, add `src/Desktop1.tsx`,
   commit with the message `SCRUM-5 render the Desktop 1 screen <RUN>`.
2. Open a pull request titled `SCRUM-5 render the Desktop 1 screen <RUN>` into
   `main`. The Jira key in the title, branch and commit is what links it.
3. Record: the PR URL, the base and head commit SHAs, and the time.

Expected within about a minute: GitHub delivers the webhook to the app, the PR is
linked to `SCRUM-5`, and one verification job is queued per criterion.

```sql
select event_id, source_tool, entity_id, version, action, received_at
  from events where workspace_id = 'W' and source_tool = 'github' order by received_at desc limit 5;
select id, external_id, status, version from nodes
  where workspace_id = 'W' and type = 'PullRequest' order by last_modified desc limit 3;
select id, criterion_node_id, base_commit, head_commit, state, last_stop_reason, last_error
  from verification_jobs where workspace_id = 'W' order by enqueued_at desc limit 5;
```

If no job appears: check GitHub "Recent deliveries" (a red delivery names the
reason), then the web app's logs, then run
`POST /api/integrations/github/reconcile?workspace=testing`.

## 2. Let the worker verify

Watch the worker log. For each job you should see claim, analyse (it clones the
repo), packet, three passes at most, gate, publish. When the jobs are
`succeeded`:

```sql
select j.id as job_id, j.state, v.id as verdict_id, v.status, v.gate_outcome, v.freshness_state,
       v.review_required, v.reason_code, v.pass_count, v.stop_reason, p.packet_hash, p.prompt_hash
  from verification_jobs j
  left join verdicts v on v.job_id = j.id
  left join context_packets p on p.id = v.packet_id
 where j.workspace_id = 'W' order by j.enqueued_at desc limit 5;
select id, state, severity, annotation, verdict_id from findings order by created_at desc limit 5;
```

Whatever the verdicts are (`SUPPORTED`, `PARTIAL`, `INSUFFICIENT_EVIDENCE`) is the
result: do not retry to get a better one. A `MODEL_UNAVAILABLE` abstention means
Ollama was not reachable from the worker: fix that and enqueue a fresh run, and
keep the first record as a finding.

## 3. The reviewer record

1. Sign in to the deployed app as a workspace member. Open Conflicts, then the
   finding for `SCRUM-5/AC-1`. Screenshot it: verdict, changed file, commit,
   criterion evidence.
2. Take one reviewer action with a reason (acknowledge, then resolve, or
   dispute). Screenshot the finding in its new state.
3. Open Activity and Audit. Screenshot the audit row.

```sql
select id, finding_id, action, reason, at from audit_log order by at desc limit 5;
```

4. Open `/graph` with `SCRUM-5` selected. Screenshot it: the ticket, its
   criteria, the PR and the Figma frame. Mask the Figma file key.

## 4. Optional second half: a live Figma change

This shows the Figma leg and Rule 1. Merge the PR first, then in Figma edit the
text in frame `10:844` (for example to "text test 2") and publish a **named
version**. Within a poll interval (60 s) the poll loop polls the file. Then:

```sql
select file_key, last_seen_version_id, last_polled_at from figma_watched_files where workspace_id = 'W';
select id, kind, state, annotation, created_at from findings where kind = 'design_version_drift' order by created_at desc limit 3;
```

The drift finding appears after Rule 1's grace period has passed; the rule
record's period is in `rules.grace_period_hours`. Say in the record if you
shortened it for the run.

## 5. Capture and commit the evidence

For each job: `npm run evidence:run --workspace @unify/worker -- --job <job_id> --out ../../docs/evidence/<date>-live-e2e/job-<n>`
(reads the job, packet, passes, verdict and finding; calls no model; writes
nothing to the database).

Put in `docs/evidence/<date>-live-e2e/`:

- `README.md`: the run ID, the build SHA (all three processes), the times, the PR
  URL, base and head commits, what you did in each step and what you saw. Say
  what was **not** shown (no second provider event, no PM screen, and so on).
- the SQL results above as CSV or JSON, with the workspace id and Figma file key
  masked;
- the screenshots from step 3 (no tokens, emails or names).

Then tell me the folder and I will cite the run ID, SHA and identifiers across the
report (Fig. 5.3 caption, Chapter 8, Appendix D, Form 10 M-01) and the traceability
notes.

## What this run does not cover

A GitHub issue-to-Jira round trip, a PM approval screen, Slack, model accuracy,
and any second operator. One run is evidence that the path works once, not how
well it works.

## Expected results

Written before the run, so the run can be compared with it. Confidence differs by
step: the plumbing is deterministic and a miss is a defect; the verdicts depend on
a model and a miss is a result.

### Deterministic (a miss here is a defect to investigate)

| Step | Expected |
|---|---|
| GitHub "Recent deliveries" | `pull_request` / `opened` delivery, HTTP 200 |
| `events` | One new `github` row for `<owner>/<repo>#<n>`, `action = opened`, `version` = the head SHA; a redelivery adds no second row |
| `nodes` | A `PullRequest` node `<owner>/<repo>#<n>`, status `open`, version = head SHA |
| Link | A `TRACKS` edge from the PR to `SCRUM-5`, `derived`, active, resolver naming the explicit Jira key (title, branch or commit message) |
| `verification_jobs` | Two jobs, one per criterion (`SCRUM-5/AC-1`, `SCRUM-5/AC-2`), `base_commit` and `head_commit` equal to the PR's base and head, state `queued`, then `running`, then `succeeded` |
| Rules at open | Rule 2 raises nothing (the PR is open and the ticket's state is not past its grace); Rule 1 raises nothing (no merge yet); Rule 3 raises nothing (no other open PR shares a file) |
| Poll loop | Keeps running; `figma_watched_files.last_polled_at` moves on each pass |
| Audit | Your reviewer action produces one `audit_log` row with your reason and the finding id |

### Model-dependent (record whatever happens)

Per criterion, the worker builds a packet from: the criterion text, the Figma
constraints for frame `10:844` (size 1418 by 1002, the text "text test"), the
changed symbol `Desktop1` and the diff hunk. No test file changes, so the
`TEST_EVIDENCE` slot should be empty.

| Criterion | Most likely verdict | Why |
|---|---|---|
| `SCRUM-5/AC-1` (1418 px by 1002 px) | `SUPPORTED`, or `PARTIAL` if the critic judges that a style prop on one component does not show the rendered screen size | The diff states `width: 1418` and `height: 1002` literally, and the design constraint states the same size |
| `SCRUM-5/AC-2` (text "text test") | `SUPPORTED`, or `PARTIAL` for the same reason | The diff contains `<p>text test</p>`; the design constraint carries the same text |

Likely shape of the verdict row, not a promise: `gate_outcome = PASSED`; one to
three passes, `stop_reason` `CRITIC_REVIEWED` or a pass-limit reason; one or more
citations resolving to the diff hunk or the design constraint; `review_required`
true while the freshness state is `UNKNOWN`; `freshness_state` `CURRENT` if the
Figma and GitHub sources were current when the packet was built, otherwise
`UNKNOWN`. A finding is created per verdict, so expect two open findings, severity
following the verdict.

What would count as a result worth reporting rather than a retry:

- `INSUFFICIENT_EVIDENCE` with a reason code: the model or the gate declined, for
  example because no test evidence was admitted. Record the reason.
- `CONTRADICTED`: unexpected for this change; read the cited span before
  anything else, since it would mean a misread of a literal value.
- Slow passes: the 28 November smoke run took about 22 s for the scope and verify
  passes and 12 s for the critic, so a job of about one to a few minutes is normal.

### Optional second half (Figma change)

| Step | Expected |
|---|---|
| Named version published | The next poll pass records a new `figma` event and moves `last_seen_version_id` |
| Rule 1 | After the merge, a changed frame text and the rule's grace period have passed, one `design_version_drift` finding on the design node, with the version the PR was built against and the new one in its annotation; a second poll adds no second finding |
| Cosmetic edit control | An edit that leaves the frame's content unchanged raises nothing |

### Not expected

No write to GitHub, Jira or Figma by UNIFY. No Slack message. No finding from
Rule 3. No second delivery to the reviewer beyond the in-application notification.
Notification recipient: the member the ticket is assigned to, or an `unroutable`
outcome if the Jira assignee is not a workspace member.

## Additional checks, with expected results

Three short checks that close the deployment and Rule 2 gaps the review names.
Do them in the same session so they carry the same run ID and build SHA.

### A. Model digest and runtime placement (on the model host)

```sh
ollama list
ollama show inkling-2-mini:26b-a5b
nvidia-smi --query-gpu=name,memory.total --format=csv
hostname
```

Record, without editing: the model's digest (the `ID` column of `ollama list` and
the digest in `ollama show`), its architecture, parameter count and quantisation,
the GPU name and memory, the host name, and how the worker reaches Ollama (same
host on `127.0.0.1:11434`, or an SSH tunnel to it; say which, with the tunnel
command if any).

**Expected:** the tag in `ollama list` is exactly `inkling-2-mini:26b-a5b`, the tag
`apps/worker/src/config.ts` pins; one A100 40 GB per `docs/model-runtime.md`; a
sha256 digest that you copy into the report and the model-runtime note. For each
verdict from the run, `verdicts.model_and_run` names the same tag, so the digest
is tied to the tag by that row. A different tag, or a GPU other than the one in
the report, is not an error but must be written into the report, which then no
longer matches `docs/model-runtime.md`.

### B. Migration readback for the live project (Supabase SQL editor)

```sql
-- 00047: the workflow state map column
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'workspaces' and column_name = 'workflow_state_map';
-- 00046: incremental analyser publishing
select prosrc like '%__analyserContentHash%' as migration_00046
  from pg_proc where proname = 'publish_analysis';
-- 00048: a late pull-request delivery no longer reverts newer state
select prosrc like '%v_stale%' as migration_00048
  from pg_proc where proname = 'link_pull_request_event';
-- if the project was migrated with the Supabase CLI
select version from supabase_migrations.schema_migrations order by version desc limit 5;
```

**Expected:** one row for `workflow_state_map`; `true` for both function checks; if
the CLI table exists, the newest version is `00048` (or later, if newer migrations
have since been applied; name them). The report records 00046 to 00048 as applied to
the live project; if they were applied outside the CLI, the table may not exist; the three
object checks are the readback in that case. A `false` means that migration is not
live and the run must not be described as built on it.

Put the output in the evidence folder with the workspace id masked.

### C. Rule 2 live (after the pull request of step 1 is merged)

1. Merge the PR. Leave `SCRUM-5` in a status outside the done category (for
   example "In Progress") and note its Jira status and time.
2. Rule 2 holds the finding for the grace period on the rule record, four hours by
   default, so either wait, or change the grace period on the Rules screen
   (this saves a new rule version) and say so in the record. The poll loop re-checks
   on each pass; the app does not need another event.
3. Query:

```sql
select id, kind, state, severity, annotation, created_at from findings
 where kind = 'workflow_state_inconsistency' order by created_at desc limit 3;
select source_tool, resource_id, source_stale from checkpoints where source_tool = 'jira';
```

**Expected:** after the grace period, exactly one `workflow_state_inconsistency`
finding on `SCRUM-5` with an annotation of the form "<repo>#<n> was merged but
SCRUM-5 is still "In Progress".", severity medium, routed to the Jira assignee (or
recorded as `unroutable` if that account is not a member); a second poll pass adds
none. If the Jira project is stale or has no checkpoint when the grace period ends,
the finding is held back and raised on the first pass after it is current, and that
is the correct outcome. Moving the ticket to Done before the grace period ends
raises nothing. If a workspace state map has been approved and lists the ticket's
status as acceptable after merge, nothing is raised either.
