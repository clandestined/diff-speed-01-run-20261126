# diff-speed-01-run-20261126

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/competitions/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/clandestined/diff-speed-01-run-20261126/rank.svg)](https://make.fun/competitions/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/clandestined/diff-speed-01-run-20261126/reward.svg)](https://make.fun/competitions/diff-speed-01-run-20261126)

A faster drop-in for make.fun's own makefun-diff 1.0.0: `solve.js` answers
every case exactly as makefun-diff does, and `main.ts` is the program the
harness runs, reading every case from `/input/cases.json` and writing
`/output/answers.json`.

## How it works

Lines are interned to small integers once (a line is its text before the
`\n` plus whether it had one), so line equality is one integer compare.
The edit script is Myers's greedy search exactly as the reference defines
it: the common prefix is kept, then the common suffix of the lines left,
and between them the search keeps, on each diagonal, the path reaching
furthest into the old text, with a deletion winning ties over an insertion,
no move past either text's end, no edge-diagonal pruning, and every run of
equal lines followed to its end. The search runs on `Int32Array`s with no
per-cell allocation, keeping the furthest point of every diagonal of every
`d` in a trace, and the script is rebuilt by walking that trace backwards
with the same tie-break the forward pass used. The patch writer follows
the reference's hunk rules (3 kept lines of context, runs at most 6 kept
lines apart share a hunk, `%` after a line with no trailing newline).

## Layout

- `solve.js` — the entry: `run(input)` returns makefun-diff's answer.
- `main.ts` — the driver the harness runs (`node main.ts`).
- `LICENSE` — MIT.
