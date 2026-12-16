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
// is checked as quickly as ever meanwhile. A worker that fails hands its work to the editor's.

import { checkLines, type Checked } from './checkClient';

type Reply = (Checked & { id: number; ok: true }) | { id: number; ok: false; error: string };

/** One worker for the pool, or null if it cannot start. */
function start(): Worker | null {
  try {
    return new Worker(new URL('./checkWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

/** One check in this worker; rejects if the worker fails or does not answer in time. */
function ask(w: Worker, id: number, latex: string[]): Promise<Checked> {
  return new Promise((resolve, reject) => {
    // generous: the first check also loads the Compute Engine
    const timer = setTimeout(() => reject(new Error('no answer')), 60000);
    w.onmessage = (e: MessageEvent<Reply>) => {
      if (e.data.id !== id) return;
      clearTimeout(timer);
      if (e.data.ok) {
        const { results, follows, parts, ms } = e.data;
        resolve({ results, follows, parts, ms });
      } else reject(new Error(e.data.error));
    };
    w.onerror = () => {
      clearTimeout(timer);
      reject(new Error('worker failed'));
    };
    w.postMessage({ id, latex });
  });
}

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
 * null for an item that could not be checked at all. Items with the same `group` (the versions of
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
  let id = 1;
  const run = async () => {
    let w = start();
    try {
      for (let g = queue.shift(); g && live(); g = queue.shift()) {
        for (const i of g) {
          if (!live()) break;
          let r: Checked | null;
          try {
            r = w ? await ask(w, id++, items[i]) : await checkLines(items[i]);
          } catch {
            // this worker is done for: the rest of its share goes to the editor's worker
            w?.terminate();
            w = null;
            r = await checkLines(items[i]).catch(() => null);
          }
          if (live()) done(i, r);
        }
      }
    } finally {
      w?.terminate();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.threads ?? poolSize(), queue.length)) }, run));
}
