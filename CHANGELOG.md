# Changelog

All notable changes to Pigeon are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- Scripts can read `pm.environment.name`; it was always `undefined`, even with an environment
  selected. `console.log` shows `undefined` instead of an empty line,
  and `console.log(pm.environment)` its name and variables instead of `{}`.
- `pm.variables.replaceIn('{{$guid}}')` and the other dynamic variables generate a value in
  scripts instead of staying as typed.
- `pm.environment.set` (also collection variables and globals) adds a variable that doesn't exist
  yet, with an empty shared value; before, later requests could not use it.
- Script output masks every secret variable, not only those the request used, including values a
  script gives them and secrets that a length limit cuts in two.
- When saving fails, edits saved at the same time are no longer lost.
- macOS remembers the access you allow to Desktop, Documents and other protected folders, instead
  of asking again whenever you switch back to Pigeon. It may still ask once after an update.

## [1.1.0] - 2026-12-18

### Added

- In-app updates on desktop: Pigeon checks for a new release at most once a day (Settings →
  About → Updates turns it off or checks now) and offers **Restart to update** with the release
  notes. Releases are signed with an update key the app verifies before installing.
- Settings shows one category at a time (Appearance, Requests, Responses, Project, Keyboard,
  About), picked from tabs, with a search across all of them and a plain description for every
  setting, each saying whether it applies to all projects or only this one.
- **Settings → Appearance → Text size**: Very small, Small, Medium (the default, as before),
  Large or Very large, for all of Pigeon, code editors included. The theme can be picked there
  too.
- Settings → About: version with **Copy version info**, links to the source, issues, release
  notes and license, and credits for the contributors.
- Rename an environment from the pencil next to its name in the editor; renames save as soon as
  you leave the field.
- Resize the columns of variable, parameter and header tables by dragging the header edges;
  widths are remembered per table.

### Fixed

- Pending Changes lists a saved edit whose item is no longer in the files (renamed or rewritten
  outside Pigeon), so it can be discarded, instead of counting it in the badge but hiding it.

## [1.0.1] - 2026-12-15

### Added

- Apidog project exports bring their APIs in: each module becomes a collection, with its
  folders, requests (URL, query, headers, path parameters, body, auth), test scripts, saved
  examples and module variables. Not imported parts are listed in the import preview.
- Welcome → **Import collection/env file…** (was "Import Postman file…") also takes Apidog and
  Echo API exports and cURL commands.
- Opening a folder that holds Apidog or Echo API exports offers their APIs and environments for
  import, once per version of the file.

### Changed

- Imported collections leave out Postman's account keys (`_exporter_id`, `_collection_link`);
  files in an opened folder keep them. Environment and globals exports no longer carry
  `_postman_exported_at` / `_postman_exported_using`.

## [1.0.0] - 2026-12-14

First public release.

### Projects and files

- A project is a folder of plain Postman files: one `*.postman_collection.json` per collection
  (folders, requests and saved examples inside it), plus `*.postman_environment.json` and
  `*.postman_globals.json` files. A folder exported from Postman opens as it is, including
  exports saved under other names, and edits are saved back into the same files.
- Two save levels: **Save** keeps edits as local drafts; **Save for Commit** writes the project
  files for you to review and commit with your own Git tools. Changes made on disk are picked up
  and conflicts are shown per request.
- Several projects open at once, each fully isolated. Read-only Git status on desktop, with a
  warning when the project folder is ignored by Git.

### Requests

- HTTP requests with any method, query and path parameters, headers, and raw, URL-encoded,
  form-data and binary bodies; timeouts, redirects and cancelling.
- GraphQL requests with variables, schema introspection, autocomplete and validation.
- Auth with inheritance: Basic, Bearer, API key, Digest, AWS Signature v4 and OAuth 2.0.
- Environments, collection variables and globals with `{{variable}}` highlighting; secret
  values stay out of project files (OS keychain on desktop).
- Pre-request and test scripts in a sandbox with a subset of Postman's `pm` API.
- Cookie jar, request history, cURL import and code snippets in 16 languages.

### Regression checks

- Compare responses with saved examples: status, headers, body structure and types, or values.
- Field rules (optional, ignored, nullable, dynamic), accepting a new baseline, and collection
  or folder regression runs with a report.
- The `pigeon` CLI runs the same checks in CI, with pretty, JSON and JUnit reports.

### Import and export

- Postman Collection v2.1 and v2.0, Postman environments and globals.
- Apidog and Echo API environment imports.
- JSON Schema export of baseline snapshots.

### Platforms

- Desktop app for macOS, Windows and Linux (Tauri 2), and a static web app with an optional
  self-hosted CORS proxy.

[Unreleased]: https://github.com/KhanAmaan55/pigeon/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/KhanAmaan55/pigeon/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/KhanAmaan55/pigeon/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/KhanAmaan55/pigeon/releases/tag/v1.0.0
