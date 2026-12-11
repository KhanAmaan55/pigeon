/**
 * Reads a project folder (docs/file-format.md §1–2) through `ProjectFileSystem`: the Postman
 * collection, environment and globals files at its top level, found by their standard suffix or,
 * for any other `.json` name, by their content.
 *
 * Tolerant by design: a malformed file becomes a `Problem` plus a read-only `broken` placeholder
 * entity, and never hides the rest of the project. Other files are ignored.
 */

import type { ProjectFileSystem, ProjectLocation, ProjectPath } from '@pigeon/platform';

import { detectFormat } from '../detect';
import { contentHash, sha256Hex } from '../hash';
import { environmentFromPostman, globalsFromPostman } from '../postman/environment';
import { importPostmanCollection } from '../postman/import';
import { asArray, asObject, asString, compareStrings, isObject, nonEmpty } from '../postman/json';
import type { JsonObject } from '../postman/json';
import { comparisonFromFile } from './comparison';
import { COLLECTION_SUFFIX, ENVIRONMENT_SUFFIX, GLOBALS_SUFFIX } from './layout';
import { isManagedPath } from './managed';
import { snapshotProject } from './snapshot';
import type {
  Collection,
  Problem,
  ProjectEnvironment,
  ProjectGlobals,
  ProjectItem,
  ProjectModel,
  ProjectReadResult,
} from './types';

/** The project model version this build reads and writes. */
export const CURRENT_FORMAT_VERSION = 1;

const decoder = new TextDecoder('utf-8', { fatal: true });

interface ReadContext {
  readonly fs: ProjectFileSystem;
  readonly files: Map<ProjectPath, { hash: string }>;
  readonly problems: Problem[];
}

export async function readProject(source: ProjectFileSystem): Promise<ProjectReadResult> {
  // One listing and parallel reads up front (PIGN-042); the reader then works from memory.
  const fs = await snapshotProject(source);
  const context: ReadContext = { fs, files: new Map(), problems: [] };
  const identity = await projectIdentity(source.root);
  const model: ProjectModel = {
    ...identity,
    formatVersion: CURRENT_FORMAT_VERSION,
    collections: [],
    orphanExamples: [],
    environments: [],
    extra: {},
  };

  const files = (await fs.list(''))
    .filter((entry) => entry.kind === 'file' && isManagedPath(entry.path))
    .map((entry) => entry.path)
    .sort(compareStrings);

  // What each file is: by its standard suffix, else (any other top-level JSON file) by content.
  const found: Record<
    PostmanFileKind,
    Array<{ path: ProjectPath; fileKey: string; raw?: JsonObject }>
  > = { collection: [], environment: [], globals: [] };
  for (const path of files) {
    const bySuffix = kindBySuffix(path);
    if (bySuffix) {
      found[bySuffix.kind].push({ path, fileKey: bySuffix.fileKey });
      continue;
    }
    const raw = await readJson(context, path, { quiet: true });
    const kind = raw === undefined ? null : postmanKindOf(raw);
    if (kind) found[kind].push({ path, fileKey: path, raw: raw! });
  }

  const taken = new Set<string>();
  for (const { path, fileKey, raw } of found.collection) {
    model.collections.push(await readCollection(context, path, fileKey, taken, raw));
  }
  for (const { path, fileKey, raw } of found.environment) {
    model.environments.push(await readEnvironment(context, path, fileKey, raw));
  }
  for (const { path, fileKey, raw } of found.globals) {
    if (model.globals) {
      context.problems.push({
        path,
        kind: 'schema',
        severity: 'warning',
        message: 'Only one globals file is used per project; this one is ignored.',
      });
      continue;
    }
    const globals = await readGlobals(context, path, fileKey, raw);
    if (globals) model.globals = globals;
  }
  return { model, files: context.files, problems: context.problems, readOnly: false };
}

export type PostmanFileKind = 'collection' | 'environment' | 'globals';

const SUFFIX_KINDS: Array<[string, PostmanFileKind]> = [
  [COLLECTION_SUFFIX, 'collection'],
  [ENVIRONMENT_SUFFIX, 'environment'],
  [GLOBALS_SUFFIX, 'globals'],
];

function kindBySuffix(path: ProjectPath): { kind: PostmanFileKind; fileKey: string } | null {
  for (const [suffix, kind] of SUFFIX_KINDS) {
    if (path.endsWith(suffix) && path.length > suffix.length) {
      return { kind, fileKey: path.slice(0, -suffix.length) };
    }
  }
  return null;
}

