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

// Functions defined in an exercise ("f(x) = x e^x", "F(x) = \int_0^x f(t)\,dt") and used on later
// lines: values f(3), f(2x), g(f(x)), derivatives f'(x), f''(x), \frac{d}{dx} f(x), and
// derivatives of integrals with x in a limit (the fundamental theorem of calculus).

import { ce, type Expr } from './engine';

export type Funcs = Record<string, { variable: string; body: Expr; latex?: string }>;

type J = unknown;
const isArr = (j: J): j is J[] => Array.isArray(j);
const has = (j: J, name: string): boolean => JSON.stringify(j).includes(`"${name}"`);

type Box = Parameters<typeof ce.box>[0];
const box = (j: J): Expr => ce.box(j as unknown as Box);

/** d/dx of an integral \int_{a(x)}^{b(x)} h(t) dt: h(b) b' - h(a) a' (the integrand must not depend on x). */
function ftc(node: J[], x: string): J | null {
  const fn = node[1] as J[];
  const lim = node[2] as J[];
  if (!isArr(fn) || !isArr(lim) || lim.length < 4 || has(fn, x)) return null;
  let body = fn[1];
  if (isArr(body) && body[0] === 'Block' && body.length === 2) body = body[1];
  const t = fn[2] as string;
  const at = (limit: J) => box(body).subs({ [t]: box(limit) }).json;
  const dl = (limit: J) => ce.box(['D', box(limit).json, x]).evaluate().json;
  return ['Subtract', ['Multiply', at(lim[3]), dl(lim[3])], ['Multiply', at(lim[2]), dl(lim[2])]];
}

/**
 * d/dx of e. Integrals whose limits depend on x are differentiated with the fundamental theorem:
 * d/dx \int_{a(x)}^{b(x)} h(t) dt = h(b) b' - h(a) a'. Around them the usual rules are applied by
 * hand (sum, product, quotient, power, chain); everything else is left to the engine.
 */
export function differentiate(e: Expr, x: string): Expr {
  const d = (j: J): J => {
    if (!isArr(j) || !(JSON.stringify(j).includes('"Integrate"') && has(j, x))) return ce.box(['D', box(j).json, x]).evaluate().json;
    const [op, ...args] = j;
    if (op === 'Integrate') {
      const r = ftc(j, x);
      if (r) return r;
      throw new Error('integrand depends on x');
    }
    if (op === 'Add') return ['Add', ...args.map(d)];
    if (op === 'Subtract') return ['Subtract', d(args[0]), d(args[1])];
    if (op === 'Negate') return ['Negate', d(args[0])];
    if (op === 'Multiply') return ['Add', ...args.map((a, k) => ['Multiply', d(a), ...args.filter((_, i) => i !== k)])];
    if (op === 'Divide') return ['Divide', ['Subtract', ['Multiply', d(args[0]), args[1]], ['Multiply', args[0], d(args[1])]], ['Power', args[1], 2]];
    if (op === 'Power' && !has(args[1], x)) return ['Multiply', args[1], ['Power', args[0], ['Subtract', args[1], 1]], d(args[0])];
    if (typeof op === 'string' && args.length === 1) {
      // chain rule: outer'(u) u'
      const outer = ce.box(['D', [op, 'chainfix'], 'chainfix']).evaluate().subs({ chainfix: box(args[0]) });
      return ['Multiply', outer.json, d(args[0])];
    }
    throw new Error('cannot differentiate');
  };
  return box(d(e.json)).simplify();
}

/** The value of a call f(arg) or f^{(n)}(arg), or null when f is not defined. */
function callValue(funcs: Funcs, name: string, order: number, arg: Expr): Expr | null {
  const f = funcs[name];
  if (!f) return null;
  let body = f.body;
  for (let k = 0; k < order; k++) body = differentiate(body, f.variable);
  return body.subs({ [f.variable]: arg });
}

/**
 * Put the definitions into an expression: every call of a defined function becomes its body with
 * the argument put in, and \frac{d}{dx} of an expression with an integral uses the theorem.
 * Returns the expression unchanged when it has no calls.
 */
export function expandCalls(e: Expr, funcs: Funcs): Expr {
  if (!Object.keys(funcs).length) return e;
  let changed = false;
  const box = (j: J) => ce.box(j as Parameters<typeof ce.box>[0]);
  const walk = (j: J): J => {
    if (!isArr(j)) return j;
    const k = j.map((c, i) => (i === 0 ? c : walk(c)));
    // f'(x), f''(x): ["Apply", ["Derivative", "f", n], arg]
    if (k[0] === 'Apply' && isArr(k[1]) && k[1][0] === 'Derivative' && typeof k[1][1] === 'string' && k.length === 3) {
      const v = callValue(funcs, k[1][1], Number(k[1][2] ?? 1), box(k[2]));
      if (v) {
        changed = true;
        return v.json;
      }
    }
    // f(arg)
    if (typeof k[0] === 'string' && funcs[k[0]] && k.length === 2) {
      const v = callValue(funcs, k[0], 0, box(k[1]));
      if (v) {
        changed = true;
        return v.json;
      }
    }
    // \frac{d}{dx}(…) once the calls are put in
    if (k[0] === 'D' && changed && typeof k[2] === 'string' && k.length === 3) return differentiate(box(k[1]), k[2]).json;
    return k;
  };
  const out = walk(e.json);
  return changed ? box(out) : e;
}
