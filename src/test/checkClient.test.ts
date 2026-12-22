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

// The check client: every check gets an answer, whatever the worker does.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckLane, type Checked, type FromWorker, type WorkerLike } from '../checkClient';

class FakeWorker implements WorkerLike {
  onmessage: WorkerLike['onmessage'] = null;
  onerror: WorkerLike['onerror'] = null;
  sent: { id: number; latex: string[] }[] = [];
  stopped = false;
  postMessage(m: { id: number; latex: string[] }) {
    this.sent.push(m);
  }
  terminate() {
    this.stopped = true;
  }
  say(m: FromWorker) {
    this.onmessage?.call(this as unknown as Worker, { data: m } as MessageEvent);
  }
  crash() {
    this.onerror?.call(this as unknown as Worker, new Event('error') as ErrorEvent);
  }
  answer(k: number) {
    const { id, latex } = this.sent[k];
    this.say({ id, ok: true, results: latex.map(() => undefined), follows: latex.map(() => null), parts: [], ms: 1 });
  }
}

const elsewhere: Checked = { results: [], follows: [], parts: [], ms: 7 };
let made: FakeWorker[] = [];
let mainThread = 0;
const lane = () =>
  new CheckLane(
    () => {
      made.push(new FakeWorker());
      return made.at(-1)!;
    },
    () => {
      mainThread++;
      return Promise.resolve(elsewhere);
    },
  );

beforeEach(() => {
  vi.useFakeTimers();
  made = [];
  mainThread = 0;
});
afterEach(() => vi.useRealTimers());

describe('CheckLane', () => {
  it('gives the worker one check at a time and answers in order', async () => {
    const l = lane();
    const a = l.check(['a']);
    const b = l.check(['b']);
    made[0].say({ ready: true });
    expect(made[0].sent.map((m) => m.latex)).toEqual([['a']]);
    made[0].answer(0);
    expect((await a).failed).toBeUndefined();
    expect(made[0].sent.map((m) => m.latex)).toEqual([['a'], ['b']]);
    made[0].answer(1);
    await b;
    expect(made).toHaveLength(1);
  });

  it('says "cannot decide" for a check that fails, and goes on', async () => {
    const l = lane();
    const a = l.check(['x = 1', '', '%part a']);
    const b = l.check(['b']);
    made[0].say({ ready: true });
    made[0].say({ id: made[0].sent[0].id, ok: false, error: 'boom' });
    const r = await a;
    expect(r.failed).toBe(true);
    expect(r.results.map((x) => x?.status)).toEqual(['unknown', undefined, undefined]);
    made[0].answer(1);
    expect((await b).failed).toBeUndefined();
  });

  it('replaces a worker that crashes', async () => {
    const l = lane();
    const a = l.check(['a']);
    const b = l.check(['b']);
    made[0].say({ ready: true });
    made[0].crash();
    expect((await a).failed).toBe(true);
    expect(made).toHaveLength(2);
    expect(made[0].stopped).toBe(true);
    made[1].say({ ready: true });
    made[1].answer(0);
    expect((await b).failed).toBeUndefined();
    expect(mainThread).toBe(0);
  });

  it('stops a check that takes too long', async () => {
    const l = lane();
    const a = l.check(['a']);
    made[0].say({ ready: true });
    vi.advanceTimersByTime(60_000);
    const r = await a;
    expect(r.failed).toBe(true);
    expect(r.results[0]!.issues[0].message).toContain('too long');
    expect(made[0].stopped).toBe(true);
  });

  it('checks on the main thread when no worker loads', async () => {
    const l = lane();
    const a = l.check(['a']);
    vi.advanceTimersByTime(30_000);
    expect(await a).toBe(elsewhere);
    expect(await l.check(['b'])).toBe(elsewhere);
    expect(made).toHaveLength(1);
  });

  it('ignores an answer from a worker it has given up', async () => {
    const l = lane();
    const a = l.check(['a']);
    made[0].say({ ready: true });
    vi.advanceTimersByTime(60_000);
    await a;
    const b = l.check(['b']);
    made[0].answer(0);
    made[1].say({ ready: true });
    made[1].answer(0);
    expect((await b).results).toHaveLength(1);
  });
});
