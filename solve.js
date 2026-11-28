// diff-speed-01-run-20261126: a faster drop-in for makefun-diff 1.0.0.
//
// The rule, restated from the kit's RULES.txt and the house baseline's header:
// a text is cut after every "\n" (the only separator; "\r" stays part of its
// line) and a last line with no "\n" is a line too. Two lines are equal only
// when they are the same code units, newline or its absence included. The
// common prefix of lines is kept, then the common suffix of the lines left;
// between them Myers's greedy search runs from the first lines: for each
// d = 0, 1, 2, ... and each diagonal k = x - y from -d to d in steps of 2,
// the furthest point a path of d edits reaches on k is one old line past the
// furthest (d-1)-point on k - 1 (a deletion) or one new line past the
// furthest (d-1)-point on k + 1 (an insertion), whichever lies further into
// the old text, the deletion when both reach the same point; a move past the
// end of either text is no candidate, no edge diagonal is pruned, and from
// that point the path follows every run of lines equal in both as far as it
// goes. The first path to reach both ends is the script. The patch is a
// header line "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I",
// then per hunk "@ os ol ns nl" and one line per covered line ("=" kept,
// "-" deleted, "+" inserted); each change run lists its deletions before its
// insertions, shows up to 3 kept lines before and after it, and two runs at
// most 6 kept lines apart share a hunk. A line ending its text with no
// newline is written with one and followed by a line "%". Identical texts
// are the header line alone.
//
// Speed: lines are interned to small integers once (a line is its text
// before the "\n" plus whether it had one), the search runs on Int32Arrays
// with no per-cell allocation, the furthest point of every diagonal of
// every d is kept in a trace, and the script is rebuilt by walking that
// trace backwards with the same tie-break the forward pass used.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

// Run kinds.
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

// A diagonal no path reached: x is always >= -1, so -2 is free.
const DEAD = -2;

/**
 * The runs of the edit script of the middle sections a[0..n) into b[0..m),
 * as { kind, count } in order, kind one of KEEP / DELETE / INSERT.
 * a and b hold interned line ids; equal ids are equal lines.
 */
