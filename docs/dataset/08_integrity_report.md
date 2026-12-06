# Integrity report — UNIFY pilot-0.1

Cases checked: 15 · checks run: 138 · failures: 11

Recorded 5 December 2026 and re-checked statically on 6 December 2026.
**127 of 138 checks pass.** All 11 failures are
the `test log present` check: the referenced logs live in the constructor's
`_constructor_only/` package, which is not committed, so the reference does not
resolve in a clone of the repository. No other check fails. This supersedes the
earlier 0-failure table, which was produced while those logs were present
locally.

| Case | Checks | Result | Failures |
|---|---|---|---|
| P01 | 10 | FAIL | test log present (test_logs/P01.log) |
| P02 | 10 | FAIL | test log present (test_logs/P02.log) |
| P03 | 9 | FAIL | test log present (test_logs/P03.log) |
| P04 | 10 | FAIL | test log present (test_logs/P04.log) |
| P05 | 9 | FAIL | test log present (test_logs/P05.log) |
| P06 | 9 | PASS |  |
| P07 | 9 | FAIL | test log present (test_logs/P07.log) |
| P08 | 9 | FAIL | test log present (test_logs/P08.log) |
| P09 | 9 | FAIL | test log present (test_logs/P09.log) |
| P10 | 9 | PASS |  |
| P11 | 8 | PASS |  |
| P12 | 9 | FAIL | test log present (test_logs/P12.log) |
| P13 | 10 | FAIL | test log present (test_logs/P13.log) |
| P14 | 10 | FAIL | test log present (test_logs/P14.log) |
| P15 | 8 | PASS |  |

Checks per case: required fields; base/head SHA resolve; head patch SHA-256 and clean apply; each candidate span's file exists at the evaluated head, line range in bounds, content hash unchanged; referenced test logs exist; no label/origin leak in the annotator packet; secret scan.

## Resolving the 11 failures

The 11 failures are a provenance problem, not a case-data problem: the packets
reference `test_logs/Pxx.log`, but the logs were generated into the
constructor-only work folder and were never committed. To clear them, either

- commit the permitted logs under `04_cases/test_logs/` (they contain test
  output only, no source or secrets), or
- change each packet's `test_evidence.test_runs[].log` to `null` and record in
  the case notes that the log is held by the constructor, then regenerate this
  report.

Regenerate with `python tools/check_integrity.py . <repos>` from a clone with the
three repositories checked out at the SHAs the packets name.

Not yet checked (pilot): duplicate detection across splits (no splits frozen yet); checksum manifest of frozen cases (cases are not frozen).
