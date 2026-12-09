# UNIFY traceability matrix

Canonical, versioned mapping **requirement → design element → module → test case → demo step**
for UNIFY's own requirements — the artefact required by `TODO.md` §1.3 (last bullet),
`TODO.md` §5 (the traceability-matrix diagram row), proposal §22.5 ("traceability as a
process artifact") and worksheet §5 ("Requirement traceability"). It is also what makes
chapter 4's claim true:

> "The full matrix, including NFRs and evaluation scenarios, is maintained in the
> repository and regenerated at each gate."
> — `chapters/chapter4_requirements.tex`, §Requirements Traceability (since commit `33b00e7`)

Applied to UNIFY itself, it doubles as a worked example of the product capability the
project is building (requirement entities anchored to design and code, with provenance).

## Files

| File | What it is | Edited by |
|---|---|---|
| `traceability_matrix.csv` | **Canonical matrix.** One row per requirement: FR-01..FR-29 and NFR-01..NFR-14 (43 rows). This is the only file you edit by hand. | Abdullah maintains; Haaniah and Mishal feed their rows |
| `build_matrix.py` | Generator + validator. Reads the CSV, asserts the matrix is complete, and writes the two renderings below. | — |
| `traceability_matrix.md` | Generated readable rendering, grouped by requirement type, plus the worksheet §5 view and every row's notes. | generated — do not edit |
| `chapter4_table.tex` | Generated LaTeX `longtable` fragment with the same 43 rows, for `\input` from chapter 4. | generated — do not edit |

## Regenerating

```sh
python3 docs/traceability/build_matrix.py
```

Refresh **at every gate** — proposal §18.1 delivery gates and each evaluation-tag freeze
(`TODO.md` §7) — and commit the CSV **and** both generated files in the same commit, so
the CSV, the markdown and the LaTeX fragment can never disagree.

The script fails loudly (non-zero exit) if any of the following is true, so a dropped or
renumbered requirement cannot reach a gate unnoticed:

- the header is not exactly the 15 columns below;
- the file does not have exactly **43 data rows** (29 FR + 14 NFR);
- any `requirement_id` is duplicated, or the ID set differs from FR-01..FR-29 + NFR-01..NFR-14;
- any cell is empty (use `--` for a known gap, never an empty string);
- `status` is not one of `designed | implemented | partially_implemented | not_started`;
- `phase` is not one of `fyp1 | fyp2`;
- `requirement_type` disagrees with the prefix (`FR-` = functional, `NFR-` = non_functional);
- a `test_case` token is not one of T1..T11 (the scenarios defined in `TODO.md` §3.4);
- `demo_step` is not one of the tokens listed below.

Compile check for the LaTeX fragment (chapter 4 inputs it in §Requirements Traceability):

```sh
mkdir -p /tmp/trace-tex
cat > /tmp/trace-tex/wrapper.tex <<EOF
\documentclass{article}
\usepackage{longtable}
\usepackage{array}
\begin{document}
\input{/work/docs/traceability/chapter4_table}
\end{document}
EOF
docker run --rm -v "$PWD":/work:ro -v /tmp/trace-tex:/t -w /t texlive/texlive:latest-medium \
  pdflatex -interaction=nonstopmode -halt-on-error wrapper.tex
```

Last verified 2026-10-09, both under `texlive/texlive:latest-medium`, before the `phase`
column was added on 2026-11-30; the eight-column fragment has not been compiled:

- standalone: compiles with `-halt-on-error`, no errors, no overfull boxes, 9 pages;
- in context: `\input{../traceability/chapter4_table}` swapped in for the existing
  `tab:traceability` block in a throwaway copy of the full report builds to the same
  error set as the unmodified report (the only errors are pre-existing: chapters 1 and 3
  use `\toprule`/`\midrule`/`\bottomrule` without `\usepackage{booktabs}`, 84 undefined
  control sequences), the label resolves as Table 4.9 on printed page 41, and both ends
  of the table render correctly. This fragment needs only `longtable` + `array`, both
  already in `main.tex`.

## Columns

| Column | Meaning |
|---|---|
| `requirement_id` | ID **owned by chapter 4**: `FR-01..FR-29`, `NFR-01..NFR-14`. No other IDs may appear. |
| `requirement_title` | Short title. The requirement *text* of record is chapter 4's FR/NFR tables (which restate proposal §15.1/§15.2). |
| `source_proposal_ref` | Where the requirement comes from in `UNIFY Final Proposal v2 (Post Defense).docx`. FR-01..FR-21 = proposal §15.1 (same IDs); FR-22..FR-29 = their Rev. 3 sections (§22, §26, §23); NFRs = proposal §15.2 quality-attribute rows, which are **unnumbered** (see discrepancy D1). |
| `requirement_type` | `functional` / `non_functional`. |
| `design_element` | The design artefact that realises the requirement (ch5 sections, use cases UC-01..UC-06, ERD/domain-model constructs, named decisions). |
| `design_figure` | The report figure label (`fig:…`) that draws it, or the diagram file path for diagrams not yet wired into a chapter, or `--`. |
| `module` | For rows with code, the directory holding it. For `designed` rows, the planned package path or ch1 module name, or `--` — see discrepancy D11. |
| `code_artifact` | A real path in this repository, verified by inspection, or `--`. |
| `test_case` | T1..T11 from `TODO.md` §3.4 where the scenario applies, else `--`. A T-ID means "scenario defined", **not** "test passing" (D9). |
| `demo_step` | Provisional demo token, or `--` (D10). |
| `phase` | `fyp1` or `fyp2`: the delivery phase the row counts towards. See below. |
| `status` | See below. |
| `evidence_link` | A real path or commit hash backing the status (design artefact for `designed`, code path + commit for `implemented` and `partially_implemented`; FR-16 cites a path only, as its code postdates `96cd206`). Never invented. |
| `owner` | Full name; FR owners come from chapter 4's owner column (A/H/M), NFR owners are derived (D12). |
| `notes` | Why a cell is `--`, what is missing for `partially_implemented`, and every inherited/agreed mapping. |

### Phase and the completion denominator

Phase follows the iteration gates in Chapter 10: Iterations 1 and 2 are FYP-1 and
Iterations 3 and 4 are FYP-2, so a row accepted on a provisional numeric target finalised with
evidence is `fyp2`. FR-22, FR-23, FR-24, FR-26, FR-27, NFR-07, NFR-12 and NFR-13
are `fyp2`; the other 35 rows (24 FR and 11 NFR) are `fyp1` (FR-29 moved to `fyp1` on
2026-12-05, having been built in `a650f01`). Phase and status are
independent. A completion figure must name its denominator: an FYP-1 figure is over the
35 `fyp1` rows. The generator prints the status counts per phase.

### Status vocabulary (and what backs it)

| Value | Meaning |
|---|---|
| `implemented` | The acceptance check in ch4 §Acceptance Criteria passes on code in this repository, shown by a test that was run. 12 rows: FR-01, FR-02, FR-07, FR-08, FR-09, FR-10, FR-14, FR-15, FR-18, FR-29, NFR-01, NFR-04. |
| `partially_implemented` | Code for the requirement exists, but its acceptance check does not pass in full, or the repository does not show that it does. 22 rows; each note names the files or tests and what is missing. |
| `designed` | Committed design exists (ch4/ch5 + a diagram or use case); no code implements the requirement. 9 rows. |
| `not_started` | Neither design nor code. Currently zero rows — every requirement has at least its ch4 statement and acceptance check. |

Honesty rule: **an `implemented`/`partially_implemented` claim must be reproducible by a
command**. The statuses were restated on 2026-11-30 against `96cd206` plus the R03
corrections, uncommitted at that date, with these commands:

```sh
npm run test:contracts                    # → 123 passed
npm test --workspace @unify/web           # → 209 passed
npm test --workspace @unify/worker        # → 120 passed
test -f docker-compose.yml || echo absent # → absent (NFR-08)
```

The web tests use an in-memory database stand-in, and the verifier tests a stub model. No
live provider, live database or real model run is behind any status.

The notes for FR-05 and FR-12 to FR-16 were updated on 2026-12-01 against `7beb47e`
(`npm test --workspace @unify/web` → 243 passed). No status changed.

FR-01, FR-07, FR-09, FR-14, FR-15 and FR-18 were marked `implemented` on 2026-12-05
against `f33f588` (contracts 123, web 292, worker 135 passed). The team's readings for
FR-07, FR-09 and FR-14 are in those rows' notes and in
`docs/evidence/2026-12-05-acceptance-tests/`.

FR-02 and NFR-01 were marked `implemented` on 2026-12-05 against `ee6f1aa`, on the
end-to-end scenarios (16 of 16 on a local Supabase; contracts 123, web 299, worker 136).

FR-29 was restated on 2026-12-05 against `abaf1d3` (contracts 123, web 254, worker 121
passed).

## Worksheet §5 mapping

`FYP1 Mid Pre-Evaluation Student Worksheet.docx` §5 asks for six columns. All six are in
this matrix; the extra columns carry what `TODO.md` §1.3/§5 and proposal §22.5 require
(proposal reference, type, evidence link, notes). The generated markdown contains a
ready-to-paste **"Worksheet §5 view"** table with exactly those six columns.

| Worksheet §5 column | Matrix column(s) |
|---|---|
| Requirement (ID) | `requirement_id` |
| Design element (diagram/component) | `design_element` + `design_figure` |
| Implementation (path/function/module) | `module` + `code_artifact` |
| Test or validation (test/result) | `test_case` + `status` (+ `evidence_link`) |
| Demo step | `demo_step` |
| Owner | `owner` |

## Discrepancy register (proposal ↔ chapter 4 ↔ TODO ↔ worksheet)

Recorded rather than silently resolved; rows needing a human decision are marked **[decide]**.
Decided on 1 December 2026. **D2** is closed: chapter 4's grouped table was replaced by the
generated fragment, so the five omitted FRs are covered. **D1** is decided: the report states
that the NFR numbering is its own. **D3** is decided: the inherited T-mappings are re-derived
by Mishal, with a dash where no T1-T11 scenario applies. **D5** is decided: repository-level
stands and the report carries the correction note. **D10** is retargeted to the FYP-1 final
evaluation's demo script, not the mid-evaluation one. **D3**, **D8** and **D12** are closed:
Mishal re-derived the inherited T-mappings (`FR-05`, `FR-07`, `FR-08`, `FR-09`, `FR-11` -> `--`;
`FR-29` -> `T5`), updated `fig:anchor` from `FR-07` to `EX-01`, and confirmed all 14 derived
non-functional owners.

- **D1 — NFR numbering exists only in ch4.** Proposal §15.2 is an *unnumbered*
  "Quality attribute / Measurable target" table with 11 rows; chapter 4 numbers
  **NFR-01..NFR-14** (14). The matrix uses ch4's IDs (they are the canonical list) and
  records the proposal row per NFR in `source_proposal_ref`. Two ch4 NFRs have no §15.2
  row at all: NFR-04 (graceful degradation → proposal §14 + §24.2 fallbacks) and NFR-06
  (intervention/prompt metrics → proposal §23.2). **Decided:** the report says the NFR
  numbering is its own (chapter 4, §Non-Functional Requirements).
- **D2 — chapter 4's traceability table omits five FRs.** Its `tab:traceability` covers
  FR-01..FR-18 and FR-22..FR-25, FR-28, FR-29 but **not FR-19, FR-20, FR-21, FR-26,
  FR-27**. This matrix includes them (43 rows, no gaps). Their `module` cells are derived:
  FR-19 → `conflicts/`, FR-26 and FR-27 → `analyser/` (from the group headings in ch4
  §Functional Requirements); FR-20 and FR-21 → `--` because no planned package exists for
  label/split handling or export. **Closed:** ch4's grouped table was replaced by the
  generated fragment, which covers the five FRs.
- **D3 — grouped rows vs one row per requirement.** ch4 groups FRs ("FR-07 to 11 → T10",
  "FR-01, 02 → T7, T8", …). This matrix inherits those exact T-mappings per row instead of
  re-deriving them; the inherited ones are called out in `notes` (e.g. FR-07's tie to T10
  is weak — T10 really exercises FR-10). **Closed:** Mishal re-derived the inherited
  T-mappings in `traceability_matrix.csv`, setting `FR-05`, `FR-07`, `FR-08`, `FR-09`, and
  `FR-11` to `--` (and `FR-29` to `T5`).
- **D4 — columns ch4's table does not have.** ch4's table has 4 columns (FR, design
  element, module, test scenario). The matrix adds proposal reference, figure, code
  artefact, demo step, status, evidence, owner and notes — required by worksheet §5 and
  TODO §5 ("→ demo step"). Not a contradiction, a superset.
- **D5 — FR-20 wording differs.** Proposal §15.1: "respecting the **project-level** data
  split"; ch4: "respecting the **repository-level** data split"; dataset README: "splits
  are by repository, never by example". The matrix follows ch4's wording (it matches the
  dataset protocol). **Decided:** repository-level stands, and the report carries the
  correction note (a footnote on FR-20 in chapter 4). The submitted proposal is not edited.
