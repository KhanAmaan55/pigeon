/**
 * Save for Commit planning (docs/file-format.md §5.1): which project files to write and delete
 * so the files match base + the selected drafts. Pure: the caller scans the disk (`DiskState`)
 * and applies the plan.
 *
 * A collection and everything in it share one file (`<collection>.postman_collection.json`), so
 * committing one request rewrites its collection's file with only the selected drafts applied:
 * the other drafts in that file stay drafts.
 *
 * Safety rules:
 * - only paths the base knew (read on load) or the new model produces are touched; files that
 *   appeared on disk since are never deleted;
 * - a managed file that failed to parse is never written over or deleted;
 * - an entity that changed in the files since its draft was saved (`baseHash`, an `entityHash`)
 *   blocks the plan for that entity (conflict, resolved in PIGN-020);
 * - partial commits pull in structural prerequisites (new parent folders, parents whose child
 *   order changes).
 */

import { entityFilePath as filePathOf, serializeProject, stableId } from '@pigeon/formats';
import type { ProjectPath } from '@pigeon/platform';

import type { ProjectModel } from '../model/project';
import type { Draft } from './drafts';
import { GLOBALS_ENTITY_ID } from './commands';
import { applyDrafts, locateEntity } from './drafts';

/** Managed files on disk now: path → sha-256, `null` for files Pigeon doesn't manage. */
export type DiskState = ReadonlyMap<ProjectPath, string | null>;

export interface PlannedWrite {
  path: ProjectPath;
  bytes: Uint8Array;
  /** `add`: the file doesn't exist yet. */
  kind: 'add' | 'modify';
  /** The entity the file belongs to: a collection, environment or the globals. */
  entityId?: string;
}

export interface PlannedRename {
  from: ProjectPath;
  to: ProjectPath;
  entityId: string;
}

export interface CommitConflict {
  entityId: string;
  path: ProjectPath | undefined;
  reason: 'changed-on-disk' | 'deleted-on-disk' | 'broken-file';
}

export interface CommitPlan {
  /** Draft ids committed: the selection plus prerequisites. */
  entityIds: string[];
  /** Ids added to the selection as structural prerequisites. */
  prerequisites: string[];
  writes: PlannedWrite[];
  deletes: ProjectPath[];
  /** Directories left empty, deepest first (project files sit at the top level: none). */
  rmdirs: ProjectPath[];
  /** The entity each deleted file belonged to (to keep its draft when the delete fails). */
  deleteOwners: Readonly<Record<ProjectPath, string>>;
  /** Delete + write pairs of one entity, for display (`R old → new`). */
  renames: PlannedRename[];
  /** Entities that can't be committed; the plan doesn't include them. */
  blocked: CommitConflict[];
  /** E.g. directories kept because they still contain the user's own files. */
  warnings: string[];
  /** The base model after the commit. */
  model: ProjectModel;
}

export interface PlanInput {
  base: ProjectModel;
  drafts: readonly Draft[];
  /** Entity ids to commit; `undefined` = all drafts. */
  selection?: readonly string[];
  disk: DiskState;
  /** Managed paths the base was read from (`ProjectReadResult.files`). */
  knownPaths: ReadonlySet<ProjectPath>;
  /** Managed files that failed to parse on load. */
  brokenPaths: ReadonlySet<ProjectPath>;
  /** The content hash of a file's bytes (`contentHash`), to compare with the disk. */
  hash: (bytes: Uint8Array, path: ProjectPath) => Promise<string>;
}

