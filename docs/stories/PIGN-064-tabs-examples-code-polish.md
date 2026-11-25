# PIGN-064 — Clearer tabs, Postman-like example view, more code snippets, quieter auth

| Story ID | Phase | Tier | Status | Dependencies |
|---|---|---|---|---|
| PIGN-064 | 9 — Later | Later | Done | PIGN-059, PIGN-027, PIGN-050 |

## Goal
Feedback from daily use: make the open tab obvious, show saved examples like the main screen, offer more code snippet languages with real colours, and stop warning about auth Pigeon can't send.

## Acceptance criteria
- [x] Project tabs read `<parent folder> / <name>` on desktop (`my-api / pigeon`); request tabs are filled chips and the open one is solid accent; tab text 13 px.
- [x] The saved example view shows the original request on top (read-only URL bar, Params / Headers / Body, unmasked) and the response below (status line, Body first, Headers tab), in a resizable split; Edit works as before.
- [x] Explorer rows are 13 px; the `JS` script badge is gone (the Scripts tab's dot remains).
- [x] The environment selector is a noticeable pill: lavender with an active dot when selected, dashed when none.
- [x] The selected response tab's focus ring isn't clipped; response warnings can be dismissed.
- [x] Auth Pigeon can't send (`unsupported`) counts as Inherit from parent when sending, in the Auth tab, its dot, the runner and Copy as cURL, without a warning; inheritance skips such ancestors; the file keeps the original.
- [x] The Code tab offers cURL, HTTPie, wget, PowerShell, C#, Dart, Go, Java, JavaScript, Kotlin, Node.js (axios), PHP, Python, Ruby, Rust and Swift, grouped, shown in a read-only editor with syntax colours from lazily loaded CodeMirror modes (`@codemirror/legacy-modes`).

## Implementation notes
- Tabs: `RequestTabs.tsx`, `ProjectTabs.tsx` (`locationParentName` in `stores/locations.ts`); `tabTriggerClass` draws its focus ring inside the pill.
- Example view: `features/examples/ExampleView.tsx` and new `ExampleRequestPanel.tsx`; tests `ui/test/example-view.test.tsx`.
- Auth: `usableAuth()` in `core/src/model/auth.ts`, used by `prepareRequest`, snippets, the project runner, `inheritedAuth`, the explorer's Copy as cURL, the Auth tab and its indicator.
- Snippets: `formats/src/snippets/{model,shells,languages}.ts`; `SnippetGenerator.group`; highlighting via `CodeEditor` (`SNIPPET_LANGUAGES`, lazy modes, PHP through a C-like config). Initial JS 335 KB gzip of the 500 KB budget; each mode is its own lazy chunk.
