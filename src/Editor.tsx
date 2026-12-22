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


// The exercise sheet (layout A, "stacked lines", made calmer in M7): one step per line, rendered
// as math, with its number and mark in the margin. The line being edited shows its LaTeX in a
// strip joined to it. ⌘↩ checks every line with the checker package. A side calculation (M7)
// works out one piece of a line on its own, in a block under that line. It edits one exercise;
// the library (src/library) saves what it reports.

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
// the input helpers only: the checker itself runs in the background worker (checkClient.ts)
import { applyCompletion, braceEdit, latexCompletions, nextSlot, splitPasted, type Completion } from '@margin/checker/input';
import type { Issue, LineResult } from '@margin/checker';
import { checkLines } from './checkClient';
import { MathField } from './MathField';
import { authorOf, company, explain, isCloud, type AiSettings, type CloudId } from './ai';
import { Dialog } from './Dialog';
import { MathText } from './Math';
import { keys } from './platform';
import { Bulb, Cap, Icon, Mark } from './Marks';
import {
  SIDE_END,
  isMarker,
  isSideEnd,
  lineNumbers,
  nextLabel,
  openLines,
  partLabel,
  partLine,
  putInto,
  shapeLines,
  sideBlocks,
  sideLine,
  sideStart,
  startsWithRelation,
  unwrapPiece,
  worstMark,
  type Mark as LibraryMark,
  type SideBlock,
} from '@margin/library';

const isHead = (l: { latex: string }) => partLabel(l.latex) !== null;
const isSideHead = (l: { latex: string }) => sideStart(l.latex) !== null;
const isEnd = (l: { latex: string }) => isSideEnd(l.latex);
const isMark = (l: { latex: string }) => isMarker(l.latex);

interface Line {
  id: number;
  latex: string;
}

interface Checked {
  snapshot: Line[];
  results: Map<number, LineResult>;
  follows: Map<number, number>;
  ms: number;
  /** Counts the checks, so help that was opened starts closed after a new check. */
  run: number;
}

let nextId = 1;
let runs = 0;
const newLine = (latex = ''): Line => ({ id: nextId++, latex });

export const EXAMPLE = ['(x-3)^2-(x+1)(x-2)', '= x^2-6x+9-(x^2-x-2)', '= x^2-6x+9-x^2-x+2', '= -7x+11'];
const PLACEHOLDER = '(x-3)^2-(x+1)(x-2)';

const ORDINAL = ['1st', '2nd', '3rd'];
const ordinal = (n: number) => ORDINAL[n - 1] ?? `${n}th`;
/** How many "=" signs a line has (not ≤, ≥, ≠). */
const equalsCount = (latex: string) => (latex.match(/(?<![<>!\\])=/g) ?? []).length;
/** The key that is the same as the editor's report: no lines for an empty exercise. */
const reportKey = (title: string, latex: string[]) => JSON.stringify([title, latex.length === 1 && latex[0] === '' ? [] : latex]);

/** A side calculation's start line without its fold state: folding is not a change to check again. */
function unfolded(latex: string): string {
  const s = sideStart(latex);
  return s ? sideLine(s.piece) : latex;
}

let measure: CanvasRenderingContext2D | null = null;
/**
 * Scrolls a LaTeX box so its caret shows. Moving the caret by script (a completion, Tab to the next
 * slot) does not scroll the box in WebKit, so the newest text could be hidden past its right edge.
 */
function revealCaret(box: HTMLInputElement) {
  measure ??= document.createElement('canvas').getContext('2d');
  if (!measure) return;
  measure.font = getComputedStyle(box).font;
  const x = measure.measureText(box.value.slice(0, box.selectionEnd ?? box.value.length)).width;
  const room = 24;
  if (x - box.scrollLeft > box.clientWidth - room) box.scrollLeft = x - box.clientWidth + room;
  else if (x - box.scrollLeft < room) box.scrollLeft = Math.max(0, x - room);
}

/** Is the line at `index` inside a side calculation? */
function inSide(ls: readonly { latex: string }[], index: number): boolean {
  for (let j = index - 1; j >= 0; j--) {
    if (isSideEnd(ls[j].latex) || partLabel(ls[j].latex) !== null) return false;
    if (sideStart(ls[j].latex) !== null) return true;
  }
  return false;
}

/** The last index of the side calculations that follow the line at `index` (or `index` itself). */
function afterBlocks(ls: readonly { latex: string }[], index: number): number {
  let j = index;
  while (ls[j + 1] && sideStart(ls[j + 1].latex) !== null) {
    j++;
    while (ls[j] && !isSideEnd(ls[j].latex)) j++;
  }
  return Math.min(j, ls.length - 1);
}

/** Indexes of the lines that a folded side calculation hides (its lines and its end). */
function foldedIndexes(ls: readonly { latex: string }[]): Set<number> {
  const out = new Set<number>();
  for (const b of sideBlocks(ls.map((l) => l.latex))) if (b.folded) [...b.lines, b.end].forEach((i) => out.add(i));
  return out;
}

interface EditorProps {
  /** The app bar's slot where the editor puts its buttons. */
  toolbar: HTMLElement | null;
  /** Check when you move to another line (set in Settings). */
  autoCheck: boolean;
  /** Practice mode: only the mark first, help step by step. */
  practice: boolean;
  setPractice: (on: boolean) => void;
  /** AI explanations (Settings). */
  ai: AiSettings;
  /** "Don't ask again" in the dialog before the first send to a cloud provider. */
  onAiConsent: (provider: CloudId) => void;
  /** The exercise as it was when it was opened. The editor is remounted for another exercise. */
  initial: { title: string; lines: string[] };
  /** Put the caret in the title (a new exercise), with the name selected so typing replaces it. */
  focusTitle?: boolean;
  /** Shown when the title is empty: when the exercise was created. */
  titlePlaceholder: string;
  /** The exercise was checked before: check it again on opening, so its marks show at once. */
  checkOnOpen?: boolean;
  onChange: (title: string, lines: string[]) => void;
  onChecked: (mark: LibraryMark, parts: LibraryMark[]) => void;
  /** Bookmarked to come back to: after a clean check, offer to remove the bookmark. */
  flagged?: boolean;
  onUnflag?: () => void;
  /** An old version from the history: shown and checked, never changed. */
  readOnly?: boolean;
  /** Debug (Settings): "Checked in … ms" under the exercise. */
  showTimings?: boolean;
  /** "Export…" in the top bar's "⋯" menu. */
  onExport?: () => void;
}

/** The term a wrong line's error is about, for the underline in the math field. */
function wrongTerm(r: LineResult | undefined): { term: string; link?: number; sign?: boolean } | undefined {
  for (const i of r?.issues ?? []) {
    const d = i.diagnosis;
    // a sign error underlines only the sign
    if (i.severity === 'error' && (d.kind === 'sign' || d.kind === 'wrong-term' || d.kind === 'extra-term')) return { term: d.term, link: i.link, sign: d.kind === 'sign' };
  }
  return undefined;
}

/** The keys, for the ⌘/ window. */
const SHORTCUTS: [string, string][] = [
  ['Enter', 'Next line (on an empty last line of a side calculation: leave it)'],
  ['↑ ↓', 'Move between lines'],
  ['⌘↩', 'Check'],
  ["⌘'", 'Go to the next error'],
  ['\\', 'Type a LaTeX command (and show the line’s LaTeX)'],
  ['Esc', 'Hide the line’s LaTeX'],
  ['⌘J', 'Side calculation: work on the selected piece separately'],
  ['⌥↩', 'Insert a line above'],
  ['⌥↑ ⌥↓', 'Move the line up or down'],
  ['⇧⌘C', 'Copy the line as LaTeX'],
  ['⌘⇧L', 'Show the LaTeX of every line'],
  ['⌘⇧P', 'Answers or Practice'],
  ['⌘/', 'These keys'],
];

