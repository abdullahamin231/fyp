# Acceptance checks run on 5 December 2026

Stage 1 of the evidence plan: Chapter 4 acceptance checks that need no model,
participant or live vendor. Run on `test/acceptance-evidence`, based on
`c7891e1`, on a Windows laptop.

```sh
npm run test:contracts                  # 123 passed
npm test --workspace @unify/web         # 292 passed
npm test --workspace @unify/worker      # 135 passed
npm run typecheck --workspaces --if-present
npm run lint --workspace @unify/web
```

| Row | Test file | What it shows | What it does not show |
|---|---|---|---|
| FR-01 | `apps/web/src/acceptance/webhooks.test.ts` | One event record per signed webhook from GitHub (push), Jira and Figma; redelivery adds none; a bad signature stores nothing | In-memory database. A GitHub pull-request delivery is recorded by the linker's SQL function, covered separately in `link-pull-request.test.ts` |
| FR-03 | `apps/worker/test/acceptance-criteria.test.ts` | A verdict finding resolves to the same packet and criterion text after a newer version and a reopen; the packet cannot be updated | Rule findings record no snapshot: nothing writes `finding_evidence` |
| FR-07 | same | Three criteria give three nodes and three queued jobs; finishing one leaves two queued | Design constraints are not verification units, though the requirement text names them |
| FR-09 | `apps/worker/test/acceptance-verifier.test.ts` | Five model behaviours each log one to three passes before the verdict is published | Rule findings have no passes. A verified two-pass run has no stop reason on its last pass row; it is on the verdict and job |
| FR-15 | `apps/web/src/acceptance/webhooks.test.ts` | The same Jira webhook twice gives one event and one Rule 2 finding | In-memory database |
| FR-18 | `apps/web/src/acceptance/lifecycle.test.ts` | All 30 state and action pairs accepted or refused as written; each accepted one audited with its reason | In-memory database |
| NFR-10 | `apps/worker/test/acceptance-verifier.test.ts` | A scripted model that obeys an injected instruction gets nothing decisive past the gate in five ways | Whether the real model obeys it. A compliant answer that cites a real span would pass the gate |

One test fixture changed: the in-memory database now returns copies on reads, as
the real one does.

## Not attempted, because a test alone cannot pass them

| Row | Why |
|---|---|
| FR-11 | The check compares a labelled pull request's evidence case with the gold expectation. With the stub model that compares the stub with itself |
| FR-17 | The detail view of a verdict finding shows changed files, commit and requirement, not the pull request, ticket and design as one chain |
| FR-21 | There is no benchmark export, which the requirement names |

## Statuses

On 5 December the team decided to mark six rows `implemented`:

- FR-01, FR-15 and FR-18, on the checks above.
- FR-07, on its acceptance check; design constraints as verification units
  remain unbuilt.
- FR-09, reading "every finding" as every verification (verdict) finding; rule
  findings run no verifier passes.
- FR-14, on its controlled tests (`apps/web/src/lib/domain/notify-set.test.ts`,
  `apps/web/src/lib/integrations/pipeline-routing.test.ts`,
  `apps/web/src/lib/data/route-finding.test.ts`). Slack delivery is not built and
  no live receipt has been shown.

All except FR-07 rest on an in-memory database stand-in or scripted and stub
models.
