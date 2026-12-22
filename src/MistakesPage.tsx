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

// "Mistakes" (M6): the error profile page. It reads the versions kept at each check, checks them
// again with today's checker (in the background worker) and counts the mistakes by kind and step.
// The results per version are kept in local storage, so only new checks are worked out the next
// time; they are worked out again with every new build of Margin (the checker may have changed).

import { useEffect, useMemo, useState } from 'react';
import { folderPath, mistakeScope, titleOf, type Library } from '@margin/library';
import { backend, type StoredVersion } from './library/backend';
import { store } from './library/store';
import { checkAll } from './checkPool';
import { MathLine, MathText } from './Math';
import { Icon } from './Marks';
import { findMistakes, profile, type Found, type Mistake } from './mistakes';
import { dayText, versionLines } from './History';

const CACHE_KEY = 'margin.mistakes.v1';
// a new build may have a new checker: its results are worked out again
const APP = String(import.meta.env.VITE_BUILD_ID ?? 'dev');

interface Cache {
  app: string;
  found: Record<string, Found[]>;
}
/** Kept while it is worked out too, so leaving the page halfway does not lose what is done. Only versions that still exist are kept. */
function writeCache(found: Record<string, Found[]>, versions: StoredVersion[]): void {
  const kept: Record<string, Found[]> = {};
  for (const v of versions) if (found[v.id]) kept[v.id] = found[v.id];
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ app: APP, found: kept }));
  } catch {
    // full: it is worked out again next time
  }
}
/** How often it is written while the versions are checked. */
const KEEP_MS = 3000;

function readCache(): Cache {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '') as Cache;
    if (c.app === APP && c.found && typeof c.found === 'object') return c;
  } catch {
    // none yet, or from another version: start over
  }
  return { app: APP, found: {} };
}

interface Loaded {
  versions: StoredVersion[];
  found: Found[];
}

/** Reads every checked version and its mistakes, with progress. */
function useMistakes(versionCount: number) {
  const [data, setData] = useState<Loaded | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const versions = (await backend.versions()).filter((v) => v.reason === 'check');
      const cache = readCache();
      const todo = versions.filter((v) => !cache.found[v.id]);
      if (todo.length && live) setProgress({ done: 0, total: todo.length });
      // several at a time, in their own workers (checkPool.ts)
      const lines = todo.map(versionLines);
      let finished = 0;
      let keptAt = Date.now();
      await checkAll(
        lines,
        (i, r) => {
          const v = todo[i];
          // (a check that did not finish is not kept: it is tried again the next time)
          if (r) cache.found[v.id] = findMistakes({ exercise: v.exercise, id: v.id, at: v.at, lines: lines[i] }, r.results);
          finished++;
          if (Date.now() - keptAt > KEEP_MS) {
            writeCache(cache.found, versions);
            keptAt = Date.now();
          }
          if (finished % 5 === 0 || finished === todo.length) setProgress({ done: finished, total: todo.length });
        },
        { live: () => live, group: (i) => todo[i].exercise },
      );
      if (todo.length) writeCache(cache.found, versions);
      if (live) {
        setData({ versions, found: versions.flatMap((v) => cache.found[v.id] ?? []) });
        setProgress(null);
      }
    })();
    return () => {
      live = false;
    };
  }, [versionCount]);
  return { data, progress };
}

const PERIODS = [
  { label: '30 days', ms: 30 * 24 * 60 * 60 * 1000 },
  { label: '90 days', ms: 90 * 24 * 60 * 60 * 1000 },
  { label: 'All', ms: Infinity },
];

function Spark({ weeks }: { weeks: number[] }) {
  const max = Math.max(1, ...weeks);
  return (
    <span className="spark" title="One bar per week, the last eight weeks" aria-hidden="true">
      {weeks.map((n, i) => (
        <i key={i} className={n ? 'on' : ''} style={{ height: 3 + (n / max) * 15 }} />
      ))}
    </span>
  );
}

