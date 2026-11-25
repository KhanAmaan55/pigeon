# PIGN-063 — Edits undone by hand are no longer changes; quieter, larger import dialog

| Story ID | Phase | Tier | Status | Dependencies |
|---|---|---|---|---|
| PIGN-063 | 9 — Later | Later | Done | PIGN-016, PIGN-028 |

## Goal
Fix a confusing state after undoing an edit by hand, and make the import dialog easier to read.

## Context
- Renaming a request and renaming it back left it marked unsaved: Changes listed no files (nothing differed), yet closing the tab or the project asked to discard changes.
- The import dialog reported "N items without an id got one." — true but nothing the user can act on.

## Acceptance criteria
- [x] An edit that brings an item back to its saved version (the saved draft, else the file) clears its unsaved state: no pending count, no unsaved dot, no discard prompt.
- [x] Items without an id get one silently on import; other import warnings are unchanged.
- [x] Import dialog text one step larger (captions 12 px, body 13 px, counts 15 px), including the "Also use imported values as my current values" option and its note.

## Implementation notes
- `ProjectSession.apply` compares each touched entity with the saved model through `createDraft(saved, working, id)` (null = same) and adds or removes it from the unsaved set. The saved model (`base + drafts`) is cached and invalidated wherever drafts or the read model change, so keystrokes don't re-apply drafts.
- Tests: core `project-session.test.ts` (rename back, partial undo, back to a saved draft); UI `projects.test.tsx` (explorer rename and back: no pending count, empty Changes, close without a prompt — fails without the fix); import tests and snapshots without the id warning.
