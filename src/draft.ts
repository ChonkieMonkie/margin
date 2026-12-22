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

// The app's settings and the sidebar's view state, kept in the webview's local storage.
// Exercises live in the library (src/library). The single draft that M1 kept here before the
// library existed ("margin.draft.v1") is only read once, to import it.

import { AI_DEFAULTS, readAiSettings, type AiSettings } from './ai';

export const OLD_DRAFT_KEY = 'margin.draft.v1';

const SETTINGS_KEY = 'margin.settings.v1';

export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  /** Check the solution whenever you move to another line. Set in Settings only (2026-12-10). */
  autoCheck: boolean;
  /** Practice mode: only the mark at first, help step by step. Switched in the top bar (⌘⇧P). */
  practice: boolean;
  /** Light or dark look; "system" follows macOS. */
  theme: Theme;
  /** Save as you type. When off, save with ⌘S. */
  autosave: boolean;
  /** Items in the Trash are deleted for good after this many days. */
  trashDays: number;
  /** Optional AI explanations (M3 local; M5 any provider). Read from any earlier version. */
  ai: AiSettings;
  /** Look for a new version at start and every six hours (M4). Optional in saved data: on by default. */
  autoUpdate: boolean;
  /** Debug: "Checked in … ms" under the exercise (user, 2026-12-14: off by default). Optional in saved data. */
  showTimings: boolean;
}

export const TRASH_DAYS = [7, 14, 30, 60, 90];
const DEFAULTS: Settings = { autoCheck: false, practice: false, theme: 'system', autosave: true, trashDays: 30, ai: AI_DEFAULTS, autoUpdate: true, showTimings: false };

export function loadSettings(): Settings {
  try {
    const d = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings>;
    const theme: Theme = d.theme === 'light' || d.theme === 'dark' ? d.theme : 'system';
    return {
      autoCheck: d.autoCheck === true,
      practice: d.practice === true,
      theme,
      autosave: d.autosave !== false,
      trashDays: typeof d.trashDays === 'number' && TRASH_DAYS.includes(d.trashDays) ? d.trashDays : DEFAULTS.trashDays,
      ai: readAiSettings(d.ai),
      autoUpdate: d.autoUpdate !== false,
      showTimings: d.showTimings === true,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

/**
 * The user's own choice of how long the Trash keeps things; null if it cannot be read (nothing
 * saved, broken, or a value from another version). The Trash is then not emptied by the default.
 */
export function savedTrashDays(): number | null {
  try {
    const d = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Partial<Settings> | null;
    return typeof d?.trashDays === 'number' && TRASH_DAYS.includes(d.trashDays) ? d.trashDays : null;
  } catch {
    return null;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ v: 1, ...s }));
  } catch {
    // Not saved; the settings still work for this session.
  }
}

const VIEW_KEY = 'margin.view.v1';

/** What the sidebar shows: the open exercise, open folders, whether it is hidden. */
export interface View {
  current: string | null;
  open: string[];
  sidebarHidden: boolean;
}

export function loadView(): View {
  try {
    const d = JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') as Partial<View>;
    return {
      current: typeof d.current === 'string' ? d.current : null,
      open: Array.isArray(d.open) ? d.open.filter((x) => typeof x === 'string') : [],
      sidebarHidden: d.sidebarHidden === true,
    };
  } catch {
    return { current: null, open: [], sidebarHidden: false };
  }
}

/** Whether a view was saved before (false on the very first start). */
export function hasSavedView(): boolean {
  try {
    return localStorage.getItem(VIEW_KEY) !== null;
  } catch {
    return false;
  }
}

export function saveView(v: View): void {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify({ v: 1, ...v }));
  } catch {
    // Not saved; the view is a convenience.
  }
}
