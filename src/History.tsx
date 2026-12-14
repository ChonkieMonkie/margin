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

// The history of an exercise (M6): every version the library kept, newest first, in a drawer
// beside the exercise. Picking one shows it in place, read only (App renders it); the current
// text is at the top. Versions are only read here: restoring adds a new one (store.restore).

import { useEffect, useState } from 'react';
import { isMarker, lineNumbers, parseStatus, type Mark as LibraryMark } from '@margin/library';
import { backend, type StoredVersion } from './library/backend';
import { checkLines } from './checkClient';
import { Icon, Mark } from './Marks';
import { mistakeName } from './mistakes';

const REASONS: Record<string, string> = {
  check: 'Checked',
  pause: 'Saved while paused',
  switch: 'Opened another exercise',
  close: 'Closed the app',
  save: 'Saved',
  restore: 'Restored an older version',
};
export const reasonText = (reason: string) => REASONS[reason] ?? 'Saved';

export const versionLines = (v: Pick<StoredVersion, 'lines'>): string[] => {
  try {
    const l = JSON.parse(v.lines) as unknown;
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

const day = (at: number) => new Date(at).toDateString();
/** "Today", "Yesterday", "Tuesday 9 Dec". */
export function dayText(at: number, now = Date.now()): string {
  if (day(at) === day(now)) return 'Today';
  if (day(at) === day(now - 24 * 60 * 60 * 1000)) return 'Yesterday';
  const d = new Date(at);
  const same = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', ...(same ? {} : { year: 'numeric' }) });
}
export const timeText = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** What a checked version said, worked out again with today's checker: "Line 2: A wrong sign". Kept per version. */
const summaries = new Map<number, string>();
async function summarise(v: StoredVersion): Promise<string> {
  const lines = versionLines(v);
  const { results } = await checkLines(lines);
  const nums = lineNumbers(lines);
  let unknown = '';
  for (let i = 0; i < lines.length; i++) {
    if (isMarker(lines[i])) continue;
    const n = nums[i];
    const r = lines[i].trim() ? results[i] : undefined;
    const issue = r?.issues.find((x) => x.severity === 'error');
    if (r?.status === 'error' && issue) return `Line ${n}: ${mistakeName(issue.diagnosis.kind).replace(/^A /, 'a ').replace(/^An /, 'an ').replace(/^The /, 'the ')}`;
    if (r?.status === 'unknown' && !unknown) unknown = `Line ${n}: cannot decide`;
  }
  return unknown || 'All lines right';
}

const countLines = (v: StoredVersion) => {
  const n = versionLines(v).filter((l) => l.trim() && !isMarker(l)).length;
  return n === 1 ? '1 line' : `${n} lines`;
};

interface HistoryProps {
  exercise: string;
  /** The number of versions in the library: the list is read again when it grows. */
  versions: number;
  /** The mark of the current text. */
  currentMark: LibraryMark;
  viewing: number | null;
  onPick: (v: StoredVersion | null) => void;
  onClose: () => void;
}

export function HistoryDrawer({ exercise, versions, currentMark, viewing, onPick, onClose }: HistoryProps) {
  const [list, setList] = useState<StoredVersion[] | null>(null);
  const [, setSummed] = useState(0);

  useEffect(() => {
    let live = true;
    void backend.versions(exercise).then((vs) => live && setList([...vs].reverse()));
    return () => {
      live = false;
    };
  }, [exercise, versions]);

  // the summaries of checked versions, newest first, one at a time in the background worker
  useEffect(() => {
    if (!list) return;
    let live = true;
    void (async () => {
      for (const v of list) {
        if (!live) return;
        if (v.reason !== 'check' || summaries.has(v.id)) continue;
        summaries.set(v.id, await summarise(v));
        if (live) setSummed((n) => n + 1);
      }
    })();
    return () => {
      live = false;
    };
  }, [list]);

  const groups: { day: string; items: StoredVersion[] }[] = [];
  for (const v of list ?? []) {
    const d = dayText(v.at);
    if (groups.at(-1)?.day !== d) groups.push({ day: d, items: [] });
    groups[groups.length - 1].items.push(v);
  }

  return (
    <aside className="history" aria-label="History">
      <div className="history-head">
        <Icon name="clock" />
        <span className="history-title">History</span>
        <button className="tool icon" onClick={onClose} title="Close the history" aria-label="Close the history">
          ×
        </button>
      </div>
      <div className="history-list">
        <div className="history-day">Now</div>
        <button className={`history-item ${viewing === null ? 'on' : ''}`} onClick={() => onPick(null)}>
          <span className="history-mark">{currentMark ? <Mark status={currentMark} size={15} /> : <i className="dot" />}</span>
          <span className="history-what">
            <span className="history-name">Current text</span>
          </span>
        </button>
        {list === null && <div className="history-empty">Loading…</div>}
        {list?.length === 0 && <div className="history-empty">No earlier versions yet. A version is kept at every check, pause and switch.</div>}
        {groups.map((g) => (
          <div key={g.day}>
            <div className="history-day">{g.day}</div>
            {g.items.map((v) => {
              const mark = v.reason === 'check' ? parseStatus(v.status).mark : '';
              const sub = v.reason === 'check' ? (summaries.get(v.id) ?? '…') : countLines(v);
              return (
                <button key={v.id} className={`history-item ${viewing === v.id ? 'on' : ''}`} onClick={() => onPick(v)}>
                  <span className="history-mark">{mark ? <Mark status={mark} size={15} /> : <i className="dot" />}</span>
                  <span className="history-what">
                    <span className="history-name">{reasonText(v.reason)}</span>
                    <span className="history-sub">{sub}</span>
                  </span>
                  <span className="history-time">{timeText(v.at)}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="history-foot">Every check, pause and switch keeps a version. Nothing is ever overwritten.</div>
    </aside>
  );
}
