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
import { dismissUpdate, installUpdate, useUpdates } from './updates';

/**
 * A quiet bar under the top bar when a new version is out. Nothing happens until the user
 * presses Install, and the app never restarts on its own: "Restart now" saves first.
 */
export function UpdateBar({ restart }: { restart: () => void }) {
  const { state, dismissed } = useUpdates();
  const [notes, setNotes] = useState(false);

  if (state.kind === 'available' && state.version !== dismissed) {
    return (
      <div className="update-bar" role="status">
        <div className="update-row">
          <span className="update-dot" aria-hidden="true" />
          <span className="update-text">
            <b>Margin {state.version}</b> is available.
          </span>
          {state.notes && (
            <button className="link" onClick={() => setNotes(!notes)} aria-expanded={notes}>
              {notes ? 'Hide what’s new' : 'What’s new'}
            </button>
          )}
          <span className="update-gap" />
          <button className="quiet small" onClick={dismissUpdate}>
            Later
          </button>
          <button className="primary small" onClick={() => void installUpdate()}>
            Install
          </button>
        </div>
        {notes && <div className="update-notes">{state.notes}</div>}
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
  if (state.kind === 'ready') {
    return (
      <div className="update-bar" role="status">
        <div className="update-row">
          <span className="update-dot" aria-hidden="true" />
          <span className="update-text">
            <b>Margin {state.version}</b> is installed. Restart to start using it; your work is saved first.
          </span>
          <span className="update-gap" />
          <button className="primary small" onClick={restart}>
            Restart now
          </button>
        </div>
      </div>
    );
  }
  return null;
}
