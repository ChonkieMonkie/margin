# Margin's Windows installer

Packages [Margin](https://github.com/ChonkieMonkie/margin) with
[SetupBuilder](https://github.com/TheBlueBurger/win-installer) (2.8.0 or newer)
instead of an MSI. Written by [TheBlueBurger](https://github.com/TheBlueBurger), who also made
SetupBuilder (MIT license, `assets/SetupBuilder-LICENSE.txt`).

Releases build it in `.github/workflows/release.yml` (job "Release for Windows"): SetupBuilder from
source at a pinned commit, then `build.ps1 -Exe` with Margin's own `margin.exe`.

```powershell
.\build.ps1 -Msi ..\Margin_0.6.0_x64_en-US.msi   # or -Exe path\to\margin.exe
```

The result is `Output\Margin_<version>_x64-setup.exe`. The version comes from margin.exe.

| Path | What |
|---|---|
| `Margin.setup` | The SetupBuilder project |
| `ui\` | The page for installing and uninstalling. Colours, fonts, icon and the page image are Margin's own |
| `assets\` | SetupBuilder's license; `build.ps1` copies Margin's icon and license (GPL-3.0) here |
| `bin\margin.exe` | Put there by `build.ps1` |

## What it does

- Asks who to install for. New copies go to `%LOCALAPPDATA%\Programs\Margin` ("Only for me") or
  `C:\Program Files\Margin` ("For everyone", needs an administrator).
- Takes over a copy from the old `x64-setup.exe` or MSI, in the same folder:
  - `x64-setup.exe`: installs over it and deletes its entry in Settings > Apps. If that fails, the old
    version is put back.
  - MSI: uninstalls it first, because that deletes margin.exe, and then installs. If installing fails,
    Margin is gone until setup is run again.
  - It suggests "For everyone" after the MSI, which was for everyone too. With the other choice, the new
    copy gets its own folder and the old one is uninstalled afterwards.
- Never touches exercises and settings, unless "Also delete my exercises and settings" is ticked
  when uninstalling.
- Needs the WebView2 runtime, like Margin itself. Without it, setup and the uninstaller say so and offer
  the download instead of starting.

| Started with | What happens |
|---|---|
| (nothing) | The setup window |
| `/P` | The window shows the progress and closes by itself; Margin opens |
| `/S` | No window, unless setup needs an answer: Margin is still open, or Windows must ask for permission |
| `/UPDATE` | Only updates, also from the old installers' copies. Exit code 3 if Margin isn't installed |
| `/NORUN` | Doesn't open Margin afterwards |
| `/ALLUSERS`, `/CURRENTUSER` | Answers who to install for |

## Updates from inside Margin

Margin downloads its updates from `latest.json` in the newest GitHub release. Release builds are made
with `tauri build --no-bundle`, so margin.exe has no installer type and uses the `windows-x86_64`
entry. The updater sees that the download is an .exe and starts it with `/P /R /UPDATE`.

The release workflow uploads `Margin_<version>_x64-setup.exe` with its updater signature
(`pnpm tauri signer sign`), and `scripts/release-manifest.mjs` points `windows-x86_64`,
`windows-x86_64-nsis` and `windows-x86_64-msi` in `latest.json` at it. Copies installed with the MSI,
the old `x64-setup.exe` or Margin 0.7.0's setup look up the `-msi` or `-nsis` entry first, so all three
stay. Copies from the old
`x64-setup.exe` move over with their next update without a question; copies from the MSI too,
and Windows asks for permission once.
