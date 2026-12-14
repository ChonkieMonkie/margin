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

import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json' with { type: 'json' };

const { version } = pkg;

/**
 * KaTeX's CSS lists each font as WOFF2, then WOFF and TrueType. Every webview Margin runs in
 * (WebView2, WKWebView, WebKitGTK) reads WOFF2, so the other two are never loaded: drop them from
 * the @font-face rules before Vite handles the CSS, and they are not copied into the build.
 */
function katexWoff2Only(): Plugin {
  return {
    name: 'margin:katex-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!/[\\/]katex[\\/]dist[\\/]katex(\.min)?\.css$/.test(id.split('?')[0])) return null;
      const out = code.replace(/,\s*url\([^)]*\.(?:woff|ttf)\)\s*format\(["'](?:woff|truetype)["']\)/g, '');
      if (/\.(?:woff|ttf)\)/.test(out)) this.error('KaTeX CSS still lists a WOFF or TrueType font');
      return { code: out, map: null };
    },
  };
}

// Tauri expects a fixed port and must not have its Rust folder watched.
export default defineConfig({
  plugins: [katexWoff2Only(), react()],
  // The app's version and this build, for caches that must be rebuilt when the checker changes
  // (local builds keep the version number of the last release).
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(version),
    'import.meta.env.VITE_BUILD_ID': JSON.stringify(`${version}+${Date.now()}`),
  },
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  build: {
    target: 'safari16',
    chunkSizeWarningLimit: 4000,
    // Never inline fonts as data: URLs. The CSP allows fonts from 'self' only, so an
    // inlined font (such as KaTeX_Size3, used for big brackets) would be blocked.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf|eot)$/i.test(file) ? false : undefined),
  },
});