/**
 * A file without a standard suffix counts only with the markers Postman writes into every
 * export: a getpostman.com collection schema, or `_postman_variable_scope`. Other JSON files
 * that happen to have `info` and `item`, or `name` and `values`, stay the user's.
 */
function postmanKindOf(raw: JsonObject): PostmanFileKind | null {
  const scope = raw['_postman_variable_scope'];
  if (Array.isArray(raw['values'])) {
    if (scope === 'environment') return 'environment';
    if (scope === 'globals') return 'globals';
  }
  const schema = asString(asObject(raw['info'])['schema']);
  if (/postman\.com\/json\/collection\/v2\.[01]/.test(schema)) {
    return detectFormat(raw).kind === 'postman-collection' ? 'collection' : null;
  }
  return null;
}

/**
 * What a top-level project file is: a Postman collection, environment or globals file, by its
 * standard suffix or (any other `.json` name) by its content; `null` for anything else.
 */
export function postmanFileKind(path: ProjectPath, bytes: Uint8Array): PostmanFileKind | null {
  if (!isManagedPath(path)) return null;
  const bySuffix = kindBySuffix(path);
  if (bySuffix) return bySuffix.kind;
  let value: unknown;
  try {
    value = JSON.parse(decoder.decode(bytes).replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  return isObject(value) ? postmanKindOf(value) : null;
}

/**
 * A project is its folder: the id is derived from the location (local state, drafts and secrets
 * are keyed by it) and the name is the folder's name.
 */
export async function projectIdentity(
  root: ProjectLocation,
): Promise<{ id: string; name: string }> {
  let key = '';
  let name = '';
  switch (root.kind) {
    case 'native': {
      key = `native:${root.absolutePath}`;
      const trimmed = root.absolutePath.replace(/[\\/]+$/, '');
      name = trimmed.slice(Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\')) + 1);
      break;
    }
    case 'fs-access':
      key = `fs-access:${root.handleKey}`;
      name = root.name;
      break;
    case 'browser-workspace':
      key = `browser-workspace:${root.workspaceId}`;
      name = root.name;
      break;
    case 'memory':
      key = `memory:${root.id}`;
      name = root.id;
      break;
  }
  const hex = await sha256Hex(new TextEncoder().encode(key));
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  return { id, name };
}

async function readCollection(
  context: ReadContext,
  path: ProjectPath,
  fileKey: string,
  taken: Set<string>,
  parsed?: JsonObject,
): Promise<Collection> {
  const raw = parsed ?? (await readJson(context, path));
  const detected = raw === undefined ? undefined : detectFormat(raw);
  if (raw === undefined || detected?.kind !== 'postman-collection') {
    if (raw !== undefined) {
      context.problems.push(
        error(
          path,
          'schema',
          detected && 'message' in detected
            ? detected.message
            : 'Not a Postman collection (v2.1 or v2.0): it needs "info" and an "item" array.',
        ),
      );
    }
    const info = asObject(raw?.['info']);
    const id = info['_postman_id'];
    return {
      kind: 'collection',
      id: typeof id === 'string' && id !== '' ? id : `broken:collection:${fileKey}`,
      fileKey,
      name: typeof info['name'] === 'string' ? info['name'] : fileKey,
      events: [],
      variables: [],
      children: [],
      extra: {},
      broken: true,
    };
  }

  // Ids must survive a reload before Pigeon first writes the file: missing ones are derived
  // from the file and the item's place, and so are replacements for duplicates.
  let duplicates = 0;
  const { collection } = importPostmanCollection(
    withStableIds(detected.data, fileKey),
    detected.version,
    {
      existingIds: taken,
      newId: () => stableId(`${fileKey}#duplicate#${++duplicates}`),
    },
  );
  collection.fileKey = fileKey;
  const visit = (items: readonly ProjectItem[]) => {
    for (const item of items) {
      taken.add(item.id);
      if (item.kind === 'folder') {
        visit(item.children);
        continue;
      }
      for (const example of item.examples) taken.add(example.id);
      // The comparison config lives in `_pigeon.compare` of the request item (PIGN-035).
      const pigeon = { ...asObject(item.extra['_pigeon']) };
      if (isObject(pigeon['compare'])) {
        item.comparison = comparisonFromFile(pigeon['compare']).config;
        delete pigeon['compare'];
        if (nonEmpty(pigeon)) item.extra['_pigeon'] = pigeon;
        else delete item.extra['_pigeon'];
      }
    }
  };
  taken.add(collection.id);
  visit(collection.children);
  return collection;
}

/** `raw` with an id on the collection, every item and every example that has none. */
function withStableIds(raw: JsonObject, fileKey: string): JsonObject {
  const info = asObject(raw['info']);
  const fill = (items: unknown, place: string): unknown[] =>
    asArray(items).map((entry, index) => {
      if (!isObject(entry)) return entry;
      const here = `${place}/${asString(entry['name'])}#${index}`;
      const id =
        typeof entry['id'] === 'string' && entry['id'] !== '' ? entry['id'] : stableId(here);
      const out: JsonObject = { ...entry, id };
      if (Array.isArray(entry['item'])) out['item'] = fill(entry['item'], here);
      if (Array.isArray(entry['response'])) {
        out['response'] = entry['response'].map((response, n) =>
          isObject(response) && (typeof response['id'] !== 'string' || response['id'] === '')
            ? { ...response, id: stableId(`${here}/response#${n}`) }
            : response,
        );
      }
      return out;
    });
  return {
    ...raw,
    info: {
      ...info,
      _postman_id:
        typeof info['_postman_id'] === 'string' && info['_postman_id'] !== ''
          ? info['_postman_id']
          : stableId(`collection:${fileKey}`),
    },
    item: fill(raw['item'], fileKey),
  };
}

/** A UUID-shaped id derived from `text` (FNV-1a, four seeds): the same text, the same id. */
export function stableId(text: string): string {
  const parts = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b].map((seed) => {
    let hash = seed >>> 0;
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
  });
  const hex = parts.join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function readEnvironment(
  context: ReadContext,
  path: ProjectPath,
  fileKey: string,
  parsed?: JsonObject,
): Promise<ProjectEnvironment> {
  const raw = parsed ?? (await readJson(context, path));
  const valid =
    raw !== undefined && Array.isArray(raw['values']) && typeof raw['name'] === 'string';
  if (raw !== undefined && !valid) {
    context.problems.push(
      error(path, 'schema', 'An environment needs a "name" and a "values" array'),
    );
  }
  if (!valid) {
    return {
      id:
        typeof raw?.['id'] === 'string' && raw['id'] !== ''
          ? raw['id']
          : `broken:environment:${fileKey}`,
      fileKey,
      name: typeof raw?.['name'] === 'string' ? raw['name'] : fileKey,
      values: [],
      extra: {},
      broken: true,
    };
  }
  const environment = environmentFromPostman(raw, fileKey);
  // Hand-written files may lack an id: a stable one from the file name.
  if (environment.id === '') environment.id = `environment:${fileKey}`;
  return environment;
}

/** Project globals (a broken file reads as none and is reported). */
async function readGlobals(
  context: ReadContext,
  path: ProjectPath,
  fileKey: string,
  parsed?: JsonObject,
): Promise<ProjectGlobals | undefined> {
  const raw = parsed ?? (await readJson(context, path));
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw['values'])) {
    context.problems.push(error(path, 'schema', 'Globals need a "values" array'));
    return undefined;
  }
  const globals = globalsFromPostman(raw);
  if (globals.id === '') globals.id = 'globals';
  globals.fileKey = fileKey;
  return globals;
}

/**
 * Reads, hashes and parses a JSON object file; records a `parse` problem instead of throwing
 * (`quiet`: no problems, for files that may not be Postman files at all).
 */
async function readJson(
  context: ReadContext,
  path: ProjectPath,
  { quiet = false }: { quiet?: boolean } = {},
): Promise<JsonObject | undefined> {
  let bytes: Uint8Array;
  try {
    bytes = await context.fs.readFile(path);
  } catch (cause) {
    if (!quiet) {
      context.problems.push(error(path, 'parse', `Could not read file: ${messageOf(cause)}`));
    }
    return undefined;
  }
  context.files.set(path, { hash: await contentHash(path, bytes) });
  let value: unknown;
  try {
    value = JSON.parse(decoder.decode(bytes).replace(/^\uFEFF/, ''));
  } catch (cause) {
    if (!quiet) context.problems.push(error(path, 'parse', messageOf(cause)));
    return undefined;
  }
  if (!isObject(value)) {
    if (!quiet) context.problems.push(error(path, 'schema', 'Expected a JSON object'));
    return undefined;
  }
  return value;
}

function error(path: ProjectPath, kind: Problem['kind'], message: string): Problem {
  return { path, kind, severity: 'error', message };
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
