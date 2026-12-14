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

// A React wrapper around MathLive's <math-field>. The editor keeps the LaTeX string as the
// source of truth; the field shows it and reports what the user types.

import { useEffect, useRef, useState } from 'react';
import { findSpot } from './termSpot';
import { MathfieldElement } from 'mathlive';
import { splitPasted } from '@margin/checker/input';

// Offline: no fonts from a CDN (KaTeX's CSS already provides the same fonts) and no sounds.
MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;
MathfieldElement.keypressSound = null;
MathfieldElement.plonkSound = null;

export interface MathFieldProps {
  value: string;
  placeholder?: string;
  /** Changes when the editor wants this field focused. */
  focusRequest?: { nonce: number; atEnd: boolean };
  onInput: (latex: string) => void;
  onFocus: () => void;
  onEnter: () => void;
  onCheck: () => void;
  onMove: (direction: 'up' | 'down') => void;
  onDeleteEmpty: () => void;
  onPasteLines: (lines: string[]) => void;
  /** Gives the editor a way to focus this field at once (moving between lines must not wait for a render). */
  register?: (focus: ((atEnd: boolean) => void) | null) => void;
  /** Shown only: an old version in the history. */
  readOnly?: boolean;
  /**
   * The term the checker says is wrong (LaTeX), and which "=" of the line it follows (counted
   * from 0): underlined where it is found in the field. With `sign` (a sign error) only its sign
   * is underlined, or the + or − in front of it.
   */
  underline?: { term: string; link?: number; sign?: boolean };
  /** The selected LaTeX when a piece of the line is selected, null when the selection is empty. */
  onSelect?: (latex: string | null) => void;
  /** Keys the editor handles itself (line menu shortcuts, ⌘J …): return true to stop MathLive seeing the key. */
  onKeyCommand?: (e: KeyboardEvent, inLatexMode: boolean) => boolean;
}

/** The checker's term as written, and without the spacing and sizing MathLive may write otherwise. */
const termForms = (term: string) => [
  ...new Set([term, term.replace(/\\(?:left|right|displaystyle)\b/g, '').replace(/\\[,;:! ]|\\q?quad\b/g, '').replace(/\s+/g, '')]),
];

/**
 * The MathLive offsets [from, to] of a place in the field's LaTeX (`findSpot` in termSpot.ts): the
 * offsets whose LaTeX up to there is the same as the text before the place, and up to its end.
 * MathLive numbers every atom, an integral's limits too, so searching its atoms for the term could
 * find the "1" of a limit. Null when the field's LaTeX does not line up: then nothing is drawn.
 */
function offsetsOf(mf: MathfieldElement, latex: string, spot: { start: number; end: number }): [number, number] | null {
  // (MathLive writes a part without the spaces it puts in the whole: compare without them)
  const bare = (t: string) => t.replace(/\s+/g, '');
  const before = bare(latex.slice(0, spot.start));
  const upTo = bare(latex.slice(0, spot.end));
  let from = -1;
  for (let o = 0; o <= mf.lastOffset; o++) {
    const v = bare(mf.getValue(0, o, 'latex'));
    if (v === before) from = o;
    else if (v === upTo && from >= 0) return [from, o];
  }
  return null;
}

