# Degraded-mode run — 2026-12-01

The verification pipeline with **no model server available**: what it does when the
model is missing, and which capabilities keep working. This is NFR-04, and the
"degraded mode demonstrated" condition of Chapter 10's Iteration 3 gate.

## What happened

The production worker (`unify-worker.service`) was already running on this
workstation, polling the live database every 3 seconds. Ollama is not installed
and not running on this host, and there is no GPU in it.

We did not stop a running model server for this run — there was none to stop.
The failure the worker saw is a refused connection to `127.0.0.1:11434`, which
is the same failure mode as a stopped server, in its harshest form: the model
was never reachable at any point.

A criterion was queued and the **running service**, not the evidence script,
claimed and executed it:

```
# queue (writes one job row; the polling worker claims it within one interval)
enqueue_verification(18953856-641b-48af-bdb8-36701c01f371,
                     582760c0e866f2f554a47b5f89260ac32dbbdc8b,
                     5f559f0a7f68e24578f1faa3374a1fa7d73efd5b)
# → job df6ac378-184f-412e-bca2-4cdb7c8a4fa5, claimed 0.7 s later

# then capture the result and assert the expected shape
npm run evidence:run -- \
  --job df6ac378-184f-412e-bca2-4cdb7c8a4fa5 \
  --out docs/evidence/2026-12-01-verifier-degraded \
  --expect-unavailable
```

Having the deployed service run it is the stronger version of this test: the
record is of the process that actually runs in operation, not of a one-shot
script.

## Result

| Item | Value |
|---|---|
| Job | `df6ac378-184f-412e-bca2-4cdb7c8a4fa5`, `succeeded`, 1 attempt, no error |
| Enqueued → finished | 06:45:40.6 → 06:45:47.4 UTC (6.8 s) |
| Passes | 1 — scope, 20 ms, `MODEL_UNAVAILABLE` |
| Stop reason | `MODEL_UNAVAILABLE` |
| Verdict | `INSUFFICIENT_EVIDENCE`, gate `PASSED`, 0 citations |
| Reason (verbatim) | *The model server was unreachable (ollama request failed: fetch failed); no verification ran.* |
| Finding | severity `medium`, state `open` |

The run stops at the first pass, records why, and stores an abstention. It does
not fail the job, does not retry against another backend, and does not fall back
to the test stub.

`degraded-checks.json` asserts the seven properties that make this "degraded"
rather than "broken" — all seven pass:

| Check | Observed |
|---|---|
| job succeeded (not failed, not crashed) | `succeeded` |
| job error is null | `null` |
| verdict stop reason is `MODEL_UNAVAILABLE` | `MODEL_UNAVAILABLE` |
| verdict is `INSUFFICIENT_EVIDENCE` | `INSUFFICIENT_EVIDENCE` |
| exactly one pass recorded | `1` |
| that pass recorded `MODEL_UNAVAILABLE` | `MODEL_UNAVAILABLE` |
| no evidence span was invented | `[]` |

## What still worked

| Capability | Evidence |
|---|---|
| Packet building | The packet hash is `c2b62330…`, **identical** to the real-model run of 28 November on the same criterion and commits. Building the packet does not involve the model, and this shows it byte-for-byte independent of whether one exists. |
| Rules, linking, routing, gate | The full worker suite: **120 of 120 tests pass** with no model server present (`worker-tests.txt`). It covers Rule 1, Rule 2, linking, packet assembly, the gate and the loop's failure paths. |
| Reviewer surface | The web app started and served with the model down: `GET /` → `307` to `/login`, which returned `200` and 14,437 bytes ("Sign in"). It reads the database, not the model. |

Not shown to survive: **Rule 3**. It has no evaluator (FYP-2), so there is
nothing to keep working.

## What this does not show

- **Nothing about verdict quality.** No verdict was produced, by design.
- **Nothing about hard gate 2.** Repeat agreement needs three model outputs.
- **Nothing about a long outage.** One job, one attempt; retry and backoff
  behaviour over hours is not exercised.
- **Nothing about the A100 host.** This ran on a workstation that has never had
  the model, so "model down" is the only state it knows — which is the point of
  the test, but it is not the same as taking a working serving stack away.
- **The reviewer surface was shown to serve a page**, not to walk a reviewer
  through a verdict. The claim is only that the UI does not depend on the model
  to start and render.

## Files

| File | What it is |
|---|---|
| `env.json` | capture time, commit, current settings, Ollama probe (`reachable: false`) |
| `readback.json` | job, packet, the single pass, verdict and finding, verbatim |
| `degraded-checks.json` | the seven assertions above |
| `run-output.txt` | the capture script's log |
| `worker-tests.txt` | `npm test --workspace @unify/worker`, run with no model server |
| `web-app.txt` | web app started with no model server; the HTTP responses it gave |