- **D6 — TODO text is stale.** TODO §1.3 and §5 now record the matrix as done, but §5 still
  counts "14 **[decide]** discrepancies"; six were marked. §5 also suggests swapping the
  generated fragment into ch4, which has been done. For the TODO owner.
- **D7 — worksheet columns.** Worksheet §5 specifies 6 columns; the task schema specifies
  14. The 14 are a strict superset (mapping above), so both are satisfied; if the group
  prefers the worksheet's exact 6, the markdown's "Worksheet §5 view" is the paste-in.
- **D8 — figure label collision.** `fig:anchor` previously carried an invented illustrative
  **FR-07** label that collided with the real FR-07. **Closed:** updated `diagrams/anchor-reanchoring.tex`
  to `EX-01`.
- **D9 — T1..T11 are mostly not run as scenarios.** TODO §3.4 ticks only T10
  (`apps/worker/test/e2e-gate.test.ts`). A `test_case` cell means "scenario specified", not
  "test passing"; a row's note names the tests that do run.
- **D10 — demo steps are provisional.** No final-evaluation demo script exists. The
  mid-evaluation worksheet's §4 "Live demonstration plan" (the `.md` copy) numbers six
  steps, which the matrix does not cite. It uses three descriptive tokens derived from
  TODO §7's run-through and the demo protocol §2 phases — `demo-normal`, `demo-failure` (plus
  `demo-edge`/`demo-evidence`/`demo-boundaries` accepted by the validator) — on 7 rows:
  FR-04, FR-06, FR-11, FR-17 (normal chain) and FR-02, FR-10, FR-15 (the two failure cases
  TODO §7 names: fabricated citation downgraded; duplicate event → no duplicate finding).
  **Retargeted:** when the FYP-1 final evaluation's demo script (not the mid-evaluation
  one) numbers its steps, replace the tokens here.
