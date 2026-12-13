<p align="center">
  <img src="docs/readme/icon.png" width="112" alt="Margin app icon">
</p>

<h1 align="center">Margin</h1>

<p align="center">
  A math notebook that <b>checks your solution line by line</b><br>
  and shows <b>where</b> it goes wrong and <b>why</b>.
</p>

<p align="center">
  <a href="https://github.com/ChonkieMonkie/margin/releases/latest"><b>Download the latest release</b></a>
  · Windows · macOS · Linux · free and open source
</p>

<p align="center">
  <a href="https://github.com/ChonkieMonkie/margin/releases/latest"><img src="https://img.shields.io/github/v/release/ChonkieMonkie/margin?label=release&color=2f6fe4" alt="Latest release"></a>
  <a href="https://github.com/ChonkieMonkie/margin/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/ChonkieMonkie/margin/ci.yml?branch=main&label=CI" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--or--later-1b2236" alt="License: GPL-3.0-or-later"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.png">
    <img src="docs/readme/hero-light.png" width="900" alt="Margin checking an integration by parts, one step per line. Lines 1 and 2 have blue ticks. Line 3 has a red cross and the note: Sign error: the term minus the integral of 2 cos x dx should be plus that integral, with the correct step written out and the changed part highlighted. Line 4 has a tick with the note: Follows from line 3, which has an error. The sidebar shows the folders Calculus I, Chapter 6 · Integrals, Linear Algebra and Mechanics.">
  </picture>
</p>

## Why Margin

You have spent an hour on an exercise, your answer does not match the book, and somewhere in twelve lines there is a sign error. Margin finds it.

- **Every step is checked.** Write your solution one step per line, as on paper. Margin checks each line against the one before, so a mistake is caught on the line where it happens, not at the end.
- **It says what went wrong.** "Sign error: the term −x should be x", "the limits were not changed in the substitution", "+ C is missing". Not just a red cross.
- **It shows the step done right, in your own form.** A wrong integration by parts gets an integration by parts back, with your own choice of u and v′. It never just gives you the final answer.
- **Later lines still count.** A line that follows correctly from a wrong one gets a tick and a note, so you only have to fix one place.
- **It never guesses.** A computer algebra system decides whether a step is right. When Margin cannot tell, it says "cannot decide". It never says "correct" without knowing.
- **It is yours.** Everything is stored on your computer. No account, no ads, no tracking.

## What it checks

- **Algebra:** expanding, factoring, fractions, powers, roots, logarithms, complex numbers.
- **Equations and inequalities:** solved step by step, with lost or extra solutions flagged. Systems of equations, absolute values, and conditions such as `x \neq 0` written on a line.
- **Derivatives:** `f'(x)`, `\frac{d}{dx}`, product, quotient and chain rules.
- **Integrals:** antiderivatives (including a missing `+ C`), definite integrals, `[F]_a^b`, integration by parts, and substitution notes such as `[t = x^2+1,\ dt = 2x\,dx]`.
- **Functions:** define `f(x) = …` once and use `f'(x)`, `f(3)` or an antiderivative on later lines.
- **Limits, matrices and determinants.**
- **Physics:** numbers with units (`3\,\mathrm{m/s}`), converted to SI and compared; given values such as `m = 2,\ v = 3`; rounded answers with `\approx`.

You type math directly, as in a math editor, or as LaTeX in the box under each line.

## Help when you are stuck

