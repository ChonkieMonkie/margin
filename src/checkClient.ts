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

// Runs checks in the background worker. If the worker cannot start or fails, the check runs on
// the main thread instead, so checking always works.

import type { ExerciseCheck } from './checking';

export type Checked = ExerciseCheck & { ms: number };

type Reply = (Checked & { id: number; ok: true }) | { id: number; ok: false; error: string };

let worker: Worker | null | undefined;
let nextId = 1;
const waiting = new Map<number, { latex: string[]; resolve: (r: Checked) => void }>();

/** On the main thread: loaded only when needed. */
async function here(latex: string[]): Promise<Checked> {
  const { checkExercise } = await import('./checking');
  const t0 = performance.now();
  const r = checkExercise(latex);
  return { ...r, ms: performance.now() - t0 };
}

function giveUp() {
  worker?.terminate();
  worker = null;
  for (const [, w] of waiting) void here(w.latex).then(w.resolve);
  waiting.clear();
}

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./checkWorker.ts', import.meta.url), { type: 'module' });
    // A worker that never answers (it could not load) is given up after a while.
    let answered = false;
    setTimeout(() => !answered && worker && giveUp(), 8000);
    worker.onmessage = (e: MessageEvent<Reply>) => {
      answered = true;
      const w = waiting.get(e.data.id);
      if (!w) return;
      waiting.delete(e.data.id);
      if (e.data.ok) {
        const { results, follows, parts, ms } = e.data;
        w.resolve({ results, follows, parts, ms });
      } else void here(w.latex).then(w.resolve);
    };
    worker.onerror = giveUp;
  } catch {
    worker = null;
  }
  return worker;
}

/** Checks an exercise's lines. */
export function checkLines(latex: string[]): Promise<Checked> {
  const w = getWorker();
  if (!w) return here(latex);
  const id = nextId++;
  return new Promise((resolve) => {
    waiting.set(id, { latex, resolve });
    w.postMessage({ id, latex });
  });
}

/** Starts the worker and the Compute Engine in it early, so the first check is quick. */
export function warmUp(): void {
  void checkLines(['x = 1']);
}
