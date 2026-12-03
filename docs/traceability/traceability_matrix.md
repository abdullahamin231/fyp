# UNIFY traceability matrix

> **Generated file — do not edit by hand.**
> Source: [`traceability_matrix.csv`](traceability_matrix.csv)  
> Generator: `python3 docs/traceability/build_matrix.py`  
> CSV SHA-256 (first 12): `4fe6bb80110b` · rows: **43** (29 FR + 14 NFR)

Regenerate and commit at every gate (proposal §18.1 delivery gates and the
evaluation tag freeze, TODO §7). See [`README.md`](README.md) for column
definitions, the worksheet §5 mapping and the discrepancy register.

## Coverage

- Requirements: **43** = 29 functional (FR-01..FR-29) + 14 non-functional (NFR-01..NFR-14); no gaps, no duplicates (asserted by `build_matrix.py`).
- Status: `designed` 9, `implemented` 3, `partially_implemented` 31
- Phase fyp1: 34 rows — designed 4, implemented 3, partially_implemented 27
- Phase fyp2: 9 rows — designed 5, partially_implemented 4
- Empty cells (`--`): design_figure 4, module 3, code_artifact 9, test_case 30, demo_step 36, evidence_link 0

## Functional requirements (FR-01..FR-29)

| ID | Requirement | Design element | Figure | Module | Code artefact | Test | Demo | Phase | Status | Evidence | Owner |
|---|---|---|---|---|---|---|---|---|---|---|---|
| FR-01 | Receive and normalise vendor events into the common envelope | Normalised event envelope (ch5 Interfaces); DFD webhook -> normalisation path | fig:dfd | apps/web/src/lib/integrations/ | apps/web/src/lib/integrations/adapters.ts; apps/web/src/app/api/webhooks/[provider]/[workspaceId]/route.ts; apps/web/src/lib/integrations/figma-poll.ts | T7, T8 | -- | fyp1 | partially_implemented | apps/web/src/lib/integrations/adapters.ts @ 96cd206 | Haaniah Ismail |
| FR-02 | Discard duplicate events and reconcile checkpoint gaps | DFD no-op duplicate path; ingestion sequence for duplicate/out-of-order delivery | fig:dfd; diagrams/05_ingestion_sequence.tex (unwired) | apps/web/src/lib/integrations/ | apps/web/src/lib/integrations/events.ts; apps/web/src/lib/integrations/github-reconcile.ts; apps/web/src/lib/integrations/jira-reconcile.ts | T7, T8 | demo-failure | fyp1 | partially_implemented | apps/web/src/lib/integrations/events.ts @ 96cd206 | Haaniah Ismail |
| FR-03 | Store each artifact version as an immutable snapshot | artifact_snapshots table; append-only/immutable rule (ch5 Data Design) | fig:erd | supabase/migrations/ | supabase/migrations/00003_schema.sql; supabase/migrations/00005_immutability.sql; apps/web/src/lib/integrations/figma-sync.ts | -- | -- | fyp1 | partially_implemented | supabase/migrations/00003_schema.sql @ 96cd206 | Haaniah Ismail |
| FR-04 | Link artifacts across tools and record resolver provenance | Typed edges carrying provenance; link eligibility (ch5 Domain Model) | fig:domain-model | apps/worker/src/linking/; supabase/migrations/00015 | apps/worker/src/linking/link-pull-request.ts; apps/web/src/lib/integrations/figma-sync.ts; apps/web/src/lib/actions/links.ts | T1 | demo-normal | fyp1 | partially_implemented | apps/worker/src/linking/link-pull-request.ts @ 96cd206 | Mishal Fatima |
| FR-05 | Prevent unconfirmed inferred links from producing decisive findings | Link eligibility gate; only deterministic or confirmed edges may fire (ch5 Domain Model) | fig:domain-model | packages/contracts/; apps/worker/src/verifier/ | packages/contracts/src/gate.ts; apps/worker/src/verifier/gateInputs.ts; apps/web/src/lib/integrations/pipeline.ts | -- | -- | fyp1 | partially_implemented | packages/contracts/src/gate.ts @ 96cd206 | Mishal Fatima |
| FR-06 | Extract base/head diff, changed symbols, neighbourhood and test evidence | CodeSymbol entity; analyser responsibilities (ch1 Project Modules) | fig:domain-model | apps/worker/src/analyser/ | apps/worker/src/analyser/analyse.ts; apps/worker/src/analyser/parse.ts; apps/worker/src/analyser/parse-python.ts | -- | demo-normal | fyp1 | partially_implemented | apps/worker/src/analyser/analyse.ts @ 96cd206 | Mishal Fatima |
| FR-07 | Treat atomic criteria and approved design constraints as the verification unit | Criterion decomposition; use case UC-01 (ch4 Detailed Use Cases) | fig:usecase | supabase/migrations/; apps/web/src/lib/integrations/ | supabase/migrations/00036_ingest_jira_issue.sql; apps/web/src/lib/integrations/criteria.ts | -- | -- | fyp1 | partially_implemented | supabase/migrations/00036_ingest_jira_issue.sql @ 96cd206 | Abdullah Amin, Mishal Fatima |
| FR-08 | Build a deterministic, size-bounded context packet with a truncation manifest | context_packets table and per-slot budgets (ch5 Data Design) | fig:erd | apps/worker/src/packet/ | apps/worker/src/packet/assemble.ts; apps/worker/src/packet/builder.ts | -- | -- | fyp1 | implemented | apps/worker/src/packet/assemble.ts @ 96cd206 | Abdullah Amin |
| FR-09 | Run the bounded verification loop with per-pass logging | Bounded verifier loop, pass 1-2-3 with stop reasons (ch5 Process/Behavior Design) | fig:verifier-loop | apps/worker/src/verifier/ | apps/worker/src/verifier/loop.ts; apps/worker/src/verifier/persist.ts | -- | -- | fyp1 | partially_implemented | apps/worker/src/verifier/loop.ts @ 96cd206 | Abdullah Amin |
| FR-10 | Validate every citation and downgrade invalid decisive verdicts | Verdict/provenance gate and hard gate 1 (ch5 Process/Behavior Design) | fig:verifier-loop | packages/contracts/; apps/worker/src/verifier/ | packages/contracts/src/gate.ts; apps/worker/src/verifier/gateInputs.ts | T10 | demo-failure | fyp1 | implemented | packages/contracts/src/gate.ts @ 96cd206 | Abdullah Amin |
| FR-11 | Produce a per-criterion evidence case | Evidence case view, UC-01 step 4 (ch4 Detailed Use Cases) | fig:usecase | apps/worker/src/verifier/; apps/web/src/components/conflict-detail/ | apps/web/src/components/conflict-detail/criterion-results.tsx; apps/web/src/app/conflicts/[id]/page.tsx | -- | demo-normal | fyp1 | partially_implemented | apps/web/src/components/conflict-detail/criterion-results.tsx @ 96cd206 | Abdullah Amin |
| FR-12 | Evaluate deterministic Rules 1-3 with rule version and grace evidence | Versioned rule records (rules table, ch4 traceability; ERD) | fig:erd | apps/web/src/lib/integrations/ | apps/web/src/lib/integrations/pipeline.ts; supabase/migrations/00009_seed_rules.sql; supabase/migrations/00047_workflow_state_map.sql | T2, T3, T4, T5, T6 | -- | fyp1 | partially_implemented | apps/web/src/lib/integrations/pipeline.ts @ a650f01 | Mishal Fatima |
| FR-13 | Re-evaluate only the rules and criteria affected by a change | Reverse-index dispatch and incremental-vs-full equivalence decision (ch5 Architecture Decisions) | fig:dfd | supabase/migrations/; apps/web/src/lib/integrations/ | supabase/migrations/00036_ingest_jira_issue.sql; apps/web/src/lib/integrations/pipeline.ts | T11 | -- | fyp1 | partially_implemented | supabase/migrations/00036_ingest_jira_issue.sql @ 96cd206 | Mishal Fatima |
| FR-14 | Route findings to the responsible role through configurable rules and channels | Role-edge resolution over OWNS, ASSIGNED_TO, WATCHES (ch5 Domain Model) | fig:domain-model | apps/web/src/lib/domain/; apps/web/src/lib/data/; supabase/migrations/00040, 00041 | apps/web/src/lib/domain/notify-set.ts; apps/web/src/lib/data/route-finding.ts; apps/web/src/lib/data/notification-delivery.ts; apps/web/src/lib/integrations/people.ts | T9 | -- | fyp1 | partially_implemented | apps/web/src/lib/domain/notify-set.ts @ 96cd206 | Abdullah Amin |
| FR-15 | Create exactly one finding per rule/criterion/evidence state | findings.idempotency_key unique constraint (ch5 Data Design) | fig:erd | supabase/migrations/; apps/web/src/lib/integrations/ | supabase/migrations/00003_schema.sql; apps/web/src/lib/integrations/pipeline.ts | T7 | demo-failure | fyp1 | partially_implemented | supabase/migrations/00003_schema.sql @ 96cd206 | Mishal Fatima |
| FR-16 | Mark artifacts SOURCE_STALE and downgrade dependent findings | Source-freshness state machine and checkpoints | diagrams/06_state_machines.tex (unwired) | apps/web/src/lib/integrations/; apps/worker/src/graph/ | apps/web/src/lib/integrations/checkpoints.ts; apps/worker/src/graph/nodes.ts; packages/contracts/src/gate.ts | T8 | -- | fyp1 | partially_implemented | apps/web/src/lib/integrations/checkpoints.ts | Haaniah Ismail |
| FR-17 | Show one unified view of a change | Reviewer surface; UC-01 select change and read evidence | fig:usecase | apps/web/ | apps/web/src/app/conflicts/[id]/page.tsx | -- | demo-normal | fyp1 | partially_implemented | apps/web/src/app/conflicts/[id]/page.tsx @ 96cd206 | Abdullah Amin |
| FR-18 | Support acknowledge, resolve, dispute, suppress and reopen with audit history | Finding lifecycle (UC-03) and audit_log | fig:usecase; diagrams/06_state_machines.tex (unwired) | apps/web/ | apps/web/src/lib/actions/findings.ts; apps/web/src/components/conflict-detail/resolution-dock.tsx; packages/contracts/src/finding.ts | -- | -- | fyp1 | partially_implemented | apps/web/src/lib/actions/findings.ts @ 96cd206 | Abdullah Amin |
| FR-19 | Allow authorised, versioned configuration editing | UC-05 approval flow; versioned rule records | fig:usecase | apps/web/ | apps/web/src/lib/actions/rules.ts; apps/web/src/lib/domain/rule-version.ts; apps/web/src/components/policies/policy-workbench.tsx | -- | -- | fyp1 | partially_implemented | apps/web/src/lib/actions/rules.ts @ 96cd206 | Mishal Fatima |
| FR-20 | Store disputed verdicts as labelled corrections respecting the data split | UC-03 dispute alternative (labelled correction); dataset split policy | fig:usecase | apps/web/src/lib/actions/ | apps/web/src/lib/actions/findings.ts | -- | -- | fyp1 | partially_implemented | apps/web/src/lib/actions/findings.ts @ 96cd206 | Abdullah Amin |
| FR-21 | Export benchmark and audit evidence without secrets | Export audit evidence (use case in fig:usecase); audit record (ch5 Data Design) | fig:usecase | apps/web/ | apps/web/src/lib/domain/audit.ts; apps/web/src/components/audit/audit-header-actions.tsx | -- | -- | fyp1 | partially_implemented | apps/web/src/lib/domain/audit.ts @ 96cd206 | Abdullah Amin, Haaniah Ismail, Mishal Fatima |
| FR-22 | Store versioned requirement entities with commit-pinned SATISFIES anchors | Requirement entity + CodeAnchor association class on SATISFIES (ch5 Domain Model) | fig:domain-model; fig:anchor | supabase/migrations/; packages/contracts/ | supabase/migrations/00036_ingest_jira_issue.sql; supabase/migrations/00003_schema.sql; packages/contracts/src/graph.ts | -- | -- | fyp2 | partially_implemented | supabase/migrations/00036_ingest_jira_issue.sql @ 96cd206 | Mishal Fatima |
| FR-23 | Re-anchor after each commit and mark failed anchors broken | Re-anchoring order: symbol name -> content hash -> diff hunk -> broken (ch5 Process/Behavior Design) | fig:anchor | graph/ | -- | -- | -- | fyp2 | designed | docs/F26 FYP1 Mid Report LaTeX/diagrams/anchor-reanchoring.tex | Mishal Fatima |
| FR-24 | Evaluate policy P4 and raise requirement-code divergence findings | Policy P4 rule record; UC-04 divergence review (ch4 Detailed Use Cases) | fig:usecase | conflicts/ | -- | -- | -- | fyp2 | designed | docs/F26 FYP1 Mid Report LaTeX/chapters/chapter4_requirements.tex | Mishal Fatima |
| FR-25 | Build a symbol card for every indexed function or class | CodeSymbol / symbol card (ch4 traceability; proposal §26.1) | fig:domain-model | apps/worker/src/analyser/ | apps/worker/src/analyser/payloads.ts | -- | -- | fyp1 | partially_implemented | apps/worker/src/analyser/payloads.ts @ 96cd206 | Mishal Fatima |
| FR-26 | Raise a finding when a comment contradicts the code | Comment-code consistency check rendered by templates (proposal §26.1; TODO §1.6) | -- | analyser/ (planned) | -- | -- | -- | fyp2 | designed | docs/F26 FYP1 Mid Report LaTeX/chapters/chapter4_requirements.tex | Mishal Fatima |
| FR-27 | Score repository documentation quality at connection time | UC-06 connect repository and view eligibility score (ch4 Detailed Use Cases) | fig:usecase | analyser/ (planned) | -- | -- | -- | fyp2 | designed | docs/F26 FYP1 Mid Report LaTeX/chapters/chapter4_requirements.tex | Mishal Fatima |
| FR-28 | Auto-confirm, route or hold links by confidence band | Confirmation loop; UC-02 two-threshold link policy (ch4 User Interactions) | fig:usecase | resolution/ | packages/contracts/src/gate.ts; apps/worker/src/graph/nodes.ts | -- | -- | fyp1 | partially_implemented | packages/contracts/src/gate.ts @ 96cd206 | Mishal Fatima |
| FR-29 | Propose the workflow state map and default grace period for PM approval | Configuration loop; UC-05 approve a pre-filled workflow configuration | fig:usecase | apps/web/src/lib/domain/; apps/web/src/lib/actions/; supabase/migrations/ | apps/web/src/lib/domain/workflow-config.ts; apps/web/src/lib/actions/workflow-config.ts; supabase/migrations/00047_workflow_state_map.sql | T5 | -- | fyp2 | partially_implemented | apps/web/src/lib/domain/workflow-config.ts @ a650f01 | Mishal Fatima |

