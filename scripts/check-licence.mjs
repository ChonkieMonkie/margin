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

// Fails if a source file lacks the GPL-3.0-or-later notice at the top.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const EXT = new Set(['.ts', '.tsx', '.js', '.mjs', '.rs', '.css', '.html', '.toml', '.yml', '.yaml', '.sh']);
const NOTICE = [
  'Copyright (C) 2026  ChonkieMonkie',
  'it under the terms of the GNU General Public License as published by',
  'the Free Software Foundation, either version 3 of the License, or',
  '(at your option) any later version.',
];
const SKIP = new Set(['node_modules', 'target', 'dist', 'gen', '.git', 'docs', '.claude', '.secrets', 'pnpm-lock.yaml']);
// The Windows installer's page was written by TheBlueBurger and carries its own credit line.
const SKIP_PATHS = new Set([join('installer', 'windows', 'ui')]);
const missing = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (SKIP_PATHS.has(path)) continue;
    if (statSync(path).isDirectory()) walk(path);
    else if (EXT.has(extname(name)) && name !== 'Cargo.lock') {
      const head = readFileSync(path, 'utf8').split('\n').slice(0, 22).join('\n');
      if (!NOTICE.every((line) => head.includes(line))) missing.push(path);
    }
  }
}

walk('.');
if (missing.length) {
  console.error(`Missing the licence notice in:\n  ${missing.join('\n  ')}`);
  process.exit(1);
}
console.log('Licence notices: ok');
