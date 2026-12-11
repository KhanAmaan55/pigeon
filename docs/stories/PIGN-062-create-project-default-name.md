# PIGN-062 — Create project without a name prompt; rename later

> **Changed by [PIGN-065](PIGN-065-postman-folder-projects.md):** the `pigeon` folder now holds one `pigeon.postman_collection.json`, and the project is named after its folder (project rename was removed).

| Story ID | Phase | Tier | Status | Dependencies |
|---|---|---|---|---|
| PIGN-062 | 9 — Later | Later | Done | PIGN-014, PIGN-015 |

## Goal
Creating a project takes one step: pick a location, and Pigeon creates a `pigeon` folder there. The project can be renamed later from inside the app.

## User story
As a developer, I want "Create project" to go straight to choosing where it lives, without typing a name first, and to rename the project later if "pigeon" isn't right.

## Scope
**In scope**
- Create project (desktop and web with folder access): no name field; the location picker opens at once; the folder is `pigeon`, or `pigeon-2`, `pigeon-3`, … when `pigeon` exists and isn't empty (or is a file); the project name is `pigeon`.
- Rename project: double-click the name in the explorer header, a pencil button next to it, or the command palette (**Project: Rename project**). The name in `pigeon.json` changes as an ordinary unsaved edit (Save / Save for Commit); the project tab shows it at once.

**Out of scope**
- Renaming the folder on disk. New browser workspaces still ask for a name (they have no folder to tell them apart).

## Acceptance criteria
- [x] Create project opens the location picker directly and creates `pigeon` (or the next free `pigeon-N`) in the chosen folder, named `pigeon`.
- [x] Rename project from the explorer header and the command palette; empty names and Escape keep the old name.
- [x] The rename shows in the explorer and the project tab before it is committed, and Save for Commit writes it to `pigeon.json`.

## Implementation notes
- `DEFAULT_PROJECT_NAME = 'pigeon'` (`ui/src/stores/app-store.ts`); `createProject(name = DEFAULT_PROJECT_NAME)`.
- Folder choice: desktop `create_project_dir` (Rust) and web `WebProjectLocator.createProject` take the first of `name`, `name-2`, … `name-99` that doesn't exist or is an empty folder; Rust test `creates_project_folders_where_free_with_a_numbered_fallback`, web locator test.
- Rename: the existing `setProjectInfo` command; `RenameInput` in the explorer header (`project-rename-input`, `rename-project`, command `project.rename`); `ProjectTabs` reads the working model's name.
- Tests: UI tests for creating without a name and for renaming (committed to `pigeon.json`; cancel and empty keep the name); the Git-ignored warning test creates a project without the form.
