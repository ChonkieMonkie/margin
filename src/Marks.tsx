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

// The teacher's pen marks of the Paper style: one hand-drawn stroke each.

import type { Status } from '@margin/checker';

const LABEL: Record<Status, string> = {
  ok: 'Correct',
  error: 'Error',
  warning: 'Warning',
  unknown: 'Cannot decide',
};

export function Mark({ status, size = 20 }: { status: Status; size?: number }) {
  return (
    <svg className={`mark mark-${status}`} width={size} height={size} viewBox="0 0 20 20" role="img" aria-label={LABEL[status]}>
      <title>{LABEL[status]}</title>
      {status === 'ok' && <path d="M3.5 10.8c1.4 1.1 2.6 2.4 3.6 4 2.3-4.6 5.3-8.2 9.4-11" />}
      {status === 'error' && <path d="M4.5 4.8c3.6 3.2 7.2 7 11 10.6M15.2 4.2c-3.4 3.6-7 7.6-10.4 11.4" />}
      {status === 'warning' && (
        <>
          <path d="M10.4 3.4c-.1 3.4-.4 6.6-.7 9.6" />
          <path d="M9.6 16.4v.1" className="dot" />
        </>
      )}
      {status === 'unknown' && (
        <>
          <path d="M6.8 6.6c.3-2 1.8-3.2 3.6-3.1 2 .1 3.3 1.5 3.1 3.2-.2 1.6-1.6 2.2-2.6 3-.7.5-.9 1.2-.9 2.4" />
          <path d="M10 15.6v.1" className="dot" />
        </>
      )}
    </svg>
  );
}

/** The app icon: a pen-blue square with a white margin line and a tick (design round 3, option F). */
export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" className="logo">
      <defs>
        <linearGradient id="logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4C8DFF" />
          <stop offset="1" stopColor="#1F4FD1" />
        </linearGradient>
      </defs>
      <rect x="8" y="8" width="104" height="104" rx="27" fill="url(#logo-bg)" />
      <rect x="30" y="26" width="8" height="70" rx="4" fill="#fff" fillOpacity="0.55" />
      <path d="M49 63 L60 74 L85 46" fill="none" stroke="#fff" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The graduation cap for Practice mode. */
export function Cap() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M1.5 6L8 3l6.5 3L8 9zM4.2 7.4v3.2c1 1 2.4 1.5 3.8 1.5s2.8-.5 3.8-1.5V7.4M14.5 6v3.5" />
    </svg>
  );
}

export function Bulb() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" className="bulb">
      <path d="M8 1.8a4.4 4.4 0 0 0-2.6 8c.5.4.8.9.8 1.5V12h3.6v-.7c0-.6.3-1.1.8-1.5A4.4 4.4 0 0 0 8 1.8zM6.4 14h3.2" />
    </svg>
  );
}

const ICONS = {
  folder: 'M2 4.5c0-.6.4-1 1-1h3l1.4 1.5H13c.6 0 1 .4 1 1v6c0 .6-.4 1-1 1H3c-.6 0-1-.4-1-1z',
  newFolder: 'M2 4.5c0-.6.4-1 1-1h3l1.4 1.5H13c.6 0 1 .4 1 1v6c0 .6-.4 1-1 1H3c-.6 0-1-.4-1-1zM8 7.5v4M6 9.5h4',
  chevron: 'M6 4l4 4-4 4',
  plus: 'M8 3v10M3 8h10',
  search: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.6 10.6L14 14',
  trash: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 9h5.6l.7-9',
  sidebar: 'M2.5 3.5h11v9h-11zM6 3.5v9',
  inbox: 'M2.5 9l1.8-5.5h7.4L13.5 9v3.5h-11zM2.5 9h3l1 1.5h3l1-1.5h3',
  restore: 'M3 8a5 5 0 1 0 1.5-3.6M3 2.5v3h3',
  check: 'M3.5 8.5l3 3 6-7',
  clock: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 4.8V8l2.4 1.5',
  chart: 'M2.5 13.5h11M4.5 11V8M8 11V4.5M11.5 11V6.5',
  export: 'M8 10V2.5M5 5.5l3-3 3 3M3 9.5v4h10v-4',
  bookmark: 'M4.5 2.5h7v11L8 10.6l-3.5 2.9z',
  doc: 'M4 2.5h5l3 3v8H4zM9 2.5v3h3',
  side: 'M3 2.5v6.5a2 2 0 0 0 2 2h8M10 8l3 3-3 3',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  keyboard: 'M1.5 4.5h13v7h-13zM4 7h.01M6.5 7h.01M9 7h.01M11.5 7h.01M5 9.5h6',
  gear: 'M12.88 8.42L14.47 9.29L13.49 11.67L11.75 11.15L11.15 11.75L11.67 13.49L9.29 14.47L8.42 12.88L7.58 12.88L6.71 14.47L4.33 13.49L4.85 11.75L4.25 11.15L2.51 11.67L1.53 9.29L3.12 8.42L3.12 7.58L1.53 6.71L2.51 4.33L4.25 4.85L4.85 4.25L4.33 2.51L6.71 1.53L7.58 3.12L8.42 3.12L9.29 1.53L11.67 2.51L11.15 4.25L11.75 4.85L13.49 4.33L14.47 6.71L12.88 7.58ZM10.2 8a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0z',
} as const;

export type IconName = keyof typeof ICONS;

/** Small line icons for the sidebar and dialogs. */
export function Icon({ name, size = 16, className = '' }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" className={`icon icon-${name} ${className}`}>
      <path d={ICONS[name]} />
    </svg>
  );
}
