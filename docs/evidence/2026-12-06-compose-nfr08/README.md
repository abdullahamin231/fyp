# Single-host Docker Compose, NFR-08, 6 December 2026

**Built after the evaluated build `3da387c`; uncommitted when written.** Windows 11
laptop, Docker Desktop 29.8.2. Files: `docker-compose.yml`, `deploy/compose/`
(`nginx.conf`, `migrate.sh`, `roles.sql`, `env.example`), `apps/web/Dockerfile`,
`apps/worker/Dockerfile`, `.dockerignore`.

Services: Postgres (Supabase image), GoTrue, PostgREST, an nginx gateway giving the
browser and the server one address (`/rest/v1`, `/auth/v1`), a one-shot `migrate`
service (all 40 migration files, recorded so a second `up` skips them), the web
application and the worker. Ollama is a separate `model` profile (GPU needed).

| Measurement | Result |
|---|---|
| First build, images not yet built (npm ci, `next build`) | 18 min 45 s (includes pulls of the Supabase images the CLI had already cached, so a truly clean host takes longer) |
| `down -v` then `up -d`, images present, empty database | **25 s** to every service up, migrate exited 0, gateway, auth and database healthy |
| Smoke: web `/login` | HTTP 200 (`web-check.txt`); API returns the three seeded rules (`api-rules.json`) |
| Smoke: scenario suite against the stack, worker stopped | **24 of 24 pass** (`smoke-scenarios.txt`) |

A finding while measuring: with the worker **running**, 2 of the 24 (the two T7
late-delivery tests) fail (`smoke-scenarios-with-worker-running.txt`), because the
worker claims the queued verification jobs and writes abstention findings
(`MODEL_UNAVAILABLE`, no model server) into the workspace the test is comparing. That is
the system working, not a defect in it; the scenario assumes nothing else writes.

Not shown: a truly clean host (no cached images, no cached pulls), the model
container wired to the worker (the worker addresses Ollama at `127.0.0.1:11434`, a
constant in `apps/worker/src/model/ollama.ts`), provider OAuth callbacks (need a public
URL), and the demo secrets in `env.example` are unsafe for anything reachable from a
network. The first failed attempt (auth could not log in because the image creates
service roles without passwords; `roles.sql` fixes it) is why the file exists.

## Addendum: a gateway defect found by the real-pull-request run

Loading 60 real pull requests through the stack failed with 502 from the gateway
(`upstream sent too big header`): PostgREST echoes the request URL in a response header and the
application sends long `in.(...)` filters. `deploy/compose/nginx.conf` now sets larger header
buffers. After the fix the whole scenario directory, including the three real-pull-request
tests, passes against the stack: **28 of 28** (worker stopped).