## Non-functional requirements (NFR-01..NFR-14)

| ID | Requirement | Design element | Figure | Module | Code artefact | Test | Demo | Phase | Status | Evidence | Owner |
|---|---|---|---|---|---|---|---|---|---|---|---|
| NFR-01 | Idempotency and convergence | Reliability state machine; unique constraints on event id and finding key (ch5 Data Design) | fig:erd | apps/web/src/lib/integrations/; supabase/migrations/ | apps/web/src/lib/integrations/events.ts; supabase/migrations/00038_jira_version_order.sql; packages/contracts/src/ingestion.ts | T7 | -- | fyp1 | partially_implemented | apps/web/src/lib/integrations/events.ts @ 96cd206 | Haaniah Ismail |
| NFR-02 | Outage tolerance | Queue plus checkpoint reconciliation (ch5 Interfaces and Dependencies) | diagrams/05_ingestion_sequence.tex (unwired) | apps/web/src/lib/integrations/ | apps/web/src/lib/integrations/github-reconcile.ts; apps/web/src/lib/integrations/jira-reconcile.ts; apps/web/src/lib/integrations/figma-poll.ts | T8 | -- | fyp1 | partially_implemented | apps/web/src/lib/integrations/github-reconcile.ts @ 96cd206 | Haaniah Ismail |
| NFR-03 | Incremental correctness (>=99% agreement with full rescan) | Incremental-vs-full equivalence as a reported metric (ch5 Architecture Decisions) | -- | conflicts/ | -- | T11 | -- | fyp1 | designed | docs/F26 FYP1 Mid Report LaTeX/chapters/chapter5_design.tex | Mishal Fatima |
| NFR-04 | Graceful degradation with the model server down | Autonomy-ladder fallbacks; model-server failure behaviour (ch5 Architectural Components) | fig:autonomy-ladder | apps/worker/ | apps/worker/src/verifier/loop.ts; apps/worker/src/model/ollama.ts | -- | -- | fyp1 | implemented | apps/worker/src/verifier/loop.ts @ 96cd206; docs/evidence/2026-12-01-verifier-degraded | Abdullah Amin |
| NFR-05 | PM completes the acceptance task without developer help | UC-05 configuration approval; reviewer surface | fig:usecase | ui/ | -- | -- | -- | fyp1 | designed | docs/F26 FYP1 Mid Report LaTeX/chapters/chapter4_requirements.tex | Abdullah Amin |
| NFR-06 | PM-directed prompts and human interventions reported separately | Three-loop metrics: interventions per 100 events, prompts per finding (TODO §1.1) | -- | -- | -- | -- | -- | fyp1 | designed | docs/F26 FYP1 Mid Report LaTeX/chapters/chapter4_requirements.tex | Abdullah Amin, Mishal Fatima |
| NFR-07 | p95 pull-request analysis under 60 seconds (provisional) | Single-host performance budget (ch5 Architectural Components) | -- | -- | -- | -- | -- | fyp2 | designed | docs/F26 FYP1 Mid Report LaTeX/chapters/chapter4_requirements.tex | Abdullah Amin |
| NFR-08 | Single-host Docker Compose deployment including the model server | Deployment footprint (proposal §14) | diagrams/11_deployment.tex (unwired) | -- | -- | -- | -- | fyp1 | designed | docs/F26 FYP1 Mid Report LaTeX/diagrams/11_deployment.tex | Haaniah Ismail |
| NFR-09 | Read-only least-privilege scopes with tokens encrypted at rest | Inbound interface: read-only, least privilege, credentials held by one service (ch5 Interfaces) | fig:components | apps/web/src/lib/integrations/ | apps/web/src/app/api/integrations/[provider]/authorize/route.ts; apps/web/src/lib/integrations/tokens.ts; packages/contracts/src/secret-box.ts | -- | -- | fyp1 | partially_implemented | apps/web/src/app/api/integrations/[provider]/authorize/route.ts @ 96cd206 | Haaniah Ismail |
| NFR-10 | Artifact text treated as untrusted input, output schema enforced | Verdict schema validation at the gate (ch5 Process/Behavior Design) | fig:verifier-loop | packages/contracts/; apps/worker/src/verifier/ | packages/contracts/src/gate.ts; apps/worker/src/verifier/schemas.ts | -- | -- | fyp1 | partially_implemented | packages/contracts/src/gate.ts @ 96cd206 | Abdullah Amin |
| NFR-11 | No repository, ticket or design content leaves the deployment | Trust boundary around the deployment (ch5 System Architecture) | fig:layered-arch | apps/worker/src/model/ | apps/worker/src/model/ollama.ts; apps/web/src/app/api/chat/route.ts | -- | -- | fyp1 | partially_implemented | apps/worker/src/model/ollama.ts @ 96cd206 | Abdullah Amin |
| NFR-12 | 100% provenance on decisive verdicts, <=2% unsupported assertions | Verdict/provenance gate; hard gate 1 (ch5 Process/Behavior Design) | fig:verifier-loop | packages/contracts/ | packages/contracts/src/gate.ts | -- | -- | fyp2 | partially_implemented | packages/contracts/src/gate.ts @ 96cd206 | Abdullah Amin |
| NFR-13 | At least 80% correct abstention on labelled ambiguous cases | INSUFFICIENT_EVIDENCE as a first-class verdict (ch5 Design Evolution) | fig:verifier-loop | packages/contracts/; apps/worker/src/verifier/ | packages/contracts/src/gate.ts; apps/worker/src/verifier/loop.ts | -- | -- | fyp2 | partially_implemented | packages/contracts/src/gate.ts @ 96cd206 | Abdullah Amin |
| NFR-14 | Same packet, pinned model and settings give the same verdict class | Packet manifest plus pinned model settings (ch5 Data Design) | fig:erd | apps/worker/; packages/contracts/ | apps/worker/src/packet/hash.ts; packages/contracts/src/gate.ts; apps/worker/src/model/ollama.ts | -- | -- | fyp1 | partially_implemented | apps/worker/src/packet/hash.ts @ 96cd206 | Abdullah Amin |