export function MathField(props: MathFieldProps) {
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<MathfieldElement | null>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    const mf = new MathfieldElement();
    mf.mathVirtualKeyboardPolicy = 'manual';
    mf.smartFence = true;
    mf.placeholder = latest.current.placeholder ?? '';
    mf.setValue(latest.current.value, { silenceNotifications: true, mode: 'math' });
    mf.readOnly = latest.current.readOnly ?? false;
    field.current = mf;

    const onInput = () => latest.current.onInput(mf.getValue('latex'));
    const onFocus = () => latest.current.onFocus();
    const onKey = (e: KeyboardEvent) => {
      if (latest.current.onKeyCommand?.(e, mf.mode === 'latex')) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        e.stopPropagation();
        latest.current.onCheck();
      } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey && mf.mode !== 'latex') {
        // In LaTeX mode (after typing "\") Enter finishes the command, as MathLive intends.
        e.preventDefault();
        e.stopPropagation();
        latest.current.onEnter();
      } else if (e.key === 'Backspace' && mf.getValue('latex') === '') {
        e.preventDefault();
        e.stopPropagation();
        latest.current.onDeleteEmpty();
      }
    };
    const onMoveOut = (e: CustomEvent<{ direction: string }>) => {
      if (e.detail.direction === 'upward' || e.detail.direction === 'downward') {
        e.preventDefault();
        latest.current.onMove(e.detail.direction === 'upward' ? 'up' : 'down');
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (!text.includes('\n')) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current.onPasteLines(splitPasted(text));
    };

    // Dead keys: on many keyboards (Swedish, German, …) "^" is typed as a dead key, and MathLive
    // inserts the composed text by guessing which key made each character. It can guess the key
    // that starts LaTeX mode, so "x^2" became "x\2". Composed text is inserted here instead ("^" and "_" as super- and subscript).
    let ending = false;
    const onCompositionEnd = (e: CompositionEvent) => {
      const text = e.data ?? '';
      if (ending || !text) return;
      e.stopImmediatePropagation();
      const sink = e.composedPath()[0];
      ending = true;
      // Let MathLive close its composition with nothing to insert.
      sink.dispatchEvent(new CompositionEvent('compositionend', { data: '', bubbles: true, composed: true }));
      ending = false;
      for (const ch of text) {
        if (mf.mode !== 'latex' && ch === '^') mf.executeCommand('moveToSuperscript');
        else if (mf.mode !== 'latex' && ch === '_') mf.executeCommand('moveToSubscript');
        else mf.executeCommand(['typedText', ch]);
      }
      latest.current.onInput(mf.getValue('latex'));
    };

    const onSelection = () => {
      const pick = mf.selectionIsCollapsed ? '' : mf.getValue(mf.selection, 'latex').trim();
      latest.current.onSelect?.(pick || null);
    };
    const onBlur = () => latest.current.onSelect?.(null);

    mf.addEventListener('input', onInput);
    mf.addEventListener('selection-change', onSelection);
    mf.addEventListener('blur', onBlur);
    mf.addEventListener('focus', onFocus);
    mf.addEventListener('keydown', onKey, { capture: true });
    mf.addEventListener('move-out', onMoveOut as EventListener);
    mf.addEventListener('paste', onPaste, { capture: true });
    mf.addEventListener('compositionend', onCompositionEnd, { capture: true });
    host.current?.appendChild(mf);
    latest.current.register?.((atEnd) => {
      mf.focus();
      mf.executeCommand(atEnd ? 'moveToMathfieldEnd' : 'moveToMathfieldStart');
    });
    return () => {
      latest.current.register?.(null);
      mf.removeEventListener('input', onInput);
      mf.removeEventListener('selection-change', onSelection);
      mf.removeEventListener('blur', onBlur);
      mf.removeEventListener('focus', onFocus);
      mf.removeEventListener('keydown', onKey, { capture: true });
      mf.removeEventListener('move-out', onMoveOut as EventListener);
      mf.removeEventListener('paste', onPaste, { capture: true });
      mf.removeEventListener('compositionend', onCompositionEnd, { capture: true });
      mf.remove();
      field.current = null;
    };
  }, []);

  // Show a value that changed outside the field (typed in the source box, pasted, loaded).
  useEffect(() => {
    const mf = field.current;
    if (mf && props.value !== mf.getValue('latex')) mf.setValue(props.value, { silenceNotifications: true, mode: 'math' });
  }, [props.value]);

  useEffect(() => {
    if (field.current) field.current.placeholder = props.placeholder ?? '';
  }, [props.placeholder]);

  useEffect(() => {
    if (field.current) field.current.readOnly = props.readOnly ?? false;
  }, [props.readOnly]);

  const nonce = props.focusRequest?.nonce;
  useEffect(() => {
    const mf = field.current;
    if (!mf || nonce === undefined) return;
    const doFocus = () => {
      mf.focus();
      mf.executeCommand(latest.current.focusRequest?.atEnd === false ? 'moveToMathfieldStart' : 'moveToMathfieldEnd');
    };
    // A field that was just created is not ready until MathLive has mounted it.
    doFocus();
    const frame = requestAnimationFrame(doFocus);
    mf.addEventListener('mount', doFocus, { once: true });
    return () => {
      cancelAnimationFrame(frame);
      mf.removeEventListener('mount', doFocus);
    };
  }, [nonce]);

  // The "where" underline: a red line under the wrong term, drawn over the field. MathLive
  // lays out the field a moment after it is mounted, so the place is looked up after a frame.
  const [line, setLine] = useState<{ left: number; width: number; top: number } | null>(null);
  const { value } = props;
  const underline = props.underline;
  const key = underline ? `${underline.link ?? ''}:${underline.sign ? 's' : ''}:${underline.term}` : '';
  useEffect(() => {
    const mf = field.current;
    const box = host.current;
    if (!mf || !box || !underline) {
      setLine(null);
      return;
    }
    const place = () => {
      const latex = mf.getValue('latex');
      const spot = termForms(underline.term)
        .map((t) => findSpot(latex, t, underline.link, underline.sign))
        .find((x) => x !== null);
      if (!spot) return setLine(null);
      const at = box.getBoundingClientRect();
      // A sign: the n-th + (or −) of the line is the n-th one drawn, so take it where it is now.
      const c = latex.slice(spot.start, spot.end);
      if (c === '+' || c === '-') {
        const glyph = c === '-' ? '\u2212' : '+';
        const drawn = [...(mf.shadowRoot?.querySelectorAll<HTMLElement>('[data-atom-id]') ?? [])].filter(
          (e) => !e.querySelector('[data-atom-id]') && (e.textContent ?? '').trim().replace('-', '\u2212') === glyph,
        );
        const written = latex.split(c).length - 1;
        if (drawn.length === written) {
          const n = latex.slice(0, spot.start).split(c).length - 1;
          const g = drawn[n].getBoundingClientRect();
          return setLine({ left: g.left - at.left, width: g.width, top: g.bottom - at.top + 1 });
        }
      }
      // MathLive keeps the places of the symbols from when it last drew them: drop them, so the
      // places below are where the symbols are now (a card that grew can have moved the field)
      const inner = (mf as unknown as { _mathfield?: { atomBoundsCache?: Map<string, unknown> } })._mathfield;
      const fresh = !!inner?.atomBoundsCache;
      inner?.atomBoundsCache?.clear();
      const r = offsetsOf(mf, latex, spot);
      if (!r) return setLine(null);
      let left = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      for (let o = r[0] + 1; o <= r[1]; o++) {
        const b = mf.getElementInfo(o)?.bounds;
        if (!b || b.width === 0) continue;
        left = Math.min(left, b.left);
        right = Math.max(right, b.right);
        bottom = Math.max(bottom, b.bottom);
      }
      if (!Number.isFinite(left)) return setLine(null);
      // MathLive keeps the places from when it last drew the field, so after the field moved
      // (a line above got taller or shorter) they are off by that move. The first symbol as
      // drawn now tells how much.
      const b1 = fresh ? undefined : mf.getElementInfo(r[0] + 1)?.bounds;
      let dx = 0;
      let dy = 0;
      if (b1) {
        const now = [...(mf.shadowRoot?.querySelectorAll<HTMLElement>('[data-atom-id]') ?? [])]
          .map((e) => e.getBoundingClientRect())
          .filter((x) => Math.abs(x.width - b1.width) < 0.5 && Math.abs(x.height - b1.height) < 0.5);
        const away = (x: DOMRect) => Math.hypot(x.left - b1.left, x.bottom - b1.bottom);
        const near = now.sort((a, b) => away(a) - away(b))[0];
        if (near) {
          dx = near.left - b1.left;
          dy = near.bottom - b1.bottom;
        }
      }
      setLine({ left: left + dx - at.left, width: right - left, top: bottom + dy - at.top + 1 });
    };
    // Again when anything around it moves (help opening or closing on a line above), and once
    // more after MathLive's own layout has settled.
    const frame = requestAnimationFrame(place);
    const later = setTimeout(place, 250);
    const ro = new ResizeObserver(place);
    ro.observe(box);
    ro.observe(box.closest('ol') ?? document.body);
    // And when MathLive draws the field again (focus, selection): the symbols can move then
    // without the field changing size. At most once a frame.
    let redraw = 0;
    const mo = new MutationObserver(() => {
      cancelAnimationFrame(redraw);
      redraw = requestAnimationFrame(place);
    });
    if (mf.shadowRoot) mo.observe(mf.shadowRoot, { childList: true, subtree: true });
    // and when the math fonts have loaded: the symbols get their real widths then
    let live = true;
    void document.fonts?.ready.then(() => live && place());
    document.fonts?.addEventListener('loadingdone', place);
    return () => {
      live = false;
      document.fonts?.removeEventListener('loadingdone', place);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(redraw);
      clearTimeout(later);
      ro.disconnect();
      mo.disconnect();
    };
    // the underline is looked up again only when the term or the text changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, value]);

  return (
    <div
      className="math-field-host"
      ref={host}
      // MathLive's own menu (Insert Matrix, Font Style …) never opens: it gives way to a
      // right-click that was already handled, and the line's menu is Margin's (M7)
      onContextMenuCapture={(e) => e.preventDefault()}
    >
      {line && <span className="where-line" style={{ left: line.left, width: line.width, top: line.top }} aria-hidden="true" />}
    </div>
  );
}
