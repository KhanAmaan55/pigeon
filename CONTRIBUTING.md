# Contributing to Pigeon

Thanks for your interest in Pigeon! Bug reports, ideas, documentation fixes and code are all
welcome. By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to help

- **Report a bug**: open an [issue](https://github.com/KhanAmaan55/pigeon/issues/new/choose) with
  the steps to reproduce it, what you expected and what happened, and your platform (desktop
  OS, or browser for the web app). A small Postman collection that shows the problem helps a lot;
  remove any secrets from it first.
- **Suggest a feature**: open an issue describing the problem you want solved before writing
  code, so we can agree on the approach.
- **Security issues**: please don't open a public issue; see [SECURITY.md](SECURITY.md).

## Development setup

Requirements:

- Node.js 22.12 or later (see [`.nvmrc`](.nvmrc)).
- pnpm, at the version pinned in [`package.json`](package.json): run `corepack enable` once and
  it is picked up automatically.
- For the desktop app only: the Rust stable toolchain and the
  [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS.

```bash
git clone https://github.com/KhanAmaan55/pigeon.git
cd pigeon
pnpm install
pnpm --filter @pigeon/web dev        # web app at http://localhost:5173
pnpm --filter @pigeon/desktop dev    # desktop app
```

End-to-end tests need Playwright's browsers once:
`pnpm exec playwright install chromium firefox webkit`.

## Before you open a pull request

1. Create a branch from `main`.
2. Keep the change focused: one fix or feature per pull request.
3. Add or update tests with the code. Logic gets unit tests; user-visible workflows get an
   end-to-end test (see [docs/testing.md](docs/testing.md)).
4. Update the docs in [`docs/`](docs) when behaviour or the file format changes.
5. Run the checks; CI runs the same ones on macOS, Windows and Linux:

   ```bash
   pnpm verify      # lint, typecheck, unit tests and build
   pnpm test:e2e    # Playwright, when you touched the UI
   ```

   For changes under `apps/desktop/src-tauri`, also run `cargo fmt --check` and `cargo test`
   there.

6. Write commit messages in the [Conventional Commits](https://www.conventionalcommits.org/)
   style (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`), and describe in the pull
   request what changed and why.

## Project layout

| Path                                                         | What it is                                                                   |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `packages/core`                                              | Domain model, variables, request execution, project sessions, runner         |
| `packages/formats`                                           | Postman, Apidog, Echo API and cURL formats; the project folder reader/writer |
| `packages/compare`                                           | Response comparison (schema diff, rules)                                     |
| `packages/platform`                                          | The `Platform` interface every adapter implements, plus conformance suites   |
| `packages/platform-web`, `platform-desktop`, `platform-node` | Adapters for the browser, Tauri and Node                                     |
| `packages/ui`                                                | The React UI shared by the web and desktop apps                              |
| `apps/web`, `apps/desktop`, `apps/cli`                       | The web app, the Tauri desktop app and the CLI                               |
| `packages/fixtures`, `packages/test-server`                  | Test fixtures and the local HTTP server tests run against                    |

Package boundaries are enforced by ESLint; [docs/architecture.md](docs/architecture.md)
explains them. The core packages must stay free of DOM, Tauri and Node imports so they run on
every platform.

## Releases

Maintainers cut releases as described in [docs/release-checklist.md](docs/release-checklist.md).
Notable changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

By contributing, you agree that your contributions are licensed under the
[Apache License 2.0](LICENSE).
