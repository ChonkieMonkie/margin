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

// Units in physics. A number with a unit ("72\,\mathrm{km/h}") is rewritten into SI: the number
// times symbols for the base units (here 20 · unitm · units⁻¹). The base-unit symbols count as
// constants with fixed values, so equal quantities in different units compare as equal, and a
// quantity in the wrong unit compares as different. Only text that reads entirely as units is
// rewritten; anything else (\mathrm{d}x, A^{\mathrm{T}}) is left alone.

import { mentions } from './mathjson';
import type { Expr } from './engine';

/** The SI base units, as the symbols the checker uses for them. */
export const BASE = ['m', 'kg', 's', 'A', 'K', 'mol'] as const;
type Dims = number[]; // exponents of BASE
export const UNIT_SYMBOLS = BASE.map((b) => `unit${b}`);
/** Every base unit set to 1: the number of a quantity in SI. */
export const SI_ONES: Record<string, number> = Object.fromEntries(UNIT_SYMBOLS.map((u) => [u, 1]));
/** Fixed values for the base units: different from each other and from simple ratios of them. */
export const UNIT_VALUES: Record<string, number> = { unitm: 1.7313, unitkg: 2.2179, units: 0.6187, unitA: 1.3907, unitK: 2.6051, unitmol: 0.8443 };

const d = (m = 0, kg = 0, s = 0, A = 0, K = 0, mol = 0): Dims => [m, kg, s, A, K, mol];
/** Unit names, with their size in SI and their dimension. */
const UNITS: Record<string, [number, Dims]> = {
  m: [1, d(1)],
  g: [1e-3, d(0, 1)],
  s: [1, d(0, 0, 1)],
  A: [1, d(0, 0, 0, 1)],
  K: [1, d(0, 0, 0, 0, 1)],
  mol: [1, d(0, 0, 0, 0, 0, 1)],
  N: [1, d(1, 1, -2)],
  J: [1, d(2, 1, -2)],
  W: [1, d(2, 1, -3)],
  Pa: [1, d(-1, 1, -2)],
  Hz: [1, d(0, 0, -1)],
  C: [1, d(0, 0, 1, 1)],
  V: [1, d(2, 1, -3, -1)],
  '\\Omega': [1, d(2, 1, -3, -2)],
  T: [1, d(0, 1, -2, -1)],
  h: [3600, d(0, 0, 1)],
  min: [60, d(0, 0, 1)],
  L: [1e-3, d(3)],
  l: [1e-3, d(3)],
  eV: [1.602176634e-19, d(2, 1, -2)],
  bar: [1e5, d(-1, 1, -2)],
};
const PREFIX: Record<string, number> = { G: 1e9, M: 1e6, k: 1e3, d: 1e-1, c: 1e-2, m: 1e-3, '\\mu': 1e-6, µ: 1e-6, μ: 1e-6, u: 1e-6, n: 1e-9 };
const NAMES = Object.keys(UNITS).sort((a, b) => b.length - a.length);
const PREFIXES = Object.keys(PREFIX).sort((a, b) => b.length - a.length);

/** Split "kWh" into units ["kW", "h"] (longest match first); null if it is not made of units. */
function tokens(word: string): [number, Dims][] | null {
  if (!word) return [];
  for (const name of NAMES) {
    if (word.startsWith(name)) {
      const rest = tokens(word.slice(name.length));
      if (rest) return [UNITS[name], ...rest];
    }
  }
  for (const p of PREFIXES) {
    if (!word.startsWith(p)) continue;
    for (const name of NAMES) {
      if (word.startsWith(name, p.length) && name !== 'h' && name !== 'min') {
        const rest = tokens(word.slice(p.length + name.length));
        if (rest) return [[PREFIX[p] * UNITS[name][0], UNITS[name][1]], ...rest];
      }
    }
  }
  return null;
}

