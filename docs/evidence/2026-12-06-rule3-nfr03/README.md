# Rule 3 evaluator, NFR-03 and NFR-06, 6 December 2026

**Built after the evaluated build `3da387c`; uncommitted when this was written.** Local
Supabase (CLI 3.5.0, 40 migration files), `apps/web/src/scenarios/matrix.scenario.ts`.
Output: `run-output.txt`. **24 of 24 scenario tests pass** (16 earlier, 8 new);
web unit tests 310 of 310.

## Rule 3 (T6)

`apps/web/src/lib/integrations/rule3-overlap.ts`. Each pull request's changed files
(GitHub `GET /pulls/{n}/files`, first 300) are held as `PullRequest -TOUCHES_COMPONENT->`
file edges (a file is a `CodeSymbol` node with `payload.kind = "file"`). Two active
pull requests overlap when shared files / the smaller change is at least the rule
record's `overlapRatio` guard (0.5), they share no tracked ticket, and the shared
files are not vendor or generated. One finding per pair, routed through the usual
notify path. Wired into the PR delivery and the poll loop sweep.

| Scenario | Result |
|---|---|
| Two open changes, same files, no shared ticket | One finding, still one after two sweeps |
| Disjoint files | None |
| Both track the same ticket | None |
| Overlap only in lock files and `dist/` | None |
| One of the two merged | None |

## NFR-03 / T11

The incremental path finds pairs from one changed pull request outward through shared
file edges; the full rescan compares every active pull request with every other. Both
only find pairs; the finding key is the pair, so either path can run repeatedly.

- 6 pull requests, hand-shaped: agreement 100%, same findings raised by either path.
- 30 pull requests over 40 files, seeded (20261206): **30 pairs from each path, 30 in
  agreement, 100%** (threshold 99%). Line `NFR-03 benchmark` in `run-output.txt`.

Limits: both modes share the pair-judging function and differ in how candidates are
found, so this checks candidate discovery and the finding key, not the overlap
definition. Stand-in vendors, one machine, synthetic file sets, not real repositories.

## NFR-06

`apps/web/src/lib/data/intervention-metrics.ts`, `npm run metrics`. Counted from
existing rows, so nothing new to instrument: events ingested, findings, prompts
(`notifications`) by recipient role, unroutable findings, and interventions
(`audit_log`). Output per workspace: `metrics-sample.json` (a scenario database, no
human has acted, so interventions are 0). Baseline is an assumption, not a
measurement: with no system a person would look at every event, 100 per 100 events.
What is still missing is a real workload with real people acting on findings.
