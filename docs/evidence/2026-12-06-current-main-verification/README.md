# Fresh-clone verification of current `main`, 6 December 2026

Cloned afresh from GitHub at `87d1675a576ab3c48e73d8385c927fb93f008336` (`sha.txt`, the merge of
pull request 85). Windows 11, Node v24.21.0, npm 11.19.0, Docker Desktop 29.8.2, Supabase CLI
3.5.0. Run by AI-assisted tooling on a team member's machine, with the npm cache and container
images already present: **not an independent reproduction.** This supersedes the 5 December
results (`../2026-12-05-fresh-clone/`, build `3da387c`) for the questions below; the older run
keeps its own date and commit.

| Step | Result | Log |
|---|---|---|
| `npm ci` | 1 min 15 s | `install.txt` |
| `npm run build:contracts` | pass | `build-contracts.txt` |
| Typecheck worker, typecheck web | pass | `typecheck-*.txt` |
| Web lint | pass | `lint-web.txt` |
| Contracts, worker, web tests | 123 + 136 + 310 = **569 of 569** | `test-*.txt` |
| Web production build, no Supabase settings | pass | `build-web.txt` |
| Scenarios, local Supabase, stand-in vendors | **28 of 28** (T1 to T9, T11, NFR-06, three real-pull-request files) | `scenarios.txt` |
| Analyser on the 15 pilot cases | files 29/29, changed spans 16/17, unchanged 30/30, tests 14/14; symbol spans 11/11 and 21/21 | `analyse.txt` |

The count rose from 564 to 569 with the Rule 3 and NFR-06 unit tests.

**Analyser time.** Median 1.4 s, maximum 15.6 s over 15 cases; at n = 15 the p95 by nearest
rank is the maximum, 15.6 s, against the 60 s target. The 5 December run gave 1.03 s and 10.8 s
on the same machine, so the two are run-to-run variation, not a trend. It is analyser time only;
model inference is not included.

## Dry run of the manual's local Supabase route

Followed from the user manual in a clean directory (`manual-supabase-start.txt`):
`supabase init`, copy the migrations, `supabase start` with the unused services excluded
(29 s, 40 of 40 migration files applied), `supabase status -o env`, then the two `.env` files
and `npm run dev` for the web application and the worker. Results: web `/login` HTTP 200 and `/`
HTTP 307 (redirect to sign-in); the worker logged `worker started`.

**A defect found in the manual and fixed:** the documented `cp .../supabase/migrations/*.sql
supabase/migrations/` fails with "target is not a directory", because the current CLI's
`supabase init` does not create `supabase/migrations`. A `mkdir -p supabase/migrations` is needed
first. (The first dry run of 6 December missed it because the scratch project had been created
earlier with the directory present.)

## Not shown

A second person following the steps; a provider-originated event; the pinned model;
a host with no cached images.
