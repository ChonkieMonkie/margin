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

// Key names and words that differ between macOS, Windows and Linux. Shortcuts are written the
// Mac way in the code ("⌘↩", "⌘⇧P"); keys() turns them into "Ctrl+Enter", "Ctrl+Shift+P" elsewhere.
// The key handlers already accept Ctrl as well as ⌘.

const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
export const isMac = /Mac/.test(ua);
export const isWindows = /Windows/.test(ua);

/** "⌘↩" → "Ctrl+Enter" off macOS. */
export function keys(mac: string): string {
  if (isMac) return mac;
  const out: string[] = [];
  for (const ch of mac) {
    if (ch === '⌘') out.push('Ctrl');
    else if (ch === '⇧') out.push('Shift');
    else if (ch === '⌥') out.push('Alt');
    else if (ch === '↩') out.push('Enter');
    else out.push(ch);
  }
  return out.join('+');
}

/** The click that adds to a selection: "⌘-click" on a Mac, "Ctrl-click" elsewhere. */
export const addClick = isMac ? '⌘-click' : 'Ctrl-click';
/** The system's file manager. */
export const fileManager = isMac ? 'Finder' : isWindows ? 'Explorer' : 'the file manager';
/** What "System" theme follows. */
export const thisComputer = isMac ? 'your Mac' : 'your computer';