- **D11 — planned package names were never created.** The code lives under `apps/web`,
  `apps/worker`, `packages/contracts` and `supabase/migrations`, not under ch4's
  `ingestion/`, `store/`, `verify/` and the rest. Rows with code now name the real path; a
  `designed` row's module is still a plan.
- **D12 — NFR owners are derived.** ch4's owner column exists only for FRs. NFR owners
  come from proposal §16 (technical ownership), TODO §1.1 and TODO §4; each is flagged in
  `notes`. **Closed:** Mishal confirmed all 14 derived NFR owners.
- **D13 — unwired diagrams have no figure label.** *Resolved (6 December).* Haaniah's
  three diagrams (`05_ingestion_sequence.tex`, `06_state_machines.tex`,
  `11_deployment.tex`) are now `\input` in Appendix F as Figures F.1–F.3, and the rows
  that used to cite the file path with "(unwired)" now cite `F.1`, `F.2` and `F.3`.
- **D14 — statuses vs ch4's acceptance table.** `implemented` here means the check passes in
  the test suite on the working tree. ch4 accepts a requirement only on the evaluation
  commit, which is not yet frozen, so FR-08 and FR-10 must be re-run at that commit.

## Known gaps (`--` cells)

Every `--` is explained in that row's `notes`; the totals are printed by `build_matrix.py`
on each run. Current counts out of 43 rows:

| Column | `--` rows | Why |
|---|---|---|
| `design_figure` | 4 | FR-26 (comment–code contradiction), NFR-03 (dispatch equivalence), NFR-06 (metrics), NFR-07 (latency) — no diagram covers them. |
| `module` | 3 | NFR-06, NFR-07 (not a single module); NFR-08 (deployment/infrastructure, not code). |
| `code_artifact` | 9 | The `designed` rows. |
| `test_case` | 26 | No T1..T11 scenario applies (17 rows have a scenario). |
| `demo_step` | 36 | Not in the normal/failure demo path described by TODO §7. |
| `evidence_link` | 0 | Every row points at a real design artefact, code path or dataset file. |

## Maintenance

Abdullah Amin maintains the matrix; Haaniah Ismail and Mishal Fatima feed their rows
(TODO §5: "*Abdullah maintains, all three feed*"). Changes go into the CSV only, then the
generator is re-run before the commit that closes a gate.
