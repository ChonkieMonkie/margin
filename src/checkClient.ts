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

// Runs checks in background workers, so typing never waits for the checker. A check always gets
// an answer: one that crashes or takes too long gives "cannot decide" on every line, and its
// worker is replaced. If no worker can start at all, checks run on the main thread instead.

import { describe } from '@margin/checker/describe';
import type { Diagnosis, LineResult } from '@margin/checker';
import type { ExerciseCheck } from './checking';

/** `failed`: the check itself did not finish, so the marks say nothing about the solution. */
export type Checked = ExerciseCheck & { ms: number; failed?: boolean };

export type FromWorker = { ready: true } | ({ id: number; ok: true } & Checked) | { id: number; ok: false; error: string };

/** The parts of a Worker that are used (a test puts its own in). */
export type WorkerLike = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>;

/** A worker that has not loaded after this long will not: checks run here instead. */
const LOAD_MS = 20_000;
/** A check that takes longer than this is stopped (the slowest known ones take a few seconds). */
const CHECK_MS = 45_000;

function startWorker(): WorkerLike {
  return new Worker(new URL('./checkWorker.ts', import.meta.url), { type: 'module' });
}

/** What a check that did not finish gives: every written line "cannot decide", with the reason. */
function notChecked(latex: string[], reason: 'check-failed' | 'too-slow', ms: number): Checked {
  const diagnosis: Diagnosis = { kind: 'undecided', reason };
  const results = latex.map((line): LineResult | undefined =>
    line.trim() === '' || line.startsWith('%')
      ? undefined
      : { line, status: 'unknown', issues: [{ severity: 'unknown', diagnosis, message: describe(diagnosis) }], notes: [], ms: 0 },
  );
  return { results, follows: latex.map(() => null), parts: [], ms, failed: true };
}

/** On the main thread: loaded only when needed. */
async function here(latex: string[]): Promise<Checked> {
  const t0 = performance.now();
  try {
    const { checkExercise } = await import('./checking');
    return { ...checkExercise(latex), ms: performance.now() - t0 };
  } catch {
    return notChecked(latex, 'check-failed', performance.now() - t0);
  }
}

interface Job {
  latex: string[];
  resolve: (r: Checked) => void;
}

/** One background worker and its queue. The worker gets one check at a time, so the time limit is for that check alone. */
export class CheckLane {
  private worker: WorkerLike | null = null;
  /** True once a worker could not start or load: this lane then works on the main thread. */
  private noWorker = false;
  private ready = false;
  private queue: Job[] = [];
  private running: { job: Job; id: number; since: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private nextId = 1;

  constructor(
    private readonly start: () => WorkerLike = startWorker,
    private readonly fallback: (latex: string[]) => Promise<Checked> = here,
  ) {}

  /** Checks an exercise's lines. Never rejects. */
  check(latex: string[]): Promise<Checked> {
    return new Promise((resolve) => {
      this.queue.push({ latex, resolve });
      this.next();
    });
  }

  /** Stops the worker. A lane that is asked again starts a new one. */
  close(): void {
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
  }

  private next(): void {
    if (this.running) return;
    const job = this.queue.shift();
    if (!job) return;
    const id = this.nextId++;
    this.running = { job, id, since: performance.now() };
    if (!this.open()) {
      void this.fallback(job.latex).then((r) => this.done(id, r));
      return;
    }
    this.worker!.postMessage({ id, latex: job.latex });
    this.limit();
  }

  /** The time limit for what is running: loading first, then the check. */
  private limit(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => (this.ready ? this.lost('too-slow') : this.lost('check-failed')), this.ready ? CHECK_MS : LOAD_MS);
  }

  private open(): boolean {
    if (this.worker) return true;
    if (this.noWorker) return false;
    try {
      const w = this.start();
      this.worker = w;
      w.onmessage = (e: MessageEvent<FromWorker>) => {
        if (w !== this.worker) return;
        const m = e.data;
        if ('ready' in m) {
          this.ready = true;
          if (this.running) this.limit();
        } else if (m.ok) {
          const { results, follows, parts, ms } = m;
          this.done(m.id, { results, follows, parts, ms });
        } else if (this.running?.id === m.id) this.done(m.id, notChecked(this.running.job.latex, 'check-failed', 0));
      };
      w.onerror = () => w === this.worker && this.lost('check-failed');
      return true;
    } catch {
      this.noWorker = true;
      return false;
    }
  }

  /** The worker crashed, hangs, or never loaded. */
  private lost(reason: 'check-failed' | 'too-slow'): void {
    const loaded = this.ready;
    this.close();
    const now = this.running;
    if (!loaded) this.noWorker = true;
    if (!now) return;
    // one that never loaded says nothing about the check: it runs here
    if (!loaded) void this.fallback(now.job.latex).then((r) => this.done(now.id, r));
    else this.done(now.id, notChecked(now.job.latex, reason, performance.now() - now.since));
  }

  private done(id: number, r: Checked): void {
    if (this.running?.id !== id) return;
    clearTimeout(this.timer);
    const { job } = this.running;
    this.running = null;
    job.resolve(r);
    this.next();
  }
}

const editor = new CheckLane();

/** Checks an exercise's lines, for the editor. Never rejects. */
export const checkLines = (latex: string[]): Promise<Checked> => editor.check(latex);

/** Starts the worker and the Compute Engine in it early, so the first check is quick. */
export function warmUp(): void {
  void checkLines(['x = 1']);
}
