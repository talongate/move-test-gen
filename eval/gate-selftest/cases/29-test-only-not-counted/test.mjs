#!/usr/bin/env node
/**
 * Layer 1 leaves test-only code out of the score, and says how many it left out.
 * Each row is one source file: the sites the score must count, and the number
 * it must leave out. The tests folder is empty, so every counted site is unpaired.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { join, dirname } from 'path';
import { tmpdir } from 'os';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const GATE = join(here, '..', '..', '..', '..', 'scripts', 'check-coverage.mjs');

const errs = [];
const assert = (label, cond) => { if (!cond) errs.push(label); };

function runGate(files, extra = []) {
  const root = mkdtempSync(join(tmpdir(), 'mc-t29-'));
  try {
    const src = join(root, 'sources');
    const tests = join(root, 'tests');
    mkdirSync(src);
    mkdirSync(tests);
    for (const [name, text] of Object.entries(files)) writeFileSync(join(src, name), text);
    const r = spawnSync(process.execPath, [GATE, src, tests, '--json', '-', ...extra], { encoding: 'utf8', timeout: 30000 });
    const out = r.stdout || '';
    let report = null;
    const at = out.lastIndexOf('\n{\n');
    try { if (at >= 0) report = JSON.parse(out.slice(at)); } catch { report = null; }
    return { status: r.status, out, report };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// [label, source, codes the score counts, sites left out as test-only]
const ROWS = [
  ['a test_only fun ends at its brace; the next fun counts',
    'module d::m {\n    #[test_only]\n    fun helper(v: u64) { assert!(v > 0, ETestHelper); }\n    public fun f(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 1],
  ['the attribute and the item over several rows are left out, the site on the next row counts',
    'module d::m {\n    #[\n        test_only\n    ]\n    fun helper(v: u64) {\n        assert!(\n            v > 0,\n            EMultiRowHelper,\n        );\n    }\n    public fun f(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 1],
  ['attributes stacked before and after the test attribute belong to the one item',
    'module d::m {\n    #[allow(unused_variable)]\n    #[test_only]\n    #[expected_failure]\n    fun helper(v: u64) { assert!(v > 0, EStacked); }\n    public fun f(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 1],
  ['a test attribute after an allow attribute, on the same row as its fun',
    'module d::m {\n    #[allow(unused)] #[test] fun helper(v: u64) { assert!(v > 0, EStackedRow); }\n    public fun f(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 1],
  ['the names test, random_test and mode(test) are test attributes',
    'module d::m {\n    #[test]\n    fun a(v: u64) { assert!(v > 0, ETestName); }\n    #[random_test]\n    fun b(v: u64) { assert!(v > 0, ERandomName); }\n    #[mode(test)]\n    fun c(v: u64) { assert!(v > 0, EModeName); }\n    public fun f(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 3],
  ['allow(lint(test_only)), a bare expected_failure, ext(test) and a string in an attribute are not test attributes',
    'module d::m {\n    #[allow(lint(test_only))]\n    fun a(v: u64) { assert!(v > 0, EAllowLint); }\n    #[expected_failure]\n    fun b(v: u64) { assert!(v > 0, EBareExpected); }\n    #[ext(test)]\n    fun c(v: u64) { assert!(v > 0, EExtTest); }\n    #[ext(note = "test_only")]\n    fun d(v: u64) { assert!(v > 0, EExtString); }\n}\n',
    ['EAllowLint', 'EBareExpected', 'EExtTest', 'EExtString'], 0],
  ['a test_only use ends at its semicolon; the next fun, also on its row, counts',
    'module d::m {\n    #[test_only]\n    use std::debug;\n    fun f(v: u64) { assert!(v > 0, EAfterUse); }\n    #[test_only] use std::bcs; fun g(v: u64) { assert!(v > 1, ESameRow); }\n}\n',
    ['EAfterUse', 'ESameRow'], 0],
  ['a test_only const, native fun and positional struct end at their semicolon',
    'module d::m {\n    #[test_only]\n    const K: u64 = 1;\n    #[test_only]\n    native fun n(v: u64): u64;\n    #[test_only]\n    public struct P(u64) has drop;\n    public fun f(v: u64) { assert!(v > 1, EAfterItems); }\n}\n',
    ['EAfterItems'], 0],
  ['a test_only module with braces is left out, the next module counts',
    '#[test_only]\nmodule d::tests {\n    fun helper(v: u64) { assert!(v > 0, EBlockModule); }\n}\nmodule d::real {\n    public fun f(v: u64) { assert!(v > 1, EAfterBlockModule); }\n}\n',
    ['EAfterBlockModule'], 1],
  ['a label-form test_only module covers its members up to the end of the file',
    '#[test_only]\nmodule d::tests;\nfun helper(v: u64) { assert!(v > 0, ELabelRest); }\nfun other(v: u64) { assert!(v > 1, ELabelRestTwo); }\n',
    [], 2],
  ['two items on one row are judged apart',
    'module d::m {\n    #[test_only] fun h(v: u64) { assert!(v > 0, E1); } public fun f(v: u64) { assert!(v > 1, E2); }\n}\n',
    ['E2'], 1],
  ['a site before a test_only item on the same row counts, the item is left out',
    'module d::m {\n    public fun a(v: u64) { assert!(v > 0, EBeforeSameRow); } #[test_only] fun h(v: u64) { assert!(v > 0, EHelperSameRow); }\n}\n',
    ['EBeforeSameRow'], 1],
  ['a test_only item between plain items: the plain items on both sides count',
    'module d::m {\n    public fun a(v: u64) { assert!(v > 0, EBefore); }\n    #[test_only]\n    fun h(v: u64) { assert!(v > 0, EHelperMid); }\n    public fun b(v: u64) { assert!(v > 0, EAfter); }\n}\n',
    ['EBefore', 'EAfter'], 1],
  ['an abort in a test_only item is a site too, and is left out',
    'module d::m {\n    #[test_only]\n    fun h(v: u64) { if (v > 0) abort EAbortHelper }\n    public fun f(v: u64) { if (v > 1) abort EAbortReal }\n}\n',
    ['EAbortReal'], 1],
  ['an attribute in a line comment, in a block comment or in a string is nothing',
    'module d::m {\n    // #[test_only]\n    fun a(v: u64) { assert!(v > 0, ELineComment); }\n    /* #[test_only] */\n    fun b(v: u64) { assert!(v > 0, EBlockComment); }\n    const NOTE: vector<u8> = b"#[test_only]";\n    fun c(v: u64) { assert!(v > 0, EStringAttr); }\n}\n',
    ['ELineComment', 'EBlockComment', 'EStringAttr'], 0],
  ['a test_only module keeps its nested blocks inside it; the site after them, and the plain module after, count',
    'module d::m {\n    public fun a(v: u64) { assert!(v > 0, EPlainFirst); }\n}\n#[test_only]\nmodule d::tests {\n    fun h(v: u64) { if (v > 0) { v; } }\n    fun k(v: u64) { assert!(v > 0, ENestedLeft); }\n}\nmodule d::after {\n    public fun b(v: u64) { assert!(v > 0, EAfterNested); }\n}\n',
    ['EPlainFirst', 'EAfterNested'], 1],
  ['every site test_only: nothing to score, and the report does not read 100 percent',
    'module d::m {\n    #[test_only]\n    fun h(v: u64) { assert!(v > 0, EOnlyHelper); }\n}\n',
    [], 1],
  ['no assert site at all: the existing n/a line, and no skipped line',
    'module d::m {\n    fun f(v: u64) { v; }\n}\n',
    [], 0],
  ['a test_only positional struct with no abilities ends at its parenthesis; the fun after it counts',
    'module d::m {\n    #[test_only]\n    public struct TestKey()\n\n    public fun withdraw(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 0],
  ['a test_only positional struct with abilities before its fields ends at its parenthesis; the fun after it counts',
    'module d::m {\n    #[test_only]\n    public struct P has drop (u64)\n    public fun f(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 0],
  ['a test_only module label stops at the next module; the real module after it counts',
    '#[test_only]\nmodule d::t;\nfun h(v: u64) { assert!(v > 0, EHelp); }\n\nmodule d::real {\n    public fun withdraw(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 1],
  ['a test_only module label stops before an attributed module; the module after its attribute counts',
    '#[test_only]\nmodule d::t;\nfun h(v: u64) { assert!(v > 0, EHelp); }\n#[allow(unused)]\nmodule d::real {\n    public fun withdraw(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 1],
  ['a test_only module label stops at a braced test module; the module after it counts',
    '#[test_only]\nmodule d::t;\nfun h(v: u64) { assert!(v > 0, EHelp); }\n#[test_only]\nmodule d::u {\n    fun k(v: u64) { assert!(v > 0, EBraced); }\n}\nmodule d::real {\n    public fun withdraw(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 2],
  ['an attribute with nothing after it at the end of a module leaves nothing out; the module after counts',
    'module d::a {\n    fun h(v: u64) { v; }\n    #[test_only]\n}\nmodule d::m {\n    public fun f(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 0],
  ['a brace in a string inside a test_only fun does not end the item early; the fun after it counts',
    'module d::m {\n    #[test_only]\n    fun h(v: u64) { let s = b"{"; assert!(v > 0, EBraceString); }\n    public fun f(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 1],
  ['a test_only const whose string holds a brace ends at its semicolon; the fun after it counts',
    'module d::m {\n    #[test_only]\n    const K: vector<u8> = b"{";\n    public fun f(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 0],
  ['an attribute whose string holds a close parenthesis and test_only is not a test attribute',
    'module d::m {\n    #[deprecated(note = b"), test_only")]\n    public fun f(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 0],
  ['a test_only module label with an allow attribute stacked before it stops at the next module',
    '#[test_only] #[allow(unused)] module d::t;\nfun h(v: u64) { assert!(v > 0, EHelp); }\nmodule d::real {\n    public fun withdraw(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 1],
  ['a test_only module label stops at an extend module; the extend module after it counts',
    '#[test_only]\nmodule d::t;\nfun h(v: u64) { assert!(v > 0, EHelp); }\nextend module d::m {\n    public fun withdraw(v: u64) { assert!(v > 1, EReal); }\n}\n',
    ['EReal'], 1],
];

for (const [label, source, counted, leftOut] of ROWS) {
  const { status, out, report } = runGate({ 'm.move': source });
  if (!report) { assert(`${label}: the gate emitted a JSON report`, false); continue; }
  const codes = report.coverage.unpaired.map((u) => u.code);
  assert(`${label}: counts ${JSON.stringify(counted)}`, JSON.stringify(codes) === JSON.stringify(counted));
  assert(`${label}: total is the counted sites`, report.coverage.total === counted.length);
  assert(`${label}: leaves out ${leftOut}`, report.coverage.testOnlySkipped === leftOut);
  assert(`${label}: percent is null when nothing is scored`, counted.length === 0 ? report.coverage.percent === null : typeof report.coverage.percent === 'number');
  assert(`${label}: the skipped line is printed only when sites were left out`,
    leftOut > 0 ? out.includes(`Skipped ${leftOut} site(s) in test-only code.`) : !out.includes('in test-only code.'));
  assert(`${label}: exit ${counted.length ? 1 : 0}`, status === (counted.length ? 1 : 0));
}
{
  const { out } = runGate({ 'm.move': 'module d::m {\n    fun f(v: u64) { v; }\n}\n' });
  assert('no assert site: the existing n/a line', out.includes('Assert coverage: n/a (no assert sites found'));
}

// --scope: a scoped file whose sites are all test-only did match; it reads as zero sites
const SCOPE_FILES = {
  'a.move': 'module d::a {\n    #[test_only]\n    fun h(v: u64) { assert!(v > 0, EScopedHelper); }\n}\n',
  'b.move': 'module d::b {\n    public fun f(v: u64) { assert!(v > 1, EScopedReal); }\n}\n',
};
{
  const { status, out, report } = runGate(SCOPE_FILES, ['--scope', 'a.move']);
  assert('--scope on an all-test-only file: not the wrong-scope exit', !out.includes('matched no source file') && status === 0);
  assert('--scope on an all-test-only file: zero counted, one left out', report !== null && report.coverage.total === 0 && report.coverage.testOnlySkipped === 1);
  assert('--scope on an all-test-only file: percent is null', report !== null && report.coverage.percent === null);
}
{
  const { report } = runGate(SCOPE_FILES, ['--scope', 'b.move']);
  assert('--scope on the real file: its site counts', report !== null && JSON.stringify(report.coverage.unpaired.map((u) => u.code)) === '["EScopedReal"]');
  assert('--scope on the real file: nothing left out', report !== null && report.coverage.testOnlySkipped === 0);
}

if (errs.length) {
  for (const e of errs) console.log(`FAIL ✗ ${e}`);
  process.exit(1);
}
console.log(`Layer 1 leaves test-only code out: ${ROWS.length} source shapes count their real sites and leave out their test-only ones; --scope and an all-test-only folder read as zero sites, not as wrong scope or 100 percent`);
process.exit(0);
