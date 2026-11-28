// fast-diff: a fast drop-in for makefun-diff 1.0.0.
//
// run({ old, new }) returns exactly the patch string makefun-diff 1.0.0
// returns for the same two texts: a header line
//   makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I
// then one hunk per group of nearby change runs, each with up to 3 kept
// lines of context on either side. Lines are cut after every "\n" (a "\r"
// stays part of its line); a last line without "\n" is a line too, written
// with a newline and followed by a "%" line. Two lines are equal only when
// they hold the same code units, newline included.
//
// Speed comes from three choices, none of which changes an answer:
//   1. every distinct line is interned to a small integer id once per case,
//      so the search compares integers instead of strings;
//   2. the Myers search keeps its furthest-reached table in flat
//      Int32Arrays (one per edit depth) instead of one linked-list path
//      object per diagonal per depth, and backtracks from that table;
//   3. the patch is assembled in one string array and joined once.
//
// The search itself follows the reference rule exactly: common prefix,
// then common suffix, then Myers's greedy search from the first lines.
// On a diagonal the furthest reach wins; when a deletion and an insertion
// reach the same point the deletion wins; no move passes either text's
// end; no edge diagonal is pruned; every run of equal lines is followed
// to its end. The first path to reach both ends is the script.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;
const CONTEXT = 3;

/** A text's lines as slices of itself, each with its "\n" (the last one without, when the text does not end in one). */
function splitLines(text) {
  const out = [];
  let start = 0;
  for (;;) {
    const nl = text.indexOf('\n', start);
    if (nl === -1) {
      if (start < text.length) out.push(text.slice(start));
      return out;
    }
    out.push(text.slice(start, nl + 1));
    start = nl + 1;
  }
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('fast-diff: the input is { old, new }, two strings');
  }
  const a = splitLines(input.old);
  const b = splitLines(input.new);
  const n = a.length;
  const m = b.length;

  // Intern each distinct line to an integer id, fresh for this case.
  const ids = new Map();
  const ai = new Int32Array(n);
  const bi = new Int32Array(m);
  let nextId = 0;
  for (let i = 0; i < n; i++) {
    const s = a[i];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    ai[i] = id;
  }
  for (let i = 0; i < m; i++) {
    const s = b[i];
    let id = ids.get(s);
    if (id === undefined) { id = nextId++; ids.set(s, id); }
    bi[i] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let pre = 0;
  while (pre < n && pre < m && ai[pre] === bi[pre]) pre++;
  let suf = 0;
  while (suf < n - pre && suf < m - pre && ai[n - 1 - suf] === bi[m - 1 - suf]) suf++;

  // Myers's greedy search over the middle [pre, n - suf) x [pre, m - suf).
  // Vs[d] holds, per diagonal k (index k + d), the old lines consumed after
  // the snake at depth d, plus one, or 0 when the diagonal has no path at
  // that depth. (Storing the count plus one makes a fresh zero-filled
  // array already mean "no path", so no fill pass is needed.)
  const N = n - pre - suf;
  const M = m - pre - suf;
  const A = ai;
  const B = bi;
  const Am = A.subarray(pre, pre + N);
  const Bm = B.subarray(pre, pre + M);
  const Vs = [];
  let x = 0;
  let y = 0;
  while (x < N && y < M && Am[x] === Bm[y]) { x++; y++; }
  const v0 = new Int32Array(1);
  v0[0] = x + 1;
  Vs.push(v0);
  let D = 0;
  let K = 0;
  if (x !== N || y !== M) {
    outer:
    for (let d = 1; d <= N + M; d++) {
      const v = new Int32Array(2 * d + 1);
      const prev = Vs[d - 1];
      const plen = prev.length;
      for (let k = -d; k <= d; k += 2) {
        // Deletion from diagonal k - 1, insertion from diagonal k + 1.
        // A candidate counts only when its step stays inside its text;
        // the deletion wins when both reach the same point.
        let xDel = -2;
        let xIns = -2;
        const pd = k + d - 2;
        if (pd >= 0 && pd < plen) {
          const pv = prev[pd];
          if (pv !== 0 && pv - 1 < N) xDel = pv;
        }
        const pi = k + d;
        if (pi >= 0 && pi < plen) {
          const pv = prev[pi];
          if (pv !== 0 && pv - 1 - k <= M) xIns = pv - 1;
        }
        if (xDel === -2 && xIns === -2) continue;
        let xx = xDel >= xIns ? xDel : xIns;
        let yy = xx - k;
        while (xx < N && yy < M && Am[xx] === Bm[yy]) { xx++; yy++; }
        v[k + d] = xx + 1;
        if (xx === N && yy === M) { Vs.push(v); D = d; K = k; break outer; }
      }
      Vs.push(v);
    }
  }

  // Backtrack from (D, K): recompute each step's chosen predecessor with
  // the same rule the forward search used, and read the snake before it.
  // Ops come out reversed; each entry is [kind, count].
  const rev = [];
  const pushOp = (kind, count) => {
    const last = rev[rev.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else rev.push([kind, count]);
  };
  x = Vs[D][K + D] - 1;
  let d = D;
  let k = K;
  while (d > 0) {
    const prev = Vs[d - 1];
    const plen = prev.length;
    let xDel = -2;
    let xIns = -2;
    let pd = -1;
    let pi = -1;
    const jd = k + d - 2;
    if (jd >= 0 && jd < plen) {
      const w = prev[jd];
      if (w !== 0) {
        pd = w - 1;
        if (pd < N) xDel = w;
      }
    }
    const ji = k + d;
    if (ji >= 0 && ji < plen) {
      const w = prev[ji];
      if (w !== 0) {
        pi = w - 1;
        if (pi - k <= M) xIns = pi;
      }
    }
    if (xDel >= xIns) {
      if (x > xDel) pushOp(KEEP, x - xDel);
      pushOp(DELETE, 1);
      x = pd;
      k--;
    } else {
      if (x > xIns) pushOp(KEEP, x - xIns);
      pushOp(INSERT, 1);
      x = pi;
      k++;
    }
    d--;
  }
  if (x > 0) pushOp(KEEP, x);

  // The edit script's runs, in order, with the kept prefix and suffix.
  const runs = [];
  const pushRun = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  };
  pushRun(KEEP, pre);
  for (let i = rev.length - 1; i >= 0; i--) pushRun(rev[i][0], rev[i][1]);
  pushRun(KEEP, suf);

  // The change runs: each a stretch of deletions and insertions between two kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) { o += r.count; p += r.count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) { c.dels += r.count; o += r.count; deleted += r.count; }
    else { c.ins += r.count; p += r.count; inserted += r.count; }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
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
      for (; at < c.o; at++) out.push(written('=', a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at]));
  }
  return out.join('');
}
