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

// Where in a line of LaTeX the checker's wrong term is, to mark it: in red on the Mistakes page
// (mistakes.ts) and with the red line in the editor (MathField). One rule for both, so they agree.
// Pure: no UI.

/** Which characters of the LaTeX are in a superscript or subscript (an integral's limits, powers). */
function scripts(latex: string): boolean[] {
  const out = Array<boolean>(latex.length).fill(false);
  const stack: boolean[] = [];
  let pending = false; // a ^ or _ just seen: the next group or token is a script
  for (let i = 0; i < latex.length; i++) {
    const c = latex[i];
    const inside = stack.length > 0 && stack[stack.length - 1];
    if (c === '^' || c === '_') {
      out[i] = inside;
      pending = true;
      continue;
    }
    if (pending && c === ' ') {
      out[i] = inside;
      continue;
    }
    if (c === '{') {
      stack.push(pending || inside);
      out[i] = pending || inside;
      pending = false;
      continue;
    }
    if (c === '}') {
      out[i] = inside;
      stack.pop();
      continue;
    }
    if (pending) {
      // one token: a character, or a command such as \pi
      const m = c === '\\' ? /^\\[a-zA-Z]+|^\\./.exec(latex.slice(i)) : null;
      const len = m ? m[0].length : 1;
      for (let k = i; k < i + len && k < latex.length; k++) out[k] = true;
      i += len - 1;
      pending = false;
      continue;
    }
    out[i] = inside;
  }
  return out;
}

/**
 * The place to mark, as character positions [start, end) in the LaTeX: the term after the right
 * "=" (link n is the step to what follows the (n+1)-th "="), a whole term only (not the x of x^2,
 * not inside an integral's limits or a power), with or without its "+". With `sign` (a sign error)
 * only the sign: the term's own, or the + or − in front of it. Null when it is not there once and
 * plainly: nothing is marked rather than the wrong thing.
 */
export function findSpot(latex: string, term: string, link = 0, sign = false): { start: number; end: number } | null {
  const t = term.trim().replace(/^\+\s*/, '');
  if (!t || !balanced(t)) return null;
  // the top-level "=" signs
  const eqs: number[] = [];
  let depth = 0;
  for (let i = 0; i < latex.length; i++) {
    const c = latex[i];
    if (c === '{' || c === '(' || c === '[') depth++;
    else if (c === '}' || c === ')' || c === ']') depth--;
    else if (c === '=' && depth === 0) eqs.push(i);
  }
  const from = eqs[link] !== undefined ? eqs[link] + 1 : 0;
  const to = eqs[link + 1] ?? latex.length;
  const script = scripts(latex);
  const strict: number[] = [];
  const loose: number[] = [];
  for (let i = latex.indexOf(t, from); i >= 0 && i + t.length <= to; i = latex.indexOf(t, i + 1)) {
    if (script[i]) continue;
    const after = latex.slice(i + t.length, to).trimStart();
    const before = latex.slice(from, i).trimEnd();
    // not preceded by a factor
    if (before && !/[+\-=([{]$/.test(before) && !/^[+-]/.test(t)) continue;
    // not followed by a power, an index or more of a product; for a sign only the start matters
    // (the checker may name just the front of a term, "∫_2^4"), but a whole term wins
    if (/^[\^_({a-zA-Z0-9\\]/.test(after)) loose.push(i);
    else strict.push(i);
  }
  const hits = strict.length || !sign ? strict : loose;
  if (hits.length !== 1) return null;
  const at = hits[0];
  if (sign) {
    if (/^[+-]/.test(t)) return { start: at, end: at + 1 };
    const before = latex.slice(from, at).replace(/\s+$/, '');
    if (/[+-]$/.test(before)) return { start: from + before.length - 1, end: from + before.length };
  }
  return { start: at, end: at + t.length };
}

function balanced(s: string): boolean {
  let d = 0;
  for (const c of s) {
    if (c === '{') d++;
    else if (c === '}' && --d < 0) return false;
  }
  return d === 0;
}