/** "km/h", "m/s^2", "kg\cdot m/s^{2}", "N\,m": size in SI and dimension; null if it is not a unit. */
export function readUnit(text: string): [number, Dims] | null {
  const t = text.replace(/\\[,;: ]|~|\\cdot|\*/g, ' ').trim();
  if (!t || /[(){}]/.test(t.replace(/\^\{-?\d+\}/g, ''))) return null;
  let size = 1;
  const dims = d();
  let sign = 1;
  for (const part of t.split(/(\/)|\s+/).filter((p) => p !== undefined && p !== '')) {
    if (part === '/') {
      if (sign === -1) return null;
      sign = -1;
      continue;
    }
    const m = part.match(/^((?:\\mu|\\Omega|[A-Za-zµμ])+)(?:\^\{?(-?\d+)\}?)?$/);
    if (!m) return null;
    const toks = tokens(m[1]);
    if (!toks || !toks.length) return null;
    const exp = sign * Number(m[2] ?? 1);
    toks.forEach(([f, dm], i) => {
      // an exponent belongs to the last unit of the word: "km^2" is (km)^2
      const e = i === toks.length - 1 ? exp : sign;
      size *= f ** e;
      dm.forEach((x, k) => (dims[k] += x * e));
    });
  }
  return [size, dims];
}

const number = (x: number) => {
  const s = Number(x.toPrecision(12)).toString();
  return s.includes('e') ? `(${s.replace(/e\+?(-?\d+)/, '\\cdot10^{$1}')})` : s;
};

/** LaTeX for a size and dimension: "\left(1000\mathrm{unitm}\mathrm{units}^{-1}\right)". */
function unitLatex(size: number, dims: Dims): string {
  const parts = dims.map((e, k) => (e === 0 ? '' : `\\mathrm{${UNIT_SYMBOLS[k]}}${e === 1 ? '' : `^{${e}}`}`)).join('');
  return `\\left(${number(size)}${parts}\\right)`;
}

/**
 * Rewrite units in a line into SI base-unit symbols. A \mathrm{…} or \text{…} group counts as
 * a unit only when all of it reads as units and it comes right after a number, a bracket, a "/"
 * or another unit.
 */
export function convertUnits(latex: string): string {
  return latex.replace(/\\(?:mathrm|text|operatorname)\{([^{}]*(?:\{-?\d+\}[^{}]*)*)\}/g, (all, inner: string, at: number) => {
    const before = latex.slice(0, at).replace(/(?:\\[,;: !]|~|\s)+$/, '');
    if (!/[\d)\]}/]$|unit\w+\}$/.test(before) || /\^$|_$|\^\{$/.test(before)) return all;
    // "{" just before means a superscript or argument: \mathrm{T} in A^{\mathrm{T}} is not a unit
    if (before.endsWith('{')) return all;
    const u = readUnit(inner);
    return u ? unitLatex(u[0], u[1]) : all;
  });
}

/** Does the expression contain units? */
export function hasUnits(e: Expr): boolean {
  return UNIT_SYMBOLS.some((u) => mentions(e.json, u));
}

/** The base-unit symbols in messages: "unitm" as "\mathrm{m}". */
export function unitsForDisplay(tex: string): string {
  return tex.replace(/\\mathrm\{unit(kg|mol|m|s|A|K)\}|unit(kg|mol|m|s|A|K)\b/g, (_, a, b) => `\\mathrm{${a ?? b}}`);
}

/** "m/s", "kg\,m/s^{2}" for a dimension. */
export function dimsText(dims: Dims): string {
  const up = dims.map((e, k) => (e > 0 ? `\\mathrm{${BASE[k]}}${e > 1 ? `^{${e}}` : ''}` : '')).filter(Boolean);
  const down = dims.map((e, k) => (e < 0 ? `\\mathrm{${BASE[k]}}${e < -1 ? `^{${-e}}` : ''}` : '')).filter(Boolean);
  const top = up.length ? up.join('\\,') : '1';
  return down.length ? `${top}/${down.join('\\,')}` : up.length ? top : '1';
}

/**
 * The dimension of an expression in units: each base unit is scaled by 2 and the change gives its
 * exponent. Null if the exponents are not whole numbers (a sum of different units, say).
 */
export function dimsOf(value: (unitValues: Record<string, number>) => number): Dims | null {
  const v0 = value(UNIT_VALUES);
  if (!Number.isFinite(v0) || v0 === 0) return null;
  const dims: Dims = [];
  for (const u of UNIT_SYMBOLS) {
    const v = value({ ...UNIT_VALUES, [u]: UNIT_VALUES[u] * 2 });
    const e = Math.log2(Math.abs(v / v0));
    if (!Number.isFinite(e) || Math.abs(e - Math.round(e)) > 1e-6) return null;
    dims.push(Math.round(e));
  }
  return dims;
}
