/** Files Pigeon reads and writes in a project folder (docs/file-format.md §1.1). */

import type { ProjectPath } from '@pigeon/platform';

import { COLLECTION_SUFFIX, ENVIRONMENT_SUFFIX, GLOBALS_SUFFIX } from './layout';

const SUFFIXES = [COLLECTION_SUFFIX, ENVIRONMENT_SUFFIX, GLOBALS_SUFFIX];

/**
 * True for the JSON files at the top level of a project folder: the ones Pigeon looks at to find
 * Postman collections, environments and globals (by name or by content). Subfolders and other
 * files (and hidden ones such as `.eslintrc.json`) are the user's and are never read, modified or
 * deleted; a top-level JSON file that turns out not to be a Postman file is only read.
 */
export function isManagedPath(path: ProjectPath): boolean {
  return !path.includes('/') && !path.startsWith('.') && path.toLowerCase().endsWith('.json');
}

/** True for files named like Postman exports (`*.postman_collection.json`, …) at the top level. */
export function hasPostmanSuffix(path: ProjectPath): boolean {
  return (
    !path.includes('/') &&
    SUFFIXES.some((suffix) => path.endsWith(suffix) && path.length > suffix.length)
  );
}

/** Files that travel with a project (zip export/import): every top-level JSON file. */
export function isProjectFile(path: ProjectPath): boolean {
  return isManagedPath(path);
}
