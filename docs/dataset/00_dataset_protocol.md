# UNIFY Dataset Protocol — v1.0

**Status:** authoritative. This document replaces proposal §12.3 (*Datasets: public
corpora and the Unify Change-Intent Oracle*) and proposal §28 (*Dataset
Validation*), which overlapped and disagreed with each other. From this version
on, the dataset rules live here; the proposal sections are the historical
record, not a second source.

| Field | Value |
|---|---|
| Version | 1.0 |
| Date | 1 December 2026 |
| Owner | Abdullah Amin (format, splits, leakage checks, dataset card, evaluation scripts) |
| Provenance | Haaniah Ismail (artifacts, events, licences, integrity manifest) |
| Anchors and evidence spans | Mishal Fatima (code/test anchors, hard-negative mining, anchor validation) |
| Approvals needed | Supervisor: taxonomy freeze, split freeze, and audit sign-off |

A change to this document is a version bump, not an edit. §12 says which changes
force a re-pilot.

---

## 1. What the merge changed

The action plan (§1) listed five corrections that had to be made before
annotation could be trusted. Each is resolved here, in this document, and the
resolution is normative.

| Defect | Resolution in v1.0 |
|---|---|
| **Language mismatch.** The evaluation leaned on Python corpora while the system analyses TypeScript/React. | §4: the main gold evaluation is TypeScript/React. Python corpora are supplementary only (schema and cross-language training), never counted toward the headline result. |
| **Verdict inconsistency.** §12.3 lists `SOURCE_STALE` alongside the four verdicts; the output schema has four statuses and separate freshness. | §3: exactly four verdicts. `SOURCE_STALE` is a `reason_code`, and staleness is carried by `freshness_state`. There is no fifth verdict. |
| **Circular validation.** Students validated data they had constructed. | §7: the constructor is never one of the two primary annotators for that case, and no student validates data produced by their own subsystem. Gold-test disagreements escalate to the supervisor. |
| **Duplicated specification.** §12.3 and §28 described the same controls differently. | This document. One statement of each rule. Where the two sections differed, the stricter rule survived and the difference is noted in §3 and §9. |
| **Unfrozen splits.** Repository allocation was not fixed before experimentation. | §9: the split policy is frozen here; the *assignment* is still open and is tracked as open in `07_split_manifest.csv`. The policy being frozen is what stops convenient reallocation later; the assignment must be fixed before any prompt or threshold work. |

One further correction is recorded because it affects the answer the project will
give at the defence: proposal §12.3 calls its artefact a "controlled evaluation
fixture suite, not a large research dataset". That framing is kept. UNIFY does
not claim a new benchmark; it claims a small, transparent gold oracle for a
relation no public corpus labels.

---

## 2. What the dataset is for

Dataset validation establishes whether the ground truth is trustworthy. Model
validation measures performance against that ground truth. A high F1 on a leaked
or mislabelled set is not evidence, and no such number is reported here.

Three artefacts are separated and never blended into one figure:

| Artefact | Scale | Purpose |
|---|---|---|
| Gold oracle | 30–50 fully adjudicated cases | Unbiased final evaluation of links, retrieval, verdicts and abstention |
| Development set | 20–30 fully labelled cases | Model selection, prompt development, threshold setting |
| Training pool | 200–500 examples | PEFT and retrieval training; may include controlled transformations |
| Event-reliability suite | 20–30 controlled sequences | Duplicate, delayed, missing, replayed and out-of-order events |
| User-acceptance set | 6–10 realistic tasks | Manual workflow versus UNIFY evidence-case comparison |

A result is always reported with its artefact: a number from the development set
is never presented as a test result.

---

## 3. Frozen label taxonomy

These values are frozen. A label written with any other value is invalid and the
case is returned.

| Field | Allowed values | Meaning |
|---|---|---|
| `verdict` | `SUPPORTED` · `CONTRADICTED` · `PARTIAL` · `INSUFFICIENT_EVIDENCE` | The class used for model evaluation. Exactly four. |
| `freshness_state` | `CURRENT` · `STALE` · `UNKNOWN` | Whether tool evidence establishes the current state. Separate from the verdict. |
| `review_required` | `true` · `false` | Whether a person must inspect before the verdict is trusted. |
| `reason_code` | `SOURCE_STALE` · `MISSING_TEST` · `AMBIGUOUS_LINK` · `AMBIGUOUS_CRITERION` · `INVALID_CITATION` · `DYNAMIC_BEHAVIOUR` · `TRUNCATED_EVIDENCE` · `OTHER` | Explains an abstention, downgrade or review. Required when the verdict is `INSUFFICIENT_EVIDENCE`. |
| `origin` | `REAL` · `CONTROLLED_MUTATION` · `SYNTHETIC` | Keeps constructed evidence separate from real evidence. Always reported separately. |