const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
/** For the top card: ", in by parts" when every one was in that step, else "mostly" or "often". */
function inStep(m: Mistake): string {
  if (!m.stepName) return '';
  const main = m.steps[0].count;
  const how = main === m.count ? 'in' : main * 2 > m.count ? 'mostly in' : 'often in';
  return `, ${how} ${lower(m.stepName)}`;
}
/** The row's second line: the steps it was made in, "Integration by parts (2), other steps (1)". */
function stepsText(m: Mistake): string {
  const named = m.steps.filter((x) => x.step && x.name);
  if (!named.length) return '';
  if (named.length === 1 && named[0].count === m.count) return named[0].name;
  const shown = named.slice(0, 2);
  const rest = m.count - shown.reduce((n, x) => n + x.count, 0);
  const parts = shown.map((x, i) => `${i ? lower(x.name) : x.name} (${x.count})`);
  if (rest) parts.push(`other steps (${rest})`);
  return parts.join(', ');
}
const times = (n: number) => (n === 1 ? 'Once' : n === 2 ? 'Twice' : `${n} times`);

interface Props {
  lib: Library;
  /** The folder to start with (from its menu), or null for every course. */
  folder: string | null;
  setFolder: (id: string | null) => void;
  versionCount: number;
  openVersion: (v: StoredVersion) => void;
}