export async function planCommit(input: PlanInput): Promise<CommitPlan> {
  const drafts = new Map(input.drafts.map((draft) => [draft.ref.id, draft]));
  const requested = input.selection
    ? input.selection.filter((id) => drafts.has(id))
    : [...drafts.keys()];
  const selected = new Set(requested);
  const prerequisites: string[] = [];
  const addPrerequisite = (id: string | null | undefined) => {
    if (!id || selected.has(id) || !drafts.has(id)) return;
    selected.add(id);
    prerequisites.push(id);
  };
  // Parents of created, moved and deleted entities: new folders must exist, child orders change.
  for (let changed = true; changed;) {
    changed = false;
    for (const id of [...selected]) {
      const draft = drafts.get(id)!;
      const before = locateEntity(input.base, id)?.parentId;
      for (const parent of [draft.parentId, before]) {
        if (parent && !selected.has(parent) && drafts.has(parent)) {
          addPrerequisite(parent);
          changed = true;
        }
      }
    }
  }

  // Conflicts: the entity in the files must still be what the draft was based on.
  const blocked: CommitConflict[] = [];
  for (const id of selected) {
    const draft = drafts.get(id)!;
    const path = entityFilePath(input.base, id);
    if (path && input.brokenPaths.has(path) && draft.op !== 'delete') {
      blocked.push({ entityId: id, path, reason: 'broken-file' });
      continue;
    }
    if (draft.baseHash === undefined || draft.baseHash === null) continue;
    const current = entityHash(input.base, id);
    const onDisk = path === undefined ? undefined : input.disk.get(path);
    if (current === null || onDisk === undefined) {
      if (draft.op !== 'delete') blocked.push({ entityId: id, path, reason: 'deleted-on-disk' });
    } else if (current !== draft.baseHash) {
      blocked.push({ entityId: id, path, reason: 'changed-on-disk' });
    }
  }
  const blockedIds = new Set(blocked.map((conflict) => conflict.entityId));
  const committed = [...selected].filter((id) => !blockedIds.has(id));
  const model = applyDrafts(
    input.base,
    committed.map((id) => drafts.get(id)!),
  ).model;

  // The files the committed entities live in, before and after.
  const touched = new Set<ProjectPath>();
  const before = new Set<ProjectPath>();
  for (const id of committed) {
    const now = entityFilePath(model, id);
    const was = entityFilePath(input.base, id);
    if (now) touched.add(now);
    if (was) {
      touched.add(was);
      before.add(was);
    }
  }

  const desired = serializeProject(model);
  const owners = pathOwners(model);
  const baseOwners = pathOwners(input.base);
  const writes: PlannedWrite[] = [];
  for (const [path, bytes] of desired) {
    if (!touched.has(path) || input.brokenPaths.has(path)) continue;
    const onDisk = input.disk.get(path);
    if (onDisk !== undefined && onDisk !== null && onDisk === (await input.hash(bytes, path)))
      continue;
    const owner = owners.get(path);
    writes.push({
      path,
      bytes,
      kind: onDisk === undefined ? 'add' : 'modify',
      ...(owner ? { entityId: owner } : {}),
    });
  }

  // Deletes: files of committed entities that the new model no longer produces (a deleted or
  // renamed collection or environment).
  const deletes = [...before]
    .filter(
      (path) =>
        !desired.has(path) &&
        input.knownPaths.has(path) &&
        input.disk.has(path) &&
        !input.brokenPaths.has(path),
    )
    .sort();

  // Renames: a deleted and an added file of the same entity.
  const renames: PlannedRename[] = [];
  for (const from of deletes) {
    const entityId = baseOwners.get(from);
    const to = writes.find((write) => write.kind === 'add' && write.entityId === entityId)?.path;
    if (entityId && to) renames.push({ from, to, entityId });
  }

  return {
    entityIds: committed,
    prerequisites: prerequisites.filter((id) => !blockedIds.has(id)),
    writes,
    deletes,
    deleteOwners: Object.fromEntries(
      deletes.flatMap((path) => {
        const owner = baseOwners.get(path);
        return owner ? [[path, owner]] : [];
      }),
    ),
    rmdirs: [],
    renames,
    blocked,
    warnings: [],
    model,
  };
}

/** The file of a collection, folder, request, environment or the globals in `model`. */
export function entityFilePath(model: ProjectModel, id: string): ProjectPath | undefined {
  return filePathOf(model, id, GLOBALS_ENTITY_ID);
}

/**
 * A fingerprint of entity `id` as `model` has it (without its children, with their order), or
 * `null` when it isn't there. A draft records it as `baseHash`: a different value later means the
 * entity was changed in the files by someone else (a conflict), while edits to other entities in
 * the same collection file don't count.
 */
export function entityHash(model: ProjectModel, id: string): string | null {
  if (id === GLOBALS_ENTITY_ID)
    return model.globals ? stableId(JSON.stringify(model.globals)) : null;
  const environment = model.environments.find((e) => e.id === id);
  if (environment) return stableId(JSON.stringify(environment));
  const entity = locateEntity(model, id)?.entity;
  if (!entity) return null;
  if (entity.kind === 'request') return stableId(JSON.stringify(entity));
  const { children, ...rest } = entity;
  return stableId(JSON.stringify({ ...rest, childOrder: children.map((child) => child.id) }));
}

/** Path → owning entity id (collection, environment, globals) for every file of `model`. */
function pathOwners(model: ProjectModel): Map<ProjectPath, string> {
  const owners = new Map<ProjectPath, string>();
  for (const collection of model.collections) {
    owners.set(entityFilePath(model, collection.id)!, collection.id);
  }
  for (const environment of model.environments) {
    owners.set(entityFilePath(model, environment.id)!, environment.id);
  }
  if (model.globals) owners.set(entityFilePath(model, GLOBALS_ENTITY_ID)!, GLOBALS_ENTITY_ID);
  return owners;
}
