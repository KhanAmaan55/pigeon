/**
 * Where a project's entities live (docs/file-format.md §1): a project folder holds plain Postman
 * exports side by side, one file per collection, environment and globals set.
 *
 * ```text
 * my-api/
 *   users-api.postman_collection.json      # a collection with its folders, requests, examples
 *   local.postman_environment.json
 *   globals.postman_globals.json           # optional
 *   Api Staging.postman.json               # any other top-level JSON file holding one of those
 * ```
 *
 * A file key is the file name minus its standard suffix (`users-api`), or, for a Postman file
 * named some other way, the whole file name (`Api Staging.postman.json`): slugs never contain a
 * dot, so a key ending in `.json` always means "this exact file". Such files keep their name.
 */

import type { ProjectPath } from '@pigeon/platform';

import type { ProjectItem, ProjectModel } from './types';

export const COLLECTION_SUFFIX = '.postman_collection.json';
export const ENVIRONMENT_SUFFIX = '.postman_environment.json';
export const GLOBALS_SUFFIX = '.postman_globals.json';
/** File key of a globals file Pigeon creates (`globals.postman_globals.json`). */
export const DEFAULT_GLOBALS_KEY = 'globals';

/** True when `fileKey` is a whole file name (a Postman file without the standard suffix). */
export function isFileNameKey(fileKey: string): boolean {
  return fileKey.toLowerCase().endsWith('.json');
}

export function collectionPath(fileKey: string): ProjectPath {
  return isFileNameKey(fileKey) ? fileKey : `${fileKey}${COLLECTION_SUFFIX}`;
}

export function environmentPath(fileKey: string): ProjectPath {
  return isFileNameKey(fileKey) ? fileKey : `${fileKey}${ENVIRONMENT_SUFFIX}`;
}

export function globalsPath(fileKey: string = DEFAULT_GLOBALS_KEY): ProjectPath {
  return isFileNameKey(fileKey) ? fileKey : `${fileKey}${GLOBALS_SUFFIX}`;
}

/**
 * The file an entity is stored in: a collection and everything inside it share the collection's
 * file; environments and globals have their own. `globalsId` names the globals entity.
 */
export function entityFilePath(
  model: ProjectModel,
  id: string,
  globalsId?: string,
): ProjectPath | undefined {
  if (globalsId !== undefined && id === globalsId) {
    return model.globals ? globalsPath(model.globals.fileKey) : undefined;
  }
  const environment = model.environments.find((e) => e.id === id);
  if (environment) return environmentPath(environment.fileKey);
  for (const collection of model.collections) {
    if (collection.id === id || containsItem(collection.children, id)) {
      return collectionPath(collection.fileKey);
    }
  }
  return undefined;
}

function containsItem(items: readonly ProjectItem[], id: string): boolean {
  return items.some(
    (item) => item.id === id || (item.kind === 'folder' && containsItem(item.children, id)),
  );
}

/** The collection file holding entity `id` (a collection, folder or request), if any. */
export function collectionOf(model: ProjectModel, id: string) {
  return model.collections.find(
    (collection) => collection.id === id || containsItem(collection.children, id),
  );
}