Worked example of the separation: a Jira or Figma snapshot that changed after
the merge is `verdict = INSUFFICIENT_EVIDENCE`, `freshness_state = STALE`,
`reason_code = SOURCE_STALE`, `review_required = true`. The word `STALE` never
appears in the verdict field.

The machine-readable form is `02_case_schema.json`. Where this table and the
schema disagree, the schema is wrong and must be corrected — the schema is a
rendering of this table, not a second definition.

---

## 4. What one case contains

The field groups are frozen; the JSON Schema enforces them. An annotator sees a
packet that satisfies `02_case_schema.json` and nothing that reveals the label.

| Group | Required contents |
|---|---|
| Identity | Case ID, dataset version, origin, difficulty |
| Repository | URL, licence, repository ID, eligibility record |
| Versions | Base SHA, head SHA, environment and tool versions |
| Intent | One atomic Jira-style criterion and its source/version |
| Design evidence | Figma file/node/version, or an approved structured constraint |
| Code evidence | Expected changed files, symbols, dependencies, exact line and diff spans |
| Test evidence | Relevant test IDs, changed tests, coverage where available, execution result |
| Trace anchors | Requirement-to-symbol and requirement-to-test relationships, with provenance |
| Events | The relevant Jira, GitHub and Figma events in delivered order |
| Gold outcome | Verdict, freshness, reason code, review requirement |
| Justification | The exact evidence spans and a written reason for the label |
| Annotation record | Two original labels, disagreement notes, adjudicated label, auditor decision |

A decisive label without an exact cited criterion and implementation/test
evidence is not a valid gold label. A merged pull request is evidence of
acceptance, not proof of correctness.

Public corpora, if used at all, are supplementary and are named with what they
cannot establish:

| Source | Permitted use | What it cannot establish |
|---|---|---|
| SWE-bench Verified | Task format, issue-to-patch structure | Figma links, Jira workflow, cross-tool reliability, UNIFY verdict semantics |
| SWE-bench Multimodal | Visual software-domain examples | Direct Figma-node ground truth |
| PyBugHive | Reproducible pre/post states for schema checks | Any TypeScript/React claim; it is Python |
| Team fixture repositories | Exact event order, ambiguous cases, expected evidence | Real-world diversity on their own |

---

## 5. Repository eligibility gate

A repository enters the dataset only if all seven checks pass. The gate is
frozen; the catalogue records the decision and the reason for every candidate,
accepted or not (`01_repository_catalogue.csv`).

| Check | Acceptance condition |
|---|---|
| Language and architecture | TypeScript or JavaScript/React is the principal relevant language, and the repository matches the committed analyser |
| Licence | A recorded, compatible open-source licence permits research use |
| Reproducibility | Base/head commits resolve; the project installs; relevant tests run, or their failure is documented |
| Intent evidence | Usable issue/PR history, and at least one atomic criterion derivable **without inventing intent** |
| Code/test evidence | Changed files and symbols are extractable; test evidence is locatable or explicitly marked missing |
| Data hygiene | Generated and vendor files are identifiable; no secrets, tokens or private user data retained |
| Provenance | Every retained artifact has source, version, retrieval date and checksum |

Documentation quality is **profiled, not gated**: comment coverage, identifier
informativeness, directory conventionality, README/architecture documentation,
and test presence/naming. Results are reported per cohort (well, moderately,
poorly documented) and a few deliberately low-documentation repositories are
kept so the degradation is measured rather than asserted.

---

## 6. How cases are constructed

