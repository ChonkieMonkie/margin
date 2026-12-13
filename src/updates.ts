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

// Updates from inside the app (M4). The Tauri updater reads latest.json from the newest GitHub
// release, checks its signature against the public key in tauri.conf.json, and installs it.
// Nothing the user writes is sent: the check is a plain download of that file.
// The state is shared by the update card in the sidebar (or the bar when the sidebar is hidden)
// and Settings → Updates.

import { useSyncExternalStore } from 'react';
import { inApp } from './library/backend';

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'latest'; at: number }
  | { kind: 'available'; version: string; notes: string }
  | { kind: 'downloading'; version: string; percent: number | null }
  | { kind: 'ready'; version: string }
  | { kind: 'error'; message: string };

/** How often to look again while the app stays open. */
export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

type Update = Awaited<ReturnType<typeof import('@tauri-apps/plugin-updater').check>>;

let state: UpdateState = { kind: 'idle' };
let pending: Update = null;
const listeners = new Set<() => void>();

function set(next: UpdateState) {
  state = next;
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useUpdates(): { state: UpdateState } {
  return { state: useSyncExternalStore(subscribe, () => state) };
}

export const updatesSupported = () => inApp();

/** Looks for a newer release. Quiet: a failed check only shows in Settings. */
export async function checkForUpdate(): Promise<void> {
  if (!inApp() || state.kind === 'checking' || state.kind === 'downloading' || state.kind === 'ready') return;
  set({ kind: 'checking' });
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const u = await check();
    pending = u;
    if (u) set({ kind: 'available', version: u.version, notes: u.body ?? '' });
    else set({ kind: 'latest', at: Date.now() });
  } catch (e) {
    set({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
  }
}

/** Downloads and installs the update; true when it is installed. The app keeps running until it restarts. */
export async function installUpdate(): Promise<boolean> {
  const u = pending;
  if (!u || state.kind !== 'available') return false;
  const version = u.version;
  let total = 0;
  let got = 0;
  set({ kind: 'downloading', version, percent: null });
  try {
    await u.downloadAndInstall((e) => {
      if (e.event === 'Started') total = e.data.contentLength ?? 0;
      if (e.event === 'Progress') {
        got += e.data.chunkLength;
        set({ kind: 'downloading', version, percent: total ? Math.min(100, Math.round((got / total) * 100)) : null });
      }
    });
    set({ kind: 'ready', version });
    return true;
  } catch (e) {
    set({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

export async function restartApp(): Promise<void> {
  const { relaunch } = await import('@tauri-apps/plugin-process');
  await relaunch();
}

export async function appVersion(): Promise<string> {
  if (!inApp()) return '';
  const { getVersion } = await import('@tauri-apps/api/app');
  return getVersion();
}

/** Development only: shows the update card in the browser preview (`previewUpdate('9.9.9')`). */
export function previewUpdate(version: string, kind: 'available' | 'downloading' = 'available'): void {
  if (!import.meta.env.DEV) return;
  set(kind === 'available' ? { kind, version, notes: '' } : { kind, version, percent: 42 });
}
