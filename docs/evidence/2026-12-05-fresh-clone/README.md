# Fresh-clone checks, 5 December 2026

Fresh clone from GitHub at `3da387c`. Windows 11, Node v24.21.0, npm 11.19.0.
Run with Claude Code on a team member's machine, with the npm cache and container
images already present. This is not an independent reproduction.

`summary.txt` lists exit codes. `build-web.txt` is the web build with no
configuration. `analyse.txt` is `analyse:evaluate -- --clones <dir> --fetch`.
`scenarios.txt` is the end-to-end run on an empty local Supabase (see
`apps/web/src/scenarios/README.md`).

Also run, output not saved here: the three typechecks (pass), `npm audit` and
`npm audit --omit=dev` (no advisories).

## Earlier run at `ae86d6d`

The first fresh clone failed the web build without configuration
(`before-fix-build-web.txt`, D-21), `pytest` in the since-removed `unify_poc/`
could not collect (D-01), and `npm audit` reported 12 advisories (8 moderate,
1 high, 3 critical).