| Case type | Construction method |
|---|---|
| Real supported / contradicted | Start from a real issue and PR; atomise the criterion; pin base/head; inspect changed symbols and tests; label from evidence, not merge status |
| Hard negative | Use unrelated but plausible files/symbols from the same repository, preferably the same module; similar names and vocabulary make it genuinely difficult |
| Controlled contradiction | Change a criterion without code; alter code without linked intent; change a design constraint after branch creation; remove a required test; modify a similar but wrong component |
| Ambiguous | Missing tests, stale sources, unresolved links, incomplete criteria, unsupported dynamic behaviour, deliberately truncated evidence. Correct behaviour is usually abstention |
| Event reliability | Duplicate, reordered, delayed, missed, outage and replayed events, with the expected final graph state predeclared |
| Low documentation | Retained as a separate cohort, never removed to make the numbers look better |

Hard negatives are over-represented relative to random negatives on purpose:
naming similarity is the failure mode the project claims to handle.

---

## 7. Roles

Frozen. One person may hold two roles across different cases, never within one
case.

| Role | Responsibility | Restriction |
|---|---|---|
| Case constructor | Collects artifacts, records provenance, checks build/tests, creates the packet | Must not be one of the two primary annotators for that case |
| Annotators A and B | Label links, verdict, spans, freshness and missing evidence independently | Work blind; submit before any discussion |
| Adjudicator | Reviews disagreements and records the final decision and rationale | Gold-test disagreements involve the supervisor or an appointed independent reviewer |
| Supervisor | Approves taxonomy and manual, audits 10–20% of gold cases, approves and freezes splits | Need not label the training pool |
| External reviewer | Audits a representative sample and the critical edge cases | A developer or reviewer; a designer/product participant where the case is a structured design constraint |
| Automated validator | Checks SHAs, files, spans, test IDs, completeness, secrets, duplicates, checksums, split leakage | Validates integrity, never the semantic correctness of a label |

Student ownership, per the action plan:

| Student | Primary responsibility |
|---|---|
| Haaniah Ismail | Repository/artifact ingestion, event sequences, provenance, licences, integrity manifest |
| Mishal Fatima | Code/test anchors, evidence-span extraction, hard-negative mining, anchor validation |
| Abdullah Amin | Annotation format and tooling, split management, leakage checks, dataset card, evaluation scripts |

All three annotate blind in rotating batches. **No student is the sole validator
of data produced by their own subsystem.**

Independent audit minimum: a random 10–20% of the frozen gold set, every rare
verdict class, every case used as a defence demonstration, all high-impact
contradictions, all unresolved annotation disagreements, and several ambiguous
cases where abstention is expected.

---

## 8. Annotation and adjudication

The procedure is frozen; the wording of the rules lives in
`03_annotation_manual.md`, which is versioned alongside this protocol.

1. **Freeze the manual.** Atomic criteria, link eligibility, the four verdicts,
   `PARTIAL` versus `INSUFFICIENT_EVIDENCE`, evidence spans, freshness, missing
   evidence, worked examples.
2. **Run a pilot.** 10–15 diverse cases, including hard negatives and ambiguity,
   before full labelling.
3. **Measure agreement.** Raw agreement and Cohen's κ for categorical labels;
   evidence-span overlap separately (line/token F1 or IoU).
4. **Revise if below the gate.** Target κ ≥ 0.70 per artifact class. Below it,
   analyse the disagreements, rewrite the guide, re-pilot.
5. **Blind full annotation.** Identities, timestamps and manual version recorded;
   no discussion before both sheets are in.
6. **Adjudicate visibly.** Keep the original labels unchanged; record the final
   decision, the evidence used, and any rule added.
7. **Audit independently.** Supervisor or external reviewer checks the defined
   sample and every critical case.
8. **Freeze and version.** Dataset card, split manifest, integrity report and
   checksums published before final evaluation.

Pilot result, recorded in `03_annotation_manual.md` and `06_adjudication_log.csv`:
15 cases, 2 blind annotators, verdict κ = 0.90 (raw 0.93), above the 0.70 gate;
no re-pilot. Six disagreements were adjudicated on 9 October 2026, and two rules
(R1: runtime behaviour needs a test; R2: an unchanged span on the code path
counts as relevant) were added to the manual from them. **Every adjudication row
still reads `pending supervisor audit`** — that audit is the outstanding part of
this step, not the labelling.

---

## 9. Splits

Policy, frozen:

- Split **by repository, never by requirement-code pair.**
- Forks, templates and copied components stay in the same split as their source.
- A controlled mutation inherits the split of its source repository.
- Synthetic training data is generated only from training repositories.
- Test cases are never used in prompts, few-shot examples, threshold selection or
  model choice.
