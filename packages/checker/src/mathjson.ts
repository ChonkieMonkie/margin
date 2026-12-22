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
// Looking around in MathJSON, the Compute Engine's nested lists ("["Add", "x", 1]"). Structure is
// looked for here as structure, never as text: a search for `"D"` in the text of an expression also
// finds a constant that someone named D.

export type Json = unknown;
export type Call = [string, ...Json[]];

export const isCall = (j: Json, name?: string): j is Call => Array.isArray(j) && typeof j[0] === 'string' && (name === undefined || j[0] === name);

/** The first call for which `test` holds, outermost first. */
export function findCall(j: Json, test: (c: Call) => boolean): Call | null {
  if (!Array.isArray(j)) return null;
  if (isCall(j) && test(j)) return j;
  for (const x of j) {
    const r = findCall(x, test);
    if (r) return r;
  }
  return null;
}

/** Is one of these functions or operators used anywhere in it? */
export const heads = (j: Json, ...names: string[]): boolean => findCall(j, (c) => names.includes(c[0])) !== null;

/** Does the symbol occur in it as a value (not as the name of a function)? */
export function mentions(j: Json, symbol: string): boolean {
  if (typeof j === 'string') return j === symbol;
  return Array.isArray(j) && j.slice(1).some((x) => mentions(x, symbol));
}

/** The body of a function is sometimes wrapped as ["Block", body]: the body itself. */
export const unblock = (j: Json): Json => (isCall(j, 'Block') && j.length === 2 ? unblock(j[1]) : j);

export const sameJson = (a: Json, b: Json): boolean => JSON.stringify(a) === JSON.stringify(b);

/** ["Integrate" | "Limit", ["Function", body, variable], …]: its body and variable. */
export function functionOf(j: Json): { body: Json; variable: string } | null {
  if (!isCall(j)) return null;
  const f = j[1];
  return isCall(f, 'Function') && typeof f[2] === 'string' ? { body: unblock(f[1]), variable: f[2] } : null;
}

/** Rows and columns of a matrix; null for anything else (a flat list too: it can be a row or a column). */
export function matrixShape(j: Json): [number, number] | null {
  const rows = isCall(j, 'Matrix') ? j[1] : j;
  if (!isCall(rows, 'List') || rows.length < 2) return null;
  const sizes = rows.slice(1).map((r) => (isCall(r, 'List') ? r.length - 1 : -1));
  return sizes[0] > 0 && sizes.every((n) => n === sizes[0]) ? [sizes.length, sizes[0]] : null;
}

const CALCULUS = ['D', 'Integrate', 'Limit', 'Sum', 'Product', 'Determinant', 'Derivative'];
/** Something still to work out: a derivative, an integral, a limit, a sum. A constant named D is not one. */
export const hasCalculus = (j: Json): boolean => findCall(j, (c) => CALCULUS.includes(c[0]) && c.length > 1) !== null;
export const hasIntegral = (j: Json): boolean => heads(j, 'Integrate');
/** \int f dx without limits. */
export const hasIndefiniteIntegral = (j: Json): boolean => findCall(j, (c) => c[0] === 'Integrate' && mentions(c, 'Nothing')) !== null;
/** Is there an imaginary number written in it? */
export const hasI = (j: Json): boolean => mentions(j, 'ImaginaryUnit') || heads(j, 'Complex');

/** The integral in an expression that has exactly one; the object itself, so it can be found in it again. */
export function onlyIntegral(j: Json): Json[] | null {
  const found: Json[][] = [];
  const walk = (x: Json) => {
    if (!Array.isArray(x)) return;
    if (x[0] === 'Integrate') found.push(x);
    else x.slice(1).forEach(walk);
  };
  walk(j);
  return found.length === 1 ? found[0] : null;
}
