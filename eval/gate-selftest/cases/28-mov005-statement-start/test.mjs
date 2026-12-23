#!/usr/bin/env node
/**
 * MOV-005 judges the statement a call belongs to, not its physical line.
 * A FIRE row names the body rows of its calls and the call's name; a SILENT row
 * has no call that stands as a statement. A body's first row is file line 3.
 */
import { check } from '../../../../rules/mov-005-unused-auth-result.mjs';
import { stripBlockComments } from '../../../../scripts/strip-comments.mjs';

const errs = [];
const assert = (label, cond) => { if (!cond) errs.push(label); };
const wrap = (body) => `module d::m {\n    public fun f(v: &mut vector<address>, x: &address, ok: bool) {\n${body}\n    }\n}`;

// [label, body, body rows that fire, the call's name]
const FIRE = [
  ['bare call', 'vector::contains(v, x);', [1], 'vector::contains'],
  ['call over three rows', 'vector::contains(\n    v,\n    x,\n);', [1], 'vector::contains'],
  ['receiver call', 'v.has(x);', [1], 'has'],
  ['second statement on a row', 'ok = true; vector::contains(v, x);', [1], 'vector::contains'],
  ['after if on the row above', 'if (ok)\n    vector::contains(v, x);', [2], 'vector::contains'],
  ['after if on the same row', 'if (ok) vector::contains(v, x);', [1], 'vector::contains'],
  ['after else', 'if (ok) { ok = false } else vector::contains(v, x);', [1], 'vector::contains'],
  ['inside a macro lambda block', 'v.do_ref!(|a| { vector::contains(v, a); });', [1], 'vector::contains'],
  ['after a closed block', 'if (ok) { ok = false }\n    vector::contains(v, x);', [2], 'vector::contains'],
  ['140-character module path', `${'a'.repeat(140)}::contains(v, x);`, [1], `${'a'.repeat(140)}::contains`],
  ['"_" binding', 'let _ = vector::contains(v, x);', [1], 'vector::contains'],
  ['"_ok" binding', 'let _ok = vector::contains(v, x);', [1], 'vector::contains'],
  ['"mut _ok" binding', 'let mut _ok = vector::contains(v, x);', [1], 'vector::contains'],
  ['typed "_ok" binding', 'let _ok: bool = vector::contains(v, x);', [1], 'vector::contains'],
  ['"_ok" binding, call on the next row', 'let _ok =\n    vector::contains(v, x);', [2], 'vector::contains'],
  ['"_ok" binding of a parenthesised call', 'let _ok = (v.contains(&x));', [1], 'contains'],
  ['"_ok" binding of a tuple with a call', 'let _ok = (v.contains(&x), 1);', [1], 'contains'],
  ['parenthesised statement', '(v.contains(&x));', [1], 'contains'],
  ['nested parentheses statement', '((v.contains(&x)));', [1], 'contains'],
  ...['==', '=>'].map((op) => [`operator ${op} then call`, `a ${op} b && v.contains(&x);`, [1], 'contains']),
  ['"_ok" binding of a comparison', 'let _ok = a == v.contains(&x);', [1], 'contains'],
  ['escaped quote does not end a string', 'let s = "\\"x\\""; vector::contains(v, x);', [1], 'vector::contains'],
  // an operator after the call does not use its value
  ['call && a field of a value', 'vector::contains(v, x) && pool.open;', [1], 'vector::contains'],
  ['"_ok" binding, call && a method call', 'let _ok = vector::contains(v, x) && pool.is_open();', [1], 'vector::contains'],
  ['call && a generic call', 'vector::contains(v, x) && ready<A, B>(s);', [1], 'vector::contains'],
  ['comparison of the result', 'vector::contains(v, x) == true;', [1], 'vector::contains'],
  ['"_ok" binding, call before &&', 'let _ok = vector::contains(v, x) && ok;', [1], 'vector::contains'],
  ['"_" assignment', '_ = vector::contains(v, x);', [1], 'vector::contains'],
  // an else starts a branch; an exit in the other branch does not cut it off
  ['abort, then the else branch', 'if (ok) abort 1\n    else vector::contains(v, x);', [2], 'vector::contains'],
  ['call in the if branch, abort in the else', 'if (ok)\n    vector::contains(v, x)\n    else abort 1;', [2], 'vector::contains'],
  ['call in both branches', 'if (ok) vector::contains(v, x)\n    else vector::contains(v, x);', [1, 2], 'vector::contains'],
  // a statement after a block that ended without a ; starts with ! or an attribute, so it is not the block's
  ['after a block, a unary !', 'loop { break; }\n    !vector::contains(v, x);', [2], 'vector::contains'],
  ['after a block, an attribute', 'loop { break; }\n    #[allow(unused)] vector::contains(v, x);', [2], 'vector::contains'],
  // a bracket that stops closing, a block not reset, a note inside the name
  ['a bracket closes its index', 'let a = v[0];\n    vector::contains(v, x);', [2], 'vector::contains'],
  ['a call after an else with an empty block', 'if (ok) return else { }\n    vector::contains(v, x);', [2], 'vector::contains'],
  ['a note between a call name and its arguments', 'vector::contains // why\n    (v, x);', [1], 'vector::contains'],
  ['a call after a block that follows a return', 'if (ok) return { }\n    vector::contains(v, x);', [2], 'vector::contains'],
  // a group after an operator or a bare `!` is a statement's own expression, and a string's text is not code
  ['group after an operator', 'ok && (vector::contains(v, x) || ok);', [1], 'vector::contains'],
  ['negated group', '!(vector::contains(v, x));', [1], 'vector::contains'],
  ['"_" assignment under an if', 'if (ok)\n    _ = vector::contains(v, x);', [2], 'vector::contains'],
  ['call before && and a string that holds an =', 'vector::contains(v, x) && s == b"a = b";', [1], 'vector::contains'],
  ['call before && and a string that holds a call', 'vector::contains(v, x) && s == b"@9 ()";', [1], 'vector::contains'],
];

