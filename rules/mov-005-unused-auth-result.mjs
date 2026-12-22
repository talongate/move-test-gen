/**
 * MOV-005: Authorization check result discarded (Typus pattern).
 *
 * Flags a call to a bool-returning authorization function that stands as a
 * statement of its own: its value is not bound, assigned, returned or passed
 * on, and it does not guard an `abort`, `return`, `break` or `continue`. The
 * call runs and its answer is thrown away, so the authorization is theater.
 *
 * Why it matters: Typus Finance lost $3.44M because update_v2 called
 * vector::contains() on an authority whitelist and discarded the bool; only
 * the assert! was missing. Since Sui 1.75.2 the compiler's `unused_return_value`
 * lint, on by default in Sui builds, warns about this too; this rule fails the gate.
 *
 * A `let` name that starts with `_`, or a bare `_ =`, discards the value and
 * fires. A plain name binds and stays silent. A tuple or struct pattern is
 * silent even when a name in it starts with `_`: the rule does not look inside.
 *
 * Limits: a call is silent in a branch with an exit directly in it, even on one
 * path; an exit counts when it stands in the branch or in a block joined to it,
 * not in a block inside that block. A value that leaves a block, a match arm or
 * a lambda and is dropped outside stays silent, as
 * `match (ok) { true => call, false => false };` does.
 */

const RULE_ID = 'MOV-005';
const SEVERITY = 'HIGH';
const TITLE = 'authorization check result discarded';

// Bool-returning functions only. A void function that aborts inside (Typus's
// admin::verify()) is correct to call without binding a result.
const AUTH_CALLS = new Set([
  'contains',
  'has',
  'is_authorized',
  'is_admin',
  'is_owner',
  'is_valid',
  'has_role',
  'has_permission',
]);

