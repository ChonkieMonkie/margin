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

import { useEffect, useRef } from 'react';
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
    field.current = mf;

    const onInput = () => latest.current.onInput(mf.getValue('latex'));
    const onFocus = () => latest.current.onFocus();
    const onKey = (e: KeyboardEvent) => {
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

    mf.addEventListener('input', onInput);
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

  return <div className="math-field-host" ref={host} />;
}
