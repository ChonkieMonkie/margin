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

/**
 * Split pasted text into solution lines: one per text line. LaTeX row breaks (`\\`) at the end
 * of a line and alignment marks (`&`) from an `align` block are dropped; empty lines are skipped.
 * A `\\` inside a line (a matrix row) is kept.
 */
export function splitPasted(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .map((s) => s.replace(/\\\\\s*$/, ''))
    .map((s) => (s.includes('matrix}') ? s : s.replace(/&/g, '')).trim())
    .filter((s) => s !== '' && !/^\\(begin|end)\{(align|aligned|gather|equation)\*?\}$/.test(s));
}

export interface TextEdit {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

const PAIRS: Record<string, string> = { '{': '}', '[': ']', '(': ')' };
const CLOSERS = new Set(Object.values(PAIRS));

/** Are the unescaped open and close characters of this pair balanced? */
function balanced(s: string, open: string, close: string): boolean {
  const esc = (c: string) => c.replace(/[[\](){}]/g, '\\$&');
  const count = (c: string) => (s.match(new RegExp(`(?<!\\\\)${esc(c)}`, 'g')) ?? []).length;
  return count(open) === count(close);
}

/**
 * Bracket help for a LaTeX text box, as in a code editor: "{", "[" and "(" add their closing
 * partner (or wrap the selection); after "\left" the partner is "\right)" and so on. Typing a
 * closing character steps over one that is already there, and Backspace inside an empty pair
 * removes both. Returns null when the key should be handled as usual. "\{" and "\[" are left alone.
 */
export function braceEdit(value: string, start: number, end: number, key: string): TextEdit | null {
  const before = value.slice(0, start);
  const selected = value.slice(start, end);
  const after = value.slice(end);
  const close = PAIRS[key];
  if (close) {
    const left = /\\left$/.test(before);
    if (before.endsWith('\\') && !left) return null;
    // "(" and "[" right before a letter or digit just type themselves, so "(x" stays easy to write.
    if (key !== '{' && !selected && /^[\w\\]/.test(after)) return null;
    const closing = left ? `\\right${close}` : close;
    return { value: `${before}${key}${selected}${closing}${after}`, selectionStart: start + 1, selectionEnd: end + 1 };
  }
  if (CLOSERS.has(key) && start === end) {
    const open = Object.keys(PAIRS).find((k) => PAIRS[k] === key)!;
    if (after.startsWith(`\\right${key}`)) return { value, selectionStart: start + 7, selectionEnd: start + 7 };
    if (after.startsWith(key) && balanced(value, open, key)) return { value, selectionStart: start + 1, selectionEnd: start + 1 };
    return null;
  }
  if (key === 'Backspace' && start === end) {
    const pair = Object.entries(PAIRS).find(([o, c]) => before.endsWith(`\\left${o}`) && after.startsWith(`\\right${c}`));
    if (pair) return { value: before.slice(0, -6) + after.slice(7), selectionStart: start - 6, selectionEnd: start - 6 };
    const simple = Object.entries(PAIRS).find(([o, c]) => before.endsWith(o) && !before.endsWith(`\\${o}`) && after.startsWith(c));
    if (simple) return { value: before.slice(0, -1) + after.slice(1), selectionStart: start - 1, selectionEnd: start - 1 };
  }
  return null;
}

/** Tab with no suggestion open: jump into the next empty "{}" after the caret, or out of the current "{…}". */
export function nextSlot(value: string, caret: number): number | null {
  const empty = value.indexOf('{}', caret);
  if (empty >= 0) return empty + 1;
  const close = value.indexOf('}', caret);
  return close >= 0 ? close + 1 : null;
}

export interface Completion {
  /** What the list shows, e.g. "\frac{}{}". */
  label: string;
  /** What is inserted. */
  insert: string;
  /** Where the caret goes, counted from the start of `insert`. */
  caret: number;
}

// The commands offered while typing "\…", most used first. "§" marks the caret; without it the
// caret goes into the first "{}", or after the command.
const COMMANDS = [
  '\\frac{}{}', '\\sqrt{}', '\\sqrt[]{}', '\\int', '\\int_{}^{}', '\\iint', '\\sum_{}^{}', '\\prod_{}^{}',
  '\\lim_{x \\to §}', '\\infty', '\\to', '\\cdot', '\\times', '\\div', '\\pm', '\\mp',
  '\\left(§\\right)', '\\left[§\\right]', '\\left|§\\right|', '\\left\\{§\\right\\}',
  '\\sin', '\\cos', '\\tan', '\\cot', '\\sec', '\\csc', '\\arcsin', '\\arccos', '\\arctan', '\\sinh', '\\cosh', '\\tanh',
  '\\ln', '\\log', '\\log_{}', '\\exp', '\\pi', '\\theta', '\\alpha', '\\beta', '\\gamma', '\\delta', '\\Delta', '\\varepsilon',
  '\\epsilon', '\\lambda', '\\mu', '\\nu', '\\rho', '\\sigma', '\\tau', '\\phi', '\\varphi', '\\omega', '\\Omega', '\\psi', '\\xi', '\\eta', '\\zeta', '\\kappa', '\\chi',
  '\\partial', '\\nabla', '\\le', '\\leq', '\\ge', '\\geq', '\\ne', '\\neq', '\\approx', '\\equiv', '\\sim',
  '\\Rightarrow', '\\Leftrightarrow', '\\implies', '\\iff', '\\in', '\\notin', '\\subset', '\\cup', '\\cap', '\\emptyset',
  '\\mathbb{}', '\\mathrm{}', '\\text{}', '\\vec{}', '\\hat{}', '\\bar{}', '\\overline{}', '\\dot{}', '\\binom{}{}', '\\dfrac{}{}',
  '\\begin{pmatrix}§\\end{pmatrix}', '\\begin{bmatrix}§\\end{bmatrix}', '\\det', '\\lor', '\\land', '\\quad', '\\ldots', '\\cdots',
  '\\displaystyle', '\\circ', '\\angle', '\\degree', '\\mathbf{}',
].map((t): Completion => {
  const mark = t.indexOf('§');
  const insert = t.replace('§', '');
  const brace = insert.indexOf('{}');
  return { label: insert, insert, caret: mark >= 0 ? mark : brace >= 0 ? brace + 1 : insert.length };
});
// Short names for environments: "\cases" writes a system of equations.
const SYSTEM = '\\begin{cases} ';
COMMANDS.push({ label: '\\cases', insert: SYSTEM + ' \\\\  \\end{cases}', caret: SYSTEM.length });

/**
 * Suggestions for the LaTeX command being typed just before the caret ("\fr" → "\frac{}{}").
 * Null when the caret is not right after "\" and at least one letter, or when the only match is
 * exactly what is already typed.
 */
export function latexCompletions(value: string, caret: number, max = 6): { start: number; items: Completion[] } | null {
  const m = value.slice(0, caret).match(/\\([a-zA-Z]+)$/);
  if (!m || /^[a-zA-Z]/.test(value.slice(caret))) return null;
  const typed = '\\' + m[1];
  const items = COMMANDS.filter((c) => c.label.startsWith(typed));
  // An exact command name first (\in before \infty), then the list order.
  items.sort((a, b) => Number(cmd(b) === typed) - Number(cmd(a) === typed));
  if (!items.length || (items.length === 1 && items[0].insert === typed)) return null;
  return { start: caret - typed.length, items: items.slice(0, max) };
}
const cmd = (c: Completion) => c.label.match(/^\\[a-zA-Z]+/)?.[0] ?? '';

/** Puts a suggestion in place of the typed command. */
export function applyCompletion(value: string, start: number, caret: number, c: Completion): TextEdit {
  const at = start + c.caret;
  return { value: value.slice(0, start) + c.insert + value.slice(caret), selectionStart: at, selectionEnd: at };
}