// One token: a string (it may run over rows, and `\"` does not end it), a
// `//` comment, a word, a two-character operator, `=>`, or one other mark.
// Block comments are gone before any rule runs, so they are not matched here.
const TOKEN = /"[^"\\]*(?:\\[\s\S][^"\\]*)*"?|\/\/[^\n]*|\w+|::|[=!<>]=|=>|\S/g;

const EXIT = /^(?:abort|return|break|continue)$/;
const CLOSER_OPENER = new Map([[')', '('], [']', '['], ['}', '{']]);
// A `(` after one of these groups an expression: no frame, so its calls are the block's.
const GROUPS_AFTER = new Set([';', '{', '}', '(', ')', '=', '&', '|', '==', '!=', 'else']);

const newFrame = (open) => ({ open, toks: [], calls: [], exits: false });

/**
 * Collects each block statement's tokens and calls, then judges it at its `;`.
 * In a statement's tokens an authorization call reads `@n` (n indexes the
 * statement's calls), its arguments read `()`, and a bracket group or block
 * that holds an exit reads `(!)` or `{!}`.
 *
 * @returns {Map<number, string>} line -> name of an authorization call whose
 *   statement throws its result away
 */
function discardedCalls(source) {
  const found = new Map();
  const stack = [newFrame('{')];
  const top = () => stack[stack.length - 1];
  let line = 1;
  let at = 0;
  let prev = ';';
  let wordLine = 1;

  for (const m of source.matchAll(TOKEN)) {
    for (; at < m.index; at++) if (source[at] === '\n') line++;
    const t = m[0];
    if (t.startsWith('//')) continue;
    const f = top();

    if (t === ';') {
      if (f.open === '{') {
        for (const c of discardedIn(f)) if (!found.has(c.line)) found.set(c.line, c.name);
        f.toks = [];
        f.calls = [];
      }
    } else if (CLOSER_OPENER.has(t)) {
      if (t === '}') while (stack.length > 1 && top().open !== '{') stack.pop(); // and any bracket left open in it
      if (stack.length > 1 && top().open === CLOSER_OPENER.get(t)) {
        const inner = stack.pop();
        top().toks.push(inner.open + (inner.exits ? '!' : '') + t);
      }
    } else {
      // After a block, a word, `*`, `!`, `#` (an attribute) or `(` starts a new statement; `else` continues it.
      const last = f.toks[f.toks.length - 1] ?? '';
      if (/^\{!?\}$/.test(last) && (/^[\w*(#]/.test(t) || t === '!') && t !== 'else') {
        f.toks = [];
        f.calls = [];
      }
      if (EXIT.test(t)) f.exits = true;
      if (t === '(' || t === '[' || t === '{') {
        const w = f.toks.at(-1);
        if (t === '(' && AUTH_CALLS.has(w) && w === prev && f.toks.at(-2) !== 'fun') {
          const p = f.toks.at(-2);
          const q = f.toks.at(-3);
          f.toks[f.toks.length - 1] = `@${f.calls.length}`;
          f.calls.push({ line: wordLine, name: p === '::' && /^\w/.test(q ?? '') ? `${q}::${w}` : w });
        }
        const isNegation = prev === '!' && !/^(?!else$)\w/.test(f.toks.at(-2) ?? ''); // `!(...)`, not `assert!(...)`
        if (!(t === '(' && f.open === '{' && (isNegation || GROUPS_AFTER.has(prev)))) stack.push(newFrame(t));
      } else {
        f.toks.push(t[0] === '"' ? '""' : t); // the text of a string is not code
        wordLine = line;
      }
    }
    prev = t;
  }
  return found;
}

/**
 * The calls one statement throws away, judged from its joined tokens.
 */
function discardedIn({ toks, calls }) {
  if (calls.length === 0) return [];
  // `let _x = ...`, `let mut _x: T = ...` and `_ = ...` discard the value: strip the prefix.
  const body = toks.join(' ').replace(/(?:^let (?:mut )?_\w*(?: : [^=]*)?|(?<!: )\b_) = /g, '');
  // Any other lone `=` keeps the value, as does a statement that starts with `return` or `break`, or `return if` / `break if`.
  if (/(?:^| )=(?: |$)|^(?:return|break)\b|\b(?:return|break) if\b/.test(body)) return [];
  // Branches of `if ... else` are judged apart; an exit silences its branch, and `.` after a call uses its result.
  return body.split(/ ?\belse\b ?/)
    .filter((branch) => !/\b(?:abort|return|break|continue)\b|[({\[]!/.test(branch))
    .flatMap((branch) => [...branch.matchAll(/@(\d+) \(!?\)(?! \.)/g)].map((c) => calls[Number(c[1])]));
}

/**
 * @param {string} source
 * @param {string} filename
 * @returns {Array<{rule, severity, file, line, message}>}
 */
export function check(source, filename) {
  const findings = [];
  const lines = source.split('\n');
  const discarded = discardedCalls(source);

  let skipNextItem = false;
  let inTestModule = false;
  let inTestFun = false;
  let testBraceDepth = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '' || /^\/\//.test(trimmed)) continue;

    if (/^#\[test_only\]/.test(trimmed)) { skipNextItem = true; continue; }
    if (/^#\[test\b/.test(trimmed)) { skipNextItem = true; continue; }

    // track test_only modules
    if (skipNextItem && /\bmodule\b/.test(trimmed)) {
      inTestModule = true;
      skipNextItem = false;
      continue;
    }

    // track test/test_only functions
    if (skipNextItem && /\bfun\b/.test(trimmed)) {
      inTestFun = true;
      testBraceDepth = 0;
      skipNextItem = false;
    }

    if (skipNextItem && !(/\bfun\b/.test(trimmed)) && !(/\bmodule\b/.test(trimmed))) {
      skipNextItem = false;
    }

    // brace tracking for test functions
    if (inTestFun) {
      for (const ch of trimmed) {
        if (ch === '{') testBraceDepth++;
        if (ch === '}') testBraceDepth--;
      }
      if (testBraceDepth <= 0 && trimmed.includes('}')) {
        inTestFun = false;
      }
      continue;
    }

    if (inTestModule) continue;

    // skip _test suffix functions
    if (/\bfun\s+\w+_test\b/.test(trimmed)) {
      inTestFun = true;
      testBraceDepth = 0;
      for (const ch of trimmed) {
        if (ch === '{') testBraceDepth++;
        if (ch === '}') testBraceDepth--;
      }
      continue;
    }

    const callName = discarded.get(i + 1);
    if (callName === undefined) continue;

    findings.push({
      rule: RULE_ID,
      severity: SEVERITY,
      file: filename,
      line: i + 1,
      message: `${TITLE}: \`${callName}()\` returns bool but result is discarded — wrap in assert!() to enforce the check`,
    });
  }

  return findings;
}

export const meta = { id: RULE_ID, severity: SEVERITY, title: TITLE };
