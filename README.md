<div align="center">

<img src="apps/desktop/app-icon.png" alt="Pigeon logo" width="120" height="120">

# Pigeon

**A lightweight, local-first API client that keeps your collections as plain Postman files in
your Git repository, and catches API regressions by comparing responses with saved examples.**

[![Latest release](https://img.shields.io/github/v/release/KhanAmaan55/pigeon?label=release)](https://github.com/KhanAmaan55/pigeon/releases/latest)
[![CI](https://github.com/KhanAmaan55/pigeon/actions/workflows/ci.yml/badge.svg)](https://github.com/KhanAmaan55/pigeon/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)
![Platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Web-lightgrey)

**[Download for macOS](https://github.com/KhanAmaan55/pigeon/releases/latest/download/Pigeon-macOS-universal.dmg)** ·
**[Windows](https://github.com/KhanAmaan55/pigeon/releases/latest/download/Pigeon-Windows-x64-setup.exe)** ·
**[Linux](https://github.com/KhanAmaan55/pigeon/releases/latest/download/Pigeon-Linux-x86_64.AppImage)** ·
[All releases](https://github.com/KhanAmaan55/pigeon/releases)

</div>

---

## Contents

- [What is Pigeon?](#what-is-pigeon)
- [How Pigeon is different](#how-pigeon-is-different)
- [Install](#install)
- [Quick start](#quick-start)
- [Projects are folders of Postman files](#projects-are-folders-of-postman-files)
- [Save and Save for Commit](#save-and-save-for-commit)
- [Working with a team through Git](#working-with-a-team-through-git)
- [Sending requests](#sending-requests)
- [Environments, variables and secrets](#environments-variables-and-secrets)
- [Scripts](#scripts)
- [Regression checks](#regression-checks)
- [Import and export](#import-and-export)
- [Running checks in CI with the CLI](#running-checks-in-ci-with-the-cli)
- [The web version](#the-web-version)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Where your data lives](#where-your-data-lives)
- [What Pigeon does not do (yet)](#what-pigeon-does-not-do-yet)
- [FAQ](#faq)
- [Building from source](#building-from-source)
- [Contributing, security and license](#contributing-security-and-license)

## What is Pigeon?

Pigeon is an API client: you build HTTP and GraphQL requests, send them, and inspect the
responses, like in Postman. Two things set it apart:

1. **Your collections are plain files in your repository.** A Pigeon project is a folder of
   ordinary Postman export files (`*.postman_collection.json`, `*.postman_environment.json`).
   There is no account, no cloud and no sync service: you commit the files next to your code and
   review API changes in pull requests like any other change.
2. **It tells you when an API's responses change.** Save a response as an example, and every
   later response to that request is compared with it: missing fields, new fields, changed
   types, a different status code. You get **Pass / Warn / Fail** without writing a single test
   script, in the app and in CI.

Pigeon runs as a desktop app on macOS, Windows and Linux, and as a web app in the browser. It
works fully offline and sends no telemetry.

## How Pigeon is different

|                            | Pigeon                                            | Cloud-first API clients         | File-based API clients        |
| -------------------------- | ------------------------------------------------- | ------------------------------- | ----------------------------- |
| Account needed             | No                                                | Usually, for saving and sharing | No                            |
| Where collections live     | Your Git repository                               | The vendor's cloud              | Your Git repository           |
| File format                | Postman's own Collection v2.1 format              | Proprietary, exported on demand | Usually the tool's own format |
| Moving from Postman        | Open the folder of exports, nothing to convert    | Import                          | Import and convert            |
| Teammates still on Postman | Can import the same files directly                | —                               | Need an export step           |
| Detecting response changes | Built in: compare with saved examples, no scripts | Write test scripts              | Write test scripts            |
| Sharing with the team      | Git: branches, pull requests, code review         | Cloud workspaces                | Git                           |

In short: **Pigeon is for teams who want their API collections versioned with their code, in a
format everyone already understands, and who want a quick "did this response change?" check
without maintaining test scripts.**

It is deliberately small. It covers the everyday core of an API client (requests,
environments, auth, examples, scripts) and leaves Git to your own Git tools.

## Install

### Desktop app (recommended)

| Platform                            | Download                                                                                                                                                                                                                |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS 11+ (Apple Silicon and Intel) | [Pigeon-macOS-universal.dmg](https://github.com/KhanAmaan55/pigeon/releases/latest/download/Pigeon-macOS-universal.dmg)                                                                                                 |
| Windows 10/11 (x64)                 | [Installer (.exe)](https://github.com/KhanAmaan55/pigeon/releases/latest/download/Pigeon-Windows-x64-setup.exe) · [MSI](https://github.com/KhanAmaan55/pigeon/releases/latest/download/Pigeon-Windows-x64.msi)          |
| Linux (x86_64)                      | [AppImage](https://github.com/KhanAmaan55/pigeon/releases/latest/download/Pigeon-Linux-x86_64.AppImage) · [Debian/Ubuntu (.deb)](https://github.com/KhanAmaan55/pigeon/releases/latest/download/Pigeon-Linux-amd64.deb) |

The links always download the [latest release](https://github.com/KhanAmaan55/pigeon/releases/latest).

- **macOS**: open the `.dmg` and drag Pigeon to Applications.
- **Windows**: run the installer. It installs for your user only (no administrator prompt) and
  downloads Microsoft WebView2 if your system doesn't have it. The `.msi` suits managed
  installs.
- **Linux**: `chmod +x Pigeon-Linux-x86_64.AppImage` and run it. Some distributions need FUSE 2
  (`sudo apt install libfuse2` on Ubuntu 22.04, `libfuse2t64` on 24.04), or run it with
  `--appimage-extract-and-run`. On Debian and Ubuntu you can install the `.deb` instead:
  `sudo apt install ./Pigeon-Linux-amd64.deb`.

#### First launch: the installers are not code-signed yet

Your operating system will warn you the first time you open Pigeon:

- **macOS** says Pigeon "can't be opened" or "is damaged". Open it once, then go to
  **System Settings → Privacy & Security** and click **Open Anyway**. Or, in Terminal:
  `xattr -dr com.apple.quarantine /Applications/Pigeon.app`.
- **Windows** shows "Windows protected your PC". Click **More info → Run anyway**.

#### Updates

Once installed, Pigeon checks for a new release at most once a day and shows **Update to x.y.z**
in the status bar; click it to see what's new and **Restart to update**. Turn the daily check
off, or check now, in Settings → About → Updates. The check only asks GitHub for the latest
release; nothing about you or your projects is sent. Versions up to 1.0.1 can't update
themselves: install the next release once from the links above.

#### Verify your download (optional)

Every release has a `SHA256SUMS` file. Download it next to the installer and run
`shasum -a 256 -c SHA256SUMS --ignore-missing` (macOS) or
`sha256sum -c SHA256SUMS --ignore-missing` (Linux).

### Web version

Pigeon also runs in the browser, with no installation. See [The web version](#the-web-version)
for how to run it and what the browser changes.

## Quick start

1. **Open your requests.** On the Welcome screen:
   - **Open folder** on a folder that already contains Postman exports (for example an
     `api/` folder in your repository). It opens as it is.
   - **Create project** to start from scratch. Pigeon makes a new folder with one empty
     collection.
   - **Import collection/env file** to start a project from a single file: a Postman
     collection, environment or globals file, an Apidog or Echo API export, or a cURL command.
     Inside a project, import more the same way (`Cmd/Ctrl+O`, or drag and drop a file
     anywhere), or paste a cURL command.
2. **Build a request.** Pick the method, type the URL, add params, headers, a body and auth.
   Use `{{variables}}` anywhere: they are highlighted green when they resolve and red when they
   don't.
3. **Pick an environment** in the top bar (`Cmd/Ctrl+E`) and press **Send** (`Cmd/Ctrl+Enter`).
4. **Save** (`Cmd/Ctrl+S`) keeps your edit as a local draft. **Save for Commit**
   (`Cmd/Ctrl+Shift+S`) writes it to the project files.
5. **Save the response as an example.** From now on, every response to this request is compared
   with it, and the **Compare** tab shows what changed.
6. **Commit** the files with your usual Git tools.

## Projects are folders of Postman files

A project is simply a folder. Pigeon reads and writes only these files at its top level:

```text
my-api/
  users-api.postman_collection.json     # one file per collection: folders, requests, examples
  billing.postman_collection.json
  local.postman_environment.json        # one file per environment
  staging.postman_environment.json
  globals.postman_globals.json          # optional project globals
```

- **Every file is a normal Postman export.** Postman can import any of them, and Pigeon opens
  any folder of Postman exports. Version 2.1 and 2.0 collections are read; 2.0 is written back
  as 2.1.
- **Exports with other names are found too.** A Postman file saved as `Orders API.json` is
  recognised by its content and keeps its name when Pigeon saves it.
- **Apidog and Echo API exports are picked up as well.** When the folder also holds an Apidog
  or Echo API export, Pigeon offers what it can import in the import preview: an Apidog
  project's APIs as collections, and the environments of both. They are saved as Postman files
  next to the export. The export itself is left untouched, and each version
  of a file is offered only once.
- **Everything else is left alone.** Subfolders, READMEs, `package.json`, hidden files: Pigeon
  never modifies or deletes them, so the project can live inside your code repository.
- **Files are written the way Postman writes them** (tab indentation, Postman's key order, a
  final newline) and only when something changed. Changing one header produces a one-line diff.
- **Unknown fields survive.** Anything Pigeon doesn't understand is kept exactly as it was.
- **Pigeon-only settings** (comparison rules) are stored inside a `_pigeon` key on the request,
  which Postman ignores. Export to Postman removes it.

You can open **several projects at once**, each in its own tab. They are fully isolated: each
has its own environments, drafts, cookies, history and secrets.

## Save and Save for Commit

Pigeon separates _trying things_ from _changing the shared files_:

| Action              | Shortcut           | What it does                                                                                  |
| ------------------- | ------------------ | --------------------------------------------------------------------------------------------- |
| **Save**            | `Cmd/Ctrl+S`       | Keeps the change as a local draft on this machine. Project files are untouched.               |
| **Save for Commit** | `Cmd/Ctrl+Shift+S` | Writes the change into the project files, ready for you to review with `git diff` and commit. |

Items with local drafts are marked in the explorer, and the **Pending Changes** panel lists
them so you can write them one by one or all together. Drafts survive restarts.

This means you can experiment with a request (a different body, a debug header) without
touching the files your team shares, and decide later what is worth committing.

## Working with a team through Git

Pigeon does not commit, push or pull: you keep using your own Git client. It works with Git
like this:

- **Changes on disk are picked up.** When a `git pull` or another editor changes a project file,
  the desktop app reloads it automatically; the web version checks when you return to the tab
  or press **Refresh**.
- **Conflicts are shown, never overwritten.** If you have a draft of a request that changed on
  disk, Pigeon shows a conflict with **Keep mine**, **Take theirs** and **Compare**.
- **Read-only Git status on desktop.** The explorer marks changed files and the status bar shows
  the current branch. Pigeon warns you if the project folder is ignored by Git.
- **Personal data never reaches the files.** Your drafts, secret values, current variable
  values, tabs, history and cookies stay on your machine.

A typical flow: create a branch, edit requests, **Save for Commit**, review the diff, open a pull
request. Reviewers see exactly which requests, examples and rules changed.

## Sending requests

- **HTTP requests** with any method (including custom ones), query and path parameters
  (`/users/:id`), headers, and bodies: raw (JSON, XML, HTML, text), URL-encoded, form-data with
  files, and binary files.
- **GraphQL** over HTTP with variables and operation names, schema introspection, autocomplete
  and validation.
- **Auth** at collection, folder or request level, inherited downwards: Basic, Bearer, API key,
  Digest, AWS Signature v4 and OAuth 2.0 (including authorization code with PKCE).
- **Responses**: status, time and size; headers; body as pretty (formatted JSON, XML and HTML,
  with folding and search), raw or preview.
- **Cookies** are kept per project in a cookie jar, with a cookie manager.
- **History** records every request you send, per project, on this machine.
- **cURL**: paste a cURL command anywhere (or into the URL bar) to import it; copy any request
  as cURL.
- **Code snippets** for the request in 16 languages and libraries.
- Timeouts, redirect control and cancelling a request in flight.

On desktop, requests are sent natively, so there is no CORS and every header is allowed. The
browser has limits; see [The web version](#the-web-version).

## Environments, variables and secrets

Variables are written as `{{name}}` and can be used in the URL, params, headers, body and auth.

**Where variables come from.** When the same name is defined in several places, the first one
found wins:

1. variables set by a script for this request only
2. the selected **environment**
3. the **folders** around the request, innermost first
4. the **collection**
5. the project **globals**

**Shared and current values.** Each variable has two values:

- the **shared value**, stored in the project file and committed for everyone, and
- your **current value**, which stays on your machine and overrides the shared one for you.

So you can point `baseUrl` at your local server, or put your own token in, without changing
what your teammates get.

**Secrets.** Mark a variable as **secret** and its value is masked in the UI, never written to
project files or exports, and masked in logs, history, examples and run reports. On desktop,
secret values (and OAuth 2.0 tokens) are stored in your operating system's credential store:
Keychain on macOS, Credential Manager on Windows, Secret Service on Linux. If you type a
password or token directly into an auth field, Pigeon offers to move it into a secret variable
so it doesn't get committed.

**Dynamic variables** generate a fresh value on every send: `{{$guid}}`, `{{$randomUUID}}`,
`{{$timestamp}}`, `{{$isoTimestamp}}` and `{{$randomInt}}`.

## Scripts

Pre-request scripts run before a request is sent; test scripts run after the response arrives.
They run for the collection, then each folder (outermost first), then the request, in a sandbox
(QuickJS) that behaves the same on desktop and web. Results appear in the response's **Tests**
tab, and `console.log` output in the **Console** tab.

Pigeon supports the commonly used part of Postman's `pm` API:

| Supported                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pm.environment`, `pm.collectionVariables`, `pm.globals`, `pm.variables`: `get`, `set`, `unset`, `has`, `toObject`, `replaceIn`                                    |
| `pm.request`: method, URL, headers (`add`, `upsert`, `remove`, …), raw body                                                                                        |
| `pm.response`: `code`, `status`, `headers`, `json()`, `text()`, `responseTime`, `responseSize`, `to.have.status`, `to.have.header`, `to.be.ok`, `to.have.jsonBody` |
| `pm.test`, `pm.test.skip` and `pm.expect` with the usual chai-style assertions (`equal`, `eql`, `include`, `property`, `lengthOf`, `above`, `match`, `oneOf`, …)   |
| `pm.info`, `console.*`, and the legacy `postman.setEnvironmentVariable` / `getEnvironmentVariable` / `setGlobalVariable` / `getGlobalVariable`                     |

Not supported: `pm.sendRequest`, `pm.cookies`, `pm.vault`, `pm.execution.*`,
`postman.setNextRequest`, the visualizer and `require(...)`. Calling them stops the script with
a clear `NotSupportedInPigeon` error. Scripts have no network, file or timer access, stop after
5 seconds, and can be turned off per project in **Settings → Scripts**.

`pm.environment.set` and similar calls change **current values** on your machine, never the
shared values in the project files. Setting a variable that doesn't exist yet adds it with an
empty shared value.

## Regression checks

This is what Pigeon adds on top of a normal API client.

### 1. Save a baseline

After a response arrives, click **Save as example**. Examples are Postman's own saved responses,
stored in the collection file, so they are committed and shared. A request can have several
examples (say, `200 OK` and `404 Not Found`); by default Pigeon compares with the example whose
status code matches the response, or you can pin a specific example or turn comparison off.

### 2. Every response is compared

From then on, every response is compared with the baseline automatically, and the **Compare**
tab shows **Pass**, **Warn** or **Fail** with a list of findings:

| Change                                      | Default result |
| ------------------------------------------- | -------------- |
| A field from the baseline is missing        | Fail           |
| A field changed type (number → string, …)   | Fail           |
| A field became `null`                       | Fail           |
| A new field appeared                        | Warn           |
| The status code changed                     | Fail           |
| `Content-Type` changed (charset is ignored) | Fail           |
| The body is no longer valid JSON            | Fail           |

By default Pigeon compares the **structure** (fields and types), not the values, because values
like ids and timestamps change on every call. Arrays are handled sensibly: every item is checked
against the combined shape of the baseline's items, and a problem repeated in 1,000 items is
reported once, with a count. Per request you can switch to comparing **values** too, compare
only the status class (2xx), choose which headers to check, or skip the body.

### 3. Teach Pigeon what is expected

Real APIs have fields that come and go. From any finding, one click adds a **field rule**:

| Rule              | Effect                                                     |
| ----------------- | ---------------------------------------------------------- |
| **Optional**      | The field may be missing (a warning instead of a failure). |
| **Allow null**    | The field may be `null` or its normal type.                |
| **Ignore**        | Nothing at this field or below is checked.                 |
| **Dynamic**       | Its value may change (for value comparison).               |
| **Allowed types** | Extra types accepted at this field.                        |

Or **Accept as new baseline** when the change is intended. Rules use simple paths such as
`$.data.items[*].id` or `$..updatedAt` (any depth), apply to every item of an array, and can
only relax a check, never make it stricter. They are saved in the collection file with **Save
for Commit**, so the whole team shares them.

### 4. Run a whole collection

**Run collection** or **Run folder** sends every request in order, compares each response with
its baseline, runs the test scripts, and produces a report you can filter by outcome. The same
run works in CI with the [CLI](#running-checks-in-ci-with-the-cli).

You can also export a baseline's shape as a **JSON Schema** (draft 2020-12), with your field
rules applied, to use in other tools.

## Import and export

| Format                                  | Import | Export |
| --------------------------------------- | :----: | :----: |
| Postman Collection v2.1                 |   ✓    |   ✓    |
| Postman Collection v2.0                 |   ✓    |        |
| Postman environments and globals        |   ✓    |   ✓    |
| Apidog project and environment exports  |   ✓    |        |
| Echo API environments                   |   ✓    |        |
| cURL commands                           |   ✓    |   ✓    |
| Code snippets (16 languages)            |        |   ✓    |
| JSON Schema of a baseline               |        |   ✓    |
| Whole project as `.zip` (web workspace) |   ✓    |   ✓    |

Import shows a preview first: what will be created, and warnings for anything that won't work
the same (an unsupported auth type, absolute file paths). Round trips are lossless: importing a
Postman collection, saving it and exporting it gives back the same collection, apart from
formatting and Postman's account keys (`_exporter_id`, `_collection_link`), which an import
leaves out. Pigeon writes only the Postman keys a file needs, and a folder you open keeps its
files' keys as they are.

## Running checks in CI with the CLI

The `pigeon` command line tool runs the same regression checks as the app, from the files
committed in your repository. It never writes project files and never reads the app's local
data.

```bash
# inside a clone of this repository (Node.js 22+ and pnpm)
pnpm install
pnpm --filter @pigeon/cli build
node apps/cli/dist/cli.js run path/to/project --env Staging
```

**`pigeon run <projectDir>`** sends every request of the project (or of one collection or
folder), compares each response with its baseline and runs the test scripts.

| Option                                 | Meaning                                                                      |
| -------------------------------------- | ---------------------------------------------------------------------------- |
| `-c, --collection <name>`              | Run one collection (default: all of them).                                   |
| `-f, --folder <path>`                  | Run one folder, e.g. `Admin/Users`.                                          |
| `-e, --env <name or file>`             | An environment of the project, or an environment file from elsewhere.        |
| `--var <key=value>`                    | Set a variable (repeatable).                                                 |
| `--bail`                               | Stop at the first failing request.                                           |
| `--fail-on-warn`                       | Treat warnings as failures.                                                  |
| `--no-scripts`                         | Don't run pre-request and test scripts.                                      |
| `--timeout <ms>`                       | Request timeout (default 30000).                                             |
| `-r, --reporter <pretty\|json\|junit>` | Output format (default `pretty`; JUnit XML works with most CI test reports). |
| `-o, --out <file>`                     | Write the report to a file.                                                  |

**`pigeon validate <projectDir>`** checks every project file (invalid JSON, wrong shapes,
examples whose request is gone) without sending anything. It is a good pre-commit hook or first
CI step.

**Secrets in CI.** Secret values are never in the project files, so pass them as environment
variables named `PIGEON_VAR_<name>` (for example `PIGEON_VAR_token`). They are masked in every
report and log. `--var key=value` works too.

**Exit codes:** `0` everything passed (warnings and requests without a baseline don't fail),
`1` a request failed or errored, `2` a usage or configuration error.

Example GitHub Actions job, for a repository with its Pigeon project in `api/`:

```yaml
jobs:
  api-regression:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/checkout@v4
        with: { repository: KhanAmaan55/pigeon, ref: v1.0.0, path: .pigeon }
      - uses: pnpm/action-setup@v4
        with: { package_json_file: .pigeon/package.json }
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: cd .pigeon && pnpm install --frozen-lockfile && pnpm --filter @pigeon/cli build
      - run: node .pigeon/apps/cli/dist/cli.js validate api
      - run: >
          node .pigeon/apps/cli/dist/cli.js run api --env Staging
          --reporter junit --out pigeon-results.xml
        env:
          PIGEON_VAR_token: ${{ secrets.API_TOKEN }}
      - uses: mikepenz/action-junit-report@v5
        if: always()
        with: { report_paths: pigeon-results.xml }
```

The CLI is not on npm yet; for now it is built from this repository as shown.

## The web version

The web version is the same app running in your browser: no installation, no account, and no
server of ours. It is a set of static files, so you run it yourself (a hosted version is
planned):

```bash
git clone https://github.com/KhanAmaan55/pigeon.git
cd pigeon
corepack enable && pnpm install
pnpm --filter @pigeon/web build
pnpm --filter @pigeon/web preview     # open http://localhost:4173
```

You can also put the built `apps/web/dist/` folder on any static web host.

### Where your work is saved in the browser

Nothing is uploaded: everything stays in your browser, on your computer. Where it goes depends
on the browser:

- **Chrome, Edge and other Chromium browsers** open **real folders** on your disk, like the
  desktop app. Your files are ordinary files: you can commit them with Git and open them in the
  desktop app or Postman too. After a browser restart, a **Reconnect** button on the Welcome
  screen asks for permission again with one click.
- **Firefox and Safari** can't open folders from a web page, so projects live in a **browser
  workspace** stored inside the browser. It survives restarts, but only exists in that browser
  on that computer, and clearing the site's data deletes it. Use **Export project (.zip)** to
  back it up or move it, and **Import project (.zip)** on the other side.

Either way there is **no sync between devices**. To use a project on another computer, keep it
in a Git repository (the intended way) or move a zip. Recent projects, drafts, history and
secret values always stay in the browser where you created them; secret values in the browser
are not encrypted, so avoid real credentials on a shared computer.

### What the browser limits

| Limit                                                                                           | Effect                                                            |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| **CORS**: the browser only lets a page read responses from APIs that allow it                   | Requests to APIs without CORS headers fail (Pigeon explains why). |
| **Forbidden headers**: `Cookie`, `Host`, `Origin` and a few others can't be set                 | Those headers are disabled with an explanation.                   |
| **Mixed content**: a page served over `https://` can't call `http://` APIs (except `localhost`) | Run the web version locally, or use the desktop app.              |
| **TLS**: invalid or self-signed certificates can't be ignored                                   | The TLS toggle is disabled.                                       |
| **Redirects and timings** are handled by the browser                                            | No redirect control; total time only.                             |

**The optional CORS proxy** removes most of these limits. It is a small server you run yourself
on your own machine (never a hosted service):

```bash
pnpm --filter @pigeon/cors-proxy start     # prints its URL (127.0.0.1:8787) and an access token
```

Then enter the URL and token in **Settings → CORS proxy**. Requests then go through the proxy
and behave like on desktop: no CORS, any header, every response header, redirect and TLS
control. The proxy listens on `127.0.0.1` only, needs the token, and only serves the Pigeon
pages you allow (`--allow-origin <url>` to add one).

| Feature             | Desktop                         | Web                                                           |
| ------------------- | ------------------------------- | ------------------------------------------------------------- |
| Project folders     | Any folder, watched for changes | Chromium: a real folder; others: a browser workspace with zip |
| CORS                | Not applicable                  | Enforced by the browser; optional CORS proxy                  |
| Headers and cookies | All                             | What the browser allows (all with the proxy)                  |
| Secrets             | OS credential store             | Browser storage (not encrypted)                               |
| Git status          | Read-only status and branch     | —                                                             |
| Works offline       | Yes                             | While the page stays open                                     |

## Keyboard shortcuts

| Action                  | macOS                         | Windows / Linux             |
| ----------------------- | ----------------------------- | --------------------------- |
| Send / cancel           | `Cmd+Enter`                   | `Ctrl+Enter`                |
| Save (local draft)      | `Cmd+S`                       | `Ctrl+S`                    |
| Save for Commit         | `Cmd+Shift+S`                 | `Ctrl+Shift+S`              |
| Command palette         | `Cmd+K` or `Cmd+Shift+P`      | `Ctrl+K` or `Ctrl+Shift+P`  |
| Quick open a request    | `Cmd+P`                       | `Ctrl+P`                    |
| New request             | `Cmd+N`                       | `Ctrl+N`                    |
| Close tab               | `Cmd+W`                       | `Ctrl+W`                    |
| Next / previous tab     | `Ctrl+Tab` / `Ctrl+Shift+Tab` | same                        |
| Switch environment      | `Cmd+E`                       | `Ctrl+E`                    |
| Focus the URL           | `Cmd+L`                       | `Ctrl+L`                    |
| Import                  | `Cmd+O`                       | `Ctrl+O`                    |
| Response below / beside | `Cmd+Alt+L`                   | `Ctrl+Alt+L`                |
| Next / previous project | `Cmd+Alt+→` / `Cmd+Alt+←`     | `Ctrl+Alt+→` / `Ctrl+Alt+←` |

In the browser, `Alt+N` (new request), `Alt+W` (close tab) and `Alt+]` / `Alt+[` (next and
previous tab) replace the shortcuts the browser keeps for itself. Every command is also in the
command palette, and **Settings → Keyboard** lists them all.

## Where your data lives

| Data                                                                         | Where                                                                                                        |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Collections, requests, examples, comparison rules, shared variable values    | Your project folder (committed)                                                                              |
| Drafts, current values, tabs, history, cookies, run reports, recent projects | Desktop: the app data folder below. Web: the browser's storage for the site.                                 |
| Secret values and OAuth 2.0 tokens                                           | Desktop: the OS credential store (service `pigeon:<project id>`). Web: the browser's storage, not encrypted. |

The desktop app data folder:

- macOS: `~/Library/Application Support/io.github.khanamaan55.pigeon/`
- Windows: `%APPDATA%\io.github.khanamaan55.pigeon\`
- Linux: `~/.local/share/io.github.khanamaan55.pigeon/`

Uninstalling Pigeon leaves this folder, your keychain entries and your project folders in
place; delete the folder (and **Settings → Project → Forget all secrets** first) for a clean
start. Pigeon has no telemetry. Besides the requests you send, the only network request is the
desktop app's update check: at most once a day it asks GitHub for the latest release, and
nothing about you or your projects is sent. Turn it off in Settings → About → Updates.

## What Pigeon does not do (yet)

- WebSocket, Server-Sent Events, gRPC, Socket.IO and MQTT requests.
- OpenAPI import and export, mock servers, monitors and API documentation.
- Collection runs with data files (CSV/JSON iterations).
- Cloud sync, accounts and team workspaces. These are intentionally out of scope: Git is how
  you share.
- Built-in Git commits, pushes and pulls. Use your own Git tools.
- Full Postman script compatibility (see [Scripts](#scripts)).

## FAQ

**Do I need an account?**
No. There is nothing to sign in to, and no Pigeon server.

**Can I keep using Postman alongside Pigeon?**
Yes. The project files are Postman exports, so teammates can import them into Postman, and
Pigeon opens what Postman exports. Pigeon-only settings sit under a `_pigeon` key that Postman
ignores.

**Will Pigeon reformat or rewrite my files?**
Only the files it manages, only on Save for Commit, and only when something changed. It writes
them in Postman's own style, so diffs stay small. Anything it doesn't understand is kept.

**Are my secrets committed?**
No. Secret values never go into project files or exports. Commit `{{token}}`, not the token.

**I moved my project folder and my drafts are gone.**
Local state (drafts, current values, secrets) is tied to the folder's location. The files
themselves are unaffected; move the folder back to get the drafts back.

**Why does a request work on desktop but fail in the browser?**
Almost always CORS or mixed content. Use the desktop app, run the web version on `localhost`, or
start the [CORS proxy](#the-web-version).

**Is it free?**
Yes, Pigeon is open source under the Apache License 2.0.

## Building from source

Requirements: Node.js 22.12 or later (see `.nvmrc`) and pnpm (`corepack enable` picks up the
pinned version). The desktop app also needs the Rust stable toolchain and the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS.

```bash
git clone https://github.com/KhanAmaan55/pigeon.git
cd pigeon
corepack enable
pnpm install
pnpm --filter @pigeon/web dev        # web app with hot reload at http://localhost:5173
pnpm --filter @pigeon/desktop dev    # desktop app
```

| Script                                | What it does                                                                           |
| ------------------------------------- | -------------------------------------------------------------------------------------- |
| `pnpm verify`                         | Lint, typecheck, unit tests and build: run it before every pull request                |
| `pnpm test`                           | Unit tests (Vitest) across all packages                                                |
| `pnpm test:e2e`                       | Builds the web app and runs end-to-end tests (Playwright) in Chromium, Firefox, WebKit |
| `pnpm format`                         | Formats the code with Prettier                                                         |
| `pnpm --filter @pigeon/desktop build` | Builds desktop installers into `apps/desktop/src-tauri/target/release/bundle/`         |

The code is a pnpm monorepo: a shared TypeScript core (`packages/core`, `formats`, `compare`)
used by the React UI (`packages/ui`), the desktop app (`apps/desktop`, Tauri 2 with a Rust
backend), the web app (`apps/web`) and the CLI (`apps/cli`). The [`docs/`](docs/README.md)
folder has the detailed design documents for contributors.

## Contributing, security and license

Contributions are welcome: bug reports, ideas and pull requests. Please read
[CONTRIBUTING.md](CONTRIBUTING.md) and follow the [Code of Conduct](CODE_OF_CONDUCT.md).
To report a security issue privately, see [SECURITY.md](SECURITY.md). Changes are listed in the
[CHANGELOG](CHANGELOG.md).

Pigeon is released under the [Apache License 2.0](LICENSE).