export function MistakesPage({ lib, folder, setFolder, versionCount, openVersion }: Props) {
  const { data, progress } = useMistakes(versionCount);
  const [period, setPeriod] = useState(2);
  const [open, setOpen] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  const scope = useMemo(() => mistakeScope(lib, folder), [lib, folder]);
  const list = useMemo(() => {
    if (!data) return [];
    const ms = PERIODS[period].ms;
    // after "Reset Mistakes" in Settings, only checks from then on
    const since = Math.max(Number.isFinite(ms) ? now - ms : -Infinity, lib.mistakesSince ?? -Infinity);
    return profile(data.found, { now, since: Number.isFinite(since) ? since : undefined, exercises: scope });
  }, [data, period, scope, now, lib.mistakesSince]);
  const byId = useMemo(() => new Map(data?.versions.map((v) => [v.id, v]) ?? []), [data]);
  const checks = data ? data.versions.filter((v) => scope.has(v.exercise) && v.at >= (lib.mistakesSince ?? -Infinity)).length : 0;
  const total = list.reduce((n, m) => n + m.count, 0);
  const exercises = new Set(list.flatMap((m) => m.examples.map((f) => f.exercise))).size;
  const top = list[0];

  // the folders to pick from: the courses (top level), and the folder picked from a menu
  const courses = [...lib.folders.values()].filter((f) => f.parent === null && f.trashedAt === null).sort((a, b) => a.name.localeCompare(b.name));
  const picked = folder ? lib.folders.get(folder) : undefined;
  const leftOut = [...lib.folders.values()].filter((f) => f.leftOut && f.trashedAt === null);
  const opened = list.find((m) => m.key === open) ?? (open === null ? top : undefined);

  return (
    <div className="mistakes-page">
      <div className="mistakes-head">
        <h1>Your mistakes</h1>
        <select className="course-pick" value={folder ?? ''} onChange={(e) => setFolder(e.target.value || null)} aria-label="Course">
          <option value="">All courses</option>
          {courses.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
          {picked && picked.parent !== null && <option value={picked.id}>{folderPath(lib, picked.id).map((f) => f.name).join(' / ')}</option>}
        </select>
        <span className="mode" role="radiogroup" aria-label="Period">
          {PERIODS.map((p, i) => (
            <button key={p.label} role="radio" aria-checked={period === i} className={period === i ? 'on' : ''} onClick={() => setPeriod(i)}>
              {p.label}
            </button>
          ))}
        </span>
      </div>

      {progress && (
        <div className="mistakes-progress" role="status">
          <span>
            Reading your checks… {progress.done} of {progress.total}
          </span>
          <span className="bar">
            <span style={{ width: `${(100 * progress.done) / Math.max(1, progress.total)}%` }} />
          </span>
          <span className="note">Only the first time: new checks are added as you go.</span>
        </div>
      )}

      {data && top && (
        <div className="mistakes-top">
          <span className="top-count">{top.count}×</span>
          <div>
            <div className="top-title">
              Most common: {top.name.charAt(0).toLowerCase() + top.name.slice(1)}
              {inStep(top)}
            </div>
            <div className="top-sub">
              {top.hint && (
                <>
                  <MathText text={top.hint} />{' '}
                </>
              )}
              {times(top.count)} in {top.exercises === 1 ? '1 exercise' : `${top.exercises} exercises`}
              {top.weeks[top.weeks.length - 1] === 0 ? '; none in the last week.' : '.'}
            </div>
          </div>
        </div>
      )}

      {data && (
        <div className="mistakes-count">
          {total === 0
            ? scope.size === 0
              ? 'No exercises here yet.'
              : `No mistakes found in ${checks === 1 ? '1 check' : `${checks} checks`}${period < 2 ? ' in this period' : ''}.`
            : `${total} ${total === 1 ? 'mistake' : 'mistakes'} in ${exercises === 1 ? '1 exercise' : `${exercises} exercises`}, from ${checks === 1 ? '1 check' : `${checks} checks`}`}
          {' · '}lines the checker could not decide are left out
          {lib.mistakesSince !== null &&
            ` · counted from ${new Date(lib.mistakesSince).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, when they were reset in Settings`}
        </div>
      )}

      <div className="mistake-list">
        {list.map((m) => {
          const isOpen = opened?.key === m.key;
          return (
            <div key={m.key} className={`mistake ${isOpen ? 'open' : ''}`}>
              <button className="mistake-row" onClick={() => setOpen(isOpen ? '' : m.key)} aria-expanded={isOpen}>
                <span className="mistake-n">{m.count}</span>
                <span className="mistake-what">
                  <span className="mistake-name">{m.name}</span>
                  <span className="mistake-sub">
                    {stepsText(m) ? `${stepsText(m)} · ` : ''}in {m.exercises === 1 ? '1 exercise' : `${m.exercises} exercises`}
                  </span>
                </span>
                <Spark weeks={m.weeks} />
                <span className="mistake-more">{isOpen ? 'Hide' : 'Examples'}</span>
              </button>
              {isOpen && (
                <div className="examples">
                  {m.examples.slice(0, 6).map((f) => {
                    const v = byId.get(f.version);
                    const x = lib.exercises.get(f.exercise);
                    return (
                      <div key={`${f.version}:${f.index}`} className="example">
                        <div className="ex-lines">
                          <div className="ex-math">
                            <MathLine latex={f.lineShown ?? f.line} />
                          </div>
                          {f.correct && (
                            <div className="ex-right">
                              <span className="ex-should">should be</span>
                              <div className="ex-math">
                                <MathLine latex={`= ${f.correctShown ?? f.correct}`} />
                              </div>
                            </div>
                          )}
                        </div>
                        {v && x && (
                          <button className="link ex-open" onClick={() => openVersion(v)} title="Open this version in the history">
                            {titleOf(x)}, {dayText(f.at, now)} →
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {m.examples.length > 6 && <div className="ex-more">and {m.examples.length - 6} more</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {leftOut.length > 0 && (
        <div className="left-out">
          <Icon name="folder" size={14} /> Left out:{' '}
          {leftOut.map((f, i) => (
            <span key={f.id}>
              {i > 0 && ', '}
              {folderPath(lib, f.id).map((x) => x.name).join(' / ')}{' '}
              <button className="link" onClick={() => void store.setLeftOut(f.id, false)}>
                Count it again
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

