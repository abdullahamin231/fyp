# Model evidence runbook — FYP-1 Iteration 3 gate

How to produce the four recorded runs named in the Iteration 3 gate and in
[`model-runtime.md`](model-runtime.md): a real-model verifier run, hard gate 1,
hard gate 2 and degraded mode. Written for the GCP A100 instance that runs the
worker and the web app on one host.

The scripts drive the production path — same config, same client, same loop,
same gate. They add no behaviour to the pipeline; they queue work, run it, and
write down what the database then holds.

| Item | Command | Script |
|---|---|---|
| Recorded verifier run (§4.2) | `evidence:run` | `src/scripts/verifier-run.ts` |
| Capture a run that already happened | `evidence:run --job <uuid>` | `src/scripts/verifier-run.ts` |
| Hard gate 1 (§4.3) | `evidence:gate` | `src/scripts/gate-demonstration.ts` |
| Hard gate 2 (§4.4) | `evidence:agreement` | `src/scripts/repeat-agreement.ts` |
| Degraded mode, NFR-04 (§4.5) | `evidence:run --expect-unavailable` | `src/scripts/verifier-run.ts` |

## Before the first run

On the A100 host, from the repository root:

```bash
node --version            # 24 or newer, as scripts/setup-a100.sh requires
cd apps/worker && npm ci  # or: npm ci at the root, which links @unify/contracts
```

`apps/worker/.env` must hold `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
Nothing else is configurable at run time: provider, model tag, temperature,
timeouts and budgets are hardcoded in `src/config.ts` and recorded automatically
in each run's `env.json`. Do not edit `config.ts` to make a run succeed
(`docs/model-runtime.md`, "Rules that apply to all of it").

Check the serving stack before spending a model call:

```bash
curl -s http://127.0.0.1:11434/api/version
ollama list | grep inkling-2-mini:26b-a5b
nvidia-smi --query-gpu=name,memory.total,memory.used --format=csv
```

`env.json` records the Ollama version and the loaded blob digest, so the GPU
line is the only thing you need to save by hand.

## Choosing the criterion

Pick a criterion/commit pair that has already been verified, so the evidence is
already in the graph and the run does not trigger a repository clone. A pair
from the job history is the safe choice:

```sql
select criterion_node_id, base_commit, head_commit, state, enqueued_at
from verification_jobs
order by enqueued_at desc
limit 10;
```

A fresh pair works too, but enrichment (`analysisEnabled`) will clone the
repository and needs an `analysis_targets` row; without one the job fails
rather than guessing. That failure is a legitimate outcome, just not the one
these four items are about.

## Step 0 — stop the polling worker

A polling worker claims a queued job within one poll interval. If it is up, the
job is run by that process and `evidence:run` finds an empty queue.

```bash
sudo systemctl stop unify-worker        # if installed as a unit
# or Ctrl-C the `npm run dev --workspace @unify/worker` terminal from setup-a100.sh
```

The script also refuses to start when `systemctl is-active unify-worker` says it
is running. Leave Ollama and the web app alone — in degraded mode the web app is
part of what is being shown to survive.

## Capturing a run that already happened

A run is evidence once it is recorded, not once it is repeated. If the database
already holds a job that reached the gate — a smoke run, a demo, an earlier
real-model attempt — capture it rather than rerunning:

```bash
cd apps/worker
npm run evidence:run -- --job <job-uuid> --out ../../docs/evidence/<date>-<label>
```

No model call, no database write. `readback.json` carries the job, packet, pass
rows, verdict and finding; `env.json` marks `mode: "capture"` and lists the
caveats. Two checks decide whether the record still describes today's pipeline:
each pass's `promptHash` against `passPromptHash()`, and the recorded model
id/version/temperature against `config.ts`. A run does not record the commit
that produced it, so the evidence README must say that instead of implying one.

Capture covers §4.2 and gives §4.3 its input. It cannot cover §4.4: one run has
nothing to compare. A captured run also cannot stand in for a run on a dataset
case if its criterion was a fixture — check the criterion's `external_id`
before claiming otherwise.

## Run 1 — recorded real-model run, then hard gate 1
```bash
cd apps/worker
npm run evidence:run -- \
  --criterion <criterion-uuid> \
  --base  <40-char-sha> \
  --head  <40-char-sha> \
  --out   ../../docs/evidence/2026-12-01-verifier-baseline
```

Writes `env.json`, `run-output.txt`, `outcome.json`, `readback.json` and prints the
job, packet hash, per-pass stop reasons, verdict and gate outcome. The `--out`
directory must be new or empty.

Then demonstrate hard gate 1 on that run's own output:

```bash
npm run evidence:gate -- \
  --run ../../docs/evidence/2026-12-01-verifier-baseline \
  --out ../../docs/evidence/2026-12-01-verifier-baseline/gate-1
