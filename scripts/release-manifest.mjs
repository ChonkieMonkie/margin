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

// Builds the updater manifest (latest.json) for a release once every system's build has
// uploaded its files, and uploads it. The build jobs do not write latest.json themselves: several
// jobs editing one file at the same time lost entries (v0.6.0). Each update file's signature is read
// from its .sig asset, as Tauri's own action does. Stops with an error if any system is missing,
// so a release is never published that some installed apps cannot update to.
//
//   node scripts/release-manifest.mjs v1.2.3            build and upload (needs `gh`)
//   node scripts/release-manifest.mjs v1.2.3 --dry-run  print it only

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [tag, flag] = process.argv.slice(2);
if (!/^v\d+\.\d+\.\d+$/.test(tag ?? '')) {
  console.error('Usage: node scripts/release-manifest.mjs vX.Y.Z [--dry-run]');
  process.exit(2);
}
const repo = process.env.GITHUB_REPOSITORY ?? 'ChonkieMonkie/margin';
const gh = (...args) => execFileSync('gh', [...args, '--repo', repo], { encoding: 'utf8' });

/**
 * Each updater platform key and the release file it installs from. A key marked optional is left
 * out when its file is not in the release: Macs with an Intel processor got their last version
 * in 0.8.2.
 */
const OPTIONAL = new Set(['darwin-x86_64', 'darwin-x86_64-app']);
const PLATFORMS = [
  ['darwin-aarch64', /_aarch64\.app\.tar\.gz$/],
  ['darwin-aarch64-app', /_aarch64\.app\.tar\.gz$/],
  ['darwin-x86_64', /_x64\.app\.tar\.gz$/],
  ['darwin-x86_64-app', /_x64\.app\.tar\.gz$/],
  ['linux-x86_64', /_amd64\.AppImage$/],
  ['linux-x86_64-appimage', /_amd64\.AppImage$/],
  ['linux-x86_64-deb', /_amd64\.deb$/],
  ['linux-x86_64-rpm', /\.x86_64\.rpm$/],
  // One Windows installer (SetupBuilder) since 0.7.0. Copies from the old MSI update with it too:
  // it takes over their folder, and Windows asks for permission once.
  ['windows-x86_64', /_x64-setup\.exe$/],
  ['windows-x86_64-nsis', /_x64-setup\.exe$/],
  ['windows-x86_64-msi', /_x64-setup\.exe$/],
];

const assets = JSON.parse(gh('release', 'view', tag, '--json', 'assets')).assets.map((a) => a.name);
const platforms = {};
const missing = [];
for (const [key, pattern] of PLATFORMS) {
  const file = assets.find((n) => pattern.test(n));
  if (!file || !assets.includes(`${file}.sig`)) {
    if (!OPTIONAL.has(key)) missing.push(key);
    continue;
  }
  const signature = gh('release', 'download', tag, '--pattern', `${file}.sig`, '--output', '-').trim();
  platforms[key] = { signature, url: `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(file)}` };
}
if (missing.length) {
  console.error(`Missing update files for: ${missing.join(', ')}. Not writing latest.json.`);
  process.exit(1);
}

const manifest = {
  version: tag.slice(1),
  notes: `See https://github.com/${repo}/releases/tag/${tag}`,
  pub_date: new Date().toISOString(),
  platforms,
};
const text = JSON.stringify(manifest, null, 2) + '\n';
if (flag === '--dry-run') {
  process.stdout.write(text);
} else {
  // (not in the repository: a copy left there could be committed)
  const dir = mkdtempSync(join(tmpdir(), 'margin-manifest-'));
  try {
    const file = join(dir, 'latest.json');
    writeFileSync(file, text);
    gh('release', 'upload', tag, file, '--clobber');
  } finally {
    rmSync(dir, { recursive: true });
  }
  console.log(`latest.json for ${tag}: ${Object.keys(platforms).length} platforms.`);
}
