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
import { isLocal, listModels, testModel } from './ai';
import { TRASH_DAYS, type Settings, type Theme } from './draft';
import { backend } from './library/backend';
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
}

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export function SettingsPage({ settings, update, openTests, library }: Props) {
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

      <LocalAi settings={settings} update={update} />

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

      <Updates settings={settings} update={update} />

      <section>
        <h2>Test suite</h2>
        <div className="setting">
          <div>
            <div className="setting-name">Run the checker's test suite</div>
            <div className="setting-help">Solutions with known errors and correct ones, to see that the checker works on this computer.</div>
          </div>
          <button className="quiet" onClick={openTests}>
            Open
          </button>
        </div>
      </section>

      <p className="about">Margin runs entirely on this computer. Nothing you write is sent anywhere. Licence: GPL-3.0-or-later.</p>
    </div>
  );
}

/** Settings → Updates: the version, automatic checks, and a check by hand. */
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

/** Settings → Local AI: explanations from a model on this computer (LM Studio, Ollama). */
function LocalAi({ settings, update }: { settings: Settings; update: (patch: Partial<Settings>) => void }) {
  const ai = settings.ai;
  const [endpoint, setEndpoint] = useState(ai.endpoint);
  const [models, setModels] = useState<string[] | null>(null);
  const [test, setTest] = useState<{ state: 'idle' | 'busy' | 'ok' | 'failed'; text: string }>({ state: 'idle', text: '' });
  const set = (patch: Partial<Settings['ai']>) => update({ ai: { ...ai, ...patch } });
  const endpointOk = isLocal(endpoint);

  useEffect(() => {
    if (!ai.enabled) return;
    let live = true;
    listModels(ai).then(
      (m) => live && setModels(m),
      () => live && setModels(null),
    );
    return () => {
      live = false;
    };
  }, [ai]);

  const runTest = () => {
    setTest({ state: 'busy', text: '' });
    testModel(ai).then(
      (s) => setTest({ state: 'ok', text: `Answered in ${s.toFixed(1)} s` }),
      (e: unknown) => setTest({ state: 'failed', text: e instanceof Error ? e.message : String(e) }),
    );
  };

  return (
    <section>
      <h2>Local AI</h2>
      <div className="setting">
        <div>
          <div className="setting-name" id="ai-label">Explanations</div>
          <div className="setting-help">“Explain more” under a flagged line asks a model on this computer to explain the step in your own words. The checker still decides what is right.</div>
        </div>
        <label className="switch">
          <input type="checkbox" role="switch" aria-labelledby="ai-label" checked={ai.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          <span className="track" aria-hidden="true" />
        </label>
      </div>
      {ai.enabled && (
        <>
          <div className="setting">
            <div>
              <div className="setting-name">
                <label htmlFor="ai-endpoint">Endpoint</label>
              </div>
              <div className="setting-help">{endpointOk ? 'Only addresses on this computer. LM Studio: http://localhost:1234/v1, Ollama: http://localhost:11434/v1.' : 'Only addresses on this computer (http://localhost:…) are allowed.'}</div>
            </div>
            <input
              id="ai-endpoint"
              className={`text-input ${endpointOk ? '' : 'invalid'}`}
              value={endpoint}
              spellCheck={false}
              onChange={(e) => setEndpoint(e.target.value)}
              onBlur={() => endpointOk && endpoint !== ai.endpoint && set({ endpoint: endpoint.trim() })}
            />
          </div>
          <div className="setting">
            <div>
              <div className="setting-name">
                <label htmlFor="ai-model">Model</label>
              </div>
              <div className="setting-help">{models ? 'As listed by the server.' : 'The server did not list its models; type the id, or leave it empty for its default.'}</div>
            </div>
            {models && models.length ? (
              <select id="ai-model" value={ai.model} onChange={(e) => set({ model: e.target.value })}>
                <option value="">Server default</option>
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            ) : (
              <input id="ai-model" className="text-input" value={ai.model} spellCheck={false} placeholder="Server default" onChange={(e) => set({ model: e.target.value })} />
            )}
          </div>
          <div className="setting">
            <div>
              <div className="setting-name">Test</div>
              <div className={`setting-help ${test.state === 'ok' ? 'ok' : test.state === 'failed' ? 'bad' : ''}`}>
                {test.state === 'idle' ? 'Ask the model for one word.' : test.state === 'busy' ? 'Waiting for the model…' : test.text}
              </div>
            </div>
            <button className="quiet" onClick={runTest} disabled={test.state === 'busy'}>
              Test
            </button>
          </div>
        </>
      )}
    </section>
  );
}
