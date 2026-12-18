# Pigeon — File Format & Git Model

Project files are the **source of truth for shared API definitions**. A project folder is a set of plain Postman exports: Postman imports every file as it is, and Pigeon opens any folder of Postman exports as a project. Implementation: `packages/formats/src/project/` (`layout.ts`, `reader.ts`, `writer.ts`) and `packages/formats/src/postman/`.

## 1. Directory structure

```text
my-api/                                   # the folder the user opens or creates (the project)
  users-api.postman_collection.json       # one file per collection: folders, requests, examples
  billing.postman_collection.json
  local.postman_environment.json          # one file per environment
  staging.postman_environment.json
  globals.postman_globals.json            # project globals (optional, at most one)
```

**Create project** makes a `pigeon` folder (or `pigeon-2`, … when taken) holding a single file, `pigeon.postman_collection.json`: one empty collection named `pigeon`. Environments and globals files appear next to it when they are first saved. Opening a folder that has no Postman files offers to start a project there, which writes one `<name>.postman_collection.json` and nothing else.

**Opening a Postman folder**: a folder of files exported from Postman (`<name>.postman_collection.json`, `<name>.postman_environment.json`, `workspace.postman_globals.json`) opens directly as a project. Collection v2.1 and v2.0 files are read; v2.0 is converted and written back as v2.1 on the first Save for Commit.

### 1.1 Managed paths

Pigeon reads and writes only files at the **top level** of the project folder ending in:
- `.postman_collection.json`
- `.postman_environment.json`
- `.postman_globals.json` (the first one, by file name; others are reported and ignored)

Postman files saved under **other names** (`TravelVIP.original.postman.json`, `Api Staging Env.postman.json`) are found by content: any other top-level, non-hidden `.json` file is read and counts when it carries Postman's own markers, a `getpostman.com` collection schema in `info.schema`, or `"_postman_variable_scope": "environment"` / `"globals"`. Such a file keeps its name: edits and renames are written back to it (its file key is the whole file name, §1.2). Top-level JSON files without those markers (`package.json`, …) are only read (and hashed, to notice changes), never modified or deleted, and never reported as problems.

**Exports of other API tools** (Apidog environment and project exports, Echo API project exports) at the top level are recognised by content too, but Pigeon can't keep them in their own format. Opening the folder offers what can be imported from them in the import preview (an Apidog project's APIs as collections; environments and globals), which writes them as Postman collection, environment and globals files next to them; the exports themselves are never modified. Each version of a file is offered once (its content hash is remembered per project in local state), and collections and environments the project already has, by name, are not offered again. A folder holding only such exports gets the "start a project here?" prompt first, which names them.

Anything else (subfolders, hidden files, READMEs, `.gitignore`) is ignored, never modified, never deleted.

### 1.2 Identity

A project is its folder: it has no manifest. Its **name** is the folder's name, and its **id** (which keys local state, drafts and secrets, §6) is derived from the folder's location (`projectIdentity`: a UUID-shaped SHA-256 of the absolute path, the browser folder handle or the browser workspace). Moving the folder therefore starts it with fresh local state; the files are unaffected.

Collections are listed by **file name**. A collection's file key is its file name without `.postman_collection.json`; a collection created or renamed in Pigeon gets the slug of its name (§4), so renaming it renames its file. The same holds for environments. For a Postman file found by content (§1.1) the file key is the whole file name (it ends in `.json`, which a slug never does), and renaming the collection or environment keeps the file name.

### 1.3 Source-of-truth summary

| Data | Source of truth | File |
|---|---|---|
| Collection metadata, auth, scripts, variables, folders, requests (in order) | project file | `<collection>.postman_collection.json` |
| Examples (baselines) | project file | the request's `response[]` in its collection file |
| Comparison config & field rules of a request | project file | the request item's `_pigeon.compare` |
| Environment shared values | project file | `<environment>.postman_environment.json` |
| Globals shared values | project file | `<globals>.postman_globals.json` |
| Drafts, current values, secrets, tabs, selected env, last responses, run reports, schema snapshots | local state | app data (see §6) |

