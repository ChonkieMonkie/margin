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

import { buildsOnError, check, type LineResult } from '@margin/checker';
import { partLabel, worstMark, type Mark } from '@margin/library';

export interface ExerciseCheck {
  /** One result per line; none for part headings. */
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
 */
export function checkExercise(latex: string[]): ExerciseCheck {
  const results: (LineResult | undefined)[] = latex.map(() => undefined);
  const follows: (number | null)[] = latex.map(() => null);
  const groups: { head: boolean; lines: number[] }[] = [{ head: false, lines: [] }];
  latex.forEach((l, i) => (partLabel(l) !== null ? groups.push({ head: true, lines: [] }) : groups[groups.length - 1].lines.push(i)));
  const defs: { name: string; line: string }[] = [];
  const parts: Mark[] = [];
  for (const g of groups) {
    const used = g.lines.filter((i) => latex[i].trim() !== '');
    if (g.lines.length) {
      // a part may define a function anew (another part, another f): then the earlier one is left out
      const own = new Set(used.map((i) => DEF_NAME.exec(latex[i])?.[1]).filter(Boolean));
      const pre = used.length ? defs.filter((d) => !own.has(d.name)).map((d) => d.line) : [];
      const res = cachedCheck([...pre, ...g.lines.map((i) => latex[i])], pre.length).slice(pre.length);
      const f = buildsOnError(res);
      g.lines.forEach((i, k) => {
        results[i] = res[k];
        const from = f[k];
        if (from !== null) follows[i] = g.lines[from];
        const d = res[k].defines;
        if (d) defs.push({ name: d.slice(0, d.indexOf('(')), line: latex[i] });
      });
    }
    if (g.head) parts.push(worstMark(used.map((i) => results[i]?.status)));
  }
  return { results, follows, parts };
}
