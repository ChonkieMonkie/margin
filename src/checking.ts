// Margin, a math notebook that checks your solutions line by line.
// Copyright (C) 2026  ChonkieMonkie
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

// Checking a whole exercise, part by part, with the results of recent checks kept: a part that
// did not change since it was last checked (in this exercise or another one opened before) is
// not checked again. Runs in the background worker (checkWorker.ts), or here if there is none.

import { buildsOnError, check, checkAnsatz, checkNotes, type LineResult } from '@margin/checker';
import { isMarker, partLabel, putInto, sideBlocks, startsWithRelation, worstMark, type Mark, type SideBlock } from '@margin/library';

export interface ExerciseCheck {
  /** One result per line; none for part headings, side calculation markers and the start of a side calculation's chains. */
  results: (LineResult | undefined)[];
  /** For each line, the earlier line with an error it builds on, if any. */
  follows: (number | null)[];
  /** The worst mark of each part, in order. */
  parts: Mark[];
}

/** The function a line defines, "f" in "f(x) = …". */
const DEF_NAME = /^\s*([a-zA-Z])\s*(?:\\left)?\(\s*[a-zA-Z]\s*(?:\\right)?\)\s*=/;

// The checker gives the same result for the same lines, so a result can be reused as it is.
const CACHE_SIZE = 400;
const cache = new Map<string, LineResult[]>();
function cachedCheck(lines: string[], context: number): LineResult[] {
  const key = JSON.stringify([context, lines]);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit); // most recently used last
    return hit;
  }
  const res = check(lines, { context });
  cache.set(key, res);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
  return res;
}

/**
 * Checks each part of an exercise on its own (a part is not a step from the part before). Lines
 * before the first part are one more group. Functions defined in an earlier part still hold:
 * their lines are put in front of the later parts as context (definitions only, never a step
 * before the part's first line) and left out of the results.
 *
 * Side calculations (M7) are left out of their part's chain, so the line after one is checked
 * against the line it belongs to, as if it were not there. Each is checked on its own, with the
 * definitions so far as context. A line in it that does not start with a relation (=, ⇔, ⇒ …)
 * starts a new chain, and the first line of a chain gets no mark: it is where the work starts
 * (the piece, or "u = x^2" in a substitution), not a step. A side calculation with an error
 * makes the main line after it "follow from" that error when that line is right for the wrong
 * result put into the line it belongs to.
 */
export function checkExercise(latex: string[]): ExerciseCheck {
  const results: (LineResult | undefined)[] = latex.map(() => undefined);
  const follows: (number | null)[] = latex.map(() => null);
  const blocks = sideBlocks(latex);
  const inSide = new Set(blocks.flatMap((b) => [b.start, b.end, ...b.lines]));
  const groups: { head: boolean; lines: number[]; sides: SideBlock[] }[] = [{ head: false, lines: [], sides: [] }];
  latex.forEach((l, i) => {
    if (partLabel(l) !== null) groups.push({ head: true, lines: [], sides: [] });
    else if (!inSide.has(i) && !isMarker(l)) groups[groups.length - 1].lines.push(i);
  });
  for (const b of blocks) {
    // a block belongs to the group that holds the line before it (the last group starting before it)
    let g = 0;
    latex.slice(0, b.start).forEach((l) => partLabel(l) !== null && g++);
    groups[g].sides.push(b);
  }
  const defs: { name: string; line: string }[] = [];
  const parts: Mark[] = [];
  for (const g of groups) {
    const used = g.lines.filter((i) => latex[i].trim() !== '');
    // a part may define a function anew (another part, another f): then the earlier one is left out
    const own = new Set(used.map((i) => DEF_NAME.exec(latex[i])?.[1]).filter(Boolean));
    const pre = defs.filter((d) => !own.has(d.name)).map((d) => d.line);
    if (g.lines.length) {
      const ctx = used.length ? pre : [];
      const res = cachedCheck([...ctx, ...g.lines.map((i) => latex[i])], ctx.length).slice(ctx.length);
      const f = buildsOnError(res);
      g.lines.forEach((i, k) => {
        results[i] = res[k];
        const from = f[k];
        if (from !== null) follows[i] = g.lines[from];
      });
    }
    for (const b of g.sides) checkSide(latex, b, g.lines, [...pre, ...g.lines.filter((i) => i < b.start && results[i]?.defines).map((i) => latex[i])], results, follows);
    g.lines.forEach((i) => {
      const d = results[i]?.defines;
      if (d) defs.push({ name: d.slice(0, d.indexOf('(')), line: latex[i] });
    });
    const sideLines = g.sides.flatMap((b) => b.lines).filter((i) => latex[i].trim() !== '');
    if (g.head) parts.push(worstMark([...used, ...sideLines].map((i) => results[i]?.status)));
  }
  return { results, follows, parts };
}

/** Checks one side calculation (see checkExercise) and links the main line after it to its error. */
function checkSide(latex: string[], b: SideBlock, main: number[], ctx: string[], results: (LineResult | undefined)[], follows: (number | null)[]): void {
  const written = b.lines.filter((i) => latex[i].trim() !== '');
  const chains: number[][] = [];
  written.forEach((i, k) => (k === 0 || !startsWithRelation(latex[i]) ? chains.push([i]) : chains[chains.length - 1].push(i)));
  // substitution notes ("t = x^2 + 1", "dt = 2x\,dx", "x = 0 \Rightarrow t = 1"): checked against
  // the substitutions above them; a chain's first line is otherwise not a step and gets no mark
  const notes = checkNotes(written.map((i) => latex[i]));
  written.forEach((i, k) => {
    const n = notes[k];
    if (n) results[i] = n;
  });
  for (const chain of chains) {
    const res = cachedCheck([...ctx, ...chain.map((i) => latex[i])], ctx.length).slice(ctx.length);
    const f = buildsOnError(res);
    chain.forEach((i, k) => {
      if (k === 0) return;
      results[i] = res[k];
      const from = f[k];
      if (from !== null && from > 0) follows[i] = chain[from];
    });
  }
  // partial fractions: the equation and values for A, B … start chains of their own, so they are
  // checked across the block against the values that make the form right
  if (written.some((i) => /(^|[^\\a-zA-Z])[A-Z](?![a-zA-Z])/.test(latex[i]))) {
    const forms = checkAnsatz(written.map((i) => latex[i]));
    written.forEach((i, k) => {
      const r = forms[k];
      if (r) results[i] = r;
    });
  }
  const wrong = written.find((i) => results[i]?.status === 'error');
  if (!b.piece || b.parent < 0 || wrong === undefined) return;
  // the main line right after the block: is it right for the wrong result?
  const next = main.find((i) => i > b.end && latex[i].trim() !== '');
  if (next === undefined || main.some((i) => i > b.parent && i < b.start) || results[next]?.status !== 'error') return;
  const put = putInto(latex[b.parent], b.piece, latex[written[written.length - 1]]);
  if (!put) return;
  const again = cachedCheck([...ctx, put, latex[next]], ctx.length).slice(ctx.length)[1];
  if (again?.status !== 'ok') return;
  results[next] = again;
  follows[next] = wrong;
  follows.forEach((f, i) => f === next && (follows[i] = wrong));
}
