# NFR-03 on real pull requests, 6 December 2026

The open pull requests of the three pilot repositories (RHF, EXC, MAN) as
`gh pr list --state open --limit 60 --json number,title,files` returned them that day:
`react-hook-form.json` (5), `excalidraw.json` (60), `mantine.json` (60). Loaded as
`pull_request` deliveries into one workspace each by
`apps/web/src/scenarios/real-prs.scenario.ts` (local Supabase), then the two ways of finding
overlapping pairs (incremental from each pull request, full rescan) compared.
Output: `run-output.txt`.

| Repository | Pull requests | Overlapping pairs (full / incremental) | Agreement |
|---|---|---|---|
| react-hook-form | 5 | 6 / 6 | 100% |
| excalidraw | 60 | 53 / 53 | 100% |
| mantine | 60 | 23 / 23 | 100% |

**125 real pull requests, 82 pairs, 100% agreement** (threshold 99%). The overlaps are
plausible: e.g. 11 of the 60 excalidraw pull requests change `packages/excalidraw/components/App.tsx`.

Limits. `gh` lists the first 100 files per pull request, the GitHub API stub in the
scenario stands for the live `/pulls/{n}/files` call, no pull request tracks a Jira ticket
here (so the shared-ticket exclusion is not exercised), and agreement between the two modes
says nothing about whether the 82 pairs are *useful* findings: precision is not measured.
