# Pigeon documentation

## 1. What Pigeon is

Pigeon is a lightweight, **local-first** API client, and an alternative to Postman. It covers collections, requests (HTTP/REST and GraphQL), environments, and response examples. It also treats **API regression / schema comparison** as a first-class feature: each response can be compared against a saved example (baseline). Pigeon then reports added or removed fields, type changes, and status/header changes as failures or warnings. Field rules (optional, ignored, nullable, dynamic) decide which it is.

- No sign-in, no cloud account, no Pigeon backend.
- A project is a folder of plain **Postman files** (one `*.postman_collection.json` per collection, plus environment and globals files) that you version with your own Git tooling. A folder exported from Postman opens as it is.
- Postman Collection v2.1 and v2.0, Postman environments and globals; Apidog project (APIs and environments) and Echo API environment import; cURL import and code snippets.
- Two save levels: **Save** (local app state only) and **Save for Commit** (write project files; you review the diff and commit yourself).

Details: [product.md](product.md).

## 2. Architecture overview

```text
apps/desktop (Tauri 2)        apps/web (static SPA)
        │                              │
        └──────────► packages/ui ◄─────┘          React + Zustand; one store per open project
                         │
     packages/core · formats · compare · platform  pure TypeScript, shared by every platform
                         │
      platform-desktop (Rust http, Tauri fs)   platform-web (fetch, File System Access, IndexedDB)
```

- **Shared core** has no DOM, Tauri, or Node imports. It holds the domain model, variable resolution, request preparation, the executor, ProjectSession (drafts, Save, Save for Commit, conflicts), the runner, Postman/project formats, and the comparison engine.
- **Thin adapters** implement one `Platform` interface: filesystem, transport, app state, secrets, dialogs, file exchange, and capabilities.
- The UI branches on **capabilities** (for example `bypassesCors`), never on "is desktop".

Details: [architecture.md](architecture.md). Technical decisions are listed in [architecture.md §11](architecture.md#11-technical-decisions).

## 3. Supported platforms

| Platform | Shell | Transport | Project folders |
|---|---|---|---|
| macOS | Tauri 2 (WKWebView) | Native (Rust reqwest) | Native filesystem + watcher |
| Windows | Tauri 2 (WebView2) | Native | Native filesystem + watcher |
| Linux | Tauri 2 (WebKitGTK) | Native | Native filesystem + watcher |
| Web — Chromium | Static site | Browser `fetch` (CORS applies) | File System Access API folder, or browser workspace |
| Web — Firefox / Safari | Static site | Browser `fetch` (CORS applies) | Browser workspace (IndexedDB) + zip import/export |

Details: [platform.md](platform.md).

## 4. Desktop vs web capability differences

| | Desktop | Web |
|---|---|---|
| CORS | Not applicable | Enforced by the browser; clear error UX; optional self-hosted CORS proxy |
| Any request header (`Host`, `Cookie`, …) | ✅ | Forbidden headers dropped (warned) |
| All response headers / `Set-Cookie` | ✅ | Only CORS-exposed headers |
| Redirect control, TLS verification off, body on GET | ✅ | ❌ |
| Open a real folder | ✅ | Chromium only (permission re-prompt possible) |
| File watching | ✅ | Refresh on focus / manual |
| Git working tree | Save for Commit writes into it | Chromium folder only; otherwise export zip |
| Secrets | OS keychain (app-data file fallback) | IndexedDB (unencrypted; warned) |
| Offline | Full | Needs the app loaded (PWA is future scope) |

Full matrix: [platform.md §4](platform.md#4-capability-matrix) and web limitations: [platform.md §6](platform.md#6-web).

## 5. Reading order

1. [product.md](product.md): goals, non-goals, workflows and scope.
2. [architecture.md](architecture.md): components, repo layout, package boundaries and decisions.
3. [platform.md](platform.md): interfaces, capabilities, per-OS and web specifics.
4. [data-model.md](data-model.md): entities and relationships.
5. [file-format.md](file-format.md): the project folder, determinism, Save vs Save for Commit, conflicts, local state.
6. [compatibility.md](compatibility.md): Postman mapping; Apidog and Echo API.
7. [api-execution.md](api-execution.md): execution pipeline, transports, errors, scripts.
8. [response-comparison.md](response-comparison.md): baselines, schema diff, rules, regression runs.
9. [ui-ux.md](ui-ux.md): screens, workflows, shortcuts, performance budgets.
10. [cli.md](cli.md): the `pigeon` command-line runner for CI.
11. [testing.md](testing.md): test layers, fixtures, CI.
12. [release-checklist.md](release-checklist.md): how a desktop release is cut and checked.

To contribute, start with [CONTRIBUTING.md](../CONTRIBUTING.md).
