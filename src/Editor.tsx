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

// The M1 editor (layout A, "stacked lines"): one step per line, rendered as math. The LaTeX
// source opens under the line you are on. ⌘↩ checks every line with the checker package.
// It edits one exercise; the library (src/library) saves what it reports.

import { useCallback, useEffect, useRef, useState } from 'react';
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
import { nextLabel, openLines, partLabel, partLine, worstMark, type Mark as LibraryMark } from '@margin/library';

const isHead = (l: { latex: string }) => partLabel(l.latex) !== null;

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

export function Editor({ toolbar, autoCheck, practice, setPractice, ai, onAiConsent, initial, focusTitle, titlePlaceholder, checkOnOpen, onChange, onChecked, flagged, onUnflag, readOnly }: EditorProps) {
  const [title, setTitle] = useState(initial.title);
  const [lines, setLines] = useState<Line[]>(() => openLines(initial.lines).map((l) => newLine(l)));
  const [focusedId, setFocusedId] = useState<number>(() => lines[0].id);
  /** Which line to focus, and whether in the math field or in its LaTeX box. */
  const [focusReq, setFocusReq] = useState<{ id: number; nonce: number; atEnd: boolean; into: 'math' | 'source' } | null>(null);
  const sourceBoxes = useRef(new Map<number, HTMLInputElement>());
  /** Suggestions for the LaTeX command being typed in a source box. */
  const [complete, setComplete] = useState<{ id: number; start: number; caret: number; items: Completion[]; index: number } | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [checking, setChecking] = useState(false);
  const nonce = useRef(0);
  const focusers = useRef(new Map<number, (atEnd: boolean) => void>());
  const titleBox = useRef<HTMLInputElement>(null);

  // Report changes (not the first render) to the library.
  const reported = useRef(JSON.stringify([initial.title, initial.lines]));
  const onChangeRef = useRef(onChange);
  const onCheckedRef = useRef(onChecked);
  useEffect(() => {
    onChangeRef.current = onChange;
    onCheckedRef.current = onChecked;
  });
  useEffect(() => {
    const latex = lines.map((l) => l.latex);
    const key = JSON.stringify([title, latex.length === 1 && latex[0] === '' ? [] : latex]);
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
  }, [focusReq]);

  const linesRef = useRef(lines);
  useEffect(() => {
    linesRef.current = lines;
  });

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
  const runCheck = useCallback(() => {
    if (checkQueued.current) return;
    checkQueued.current = true;
    setChecking(true);
    // A moment later, so several requests in a row (auto-check) become one check of the latest lines.
    setTimeout(() => {
      checkQueued.current = false;
      const current = linesRef.current;
      const req = ++checkReq.current;
      void checkLines(current.map((l) => l.latex)).then(({ results: res, follows, parts, ms }) => {
      // a newer check was asked for, or the exercise was closed: this result is not needed
      if (req !== checkReq.current || !mounted.current) return;
      const results = new Map<number, LineResult>();
      const fmap = new Map<number, number>();
      current.forEach((l, i) => {
        const r = res[i];
        if (r) results.set(l.id, r);
        const f = follows[i];
        if (f !== null) fmap.set(l.id, f);
      });
      setChecked({ snapshot: current.map((l) => ({ ...l })), results, follows: fmap, ms, run: ++runs });
      setChecking(false);
      if (!readOnlyRef.current) onCheckedRef.current(worstMark(current.map((l, i) => (l.latex.trim() ? res[i]?.status : undefined))), parts);
      });
    }, 0);
  }, []);

  // Opening an exercise that was checked before shows its marks at once (the check is
  // deterministic, so this gives the same result as last time).
  const openedChecked = useRef(checkOnOpen);
  useEffect(() => {
    if (openedChecked.current && linesRef.current.some((l) => l.latex.trim() !== '')) runCheck();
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
    // An empty line you leave is removed, unless it is the last line. A moment after the move:
    // MathLive moves the focus only when it has finished with the key.
    setTimeout(() => {
      if (lastFocused.current === left) return;
      const ls = linesRef.current;
      const at = ls.findIndex((l) => l.id === left);
      if (at < 0 || at >= ls.length - 1 || ls[at].latex.trim() !== '') return;
      // the only line of a part stays, so the part has somewhere to write
      if (at > 0 && isHead(ls[at - 1]) && isHead(ls[at + 1])) return;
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
      current.some((l, i) => l.id !== c.snapshot[i].id || l.latex !== c.snapshot[i].latex);
    if (changed && current.some((l) => l.latex.trim() !== '')) runCheck();
  }, [focusedId, autoCheck, runCheck]);

  const loadLines = useCallback(
    (latex: string[], newTitle?: string) => {
      const next = latex.length ? latex.map((l) => newLine(l)) : [newLine()];
      linesRef.current = next;
      lastFocused.current = next[0].id;
      setLines(next);
      if (newTitle !== undefined) setTitle(newTitle);
      setChecked(null);
      focusLine(next[0].id);
    },
    [focusLine],
  );

  const practiceRef = useRef(practice);
  const setPracticeRef = useRef(setPractice);
  useEffect(() => {
    practiceRef.current = practice;
    setPracticeRef.current = setPractice;
  });

  // ⌘↩ anywhere in the window checks; ⌘⇧P switches Practice.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        runCheck();
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setPracticeRef.current(!practiceRef.current);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runCheck]);

  const setLatex = (index: number, latex: string) =>
    setLines((ls) => ls.map((l, i) => (i === index ? { ...l, latex } : l)));

  /** Adds the next part. Without parts yet, what is written becomes part a. */
  const labels = lines.filter(isHead).map((l) => partLabel(l.latex) ?? '');
  const addPart = () => {
    const ls = linesRef.current;
    let body = [...ls];
    // the empty "next step" line at the end goes; the new part gets its own
    if (body.length > 1 && body[body.length - 1].latex.trim() === '' && !isHead(body[body.length - 2])) body = body.slice(0, -1);
    const hasText = body.some((l) => l.latex.trim() !== '');
    const heads = body.filter(isHead).map((l) => partLabel(l.latex) ?? '');
    if (!heads.length && hasText) {
      body = [newLine(partLine('a')), ...body];
      heads.push('a');
    } else if (!heads.length) body = [];
    const line = newLine();
    const next = [...body, newLine(partLine(nextLabel(heads))), line];
    linesRef.current = next;
    setLines(next);
    focusLine(line.id);
  };
  const removeHead = (index: number) => setLines((ls) => (ls.length > 1 ? ls.filter((_, i) => i !== index) : ls));

  /**
   * Enter: a new line under this one. On an empty line nothing happens (a new line would be
   * removed again at once, and everything would jump). When the next line is empty already
   * (the "Next step" line at the end), Enter moves there instead of adding another.
   */
  const enter = (index: number, into: 'math' | 'source' = 'math') => {
    const ls = linesRef.current;
    if (ls[index]?.latex.trim() === '') return;
    const next = ls[index + 1];
    if (next && next.latex.trim() === '') focusLine(next.id, true, into);
    else insertAfter(index, [''], into);
  };

  const insertAfter = (index: number, latex: string[] = [''], into: 'math' | 'source' = 'math') => {
    const added = latex.map((l) => newLine(l));
    setLines((ls) => [...ls.slice(0, index + 1), ...added, ...ls.slice(index + 1)]);
    focusLine(added[added.length - 1].id, true, into);
  };

  const removeLine = (index: number, into: 'math' | 'source' = 'math') => {
    if (lines.length <= 1) return;
    if (index > 0 && isHead(lines[index - 1]) && (index + 1 >= lines.length || isHead(lines[index + 1]))) return;
    let b = index - 1;
    while (b >= 0 && isHead(lines[b])) b--;
    let a = index + 1;
    while (a < lines.length && isHead(lines[a])) a++;
    const pick = b >= 0 ? lines[b] : lines[a];
    if (!pick) return;
    const before = pick.id;
    lastFocused.current = before;
    setLines((ls) => ls.filter((_, i) => i !== index));
    focusLine(before, true, into);
  };

  const pasteLines = (index: number, pasted: string[]) => {
    if (!pasted.length) return;
    const [first, ...rest] = pasted;
    const current = lines[index].latex;
    const added = rest.map((l) => newLine(l));
    setLines((ls) => [
      ...ls.slice(0, index),
      { ...ls[index], latex: current ? current + first : first },
      ...added,
      ...ls.slice(index + 1),
    ]);
    focusLine(added.length ? added[added.length - 1].id : lines[index].id);
  };

  // MathLive keeps focus until it has finished with a key, so the move happens just after it.
  // Keys that arrive before that (a held arrow key) count from the line we are moving to.
  // The target is kept by line id, since leaving an empty line removes it.
  const pendingMove = useRef<number | null>(null);
  const move = (id: number, dir: 'up' | 'down', into: 'math' | 'source' = 'math') => {
    const ls = linesRef.current;
    const pendingAt = pendingMove.current === null ? -1 : ls.findIndex((l) => l.id === pendingMove.current);
    const from = pendingAt >= 0 ? pendingAt : ls.findIndex((l) => l.id === id);
    let to = dir === 'up' ? from - 1 : from + 1;
    while (ls[to] && isHead(ls[to])) to += dir === 'up' ? -1 : 1;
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

  // Results stay shown after an edit, faded from the first changed line on.
  let firstStale = Infinity;
  if (checked) {
    const n = Math.max(lines.length, checked.snapshot.length);
    for (let i = 0; i < n; i++) {
      const a = lines[i];
      const b = checked.snapshot[i];
      if (!a || !b || a.id !== b.id || a.latex !== b.latex) {
        firstStale = i;
        break;
      }
    }
  }

  const statuses = checked
    ? lines.map((l) => {
        const r = l.latex.trim() ? checked.results.get(l.id) : undefined;
        return r?.task && r.status === 'ok' ? 'task' : r?.status;
      })
    : [];
  const count = (s: string) => statuses.filter((x) => x === s).length;
  // line numbers count the written lines, not the part headings
  const nums: number[] = [];
  lines.reduce((n, l) => (nums.push(isHead(l) ? n : n + 1), isHead(l) ? n : n + 1), 0);
  /** What an explanation of line i may send: the lines of its part up to it (user, 2026-12-13). */
  const contextOf = (i: number): AiContext => {
    let start = i;
    while (start > 0 && !isHead(lines[start - 1])) start--;
    const picked = lines.slice(start, i + 1).flatMap((l, k) => (isHead(l) || !l.latex.trim() ? [] : [{ latex: l.latex, n: nums[start + k] }]));
    return { lines: picked.map((p) => p.latex), numbers: picked.map((p) => String(p.n)) };
  };
  // functions defined in the exercise, with their lines: the "Defined here" strip
  const defined = checked
    ? lines.flatMap((l, i) => {
        const d = l.latex.trim() ? checked.results.get(l.id)?.defines : undefined;
        return d ? [{ id: l.id, n: nums[i], tex: d }] : [];
      })
    : [];
  const isEmpty = lines.length === 1 && lines[0].latex === '' && title === '';

  return (
    <div className={`editor ${readOnly ? 'read-only' : ''}`}>
      {toolbar && !readOnly &&
        createPortal(
          <>
            <button className="tool" onClick={() => setShowSource((s) => !s)} aria-pressed={showSource}>
              {showSource ? 'Hide source' : 'Show source'}
            </button>
            <span className="spacer" />
            <span className="mode" role="radiogroup" aria-label={`Help mode (${keys('⌘⇧P')})`}>
              <button role="radio" aria-checked={!practice} className={!practice ? 'on' : ''} onClick={() => setPractice(false)} title="Show what is wrong at once">
                Answers
              </button>
              <button role="radio" aria-checked={practice} className={practice ? 'on practice' : ''} onClick={() => setPractice(true)} title={`Only the mark first; ask for help step by step (${keys('⌘⇧P')})`}>
                <Cap /> Practice
              </button>
            </span>
            <button className="primary" onClick={runCheck} disabled={checking}>
              {checking ? 'Checking…' : 'Check'} <kbd>{keys('⌘↩')}</kbd>
            </button>
          </>,
          toolbar,
        )}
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
              focusLine(lines[0].id);
            }
          }}
        />
        {checked && statuses.some((x) => x && x !== 'task') && (
          <div className={`summary ${firstStale < Infinity ? 'stale' : ''}`} aria-live="polite">
            {count('error') > 0 && <span className="s-error"><Mark status="error" size={16} /> {count('error')} {count('error') === 1 ? 'error' : 'errors'}</span>}
            {count('warning') > 0 && <span className="s-warning"><Mark status="warning" size={16} /> {count('warning')} {count('warning') === 1 ? 'warning' : 'warnings'}</span>}
            {count('unknown') > 0 && <span className="s-unknown"><Mark status="unknown" size={16} /> {count('unknown')} cannot decide</span>}
            <span className="s-ok"><Mark status="ok" size={16} /> {count('ok')} correct</span>
          </div>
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

      {checked && firstStale === Infinity && flagged && onUnflag && statuses.length > 0 && statuses.every((x) => !x || x === 'ok' || x === 'task') && statuses.some((x) => x === 'ok') && (
        <div className="unflag-offer">
          <Icon name="bookmark" /> All correct. Remove the bookmark?
          <button className="quiet" onClick={onUnflag}>
            Remove
          </button>
        </div>
      )}

      {checked && firstStale < Infinity && (
        <div className="stale-note">
          Changed since the last check. {autoCheck ? `Move to another line or press ${keys('⌘↩')}` : `Press ${keys('⌘↩')}`} to check again.
        </div>
      )}

      <ol className="lines">
        {lines.map((line, i) => {
          const label = partLabel(line.latex);
          if (label !== null) {
            const sum = checked && i < firstStale ? partSummary(lines, i, checked.results) : null;
            const mark = sum?.mark ?? '';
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
                      const n = lines.slice(i + 1).find((l) => !isHead(l));
                      if (n) focusLine(n.id);
                    }
                  }}
                />
                {mark && (
                  <span className="part-mark">
                    <Mark status={mark} size={20} />
                  </span>
                )}
                <span className="part-sum">{sum?.text}</span>
                {!readOnly && <button className="tool icon part-remove" title="Remove this heading (its lines stay)" aria-label={`Remove the heading of part ${label}`} onClick={() => removeHead(i)}>
                  <Icon name="trash" size={13} />
                </button>}
              </li>
            );
          }
          const res = checked?.results.get(line.id);
          const stale = i >= firstStale;
          const show = res && line.latex.trim() !== '';
          const follows = !stale ? checked?.follows.get(line.id) : undefined;
          return (
            <li key={line.id} className={`row ${line.id === focusedId ? 'focused' : ''} ${stale ? 'stale' : ''}`}>
              <div className="gutter">
                <span className="num">{nums[i]}</span>
                {show && (res.task && res.status === 'ok' ? <span className="task-label" title="The equation to solve">Task</span> : <Mark status={res.status} />)}
              </div>
              <div className="body">
                <MathField
                  value={line.latex}
                  readOnly={readOnly}
                  underline={!stale && !practice && show ? wrongTerm(res) : undefined}
                  placeholder={i === 0 ? PLACEHOLDER : i === lines.length - 1 ? '\\text{Next step…}' : ''}
                  focusRequest={focusReq?.id === line.id && focusReq.into === 'math' ? { nonce: focusReq.nonce, atEnd: focusReq.atEnd } : undefined}
                  onInput={(v) => setLatex(i, v)}
                  onFocus={() => setFocusedId(line.id)}
                  onEnter={() => enter(i)}
                  onCheck={runCheck}
                  onMove={(d) => move(line.id, d)}
                  onDeleteEmpty={() => removeLine(i)}
                  onPasteLines={(p) => pasteLines(i, p)}
                  register={(f) => (f ? focusers.current.set(line.id, f) : focusers.current.delete(line.id))}
                />
                {!readOnly && (showSource || line.id === focusedId) && (
                  <div className="source-wrap">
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
                        if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
                          e.preventDefault();
                          setComplete(null);
                          enter(i, 'source');
                        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                          e.preventDefault();
                          move(line.id, e.key === 'ArrowUp' ? 'up' : 'down', 'source');
                        } else if (e.key === 'Backspace' && line.latex === '' && lines.length > 1) {
                          e.preventDefault();
                          removeLine(i, 'source');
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
                )}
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
                {follows !== undefined && (
                  <div className="follow-note">Follows from line {nums[follows]}, which has an error.</div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {isEmpty && !readOnly && (
        <div className="empty">
          <h2>Write your solution, one step per line</h2>
          <p>
            Start with the task’s expression or equation. Type math directly, or LaTeX in the source box. Press {keys('⌘↩')} and
            every line is checked against the one before.
          </p>
          <button className="link" onClick={() => loadLines(EXAMPLE, 'Example: expand and simplify')}>
            Try an example
          </button>
        </div>
      )}

      {!readOnly && <div className="add-part-row">
        <button className="quiet add-part" onClick={addPart} title="Add a part to this exercise">
          <Icon name="plus" size={13} /> Add part {nextLabel(labels.length ? labels : lines.some((l) => l.latex.trim()) ? ['a'] : [])}
        </button>
      </div>}

      {checked && <div className="timing">Checked in {checked.ms.toFixed(0)} ms</div>}

      <footer className="keys">
        <span>Enter: new line</span>
        <span>↑ ↓: move between lines</span>
        <span>{keys('⌘↩')}: check</span>
        <span>\ : type a LaTeX command</span>
        <span>Paste a LaTeX block to split it into lines</span>
      </footer>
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

/** Practice mode, first level: where the line is wrong, without saying what it should be. */
function whereText(issue: Issue): string {
  switch (issue.diagnosis.kind) {
    case 'sign':
      return 'One term has the wrong sign.';
    case 'wrong-term':
      return 'One term is wrong.';
    case 'extra-term':
      return 'One term should not be there.';
    case 'dropped-term':
      return 'A term is missing.';
    case 'integrand-changed':
      return 'The integrand is not right.';
    case 'antiderivative':
      return 'The antiderivative is not right.';
    case 'limits-changed':
    case 'substitution-limits':
      return 'The limits are not right.';
    default:
      return 'Something is wrong on this line.';
  }
}

/**
 * One issue under a line. Answers mode: the diagnosis and the correct step at once, and "Why?"
 * for the rule behind it. Practice mode: only "something is wrong" first; the button steps
 * Hint → what is wrong → the correct step.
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
  const aiPart = explainer ? (
    <div className="ai-part">
      {(ai.state === 'done' || (ai.state === 'busy' && ai.text)) && (
        <div className="ai-box" aria-live="polite">
          <span className="ai-tag">AI · {author}</span>
          <span>
            <MathText text={ai.text} />
            {ai.state === 'busy' && <span className="ai-caret" aria-hidden="true" />}
          </span>
        </div>
      )}
      {ai.state === 'failed' && <div className="ai-failed">{ai.text}</div>}
      {ai.state !== 'done' && !(ai.state === 'busy' && ai.text) && (
        <button className="help explain" onClick={askAi} disabled={ai.state === 'busy'}>
          {ai.state === 'busy' ? 'Explaining…' : ai.state === 'failed' ? 'Try again' : 'Explain more'}
        </button>
      )}
      {consentDialog}
    </div>
  ) : null;
  const correct = issue.correct ? (
    <div className="correct-step">
      <span className="label">Correct step</span>
      <span className="math">
        <MathText text={`$= ${issue.correctShown ?? issue.correct}$`} />
      </span>
      {use && <button onClick={use}>Use it</button>}
    </div>
  ) : null;
  const stepTag = issue.step ? (
    <div className="step-tag">
      <MathText text={issue.step.label} />
    </div>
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

  if (practice) {
    const steps = ['Hint', 'Show what is wrong', issue.correct ? 'Show the correct step' : ''].filter(Boolean);
    const next = steps[level];
    const shown = level >= 2;
    return (
      <>
        {stepTag}
        <div className={`issue ${issue.severity}`}>
          <span className="msg">
            {shown ? (
              <>
                {where}
                {/* the correct answer comes at the next step, not inside the diagnosis */}
                <MathText text={issue.message.replace(/ \(correct: \$[^$]*\$\)/, '')} />
              </>
            ) : (
              <span className="practice-msg">{issue.severity === 'error' ? whereText(issue) : 'This step is only true sometimes.'}</span>
            )}
          </span>
          {shown && addCondition && (
            <button className="add-condition" onClick={addCondition}>
              Add condition
            </button>
          )}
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
        </div>
        {hintBox(level >= 1)}
        {level >= 3 && correct}
        {level >= 2 && aiPart}
      </>
    );
  }

  return (
    <>
      {stepTag}
      <div className={`issue ${issue.severity}`}>
        <span className="msg">
          {where}
          <MathText text={issue.message} />
        </span>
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
      </div>
      {hintBox(why)}
      {correct}
      {aiPart}
    </>
  );
}

/** A part's worst mark and a short count ("1 error", "All correct"), for its heading. */
function partSummary(lines: Line[], head: number, results: Map<number, LineResult>): { mark: LibraryMark; text: string } {
  const out: (string | undefined)[] = [];
  for (let i = head + 1; i < lines.length && !isHead(lines[i]); i++) if (lines[i].latex.trim()) out.push(results.get(lines[i].id)?.status);
  const n = (s: string) => out.filter((x) => x === s).length;
  const say = (k: number, one: string, many: string) => (k ? `${k} ${k === 1 ? one : many}` : '');
  const text = [say(n('error'), 'error', 'errors'), say(n('warning'), 'warning', 'warnings'), say(n('unknown'), 'cannot decide', 'cannot decide')].filter(Boolean).join(' · ');
  const mark = worstMark(out);
  return { mark, text: text || (mark === 'ok' ? 'All correct' : '') };
}
