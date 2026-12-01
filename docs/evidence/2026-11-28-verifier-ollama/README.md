# Real-model verifier run — 2026-11-28

A run of the bundled verifier against the pinned local model, captured from the
live database on 1 December 2026. The run itself happened on 28 November
2026, 09:07:56–09:08:58 UTC; it was never committed at the time, and this
directory is that record, read back verbatim.

```
npm run evidence:run -- \
  --job 71b8a880-a5b2-4e1d-ac5e-0b1f11d9b91e \
  --out docs/evidence/2026-11-28-verifier-ollama
```

Capture mode makes no model call and writes nothing to the database. It reads
the job, packet, pass rows, verdict and finding, which are append-only.

## What ran

| Item | Value |
|---|---|
| Job | `71b8a880-a5b2-4e1d-ac5e-0b1f11d9b91e`, succeeded, 1 attempt |
| Model | `ollama:inkling-2-mini:26b-a5b` (`inkling-2-mini:26b-a5b`), temperature 0 |
| Criterion | `18953856-641b-48af-bdb8-36701c01f371`, external id `INKLING-WORKER-SMOKE-RUN2-20261128090755183`, version `smoke-v1` |
| Base → head | `582760c0e866f2f554a47b5f89260ac32dbbdc8b` → `5f559f0a7f68e24578f1faa3374a1fa7d73efd5b` |
| Packet | `c2b62330f60718195191a5596f6d68c10f0f956e2ee8be65c4a10768b09db329`, not truncated, estimator `chars_div_4_v1` |
| Slots admitted | `TEST_EVIDENCE` 1 item, `GRAPH_NEIGHBOURHOOD` 1 item; requirement text, design constraints, symbol cards, diff hunks and policy definition empty |
| Passes | 3 — scope 22,370 ms · verify 22,447 ms · critic 11,712 ms |
| Stop reason | `CRITIC_REVIEWED` |
| Verdict | `PARTIAL`, gate `PASSED`, 1 citation, freshness `UNKNOWN`, `review_required` true |
| Finding | severity `high`, state `open` |

The verdict, verbatim:

> The smoke test passes and asserts that normalizeNames trims leading and
> trailing whitespace ([" Ada "] -> ["Ada"]), but only a single input name is
> exercised, so trimming across each input name is not fully verified.

The critic lowered `SUPPORTED` to `PARTIAL` for exactly that reason — the one
degradation the loop is allowed to perform.

## Provenance

- **All three recorded prompt hashes equal today's templates.** `promptChecks`
  in `readback.json` compares each pass's `prompt_hash` with `passPromptHash()`
  from the current tree: scope, verify and critic all match. The run judged the
  packet under the prompts in this working tree, not an older revision of them.
- **Model and temperature match `config.ts`.** Recorded
  `ollama:inkling-2-mini:26b-a5b` / `inkling-2-mini:26b-a5b` / temperature 0
  against the configured values: match.
- **The producing commit is not recorded.** Nothing in the run says which
  commit built the packet, and this document does not invent one. The prompt
  hash comparison above is the only available check, and it passes. Capture ran
  at commit `9578622` with a modified working tree (the capture mode itself).
- **Ollama was not running at capture time** (`env.json` → `"reachable": false`).
  Nothing here needed it; that is evidence the capture is a readback, not a run.

## What this shows

The production path ran end to end against the real local model: packet built,
three bounded passes, gate applied, verdict and finding stored. Its full record
— packet hash, per-pass rows with prompt hashes and durations, stop reason,
verdict, gate outcome, finding — is now committed, which is what
`docs/model-runtime.md` listed as missing.

## What this does not show

- **It is not a run on a real change.** The criterion is a smoke fixture
  (`…-SMOKE-RUN2-…`, `smoke-v1`) whose packet admitted one test-evidence item
  and one graph neighbour, with no requirement text and no diff. It exercises
  the pipeline; it says nothing about the model's judgement on a dataset case.
  Chapter 8's stub caveats stay true for quality claims.
- **It is one run, not three.** Hard gate 2 needs three outputs from the same
  packet; one output has nothing to compare against, so no agreement figure
  exists here. Do not derive one.
- **The pass durations are not latency measurements.** 22.4 s + 22.4 s + 11.7 s
  is one run on one packet. p50/p95 (NFR-07) is FYP-2 and needs many runs.
- **It predates the Rule 1 evaluator and the split freeze**, so it cannot be
  used as a "before" figure in any comparison.

## Hard gate 1, on this output

`gate-1/gate-demonstration.json` replays the recorded model output through the
real `gate()` — no model call, no verdict written anywhere:

```
npm run evidence:gate -- \
  --run docs/evidence/2026-11-28-verifier-ollama \
  --out docs/evidence/2026-11-28-verifier-ollama/gate-1
```

| Case | Input | Outcome | Stored as | Failing check |
|---|---|---|---|---|
| replay | the recorded output, unmodified | `PASSED` | `PARTIAL`, 1 citation | none — reproduces the recorded outcome |
| no-citations | `PARTIAL` with `evidence: []` | `REJECTED` | `INSUFFICIENT_EVIDENCE`, 0 citations | `hard_gate_1` |
| fabricated-span | the recorded output citing `span-not-shown-to-the-model` | `DOWNGRADED` | `INSUFFICIENT_EVIDENCE`, 0 citations | `citation_resolution` |

**Synthetic parts, stated plainly:** the citation span id in case 3, and the
empty `evidence` array in case 2. Everything else is the recorded run.
Applicability inputs (`ruleApplicable`, `linksEligible`, `thresholdsOk`) are
forced `true` so the demonstration isolates the citation checks; freshness,
pass count, stop reason and the packet manifest are the recorded values. The
middle case is the one that matters: with every other check passing, a decisive
verdict citing nothing is still rejected and stored as an abstention.

## Files

| File | What it is |
|---|---|
| `env.json` | capture time, commit and tree state, current settings, Ollama probe (unreachable) |
| `readback.json` | the job, packet, pass rows, verdict, finding, verbatim; plus the prompt/model checks |
| `gate-1/gate-demonstration.json` | the three gate cases with every check, and the assertions |

Capture mode did not write a log file at the time of this record; the summary it
printed is reproduced under "What ran" and every figure in it comes from
`readback.json`. Later captures write `run-output.txt` for the same reason the
live mode does.