export function Editor({ toolbar, autoCheck, practice, setPractice, ai, onAiConsent, initial, focusTitle, titlePlaceholder, checkOnOpen, onChange, onChecked, flagged, onUnflag, readOnly, showTimings, onExport }: EditorProps) {
  const [title, setTitle] = useState(initial.title);
  const [lines, setLines] = useState<Line[]>(() => shapeLines(openLines(initial.lines)).map((l) => newLine(l)));
  const [focusedId, setFocusedId] = useState<number>(() => (lines.find((l) => !isMark(l)) ?? lines[0]).id);
  /** Which line to focus, and whether in the math field or in its LaTeX box. */
  const [focusReq, setFocusReq] = useState<{ id: number; nonce: number; atEnd: boolean; into: 'math' | 'source' } | null>(null);
  const sourceBoxes = useRef(new Map<number, HTMLInputElement>());
  /** Suggestions for the LaTeX command being typed in a source box. */
  const [complete, setComplete] = useState<{ id: number; start: number; caret: number; items: Completion[]; index: number } | null>(null);
  /** The LaTeX of every line ("Show source" in the ⋯ menu). */
  const [showSource, setShowSource] = useState(false);
  /** The LaTeX strip of the line being edited was hidden with Esc; "\" brings it back. */
  const [sourceHidden, setSourceHidden] = useState(false);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [checking, setChecking] = useState(false);
  /** A line's menu (right-click, or the handle in the margin). */
  const [menu, setMenu] = useState<{ id: number; x: number; y: number } | null>(null);
  /** The top bar's "⋯" menu. */
  const [more, setMore] = useState<{ x: number; y: number } | null>(null);
  const [shortcuts, setShortcuts] = useState(false);
  /** The selected piece of a line, for "Work on this separately". */
  const [selection, setSelection] = useState<{ id: number; latex: string } | null>(null);
  const selectionRef = useRef(selection);
  useEffect(() => {
    selectionRef.current = selection;
  });
  const nonce = useRef(0);
  const focusers = useRef(new Map<number, (atEnd: boolean) => void>());
  const titleBox = useRef<HTMLInputElement>(null);

  // Report changes (not the first render) to the library.
  const reported = useRef<string | null>(null);
  if (reported.current === null)
    reported.current = reportKey(
      initial.title,
      lines.map((l) => l.latex),
    );
  const onChangeRef = useRef(onChange);
  const onCheckedRef = useRef(onChecked);
  useEffect(() => {
    onChangeRef.current = onChange;
    onCheckedRef.current = onChecked;
  });
  useEffect(() => {
    const latex = lines.map((l) => l.latex);
    const key = reportKey(title, latex);
    if (key === reported.current || readOnly) return;
    reported.current = key;
    onChangeRef.current(title, latex);
  }, [title, lines, readOnly]);

  useEffect(() => {
    if (focusTitle) titleBox.current?.select();
  }, [focusTitle]);

  const focusLine = useCallback((id: number, atEnd = true, into: 'math' | 'source' = 'math') => {
    nonce.current += 1;
    setFocusedId(id);
    setFocusReq({ id, nonce: nonce.current, atEnd, into });
  }, []);

  /** Offers LaTeX commands for what is typed just before the caret. */
  const suggest = (id: number, box: HTMLInputElement) => {
    const caret = box.selectionStart ?? 0;
    const c = box.selectionEnd === caret ? latexCompletions(box.value, caret) : null;
    setComplete((old) =>
      c ? { id, ...c, caret, index: old?.id === id && old.start === c.start ? Math.min(old.index, c.items.length - 1) : 0 } : null,
    );
  };

  // A LaTeX box asked for focus: it exists once its line is the focused one.
  useEffect(() => {
    if (focusReq?.into !== 'source') return;
    const box = sourceBoxes.current.get(focusReq.id);
    if (!box) return;
    box.focus();
    const at = focusReq.atEnd ? box.value.length : 0;
    box.setSelectionRange(at, at);
    revealCaret(box);
  }, [focusReq]);

  const linesRef = useRef(lines);
  useEffect(() => {
    linesRef.current = lines;
  });
  /** Sets the lines now (for the next key) and for the render. */
  const commit = (next: Line[]) => {
    linesRef.current = next;
    setLines(next);
  };

  const readOnlyRef = useRef(readOnly);
  const checkQueued = useRef(false);
  const checkReq = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // One check at a time: a check asked for while one runs waits for it, and all such requests
  // become one check of the lines as they are then. The worker cannot stop a check halfway, so
  // sending each request would make it work through checks whose results are thrown away (seconds
  // each in a long exercise), long after the typing has stopped.
  const checkRunning = useRef(false);
  const checkAgain = useRef(false);
  const runCheck = useCallback(() => {
    const go = (): void => {
      if (checkQueued.current) return;
      checkQueued.current = true;
      setChecking(true);
      // A moment later, so several requests in a row (auto-check) become one check of the latest lines.
      setTimeout(() => {
        checkQueued.current = false;
        if (checkRunning.current) {
          checkAgain.current = true;
          return;
        }
        checkRunning.current = true;
        const current = linesRef.current;
        const req = ++checkReq.current;
        void checkLines(current.map((l) => l.latex)).then(({ results: res, follows, parts, ms, failed }) => {
          checkRunning.current = false;
          // the lines changed while this ran: check them again (unless they are back to what this
          // checked), but show these marks meanwhile, so editing during long checks still shows some
          const now = linesRef.current;
          const again =
            checkAgain.current && mounted.current && (now.length !== current.length || now.some((l, i) => l.latex !== current[i].latex));
          checkAgain.current = false;
          if (!mounted.current) return;
          // other lines were loaded (an earlier version, another exercise): this result is not needed
          if (req !== checkReq.current) {
            if (again) go();
            else setChecking(false);
            return;
          }
          const results = new Map<number, LineResult>();
          const fmap = new Map<number, number>();
          current.forEach((l, i) => {
            const r = res[i];
            if (r) results.set(l.id, r);
            const f = follows[i];
            if (f !== null) fmap.set(l.id, f);
          });
          setChecked({ snapshot: current.map((l) => ({ ...l })), results, follows: fmap, ms, run: ++runs });
          if (again) {
            // the saved state and the history wait for the check of the lines as they are now
            go();
            return;
          }
          setChecking(false);
          // (a check that did not finish says nothing about the solution: the saved mark stays)
          if (!readOnlyRef.current && !failed) onCheckedRef.current(worstMark(current.map((l, i) => (l.latex.trim() && !isMark(l) ? res[i]?.status : undefined))), parts);
        });
      }, 0);
    };
    go();
  }, []);

  // Opening an exercise that was checked before shows its marks at once (the check is
  // deterministic, so this gives the same result as last time).
  const openedChecked = useRef(checkOnOpen);
  useEffect(() => {
    if (openedChecked.current && linesRef.current.some((l) => l.latex.trim() !== '' && !isMark(l))) runCheck();
  }, [runCheck]);

  // Auto-check: moving to another line checks the solution, if anything changed since the last check.
  const checkedRef = useRef(checked);
  useEffect(() => {
    checkedRef.current = checked;
  });
  const lastFocused = useRef(focusedId);
  useEffect(() => {
    if (lastFocused.current === focusedId) return;
    const left = lastFocused.current;
    lastFocused.current = focusedId;
    setSelection(null);
    // An empty line you leave is removed, unless it is the last line. A moment after the move:
    // MathLive moves the focus only when it has finished with the key.
    setTimeout(() => {
      if (lastFocused.current === left) return;
      const ls = linesRef.current;
      const at = ls.findIndex((l) => l.id === left);
      if (at < 0 || at >= ls.length - 1 || ls[at].latex.trim() !== '' || isMark(ls[at])) return;
      // the only line of a part or of a side calculation stays, so it has somewhere to write
      if (at > 0 && (isHead(ls[at - 1]) || isSideHead(ls[at - 1])) && (isHead(ls[at + 1]) || isEnd(ls[at + 1]))) return;
      const hadFocus = document.activeElement;
      setLines((cur) => cur.filter((l) => l.id !== left));
      // If the removed field still had the focus, give it to the line you moved to.
      setTimeout(() => {
        if (document.activeElement === document.body && hadFocus !== document.body) focusers.current.get(lastFocused.current)?.(true);
      }, 0);
    }, 150);
    if (!autoCheck) return;
    const current = linesRef.current;
    const c = checkedRef.current;
    const changed =
      !c ||
      c.snapshot.length !== current.length ||
      current.some((l, i) => l.id !== c.snapshot[i].id || unfolded(l.latex) !== unfolded(c.snapshot[i].latex));
    if (changed && current.some((l) => l.latex.trim() !== '' && !isMark(l))) runCheck();
  }, [focusedId, autoCheck, runCheck]);

  const loadLines = useCallback(
    (latex: string[], newTitle?: string) => {
      const next = latex.length ? latex.map((l) => newLine(l)) : [newLine()];
      linesRef.current = next;
      lastFocused.current = next[0].id;
      setLines(next);
      if (newTitle !== undefined) setTitle(newTitle);
      // a check still running is for the old lines
      checkReq.current++;
      setChecked(null);
      focusLine(next[0].id);
    },
    [focusLine],
  );

  const setLatex = (index: number, latex: string) =>
    setLines((ls) => ls.map((l, i) => (i === index ? { ...l, latex } : l)));

  /** Adds the next part. Without parts yet, what is written becomes part a. */
  const labels = lines.filter(isHead).map((l) => partLabel(l.latex) ?? '');
  const addPart = () => {
    const ls = linesRef.current;
    let body = [...ls];
    // the empty "next step" line at the end goes; the new part gets its own
    if (body.length > 1 && body[body.length - 1].latex.trim() === '' && !isMark(body[body.length - 2])) body = body.slice(0, -1);
    const hasText = body.some((l) => l.latex.trim() !== '' && !isMark(l));
    const heads = body.filter(isHead).map((l) => partLabel(l.latex) ?? '');
    if (!heads.length && hasText) {
      body = [newLine(partLine('a')), ...body];
      heads.push('a');
    } else if (!heads.length) body = [];
    const line = newLine();
    commit([...body, newLine(partLine(nextLabel(heads))), line]);
    focusLine(line.id);
  };
  const removeHead = (index: number) => setLines((ls) => (ls.length > 1 ? ls.filter((_, i) => i !== index) : ls));

  /** Leaves a side calculation from its empty last line: that line goes, the caret goes to the line after the block. */
  const leaveSide = (index: number) => {
    const ls = linesRef.current;
    const rest = ls.filter((_, i) => i !== index);
    // the "%endside" is at `index` now
    const after = rest[index + 1];
    if (after && !isMark(after) && after.latex.trim() === '') {
      commit(rest);
      focusLine(after.id);
      return;
    }
    const line = newLine();
    commit([...rest.slice(0, index + 1), line, ...rest.slice(index + 1)]);
    focusLine(line.id);
  };

  /**
   * Enter: a new line under this one (after the side calculations of this line, if it has any).
   * On an empty line nothing happens (a new line would be removed again at once, and everything
   * would jump), except on the empty last line of a side calculation: Enter leaves it. When the
   * next line is empty already (the "Next step" line), Enter moves there instead of adding another.
   */
  const enter = (index: number, into: 'math' | 'source' = 'math') => {
    const ls = linesRef.current;
    const cur = ls[index];
    if (!cur) return;
    if (cur.latex.trim() === '') {
      if (ls[index + 1] && isEnd(ls[index + 1]) && !isSideHead(ls[index - 1])) leaveSide(index);
      return;
    }
    const at = afterBlocks(ls, index);
    const next = ls[at + 1];
    if (next && next.latex.trim() === '' && !isMark(next)) focusLine(next.id, true, into);
    else insertAfter(at, [''], into);
  };

  const insertAfter = (index: number, latex: string[] = [''], into: 'math' | 'source' = 'math') => {
    const added = latex.map((l) => newLine(l));
    const ls = linesRef.current;
    commit([...ls.slice(0, index + 1), ...added, ...ls.slice(index + 1)]);
    focusLine(added[added.length - 1].id, true, into);
  };

  /** The visible written line nearest to `index`, looking back first: where the caret goes after a removal. */
  const nearest = (ls: Line[], index: number, skip: (i: number) => boolean): Line | undefined => {
    const hidden = foldedIndexes(ls);
    const ok = (i: number) => i >= 0 && i < ls.length && !isMark(ls[i]) && !hidden.has(i) && !skip(i);
    for (let b = index - 1; b >= 0; b--) if (ok(b)) return ls[b];
    for (let a = index + 1; a < ls.length; a++) if (ok(a)) return ls[a];
    return undefined;
  };

  /** Removes a side calculation (from its "%side" line to its "%endside"); the caret goes to its line. */
  const removeSide = (start: number, into: 'math' | 'source' = 'math') => {
    const ls = linesRef.current;
    let end = start;
    while (end < ls.length && !isEnd(ls[end])) end++;
    const next = ls.filter((_, i) => i < start || i > end);
    const pick = nearest(ls, start, (i) => i >= start && i <= end);
    commit(next.length ? next : [newLine()]);
    if (pick) {
      lastFocused.current = pick.id;
      focusLine(pick.id, true, into);
    }
  };

  /** Backspace on an empty line, or "Delete line" in its menu. */
  const removeLine = (index: number, into: 'math' | 'source' = 'math', anyway = false) => {
    const ls = linesRef.current;
    if (ls.length <= 1 || isMark(ls[index])) return;
    const prev = ls[index - 1];
    const next = ls[index + 1];
    // the only line of a side calculation: the side calculation goes
    if (prev && isSideHead(prev) && next && isEnd(next)) return removeSide(index - 1, into);
    // the only line of a part stays (emptied, when asked to delete it)
    if (index > 0 && isHead(prev) && (index + 1 >= ls.length || isHead(next))) {
      if (anyway) setLatex(index, '');
      return;
    }
    const pick = nearest(ls, index, (i) => i === index);
    if (!pick) return;
    lastFocused.current = pick.id;
    commit(ls.filter((_, i) => i !== index));
    focusLine(pick.id, true, into);
  };

  const pasteLines = (index: number, pasted: string[]) => {
    if (!pasted.length) return;
    const [first, ...rest] = pasted;
    const ls = linesRef.current;
    const current = ls[index].latex;
    const added = rest.map((l) => newLine(l));
    // the rest goes after this line's side calculations, so they stay with it
    const at = afterBlocks(ls, index);
    const next = ls.map((l, i) => (i === index ? { ...l, latex: current ? current + first : first } : l));
    commit([...next.slice(0, at + 1), ...added, ...next.slice(at + 1)]);
    focusLine(added.length ? added[added.length - 1].id : ls[index].id);
  };

  // MathLive keeps focus until it has finished with a key, so the move happens just after it.
  // Keys that arrive before that (a held arrow key) count from the line we are moving to.
  // The target is kept by line id, since leaving an empty line removes it.
  const pendingMove = useRef<number | null>(null);
  const move = (id: number, dir: 'up' | 'down', into: 'math' | 'source' = 'math') => {
    const ls = linesRef.current;
    const hidden = foldedIndexes(ls);
    const pendingAt = pendingMove.current === null ? -1 : ls.findIndex((l) => l.id === pendingMove.current);
    const from = pendingAt >= 0 ? pendingAt : ls.findIndex((l) => l.id === id);
    let to = dir === 'up' ? from - 1 : from + 1;
    while (ls[to] && (isMark(ls[to]) || hidden.has(to))) to += dir === 'up' ? -1 : 1;
    if (from < 0 || to < 0 || to >= ls.length) return;
    const target = ls[to].id;
    if (into === 'source') {
      // A plain text box needs no wait.
      focusLine(target, true, 'source');
      return;
    }
    pendingMove.current = target;
    setFocusedId(target);
    setTimeout(() => {
      if (pendingMove.current !== target) return;
      pendingMove.current = null;
      const focusNow = focusers.current.get(target);
      if (focusNow) focusNow(dir === 'up');
      else focusLine(target, dir === 'up');
    }, 0);
  };

  /* ---------- side calculations (M7) ---------- */

  /** Starts a side calculation under line `index`: from a piece of it, or a free one (piece null). */
  const startSide = (index: number, piece: string | null) => {
    const ls = linesRef.current;
    if (!ls[index] || isMark(ls[index]) || inSide(ls, index) || readOnly) return;
    const at = afterBlocks(ls, index);
    const p = piece?.trim() ?? '';
    const head = newLine(sideLine(p));
    const first = newLine(p ? unwrapPiece(p) : '');
    const added = p ? [head, first, newLine(), newLine(SIDE_END)] : [head, first, newLine(SIDE_END)];
    commit([...ls.slice(0, at + 1), ...added, ...ls.slice(at + 1)]);
    setSelection(null);
    setSourceHidden(false);
    focusLine(added[p ? 2 : 1].id);
  };

  const toggleFold = (start: number) => {
    const ls = linesRef.current;
    const s = sideStart(ls[start]?.latex ?? '');
    if (!s) return;
    const b = sideBlocks(ls.map((l) => l.latex)).find((x) => x.start === start);
    // folding with the caret inside: it goes to the line the block belongs to
    if (!s.folded && b && b.lines.some((i) => ls[i].id === focusedId) && b.parent >= 0) focusLine(ls[b.parent].id);
    setLatex(start, sideLine(s.piece, !s.folded));
  };

  /** "Put into line N": a new main line after the block, line N with the piece replaced by the result. */
  const putBack = (b: SideBlock) => {
    const ls = linesRef.current;
    const written = b.lines.filter((i) => ls[i].latex.trim() !== '');
    const put = putInto(ls[b.parent].latex, b.piece, ls[written[written.length - 1]].latex);
    if (!put) return;
    const at = afterBlocks(ls, b.parent);
    const next = ls[at + 1];
    if (next && !isMark(next) && next.latex.trim() === '') {
      commit(ls.map((l, i) => (i === at + 1 ? { ...l, latex: put } : l)));
      focusLine(next.id);
    } else insertAfter(at, [put]);
  };

  /* ---------- a line's menu and its keys ---------- */

  const insertAbove = (index: number) => {
    const ls = linesRef.current;
    if (isMark(ls[index])) return;
    const line = newLine();
    commit([...ls.slice(0, index), line, ...ls.slice(index)]);
    focusLine(line.id);
  };

  /** Moves a line past its neighbour, never across a part heading or a side calculation's edge. */
  const moveLineBy = (index: number, dir: 'up' | 'down') => {
    const ls = linesRef.current;
    const j = dir === 'up' ? index - 1 : index + 1;
    // a line with a side calculation keeps it right after itself
    if (!ls[j] || isMark(ls[j]) || isMark(ls[index]) || (ls[index + 1] && isSideHead(ls[index + 1])) || (dir === 'down' && ls[j + 1] && isSideHead(ls[j + 1]))) return;
    const next = [...ls];
    [next[index], next[j]] = [next[j], next[index]];
    commit(next);
    focusLine(ls[index].id);
  };

  /** "Start a new part here": a part heading before this line (and "a" first, when there were no parts). */
  const partHere = (index: number) => {
    const ls = linesRef.current;
    const before = ls.slice(0, index);
    const heads = before.filter(isHead).map((l) => partLabel(l.latex) ?? '');
    if (!heads.length) {
      const text = before.some((l) => !isMark(l) && l.latex.trim() !== '');
      commit(text ? [newLine(partLine('a')), ...before, newLine(partLine('b')), ...ls.slice(index)] : [newLine(partLine('a')), ...ls]);
    } else commit([...before, newLine(partLine(nextLabel(heads))), ...ls.slice(index)]);
    focusLine(ls[index].id);
  };

  const copyLatex = (index: number) => void navigator.clipboard?.writeText(linesRef.current[index]?.latex ?? '').catch(() => {});

  /** ⌘J: a side calculation from the selected piece of the line, or a free one. */
  const sideFrom = (index: number) => {
    const ls = linesRef.current;
    const sel = selectionRef.current;
    startSide(index, sel && sel.id === ls[index]?.id ? sel.latex : null);
  };

  /** Keys in a line's math field that the editor handles: true when handled. */
  const keyCommand = (index: number) => (e: KeyboardEvent, latexMode: boolean): boolean => {
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    if (readOnly) return false;
    if (mod && !e.shiftKey && !e.altKey && k === 'j') return (sideFrom(index), true);
    if (e.altKey && !mod && e.key === 'Enter') return (insertAbove(index), true);
    if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return (moveLineBy(index, e.key === 'ArrowUp' ? 'up' : 'down'), true);
    if (mod && e.shiftKey && k === 'c') return (copyLatex(index), true);
    if (mod && !e.shiftKey && e.key === "'") return (jumpToIssue(), true);
    if (mod && !e.shiftKey && e.key === '/') return (setShortcuts(true), true);
    if (e.key === 'Escape' && !latexMode && !mod) return (setSourceHidden(true), true);
    if (e.key === '\\') setSourceHidden(false);
    return false;
  };

  /* ---------- what the check says ---------- */

  // Results stay shown after an edit, faded from the first changed line on.
  let firstStale = Infinity;
  if (checked) {
    const n = Math.max(lines.length, checked.snapshot.length);
    for (let i = 0; i < n; i++) {
      const a = lines[i];
      const b = checked.snapshot[i];
      if (!a || !b || a.id !== b.id || unfolded(a.latex) !== unfolded(b.latex)) {
        firstStale = i;
        break;
      }
    }
  }
  const stale = checked !== null && firstStale < Infinity;

  const statuses = checked
    ? lines.map((l) => {
        const r = l.latex.trim() && !isMark(l) ? checked.results.get(l.id) : undefined;
        return r?.task && r.status === 'ok' ? 'task' : r?.status;
      })
    : [];
  const count = (s: string) => statuses.filter((x) => x === s).length;
  const latexOf = lines.map((l) => l.latex);
  const nums = lineNumbers(latexOf);
  const blocks = sideBlocks(latexOf);
  const blockAt = new Map(blocks.map((b) => [b.start, b]));
  const hidden = foldedIndexes(lines);
  const partOf = (i: number) => {
    for (let j = i; j >= 0; j--) if (isHead(lines[j])) return partLabel(lines[j].latex);
    return null;
  };

  /** ⌘' and the summary: the next error or warning after the line being edited. */
  const jumpToIssue = () => {
    const ls = linesRef.current;
    const c = checkedRef.current;
    if (!c) return;
    const order = ls.flatMap((l, i) => {
      const s = l.latex.trim() && !isMark(l) ? c.results.get(l.id)?.status : undefined;
      return s === 'error' || s === 'warning' ? [i] : [];
    });
    if (!order.length) return;
    const cur = ls.findIndex((l) => l.id === lastFocused.current);
    const to = order.find((i) => i > cur) ?? order[0];
    // a folded side calculation opens to show it
    const holder = sideBlocks(ls.map((l) => l.latex)).find((b) => b.folded && b.lines.includes(to));
    if (holder) setLatex(holder.start, sideLine(holder.piece, false));
    focusLine(ls[to].id);
  };

  const practiceRef = useRef(practice);
  const setPracticeRef = useRef(setPractice);
  useEffect(() => {
    practiceRef.current = practice;
    setPracticeRef.current = setPractice;
  });
  const jumpRef = useRef(jumpToIssue);
  useEffect(() => {
    jumpRef.current = jumpToIssue;
  });

  // ⌘↩ anywhere in the window checks; ⌘⇧P switches Practice; ⌘' goes to the next error;
  // ⌘/ shows the keys; ⌘⇧L shows the LaTeX of every line.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === 'Enter' && mod) {
        e.preventDefault();
        runCheck();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setPracticeRef.current(!practiceRef.current);
      } else if (mod && !e.shiftKey && e.key === "'") {
        e.preventDefault();
        jumpRef.current();
      } else if (mod && !e.shiftKey && e.key === '/') {
        e.preventDefault();
        setShortcuts(true);
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'l' && !readOnlyRef.current) {
        e.preventDefault();
        setShowSource((s) => !s);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runCheck]);

  /** What an explanation of line i may send: the lines of its part up to it (user, 2026-12-13). */
  const contextOf = (i: number): AiContext => {
    let start = i;
    while (start > 0 && !isHead(lines[start - 1])) start--;
    const picked = lines.slice(start, i + 1).flatMap((l, k) => (isMark(l) || !l.latex.trim() ? [] : [{ latex: l.latex, n: nums[start + k] }]));
    return { lines: picked.map((p) => p.latex), numbers: picked.map((p) => p.n) };
  };
  // functions defined in the exercise, with their lines: the "Defined here" strip
  const defined = checked
    ? lines.flatMap((l, i) => {
        const d = l.latex.trim() && !isMark(l) ? checked.results.get(l.id)?.defines : undefined;
        return d ? [{ id: l.id, n: nums[i], tex: d }] : [];
      })
    : [];
  const written = lines.filter((l) => !isMark(l) && l.latex.trim() !== '').length;
  const isEmpty = written === 0 && lines.length === 1 && title === '';

  // the summary at the top: how it stands, and where the first error is
  const issueAt = statuses.findIndex((s) => s === 'error') >= 0 ? statuses.findIndex((s) => s === 'error') : statuses.findIndex((s) => s === 'warning');
  const where = issueAt >= 0 ? `${partOf(issueAt) !== null ? `${partOf(issueAt)}, ` : ''}line ${nums[issueAt]}` : '';
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const summary: { kind: string; text: string } | null = !checked
    ? null
    : stale
      ? { kind: 'stale', text: `Changed since the check · ${keys('⌘↩')}` }
      : count('error')
        ? { kind: 'error', text: `${plural(count('error'), 'error', 'errors')} · ${where}` }
        : count('warning')
          ? { kind: 'warning', text: `${plural(count('warning'), 'warning', 'warnings')} · ${where}` }
          : count('unknown')
            ? { kind: 'unknown', text: `${count('unknown')} cannot decide` }
            : count('ok')
              ? { kind: 'ok', text: 'All correct' }
              : null;

  /** The worst mark and a short count of a side calculation's lines, for its heading. */
  const sideSum = (b: SideBlock): { mark: LibraryMark; text: string } | null => {
    if (!checked || b.end >= firstStale) return null;
    const out = b.lines.filter((i) => lines[i].latex.trim()).map((i) => checked.results.get(lines[i].id)?.status);
    const mark = worstMark(out);
    const n = (s: string) => out.filter((x) => x === s).length;
    const text = n('error') ? plural(n('error'), 'error', 'errors') : n('warning') ? plural(n('warning'), 'warning', 'warnings') : n('unknown') ? 'cannot decide' : mark === 'ok' ? 'All correct' : '';
    return { mark, text };
  };
  /** "Put into line N" shows when the block was started from a piece and every step in it is right. */
  const canPut = (b: SideBlock) => {
    if (readOnly || !checked || !b.piece || b.parent < 0 || b.end >= firstStale) return false;
    const steps = b.lines.filter((i) => lines[i].latex.trim());
    const st = steps.map((i) => checked.results.get(lines[i].id)?.status);
    if (!st.some((s) => s === 'ok') || st.some((s) => s && s !== 'ok')) return false;
    return putInto(lines[b.parent].latex, b.piece, lines[steps[steps.length - 1]].latex) !== null;
  };

  const openMenu = (id: number, x: number, y: number) => {
    setMore(null);
    setMenu({ id, x: Math.min(x, window.innerWidth - 270), y: Math.min(y, window.innerHeight - 290) });
  };

  const menuIndex = menu ? lines.findIndex((l) => l.id === menu.id) : -1;
  const menuLine = menuIndex >= 0 ? lines[menuIndex] : null;
  const menuInSide = menuIndex >= 0 && inSide(lines, menuIndex);
  const act = (f: () => void) => {
    setMenu(null);
    f();
  };

  const row = (line: Line, i: number, side: boolean): ReactNode => {
    const res = checked?.results.get(line.id);
    const isStale = i >= firstStale;
    const show = res && line.latex.trim() !== '';
    const follows = !isStale ? checked?.follows.get(line.id) : undefined;
    const focused = line.id === focusedId && !readOnly;
    const next = lines[i + 1];
    const placeholder = line.latex !== '' ? '' : i === 0 ? PLACEHOLDER : !next || isMark(next) ? '\\text{Next step…}' : '';
    const sel = selection?.id === line.id && !readOnly && !side ? selection : null;
    return (
      <li
        key={line.id}
        className={`row ${side ? 'side' : ''} ${focused ? 'focused' : ''} ${isStale ? 'stale' : ''}`}
        onContextMenu={(e) => {
          if (readOnly) return;
          e.preventDefault();
          openMenu(line.id, e.clientX, e.clientY);
        }}
      >
        <div className="gutter">
          <span className="num">{nums[i]}</span>
          <span className="gutter-mark">{show && (res.task && res.status === 'ok' ? <span className="task-label" title="The equation to solve">Task</span> : <Mark status={res.status} size={side ? 16 : 18} />)}</span>
        </div>
        <div className="body">
          {sel && (
            <button className="sel-side" onMouseDown={(e) => e.preventDefault()} onClick={() => startSide(i, sel.latex)}>
              <Icon name="side" size={13} /> Work on this separately <kbd>{keys('⌘J')}</kbd>
            </button>
          )}
          <div className={`line-box ${!readOnly && (showSource || (focused && !sourceHidden)) ? 'with-source' : ''} ${focused ? 'on' : ''}`}>
            <div className="line-main">
              <MathField
                value={line.latex}
                readOnly={readOnly}
                underline={!isStale && !practice && show ? wrongTerm(res) : undefined}
                placeholder={placeholder}
                focusRequest={focusReq?.id === line.id && focusReq.into === 'math' ? { nonce: focusReq.nonce, atEnd: focusReq.atEnd } : undefined}
                onInput={(v) => setLatex(i, v)}
                onFocus={() => setFocusedId(line.id)}
                onEnter={() => enter(i)}
                onCheck={runCheck}
                onMove={(d) => move(line.id, d)}
                onDeleteEmpty={() => removeLine(i)}
                onPasteLines={(p) => pasteLines(i, p)}
                onSelect={(latex) => setSelection(latex ? { id: line.id, latex } : (s) => (s?.id === line.id ? null : s))}
                onKeyCommand={keyCommand(i)}
                register={(f) => (f ? focusers.current.set(line.id, f) : focusers.current.delete(line.id))}
              />
              {follows !== undefined && (
                <span className="follow-note" title={`Follows from line ${nums[follows]}, which has an error`}>
                  follows from {nums[follows]} ↑
                </span>
              )}
            </div>
            {!readOnly && (showSource || (focused && !sourceHidden)) && sourceBox(line, i)}
          </div>
          {show && (
            <LineMessages
              key={checked?.run}
              result={res}
              latex={line.latex}
              context={contextOf(i)}
              ai={ai}
              onAiConsent={onAiConsent}
              practice={practice}
              onReplace={readOnly ? undefined : (latex) => setLatex(i, latex)}
            />
          )}
        </div>
      </li>
    );
  };

  const sourceBox = (line: Line, i: number) => (
    <div className="source-wrap">
      <span className="source-tag" aria-hidden="true">
        TeX
      </span>
      <input
        ref={(el) => {
          if (el) sourceBoxes.current.set(line.id, el);
          else sourceBoxes.current.delete(line.id);
        }}
        className="source"
        value={line.latex}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-label={`LaTeX source of line ${nums[i]}`}
        aria-autocomplete="list"
        placeholder="LaTeX source"
        onFocus={() => setFocusedId(line.id)}
        onBlur={() => setComplete(null)}
        onChange={(e) => {
          setLatex(i, e.target.value);
          suggest(line.id, e.target);
        }}
        onSelect={(e) => suggest(line.id, e.currentTarget)}
        onKeyUp={(e) => e.key.startsWith('Arrow') && e.key !== 'ArrowUp' && e.key !== 'ArrowDown' && suggest(line.id, e.currentTarget)}
        onPaste={(e) => {
          const text = e.clipboardData.getData('text/plain');
          if (!text.includes('\n')) return;
          e.preventDefault();
          pasteLines(i, splitPasted(text));
        }}
        onKeyDown={(e) => {
          const box = e.currentTarget;
          const put = (edit: { value: string; selectionStart: number; selectionEnd: number }) => {
            // Write the new value now, so the caret can be put back right after.
            flushSync(() => setLatex(i, edit.value));
            box.setSelectionRange(edit.selectionStart, edit.selectionEnd);
            revealCaret(box);
          };
          const menu = complete?.id === line.id ? complete : null;
          if (menu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            const n = menu.items.length;
            setComplete({ ...menu, index: (menu.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n });
            return;
          }
          if (menu && e.key === 'Escape') {
            e.preventDefault();
            setComplete(null);
            return;
          }
          if (e.key === 'Escape') {
            // hide the strip; the caret goes back to the math
            e.preventDefault();
            setSourceHidden(true);
            focusLine(line.id);
            return;
          }
          if (e.key === 'Tab' && !e.shiftKey) {
            if (menu) {
              e.preventDefault();
              put(applyCompletion(box.value, menu.start, menu.caret, menu.items[menu.index]));
              setComplete(null);
              return;
            }
            const slot = nextSlot(box.value, box.selectionEnd ?? 0);
            if (slot !== null) {
              e.preventDefault();
              box.setSelectionRange(slot, slot);
              revealCaret(box);
            }
            return;
          }
          // Option is allowed: "{" and "[" need it on many keyboards.
          const edit = !e.metaKey && !e.ctrlKey ? braceEdit(box.value, box.selectionStart ?? 0, box.selectionEnd ?? 0, e.key) : null;
          if (edit) {
            e.preventDefault();
            put(edit);
            return;
          }
          if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
            e.preventDefault();
            setComplete(null);
            enter(i, 'source');
          } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey) {
            e.preventDefault();
            move(line.id, e.key === 'ArrowUp' ? 'up' : 'down', 'source');
          } else if (e.key === 'Backspace' && line.latex === '' && lines.length > 1) {
            e.preventDefault();
            removeLine(i, 'source');
          } else if (keyCommand(i)(e.nativeEvent, false) && e.key !== 'Escape') {
            e.preventDefault();
          }
        }}
      />
      {complete?.id === line.id && (
        <ul className="completions" role="listbox" aria-label="LaTeX suggestions">
          {complete.items.map((c, k) => (
            <li
              key={c.insert}
              role="option"
              aria-selected={k === complete.index}
              className={k === complete.index ? 'on' : ''}
              onMouseDown={(e) => {
                e.preventDefault();
                const box = sourceBoxes.current.get(line.id);
                if (!box) return;
                const edit = applyCompletion(box.value, complete.start, complete.caret, c);
                flushSync(() => setLatex(i, edit.value));
                box.setSelectionRange(edit.selectionStart, edit.selectionEnd);
                revealCaret(box);
                setComplete(null);
              }}
            >
              <code>{c.label}</code>
              {k === complete.index && <kbd>Tab</kbd>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className={`editor ${readOnly ? 'read-only' : ''}`}>
      {toolbar &&
        !readOnly &&
        createPortal(
          <>
            <span className="mode" role="radiogroup" aria-label={`Help mode (${keys('⌘⇧P')})`}>
              <button role="radio" aria-checked={!practice} className={!practice ? 'on' : ''} onClick={() => setPractice(false)} title="Answers: show what is wrong at once">
                <span className="long">Answers</span>
                <span className="short">A</span>
              </button>
              <button role="radio" aria-checked={practice} className={practice ? 'on practice' : ''} onClick={() => setPractice(true)} title={`Practice: only the mark first; ask for help step by step (${keys('⌘⇧P')})`}>
                <Cap /> <span className="long">Practice</span>
                <span className="short">P</span>
              </button>
            </span>
            <button
              className="tool icon more-toggle"
              aria-label="More"
              title="More"
              aria-expanded={more !== null}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setMenu(null);
                setMore((m) => (m ? null : { x: Math.min(r.left, window.innerWidth - 250), y: r.bottom + 6 }));
              }}
            >
              <Icon name="more" />
            </button>
            <button className="primary" onClick={runCheck} disabled={checking}>
              {checking ? 'Checking…' : 'Check'} <kbd>{keys('⌘↩')}</kbd>
            </button>
          </>,
          toolbar,
        )}
      <div className="sheet">
        <div className="doc-head">
          <input
            ref={titleBox}
            className="doc-title"
            value={title}
            readOnly={readOnly}
            placeholder={titlePlaceholder}
            aria-label="Exercise title"
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'ArrowDown') {
                e.preventDefault();
                const first = lines.find((l) => !isMark(l));
                if (first) focusLine(first.id);
              }
            }}
          />
          {summary && (
            <button
              className={`sum-chip ${summary.kind}`}
              aria-live="polite"
              onClick={summary.kind === 'stale' ? runCheck : jumpToIssue}
              disabled={summary.kind === 'ok' || summary.kind === 'unknown' || (summary.kind === 'stale' && !!readOnly)}
              title={summary.kind === 'stale' ? 'Check again' : summary.kind === 'error' || summary.kind === 'warning' ? `Go to the next one (${keys("⌘'")})` : undefined}
            >
              {summary.kind !== 'stale' && <Mark status={summary.kind === 'ok' ? 'ok' : summary.kind === 'unknown' ? 'unknown' : summary.kind === 'warning' ? 'warning' : 'error'} size={14} />}
              {summary.text}
            </button>
          )}
        </div>

        {defined.length > 0 && (
          <div className="defined" aria-label="Defined here">
            <span className="label">Defined here:</span>
            {defined.map((d) => (
              <button key={d.id} className="chip" title={`Line ${d.n}`} onClick={() => focusLine(d.id)}>
                <MathText text={`$${d.tex}$`} />
              </button>
            ))}
          </div>
        )}

        {checked && !stale && flagged && onUnflag && statuses.length > 0 && statuses.every((x) => !x || x === 'ok' || x === 'task') && statuses.some((x) => x === 'ok') && (
          <div className="unflag-offer">
            <Icon name="bookmark" /> All correct. Remove the bookmark?
            <button className="quiet" onClick={onUnflag}>
              Remove
            </button>
          </div>
        )}

        <ol className="lines">
          {lines.map((line, i) => {
            if (hidden.has(i)) return null;
            const label = partLabel(line.latex);
            if (label !== null) {
              const mark = checked && i < firstStale ? partMark(lines, i, checked.results) : '';
              return (
                <li key={line.id} className="part-head">
                  <span className="part-word">Part</span>
                  <input
                    className="part-label"
                    value={label}
                    readOnly={readOnly}
                    size={Math.max(1, label.length)}
                    aria-label="Part label"
                    spellCheck={false}
                    onChange={(e) => setLatex(i, partLine(e.target.value.replace(/\s+/g, '')))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'ArrowDown') {
                        e.preventDefault();
                        const n = lines.slice(i + 1).find((l) => !isMark(l));
                        if (n) focusLine(n.id);
                      }
                    }}
                  />
                  {mark && (
                    <span className="part-mark">
                      <Mark status={mark} size={18} />
                    </span>
                  )}
                  {!readOnly && (
                    <button className="tool icon part-remove" title="Remove this heading (its lines stay)" aria-label={`Remove the heading of part ${label}`} onClick={() => removeHead(i)}>
                      <Icon name="trash" size={13} />
                    </button>
                  )}
                </li>
              );
            }
            const b = blockAt.get(i);
            if (b) {
              const sum = sideSum(b);
              const parentNum = b.parent >= 0 ? nums[b.parent] : '';
              const w = b.lines.filter((k) => lines[k].latex.trim());
              const firstTex = w.length ? lines[w[0]].latex : '';
              const lastTex = w.length > 1 && startsWithRelation(lines[w[w.length - 1]].latex) ? lines[w[w.length - 1]].latex : '';
              return (
                <li key={line.id} className={`sc-head ${b.folded ? 'folded' : ''} ${b.end >= firstStale ? 'stale' : ''}`}>
                  <div className="gutter">
                    <span className="num" />
                    <span className="gutter-mark">{b.folded && sum?.mark && <Mark status={sum.mark} size={16} />}</span>
                  </div>
                  <div className="band">
                    <Icon name="side" size={13} className="side-icon" />
                    {b.folded ? (
                      <button className="side-fold-sum" onClick={() => toggleFold(i)} title="Open the side calculation">
                        <MathText text={`$${firstTex}${lastTex ? ` ${lastTex}` : ''}$`} />
                      </button>
                    ) : (
                      <span className="side-title">
                        Side calculation <span className="side-from">· {b.piece ? 'from' : 'beside'} line {parentNum}</span>
                      </span>
                    )}
                    <span className="spacer" />
                    {sum?.text && !b.folded && <span className={`side-count ${sum.mark}`}>{sum.text}</span>}
                    <button className="tool side-fold" onClick={() => toggleFold(i)} aria-expanded={!b.folded} title={b.folded ? 'Open' : 'Fold'}>
                      {b.folded ? `${w.length} ${w.length === 1 ? 'line' : 'lines'} ▸` : '▾'}
                    </button>
                    {!readOnly && !b.folded && (
                      <button className="tool icon side-remove" title="Remove the side calculation" aria-label={`Remove the side calculation of line ${parentNum}`} onClick={() => removeSide(i)}>
                        <Icon name="trash" size={13} />
                      </button>
                    )}
                  </div>
                </li>
              );
            }
            if (isEnd(line)) {
              const block = blocks.find((x) => x.end === i);
              const put = block && canPut(block);
              return (
                <li key={line.id} className="sc-end">
                  <div className="gutter" />
                  <div className="band">
                    {put && (
                      <button className="put-into" onClick={() => putBack(block)}>
                        Put into line {Number(nums[block.parent]) + 1}
                      </button>
                    )}
                  </div>
                </li>
              );
            }
            return row(line, i, inSide(lines, i));
          })}
        </ol>

        {!readOnly && written < 2 && !isEmpty && (
          <div className="key-hint">
            Enter: next line · {keys('⌘↩')}: check · \: a LaTeX command · {keys('⌘/')}: every key
          </div>
        )}

        {isEmpty && !readOnly && (
          <div className="empty">
            <h2>Write your solution, one step per line</h2>
            <p>
              Start with the task’s expression or equation. Type math directly, or LaTeX in the strip under the line. Press {keys('⌘↩')} and
              every line is checked against the one before.
            </p>
            <button className="link" onClick={() => loadLines(EXAMPLE, 'Example: expand and simplify')}>
              Try an example
            </button>
          </div>
        )}

        {!readOnly && written > 0 && (
          <div className="add-part-row">
            <button className="quiet add-part" onClick={addPart} title={`Add part ${nextLabel(labels.length ? labels : ['a'])}`}>
              <Icon name="plus" size={13} /> Part
            </button>
          </div>
        )}

        {showTimings && checked && <div className="timing">Checked in {checked.ms.toFixed(0)} ms</div>}
      </div>

      {menu && menuLine && (
        <>
          <div className="menu-backdrop" onMouseDown={() => setMenu(null)} onContextMenu={(e) => (e.preventDefault(), setMenu(null))} />
          <div className="menu line-menu" role="menu" style={{ left: menu.x, top: menu.y }} onKeyDown={(e) => e.key === 'Escape' && setMenu(null)}>
            <button role="menuitem" onClick={() => act(() => insertAbove(menuIndex))}>
              Insert a line above <kbd>{keys('⌥↩')}</kbd>
            </button>
            <button role="menuitem" disabled={menuInSide} onClick={() => act(() => sideFrom(menuIndex))}>
              Side calculation <kbd>{keys('⌘J')}</kbd>
            </button>
            <button role="menuitem" disabled={menuInSide || (menuIndex > 0 && isHead(lines[menuIndex - 1]))} onClick={() => act(() => partHere(menuIndex))}>
              Start a new part here
            </button>
            <hr />
            <button role="menuitem" onClick={() => act(() => moveLineBy(menuIndex, 'up'))}>
              Move up <kbd>{keys('⌥↑')}</kbd>
            </button>
            <button role="menuitem" onClick={() => act(() => moveLineBy(menuIndex, 'down'))}>
              Move down <kbd>{keys('⌥↓')}</kbd>
            </button>
            <button role="menuitem" onClick={() => act(() => copyLatex(menuIndex))}>
              Copy as LaTeX <kbd>{keys('⇧⌘C')}</kbd>
            </button>
            <hr />
            <button role="menuitem" className="danger" onClick={() => act(() => removeLine(menuIndex, 'math', true))}>
              Delete line
            </button>
          </div>
        </>
      )}

      {more && (
        <>
          <div className="menu-backdrop" onMouseDown={() => setMore(null)} />
          <div className="menu more-menu" role="menu" style={{ left: more.x, top: more.y }}>
            <button role="menuitem" onClick={() => (setShowSource((s) => !s), setMore(null))}>
              {showSource ? 'Hide source' : 'Show source'} <kbd>{keys('⌘⇧L')}</kbd>
            </button>
            <button role="menuitem" onClick={() => (setShortcuts(true), setMore(null))}>
              <Icon name="keyboard" size={14} /> Keyboard shortcuts <kbd>{keys('⌘/')}</kbd>
            </button>
            {onExport && (
              <button role="menuitem" onClick={() => (onExport(), setMore(null))}>
                <Icon name="export" size={14} /> Export…
              </button>
            )}
          </div>
        </>
      )}

      {shortcuts && (
        <Dialog title="Keyboard shortcuts" onCancel={() => setShortcuts(false)} buttons={[{ label: 'Close', kind: 'primary', onClick: () => setShortcuts(false) }]}>
          <table className="shortcuts">
            <tbody>
              {SHORTCUTS.map(([k, what]) => (
                <tr key={k}>
                  <td>
                    <kbd>{keys(k)}</kbd>
                  </td>
                  <td>{what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Dialog>
      )}
    </div>
  );
}

/** The lines an explanation sends, with their numbers as shown. */
interface AiContext {
  lines: string[];
  numbers: string[];
}

function LineMessages({ result, latex, context, ai, onAiConsent, practice, onReplace }: { result: LineResult; latex: string; context: AiContext; ai: AiSettings; onAiConsent: (p: CloudId) => void; practice: boolean; onReplace?: (latex: string) => void }) {
  const many = equalsCount(latex) >= 2;
  // "Use it" replaces the line only when it is a single "= …" step.
  const single = /^\s*=/.test(latex) && equalsCount(latex) === 1;
  return (
    <>
      {result.issues.map((issue, k) => (
        <IssueBox
          key={k}
          issue={issue}
          practice={practice}
          explainer={ai.provider !== 'off' && issue.severity !== 'unknown' ? { ai, context, onConsent: onAiConsent, run: (onText) => explain(ai, issue, context.lines, (k) => context.numbers[k], onText) } : undefined}
          where={many && issue.link !== undefined ? `At the ${ordinal(issue.link + 1)} “=”: ` : ''}
          use={onReplace && single && issue.correct ? () => onReplace(`= ${issue.correct}`) : undefined}
          addCondition={onReplace && issue.diagnosis.kind === 'condition-negative' && issue.diagnosis.suggest ? () => onReplace(`${latex.trimEnd()}, \\quad ${issue.diagnosis.kind === 'condition-negative' ? issue.diagnosis.suggest : ''}`) : undefined}
        />
      ))}
      {result.notes.map((n, k) => (
        <div key={k} className="note">
          <MathText text={n.message} />
        </div>
      ))}
    </>
  );
}

interface IssueBoxProps {
  issue: Issue;
  where: string;
  practice: boolean;
  /** Replace the line with the correct step. */
  use?: () => void;
  /** Write the suggested condition at the end of the line. */
  addCondition?: () => void;
  /** Ask the AI provider to explain this issue (when explanations are on). */
  explainer?: Explainer;
}

interface Explainer {
  ai: AiSettings;
  context: AiContext;
  onConsent: (p: CloudId) => void;
  /** Streams the text so far to `onText`; resolves with the whole explanation. */
  run: (onText: (soFar: string) => void) => Promise<string>;
}

/** Practice mode, first level: where the line is wrong, without saying what it should be. The key words are between ** **. */
function whereText(issue: Issue): string {
  switch (issue.diagnosis.kind) {
    case 'sign':
      return 'One term has the **wrong sign**.';
    case 'wrong-term':
      return 'One term is **wrong**.';
    case 'extra-term':
      return 'One term **should not be there**.';
    case 'dropped-term':
      return 'A term is **missing**.';
    case 'integrand-changed':
      return 'The **integrand** is not right.';
    case 'antiderivative':
      return 'The **antiderivative** is not right.';
    case 'limits-changed':
    case 'substitution-limits':
      return 'The **limits** are not right.';
    default:
      return 'Something is **wrong** on this line.';
  }
}

/** Text with its key words (between ** **) in bold, in the colour of the card's kind (user, 2026-12-14). */
function Keyed({ text }: { text: string }) {
  return (
    <>
      {text.split('**').map((t, k) =>
        k % 2 ? (
          <b key={k} className="kind">
            {t}
          </b>
        ) : (
          <span key={k}>{t}</span>
        ),
      )}
    </>
  );
}

/** "Sign error: the term …" → the kind ("Sign error") and the rest ("The term …"). */
function splitKind(message: string): { kind: string | null; rest: string } {
  const m = /^([^$:]{2,48}):\s+([\s\S]*)$/.exec(message);
  if (!m) return { kind: null, rest: message };
  return { kind: m[1], rest: m[2].charAt(0).toUpperCase() + m[2].slice(1) };
}

/**
 * One issue under a line, as one card (M7). Answers mode: the kind in bold, the diagnosis and the
 * correct step at once, "Why?" for the rule behind it. Practice mode: only where it is wrong
 * first, its key words in bold; the button steps Hint → what is wrong → the correct step.
 */
function IssueBox({ issue, where, practice, use, addCondition, explainer }: IssueBoxProps) {
  const [why, setWhy] = useState(false);
  const [level, setLevel] = useState(0);
  // the AI explanation: not asked, asking (with the text so far), the text, or why there is none
  const [ai, setAi] = useState<{ state: 'idle' | 'busy' | 'done' | 'failed'; text: string }>({ state: 'idle', text: '' });
  const [consent, setConsent] = useState<{ remember: boolean } | null>(null);
  const author = explainer ? authorOf(explainer.ai) : '';
  const send = () => {
    if (!explainer) return;
    setAi({ state: 'busy', text: '' });
    explainer.run((soFar) => setAi({ state: 'busy', text: soFar })).then(
      (text) => setAi({ state: 'done', text }),
      (e: unknown) => setAi({ state: 'failed', text: e instanceof Error ? e.message : String(e) }),
    );
  };
  const askAi = () => {
    if (!explainer || ai.state === 'busy') return;
    const p = explainer.ai.provider;
    if (isCloud(p) && !explainer.ai.consented.includes(p)) setConsent({ remember: true });
    else send();
  };
  const consentDialog =
    consent && explainer && isCloud(explainer.ai.provider)
      ? (() => {
          const p = explainer.ai.provider;
          const nums = explainer.context.numbers;
          const range = nums.length > 1 ? `lines ${nums[0]}–${nums[nums.length - 1]}` : `line ${nums[0] ?? ''}`;
          return (
            <Dialog
              title={`Send this step to ${company(p)}?`}
              onCancel={() => setConsent(null)}
              buttons={[
                { label: 'Cancel', onClick: () => setConsent(null) },
                {
                  label: 'Send',
                  kind: 'primary',
                  onClick: () => {
                    if (consent.remember) explainer.onConsent(p);
                    setConsent(null);
                    send();
                  },
                },
              ]}
            >
              <p>
                To explain line {nums[nums.length - 1]}, Margin sends <b>{range} of this exercise</b>, the checker’s note and the correct step to {author}.
                Nothing else: not the title, other exercises or anything about you. {company(p)} bills your account for the call.
              </p>
              <label className="dialog-check">
                <input type="checkbox" checked={consent.remember} onChange={(e) => setConsent({ remember: e.target.checked })} />
                Don’t ask again for {author}
              </label>
            </Dialog>
          );
        })()
      : null;
  const aiShown = ai.state === 'done' || (ai.state === 'busy' && ai.text);
  const aiButton =
    explainer && !aiShown ? (
      <button className="help explain" onClick={askAi} disabled={ai.state === 'busy'}>
        {ai.state === 'busy' ? 'Explaining…' : ai.state === 'failed' ? 'Try again' : 'Explain more'}
      </button>
    ) : null;
  const aiBox = explainer ? (
    <>
      {aiShown && (
        <div className="ai-box" aria-live="polite">
          <span className="ai-tag">AI · {author}</span>
          <span>
            <MathText text={ai.text} />
            {ai.state === 'busy' && <span className="ai-caret" aria-hidden="true" />}
          </span>
        </div>
      )}
      {ai.state === 'failed' && <div className="ai-failed">{ai.text}</div>}
      {consentDialog}
    </>
  ) : null;
  const correct = issue.correct ? (
    <div className="correct-step">
      <span className="math">
        <MathText text={`$= ${issue.correctShown ?? issue.correct}$`} />
      </span>
    </div>
  ) : null;
  const step = issue.step ? (
    <span className="card-step">
      <MathText text={issue.step.label} />
    </span>
  ) : null;
  const hintBox = (show: boolean) =>
    show && issue.hint ? (
      <div className="hint-box">
        <Bulb />
        <span>{issue.hint}</span>
      </div>
    ) : null;

  if (issue.severity === 'unknown') {
    return (
      <div className="issue unknown">
        <span className="msg">
          {where}
          <MathText text={issue.message} />
        </span>
      </div>
    );
  }

  const { kind, rest } = splitKind(issue.message);
  const text = (msg: string) => (
    <>
      {kind && <b className="kind">{kind}</b>}
      {kind && step && <span className="card-step-sep"> · </span>}
      {step}
      {(kind || step) && <br />}
      {where}
      <MathText text={msg} />
    </>
  );

  if (practice) {
    const steps = ['Hint', 'Show what is wrong', issue.correct ? 'Show the correct step' : ''].filter(Boolean);
    const next = steps[level];
    const shown = level >= 2;
    return (
      <div className={`card ${issue.severity}`}>
        <div className="card-text">
          {shown ? (
            // the correct answer comes at the next step, not inside the diagnosis
            text(rest.replace(/ \(correct: \$[^$]*\$\)/, ''))
          ) : (
            <>
              {step}
              {step && <br />}
              <Keyed text={issue.severity === 'error' ? whereText(issue) : 'This step is **only true sometimes**.'} />
            </>
          )}
        </div>
        {hintBox(level >= 1)}
        {level >= 3 && correct}
        {(next || (shown && addCondition) || (level >= 2 && aiButton)) && (
          <div className="card-actions">
            {next && (
              <button className="help" onClick={() => setLevel((l) => (l === 0 && !issue.hint ? 2 : l + 1))}>
                <Bulb /> {next}
                <span className="dots" aria-hidden="true">
                  {[0, 1, 2].map((d) => (
                    <i key={d} className={d < level ? 'on' : ''} />
                  ))}
                </span>
              </button>
            )}
            {shown && addCondition && (
              <button className="add-condition" onClick={addCondition}>
                Add condition
              </button>
            )}
            {level >= 2 && aiButton}
          </div>
        )}
        {level >= 2 && aiBox}
      </div>
    );
  }

  return (
    <div className={`card ${issue.severity}`}>
      <div className="card-text">{text(rest)}</div>
      {hintBox(why)}
      {correct}
      {(use || addCondition || issue.hint || aiButton) && (
        <div className="card-actions">
          {use && (
            <button className="use" onClick={use}>
              Use it
            </button>
          )}
          {addCondition && (
            <button className="add-condition" onClick={addCondition}>
              Add condition
            </button>
          )}
          {issue.hint && (
            <button className="help why" aria-pressed={why} onClick={() => setWhy((w) => !w)}>
              <Bulb /> Why?
            </button>
          )}
          {aiButton}
        </div>
      )}
      {aiBox}
    </div>
  );
}

/** A part's worst mark, for its heading (its lines and its side calculations' lines). */
function partMark(lines: Line[], head: number, results: Map<number, LineResult>): LibraryMark {
  const out: (string | undefined)[] = [];
  for (let i = head + 1; i < lines.length && !isHead(lines[i]); i++) if (lines[i].latex.trim() && !isMark(lines[i])) out.push(results.get(lines[i].id)?.status);
  return worstMark(out);
}
