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

// Many checks at once, in several background workers (the Mistakes page works out every saved
// check the first time, and again after an update). Separate from the editor's worker, so typing
// is checked as quickly as ever meanwhile.

import { CheckLane, type Checked } from './checkClient';

/**
 * How many workers: half the computer's cores, at most two. Checking every saved version (the
 * Mistakes page after an update) can take minutes; the rest of the computer stays quick meanwhile.
 */
export function poolSize(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  return Math.max(1, Math.min(2, Math.floor(cores / 2)));
}

/**
 * Checks every item, several at a time; `done` gets each result as it comes (in any order), or
 * null for an item whose check did not finish. Items with the same `group` (the versions of
 * one exercise) go to the same worker, in order: they share most lines, and a worker remembers
 * the integrals it has worked out. Stops handing out work when `live()` turns false.
 */
export async function checkAll(
  items: readonly string[][],
  done: (index: number, r: Checked | null) => void,
  opts: { live?: () => boolean; threads?: number; group?: (index: number) => string } = {},
): Promise<void> {
  const live = opts.live ?? (() => true);
  const groups = new Map<string, number[]>();
  items.forEach((_, i) => {
    const g = opts.group?.(i) ?? String(i);
    groups.set(g, [...(groups.get(g) ?? []), i]);
  });
  // the biggest groups first, so the workers end at about the same time
  const queue = [...groups.values()].sort((a, b) => b.length - a.length);
  const run = async () => {
    const lane = new CheckLane();
    try {
      for (let g = queue.shift(); g && live(); g = queue.shift()) {
        for (const i of g) {
          if (!live()) break;
          const r = await lane.check(items[i]);
          if (live()) done(i, r.failed ? null : r);
        }
      }
    } finally {
      lane.close();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.threads ?? poolSize(), queue.length)) }, run));
}
