# Pigeon — Release checklist

How a desktop release is made and what to check by hand on each OS before publishing
the draft.

## 1. Cut the release

1. Set the version once, in the root `package.json` (`"version": "0.2.0"`), then run
   `pnpm version:sync`. It copies the version to the workspace packages, the Rust crate
   (`apps/desktop/src-tauri/Cargo.toml`) and `PIGEON_VERSION` (the `User-Agent`); Tauri reads the
   root `package.json` directly. `packages/core/test/version.test.ts` fails when they drift.
2. Run `pnpm credits:sync`. It copies the repository's contributors from GitHub (bots left out;
   names, logins and commit counts only) into `packages/ui/src/features/settings/contributors.json`,
   which Settings → About credits, so the app never contacts GitHub itself. Unauthenticated calls
   are limited to 60 an hour: set `GITHUB_TOKEN` (or `GH_TOKEN`, e.g. `GH_TOKEN=$(gh auth token)`)
   if it fails.
3. Commit, then tag and push: `git tag v0.2.0 && git push origin v0.2.0`.
4. `.github/workflows/release.yml` builds macOS (universal `.dmg`), Windows (NSIS `-setup.exe`
   and `.msi`) and Linux (`.AppImage`, `.deb`), runs the `--smoke` check on the **installed**
   artifacts (the mounted DMG, the silently installed NSIS build, the AppImage and the installed
   `.deb`), and attaches everything plus `SHA256SUMS` to a **draft** GitHub release.
5. Work through §3 on each OS with the draft's artifacts, then publish the draft.

`workflow_dispatch` runs the same builds without creating a release (artifacts only).

## 2. Signing (D-11)

Signing with a certificate is optional: without the secrets the workflow builds installers
without one and says so in a warning. The macOS app is then signed ad hoc (`signingIdentity: "-"`
in `tauri.conf.json`): Gatekeeper still warns, but macOS can remember the folder access people
allow. An ad hoc signature changes with every build, so macOS may ask once more after an update;
a Developer ID certificate avoids that.

