# gate-selftest — the scorer's own regression suite

The eval lab trusts `scripts/check-coverage.mjs` as its judge. This folder is why
that trust is earned: every parser trap found during the five review rounds
(2026-07-14/15) is pinned here as a case with expected output.

Run from the repo root:

```bash
node eval/gate-selftest/run.mjs
```

All green = the scorer still catches everything it ever caught. Run it before
trusting any gate change, and in CI.

| Case | Pins |
|---|---|
| 01-gauntlet | 11 assert/abort sites through every parser trap: comma-in-condition, trailing comments, `//` and `)` inside string literals, three multiline styles, inline-comment abort. One true unpaired (E_LOCKED), exit 1. |
| 02-wildcard-no-inflate | A bare `#[expected_failure]` is reported as unscoped and does NOT inflate coverage. |
| 03-disabled-test-ignored | A commented-out `#[expected_failure(...)]` attribute does not count as coverage. |
| 04-shared-code-warning | Two functions sharing one abort code → the shared-code warning fires. |
| 05-known-tail-one-line | Two asserts on one line. `assert!(a, E1); assert!(b, E2);` counts both. |
| 06-survivor-classify | The `classify.mjs` pure function: redundant drop-assert pair → suspected-equivalent evidence; solo survivors → no evidence; zero survivors → empty. |
| 07-scope-filter | The `--scope` flag: mutations only applied to target files, non-target files untouched in Layer 2. |
| 08-baseline-zero-tests | Baseline 0-tests warning: `--mutate` on an empty tests dir must warn and exit 1, not silently pass. |
| 09-scope-pure-fn | The `scope-filter.mjs` pure function: only files ending with scope entries pass through. |
| 10-testability-check | Testability pre-flight: modules with CoinMetadata + no `#[test_only]` warn; modules with constructors pass. |
| 11-lint-rules | Nine of the lint rules (MOV-001, MOV-002, MOV-003, MOV-004, MOV-005, MOV-006, MOV-008, MOV-011, MOV-012; MOV-013 is pinned by case 23): synthetic Move source, no sui needed. Pins positive detection, false-positive suppression, and test-function skip for each rule. |
| 12-mov001-exemptions | MOV-001's name-based exemption list (`init`, `test_*`, `*_test`, `testing`, `destroy`) is pinned exactly — nothing else stops it from being widened or narrowed by accident, and a widened list is a silent gate bypass. Also pins that the exemption is name-based: `init` is skipped whatever it does. |
| 13-lint-endtoend | Case 11 covers each rule's `check()` directly, not what's around it. This spawns the real CLI twice — once against a tree with a HIGH finding, once against a clean tree — and asserts the exit code both ways, covering `lint.mjs`'s rule discovery/count and `check-coverage.mjs`'s severity-to-exit mapping. |
| 27-every-abort-counted | Every abort site counted, not only the first per line: two aborts on one line (braced, flat), `abort(E)`, a code on the next line, an abort in an assert's arguments, a module-qualified code, a string over two lines, an assert after a block label. Not sites: a bare `abort` (also before `else`), strings, comments, `abort_code`, `aborts(`, `will_abort(`, an assert inside another assert's arguments. Pins 15 sites, 2 paired by the test. |
| 28-mov005-statement-start | MOV-005 judges the statement a call belongs to, not its row. Fires once, at the call's own row, for a call that stands alone: a `_`-named `let` (`_`, `_ok`, `mut _ok`, typed, call on the next row), `_ = call`, a call before or after an operator, a call in a group after an operator or `!`, a parenthesised statement, a call after an `if` (same row or the row above) or an `else`, one inside a macro lambda. Silent when the value is bound, returned, assigned, an argument, a condition or a tail value; for a plain, tuple or struct `let`; as a guard before `abort`, `return`, `break` or `continue`; in strings and comments. 29 of its assertions fail on the line-based rule. |
| 29-test-only-not-counted | Layer 1 leaves sites in test-only code out of the score and says how many. An exemption ends at its own item, never at the next one. Attributes in comments and strings, `allow(lint(test_only))`, a bare `expected_failure` and `ext(test)` are not test attributes. A folder whose every site is test-only reads n/a, not 100 percent. Pins 29 source shapes, `--scope`, and the printed line. |
| 30-nested-block-comments | Block comments nest in Move: a `/*` inside a comment opens a level, and the comment ends at the `*/` that closes the outermost one. Sites after a nested comment count; a site inside the outer comment does not. A comment opener inside a string opens nothing, and a string that never closes ends at its row, so later rows still count. Pins 5 source shapes and the unterminated check. |

## Known limitations

- **Multi-line attributes** — `#[expected_failure(...)]` split across lines is not detected. Keep attributes on one line.
- **Mutation testing** requires `sui` CLI installed locally. Layer 1 (assert pairing) works anywhere.
- **Abort code pairing** is by error constant name, not by which function throws it. If two functions use the same error constant, one test covers both — the checker warns about this but does not flag it as unpaired.

What this does **not** prove: Layer 2 (`--mutate`) behavior — that path needs a
real `sui` CLI and is field-verified separately (see the review thread record).
