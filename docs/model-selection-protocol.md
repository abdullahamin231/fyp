# Model-selection protocol

Proposal §25.4 asks for a selection protocol stated before any model is measured. The
current model was chosen before one was written. Part 1 records what happened. Part 2
binds any later selection.

**Written:** 30 November 2026. No candidate has been measured.

**Approval:** Part 2's thresholds and weighting were approved on 30 November 2026, before
any candidate was measured. A later change needs a new date here and a stated reason.

## Part 1: how the current model was selected (retrospective)

| Item | Record |
|---|---|
| Model selected | Inkling 2 Mini, Ollama tag `inkling-2-mini:26b-a5b` |
| Stated reason | The team selected it as the best currently available open-weight model (`TODO.md` §1.2). This is a judgement, not a measured comparison. |
| Date of selection | Not recorded. The first commit that names the model is dated 28 November 2026 (`66e5bbb`). |
| Candidates compared | None recorded. The repository does not show that any proposal §11.3 candidate was run. |
| Measurements compared | None recorded |
| Who ran it | Abdullah Amin reported on 28 November 2026 that they had independently run and verified the model. The output is not committed. |
| Protocol written first | No |
| Hardware recorded first | No: [`model-runtime.md`](model-runtime.md) is dated 30 November 2026 |
| Development split frozen first | No. The evaluation set is not frozen. |

## Part 2: protocol for any re-selection (prospective)

It applies when a switch condition in [`model-runtime.md`](model-runtime.md) is met, or
when the team reopens the choice for any other reason. The current model enters as one
candidate among the others.

### Steps (proposal §25.4)

1. Freeze the development split and the verdict schema before any model is downloaded.
2. Run every candidate with identical prompts, identical context packets, temperature 0
   and constrained JSON decoding, so differences are attributable to the model.
3. Record per candidate: verdict F1 on the development split, p50 and p95 latency per
   verdict, peak VRAM, tokens per verdict, context limit, licence and commercial terms,
   and schema-violation rate.
4. Select on the weighting below, freeze the choice, and record the fallback model and
   the conditions that would trigger a switch.
5. Run the frozen test set once only, after selection.

### Acceptance thresholds

A candidate that fails any one of these is out, whatever its score.

| Threshold | Pass |
|---|---|
| Repeat agreement: each development-split packet run 3 times at temperature 0 | at least 95% agree on the verdict class |
| Replies that fail the verifier output schema | at most 5% |
| Peak VRAM at the pinned context packet budget | fits in 40 GB |
| Licence | permits the project's academic use and deployment |

### Weighting

Candidates that pass every threshold are scored. For each measure, "best" is the best
value among the passing candidates.

| Measure | Weight | Score for one candidate |
|---|---|---|
| Verdict macro-F1 on the development split | 70% | its F1 ÷ best F1 |
| p95 latency per verdict | 15% | best p95 ÷ its p95 |
| Peak VRAM | 10% | best VRAM ÷ its VRAM |
| Tokens per verdict | 5% | best token count ÷ its token count |

The highest weighted total wins. A tie goes to the higher F1. p50 latency and context
limit are recorded and not scored.

## Resource budget (proposal §25.5)

| Item | Value | Phase |
|---|---|---|
| GPU and VRAM available to the group | One NVIDIA A100, 40 GB ([`model-runtime.md`](model-runtime.md)) | FYP-1: recorded |
| Index storage per 100k LOC | Not measured | FYP-2: Iteration 4 |
| One-off embedding time per repository | Not measured; no embedding index exists | FYP-2: Iteration 4 |
| Incremental re-index time per commit | Not measured | FYP-2: Iteration 4 |
| Tokens and wall-clock time per verdict | Not measured | FYP-2: Iteration 4 |
| Electricity or rental cost of one full benchmark pass | Not measured | FYP-2: Iteration 4 |

Add a figure only with the command that produced it and a pointer to its output.