| OS | Secrets | Effect |
|---|---|---|
| macOS | `APPLE_CERTIFICATE` (base64 `.p12`), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY` | Signed app and DMG (hardened runtime) |
| macOS | + `APPLE_ID`, `APPLE_PASSWORD` (app-specific password), `APPLE_TEAM_ID` | Notarized and stapled |
| Windows | `WINDOWS_CERTIFICATE` (base64 `.pfx`), `WINDOWS_CERTIFICATE_PASSWORD` | Authenticode-signed `.exe`/`.msi` (SHA-256, DigiCert timestamp) |

The app identifier is `io.github.khanamaan55.pigeon` (final: changing it would move the app-data folder).

### In-app updates (update key)

Installed apps check `releases/latest/download/latest.json` (at most once a day, unless turned
off in Settings → About → Updates) and offer **Restart to update**. Updates are signed with a
Tauri updater key (free, separate from the code-signing certificates above); the app only
installs files signed with it. Without the key, builds work as before but can't update
themselves, and the workflow warns.

One-time setup:

1. Generate the key on your machine and keep the private key and its password safe (a password
   manager): `pnpm --filter @pigeon/desktop tauri signer generate -w ~/.tauri/pigeon.key`.
   **If either is lost, installed apps can't verify any later update**, and everyone has to
   reinstall once by hand from a build with a new key.
2. Repository → Settings → Secrets and variables → Actions:
   - secret `TAURI_SIGNING_PRIVATE_KEY`: the contents of `~/.tauri/pigeon.key`;
   - secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: its password;
   - **variable** (not secret) `TAURI_UPDATER_PUBKEY`: the contents of `~/.tauri/pigeon.key.pub`.

With the key, each build also signs an update file (macOS `Pigeon-macOS-universal.app.tar.gz`,
the Windows installers, the AppImage and, when the bundler signs it, the `.deb`), and the
release gets `latest.json` (`scripts/updater-manifest.mjs`) listing them with their signatures.
`latest/download` only follows **published** releases, so installed apps see an update when the
draft is published, not before. Apps from a release without the key (1.0.1 and earlier) have no
updater: their users install the first release with it by hand once.

### Opening unsigned builds

- **macOS**: Gatekeeper says the app "can't be opened" or "is damaged". Open it once, then
  click **Open Anyway** in **System Settings → Privacy & Security** (macOS 15 and later no
  longer offer right-click → Open), or run
  `xattr -dr com.apple.quarantine /Applications/Pigeon.app`.
- **Windows**: SmartScreen shows "Windows protected your PC". Click **More info** → **Run
  anyway**. The installer installs for the current user (no admin prompt); WebView2 is
  downloaded by the installer if missing (Windows 10 before 2021 builds).
- **Linux**: `chmod +x Pigeon-Linux-x86_64.AppImage` and run it. Some distributions need FUSE 2
  (`sudo apt install libfuse2` on Ubuntu 22.04+, `libfuse2t64` on 24.04); otherwise run it with
  `--appimage-extract-and-run`. The `.deb` installs with `sudo apt install ./Pigeon-Linux-amd64.deb`.

Verify downloads: `sha256sum -c SHA256SUMS --ignore-missing` (`shasum -a 256 -c` on macOS).

## 3. Manual checks (per OS)

Run each item on macOS, Windows and Linux with the draft's artifacts. **Disconnect from the
network** for items 3–8: Pigeon must work fully offline.

| # | Check | macOS | Windows | Linux |
|---|---|---|---|---|
| 1 | Install from the artifact (DMG drag, NSIS, AppImage / `.deb`); the app icon and name show | ☐ | ☐ | ☐ |
| 2 | First launch: the Welcome panel shows; Help → About shows the release version | ☐ | ☐ | ☐ |
| 3 | File → Open Project… asks for a folder; opening one works; reopening it from Recent needs no prompt | ☐ | ☐ | ☐ |
| 4 | Send a request to `localhost` (e.g. `pnpm --filter @pigeon/test-server start`, `http://127.0.0.1:4010/json/user`): 200, Native transport badge | ☐ | ☐ | ☐ |
| 5 | Edit a request, Save for Commit (`Cmd/Ctrl+Shift+S`): the file changes; `git diff` shows only that change | ☐ | ☐ | ☐ |
| 6 | Change a request file in another editor: Pigeon reloads it | ☐ | ☐ | ☐ |
| 7 | Shortcuts: `Cmd/Ctrl+Enter`, `Cmd/Ctrl+S`, `Cmd/Ctrl+N`, `Cmd/Ctrl+W`, copy/paste in inputs, View → Zoom In/Out/Actual Size | ☐ | ☐ | ☐ |
| 8 | Menus: File (New Request, Open Project, Import, Export Project, Close Project), View (Toggle Sidebar, Toggle Response Layout), Help (Documentation, Web Limitations, About) | ☐ | ☐ | ☐ |
| 9 | Dark mode follows the OS and the theme toggle | ☐ | ☐ | ☐ |
| 10 | Window size and position are restored after a restart (and maximized stays maximized) | ☐ | ☐ | ☐ |
| 11 | Secrets: set a secret variable's current value, quit, start again — the value is back; it is in the native store (macOS Keychain Access / Windows Credential Manager → Generic credentials / Linux `secret-tool search service pigeon:<project id>` or Seahorse) under `pigeon:<project id>`, and no `secrets.json` exists in the app data. Settings → Project → Forget all secrets removes the entries. Linux without a Secret Service: Settings → Project shows the fallback notice and values still survive a restart. `cargo test keychain::tests::os_store_round_trip -- --ignored` passes | ☐ | ☐ | ☐ |
| 12 | Uninstall (drag to Trash / Apps & features / `apt remove pigeon` or delete the AppImage) removes the app; the project folders are untouched | ☐ | ☐ | ☐ |

Record the results (OS version, artifact, date, who) in the release notes.

### After publishing

The update feed only follows published releases, so this check comes once the draft is
published. It needs a **previous release built with the update key** installed, since only those
can update themselves:

| # | Check | macOS | Windows | Linux |
|---|---|---|---|---|
| 1 | With the previous keyed release installed, Settings → About → **Check for updates** offers this one; **Restart to update** installs it and Pigeon reopens on the new version with its projects | ☐ | ☐ | ☐ |

**The first keyed release (1.1.0)** has no keyed release before it, so skip the check and confirm
instead that the published release has `latest.json` listing every platform with a signature.
The next release is the first one to run the check above.

If it fails, fix it in a patch release: the published release stays installable by hand.

## 4. Where things live

- App data: macOS `~/Library/Application Support/io.github.khanamaan55.pigeon/`, Windows
  `%APPDATA%\io.github.khanamaan55.pigeon\`, Linux `~/.local/share/io.github.khanamaan55.pigeon/` (`app.json`,
  `window-state.json`, `project-roots.json`, per-project state, history, `keychain.json` (secret
  names only) and, without a keychain, `secrets.json`). Secret values live in the OS credential
  store under `pigeon:<project id>`. Uninstalling keeps both;
  delete the folder (and the `pigeon:` keychain entries) by hand for a clean start.
- Logs: stderr when started from a terminal.