- The split manifest is frozen before fine-tuning or extensive prompt work.
- Final test labels are opened once, after the model, prompt, retrieval method
  and thresholds are frozen.
- At least one test repository stays unopened until that point.

Assignment status, which is **not** frozen:

| Split | Repositories | Status |
|---|---|---|
| `train_dev` | react-hook-form, excalidraw, mantine | `PROPOSED` — all three were opened during pilot construction, so none can serve as a test repository |
| `validation` | 2–3 not used for training | `OPEN` — not yet screened |
| `test` | 2–3 unseen | `OPEN` — not yet screened |
| `excluded` | pmndrs (zustand + jotai) | `REJECTED` — same organisation, would have to share one split |

The policy being frozen is what prevents a repository moving to a more convenient
split later. The assignment must be fixed before any prompt or threshold work
begins, and the frozen manifest is a supervisor-approved artefact.

---

## 10. Leakage and integrity controls

Hard rules: the split rules in §9, plus deduplication of issue text, patches and
code fingerprints across splits.

Automated checks, run by `tools/check_integrity.py`, with the pass condition for
each:

| Check | Pass condition |
|---|---|
| Commit resolution | Every base/head SHA can be checked out |
| Anchor integrity | Every file and line/span reference exists at the recorded commit |
| Test identity | Every cited test exists, and its recorded result is reproducible or explicitly unavailable |
| Packet completeness | Every mandatory schema field is present and type-valid |
| Citation validity | Every decisive finding cites an artifact inside the immutable packet |
| Secret/privacy scan | No token, credential or private participant information remains |
| Duplicate detection | No duplicate or near-duplicate crosses repository splits |
| Checksum manifest | Every frozen case and source export has a recorded checksum |

Threat named up front: split leakage is the most likely way a project of this
kind produces an impressive and meaningless number. Repository-level splits cost
headline accuracy, and that cost is accepted.

Test-set governance: the supervisor retains the frozen test labels, or controls
their release, until the final model, adapter, prompt, retrieval configuration
and thresholds are declared. The final evaluation runs from a tagged code
version, with hardware and configuration recorded.

---

## 11. What is frozen today, and what is not

| Item | Status | Evidence |
|---|---|---|
| Four-verdict taxonomy and the freshness/review/reason/origin fields | **Frozen** | §3; `02_case_schema.json` |
| Case schema | **Frozen** | `02_case_schema.json` (validated by `tools/check_integrity.py`) |
| Repository eligibility gate | **Frozen** | §5 |
| Roles and their restrictions | **Frozen** | §7 |
| Annotation procedure and agreement gate | **Frozen** | §8 |
| Annotation manual v1 | **Frozen provisionally** — six adjudications recorded, all pending supervisor audit | `03_annotation_manual.md` |
| Split policy | **Frozen** | §9 |
| Split assignment | **Open** | `07_split_manifest.csv` |
| Supervisor audit of the pilot | **Pending** | `06_adjudication_log.csv` (`auditor_decision`) |
| Checksum manifest (`10_checksums.txt`) | **Not produced** — cannot be produced before the splits and the gold set are fixed | — |
| Gold oracle and event suite (Phases 5–7) | **Not built** | — |
| Dataset card | **Draft** | `09_dataset_card_draft.md` |
| Integrity report | **Pilot only** (138 checks; 127 pass, 11 fail on uncommitted test logs) | `08_integrity_report.md` |

The honest summary for the mid-evaluation: the protocol, the taxonomy, the schema,
the eligibility gate, the roles and the pilot are complete and frozen; the split
assignment, the audit signature, and everything downstream of them are not.

---

## 12. Change control

A version bump is required for any change to: the taxonomy, the case schema, the
eligibility gate, the role restrictions, the split policy, or a manual rule that
changes how an existing label would be decided.

A change to the taxonomy, the schema, or a labelling rule that affects existing
labels **invalidates the pilot** and requires a re-pilot before further cases are
annotated. A change to the split assignment requires supervisor re-approval and
a re-run of the leakage checks. A typo fix that changes no decision does not
require a bump, and is recorded in the commit message instead.

Every version of this protocol is committed with the dataset package, so a reader
can tell which rules produced which labels.