function myersRuns(a, b, n, m) {
  if (n === 0 && m === 0) return [];
  const trace = [];
  // d = 0, k = 0: the path starts before both first lines and follows the
  // run of equal lines as far as it goes.
  let v0 = new Int32Array(1);
  let x = -1;
  while (x + 1 < n && x + 1 < m && a[x + 1] === b[x + 1]) x++;
  v0[0] = x;
  trace.push(v0);
  if (x + 1 >= n && x + 1 >= m) {
    return x >= 0 ? [{ kind: KEEP, count: x + 1 }] : [];
  }
  let foundD = -1;
  let foundK = 0;
  const n1 = n - 1;
  const m1 = m - 1;
  for (let d = 1; d <= n + m; d++) {
    const v = new Int32Array(2 * d + 1);
    const prev = trace[d - 1];
    // prev index of diagonal k - 1 is ki - 2, of k + 1 is ki. As k steps by
    // 2, this step's insertion candidate is the next step's deletion
    // candidate, so carry it instead of reading prev twice per pair.
    let rm = DEAD; // diagonal k - 1 at k = -d is out of range
    let ad = prev[0]; // diagonal k + 1 = -(d - 1) at k = -d
    let done = false;
    for (let k = -d; k <= d; k += 2) {
      const ki = k + d;
      // A deletion is no candidate past the old text's end; an insertion
      // none past the new text's end (its new line would be ad - k).
      const canRemove = rm !== DEAD && rm + 1 < n;
      const canAdd = ad !== DEAD && ad - k < m;
      let xx;
      if (canRemove && (!canAdd || rm + 1 >= ad)) xx = rm + 1; // deletion wins ties
      else if (canAdd) xx = ad;
      else {
        v[ki] = DEAD;
        rm = ad;
        ad = ki + 2 <= 2 * d - 2 ? prev[ki + 2] : DEAD;
        continue;
      }
      // Follow every run of equal lines as far as it goes.
      let y = xx - k;
      while (xx + 1 < n && y + 1 < m && a[xx + 1] === b[y + 1]) {
        xx++;
        y++;
      }
      v[ki] = xx;
      if (xx >= n1 && y >= m1) {
        foundD = d;
        foundK = k;
        done = true;
        break;
      }
      rm = ad;
      ad = ki + 2 <= 2 * d - 2 ? prev[ki + 2] : DEAD;
    }
    trace.push(v);
    if (done) break;
  }
  if (foundD < 0) throw new Error('makefun-diff: the search ended without reaching both ends');
  // Walk the trace backwards: at each d the step is the same one the
  // forward pass took (deletion when it reaches at least as far, else
  // insertion), and the kept run after it is the snake the forward pass
  // walked from the step's landing point.
  const steps = [];
  let d = foundD;
  let k = foundK;
  while (d > 0) {
    const v = trace[d];
    const prev = trace[d - 1];
    const ki = k + d;
    const rm = ki >= 2 ? prev[ki - 2] : DEAD;
    const ad = ki <= 2 * d - 2 ? prev[ki] : DEAD;
    const canRemove = rm !== DEAD && rm + 1 < n;
    const canAdd = ad !== DEAD && ad - k < m;
    let xBefore;
    let prevK;
    let op;
    if (canRemove && (!canAdd || rm + 1 >= ad)) {
      op = DELETE;
      xBefore = rm + 1;
      prevK = k - 1;
    } else {
      op = INSERT;
      xBefore = ad;
      prevK = k + 1;
    }
    steps.push({ op, keep: v[ki] - xBefore });
    d--;
    k = prevK;
  }
  const keep0 = trace[0][0] + 1;
  // Forward order: the first snake, then each edit and the snake after it.
  // Merge neighbours of one kind, as the reference's path does.
  const runs = [];
  const push = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  };
  push(KEEP, keep0);
  for (let i = steps.length - 1; i >= 0; i--) {
    push(steps[i].op, 1);
    push(KEEP, steps[i].keep);
  }
  return runs;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;

  // Split each text after every "\n". A line is its part before the "\n"
  // plus whether it had one; only the last line of a text can lack one.
  // parts[i] is line i for i < parts.length - 1; the last part is a line
  // only when it is not empty (a text ending in "\n" has no bare last line,
  // and the empty text has no lines at all).
  const aParts = oldText.split('\n');
  const bParts = newText.split('\n');
  const aLast = aParts.length - 1;
  const bLast = bParts.length - 1;
  const n = aLast + (aParts[aLast] !== '' ? 1 : 0);
  const m = bLast + (bParts[bLast] !== '' ? 1 : 0);

  // Intern every line to an integer: one id per (part, had-newline) pair,
  // shared by both texts, so line equality is one integer compare.
  const ids = new Map();
  let nextId = 0;
  const intern = (part, hadNL) => {
    let base = ids.get(part);
    if (base === undefined) {
      base = nextId++;
      ids.set(part, base);
    }
    return base * 2 + (hadNL ? 0 : 1);
  };
  const a = new Int32Array(n);
  for (let i = 0; i < n; i++) a[i] = intern(aParts[i], i < aLast);
  const b = new Int32Array(m);
  for (let i = 0; i < m; i++) b[i] = intern(bParts[i], i < bLast);

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...myersRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix), n - prefix - suffix, m - prefix - suffix));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  // A line as the patch writes it: its op, the line, a newline, and "%" on
  // a line of its own when it had none. The bare last line of a text is its
  // line parts.length - 1; every other line had a newline.
  const written = (op, parts, last, i) =>
    i < last ? `${op}${parts[i]}\n` : `${op}${parts[i]}\n%\n`;
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aParts, aLast, at));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aParts, aLast, c.o + i));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bParts, bLast, c.p + i));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aParts, aLast, at));
  }
  return out.join('');
}
