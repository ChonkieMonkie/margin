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
import { findPiece, isMarker, lineNumbers, putInto, shapeLines, sideBlocks, sideLine, sideStart, startsWithRelation, unwrapPiece } from '../src/index';

describe('side calculations', () => {
  it('reads and writes the start line', () => {
    expect(sideStart('%side \\frac{1}{4}+1')).toEqual({ piece: '\\frac{1}{4}+1', folded: false });
    expect(sideStart('%side:folded x^2')).toEqual({ piece: 'x^2', folded: true });
    expect(sideStart('%side')).toEqual({ piece: '', folded: false });
    expect(sideStart('%sidebar')).toBeNull();
    expect(sideLine('a+b')).toBe('%side a+b');
    expect(sideLine('', true)).toBe('%side:folded');
    expect(isMarker('%endside')).toBe(true);
    expect(isMarker('%part b')).toBe(true);
    expect(isMarker('= x')).toBe(false);
  });

  it('finds the blocks and the line each belongs to', () => {
    const lines = ['x', '= a + b', '%side b', 'b', '= 2', '%endside', '= a + 2', '%part b', 'y', '%side', 'u = y', '%endside'];
    expect(sideBlocks(lines)).toEqual([
      { start: 2, end: 5, parent: 1, piece: 'b', folded: false, lines: [3, 4] },
      { start: 9, end: 11, parent: 8, piece: '', folded: false, lines: [10] },
    ]);
  });

  it('finds the line for a second side calculation of the same line', () => {
    const lines = ['x', '= a + b', '%side a', 'a', '%endside', '%side b', 'b', '%endside', '= 1'];
    expect(sideBlocks(lines).map((b) => b.parent)).toEqual([1, 1]);
  });

  it('numbers the lines, a side calculation after the line it belongs to', () => {
    expect(lineNumbers(['%part a', 'x', '= a', '%side a', 'a', '= 2', '%endside', '= 3', '%part b', 'y'])).toEqual(['', '1', '2', '', '2.1', '2.2', '', '3', '', '4']);
    expect(lineNumbers(['%side', 'u = x', '%endside', 'y'])).toEqual(['', '0.1', '', '1']);
  });

  it('shapes stored lines without losing any written line', () => {
    // not closed before the next part, a nested start, a stray end, an empty block, an empty part
    expect(shapeLines(['x', '%side x', 'x', '%side y', '= 1', '%part b', '%endside', 'y', '%side', '%part c'])).toEqual([
      'x', '%side x', 'x', '= 1', '%endside', '%part b', 'y', '%side', '', '%endside', '%part c', '',
    ]);
    expect(shapeLines([])).toEqual(['']);
    // shaped lines stay as they are
    const ok = ['x', '%side x', 'x', '= 2', '%endside', '= 2', ''];
    expect(shapeLines(ok)).toEqual(ok);
  });

  it('tells a step from a new start', () => {
    expect(startsWithRelation('= x')).toBe(true);
    expect(startsWithRelation(' \\Leftrightarrow x = 2')).toBe(true);
    expect(startsWithRelation('\\le 3')).toBe(true);
    expect(startsWithRelation('\\left(x\\right)')).toBe(false);
    expect(startsWithRelation('du = 2x\\,dx')).toBe(false);
  });

  it('unwraps one pair of outer brackets', () => {
    expect(unwrapPiece('\\left(\\frac{1}{4}-\\frac{3}{2}+1\\right)')).toBe('\\frac{1}{4}-\\frac{3}{2}+1');
    expect(unwrapPiece('(a+b)')).toBe('a+b');
    expect(unwrapPiece('(a+b)(c+d)')).toBe('(a+b)(c+d)');
    expect(unwrapPiece('a+b')).toBe('a+b');
  });

  it('finds a piece with other spacing', () => {
    expect(findPiece('= 4 - \\frac{1}{4} + 1', '\\frac{1}{4}+1')).toEqual([6, 21]);
    expect(findPiece('= 4', 'x')).toBeNull();
  });

  it('puts the result into a copy of the line', () => {
    // the piece with its own brackets keeps them
    expect(putInto('= (4-6+2) - \\left(\\frac{1}{4}-\\frac{3}{2}+1\\right)', '\\left(\\frac{1}{4}-\\frac{3}{2}+1\\right)', '= -\\frac{1}{4}')).toBe(
      '= (4-6+2) - \\left(-\\frac{1}{4}\\right)',
    );
    // a negative result after a minus, a sum inside a product: brackets added
    expect(putInto('= 3 - 2x^2', '2x^2', '= -8')).toBe('= 3 - \\left(-8\\right)');
    expect(putInto('= 2\\cdot a', 'a', '= b + c')).toBe('= 2\\cdot \\left(b + c\\right)');
    // a factor written before or after the piece, with no sign between: brackets added
    expect(putInto('= A - \\frac{1}{3}\\int_1^3 f\\,dx', '\\int_1^3 f\\,dx', '= \\frac{20}{3}-\\frac{\\pi}{4}+\\arctan(3)')).toBe(
      '= A - \\frac{1}{3}\\left(\\frac{20}{3}-\\frac{\\pi}{4}+\\arctan(3)\\right)',
    );
    expect(putInto('= 2a', 'a', '= b + c')).toBe('= 2\\left(b + c\\right)');
    expect(putInto('= 2\\, a', 'a', '= b + c')).toBe('= 2\\, \\left(b + c\\right)');
    expect(putInto('= a x', 'a', '= b + c')).toBe('= \\left(b + c\\right) x');
    // a sum that stands alone between brackets, signs or relations: no brackets
    expect(putInto('= 3\\left(a\\right)', 'a', '= b + c')).toBe('= 3\\left(b + c\\right)');
    expect(putInto('= \\frac{y}{2}', 'y', '= b + c')).toBe('= \\frac{b + c}{2}');
    expect(putInto('= x + a - 1', 'a', '= b + c')).toBe('= x + b + c - 1');
    expect(putInto('a \\le 4', 'a', '= b + c')).toBe('b + c \\le 4');
    // a plain sum where the piece stood alone: no brackets
    expect(putInto('= x + a', 'a', '= b + c')).toBe('= x + b + c');
    // the start of the chain gets "=", an equation stays an equation
    expect(putInto('a + 2', 'a', '= 5')).toBe('= 5 + 2');
    expect(putInto('x + a = 7', 'a', '= 3')).toBe('x + 3 = 7');
    // the result is what follows the last "=" outside brackets
    expect(putInto('= a + 1', 'a', 'a = f(x=1) = 4')).toBe('= 4 + 1');
    // nothing to put: no "=" yet, or the piece is gone
    expect(putInto('= a + 1', 'a', 'a')).toBeNull();
    expect(putInto('= b + 1', 'a', '= 4')).toBeNull();
  });
});
