/**
 * Serializes a project model into its files (docs/file-format.md §2–3): one Postman Collection
 * v2.1 file per collection, one Postman environment file per environment, and the globals file.
 * Callers decide how to apply the desired file set (commit planner, PIGN-019).
 *
 * Files are written like Postman's own exports (tab-indented JSON, final newline), so a project
 * folder stays a set of files Postman imports as they are. Broken files are never written.
 */

import type { ProjectPath } from '@pigeon/platform';

import { stringifyCanonical } from '../canonical-json';
import { environmentToPostman, globalsToPostman } from '../postman/environment';
import { exportCollection } from '../postman/export';
import type { JsonObject } from '../postman/json';
import { PROJECT_KEY_ORDERS, type ProjectFileKind } from './key-order';
import { collectionPath, environmentPath, globalsPath } from './layout';
import type { Collection, ProjectModel } from './types';

const encoder = new TextEncoder();

export function serializeProject(model: ProjectModel): Map<ProjectPath, Uint8Array> {
  const files = new Map<ProjectPath, Uint8Array>();
  for (const collection of model.collections) {
    if (!collection.broken) {
      files.set(collectionPath(collection.fileKey), encodeCollection(collection));
    }
  }
  if (model.globals) {
    files.set(globalsPath(model.globals.fileKey), encodeJson(globalsToPostman(model.globals)));
  }
  for (const environment of model.environments) {
    if (!environment.broken) {
      files.set(
        environmentPath(environment.fileKey),
        encodeJson(environmentToPostman(environment)),
      );
    }
  }
  return files;
}

/** The bytes of a collection's file. */
export function encodeCollection(collection: Collection): Uint8Array {
  return encodeJson(exportCollection(collection, { projectFile: true }).data);
}

/** Tab-indented JSON with a final newline, as Postman exports it. */
function encodeJson(value: JsonObject): Uint8Array {
  return encoder.encode(`${JSON.stringify(value, null, '\t')}\n`);
}

/** Canonical bytes of a standalone JSON file Pigeon writes outside a project's own files. */
export function encodeFile(kind: ProjectFileKind, value: JsonObject): Uint8Array {
  return encoder.encode(stringifyCanonical(value, { keyOrder: PROJECT_KEY_ORDERS[kind] }));
}