## Proposal reference

| ID | Proposal source | Type |
|---|---|---|
| FR-01 | proposal §15.1 FR-01 | functional |
| FR-02 | proposal §15.1 FR-02 | functional |
| FR-03 | proposal §15.1 FR-03 | functional |
| FR-04 | proposal §15.1 FR-04 | functional |
| FR-05 | proposal §15.1 FR-05 | functional |
| FR-06 | proposal §15.1 FR-06 | functional |
| FR-07 | proposal §15.1 FR-07 | functional |
| FR-08 | proposal §15.1 FR-08 | functional |
| FR-09 | proposal §15.1 FR-09 | functional |
| FR-10 | proposal §15.1 FR-10 | functional |
| FR-11 | proposal §15.1 FR-11 | functional |
| FR-12 | proposal §15.1 FR-12 | functional |
| FR-13 | proposal §15.1 FR-13 | functional |
| FR-14 | proposal §15.1 FR-14 | functional |
| FR-15 | proposal §15.1 FR-15 | functional |
| FR-16 | proposal §15.1 FR-16 | functional |
| FR-17 | proposal §15.1 FR-17 | functional |
| FR-18 | proposal §15.1 FR-18 | functional |
| FR-19 | proposal §15.1 FR-19 | functional |
| FR-20 | proposal §15.1 FR-20 | functional |
| FR-21 | proposal §15.1 FR-21 | functional |
| FR-22 | proposal §22.1 | functional |
| FR-23 | proposal §22.2 | functional |
| FR-24 | proposal §22.3 | functional |
| FR-25 | proposal §26.1 | functional |
| FR-26 | proposal §26.1 | functional |
| FR-27 | proposal §26.2 | functional |
| FR-28 | proposal §23.1 | functional |
| FR-29 | proposal §23.1 | functional |
| NFR-01 | proposal §15.2 Idempotency / convergence (unnumbered in proposal) | non_functional |
| NFR-02 | proposal §15.2 Reliability / availability (unnumbered in proposal) | non_functional |
| NFR-03 | proposal §15.2 Incremental correctness (unnumbered in proposal) | non_functional |
| NFR-04 | proposal §14; §24.2 (no matching §15.2 row) | non_functional |
| NFR-05 | proposal §15.2 Usability (unnumbered in proposal) | non_functional |
| NFR-06 | proposal §23.2 New measurable targets | non_functional |
| NFR-07 | proposal §15.2 Performance / latency (unnumbered in proposal) | non_functional |
| NFR-08 | proposal §15.2 Deployment / resource (unnumbered in proposal) | non_functional |
| NFR-09 | proposal §15.2 Security (unnumbered in proposal) | non_functional |
| NFR-10 | proposal §15.2 Security (unnumbered in proposal) | non_functional |
| NFR-11 | proposal §15.2 Privacy / locality (unnumbered in proposal) | non_functional |
| NFR-12 | proposal §15.2 Grounding (unnumbered in proposal) | non_functional |
| NFR-13 | proposal §15.2 Abstention quality (unnumbered in proposal) | non_functional |
| NFR-14 | proposal §15.2 Model reproducibility (unnumbered in proposal) | non_functional |

