# PIGN-065 — Projects are folders of Postman files

| Story ID | Phase | Tier | Status | Dependencies |
|---|---|---|---|---|
| PIGN-065 | 9 — Later | Later | Done | PIGN-013, PIGN-019, PIGN-062 |

## Goal
A Pigeon project is the same folder Postman exports: one `*.postman_collection.json` per collection plus `*.postman_environment.json` / `*.postman_globals.json` files. Creating a project makes one collection file, not a tree of files and folders; opening a folder of Postman exports uses its collections and environments directly.

## User story
As a developer, I want a new project to be a single collection file like Postman's, and I want to open a folder of Postman exports and work on its collections and environments without importing them.

## Scope
**In scope**
- New layout (file-format.md §1–§2): top-level Postman files only; folders, requests and examples inside the collection file (`item[]`, `response[]`); a request's comparison config in `_pigeon.compare`; binary example bodies in `_pigeon.bodyBase64`. Files written like Postman's exports (tab-indented).
- Create project: a `pigeon` folder (PIGN-062) with only `pigeon.postman_collection.json`. "Start a project here" on a folder without Postman files writes one `<name>.postman_collection.json`.
- Open folder: any folder with top-level Postman collection, environment or globals files opens directly; v2.0 collections are read too. Missing and duplicate ids get stable ids (`stableId`).
- Save for Commit writes back into those files; other drafts in the same collection file stay drafts. Conflicts are per entity (`entityHash`), not per file.
- Project identity: name = folder name, id = derived from the location.

**Out of scope**
- Reading the old `pigeon.json` layout (dropped, by decision).
- A place for project-wide settings: project rename, project comparison defaults, collection reordering and "Regenerate project id" are removed (no file to hold them). Collections are listed by file name.

## Acceptance criteria
- [x] Create project writes exactly one file, `<folder>/pigeon.postman_collection.json`.
- [x] A folder with `X.postman_collection.json` and `Y.postman_environment.json` opens as a project with that collection and environment, and edits are written back to those files.
- [x] Files Pigeon wrote round-trip byte for byte (read → serialize), fixtures included.
- [x] Committing one request rewrites only its collection file and keeps the other drafts in it; a teammate's change to another request in the same file is not a conflict.
- [x] Other files and subfolders in the project folder are never read, changed or deleted.

## Implementation notes
- `formats/src/project/layout.ts` (paths, `entityFilePath`), `reader.ts` (Postman files via `importPostmanCollection`, stable ids, `projectIdentity`), `writer.ts` (`exportCollection(…, { projectFile: true })`), `managed.ts` (top-level suffixes), `create.ts` (one collection). Removed: `instructions.ts` (INSTRUCTIONS.md, PIGN-060), `.gitattributes`, `pigeon.json` schemas, sidecar paths.
- `core`: `commit-planner.ts` rewritten (whole-file writes, per-entity `entityHash` conflicts, deletes only of whole collection/environment files); `ProjectSession` re-reads changed files before planning; `ItemLocation.directory` → `file`; `sortCollections` after every command and draft application. Removed commands `moveCollection`, `setProjectInfo`, `setComparisonDefaults` and `PROJECT_ENTITY_ID`.
- UI: project rename, duplicate-project banner, project comparison settings and collection drag-reorder removed, and with them the `projectLocations` duplicate-id bookkeeping (ids are per location now; the web locator reuses a folder's handle key when it is picked again so its id stays the same); Import Postman file into a new project writes no starter collection; explorer rows point at their collection file and only collection rows show a Git dot; init dialog text. CLI accepts folders of Postman files. Desktop smoke project is one collection file.
- Fixture projects converted with the old reader and the new writer.

## Follow-up: exports under other names, dismissible Git warning
- A folder whose Postman exports are named `*.postman.json` (or anything `.json`) opened empty, because only the standard suffixes were read. Any top-level, non-hidden `.json` file now counts when it has Postman's markers (a `getpostman.com` collection schema, or `_postman_variable_scope`); it keeps its file name on save and rename (`isFileNameKey`), and `isPigeonProject` looks inside such files. Other JSON files are only read.
- The "ignored by Git" warning (PIGN-061) has a close button (`Callout` `onDismiss`); the dismissal is kept per project (`project:<localKey>` / `gitIgnoredDismissed`) until the ignored path changes. Its text is regular size with a bold title.