- **Answers mode** shows the reason and the correct step right away. **Why?** explains the rule behind it.
- **Practice mode** shows only the cross at first. Ask for a hint, then the reason, then the correct step, one at a time.
- **Explain more** (optional, off by default) asks a language model to explain the step in plain words. Pick one in Settings: Claude or ChatGPT with your own API key, a server on your own computer such as [LM Studio](https://lmstudio.ai) or [Ollama](https://ollama.com), or the built-in model, a small model that runs inside Margin with [llama.cpp](https://github.com/ggml-org/llama.cpp) after a one-time download. The checker still decides what is right; the model only explains.

## Your exercises

- Folders for courses and chapters, and exercises with parts (a, b, c …), each checked on its own.
- Autosave, with earlier versions kept. The history of an exercise shows every version and check, and any of them can be restored.
- **Mistakes:** your most common mistakes, by kind and by step (a sign in integration by parts, a missing + C …), per course, with your own wrong lines next to the right ones.
- Export an exercise or a folder to PDF or to a LaTeX file.
- A Trash that you can restore from.
- Bookmark an exercise to come back to it later.
- Light and dark mode.

## Install

Download the installer for your system from the [latest release](https://github.com/ChonkieMonkie/margin/releases/latest). Margin then updates itself: when a new version is out, a bar at the top offers to install it.

The installers are not signed by Apple or Microsoft (that costs money every year), so the first start needs one extra step.

**macOS** (Apple Silicon: `aarch64.dmg`, Intel: `x64.dmg`)

1. Open the `.dmg` and drag Margin to Applications.
2. The first time, right-click Margin in Applications and choose **Open**, then **Open** again. If macOS says the app "is damaged", run this once in Terminal:

```bash
xattr -cr /Applications/Margin.app
```

**Windows** (`x64-setup.exe`)

Run the installer. If SmartScreen says "Windows protected your PC", click **More info**, then **Run anyway**. It asks whether to install Margin only for you or for everyone on the computer. Copies installed by Margin 0.6.0 or earlier are taken over by the next update or install, in the same folder, and your exercises stay.

**Linux**

- `.AppImage`: make it executable (`chmod +x Margin_*.AppImage`) and run it. It updates itself.
- `.deb` (Debian, Ubuntu): `sudo apt install ./Margin_*.deb`
- `.rpm` (Fedora, openSUSE): `sudo dnf install ./Margin-*.rpm`

The `.deb` and `.rpm` versions are updated by installing the new file.

## Privacy

Margin works offline. Your exercises are kept in one file on your computer and are never uploaded. The app connects to the internet only for these:

- **Updates:** once at start and every six hours it reads a small file on GitHub to see whether there is a new version (this can be turned off in Settings).
- **Claude or ChatGPT, if you pick one:** when you press "Explain more", the lines of that part up to the flagged one, the checker's note and the correct step are sent to Anthropic or OpenAI with your own API key. Nothing else: not the title, other exercises or anything about you. Margin asks before the first send. The key is kept in your system's keychain, never in Margin's files.
- **The built-in model, if you turn it on:** a one-time download of llama.cpp (from GitHub) and the model (from Hugging Face), each checked against a checksum built into Margin. After that it runs offline.

With AI explanations off (the default), or with a local server or the built-in model, nothing about your work leaves your computer.

## Coming next

- Units and dimensions checked in every step of a physics solution.
- Plots of the functions in an exercise, in a side panel.

## Build from source

Needs Node 24, pnpm and Rust (stable). On Linux, also the [Tauri dependencies](https://v2.tauri.app/start/prerequisites/).

```bash
pnpm install
pnpm tauri dev      # run the app
pnpm test           # the checker's test suite
pnpm tauri build    # build installers for this system
```

The repository:

- `packages/checker`: the step checker. Pure TypeScript on top of [Compute Engine](https://cortexjs.io/compute-engine/), with no UI, network or platform code, and a test suite of a few hundred solutions with known errors and correct ones.
- `packages/library`: the exercise library (folders, versions, parts) as an append-only event log.
- `src`: the interface (React, with [MathLive](https://cortexjs.io/mathlive/) for typing math).
- `src-tauri`: the desktop app ([Tauri 2](https://tauri.app), Rust): storage in SQLite, and updates.

A correct solution that Margin flags is the most useful bug report of all: please include the lines.

## Credits

The Windows installer is made with [SetupBuilder](https://github.com/TheBlueBurger/win-installer) by [TheBlueBurger](https://github.com/TheBlueBurger) (MIT license), who also wrote Margin's installer and uninstaller.

## License

```
Margin, a math notebook that checks your solutions line by line.
Copyright (C) 2026  ChonkieMonkie

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.
```

The full license is in [LICENSE](LICENSE). The bundled Inter, Source Serif 4 and JetBrains Mono fonts are licensed under the SIL Open Font License 1.1. Questions, bugs or ideas: open an
[issue on GitHub](https://github.com/ChonkieMonkie/margin/issues).
