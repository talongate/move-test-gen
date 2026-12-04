import { check as check003 } from '../../../../rules/mov-003-division-without-zero-check.mjs';
import { check as check012 } from '../../../../rules/mov-012-sender-as-address-param.mjs';

const errs = [];
function assert(label, cond) {
  if (!cond) errs.push(label);
}

function withdraw(sig) {
  return `module d::m {\n    ${sig} {}\n}\n`;
}

const pub = check012(withdraw('public fun withdraw(sender: address, ctx: &mut TxContext)'), 'm.move');
assert('public fun sender: address still fires', pub.length === 1);

for (const vis of ['public(package)', 'public (package)', 'public(friend)', 'public (friend)']) {
  const findings = check012(
    withdraw(`${vis} fun withdraw(sender: address, amount: u64, ctx: &mut TxContext)`),
    'm.move',
  );
  assert(`${vis} fun sender: address fires`, findings.length === 1 && findings[0].rule === 'MOV-012');
}

const wrapped = check012(
  withdraw('public(package) fun withdraw(\n        sender: address,\n        ctx: &mut TxContext,\n    )'),
  'm.move',
);
assert('public(package) parameters on the following lines fire', wrapped.length === 1);

const generic = check012(
  withdraw('public(package) fun withdraw<T: drop>(sender: address, ctx: &mut TxContext)'),
  'm.move',
);
assert('public(package) generic fun sender: address fires', generic.length === 1);

const entry = check012(
  withdraw('public(package) entry fun withdraw(sender: address, ctx: &mut TxContext)'),
  'm.move',
);
assert('public(package) entry fun sender: address fires', entry.length === 1);

const noCtx = check012(
  withdraw('public(package) fun verify(sender: address): u64'),
  'm.move',
);
assert('public(package) without TxContext stays clean', noCtx.length === 0);

const dest = check012(
  withdraw('public(package) fun transfer(new_owner: address, ctx: &mut TxContext)'),
  'm.move',
);
assert('public(package) new_owner stays clean', dest.length === 0);

function fn(body) {
  return `module d::m {\n    public fun f(x: u64, y: u64, a: u64, b: u64) {\n${body}\n    }\n}\n`;
}

const guarded = check003(fn('        if (x == 0) abort 0\n        let q = y / x;'), 'm.move');
assert('if (x == 0) abort on the previous line guards the division', guarded.length === 0);

const asserted = check003(fn('        if (x == 0) { assert!(false, 1) }\n        let q = y / x;'), 'm.move');
assert('if (x == 0) assert!(false) on the previous line guards the division', asserted.length === 0);

const empty = check003(fn('        if (x == 0) {}\n        let q = y / x;'), 'm.move');
assert('if (x == 0) {} does not guard the division', empty.length === 1);

const firstOnly = check003(fn('        if (a == 0) if (b == 0) abort 1\n        let q = y / a;\n        let r = y / b;'), 'm.move');
assert(
  'only the first if (name == 0) on the line is the guard',
  firstOnly.length === 1 && firstOnly[0].message.includes('/ b'),
);

const sameLine = check003(fn('        if (x == 0) abort 0; let q = y / x;'), 'm.move');
assert('a guard does not cover a division on its own line', sameLine.length === 1);

const n = 40000;
const repeated = 'if (x == 0) '.repeat(n);
const open = fn(`        ${repeated}\n        let q = y / x;`);
const t0 = Date.now();
const openFindings = check003(open, 'm.move');
const openMs = Date.now() - t0;
assert(
  `a line of ${n} if (x == 0) checks finishes within 1000ms (got ${openMs}ms)`,
  openMs < 1000,
);
assert('those checks do not guard the division', openFindings.length === 1);

const closed = fn(`        ${repeated}abort 0\n        let q = y / x;`);
const t1 = Date.now();
const closedFindings = check003(closed, 'm.move');
const closedMs = Date.now() - t1;
assert(
  `the same line with abort at the end finishes within 1000ms (got ${closedMs}ms)`,
  closedMs < 1000,
);
assert('abort at the end of that line guards x', closedFindings.length === 0);

if (errs.length) {
  console.log('FAIL:');
  for (const e of errs) console.log(`  ${e}`);
  process.exit(1);
}
console.log('MOV-012 reads public(package) and public(friend) parameters; MOV-003 zero-guard stays the first if on the line and finishes a 40k-check line inside 1000ms');
process.exit(0);
