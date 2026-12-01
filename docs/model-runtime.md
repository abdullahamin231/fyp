# Model runtime

A record of the model the team chose and the hardware it runs on. This is a record of a
choice, not a benchmark. A comparative claim needs the ablations in `TODO.md` §1.8, which
are FYP-2 work.

**Recorded:** 30 November 2026

## Model and settings

| Item | Value | Where it is set |
|---|---|---|
| Model | Inkling 2 Mini, confirmed as the model being used | team decision (`TODO.md` §1.2) |
| Ollama tag | `inkling-2-mini:26b-a5b` | `apps/worker/src/config.ts` |
| Serving | local Ollama HTTP API, `http://127.0.0.1:11434` | `apps/worker/src/model/ollama.ts` |
| Output format | JSON mode | `apps/worker/src/model/ollama.ts` |
| Temperature | 0 | `apps/worker/src/model/ollama.ts` |
| Model call timeout | 180,000 ms | `apps/worker/src/config.ts` |
| Context packet budget | 8,000 tokens (estimated) | `apps/worker/src/config.ts` |

The web app's chat page (`apps/web/src/app/api/chat/route.ts`) calls the same tag at
temperature 0 without JSON mode. It is not part of verification.

## Hardware

| Item | Value |
|---|---|
| GPU | one NVIDIA A100 |
| GPU memory | 40 GB |

This is the team's confirmed position. No `nvidia-smi` output is committed.

## Who ran it

Abdullah Amin reported on 28 November 2026 that they had independently run and verified the
model. The output of that run was not committed at the time. A real-model run recorded in the
database on the same day is now captured in
[`evidence/2026-11-28-verifier-ollama`](evidence/2026-11-28-verifier-ollama/README.md); whether
it is the same run is not recorded, and it judged a smoke-fixture criterion rather than a
dataset case. Output of a later capture: same directory. Two scripts reproduce a setup:

- `apps/worker/scripts/colab-inkling-smoke.py`: installs Ollama on a Colab GPU, pulls the
  tag and checks a JSON reply.
- `scripts/setup-a100.sh`: checks Node, Ollama and the model on a GPU server, then starts the
  worker and web app.

## Measurements

| Measurement | Value | Phase |
|---|---|---|
| Repeat agreement at temperature 0 (hard gate 2) | Not yet measured | **FYP-1**: Chapter 10 Iteration 3 gate |
| Degraded-mode run with the model server stopped | Demonstrated 2026-12-01: job succeeded, one pass, `MODEL_UNAVAILABLE`, verdict `INSUFFICIENT_EVIDENCE` with no citations, 7/7 checks pass ([evidence](evidence/2026-12-01-verifier-degraded/README.md)) | **FYP-1**: Chapter 10 Iteration 3 gate |
| Latency per verification pass (p50, p95) | Not yet measured | FYP-2: Iteration 4 |
| Throughput (tokens per second) | Not yet measured | FYP-2: Iteration 4 |
| GPU memory footprint | Not yet measured | FYP-2: Iteration 4 |

Add a figure here only with the command that produced it and a pointer to its output.
The two FYP-1 rows are produced by the runbook in
[`model-evidence-runbook.md`](model-evidence-runbook.md); each run writes its own
`env.json` (commit, settings, Ollama version and blob digest) beside its output.

One real-model run is committed: [`evidence/2026-11-28-verifier-ollama`](evidence/2026-11-28-verifier-ollama/README.md),
with a hard-gate-1 demonstration on its output. It fills neither of the first
two rows: it is a single run on a smoke-fixture criterion, and it produced a
verdict rather than an abstention. The degraded-mode row is filled by a
separate run, `evidence/2026-12-01-verifier-degraded`.

## Fallback and switch conditions

**Approved on 30 November 2026.**

| Item | Value |
|---|---|
| Fallback model | Qwen2.5-Coder 7B (Ollama tag `qwen2.5-coder:7b`), a candidate named in proposal §11.3. Not downloaded or run by this project as far as the repository records. It must pass the same thresholds before it is used. |
| If the fallback also fails | No model: the product runs as the deterministic engine (linking, evidence graph, rules, routing, reviewer surface), verification abstains, and the verifier is declared FYP-2 work. |

Any one of these triggers a switch:

| Condition | Threshold |
|---|---|
| Repeat agreement at temperature 0 (hard gate 2) | below 95% |
| Replies that fail the verifier output schema, on the development split | more than 5% |
| GPU memory at the pinned context packet budget (8,000 tokens) | a verification pass does not fit in 40 GB |
| Licence | the terms change so that the project may no longer use the model |

The selection steps and weighting for a re-selection are in
[`model-selection-protocol.md`](model-selection-protocol.md).

## Variance from the plan

Chapter 10 commits that no model is downloaded before the selection protocol and the
hardware ceiling are recorded; in fact the model was selected and run first, and this
document was written afterwards.
