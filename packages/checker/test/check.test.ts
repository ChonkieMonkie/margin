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

import { describe, expect, it } from 'vitest';
import { check } from '../src/index';
import { allCases, runCase } from '../cases/index';

describe('check()', () => {
  it('says "unknown", never "error", for a line it cannot read', () => {
    const r = check(['x^2 + 2x', '= \\frac{1}{']);
    expect(r[1].status).toBe('unknown');
    expect(r[1].issues[0].diagnosis).toEqual({ kind: 'undecided', reason: 'cannot-read' });
  });

  it('skips empty lines without breaking the chain', () => {
    const r = check(['(x+1)^2', '', '= x^2+2x+1']);
    expect(r.map((l) => l.status)).toEqual(['ok', 'ok', 'ok']);
  });

  it('continues a line that ends with "=" even when the next line has no "="', () => {
    const r = check(['(x+1)^2 =', 'x^2+2x+2']);
    expect(r[1].status).toBe('error');
  });

  it('tells which link of a chain is wrong', () => {
    const r = check(['(x+1)^2 = x^2+2x+1 = x^2+2x']);
    expect(r[0].issues).toHaveLength(1);
    expect(r[0].issues[0].link).toBe(1);
  });

  it('gives a typed diagnosis with a message', () => {
    const [line] = check(['\\frac{d}{dx}\\sin(x^2)=\\cos(x^2)']);
    expect(line.issues[0].diagnosis.kind).toBe('missing-factor');
    expect(line.issues[0].message).toContain('$2x$');
  });

  it('accepts a rounded value written with \\approx, and rejects a wrong one', () => {
    expect(check(['\\sqrt{2} \\approx 1.41'])[0].status).toBe('ok');
    expect(check(['\\sqrt{2} \\approx 1.47'])[0].status).toBe('error');
  });

  it('is deterministic: the same verdicts in any order', () => {
    const forward = allCases.map((c) => runCase(c).report.map((l) => l.status));
    const backward = [...allCases].reverse().map((c) => runCase(c).report.map((l) => l.status)).reverse();
    expect(backward).toEqual(forward);
  });
});
