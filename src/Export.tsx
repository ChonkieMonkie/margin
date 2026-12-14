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

// Export (M6): an exercise or a folder to PDF (the system's print window, "Save as PDF") or to
// a .tex file. From the right-click menu of a folder or an exercise in the sidebar.

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { children, isLive, titleOf, type Library } from '@margin/library';
import type { LineResult } from '@margin/checker';
import { isMarker, lineNumbers, partLabel, sideStart } from '@margin/library';
import { Dialog } from './Dialog';
import { MathLine, MathText } from './Math';
import { Mark } from './Marks';
import { crumbs } from './Sidebar';
import { store } from './library/store';
import { inApp } from './library/backend';
import { checkLines } from './checkClient';
import { toTex, type ExportExercise, type ExportOptions } from './exportTex';

type Format = 'pdf' | 'tex';
interface Saved extends ExportOptions {
  format: Format;
}
const KEY = 'margin.export.v1';
const DEFAULTS: Saved = { format: 'pdf', marks: true, correct: false, perPage: true };
function readSaved(): Saved {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>) };
  } catch {
    return DEFAULTS;
  }
}

/** The exercises to export, in the order of the sidebar. */
export function exportList(lib: Library, id: string): string[] {
  if (lib.exercises.has(id)) return [id];
  const out: string[] = [];
  const walk = (f: string) => {
    const k = children(lib, f);
    for (const sub of k.folders) walk(sub.id);
    for (const x of k.exercises) if (isLive(lib, x.id)) out.push(x.id);
  };
  walk(id);
  return out;
}

async function gather(lib: Library, ids: string[], opts: ExportOptions): Promise<ExportExercise[]> {
  const out: ExportExercise[] = [];
  for (const id of ids) {
    const x = lib.exercises.get(id);
    if (!x) continue;
    const lines = [...(store.snapshot(id)?.lines ?? x.lines)];
    const results = opts.marks || opts.correct ? (await checkLines(lines)).results : undefined;
    out.push({ title: titleOf(x), place: x.folder === null ? '' : crumbs(lib, x.folder).join(' / '), lines, results });
  }
  return out;
}

const fileName = (name: string) => (name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Margin') + '.tex';

async function saveTex(name: string, text: string): Promise<boolean> {
  if (!inApp()) {
    // the browser preview: a download
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/x-tex' }));
    a.download = fileName(name);
    a.click();
    URL.revokeObjectURL(a.href);
    return true;
  }
  const { save } = await import('@tauri-apps/plugin-dialog');
  const path = await save({ defaultPath: fileName(name), filters: [{ name: 'LaTeX', extensions: ['tex'] }] });
  if (!path) return false;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('save_tex', { path, contents: text });
  return true;
}

export async function printPage(): Promise<void> {
  if (!inApp()) return window.print();
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('print_page');
}

/** What is printed: hidden on screen, the only thing shown when printing. */
export interface PrintJob {
  title: string;
  exercises: ExportExercise[];
  opts: ExportOptions;
  at: number;
}

export function PrintDoc({ job }: { job: PrintJob }) {
  const date = new Date(job.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return createPortal(
    <div className="print-doc" aria-hidden="true">
      {job.exercises.map((x, n) => {
        const nums = lineNumbers(x.lines);
        // a side calculation's lines are indented under the line they belong to (M7)
        let side = false;
        return (
          <section key={n} className={`print-ex ${job.opts.perPage && n > 0 ? 'new-page' : ''}`}>
            {x.place && <div className="print-place">{x.place}</div>}
            <h1>{x.title}</h1>
            {x.lines.map((latex, i) => {
              const label = partLabel(latex);
              if (label !== null) return <h2 key={i}>Part {label}</h2>;
              if (isMarker(latex)) {
                side = sideStart(latex) !== null;
                return null;
              }
              if (!latex.trim()) return null;
              const r: LineResult | undefined = x.results?.[i];
              const mark = job.opts.marks && r && !r.task ? r.status : undefined;
              const issue = r && r.status !== 'ok' ? (r.issues.find((s) => s.severity === r.status) ?? r.issues[0]) : undefined;
              const fix = r?.status === 'error' ? r.issues.find((s) => s.correct)?.correct : undefined;
              return (
                <div key={i} className={`print-line ${side ? 'side' : ''}`}>
                  <span className="print-num">{nums[i]}</span>
                  <span className="print-mark">{mark && <Mark status={mark} size={16} />}</span>
                  <div className="print-body">
                    <MathLine latex={latex} />
                    {job.opts.marks && issue && (
                      <div className={`print-note ${r?.status}`}>
                        <MathText text={issue.message} />
                      </div>
                    )}
                    {job.opts.correct && fix && (
                      <div className="print-fix">
                        Correct step: <MathLine latex={`= ${fix}`} />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}
      <div className="print-foot">
        {job.title} · checked with Margin, {date}
      </div>
    </div>,
    document.body,
  );
}

interface Props {
  lib: Library;
  /** The folder or exercise to export. */
  id: string;
  onClose: () => void;
  /** PDF: what to print; the app shows it and opens the print window. */
  onPrint: (job: PrintJob) => void;
}

export function ExportDialog({ lib, id, onClose, onPrint }: Props) {
  const [o, setO] = useState<Saved>(readSaved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(o)), [o]);

  const folder = lib.folders.get(id);
  const name = folder?.name ?? titleOf(lib.exercises.get(id) ?? { title: '', createdAt: 0 });
  const ids = exportList(lib, id);
  const set = (patch: Partial<Saved>) => setO((x) => ({ ...x, ...patch }));

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      const exercises = await gather(lib, ids, o);
      if (o.format === 'tex') {
        if (await saveTex(name, toTex(exercises, o, name))) onClose();
      } else {
        onPrint({ title: name, exercises, opts: o, at: Date.now() });
        onClose();
      }
    } catch (e) {
      setError(`Could not export: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={`Export “${name}”`}
      onCancel={onClose}
      buttons={[
        { label: 'Cancel', onClick: onClose },
        { label: busy ? 'Exporting…' : 'Export…', kind: 'primary', onClick: () => !busy && ids.length > 0 && void run() },
      ]}
    >
      <div className="export">
        <p className="export-what">
          {ids.length === 0 ? 'There are no exercises in this folder.' : folder ? `${ids.length === 1 ? '1 exercise' : `${ids.length} exercises`}, in the order of the sidebar.` : 'This exercise.'}
        </p>
        <label className="export-choice">
          <input type="radio" name="format" checked={o.format === 'pdf'} onChange={() => set({ format: 'pdf' })} />
          <span>
            <b>PDF</b>
            <span className="export-help">Opens the system’s print window: save as PDF, or print.</span>
          </span>
        </label>
        <label className="export-choice">
          <input type="radio" name="format" checked={o.format === 'tex'} onChange={() => set({ format: 'tex' })} />
          <span>
            <b>LaTeX (.tex)</b>
            <span className="export-help">One file to put in your own document or Overleaf.</span>
          </span>
        </label>
        <hr />
        <label className="export-check">
          <input type="checkbox" checked={o.marks} onChange={(e) => set({ marks: e.target.checked })} /> Marks and the checker’s notes
        </label>
        <label className="export-check">
          <input type="checkbox" checked={o.correct} onChange={(e) => set({ correct: e.target.checked })} /> The correct step under each wrong line
        </label>
        <label className="export-check">
          <input type="checkbox" checked={o.perPage} onChange={(e) => set({ perPage: e.target.checked })} /> One exercise per page
        </label>
        {error && <p className="export-error">{error}</p>}
      </div>
    </Dialog>
  );
}
