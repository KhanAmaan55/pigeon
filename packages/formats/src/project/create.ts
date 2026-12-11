import { slugify } from '../slug';
import { serializeProject } from './writer';
import type { EmptyProject, ProjectModel } from './types';

/**
 * A new project: one empty collection named `name`, written as a single
 * `<name>.postman_collection.json` file (file-format.md §1). `id` is the project's id (derived
 * from its location by the reader; callers that only need the files can leave it out).
 */
export function createEmptyProject(name: string, id = crypto.randomUUID()): EmptyProject {
  const collectionId = crypto.randomUUID();
  const model: ProjectModel = {
    id,
    name,
    formatVersion: 1,
    collections: [
      {
        kind: 'collection',
        id: collectionId,
        fileKey: slugify(name, { kind: 'collection', id: collectionId }),
        name,
        events: [],
        variables: [],
        children: [],
        extra: {},
      },
    ],
    orphanExamples: [],
    environments: [],
    extra: {},
  };
  return { model, files: serializeProject(model) };
}