## Worksheet §5 view

The six columns of `FYP1 Mid Pre-Evaluation Student Worksheet.docx` §5
("Requirement traceability"), rendered from the same rows:

| Requirement (ID) | Design element (diagram/component) | Implementation (path/function/module) | Test or validation (test/result) | Demo step | Owner |
|---|---|---|---|---|---|
| FR-01 | Normalised event envelope (ch5 Interfaces); DFD webhook -> normalisation path · fig:dfd | apps/web/src/lib/integrations/ · apps/web/src/lib/integrations/adapters.ts; apps/web/src/app/api/webhooks/[provider]/[workspaceId]/route.ts; apps/web/src/lib/integrations/figma-poll.ts | T7, T8 · partially_implemented | -- | Haaniah Ismail |
| FR-02 | DFD no-op duplicate path; ingestion sequence for duplicate/out-of-order delivery · fig:dfd; diagrams/05_ingestion_sequence.tex (unwired) | apps/web/src/lib/integrations/ · apps/web/src/lib/integrations/events.ts; apps/web/src/lib/integrations/github-reconcile.ts; apps/web/src/lib/integrations/jira-reconcile.ts | T7, T8 · partially_implemented | demo-failure | Haaniah Ismail |
| FR-03 | artifact_snapshots table; append-only/immutable rule (ch5 Data Design) · fig:erd | supabase/migrations/ · supabase/migrations/00003_schema.sql; supabase/migrations/00005_immutability.sql; apps/web/src/lib/integrations/figma-sync.ts | partially_implemented | -- | Haaniah Ismail |
| FR-04 | Typed edges carrying provenance; link eligibility (ch5 Domain Model) · fig:domain-model | apps/worker/src/linking/; supabase/migrations/00015 · apps/worker/src/linking/link-pull-request.ts; apps/web/src/lib/integrations/figma-sync.ts; apps/web/src/lib/actions/links.ts | T1 · partially_implemented | demo-normal | Mishal Fatima |
| FR-05 | Link eligibility gate; only deterministic or confirmed edges may fire (ch5 Domain Model) · fig:domain-model | packages/contracts/; apps/worker/src/verifier/ · packages/contracts/src/gate.ts; apps/worker/src/verifier/gateInputs.ts; apps/web/src/lib/integrations/pipeline.ts | partially_implemented | -- | Mishal Fatima |
| FR-06 | CodeSymbol entity; analyser responsibilities (ch1 Project Modules) · fig:domain-model | apps/worker/src/analyser/ · apps/worker/src/analyser/analyse.ts; apps/worker/src/analyser/parse.ts; apps/worker/src/analyser/parse-python.ts | partially_implemented | demo-normal | Mishal Fatima |
| FR-07 | Criterion decomposition; use case UC-01 (ch4 Detailed Use Cases) · fig:usecase | supabase/migrations/; apps/web/src/lib/integrations/ · supabase/migrations/00036_ingest_jira_issue.sql; apps/web/src/lib/integrations/criteria.ts | partially_implemented | -- | Abdullah Amin, Mishal Fatima |
| FR-08 | context_packets table and per-slot budgets (ch5 Data Design) · fig:erd | apps/worker/src/packet/ · apps/worker/src/packet/assemble.ts; apps/worker/src/packet/builder.ts | implemented | -- | Abdullah Amin |
| FR-09 | Bounded verifier loop, pass 1-2-3 with stop reasons (ch5 Process/Behavior Design) · fig:verifier-loop | apps/worker/src/verifier/ · apps/worker/src/verifier/loop.ts; apps/worker/src/verifier/persist.ts | partially_implemented | -- | Abdullah Amin |
| FR-10 | Verdict/provenance gate and hard gate 1 (ch5 Process/Behavior Design) · fig:verifier-loop | packages/contracts/; apps/worker/src/verifier/ · packages/contracts/src/gate.ts; apps/worker/src/verifier/gateInputs.ts | T10 · implemented | demo-failure | Abdullah Amin |
| FR-11 | Evidence case view, UC-01 step 4 (ch4 Detailed Use Cases) · fig:usecase | apps/worker/src/verifier/; apps/web/src/components/conflict-detail/ · apps/web/src/components/conflict-detail/criterion-results.tsx; apps/web/src/app/conflicts/[id]/page.tsx | partially_implemented | demo-normal | Abdullah Amin |
| FR-12 | Versioned rule records (rules table, ch4 traceability; ERD) · fig:erd | apps/web/src/lib/integrations/ · apps/web/src/lib/integrations/pipeline.ts; supabase/migrations/00009_seed_rules.sql; supabase/migrations/00047_workflow_state_map.sql | T2, T3, T4, T5, T6 · partially_implemented | -- | Mishal Fatima |
| FR-13 | Reverse-index dispatch and incremental-vs-full equivalence decision (ch5 Architecture Decisions) · fig:dfd | supabase/migrations/; apps/web/src/lib/integrations/ · supabase/migrations/00036_ingest_jira_issue.sql; apps/web/src/lib/integrations/pipeline.ts | T11 · partially_implemented | -- | Mishal Fatima |
| FR-14 | Role-edge resolution over OWNS, ASSIGNED_TO, WATCHES (ch5 Domain Model) · fig:domain-model | apps/web/src/lib/domain/; apps/web/src/lib/data/; supabase/migrations/00040, 00041 · apps/web/src/lib/domain/notify-set.ts; apps/web/src/lib/data/route-finding.ts; apps/web/src/lib/data/notification-delivery.ts; apps/web/src/lib/integrations/people.ts | T9 · partially_implemented | -- | Abdullah Amin |
| FR-15 | findings.idempotency_key unique constraint (ch5 Data Design) · fig:erd | supabase/migrations/; apps/web/src/lib/integrations/ · supabase/migrations/00003_schema.sql; apps/web/src/lib/integrations/pipeline.ts | T7 · partially_implemented | demo-failure | Mishal Fatima |
| FR-16 | Source-freshness state machine and checkpoints · diagrams/06_state_machines.tex (unwired) | apps/web/src/lib/integrations/; apps/worker/src/graph/ · apps/web/src/lib/integrations/checkpoints.ts; apps/worker/src/graph/nodes.ts; packages/contracts/src/gate.ts | T8 · partially_implemented | -- | Haaniah Ismail |
| FR-17 | Reviewer surface; UC-01 select change and read evidence · fig:usecase | apps/web/ · apps/web/src/app/conflicts/[id]/page.tsx | partially_implemented | demo-normal | Abdullah Amin |
| FR-18 | Finding lifecycle (UC-03) and audit_log · fig:usecase; diagrams/06_state_machines.tex (unwired) | apps/web/ · apps/web/src/lib/actions/findings.ts; apps/web/src/components/conflict-detail/resolution-dock.tsx; packages/contracts/src/finding.ts | partially_implemented | -- | Abdullah Amin |
| FR-19 | UC-05 approval flow; versioned rule records · fig:usecase | apps/web/ · apps/web/src/lib/actions/rules.ts; apps/web/src/lib/domain/rule-version.ts; apps/web/src/components/policies/policy-workbench.tsx | partially_implemented | -- | Mishal Fatima |
| FR-20 | UC-03 dispute alternative (labelled correction); dataset split policy · fig:usecase | apps/web/src/lib/actions/ · apps/web/src/lib/actions/findings.ts | partially_implemented | -- | Abdullah Amin |
| FR-21 | Export audit evidence (use case in fig:usecase); audit record (ch5 Data Design) · fig:usecase | apps/web/ · apps/web/src/lib/domain/audit.ts; apps/web/src/components/audit/audit-header-actions.tsx | partially_implemented | -- | Abdullah Amin, Haaniah Ismail, Mishal Fatima |
| FR-22 | Requirement entity + CodeAnchor association class on SATISFIES (ch5 Domain Model) · fig:domain-model; fig:anchor | supabase/migrations/; packages/contracts/ · supabase/migrations/00036_ingest_jira_issue.sql; supabase/migrations/00003_schema.sql; packages/contracts/src/graph.ts | partially_implemented | -- | Mishal Fatima |
| FR-23 | Re-anchoring order: symbol name -> content hash -> diff hunk -> broken (ch5 Process/Behavior Design) · fig:anchor | graph/ | designed | -- | Mishal Fatima |
| FR-24 | Policy P4 rule record; UC-04 divergence review (ch4 Detailed Use Cases) · fig:usecase | conflicts/ | designed | -- | Mishal Fatima |
| FR-25 | CodeSymbol / symbol card (ch4 traceability; proposal §26.1) · fig:domain-model | apps/worker/src/analyser/ · apps/worker/src/analyser/payloads.ts | partially_implemented | -- | Mishal Fatima |
| FR-26 | Comment-code consistency check rendered by templates (proposal §26.1; TODO §1.6) | analyser/ (planned) | designed | -- | Mishal Fatima |
| FR-27 | UC-06 connect repository and view eligibility score (ch4 Detailed Use Cases) · fig:usecase | analyser/ (planned) | designed | -- | Mishal Fatima |
| FR-28 | Confirmation loop; UC-02 two-threshold link policy (ch4 User Interactions) · fig:usecase | resolution/ · packages/contracts/src/gate.ts; apps/worker/src/graph/nodes.ts | partially_implemented | -- | Mishal Fatima |
| FR-29 | Configuration loop; UC-05 approve a pre-filled workflow configuration · fig:usecase | apps/web/src/lib/domain/; apps/web/src/lib/actions/; supabase/migrations/ · apps/web/src/lib/domain/workflow-config.ts; apps/web/src/lib/actions/workflow-config.ts; supabase/migrations/00047_workflow_state_map.sql | T5 · partially_implemented | -- | Mishal Fatima |
| NFR-01 | Reliability state machine; unique constraints on event id and finding key (ch5 Data Design) · fig:erd | apps/web/src/lib/integrations/; supabase/migrations/ · apps/web/src/lib/integrations/events.ts; supabase/migrations/00038_jira_version_order.sql; packages/contracts/src/ingestion.ts | T7 · partially_implemented | -- | Haaniah Ismail |
| NFR-02 | Queue plus checkpoint reconciliation (ch5 Interfaces and Dependencies) · diagrams/05_ingestion_sequence.tex (unwired) | apps/web/src/lib/integrations/ · apps/web/src/lib/integrations/github-reconcile.ts; apps/web/src/lib/integrations/jira-reconcile.ts; apps/web/src/lib/integrations/figma-poll.ts | T8 · partially_implemented | -- | Haaniah Ismail |
| NFR-03 | Incremental-vs-full equivalence as a reported metric (ch5 Architecture Decisions) | conflicts/ | T11 · designed | -- | Mishal Fatima |
| NFR-04 | Autonomy-ladder fallbacks; model-server failure behaviour (ch5 Architectural Components) · fig:autonomy-ladder | apps/worker/ · apps/worker/src/verifier/loop.ts; apps/worker/src/model/ollama.ts | implemented | -- | Abdullah Amin |
| NFR-05 | UC-05 configuration approval; reviewer surface · fig:usecase | ui/ | designed | -- | Abdullah Amin |
| NFR-06 | Three-loop metrics: interventions per 100 events, prompts per finding (TODO §1.1) | -- | designed | -- | Abdullah Amin, Mishal Fatima |
| NFR-07 | Single-host performance budget (ch5 Architectural Components) | -- | designed | -- | Abdullah Amin |
| NFR-08 | Deployment footprint (proposal §14) · diagrams/11_deployment.tex (unwired) | -- | designed | -- | Haaniah Ismail |
| NFR-09 | Inbound interface: read-only, least privilege, credentials held by one service (ch5 Interfaces) · fig:components | apps/web/src/lib/integrations/ · apps/web/src/app/api/integrations/[provider]/authorize/route.ts; apps/web/src/lib/integrations/tokens.ts; packages/contracts/src/secret-box.ts | partially_implemented | -- | Haaniah Ismail |
| NFR-10 | Verdict schema validation at the gate (ch5 Process/Behavior Design) · fig:verifier-loop | packages/contracts/; apps/worker/src/verifier/ · packages/contracts/src/gate.ts; apps/worker/src/verifier/schemas.ts | partially_implemented | -- | Abdullah Amin |
| NFR-11 | Trust boundary around the deployment (ch5 System Architecture) · fig:layered-arch | apps/worker/src/model/ · apps/worker/src/model/ollama.ts; apps/web/src/app/api/chat/route.ts | partially_implemented | -- | Abdullah Amin |
| NFR-12 | Verdict/provenance gate; hard gate 1 (ch5 Process/Behavior Design) · fig:verifier-loop | packages/contracts/ · packages/contracts/src/gate.ts | partially_implemented | -- | Abdullah Amin |
| NFR-13 | INSUFFICIENT_EVIDENCE as a first-class verdict (ch5 Design Evolution) · fig:verifier-loop | packages/contracts/; apps/worker/src/verifier/ · packages/contracts/src/gate.ts; apps/worker/src/verifier/loop.ts | partially_implemented | -- | Abdullah Amin |
| NFR-14 | Packet manifest plus pinned model settings (ch5 Data Design) · fig:erd | apps/worker/; packages/contracts/ · apps/worker/src/packet/hash.ts; packages/contracts/src/gate.ts; apps/worker/src/model/ollama.ts | partially_implemented | -- | Abdullah Amin |

