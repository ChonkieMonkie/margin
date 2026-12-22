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

// The background worker that checks exercises, so typing never waits for the checker.

import { checkExercise } from './checking';
import type { FromWorker } from './checkClient';

const send = (m: FromWorker) => self.postMessage(m);

self.onmessage = (e: MessageEvent<{ id: number; latex: string[] }>) => {
  const t0 = performance.now();
  try {
    const r = checkExercise(e.data.latex);
    send({ id: e.data.id, ok: true, ...r, ms: performance.now() - t0 });
  } catch (err) {
    send({ id: e.data.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};

send({ ready: true });