// [label, body]
const SILENT = [
  ['assert! continuation row', 'assert!(\n    ok\n        || v.contains(&x),\n    1,\n);'],
  ['let on the row above', 'let known =\n    vector::contains(v, x);'],
  ['argument on its own row', 'foo(\n    vector::contains(v, x),\n    1,\n);'],
  ['call as the third assert! argument', 'assert!(\n    ok,\n    ok,\n    vector::contains(v, x),\n);'],
  ['return on the row above', 'return\n    vector::contains(v, x);'],
  ['while condition over rows', 'while (\n    vector::contains(v, x)\n) {\n    ok = false\n};'],
  ['struct field value', 'Holder { flag: vector::contains(v, x) };'],
  ['limit: match arm value dropped outside stays silent', 'match (ok) { true => vector::contains(v, x), false => false };'],
  ['cut off by an abort in the block', 'vector::contains(v, x) || { abort E };'],
  ['assignment, then a use with &&', 'ok = vector::contains(v, x) && ok;'],
  ['break value of a loop bound by let', 'let r = loop { break vector::contains(v, x); };'],
  ['tail value, then a function ending in ;', 'vector::contains(v, x)\n    }\n    public fun after(a: u64) {\n        let b = a + 1;\n        b;'],
  ['assignment', 'ok = v.contains(&x);'],
  ['lone assignment before &&', 'ok = b && v.contains(&x);'],
  ['method call on the result', 'v.has(x).then();'],
  ['let binding', 'let ok = vector::contains(v, x);'],
  ['typed let binding', 'let ok: bool = vector::contains(v, x);'],
  ['"_" binding of a call argument', 'let _ok = f(v.contains(&x));'],
  ['"_" binding of an if-expression', 'let _y = if (v.contains(&x)) { 1 } else { 2 };'],
  ['tuple pattern', 'let (a, _b) = vector::contains(v, x);'],
  ['tuple pattern of underscores', 'let (_a, _b) = vector::contains(v, x);'],
  ['struct pattern', 'let S { a, _b } = vector::contains(v, x);'],
  ['else branch bound by let', 'let ok2 = if (ok) { true } else has(x);'],
  ['parenthesised argument', 'foo((v.contains(&x)));'],
  ['guard before continue', 'vector::contains(v, x) || continue;'],
  ['guard in parentheses before abort', 'vector::contains(v, x) || (abort 1);'],
  ['return if with a call in each branch', 'return if (ok) vector::contains(v, x) else vector::contains(v, x);'],
  ['typed let with a wildcard type', 'let z: _ = vector::contains(v, x);'],
  ['native declaration of an auth name', 'native fun has(a: u64): bool;'],
  ['call inside a string', 'let s = "\\"x\\"; vector::contains(v, x);";'],
  ['call inside a line comment', '// vector::contains(v, x);'],
  ['group bound by let', 'let r = ok && (vector::contains(v, x));'],
  ['group inside assert!', 'assert!(ok && (vector::contains(v, x)), 1);'],
];

for (const [label, body, rows, name] of FIRE) {
  const got = check(wrap(body), 'm.move');
  const fired = got.map((f) => f.line - 2);
  assert(`${label}: fires at body row ${JSON.stringify(rows)}`, JSON.stringify(fired) === JSON.stringify(rows));
  assert(`${label}: names ${name}()`, got.every((f) => f.message.includes(`\`${name}()\``)));
}
for (const [label, body] of SILENT) {
  assert(`${label}: silent`, check(wrap(body), 'm.move').length === 0);
}

// Hostile input: no finding and no exception.
assert('empty source', check('', 'm.move').length === 0);
assert('comment-only source (block comments stripped first)', check(stripBlockComments('// vector::contains(v, x);\n/* contains(x); */'), 'm.move').length === 0);
assert('unterminated string', check('module d::m {\n  fun f() {\n    let s = "vector::contains(v, x);\n  }\n}', 'm.move').length === 0);

if (errs.length) {
  for (const e of errs) console.log(`FAIL ✗ ${e}`);
  process.exit(1);
}
console.log(`MOV-005 judges the statement: ${FIRE.length} shapes fire once at their own row with their own name; ${SILENT.length} shapes stay silent; hostile input gives no finding and no exception`);
process.exit(0);
