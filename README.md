<div align="center">

<img src="apps/web/public/icon-512.png" alt="Pigeon logo" width="96" height="96">

# Pigeon

**A lightweight, local-first API client that keeps your collections as plain Postman files in
your Git repository, and catches API regressions by comparing responses with saved examples.**

[![CI](https://github.com/KhanAmaan55/pigeon/actions/workflows/ci.yml/badge.svg)](https://github.com/KhanAmaan55/pigeon/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

</div>

No sign-in, no cloud, no telemetry. A Pigeon project is just a folder of Postman files, so a
folder you export from Postman opens as it is, and your team reviews API changes in pull
requests like any other code.

## Features

- **Postman files as your project.** One `*.postman_collection.json` per collection, plus
  environment and globals files. Pigeon reads and writes them in place, with stable formatting
  and small diffs.
- **Save for Commit.** Edits stay as local drafts until you choose which ones to write to disk;
  you review the diff and commit with your own Git tools.
- **Regression checks.** Save responses as examples, then compare new responses against them:
  status, headers, body structure and types, or exact values. Field rules mark fields as
  optional, ignored, nullable or dynamic.
- **Everything you need to send requests.** HTTP and GraphQL (with schema introspection and
  autocomplete); Basic, Bearer, API key, Digest, AWS SigV4 and OAuth 2.0 auth with inheritance;
  environments and secret variables; pre-request and test scripts with a `pm.*` subset; cookies,
  history, cURL import and code snippets.
- **Runs in CI.** The `pigeon` CLI runs a collection's regression checks and writes pretty,
  JSON or JUnit reports.
- **Desktop and web.** A native desktop app for macOS, Windows and Linux, and a static web app
  that needs no server.

## Getting started

Pigeon is built from source for now; prebuilt desktop installers will be published on the
[Releases](https://github.com/KhanAmaan55/pigeon/releases) page.

```bash
git clone https://github.com/KhanAmaan55/pigeon.git
cd pigeon
corepack enable
pnpm install
pnpm --filter @pigeon/web dev        # web app at http://localhost:5173
pnpm --filter @pigeon/desktop dev    # desktop app (needs Rust and the Tauri prerequisites)
```

Then **Open folder** on a folder of Postman exports, or **Create project** to start a new one.

### Run regression checks in CI

```bash
pnpm --filter @pigeon/cli build
node apps/cli/dist/cli.js run path/to/project --env Staging --reporter junit --out report.xml
```

See [docs/cli.md](docs/cli.md) for every option.

## Desktop and web

|                     | Desktop                         | Web                                                                                     |
| ------------------- | ------------------------------- | --------------------------------------------------------------------------------------- |
| Project folders     | Any folder, watched for changes | Chromium: a real folder; other browsers: a browser workspace with zip import and export |
| CORS                | Not applicable                  | Enforced by the browser; optional self-hosted proxy                                     |
| Headers and cookies | All                             | What the browser allows                                                                 |
| Secrets             | OS keychain                     | IndexedDB (not encrypted)                                                               |

The full comparison is in [docs/platform.md](docs/platform.md#4-capability-matrix).

## Documentation

The [documentation](docs/README.md) covers the product, the architecture, the
[project file format](docs/file-format.md), [Postman compatibility](docs/compatibility.md) and
[response comparison](docs/response-comparison.md).

## Development

Requirements: Node.js 22.12 or later (see `.nvmrc`) and pnpm (pinned in `package.json`;
`corepack enable` picks it up). The desktop app also needs the Rust stable toolchain and the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

| Script                                | What it does                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------ |
| `pnpm verify`                         | Lint, typecheck, unit tests and build: run it before every pull request              |
| `pnpm test`                           | Vitest across all packages                                                           |
| `pnpm test:e2e`                       | Builds the web app and runs Playwright in Chromium, Firefox and WebKit               |
| `pnpm format`                         | Formats the code with Prettier                                                       |
| `pnpm --filter @pigeon/desktop build` | Builds unsigned desktop bundles into `apps/desktop/src-tauri/target/release/bundle/` |

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). To report a security issue, see
[SECURITY.md](SECURITY.md).

## License

Pigeon is released under the [MIT License](LICENSE).