Project-wide comparison defaults have no file: built-in defaults apply, and each request can override them in `_pigeon.compare`.

## 2. File contents

All files use Postman's own shapes and field names, written the way Postman exports them: JSON indented with tabs, keys in Postman's order, a final newline. Pigeon-only data inside a Postman object goes under a single `_pigeon` key (mirroring Postman's own `_postman_*` keys), which Postman ignores. **Export to Postman** writes the same collection without `_pigeon`.

### 2.1 `<collection>.postman_collection.json`

A Postman Collection v2.1, produced by `exportCollection(collection, { projectFile: true })`:

```json
{
	"info": {
		"_postman_id": "0b4d…",
		"name": "Users API",
		"schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
	},
	"item": [
		{
			"id": "c9d2…",
			"name": "List users",
			"request": {
				"method": "GET",
				"header": [{ "key": "Accept", "value": "application/json" }],
				"url": {
					"raw": "{{baseUrl}}/users?limit=20",
					"host": ["{{baseUrl}}"],
					"path": ["users"],
					"query": [{ "key": "limit", "value": "20" }]
				}
			},
			"response": [
				{
					"id": "7aa0…",
					"name": "200 OK",
					"originalRequest": { "method": "GET", "header": [], "url": { "raw": "{{baseUrl}}/users?limit=20" } },
					"status": "OK",
					"code": 200,
					"_postman_previewlanguage": "json",
					"header": [{ "key": "Content-Type", "value": "application/json; charset=utf-8" }],
					"cookie": [],
					"body": "[\n  {\n    \"id\": 1\n  }\n]"
				}
			],
			"_pigeon": {
				"compare": {
					"body": { "additionalFields": "fail" },
					"rules": [{ "path": "$.meta.generatedAt", "ignore": true }]
				}
			}
		},
		{ "id": "a1f0…", "name": "Admin", "item": [] }
	],
	"auth": { "type": "bearer", "bearer": [{ "key": "token", "value": "{{token}}", "type": "string" }] },
	"variable": [{ "key": "baseUrl", "value": "http://localhost:3000" }]
}
```

- **Order** is the order of `item[]`; there is no separate order list.
- **URLs**: `raw` is the source of truth; Postman's derived parts (`protocol`, `host`, `path`, `port`) are regenerated from it on every write.
- **Ids**: every item and example is written with an `id`. Items, examples or a collection without one (hand-written files, some exports) get a stable id derived from the file name and the item's place (`stableId`), so drafts keep pointing at them across reloads until the first Save for Commit writes it. Duplicate ids are replaced the same way.
- **Pigeon-only request keys** in the item's `_pigeon`: `timeoutMs`, `includeCredentials`, `operationName` (GraphQL), `graphql.schemaFile` (a project-relative SDL or introspection JSON file), and `compare` (§2.3).
- **Examples** (Postman `response[]`): text bodies inline in `body`. A binary body (an image saved from a response) is kept byte for byte as base64 in the example's `_pigeon.bodyBase64`, with no `body`. Volatile response headers (`Date`, `Age`, `X-Request-Id`, `Set-Cookie`, `ETag`, `Last-Modified`, `CF-Ray`, `X-Amzn-Trace-Id`, …) are **dropped by default** when saving an example from a live response (configurable in preferences); imported examples keep all headers. `responseTime` is not written for saved responses.
- Unknown keys anywhere are kept and written back where they were read.

### 2.2 `<environment>.postman_environment.json`
```json
{
	"id": "e3b1…",
	"name": "Local",
	"values": [
		{ "key": "baseUrl", "value": "http://localhost:3000", "type": "default", "enabled": true },
		{ "key": "token", "value": "", "type": "secret", "enabled": true }
	],
	"_postman_variable_scope": "environment"
}
```
Volatile Postman keys `_postman_exported_at` and `_postman_exported_using` are not written, to project files or exports. Globals use the same shape with `"_postman_variable_scope": "globals"`; Pigeon creates `globals.postman_globals.json` and keeps the name of a globals file it found.

### 2.3 Comparison config (`_pigeon.compare`)
```json
"_pigeon": {
	"compare": {
		"baseline": { "mode": "auto" },
		"body": { "additionalFields": "fail" },
		"rules": [
			{ "path": "$.data[*].avatarUrl", "optional": true, "nullable": true },
			{ "path": "$.meta.generatedAt", "ignore": true }
		]
	}
}
```
Only keys that override the defaults are written; no config, no key. `rules` sorted by `path`, then by JSON of the rule.

## 3. Deterministic serialization

1. UTF-8, no BOM, `\n` line endings, final newline; tab indentation (`JSON.stringify(value, null, '\t')`), like Postman's exports.
2. Key order is fixed by the writer (Postman's order for Postman keys; unknown keys where they were read; `_pigeon` last).
3. **Omit defaults**: optional keys with `undefined`, empty string, empty array, or default booleans (`disabled: false`) are omitted — except where Postman requires them (`values` in environments, `header` and `cookie` in examples). Normalization on read turns absent into default, so read→write is stable.
4. **No volatile data**: no timestamps, no export metadata, no response times for saved responses, no machine paths (form-data/binary file paths are stored project-relative when inside the project; absolute paths are kept but flagged with a warning).
5. Scripts are stored as Postman `exec: string[]` (one line per element) → line-level diffs.
6. Array order is semantic and preserved.

**Invariant (tested):** `serialize(read(files)) === files` for any files Pigeon wrote, and Save for Commit with no drafts is a no-op. The first Save for Commit of a file exported by Postman may reformat it once (derived URL parts, ids, key order).

**Line endings:** files are compared by `contentHash` (`formats/src/hash.ts`): SHA-256 with CRLF → LF. A CRLF checkout (Git `core.autocrlf`, a Windows editor) therefore equals Pigeon's LF output: it loads, raises no external-change or conflict, and is only rewritten (as LF) when one of its entities really changes.

## 4. Naming rules

`fileKey` (slug) is derived from the entity name when created or renamed:
1. Unicode NFKD, strip combining marks, lowercase.
2. Replace any run of chars outside `[a-z0-9]` with `-`; trim `-`; truncate to 48 chars (at a `-` boundary when possible).
3. Empty result → `<kind>-<first 8 chars of id>` (e.g. `request-c9d2a1b0`) — covers non-Latin names.
4. Windows reserved names (`con`, `prn`, `aux`, `nul`, `com1`–`com9`, `lpt1`–`lpt9`) get a `-1` suffix.
5. Uniqueness: among collection files and among environment files, append `-2`, `-3`, … Folders, requests and examples get file keys too (the model and the UI use them), unique among siblings, but they are not stored anywhere: they come from the names on every read.
6. Renaming a collection or environment re-slugs it, which renames its file (Git sees a rename).

Because slugs are lowercase ASCII, case-insensitive filesystems (macOS, Windows) cannot produce collisions Git would see differently.

## 5. Save vs Save for Commit

| | Save (`Cmd/Ctrl+S`) | Save for Commit (`Cmd/Ctrl+Shift+S`) |
|---|---|---|
| Writes to | Local app state (drafts) | Project files |
| Scope | Current tab (or "Save all") | Current entity, a selection in Pending Changes, or all |
| Modifies Git working tree | No | Yes |
| Survives restart | Yes | Yes |
| Visible to teammates | No | After the user commits & pushes |

Rules:
- Every edit starts **unsaved** in memory. Save turns it into a **draft** in local state. Save for Commit on an unsaved edit performs Save first.
- Variable **current values** and secrets are written to local state immediately; they never become drafts and never reach files.
- Structural edits (create, rename, move, delete, reorder) are drafts too, so the whole project can be reorganized and reviewed before files change.
- Import creates drafts; the import dialog defaults to "Write files now" (= Save for Commit of the imported entities).
- Discarding a draft restores the file version.

### 5.1 Commit planning

A collection and everything in it share one file, so committing one request rewrites its collection's file with **only the selected drafts** applied; other drafts in the same file stay drafts.

```text
1. model   = base model + selected drafts           (all drafts for "Save all for commit")
2. desired = project.serialize(model)                → Map<path, bytes>   (managed files only)
3. actual  = scan managed files on disk              → Map<path, contentHash>
4. plan    = { write:  files of the selected entities (before and after) whose bytes' hash ≠ actual,
               delete: files of selected entities that the new model no longer produces
                       (a deleted or renamed collection or environment) }
5. Pre-check: the files are re-read first if they changed on disk; for each selected entity with a
              draft, entityHash(entity in the files) must equal draft.baseHash, else → conflict
              (plan blocked for that entity). The hash covers the entity itself (a container: its
              fields and child order), so a teammate's edit of another request in the same file is
              not a conflict.
6. Pre-check: never write over a managed file that failed to parse on load.
7. Show plan (A/M/D/R list + per-file diff) in Pending Changes → apply.
8. Apply: case-only renames (below), writes via writeFileAtomic (temp + rename), then deletes.
   A file that fails (read-only, locked after 3 retries, disk full) does not stop the others; the
   error lists each failed path and why (`CommitError.failed`).
9. Update base model and file hashes; clear the drafts of entities whose files all landed (the
   others stay, so nothing is lost); record own-write hashes so the watcher ignores them.
10. Warn (not block) when a written path, project folder included, is longer than 240 characters
    (Windows MAX_PATH, `LONG_PATH_LIMIT`).
```
Renames are displayed as `R old → new` when a deleted and an added file belong to the same collection or environment.

Case-only renames (a collection file `Users.postman_collection.json` whose collection is renamed to slug `users`): on a case-insensitive disk, writing `users.…` then deleting `Users.…` would delete the new file. The commit renames the file through a temporary name instead (`Users… → .Users….pigeon-case-… → users…`, which also works on case-sensitive disks) and drops that delete.

Symlinks: listings include symlinked files, and removing a symlink removes the link, never its target, so Pigeon never deletes outside the project through a link. A symlinked project root works (the desktop watcher also matches the resolved root, e.g. macOS `/private/var/…`).

Partial commits: selecting one entity commits it plus any structural prerequisites (e.g. committing a request inside a newly created folder also commits the folder's creation). The planner computes and shows these.

## 6. Local app state

Local state never lives inside the project folder.

| Platform | Location |
|---|---|
| macOS | `~/Library/Application Support/<app-id>/` |
| Windows | `%APPDATA%\<app-id>\` |
| Linux | `$XDG_DATA_HOME/<app-id>/` (default `~/.local/share/<app-id>/`) |
| Web | IndexedDB database `pigeon` (object stores: `app`, `projects`, `handles`, `workspaces`, `blobs`; `history`, `historyIndex` since version 2) |

Desktop layout:
```text
<app-data>/
  app.json                               # AppState
  projects/<projectId>/state.json        # LocalProjectState (drafts, tabs, current values, ...)
  projects/<projectId>/results/<requestId>.json   # last response per request (bounded)
  projects/<projectId>/history/index.jsonl        # request history summaries, one line each
  projects/<projectId>/history/entries/<id>.json  # one full history entry each
  logs/pigeon.log
```

Request history: every send of a project request — the request as sent and as defined, the response, environment, timing, size and comparison outcome — with secret values and auth credentials masked (`••••••`). Response bodies are kept up to 256 KB each (binary as base64); a project keeps the last 1,000 entries or 100 MB, the oldest evicted first. Writes are batched off the send path; `index.jsonl` is only appended to except when entries are evicted, removed or cleared (then rewritten atomically), and a torn last line is skipped. On the web the same data lives in the `history` (entries) and `historyIndex` (summaries with an append sequence) stores, keyed `<localKey>/<entryId>`. Results with a secret too short to mask, and cancelled sends, are never recorded. Recording can be turned off (preference `recordHistory`), and history is cleared per project from the History view.
GraphQL schemas fetched by introspection are cached in local state per request URL (the raw URL without query string; `graphqlSchema:<url>` keys plus a `graphqlSchemas` index; the scratch request uses the app namespace): the last 20 URLs, each up to 5 MB (larger ones are used only until the editor closes). **Clear** in the GraphQL body forgets one.
Run reports (last 20) are part of `state.json` (`runReports`, data-model.md §7.3): they hold counts, not findings, so they stay small.

Limits (defaults): last-response bodies stored up to 1 MB each, 50 MB per project on desktop, 20 MB on web; older entries evicted LRU. State files have `schemaVersion` and are migrated forward; unreadable state is backed up (`state.json.bak-<ts>`) and reset — project files are unaffected.

Keying: local state is keyed by the project id, which is derived from the folder's location (§1.2): two copies of a project in different folders have separate local state, and a moved folder starts fresh.

## 7. Secrets

- Variables of `type: "secret"`: current values (and OAuth 2.0 tokens, scope `oauth2`) are stored in `SecretStore`, never in `state.json`, never in project files, never in exported files (export writes the shared value only).
- Desktop: the OS credential store — macOS Keychain, Windows Credential Manager, Linux Secret Service — one entry per value: service `pigeon:<localKey>`, account `<scope>/<key>` (`%` and `/` escaped in the scope). The stores cannot list entries portably, so `<app-data>/projects/<localKey>/keychain.json` lists the account **names** (never values); a project's secrets are read in one batch when it opens. A `secrets.json` from before (or from the fallback) is moved into the keychain when the project opens and deleted only after every value reads back unchanged; repeating the move is harmless.
- Fallback: when the credential store is unavailable (no Secret Service on Linux, a denied or broken keychain), values go to `<app-data>/projects/<localKey>/secrets.json` (`0600` on macOS/Linux) for the rest of the run; Settings → Project and Settings → About say so and why.
- Settings → Project → **Forget all secrets for this project** removes every keychain entry, the index and `secrets.json` of the project.
- Web: IndexedDB (not encrypted at rest; the UI says so).
- Auth fields (passwords, tokens) are just strings in collection files. Users should reference variables (`{{token}}`). When a user types a literal value into a password/token field, the editor shows a hint: "This value will be committed. Use a secret variable instead?" with a one-click "Move to secret variable".
- Logs, last-result storage, examples, and run reports mask resolved secret values (`••••`).

## 8. Filesystem changes and conflicts

Sources of external change: `git pull/checkout/merge`, editors, other Pigeon windows.

Detection:
- Desktop: watcher on the project folder, debounced 250 ms; only managed files count, and events for files whose hash matches a recent own write are ignored.
- Web (fs-access): re-scan on window focus and on **Refresh**; browser workspace: no external changes possible.

Reload algorithm:
1. Re-read the managed files; rebuild the base model.
2. For each entity:
   - no draft → working model updates silently (open tabs refresh; unsaved in-memory edits prompt).
   - draft exists and `entityHash(entity in the files)` ≠ `draft.baseHash` → **conflict**.
   - entity deleted on disk and draft exists → conflict ("deleted on disk").
3. Parse failure (e.g. Git merge conflict markers) → the whole file is **broken**: a collection shows as one read-only collection with an error badge, an environment as a read-only environment; it is never overwritten. Fixing the file on disk clears it.

Conflict resolution (per entity): **Keep mine** (rebase the draft on the entity as the files have it now), **Take theirs** (discard draft), **Compare** (side-by-side diff of the file vs the file with the draft applied). Save for Commit is blocked for conflicted entities.

## 9. Versioning

There is no format version: the files are Postman Collection v2.1 (v2.0 is read and converted) and Postman environment/globals exports. Pigeon-only data lives in `_pigeon` keys that Postman ignores.

Before version 0.9 a project was a `pigeon.json` folder tree (`collections/`, `environments/`, `examples/`, one file per request). That layout is no longer read; export such a project's collections and environments as Postman files with an older Pigeon (or copy them out of a Postman export) and open the folder.
