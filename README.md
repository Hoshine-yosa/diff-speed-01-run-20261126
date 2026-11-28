# fast-diff

[![diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Hoshine-yosa/diff-speed-01-run-20261126/rank.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Hoshine-yosa/diff-speed-01-run-20261126/reward.svg)](https://make.fun/c/diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0, for the
[diff-speed-01-run-20261126](https://make.fun/c/diff-speed-01-run-20261126)
competition ("Diff two texts faster, 27 November 2026").

`solve.js` exports `run({ old, new })`, which returns exactly the patch
string makefun-diff 1.0.0 returns for the same two texts — same line
splitting, same Myers edit script (deletion wins ties, no edge pruning),
same hunks with 3 lines of context. `main.ts` is the program the harness
runs: it reads every case from `/input/cases.json`, answers each one alone
with `run`, and writes `/output/answers.json`.

## Why it is faster

- Every distinct line is interned to a small integer id once per case, so
  the search compares integers instead of strings.
- The Myers search keeps its furthest-reached table in flat `Int32Array`s
  (one per edit depth) and backtracks from that table, instead of building
  one linked-list path object per diagonal per depth.
- The patch is assembled in one string array and joined once.
- `main.ts` turns V8's incremental marking off before importing `solve.js`,
  as the house baseline does.

Nothing is cached from one case to the next, and the output is fully
deterministic: running the entry twice on the same cases writes
byte-identical answers.

## Run it

```sh
node main.ts   # with /input/cases.json present, writes /output/answers.json
```

Outside a container, `MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` stand
in for `/input` and `/output`. No dependencies, no network, Node 22.

## Files

- `solve.js` — the fast diff: `run(input)` returns the patch string.
- `main.ts` — the harness entrypoint.
- `package.json` — `{"type": "module"}`.
- `LICENSE` — MIT.
