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

import { useState } from 'react';
import { installUpdate, useUpdates } from './updates';

/** Opens the release's notes on GitHub in the browser. */
async function openNotes(version: string) {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_release_notes', { version }).catch(() => {});
}

/** Downloads and installs, then restarts at once (`restart` saves the open work first). */
async function updateAndRestart(restart: () => void) {
  if (await installUpdate()) restart();
}

const DownloadIcon = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true" className="update-icon">
    <path d="M10 3v10M5.5 9l4.5 4.5L14.5 9M4 16.5h12" />
  </svg>
);

/**
 * The update card at the bottom of the sidebar (as in the user's other app): hard to miss, and
 * nothing happens until the user presses "Update and restart". The work is saved before the
 * restart.
 */
export function UpdateCard({ restart }: { restart: () => void }) {
  const { state } = useUpdates();
  if (state.kind === 'available' || state.kind === 'ready') {
    return (
      <div className="update-card" role="status">
        <div className="update-head">
          <DownloadIcon />
          <strong>Update ready</strong>
          <span className="update-version">{state.version}</span>
        </div>
        <button className="update-button" onClick={() => (state.kind === 'ready' ? restart() : void updateAndRestart(restart))}>
          Update and restart
        </button>
        <button className="link" onClick={() => void openNotes(state.version)}>
          What’s new
        </button>
      </div>
    );
  }
  if (state.kind === 'downloading') {
    return (
      <div className="update-card" role="status">
        <div className="update-head">
          <DownloadIcon />
          <strong>Downloading…{state.percent !== null ? ` ${state.percent} %` : ''}</strong>
        </div>
        <div className="update-card-bar" aria-hidden="true">
          <span style={{ width: `${state.percent ?? 8}%` }} />
        </div>
        <p className="update-note">Margin restarts by itself when it is done. Your work is saved first.</p>
      </div>
    );
  }
  return null;
}

/** The same, as a thin bar under the top bar, for when the sidebar is hidden. */
export function UpdateBar({ restart }: { restart: () => void }) {
  const { state } = useUpdates();
  const [busy, setBusy] = useState(false);
  if (state.kind === 'available' || state.kind === 'ready') {
    return (
      <div className="update-bar" role="status">
        <div className="update-row">
          <span className="update-dot" aria-hidden="true" />
          <span className="update-text">
            <b>Margin {state.version}</b> is ready to install.
          </span>
          <button className="link" onClick={() => void openNotes(state.version)}>
            What’s new
          </button>
          <span className="update-gap" />
          <button
            className="primary small"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              if (state.kind === 'ready') restart();
              else void updateAndRestart(restart);
            }}
          >
            Update and restart
          </button>
        </div>
      </div>
    );
  }
  if (state.kind === 'downloading') {
    return (
      <div className="update-bar" role="status">
        <div className="update-row">
          <span className="update-text">
            Downloading Margin {state.version}… {state.percent !== null ? `${state.percent} %` : ''}
          </span>
          <span className="update-progress" aria-hidden="true">
            <span style={{ width: `${state.percent ?? 30}%` }} />
          </span>
        </div>
      </div>
    );
  }
  return null;
}
