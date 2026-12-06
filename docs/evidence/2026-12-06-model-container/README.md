# Model container wired to the worker, 6 December 2026

`docker-compose.model.yml` puts the worker in the model container's network namespace, so the
worker's hardcoded Ollama address (`127.0.0.1:11434`, `apps/worker/src/model/ollama.ts`) is
true without a code change; `docker-compose.gpu.yml` adds NVIDIA GPU access. Run on a Windows
laptop (no usable GPU) with Docker Desktop 29.8.2, on top of `main` at `87d1675`.

```
docker compose -f docker-compose.yml -f docker-compose.model.yml --profile model up -d
```

**Not the pinned model.** `qwen2.5:0.5b` (397 MB) was pulled into the container and copied to
the pinned tag with `ollama cp`, so the tag the worker asks for resolves. Its replies say
nothing about `inkling-2-mini:26b-a5b`. This shows the wiring and the network path only.

| Check | Result |
|---|---|
| Stack up with the `model` profile | database, auth, REST, gateway, web, worker and Ollama all up |
| From inside the worker container, `GET 127.0.0.1:11434/api/version` and `/api/tags` | Ollama 0.40.21; tags `inkling-2-mini:26b-a5b`, `qwen2.5:0.5b` |
| From the same container, `gateway:54321/health` | `ok` (the worker still reaches the rest of the stack by service name) |
| `POST /api/generate` to the pinned tag from the worker container, temperature 0 | replied "Ok." in 3 tokens |
| Packet capture in the model container's namespace during that call (`destinations.txt`) | loopback and the Compose network (`172.20.0.x`) only; no external address |

Not shown: a verification job end to end through the worker's own client with this model, the
pinned model, a GPU, or latency and memory. The capture covers one call, so it shows where model
traffic goes, not that nothing else ever leaves.