```

Three cases, each with the gate's full check list: the output replayed
unchanged, the same output with `evidence: []` and a decisive status, and the
output citing a span id the packet never contained. The middle case must come
back `REJECTED`, stored as `INSUFFICIENT_EVIDENCE` with zero citations. The
script exits non-zero if it does not.

**Say this in the evidence README:** the model output is real and recorded by
run 1; the gate cases replay it through the real `gate()`. Applicability inputs
are forced `true` so the demonstration isolates the citation checks. No model
call is made by `evidence:gate`, and no verdict from it is written anywhere.

If the model abstained in run 1 (`INSUFFICIENT_EVIDENCE`), the no-citations case
uses a decisive status with the recorded reason — that is stated in the output
and is the only synthetic part.

## Run 2 — hard gate 2, repeat agreement

Builds **one** packet and runs the loop against that object three times, then
passes the outputs to the real `repeatAgreement()`:

```bash
npm run evidence:agreement -- \
  --criterion <criterion-uuid> --base <sha> --head <sha> \
  --out ../../docs/evidence/2026-12-01-verifier-agreement
```

`runs.json` holds the shared `packetHash`/`promptHash`, every pass record, the
computed agreement, the modal `(status, sorted citations)` pair and the
threshold (0.95). Nothing is written to the graph: this measures serving
behaviour, so no verdict can reach the graph through it.

Exit 0 means agreement ≥ 95% and every run parsed. Exit 1 means either below the
threshold or a run produced no parseable output — both are findings about the
pinned configuration, not reasons to retry until green. First call on a cold
host pays model load; the durations are recorded, not excluded.

## Run 3 — degraded mode

**Done on 2026-12-01:** [`evidence/2026-12-01-verifier-degraded`](evidence/2026-12-01-verifier-degraded/README.md).
It was produced on a host that never had a model server at all, so the worker
saw a refused connection rather than a server that had been stopped — the same
failure, in its harshest form. The procedure stays here for a host where Ollama
is running and has to be taken away.

There are two ways to run it, and the assertion works for both:

- **Worker running** (the deployed service). Queue the criterion, let the
  service claim it — three seconds — then capture the finished job with
  `--job`. This records the process that runs in operation.
- **Worker stopped** (below). The script runs the job itself.

```bash
sudo systemctl stop ollama
curl -s -m 2 http://127.0.0.1:11434/api/version || echo "ollama down (expected)"

cd apps/worker
npm run evidence:run -- \
  --criterion <criterion-uuid> --base <sha> --head <sha> \
  --out ../../docs/evidence/<date>-verifier-degraded \
  --expect-unavailable
```

Expected shape, asserted by `--expect-unavailable` and written to
`degraded-checks.json`: job `succeeded` (not `failed`), `last_error` null, stop
reason `MODEL_UNAVAILABLE`, verdict `INSUFFICIENT_EVIDENCE`, exactly one pass,
zero citations.

Then show what survives without a model — none of it calls one:

```bash
cd ../..                      # repository root
npm test --workspace @unify/worker \
  2>&1 | tee docs/evidence/<date>-verifier-degraded/worker-tests.txt
```

Start the web app the same way it runs in the demo and record what it returns;
adjust the port to yours.

```bash
npm run dev --workspace @unify/web -- --hostname 127.0.0.1 --port 3100 &
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' http://127.0.0.1:3100/
```

Restart the model afterwards, and the worker when you are finished:

```bash
sudo systemctl start ollama
sudo systemctl start unify-worker
```

## What to commit

One directory per run under `docs/evidence/`, named for the date and the run,
each with a `README.md` in the shape of the existing ones: the exact command,
the commit, the host, what the run shows, and what it does not show. Then fill
the "Measurements" table in [`model-runtime.md`](model-runtime.md) — only rows
you have a run for, each with its command and a pointer to the output.

## Pitfalls, in the order they bite

- **A polling worker claims the job first.** Step 0 exists for this reason. The
  job still runs; the evidence directory just will not contain it
  (`not-claimed.json` says so).
- **Non-empty output directory.** Refused on purpose. Evidence is append-only:
  a second attempt gets a new directory, which is also how "the first attempt
  failed" stays visible.
- **Enrichment, not the model, is slow.** If the criterion's commits have no
  evidence in the graph, the worker clones the repository first. Reuse a pair
  from `verification_jobs`.
- **180-second timeout per call.** A cold 26B model can exceed it on the first
  call; the run then records `MODEL_UNAVAILABLE`. That is a finding about the
  host, not about the loop.
- **Temperature 0 is not a determinism guarantee.** That is the entire point of
  gate 2. Below 95% is the answer, not a failed attempt.
- **`*.log` is gitignored.** The scripts write `run-output.txt` because a
  `run.log` would silently never be committed; save any hand-captured output as
  `.txt` too.
