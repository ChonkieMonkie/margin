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

// A small modal question: a title, a sentence, and buttons. Escape cancels; Enter picks the main button.

import { useEffect, useRef } from 'react';

export interface DialogButton {
  label: string;
  kind?: 'primary' | 'danger' | 'plain';
  onClick: () => void;
}

interface Props {
  title: string;
  children?: React.ReactNode;
  buttons: DialogButton[];
  onCancel: () => void;
}

export function Dialog({ title, children, buttons, onCancel }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const cancel = useRef(onCancel);
  useEffect(() => {
    cancel.current = onCancel;
  });
  // once, when it opens: the page behind may draw again (autosave, a check) while it is open
  useEffect(() => {
    const before = document.activeElement;
    main.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel.current();
        return;
      }
      if (e.key !== 'Tab') return;
      // Tab stays in the dialog
      const stops = [...(box.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select, a[href]') ?? [])];
      if (!stops.length) return;
      const at = stops.indexOf(document.activeElement as HTMLElement);
      const end = e.shiftKey ? 0 : stops.length - 1;
      if (at !== -1 && at !== end) return;
      e.preventDefault();
      stops[e.shiftKey ? stops.length - 1 : 0].focus();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  const mainIndex = buttons.findIndex((b) => b.kind === 'primary' || b.kind === 'danger');
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div ref={box} className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title">
        <h2 id="dialog-title">{title}</h2>
        {children && <div className="dialog-body">{children}</div>}
        <div className="dialog-buttons">
          {buttons.map((b, i) => (
            <button key={b.label} ref={i === mainIndex ? main : undefined} className={b.kind ?? 'plain'} onClick={b.onClick}>
              {b.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
