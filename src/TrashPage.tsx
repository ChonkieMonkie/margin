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

// The Trash: restore an exercise or a folder, or delete it for good. Items are deleted for good
// on their own after the number of days set in Settings.

import { useState } from 'react';
import { ago, daysLeft, trashItems, type Library, type TrashItem } from '@margin/library';
import { Dialog } from './Dialog';
import { Icon } from './Marks';
import { store } from './library/store';

interface Props {
  lib: Library;
  trashDays: number;
  openSettings: () => void;
}

export function TrashPage({ lib, trashDays, openSettings }: Props) {
  const items = trashItems(lib);
  const [ask, setAsk] = useState<{ items: TrashItem[] } | null>(null);
  const [now] = useState(() => Date.now());

  const describe = (t: TrashItem) =>
    t.kind === 'folder' ? `“${t.name}” and the ${t.count} ${t.count === 1 ? 'exercise' : 'exercises'} in it` : `“${t.name}”`;

  return (
    <div className="trash-page">
      <div className="trash-head">
        <h1>Trash</h1>
        {items.length > 0 && (
          <button className="quiet danger" onClick={() => setAsk({ items })}>
            Empty Trash…
          </button>
        )}
      </div>
      <p className="trash-help">
        Items in the Trash are deleted for good after {trashDays} days.{' '}
        <button className="link" onClick={openSettings}>
          Change this in Settings
        </button>
      </p>
      {items.length === 0 ? (
        <div className="trash-empty">
          <Icon name="trash" size={22} />
          <span>The Trash is empty.</span>
        </div>
      ) : (
        <ul className="trash-list">
          {items.map((t) => (
            <li key={t.id}>
              <Icon name={t.kind === 'folder' ? 'folder' : 'doc'} />
              <div className="trash-text">
                <span className="trash-name">{t.name}</span>
                <span className="trash-meta">
                  From {t.from} · deleted {ago(t.trashedAt, now)}
                  {t.kind === 'folder' ? ` · ${t.count} ${t.count === 1 ? 'exercise' : 'exercises'}` : ''} · deleted for good in{' '}
                  {daysLeft(t.trashedAt, now, trashDays)} days
                </span>
              </div>
              <button className="quiet" onClick={() => void store.restore(t.id)}>
                <Icon name="restore" /> Restore
              </button>
              <button className="quiet subtle" onClick={() => setAsk({ items: [t] })}>
                Delete forever…
              </button>
            </li>
          ))}
        </ul>
      )}
      {ask && (
        <Dialog
          title={ask.items.length === 1 ? `Delete ${describe(ask.items[0])} forever?` : `Delete all ${ask.items.length} items in the Trash forever?`}
          onCancel={() => setAsk(null)}
          buttons={[
            { label: 'Cancel', onClick: () => setAsk(null) },
            {
              label: 'Delete forever',
              kind: 'danger',
              onClick: () => {
                const ids = ask.items.map((t) => t.id);
                setAsk(null);
                void (async () => {
                  for (const id of ids) await store.deleteForever(id);
                })();
              },
            },
          ]}
        >
          This cannot be undone. Every saved version is deleted too.
        </Dialog>
      )}
    </div>
  );
}
