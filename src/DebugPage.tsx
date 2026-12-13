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

// Runs the checker's test suite inside the app, to show that the CAS works in the webview too.
// With "through MathLive", every line is first put into a math field and read back, as if it
// had been typed in the editor, to catch LaTeX that MathLive rewrites in a way the checker
// reads differently.

import { useState } from 'react';
import { allCases, runCase, summarize, type CaseResult } from '@margin/checker/cases';
import { MathfieldElement } from 'mathlive';
import { LineReport } from './LineReport';

let probe: MathfieldElement | null = null;
/** Put a line into a hidden math field and read it back. */
function throughMathLive(latex: string): string {
  if (!probe) {
    probe = new MathfieldElement();
    probe.style.cssText = 'position: absolute; left: -10000px; top: 0; width: 600px';
    document.body.appendChild(probe);
  }
  probe.setValue(latex, { silenceNotifications: true, mode: 'math' });
  return probe.getValue('latex');
}

export function DebugPage() {
  const [results, setResults] = useState<CaseResult[]>([]);
  const [running, setRunning] = useState(false);
  const [onlyFailures, setOnlyFailures] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [ms, setMs] = useState(0);
  const [viaMathLive, setViaMathLive] = useState(false);
  const [rewritten, setRewritten] = useState(0);

  const run = async () => {
    setRunning(true);
    setResults([]);
    const t0 = performance.now();
    const out: CaseResult[] = [];
    let changed = 0;
    for (const c of allCases) {
      let tc = c;
      if (viaMathLive) {
        const lines = c.lines.map(throughMathLive);
        changed += lines.filter((l, k) => l !== c.lines[k]).length;
        tc = { ...c, lines };
      }
      out.push(runCase(tc));
      if (out.length % 8 === 0) {
        setResults([...out]);
        await new Promise((r) => setTimeout(r, 0)); // keep the window responsive
      }
    }
    setResults(out);
    setRewritten(changed);
    setMs(performance.now() - t0);
    setRunning(false);
  };

  const s = summarize(results);
  const shown = results.map((r, i) => ({ r, i })).filter(({ r }) => !onlyFailures || !r.pass);

  return (
    <section>
      <div className="row-tools">
        <button onClick={run} disabled={running}>
          {running ? `Running… ${results.length}/${allCases.length}` : `Run test suite (${allCases.length} solutions)`}
        </button>
        <label className="muted">
          <input type="checkbox" checked={viaMathLive} onChange={(e) => setViaMathLive(e.target.checked)} /> through
          MathLive
        </label>
        <label className="muted">
          <input type="checkbox" checked={onlyFailures} onChange={(e) => setOnlyFailures(e.target.checked)} /> only failures
        </label>
      </div>
      {results.length > 0 && (
        <p className={`summary ${s.passed === s.total && !running ? 'good' : ''}`}>
          {s.passed}/{s.total} passed · false alarms: {s.falseAlarms} · missed errors: {s.missed} · undecided lines:{' '}
          {s.undecidedLines}
          {!running && ` · ${(ms / 1000).toFixed(1)} s`}
          {!running && viaMathLive && ` · ${rewritten} lines rewritten by MathLive`}
        </p>
      )}
      <ul className="cases">
        {shown.map(({ r, i }) => (
          <li key={i} className={r.pass ? 'pass' : 'fail'}>
            <button className="case-head" onClick={() => setOpen(open === i ? null : i)}>
              <span className="badge">{r.pass ? 'pass' : 'FAIL'}</span>
              <span className="area">{r.testCase.area}</span>
              {r.testCase.name}
              <span className="ms">{r.ms.toFixed(0)} ms</span>
            </button>
            {open === i && (
              <ol className="report">
                {r.report.map((l, k) => (
                  <LineReport key={k} index={k} result={l} expectFlag={r.testCase.flag.includes(k)} />
                ))}
              </ol>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
