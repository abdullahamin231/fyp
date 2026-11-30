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
model. The output of that run is not committed. Two scripts reproduce a setup:

- `apps/worker/scripts/colab-inkling-smoke.py`: installs Ollama on a Colab GPU, pulls the
  tag and checks a JSON reply.
- `scripts/setup-a100.sh`: checks Node, Ollama and the model on a GPU server, then starts the
  worker and web app.

## Measurements

| Measurement | Value |
|---|---|
| Latency per verification pass | Not yet measured |
| Throughput (tokens per second) | Not yet measured |
| GPU memory footprint | Not yet measured |
| Repeat agreement at temperature 0 (hard gate 2) | Not yet measured |

Add a figure here only with the command that produced it and a pointer to its output.

## Variance from the plan

Chapter 10 commits that no model is downloaded before the selection protocol and the
hardware ceiling are recorded; in fact the model was selected and run first, and this
document was written afterwards.