## Notes and gaps

- **FR-01** — GitHub, Jira and Figma adapters, a webhook route and polling or reconciliation normalise into one envelope (apps/web/src/lib/integrations/adapters.test.ts, apps/web/src/lib/integrations/events.test.ts). Missing for acceptance: no test sends a webhook from each source and checks one event record each.
- **FR-02** — Delivery deduplication and reconciliation exist (apps/web/src/lib/integrations/events.test.ts, apps/web/src/lib/integrations/jira-reconcile.test.ts, apps/worker/test/link-pull-request.test.ts). Missing for acceptance: no simulated-outage test ends in one checked final state across the real ingestion path.
- **FR-03** — artifact_snapshots is append-only and written by Jira ingestion and the Figma sync (apps/worker/test/jira-ingest.test.ts). Missing for acceptance: no test reopens a finding after a newer version and resolves the version it cited.
- **FR-04** — Explicit Jira keys create TRACKS edges, Figma URLs create CONSTRAINS edges and manual links are persisted with resolver provenance (apps/worker/test/link-pull-request.test.ts, apps/web/src/lib/actions/links.test.ts). Missing for acceptance: precision on a labelled oracle sample is not measured.
- **FR-05** — The verdict gate downgrades ineligible and below-band links (packages/contracts/test/gate.test.ts, apps/worker/test/e2e-gate.test.ts). The Rule 2 evaluator filters on link_state only and does not apply the eligibility check; the Rule 1 evaluator also requires observed or derived provenance on its link (apps/web/src/lib/integrations/rule1-design-drift.test.ts). The acceptance check is not shown for Rule 2 findings. Re-derived T-mapping (D3): T1 tests explicit-reference resolution, not unconfirmed inferred links.
- **FR-06** — Diff, changed symbols, bounded callers and test evidence for TypeScript/JavaScript and Python (apps/worker/test/analyser.test.ts, apps/worker/test/analyser-extras.test.ts). Missing for acceptance: the pilot comparison (apps/worker/src/scripts/evaluate-analyser.ts) was not re-run for this restatement, and ch6 records one known miss.
- **FR-07** — Each acceptance criterion becomes its own Criterion node and verification job (apps/worker/test/jira-ingest.test.ts). The tests use two criteria; no test shows the three-criteria check, and design constraints are not verification units. Re-derived T-mapping (D3): T10 exercises FR-10 citation downgrading, not criterion decomposition.
- **FR-08** — Acceptance check passes in apps/worker/test/assemble.test.ts: identical inputs give a byte-identical packet, and omitted items are listed with a reason (npm test in apps/worker, 30 November 2026). Re-derived T-mapping (D3): T10 exercises FR-10 citation downgrading, not packet determinism.
- **FR-09** — Bounded three-pass loop with persisted pass logs (apps/worker/test/loop.test.ts, apps/worker/test/runner.test.ts). Missing for acceptance: no test establishes that every finding has pass logs; rule-origin findings have none. Re-derived T-mapping (D3): T10 exercises FR-10 citation downgrading, not pass logging.
- **FR-10** — Acceptance check passes in apps/worker/test/e2e-gate.test.ts (T10: fabricated citations never land decisive) and packages/contracts/test/gate.test.ts, with a stub model (npm test and npm run test:contracts, 30 November 2026).
- **FR-11** — The worker stores verdict, citations, reason and missing evidence, and the conflict view renders the stored rows. Missing for acceptance: no comparison of an evidence case with the gold expectation for a labelled PR. Re-derived T-mapping (D3): T10 exercises FR-10 citation downgrading, not evidence-case comparison.
- **FR-12** — Rules 1 and 2 have evaluators that honour their records' grace periods, re-checked by the poll loop, and Rule 2 honours the workspace workflow_state_map so mapped acceptable post-merge states do not fire (apps/web/src/lib/integrations/rule1-design-drift.test.ts, apps/web/src/lib/integrations/rule2-grace.test.ts T4/T5, apps/web/src/lib/integrations/pipeline-routing.test.ts; web suite 254 passed). Missing for acceptance: Rule 3 has no evaluator; Rule 1 checks the design content hash in place of the record's changeKind guard; Rule 2 findings do not record when the grace period began; no scenario has run against live sources.
- **FR-13** — Only new or changed criteria are re-queued, Rule 2 runs on the links of the changed node and Rule 1 on the designs of a new Figma version (apps/worker/test/jira-ingest.test.ts, apps/web/src/lib/integrations/rule1-design-drift.test.ts). Missing for acceptance: no full rescan exists to compare against.
- **FR-14** — Notify-set resolution, recorded unroutable outcomes and in-app delivery (apps/web/src/lib/domain/notify-set.test.ts, apps/web/src/lib/integrations/pipeline-routing.test.ts, apps/web/src/lib/data/route-finding.test.ts). Rule 1 and Rule 2 findings are routed; there is no Slack adapter. Whether the controlled-test acceptance check, which passes against an in-memory client, is enough to mark this implemented is left to the team.
- **FR-15** — findings.idempotency_key is unique, Rules 1 and 2 treat a collision as already raised, and publication retries return the same finding (apps/worker/test/jira-ingest.test.ts). Missing for acceptance: no test replays a triggering event and asserts a single finding.
- **FR-16** — A failed poll or reconcile marks its source stale and the gate downgrades verdicts computed while it is stale (apps/web/src/lib/integrations/figma-poll.test.ts, apps/web/src/lib/integrations/github-reconcile.test.ts, apps/web/src/lib/integrations/jira-reconcile.test.ts, apps/worker/test/e2e-gate.test.ts). Missing: existing findings are not downgraded, Rule 1 and Rule 2 hold a due finding back while its source is not current (Rule 1 a design whose Figma file is not current, Rule 2 a ticket whose Jira project is not current), and no single simulated-outage scenario (T8) runs end to end.
- **FR-17** — The change view reads stored findings, verdicts and evidence from Supabase. Missing for acceptance: no test loads it and checks a known linked chain.
- **FR-18** — The five actions are persisted with transition validation, a required reason and an audit row; transitions are tested in packages/contracts/test/finding.test.ts. Missing for acceptance: no test of the action shows each accepted transition in the audit log.
- **FR-19** — Saving a rule inserts a new version (apps/web/src/lib/domain/rule-version.test.ts). Missing for acceptance: no preview of the change's effect.
- **FR-20** — A dispute is stored with its reason and the disputed verdict id. Missing for acceptance: no labelled correction and no exclusion from the test split. Phase fyp1: the acceptance check is that a correction is stored and excluded from the test split; training an adapter on corrections is Iteration 4 work outside this row.
- **FR-21** — Audit export to CSV and JSONL (apps/web/src/lib/domain/audit.test.ts). Missing for acceptance: no benchmark export and no check that exports exclude tokens or private raw content.
- **FR-22** — Requirement nodes are upserted for nfr-labelled issues (apps/worker/test/jira-ingest.test.ts) and the anchor table and contract exist (packages/contracts/test/graph.test.ts). Nothing creates a SATISFIES edge or an anchor.
- **FR-23** — Only the anchor table and contract exist (counted under FR-22); no re-anchoring pass. The anchor figure's illustrative label was updated to EX-01 so it no longer collides with FR-07 (D8 closed).
- **FR-24** — Policy P4 has no rule record or evaluator.
- **FR-25** — symbolCard builds a card for each changed symbol (apps/worker/test/analyser-packet.test.ts). Missing for acceptance: whole-repository indexing, so not every indexed symbol has a card.
- **FR-26** — No comment-code consistency check exists.
- **FR-27** — No documentation-quality score or admission warning exists.
- **FR-28** — The gate reads the workspace's two-threshold band and holds verdicts resting on below-band links (apps/worker/test/e2e-gate.test.ts). Auto-confirmation above the band and routing to the code owner are not implemented.
- **FR-29** — proposeWorkflowConfig derives acceptableAfterMerge states and a p75 merge-to-done default grace period from linked PR-ticket history without mutating the database, and approveWorkflowConfigAction stores the map and next RULE_2 version only after PM approval (apps/web/src/lib/domain/workflow-config.test.ts). Missing for acceptance: no UI surface on /policies triggers the proposal/approval flow.
- **NFR-01** — Duplicate deliveries and stale Jira versions are rejected (apps/worker/test/jira-ingest.test.ts, apps/worker/test/link-pull-request.test.ts). Out-of-order convergence across the whole event-to-finding path (T7) is not tested.
- **NFR-02** — Reconciliation and polling replay missed changes (apps/web/src/lib/integrations/github-reconcile.test.ts, apps/web/src/lib/integrations/jira-reconcile.test.ts; docs/evidence/2026-11-27-jira-reconcile-replay/). No fault-injection run shows zero lost events.
- **NFR-03** — No full-rescan mode exists, so incremental agreement cannot be measured. NFR numbering is ch4's.
- **NFR-04** — An unreachable model yields MODEL_UNAVAILABLE and an abstention (apps/worker/test/loop.test.ts, apps/worker/test/e2e-gate.test.ts). Demonstrated end to end on 2026-12-01 on a host with no model server: the deployed worker ran the job, recorded one pass with MODEL_UNAVAILABLE, and stored INSUFFICIENT_EVIDENCE with no citations; the packet hash was identical to the real-model run on the same inputs, 120/120 worker tests and the web app still ran. Evidence: docs/evidence/2026-12-01-verifier-degraded. Remaining for FYP-2: the benchmark pass that reports which numbers drop.
- **NFR-05** — No participant session has been run. The reviewer interface exists, but this requirement is a user outcome that the repository cannot show.
- **NFR-06** — Prompts and interventions are not instrumented.
- **NFR-07** — apps/worker/src/scripts/evaluate-analyser.ts prints analyser time per pilot case; model inference time and p95 are not measured on the declared hardware. Phase fyp2: the target is provisional and Chapter 10's Iteration 4 gate finalises provisional targets with evidence.
- **NFR-08** — No docker-compose.yml exists; apps/worker/deploy/ holds systemd units and scripts/setup-a100.sh a manual host setup.
- **NFR-09** — OAuth connections request configured scopes. The acceptance check fails: packages/contracts/src/secret-box.ts stores tokens as plain text, and the default GitHub scope 'repo' is not read-only.
- **NFR-10** — Malformed or schema-invalid output is rejected (packages/contracts/test/gate.test.ts, apps/worker/test/e2e-gate.test.ts). No test injects an artifact that contains instructions.
- **NFR-11** — Boundary: the deployment's own infrastructure. Model egress satisfied by configuration: the configured provider calls only the local model server (apps/worker/src/config.ts, apps/worker/test/ollama.test.ts); no egress capture has been run. Storage locality pending: the FYP-1 build uses managed PostgreSQL and hosts the web application on Vercel; may change in FYP-2.
- **NFR-12** — The gate rejects decisive verdicts without resolved provenance (packages/contracts/test/gate.test.ts). The 2% unsupported-assertion rate is not measured against the gold set. Phase fyp2: the 2% rate is a provisional target measured on the gold set, which is built and frozen later (Chapter 10 dataset phases).
- **NFR-13** — Abstention paths are tested (apps/worker/test/e2e-gate.test.ts). Abstention accuracy on labelled ambiguous cases is not measured. Phase fyp2: the 80% figure is a provisional target measured on the labelled ambiguous cases, which are built and frozen later (Chapter 10 dataset phases).
- **NFR-14** — Packets are deterministic, settings are pinned and an agreement function exists (apps/worker/test/e2e-gate.test.ts with a stub model, packages/contracts/test/gate.test.ts). No repeated run against the real model. Phase fyp1: Chapter 10's Iteration 3 gate requires hard gates 1 and 2 to be enforced.

---

Owners: Abdullah Amin maintains this file; Haaniah Ismail and Mishal Fatima
feed their rows. Every `implemented`/`partially_implemented` claim must be
backed by a command that was actually run against the repository at the
gate (see README.md).
