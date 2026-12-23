#!/usr/bin/env node
/**
 * Block comments nest in Move, and an unclosed string must not hide the sites
 * after it. Each row is one source file and the codes the score must count.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { join, dirname } from 'path';
import { tmpdir } from 'os';
import { spawnSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '..', '..', '..', '..');
const GATE = join(ROOT, 'scripts', 'check-coverage.mjs');
const { stripBlockComments, hasUnterminatedBlockComment } = await import(pathToFileURL(join(ROOT, 'scripts', 'strip-comments.mjs')).href);

const errs = [];
const assert = (label, cond) => { if (!cond) errs.push(label); };

function countedCodes(source) {
  const root = mkdtempSync(join(tmpdir(), 'mc-t30-'));
  try {
    const src = join(root, 'sources');
    const tests = join(root, 'tests');
    mkdirSync(src);
    mkdirSync(tests);
    writeFileSync(join(src, 'm.move'), source);
    const r = spawnSync(process.execPath, [GATE, src, tests, '--json', '-'], { encoding: 'utf8', timeout: 30000 });
    const out = r.stdout || '';
    const at = out.lastIndexOf('\n{\n');
    try {
      return at >= 0 ? JSON.parse(out.slice(at)).coverage.unpaired.map((u) => u.code) : null;
    } catch {
      return null;
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// [label, source, codes the score counts, in order]
const ROWS = [
  ['the witness: sites after a nested comment still count',
    'module d::m {\n    public fun f(x: u64) {\n        assert!(x > 0, EOne);\n        /* a /* b */ 5" */\n        if (x > 9) abort ETwo;\n        assert!(x > 8, EThree);\n        /* c /* d */ 6" */\n    }\n}\n',
    ['EOne', 'ETwo', 'EThree']],
  ['a site inside an outer comment, after an inner comment closes, is still in the comment',
    'module d::m {\n    /* a /* b */ assert!(x > 0, EHidden); */\n    public fun f(x: u64) { assert!(x > 0, EReal); }\n}\n',
    ['EReal']],
  ['three levels: a site after the first close and the second still belongs to the outer comment',
    'module d::m {\n    /* 1 /* 2 /* 3 */ assert!(x > 0, EDeep); 2 */ 1 */\n    public fun f(x: u64) { assert!(x > 0, EReal); }\n}\n',
    ['EReal']],
  ['a comment opener inside a string opens nothing',
    'module d::m {\n    const S: vector<u8> = b"/*";\n    public fun f(x: u64) { assert!(x > 0, EStringOpen); }\n}\n',
    ['EStringOpen']],
  ['a string that never closes does not hide the sites on the rows after it',
    'module d::m {\n    fun a(x: u64) { let s = b"oops; }\n    public fun f(x: u64) { assert!(x > 0, ELater); }\n}\n',
    ['ELater']],
];

for (const [label, source, want] of ROWS) {
  const got = countedCodes(source);
  // asserts are listed before aborts, so the order is not the source order: compare as sets of names
  assert(`${label}: counts ${JSON.stringify(want)}`, got !== null && JSON.stringify([...got].sort()) === JSON.stringify([...want].sort()));
}

// The unterminated check: an open nested comment is unterminated, a closed one is not.
assert('an unclosed nested comment is unterminated', hasUnterminatedBlockComment('module m { /* a /* b */ }') === true);
assert('a closed nested comment is not unterminated', hasUnterminatedBlockComment('/* a /* b */ c */') === false);
assert('a nested comment strips to blanks of the same length', stripBlockComments('x /* a /* b */ c */ y').length === 'x /* a /* b */ c */ y'.length);
assert('a nested comment leaves the code after it', stripBlockComments('x /* a /* b */ c */ y').trim().split(/\s+/).join(' ') === 'x y');

if (errs.length) {
  for (const e of errs) console.log(`FAIL ✗ ${e}`);
  process.exit(1);
}
console.log(`Block comments nest: ${ROWS.length} source shapes count their sites after a nested comment, a string opener in a string and an unclosed string; the unterminated check agrees`);
process.exit(0);
