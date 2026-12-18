# Pigeon — UI / UX

Implementation: `packages/ui`. Stack: React, Zustand, CodeMirror 6, Tailwind, Radix, cmdk (see [architecture.md §8](architecture.md#8-ui--state-management)).

## 1. Principles

- **Fast**: first paint < 300 ms after shell load; no spinners for local operations; virtualized trees/lists; big bodies in CodeMirror (not DOM trees).
- **Keyboard-first**: every primary action has a shortcut and appears in the command palette.
- **Round and friendly, still dense**: developer-tool density (13 px body at the default Medium text size; Settings → Appearance → Text size goes two steps smaller or larger) with a clear type scale, round shapes, tinted-red containers and Pigeon's brown red as the one accent; clear status colours (pass green, warn amber, fail red, info blue). Light and dark themes (follow OS by default). Details in §8.
- **Honest about state**: unsaved / saved-locally / committed / conflict states always visible; platform limitations shown in context, not hidden.
- **Same UI everywhere**: desktop and web share every screen; capability-gated controls are disabled with an explanatory tooltip rather than removed, unless meaningless on the platform.

## 2. Layout

```text
┌────────────────────────────────────────────────────────────────────────────────┐
│ [Users API ×] [Billing ×] [+]                 Env: [Local ▾]   ⟳   Pending (3) │ ← project tabs / top bar
├───┬──────────────────────┬─────────────────────────────────────────────────────┤
│ ☰ │ COLLECTIONS   [+][⋯] │ [GET List users ●] [POST Create user] [+]            │ ← request tabs
│ ⎇ │ ▾ Users API          │ ┌─────────────────────────────────────────────────┐ │
│ ⚙ │   GET  List users  M │ │ [GET ▾] {{baseUrl}}/users?limit=20      [Send ▸]│ │
│ ▶ │   ▾ Admin            │ │ Params | Auth | Headers(2) | Body | Scripts | ⚙  │ │
│   │     DEL Delete user  │ │ …editor…                                        │ │
│   │ ▸ Billing            │ ├─────────────────────────────────────────────────┤ │
│   │                      │ │ 200 OK · 123 ms · 4.2 KB · ✓ Matches baseline   │ │
│   │ EXAMPLES (List users)│ │ Body | Headers(12) | Compare | Examples | Tests  │ │
│   │   200 OK  ★ baseline │ │ …response…                                      │ │
│   │   404 Not Found      │ └─────────────────────────────────────────────────┘ │
├───┴──────────────────────┴─────────────────────────────────────────────────────┤
│ ● Native transport · Watching files · 3 pending changes · macOS                │ ← status bar
└────────────────────────────────────────────────────────────────────────────────┘
```
Activity bar (left icons): Collections, Environments, History, Pending Changes, Runner, Settings. Response panel can dock bottom or right (toggle, remembered per project).

## 3. Screens and workflows

### 3.1 Welcome / project switching
- Welcome (no project open): **Create project** (no name to type: the user picks a location and Pigeon creates a `pigeon` folder there, or `pigeon-2`, `pigeon-3`, … when that name is taken by a non-empty folder or a file; the project is named `pigeon`), **Open folder** (desktop / Chromium), **New browser workspace** (web), **Import collection/env file** (a Postman collection, environment or globals file, Apidog or Echo API environments, or a cURL command, in a new project: a collection becomes its only collection, anything else gets the starter collection beside it), **Import project zip** (web), recent projects list with location and last opened; web entries needing permission show **Reconnect**.
- Project tabs (top): one per open project, labelled `<parent folder> / <project name>` on desktop (e.g. `my-api / pigeon`, since most projects are a `pigeon` folder; web folders don't reveal their parent), unselected tabs filled `sunken`, the open one `selected`; `Cmd/Ctrl+Alt+←/→` to switch; closing a project with unsaved edits prompts. Each tab is a fully isolated project store.
- The project's name is its folder's name (there is no `pigeon.json` to hold another one); rename a collection to rename its file.
- Project menu (`⋯` on the project tab): Reveal in Finder/Explorer (desktop), Refresh from disk, Export project zip (web workspace), Close.

### 3.2 Collection explorer
- Virtualized tree: collections → folders → requests; method badge (colour per method), name, state badge (`M`, `A`, `D`, `!` conflict, ⚠ broken file).
- Desktop in a Git checkout (read-only): a small square dot marks entities whose file differs from Git `HEAD` — yellow changed (not staged), blue staged, green new/untracked, red conflict; a request includes its example files. It is separate from the draft letters (`M` = saved locally, not in the files yet). The status bar shows the branch and "N changed"; click to refresh. Hidden on web, outside a repository and without `git`.
- Actions (context menu + keyboard): New request (`Cmd/Ctrl+N`), New folder, Rename (`F2`/`Enter`), Duplicate (`Cmd/Ctrl+D`), Delete (`Del`/`Cmd+Backspace`, confirm), Move (drag & drop, with drop indicators), Copy as cURL (requests; `{{variables}}` kept, literal credentials masked), Run folder, Export collection.
- Filter box (`Cmd/Ctrl+F` in explorer): fuzzy filter on name + URL.
- Single click = preview tab (italic, replaced by next preview); double click or edit = pinned tab.

### 3.3 Request editor
- URL bar: method dropdown (common methods + custom text), URL input with `{{var}}` highlighting (resolved = green, unresolved = red, secret = masked chip), hover tooltip shows value and scope; `Send` (`Cmd/Ctrl+Enter`), `Cancel` while in flight.
- Tabs: **Params** (query table synced bidirectionally with URL; path variables table when `:name` present), **Auth** (type selector incl. Inherit; shows the effective inherited auth source), **Headers** (key/value table with enable toggles, bulk edit mode, auto-generated headers shown read-only and greyed, forbidden-header warning on web), **Body** (mode selector; CodeMirror for raw with language; tables for urlencoded/form-data with file pickers; GraphQL: query + variables editors side by side; **Fetch schema** / **Clear**, schema status, an optional committed **Schema file**, a **Docs** side panel (root types, type details, search), autocomplete, validation diagnostics and hover docs in the query, and variable type checks under the variables), **Scripts** (pre-request and test editors; they run in a sandbox with a `pm.*` subset), **Settings** (timeout, follow redirects, max redirects, TLS verification — disabled with tooltip where unsupported), **Code** (the request as a shell command — cURL (default), HTTPie, wget, PowerShell — or code in C#, Dart, Go, Java, JavaScript fetch, Kotlin, Node.js axios, PHP, Python, Ruby, Rust or Swift, grouped in the language picker and shown in a read-only CodeMirror editor with syntax colours from the theme tokens (each highlighter loads on first use); "Resolve variables" and "Show secrets" toggles — secret values and auth credentials are `••••••` until shown; auth computed at send time (Digest, AWS SigV4, OAuth 2.0) is noted, not included; Copy button).
- Pasting a cURL command into the URL bar replaces the request's method, URL, headers, body and settings (and auth when it has `-u`/`--oauth2-bearer`); ignored options are listed in a toast.
- Key/value tables (`ui/components/KeyValueTable`): enable checkbox, key, value, description column (toggle), delete; `Tab` navigation; a trailing empty row that becomes a real row when typed in; drag the grip (or `Alt+↑/↓` on it) to reorder; **Bulk edit** as text, one `key: value` (headers) or `key=value` (params) line per row, `//` prefix = disabled, either separator accepted; pasting several lines into a cell inserts them as rows; drag the edge between two column headers (or `←/→` on it) to move width between them — the last column takes what's left, no column goes under 80px, widths are remembered per table, and double-clicking an edge resets them. Path variable tables have fixed keys (from the URL): only values and descriptions are editable.
- Tab badges count enabled params and headers. Auto-generated headers (`autoHeaders()` in core: `User-Agent` where the transport can set it, `Accept`, `Content-Type` from the body) are listed read-only and greyed under the headers table and disappear when the user sets the same name.

### 3.4 Environment editor
- Environment selector in the top bar (`Cmd/Ctrl+E` opens quick switcher), "No environment" option. It is a noticeable pill: with an environment, tinted red with an accent border, a layers icon and a green "active" dot; without one, a dashed outline.
- Environments view: list of environments + Globals + (per collection) Collection variables. Rename an environment from its context menu or the pencil next to its name in the editor (or double-click the name): Enter or leaving the field saves the rename, Escape cancels; an environment with other unsaved edits keeps the rename with them until Save.
- Variable table columns: Enabled, Key, **Shared value** (committed), **Current value** (local only), Type (default/secret), Description. Clear column header tooltips explain which goes to Git.
- Secret rows mask values with reveal-on-hold; "Reset current values" and "Persist current as shared" actions (the latter warns for secrets).

### 3.5 Response viewer
- Summary line: status (coloured), time, size, transport badge (Native/Browser), comparison badge (✓ Pass / ⚠ Warn / ✗ Fail / — No baseline).
- **Body**: Pretty (formatted JSON/XML/HTML with folding, search `Cmd/Ctrl+F`), Raw, Preview (HTML in sandboxed iframe with scripts disabled; images). Large bodies (> 2 MB) open in Raw with "Format anyway" button. Copy, Save to file, Save as example.
  - The first view follows the content type: images → Preview; JSON, XML, HTML, JavaScript → Pretty (≤ 2 MB); everything else → Raw. Text types have no Pretty view; binary bodies that aren't images show size, type, a hex dump of the first 256 bytes and Save.
  - Pretty re-indents JSON token by token (values such as `9007199254740993` stay as received; validation is skipped when `NormalizedResponse.json` exists) and puts XML/HTML one element per line (HTML `script`/`style`/`pre`/`textarea` kept verbatim). Bodies over 256 KB are formatted in a Web Worker. Pretty and Raw are read-only CodeMirror editors (search everywhere, folding in Pretty).
  - Over 20 MB only the first 2 MB are shown, with "Show all" where the app can hold the rest (native transport) and "Save to file"; Pretty needs the whole body.
  - HTML preview: `<iframe sandbox="" srcdoc>`: no scripts, forms, popups or same-origin access, and the app's CSP applies too (remote images and styles don't load). Images: an `<img>` of a blob URL of the exact bytes.
  - Save suggests the `Content-Disposition` file name (`filename*` first), else the URL's last segment, plus an extension from the media type; the exact received (decoded) bytes are saved.
- **Size** tooltip: exact decoded byte count; on web, that the browser decoded it and the wire size is not visible.
- **Dock**: the response sits below the request or on its right (`Cmd/Ctrl+Alt+L` or the panel button); in memory until layout persistence lands.
- **Headers**: table; web notice when headers are restricted.
- **Compare**: see 3.7.
- **Examples**: list for this request; open, set baseline, delete.
- **Timeline** (desktop): resolved request (method, URL, headers — secrets masked), redirect hops, timings.
- Errors: dedicated error card with `kind`, message, and hint (e.g. CORS explainer with links to docs section, "Open in desktop app" suggestion).

### 3.6 Saved examples
- Examples appear nested under their request in the explorer (collapsible) and in the response **Examples** tab.
- Example view (laid out like the request screen, Postman-style): a header with the name, "of <request>", the file path (small, muted, full path on hover) and the actions (JSON Schema, Edit, Duplicate, Delete). Below, a resizable vertical split: the **original request** on top (~38 %) — a read-only URL bar (method in its colour + URL as stored) and Params / Headers / Body pill tabs with counts (key/value rows, disabled rows struck through; the body in a read-only CodeMirror, JSON re-indented) — and the **response** below: a status line (status chip coloured by class, time when saved, size) and Body (default; read-only CodeMirror, JSON re-indented) / Headers (count) tabs. Values are shown exactly as stored, never masked. Without an `originalRequest` the response fills the view under a one-line note. Read-only by default; **Edit** makes the name, status code/text, response headers (key/value table) and body (raw text) editable in place.
- `★` marks the current baseline (auto or pinned). "Set as baseline" / "Use auto baseline".
- JSON examples: **Copy JSON Schema** / **Export JSON Schema** (`<request>-<example>.schema.json`, draft 2020-12, rules applied, response-comparison.md §4.7).

### 3.7 Comparison / diff view
- Header: outcome, counts per severity, baseline name (switchable), config summary (mode, additional fields policy) with "Edit rules"; **Copy / Export JSON Schema** of the baseline (JSON baselines).
- **Findings list** (default): grouped by section (Status, Headers, Body), sorted by severity; each row: icon, path (`schemaPath` with count), message, baseline → actual types/values; row actions: **Mark optional**, **Allow null**, **Ignore**, **Mark dynamic**, **Show in body**.
- **Side-by-side view**: baseline JSON vs actual JSON with gutter markers (+ added, − removed, ~ type changed) and synchronized scrolling; clicking a finding scrolls both sides.
- Footer actions: **Accept as new baseline**, **Save as new example**, filter (show ignored).
- **Rules panel**: table of rules (path, flags, note) from request + inherited project defaults (read-only here, edit in project settings); add/remove/edit; path validation inline.

### 3.8 Save vs Save for Commit
- `Cmd/Ctrl+S` Save (local); `Cmd/Ctrl+Shift+S` Save for Commit (current entity); toolbar split button `[Save ▾]` → Save / Save for Commit / Save all / Save all for commit.
- **Pending Changes** panel: list of drafts (grouped: Collections, Environments, Examples & rules) with A/M/D/R badges; select items → shows the **file plan** (paths to write/delete/rename) and a per-file unified diff (CodeMirror merge view) → **Save selected for commit**; **Discard** per item. A saved edit whose item is no longer in the files (its file was renamed, rewritten with new ids or removed outside Pigeon) is listed under its saved name, marked "not in files", and can only be discarded. Empty state: "Everything is written to files. Use Git to commit."
- After Save for Commit, toast: "Wrote 3 files" with "Reveal" (desktop) and "Copy paths".
- Conflict banner in editor: "This request changed on disk" → Keep mine / Take theirs / Compare.

### 3.9 Import / export
- A cURL command pasted outside a text field (or a `.txt`/`.sh`/`.curl` file holding one) opens the same preview as a single request, created in the selected collection or folder (the first collection, or a new "Imported" one, otherwise) with an editable name.
- Import (`Cmd/Ctrl+O` or drag & drop anywhere): detects format → preview dialog: detected format + version, target (new collection / merge into existing — MVP: new only), counts (folders, requests, examples, environments), warnings (unsupported auth, scripts not executed, absolute file paths), id regenerations; options (use imported values as current values for envs); buttons **Import & write files** (default) / **Import as local drafts**.
- Export: from collection/environment context menu → options (include examples, include Pigeon metadata) → save dialog / download.
- Web browser-workspace: **Export project (.zip)** and **Import project (.zip)** in project menu and welcome screen.

### 3.9.1 History
- Activity bar **History**: this project's sends, newest first, grouped by day (Today, Yesterday, dates); filter by URL/name text, method and status class (2xx…5xx, no response); each row shows method, URL, status, time and request name.
- Clicking an entry opens it read-only: the request as sent (secrets `••••••`), the response (status, headers, body up to 256 KB) and warnings; **Open as new request** (into the selected collection or folder) and **Restore into request** (replaces the original request's definition, unsaved) use the definition saved with the entry, `{{variables}}` kept; masked literal secrets are flagged for re-entry.
- **Record sends** (preference, on by default) and **Clear history** (with confirmation). History stays on this machine, never in the project folder.

### 3.10 Runner
- Run dialog: scope, environment, stop on first failure, only requests with baselines.
- Live list with per-request status, time, outcome; click opens the comparison.
- Summary with totals; **Accept selected as baselines**; export report JSON.
- Opened from the explorer menu (**Run collection… / Run folder…**) or the Runner view (**New run…**); results show in a **Runner** tab. The Runner view lists recent runs (last 20); a past run opens read-only (no results kept, so no accept).

### 3.11 Settings

One category at a time, picked from tabs under the search box (Settings reopens on the last one; the **Keyboard shortcuts** command opens its tab). Each category says who it applies to: **Appearance** (text size Very small / Small / Medium / Large / Very large, five "A"s from small to large with the chosen size named beside them, Medium the default; theme System / Light / Dark), **Requests** (default timeout) and **Responses & examples** (compare with the baseline after each send; headers left out of saved examples, folded to a count and the first names until **Edit list**) apply to all projects on this machine; **This project** (run pre-request scripts; where secret values are kept and Forget all; the CORS proxy on web) applies only to the open project, on this machine; **Keyboard shortcuts** is read only. **About** shows Pigeon's icon, version and what it is, with **Copy version info** ("Pigeon 1.0.1 · Desktop · macOS", for bug reports); **Updates** (desktop builds with the update key: a **Check automatically** switch, on by default, for a check at most once a day, **Check for updates**, and the result; elsewhere, why this build can't update itself; when a newer release is found the status bar shows **Update to x.y.z**, which opens a dialog with the release notes, **Later** and **Restart to update**: download progress, then Pigeon reopens on the new version); links to the source code, issues, release notes and the Apache 2.0 license (the desktop opens them in the default browser); credits (the repository's contributors, most commits first, from `contributors.json`, which `pnpm credits:sync` refreshes from GitHub before each release, with a link to all contributors on GitHub; the license holder; and a note that Pigeon is not affiliated with Postman); and details for bug reports (platform, OS, where secrets live, and a folded list of capabilities). Each setting is a row with a plain name, a sentence on what it does and its control (switches for on/off, pill choices for a few options). The search box filters settings in every category by name, description and keywords, and shortcuts by command, showing each match under its category.

## 4. Keyboard shortcuts (defaults)

| Action | macOS | Windows / Linux |
|---|---|---|
| Send / Cancel | `Cmd+Enter` | `Ctrl+Enter` |
| Save | `Cmd+S` | `Ctrl+S` |
| Save for Commit | `Cmd+Shift+S` | `Ctrl+Shift+S` |
| Command palette | `Cmd+K` / `Cmd+Shift+P` | `Ctrl+K` / `Ctrl+Shift+P` |
| Quick open request | `Cmd+P` | `Ctrl+P` |
| New request | `Cmd+N` | `Ctrl+N` |
| Close tab | `Cmd+W` | `Ctrl+W` |
| Next/prev tab | `Ctrl+Tab` / `Ctrl+Shift+Tab` | same |
| Switch environment | `Cmd+E` | `Ctrl+E` |
| Focus URL | `Cmd+L` | `Ctrl+L` |
| Import | `Cmd+O` | `Ctrl+O` |
| Toggle response layout | `Cmd+Alt+L` | `Ctrl+Alt+L` |
| Next/prev project | `Cmd+Alt+→` / `Cmd+Alt+←` | `Ctrl+Alt+→` / `Ctrl+Alt+←` |

On web, shortcuts the browser reserves (`Cmd/Ctrl+W`, `Cmd/Ctrl+N`, `Ctrl+Tab`) cannot be overridden; the palette and alternative bindings cover them: `Alt+W` (close tab), `Alt+N` (new request), `Alt+]` / `Alt+[` (next/previous tab). The alternatives work on desktop too.

The registry (`ui/src/features/command-palette/commands.ts`) lists every command with its title, category and bindings; components provide handlers (`useCommand`) and one key dispatcher (`CommandsProvider`) runs them. The **command palette** lists every command available right now (fuzzy search); **Quick open** searches the active project's requests, examples and environments. Settings → **Keyboard** shows the bindings for the current platform (read-only). Desktop menu items run the same commands.

## 5. States and feedback

- Loading project: skeleton tree; files load incrementally.
- Broken file: explorer item with ⚠, click shows parse error with file path and "Reveal file" (desktop).
- Newer-format project: read-only banner.
- Web capability notices: status bar item "Browser mode — CORS applies (learn more)".
- Toasts for background results only; errors that need action are inline.

## 6. Accessibility

- All interactive elements reachable by keyboard; visible focus rings; Radix primitives for menus/dialogs (ARIA).
- Colour is never the only signal (icons + text for pass/warn/fail and method badges).
- Respect `prefers-reduced-motion` and OS font scaling (UI font size preference 12–16 px).

## 7. Performance budgets (tested)

| Metric | Budget |
|---|---|
| Desktop cold start to interactive | < 1.5 s |
| Open project with 5,000 requests | < 2 s to tree interactive |
| Explorer scroll | 60 fps |
| Keystroke to render in editors | < 16 ms |
| Render 5 MB JSON response (raw) | < 1 s; pretty < 2 s |
| Tab switch | < 50 ms |

Checked by `pnpm test:perf` (testing.md §2) with 20 % tolerance. The budgets are for the development MacBook: a slower machine (a shared CI runner) is timed on a fixed workload first (`e2e/perf/calibrate.ts`: reading 2,000 small files through a folder handle and parsing JSON, no Pigeon code), and the browser budgets are scaled by how much slower it is, from ×1 up to ×3. On 2026-11-24 the development MacBook measured ×1.00–1.04 and opened the 5,000-request project in 1.35–1.4 s. Earlier, measured on the development MacBook (Apple silicon, heavily loaded machine), 2026-11-23: open 5,000-request project 2.2 s in Chromium through a project folder (0.5 s for the read itself in Node), explorer scroll no task over 50 ms, tab switch 16 ms (median), keystroke handling 6 ms (slowest), 5 MB response raw 0.9 s / pretty 0.1 s, desktop cold start 0.56–0.64 s on repeat launches (the first launches after a fresh build took 3–40 s while macOS scanned the new binary). Quick open filters 5,000 requests in well under 100 ms.

## 8. Visual language

The look lives in two places: the tokens in `packages/ui/src/styles/index.css` and the shared components in `packages/ui/src/components/ui/`. Features compose these; they don't define colours, radii or control styles of their own. The personality is round and friendly, inspired by Google's product design (not copying it): pill shapes, tonal lavender containers, a navigation rail, round letterforms.

- **Brand**: the Pigeon icon (`packages/ui/src/assets/pigeon-icon.png`, desktop icons in `apps/desktop/src-tauri/icons`, web favicons in `apps/web/public`) — an onyx disc with a dust-grey pigeon and a brown-red cap. The palette comes from it: onyx `#0a100d`, ash grey `#b9baa3`, dust grey `#d6d5c9`, brown red `#a22c29` (the accent) and chestnut `#902923` (accent hover). Dark mode uses onyx chrome with dust-grey text; light mode warm dust-grey chrome around an off-white work panel. The desktop app icon is the logo on an onyx rounded square (`apps/desktop/app-icon.png`, the source of the generated icons). The top bar shows a 32 px badge cropped close around the bird (so it doesn't vanish into the dark chrome) and the wordmark "Pigeon" (18 px bold, fully round letters).
- **Surfaces**: warm, slightly green-tinted neutrals from onyx and dust grey. The app chrome (top bar, navigation rail, sidebar, status bar) is one `surface`; the work area is a 20 px rounded `bg` panel with a hairline border. Menus, popovers, toasts and dialogs are `surface-raised` with a soft shadow; inputs sit on `sunken`; `selected` (a tinted brown red, with `fg` text) marks the active view, tab, tree row and tonal buttons.
- **Shape**: buttons, chips, tabs, tree rows, the URL bar and the filter field are fully round (pills); fields 10 px, cards and menus 14 px, the work panel 20 px, dialogs 28 px.
- **Request tabs**: every open tab is a filled chip (`sunken` with a border); the active one is solid accent with white text and method label, so it is obvious which request is shown. Response and editor section tabs stay soft pills.
- **Explorer**: `text-base` rows (32 px tall), `text-xs` method labels; no script badge (the request's Scripts tab shows a dot).
- **Navigation rail**: each view an icon in a 56×32 pill (filled with `selected` when active) with a short label below (Collections, Envs, History, Changes, Runner, Settings).
- **Type**: Google Sans Flex (OFL, bundled from `@fontsource-variable/google-sans-flex`, so it works offline) with its roundness axis: body text slightly round (`ROND` 30), titles and the wordmark fully round (`font-round`). Scale (`text-2xs` … `text-3xl`): 10 / 11 / 12 / 13 (body) / 15 / 18 / 22 / 28 px at the default Medium text size; Very small 9 / 9.5 / 10.5 / 11 / 13 / 16 / 20 / 26, Small 9.5 / 10 / 11 / 12 / 14 / 17 / 21 / 27, Large 11 / 12 / 13 / 14 / 16 / 19 / 23 / 29 and Very large 12 / 13 / 14 / 15 / 17 / 20 / 24 / 30 (`html[data-text-size]` in `styles/index.css`, code editors included). Use the scale, never fixed pixel sizes, so text follows the setting, and let text wrap rather than overflow: buttons have a minimum height, not a fixed one, and wrap a label wider than the space they have; rows of buttons wrap (`flex-wrap`); single-line names truncate. Every size must fit in the narrowest sidebar (180 px). Sidebar titles `text-xl` semibold, dialog titles `text-xl` semibold, empty-state titles `text-lg` semibold, section labels `text-sm` semibold, body `text-base`, captions `text-xs`–`text-sm` muted. JetBrains Mono for URLs and code.
- **Colour**: one accent; `accent-text` is the accent for text (lighter in dark mode). Method and status colours are used for small text and tinted chips. Every text colour meets WCAG AA (4.5:1) on every surface in both themes, and white meets it on the accent (also hovered) — `packages/ui/test/contrast.test.ts` checks it; the axe E2E fails on any contrast violation in light and dark.
- **Focus**: fields show an accent border plus a 3 px soft ring; other controls a 2 px outline in the focus colour.
- **Motion**: overlays fade in and menus/dialogs pop in (120–140 ms); off with `prefers-reduced-motion`.

Shared components: `Button` (primary, tonal, secondary, ghost, danger, link; xs/sm/md), `Input`, `Textarea`, `Select` (native), `Checkbox`, `Dialog` + `DialogContent` (widths sm–2xl) / `DialogTitle` / `DialogDescription` / `DialogFooter`, `menu` classes for Radix dropdown and context menus, `TabsList` / `TabsTrigger` (and `tabTriggerClass`), `Badge` (tones), `Kbd`, `Callout` (tones), `SectionLabel`, `EmptyState`, `IconButton`, `Tooltip`, `Toast`; `cx` merges conflicting utilities so `className` can override a component's defaults.
