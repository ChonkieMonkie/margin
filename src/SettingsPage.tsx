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

import { useEffect, useState } from 'react';
import { AiSection } from './AiSettings';
import { TRASH_DAYS, type Settings, type Theme } from './draft';
import { Dialog } from './Dialog';
import { backend } from './library/backend';
import { store } from './library/store';
import { fileManager, keys, thisComputer } from './platform';
import { appVersion, checkForUpdate, updatesSupported, useUpdates } from './updates';

const THEMES: { value: Theme; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

interface Props {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  openTests: () => void;
  library: { exercises: number; versions: number; bytes: number; native: boolean };
  /** "Reset Mistakes": the Mistakes page counts checks from this time on. */
  mistakesSince: number | null;
}

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export function SettingsPage({ settings, update, openTests, library, mistakesSince }: Props) {
  return (
    <div className="settings">
      <h1>Settings</h1>

      <section>
        <h2>Appearance</h2>
        <div className="setting">
          <div>
            <div className="setting-name" id="theme-label">Theme</div>
            <div className="setting-help">System follows the light or dark mode of {thisComputer}.</div>
          </div>
          <div className="segmented" role="radiogroup" aria-labelledby="theme-label">
            {THEMES.map((t) => (
              <button
                key={t.value}
                role="radio"
                aria-checked={settings.theme === t.value}
                className={settings.theme === t.value ? 'on' : ''}
                onClick={() => update({ theme: t.value })}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section>
        <h2>Checking</h2>
        <div className="setting">
          <div>
            <div className="setting-name" id="autocheck-label">Auto-check</div>
            <div className="setting-help">Check the solution every time you move to another line. When off, check with {keys('⌘↩')}.</div>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              role="switch"
              aria-labelledby="autocheck-label"
              checked={settings.autoCheck}
              onChange={(e) => update({ autoCheck: e.target.checked })}
            />
            <span className="track" aria-hidden="true" />
          </label>
        </div>
      </section>

      <AiSection settings={settings} update={update} />

      <section>
        <h2>Saving</h2>
        <div className="setting">
          <div>
            <div className="setting-name" id="autosave-label">Autosave</div>
            <div className="setting-help">Save changes as you type. When off, save with {keys('⌘S')}; Margin asks before you leave unsaved changes.</div>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              role="switch"
              aria-labelledby="autosave-label"
              checked={settings.autosave}
              onChange={(e) => update({ autosave: e.target.checked })}
            />
            <span className="track" aria-hidden="true" />
          </label>
        </div>
        <div className="setting">
          <div>
            <div className="setting-name">
              <label htmlFor="trash-days">Empty the Trash after</label>
            </div>
            <div className="setting-help">Items that have been in the Trash this long are deleted for good when Margin starts.</div>
          </div>
          <select id="trash-days" value={settings.trashDays} onChange={(e) => update({ trashDays: Number(e.target.value) })}>
            {TRASH_DAYS.map((d) => (
              <option key={d} value={d}>
                {d} days
              </option>
            ))}
          </select>
        </div>
        <div className="setting">
          <div>
            <div className="setting-name">Library</div>
            <div className="setting-help">
              {library.exercises} {library.exercises === 1 ? 'exercise' : 'exercises'} and {library.versions} saved{' '}
              {library.versions === 1 ? 'version' : 'versions'} ({size(library.bytes)}), stored on this computer in one file.
            </div>
          </div>
          <button className="quiet" onClick={() => void backend.reveal()} disabled={!library.native} title={library.native ? '' : 'Only in the app'}>
            Show in {fileManager}
          </button>
        </div>
      </section>

      <HistorySection mistakesSince={mistakesSince} />

      <Updates settings={settings} update={update} />

      <section>
        <h2>Debug</h2>
        <div className="setting">
          <div>
            <div className="setting-name">Run the checker's test suite</div>
            <div className="setting-help">Solutions with known errors and correct ones, to see that the checker works on this computer.</div>
          </div>
          <button className="quiet" onClick={openTests}>
            Open
          </button>
        </div>
        <div className="setting">
          <div>
            <div className="setting-name" id="timings-label">Show check timings</div>
            <div className="setting-help">Shows how long the last check took, under the exercise.</div>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              role="switch"
              aria-labelledby="timings-label"
              checked={settings.showTimings}
              onChange={(e) => update({ showTimings: e.target.checked })}
            />
            <span className="track" aria-hidden="true" />
          </label>
        </div>
      </section>

      <p className="about">Margin runs entirely on this computer. Nothing you write is sent anywhere. Licence: GPL-3.0-or-later.</p>
    </div>
  );
}

/** Settings → Updates: the version, automatic checks, and a check by hand. */
const day = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Clearing the history and resetting the Mistakes page (M6). */
function HistorySection({ mistakesSince }: Pick<Props, 'mistakesSince'>) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  /** How many versions clearing deletes: all but the newest of each exercise. */
  const [older, setOlder] = useState<number | null>(null);
  const ask = async () => {
    setAsking(true);
    setOlder(null);
    const all = await backend.versions().catch(() => null);
    setOlder(all ? all.length - new Set(all.map((v) => v.exercise)).size : null);
  };
  const clear = async () => {
    setBusy(true);
    try {
      const n = await store.clearHistory();
      setDone(n === null ? 'Nothing was deleted: the current text could not be saved first, or the library could not be read.' : n === 0 ? 'There was no older version to delete.' : `Deleted ${n === 1 ? '1 older version' : `${n} older versions`}.`);
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };
  return (
    <>
      <section>
        <h2>History and mistakes</h2>
        <div className="setting">
          <div>
            <div className="setting-name">Mistakes</div>
            <div className="setting-help" role="status">
              {mistakesSince === null
                ? 'The Mistakes page counts every check. Reset it to count only from now on; your exercises and their history stay as they are.'
                : `The Mistakes page counts checks from ${day(mistakesSince)} on.`}
            </div>
          </div>
          {mistakesSince === null ? (
            <button className="quiet" onClick={() => void store.resetMistakes()}>
              Reset Mistakes
            </button>
          ) : (
            <button className="quiet" onClick={() => void store.resetMistakes(true)}>
              Count every check again
            </button>
          )}
        </div>
        <div className="setting">
          <div>
            <div className="setting-name">History</div>
            <div className="setting-help" role="status">
              {done || 'Every check and save keeps a version of the exercise. Clearing the history keeps only the current text of each exercise.'}
            </div>
          </div>
          <button className="quiet danger" disabled={busy} onClick={() => void ask()}>
            Clear history
          </button>
        </div>
      </section>
      {asking && (
        <Dialog
          title="Clear the history?"
          onCancel={() => !busy && setAsking(false)}
          buttons={[
            { label: 'Cancel', onClick: () => !busy && setAsking(false) },
            { label: busy ? 'Clearing…' : 'Clear history', kind: 'danger', onClick: () => !busy && void clear() },
          ]}
        >
          Every exercise keeps its current text and nothing else: {older === null ? 'its older versions are' : older === 1 ? '1 older version is' : `${older} older versions are`} deleted for
          good. The Mistakes page then counts only the checks that are left. This cannot be undone.
        </Dialog>
      )}
    </>
  );
}

function Updates({ settings, update }: { settings: Settings; update: (patch: Partial<Settings>) => void }) {
  const { state } = useUpdates();
  const [version, setVersion] = useState('');
  useEffect(() => {
    void appVersion().then(setVersion);
  }, []);
  const native = updatesSupported();
  const status =
    state.kind === 'checking'
      ? 'Checking…'
      : state.kind === 'latest'
        ? 'Margin is up to date.'
        : state.kind === 'available'
          ? `Margin ${state.version} is available. Install it from the bar at the top.`
          : state.kind === 'downloading'
            ? `Downloading Margin ${state.version}…`
            : state.kind === 'ready'
              ? `Margin ${state.version} is installed. Restart to start using it.`
              : state.kind === 'error'
                ? 'Could not check for updates. Are you online?'
                : '';
  return (
    <section>
      <h2>Updates</h2>
      <div className="setting">
        <div>
          <div className="setting-name" id="autoupdate-label">
            Check for updates automatically
          </div>
          <div className="setting-help">Margin looks for a new version when it starts and every six hours. Nothing you write is sent.</div>
        </div>
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            aria-labelledby="autoupdate-label"
            checked={settings.autoUpdate}
            onChange={(e) => update({ autoUpdate: e.target.checked })}
          />
          <span className="track" aria-hidden="true" />
        </label>
      </div>
      <div className="setting">
        <div>
          <div className="setting-name">{native ? `Margin ${version}` : 'Margin'}</div>
          <div className="setting-help" role="status">
            {native ? status || 'New versions are installed from inside the app.' : 'Updates work in the installed app only.'}
          </div>
        </div>
        <button className="quiet" onClick={() => void checkForUpdate()} disabled={!native || state.kind === 'checking' || state.kind === 'downloading'}>
          Check now
        </button>
      </div>
    </section>
  );
}
