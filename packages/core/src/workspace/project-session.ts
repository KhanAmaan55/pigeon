/**
 * One open project (docs/architecture.md §3.2): the base model (what the files say), drafts
 * saved in local state, in-memory edits on top, and change notifications. The UI
 * subscribes through `createProjectStore(session)`; nothing here knows about React.
 *
 * Change states (data-model.md §10): clean → *unsaved* (in memory) → *saved* (a draft in local
 * state) → clean again after Save for Commit or Discard.
 */

import type {
  ProjectEnvironment,
  ProjectEnvVariable,
  ProjectExample,
  ProjectReadResult,
} from '@pigeon/formats';
import {
  collectionPath,
  createEmptyProject,
  hasPostmanSuffix,
  isManagedPath,
  postmanFileKind,
  readProject,
  serializeProject,
  contentHash,
  readFilesConcurrently,
} from '@pigeon/formats';
import type {
  AppStateStore,
  HistoryStore,
  SecretStore,
  Platform,
  ProjectFileSystem,
  ProjectLocation,
  ProjectPath,
} from '@pigeon/platform';

import { ProjectHistory } from '../history/history';
import type { EditCommand } from './commands';
import type { CommitPlan, DiskState } from './commit-planner';
import { entityFilePath, entityHash, planCommit } from './commit-planner';
import type { Draft } from './drafts';
import { applyDrafts, createDraft, locateEntity } from './drafts';
import type { LocalProjectState } from './local-state';
import { LocalStateStore } from './local-state';
import {
  applyCommand,
  findExample,
  findItem,
  placementOf,
  GLOBALS_ENTITY_ID,
  replaceItem,
  touchedIds,
} from './commands';
import type {
  Collection,
  Folder,
  Problem,
  ProjectItem,
  ProjectModel,
  ProjectRequest,
} from '../model/project';
import { CookieJar } from '../cookies/jar';
import type { OAuthToken, OAuthTokenStore } from '../execution/auth/oauth2';

export type Unsubscribe = () => void;

export interface ItemLocation {
  item: ProjectItem;
  collection: Collection;
  /** Folders from the collection down to the item's parent. */
  ancestors: Folder[];
  /** The collection's file, which holds the item (`<collection>.postman_collection.json`). */
  file: ProjectPath;
}

export interface CommitResult {
  written: ProjectPath[];
  deleted: ProjectPath[];
  removedDirs: ProjectPath[];
}

/** A Save for Commit that failed part-way; drafts are intact and the base follows the disk. */
export class CommitError extends Error {
  override readonly name = 'CommitError';
  /** Files that could not be written, deleted or renamed. */
  readonly failed: ProjectPath[];
  constructor(
    message: string,
    readonly written: ProjectPath[],
    options: { cause?: unknown; failed?: ProjectPath[] } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.failed = options.failed ?? [];
  }
}

/** Why a file operation failed, in words (Node / Rust error codes and messages). */
export function describeFsFailure(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  const message = error instanceof Error ? error.message : String(error);
  if (
    code === 'EACCES' ||
    code === 'EPERM' ||
    /permission denied|access is denied/i.test(message)
  ) {
    return 'permission denied: is the file or its folder read-only?';
  }
  if (code === 'EBUSY' || /being used by another process|resource busy|locked/i.test(message)) {
    return 'the file is locked by another program';
  }
  if (code === 'EROFS' || /read-only file system/i.test(message)) return 'read-only file system';
  if (code === 'ENOSPC' || /no space left/i.test(message)) return 'the disk is full';
  return message;
}

function parentOf(path: ProjectPath): ProjectPath {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

function baseNameOf(path: ProjectPath): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** Where an entity stands (data-model.md §10); drafts carry their operation for badges. */
export type ChangeState = 'clean' | 'unsaved' | 'created' | 'updated' | 'deleted' | 'conflict';

/**
 * A draft that no longer fits the files (file-format.md §8): the entity's file changed on disk
 * since the draft was saved, or it was deleted on disk while a draft edits it.
 */
export interface Conflict {
  entityId: string;
  kind: Draft['ref']['kind'];
  name: string;
  reason: 'changed-on-disk' | 'deleted-on-disk';
  /** The entity's file (in the new files, or where it was). */
  path: ProjectPath | undefined;
}

/** How often the watcher looks at changed files at most (file-format.md §8). */
export const WATCH_DEBOUNCE_MS = 250;

export class ProjectSession {
  readonly location: ProjectLocation;
  readonly fs: ProjectFileSystem;
  #read: ProjectReadResult;
  /** Base model + drafts + in-memory edits. */
  #working: ProjectModel;
  /** Entities with in-memory (unsaved) edits. */
  readonly #unsaved = new Set<string>();
  /** Saved drafts by entity id. */
  readonly #drafts = new Map<string, Draft>();
  /** `#savedModel()`, cached until the drafts or the files change (edits check it). */
  #savedCache: ProjectModel | null = null;
  /** Drafts that couldn't be applied on load (entity or parent gone); kept until discarded. */
  #staleDrafts: Draft[] = [];
  readonly #local: LocalStateStore | undefined;
  /** Set when the local state was unreadable and was backed up (key name). */
  readonly localStateBackup: string | undefined;
  /** Drafts in conflict with the files, by entity id. */
  readonly #conflicts = new Map<string, Conflict>();
  /** Entities with unsaved edits whose file changed on disk ("Reload or keep editing?"). */
  readonly #externallyChanged = new Set<string>();
  /** Hashes of files this session wrote, so the watcher can ignore its own writes. */
  readonly #ownWrites = new Map<ProjectPath, string>();
  readonly #listeners = new Set<() => void>();

  private constructor(
    location: ProjectLocation,
    fs: ProjectFileSystem,
    read: ProjectReadResult,
    local?: { store: LocalStateStore; backedUpAs?: string },
  ) {
    this.location = location;
    this.fs = fs;
    this.#read = read;
    this.#working = read.model;
    this.#local = local?.store;
    this.localStateBackup = local?.backedUpAs;
    if (this.#local) this.#loadDrafts(this.#local.state.drafts);
    this.#detectConflicts();
  }

  /** Opens and reads a project. Rejects only when the folder can't be opened at all. */
  static async open(
    location: ProjectLocation,
    platform: Pick<Platform, 'openProjectFs'> & Partial<Pick<Platform, 'appState'>>,
  ): Promise<ProjectSession> {
    const fs = await platform.openProjectFs(location);
    return ProjectSession.fromFs(fs, platform.appState ? { appState: platform.appState } : {});
  }

  /**
   * With `appState`, drafts and UI state are loaded from and saved to local state under
   * `project:<localKey>` — the project id, or `<id>@<hash>` for a copy of a project that is
   * already known at another location (file-format.md §6).
   */
  static async fromFs(
    fs: ProjectFileSystem,
    opts: {
      appState?: AppStateStore;
      localKey?: (projectId: string) => string | Promise<string>;
      /** Where secret current values live; never local state or files. */
      secrets?: SecretStore;
      /** Local request history, kept under the same local key. */
      history?: HistoryStore;
    } = {},
  ): Promise<ProjectSession> {
    const read = await readProject(fs);
    const persistable = opts.appState !== undefined && read.model.id !== '' && !read.readOnly;
    const localKey = persistable
      ? await (opts.localKey?.(read.model.id) ?? read.model.id)
      : read.model.id;
    const local = persistable ? await LocalStateStore.load(opts.appState!, localKey) : undefined;
    const session = new ProjectSession(fs.root, fs, read, local);
    session.localKey = localKey;
    if (persistable && opts.secrets) await session.#loadSecrets(opts.secrets);
    if (persistable && opts.history) session.history = new ProjectHistory(opts.history, localKey);
    return session;
  }

  /** Secret current values by scope (loaded at open, written through `SecretStore`). */
  readonly #secretValues = new Map<string, Record<string, string>>();
  #secretStore: SecretStore | undefined;

  async #loadSecrets(store: SecretStore): Promise<void> {
    this.#secretStore = store;
    for (const [compound, value] of Object.entries(await store.getAll(this.localKey))) {
      const at = compound.indexOf(SECRET_KEY_SEPARATOR);
      if (at === -1) continue;
      const scope = compound.slice(0, at);
      this.#secretValues.set(scope, {
        ...this.#secretValues.get(scope),
        [compound.slice(at + 1)]: value,
      });
    }
  }

  /** Whether `key` in a scope (`env:<id>`, `collection:<id>`, `folder:<id>`, `globals`) is secret. */
  isSecretVariable(scope: string, key: string): boolean {
    return variablesOfScope(this.#working, scope).some(
      (v) => v.key === key && v.enabled && v.type === 'secret',
    );
  }

  /** Where secret current values are kept, for the UI's notices (`undefined` without one). */
  get secretBackend(): SecretStore['backend'] | undefined {
    return this.#secretStore?.backend;
  }

  /** Why the preferred secret backend is not in use (keychain fallback). */
  get secretStoreNotice(): string | undefined {
    return this.#secretStore?.notice;
  }

  /**
   * "Forget all secrets for this project": every secret current value and OAuth token
   * of this project, from memory and from the secret store (keychain entries included).
   */
  async forgetSecrets(): Promise<void> {
    this.#secretValues.clear();
    this.#emit();
    await this.#secretStore?.clear(this.localKey);
  }

  /** Key of this project's local state (and transport pool): the id, or `<id>@<hash>`. */
  localKey = '';

  /** This project's request history; `null` without local state (read-only, tests). */
  history: ProjectHistory | null = null;

  #loadDrafts(drafts: readonly Draft[]): void {
    const { model, stale } = applyDrafts(this.#read.model, drafts);
    this.#working = model;
    this.#staleDrafts = stale;
    this.#drafts.clear();
    for (const draft of drafts) if (!stale.includes(draft)) this.#drafts.set(draft.ref.id, draft);
    this.#savedCache = null;
  }

  /** Local UI state of this project (tabs, layout, …); `undefined` without local state. */
  get localState(): Readonly<LocalProjectState> | undefined {
    return this.#local?.state;
  }

  #cookieJar: CookieJar | undefined;

  /** This project's cookie jar, loaded from local state; never in project files. */
  get cookieJar(): CookieJar {
    this.#cookieJar ??= new CookieJar(this.#local?.state.cookies ?? []);
    return this.#cookieJar;
  }

  /**
   * OAuth 2.0 tokens of this project, kept in the secret store under the `oauth2`
   * scope: never in project files, exports or local state.
   */
  readonly oauthTokens: OAuthTokenStore = {
    get: (key) => {
      const raw = this.#secretValues.get(OAUTH_SCOPE)?.[key];
      if (raw === undefined) return undefined;
      try {
        return JSON.parse(raw) as OAuthToken;
      } catch {
        return undefined;
      }
    },
    set: (key, token) => {
      this.#setSecretValue(
        OAUTH_SCOPE,
        key,
        token === undefined ? undefined : JSON.stringify(token),
      );
      this.#emit();
    },
  };

  /** Saves the cookie jar to local state (after a response stored cookies, or an edit). */
  saveCookies(): void {
    void this.#local?.update({ cookies: this.cookieJar.toJSON() });
    this.#emit();
  }

  /** Stores UI state (debounced). */
  updateLocalState(patch: Partial<LocalProjectState>): void {
    void this.#local?.update(patch);
  }

  /** The selected environment, if it still exists; `null` = No environment. */
  get selectedEnvironmentId(): string | null {
    const id = this.#local?.state.selectedEnvironmentId ?? null;
    return id && this.#working.environments.some((e) => e.id === id) ? id : null;
  }

  selectEnvironment(id: string | null): void {
    void this.#local?.update({ selectedEnvironmentId: id }, { immediate: true });
    this.#emit();
  }

  /** Current values of a scope (`env:<id>`, `collection:<id>`, `globals`): local only, never drafts. */
  currentValues(scope: string): Readonly<Record<string, string>> {
    const plain = this.#local?.state.currentValues?.[scope];
    const secret = this.#secretValues.get(scope);
    return secret ? { ...plain, ...secret } : (plain ?? {});
  }

  /** Every scope's current values (plain and secret), for the UI. */
  allCurrentValues(): Record<string, Record<string, string>> {
    const all: Record<string, Record<string, string>> = { ...this.#local?.state.currentValues };
    for (const [scope, values] of this.#secretValues) all[scope] = { ...all[scope], ...values };
    return all;
  }

  /**
   * Sets (or with `undefined` clears) a current value; written at once, never to files. Secret
   * variables' values go to the `SecretStore`, never to local state (file-format.md §7).
   */
  setCurrentValue(scope: string, key: string, value: string | undefined): void {
    if (this.isSecretVariable(scope, key)) {
      this.#setSecretValue(scope, key, value);
      this.#setPlainValue(scope, key, undefined);
    } else {
      this.#setPlainValue(scope, key, value);
    }
    this.#emit();
  }

  /**
   * Adds the variables of `keys` that `scope` (`env:<id>`, `collection:<id>`, `globals`) does not
   * have, with empty shared values. Saved right away (as a draft) unless the scope's owner has
   * other unsaved edits, which stay the user's to save.
   */
  addMissingVariables(scope: string, keys: readonly string[]): void {
    if (this.readOnly) return;
    const values = variablesOfScope(this.#working, scope);
    const missing = keys.filter((key) => !values.some((v) => v.key === key));
    if (missing.length === 0) return;
    const next = [
      ...values,
      ...missing.map((key) => ({ key, value: '', type: 'default', enabled: true })),
    ];
    const [kind = '', ...rest] = scope.split(':');
    const id = kind === 'globals' ? GLOBALS_ENTITY_ID : rest.join(':');
    const hadUnsaved = this.isUnsaved(id);
    try {
      if (kind === 'globals') this.apply({ type: 'setGlobals', values: next });
      else if (kind === 'env') this.apply({ type: 'setEnvironmentValues', id, values: next });
      else this.apply({ type: 'setContainerVariables', id, values: next });
    } catch {
      // The scope was deleted during the send, or its file is broken: nowhere to add them.
      return;
    }
    // A failed save leaves the edit unsaved, so nothing is lost.
    if (!hadUnsaved && this.#local) void this.save([id]).catch(() => undefined);
  }

  #setPlainValue(scope: string, key: string, value: string | undefined): void {
    const all = { ...this.#local?.state.currentValues };
    const values = { ...all[scope] };
    if (value === undefined && !(key in values)) return;
    if (value === undefined) delete values[key];
    else values[key] = value;
    if (Object.keys(values).length === 0) delete all[scope];
    else all[scope] = values;
    void this.#local?.update({ currentValues: all }, { immediate: true });
  }

  #setSecretValue(scope: string, key: string, value: string | undefined): void {
    const values = { ...this.#secretValues.get(scope) };
    if (value === undefined && !(key in values)) return;
    if (value === undefined) delete values[key];
    else values[key] = value;
    if (Object.keys(values).length === 0) this.#secretValues.delete(scope);
    else this.#secretValues.set(scope, values);
    const compound = `${scope}${SECRET_KEY_SEPARATOR}${key}`;
    if (value === undefined) void this.#secretStore?.delete(this.localKey, compound);
    else void this.#secretStore?.set(this.localKey, compound, value);
  }

  /** "Reset current values": back to the shared values (secret ones included). */
  resetCurrentValues(scope: string): void {
    const all = { ...this.#local?.state.currentValues };
    delete all[scope];
    void this.#local?.update({ currentValues: all }, { immediate: true });
    for (const key of Object.keys(this.#secretValues.get(scope) ?? {})) {
      this.#setSecretValue(scope, key, undefined);
    }
    this.#emit();
  }

  /** After a variable's type changed, its current value moves to the matching store. */
  #migrateCurrentValues(scope: string): void {
    for (const [key, value] of Object.entries(this.#local?.state.currentValues?.[scope] ?? {})) {
      if (this.isSecretVariable(scope, key)) {
        this.#setSecretValue(scope, key, value);
        this.#setPlainValue(scope, key, undefined);
      }
    }
    for (const [key, value] of Object.entries(this.#secretValues.get(scope) ?? {})) {
      if (!this.isSecretVariable(scope, key)) {
        this.#setPlainValue(scope, key, value);
        this.#setSecretValue(scope, key, undefined);
      }
    }
  }

  /**
   * "Persist current as shared": copies an environment's current values into its shared values
   * as an unsaved edit (to be saved / committed like any change) and clears the current values.
   */
  persistCurrentAsShared(environmentId: string): void {
    const environment = this.#working.environments.find((e) => e.id === environmentId);
    if (!environment) return;
    const scope = `env:${environmentId}`;
    const current = this.currentValues(scope);
    const values = environment.values.map((v) =>
      v.key in current ? { ...v, value: current[v.key]! } : v,
    );
    this.apply({ type: 'setEnvironmentValues', id: environmentId, values });
    this.resetCurrentValues(scope);
  }

  /** Writes pending UI state now (e.g. before the project closes). */
  flushLocalState(): Promise<void> {
    return this.#local?.flush() ?? Promise.resolve();
  }

  get id(): string {
    return this.#read.model.id;
  }

  get name(): string {
    return this.#read.model.name;
  }

  get problems(): readonly Problem[] {
    return this.#read.problems;
  }

  /** Newer format version, or an unusable `pigeon.json`. */
  get readOnly(): boolean {
    return this.#read.readOnly;
  }

  /** sha-256 per managed file as last read. */
  get fileHashes(): ReadonlyMap<ProjectPath, { hash: string }> {
    return this.#read.files;
  }

  /** What the files on disk say. */
  getBaseModel(): ProjectModel {
    return this.#read.model;
  }

  /** What the UI shows: base + in-memory edits (+ drafts). */
  getWorkingModel(): ProjectModel {
    return this.#working;
  }

  /**
   * Applies an in-memory edit; the entity becomes *unsaved*, or stops being unsaved when the
   * edit brings it back to its saved version (renaming back, retyping the old URL).
   * Throws for read-only projects.
   */
  apply(command: EditCommand): void {
    if (this.readOnly) throw new Error('This project is read-only.');
    const touched = touchedIds(this.#working, command);
    this.#working = applyCommand(this.#working, command);
    const saved = this.#savedModel();
    for (const id of touched) {
      if (createDraft(saved, this.#working, id, () => null) === null) this.#unsaved.delete(id);
      else this.#unsaved.add(id);
    }
    const scope = variableScopeOf(this.#working, command);
    if (scope) this.#migrateCurrentValues(scope);
    this.#emit();
  }

  isUnsaved(id: string): boolean {
    return this.#unsaved.has(id);
  }

  unsavedIds(): string[] {
    return [...this.#unsaved];
  }

  /** Drops the in-memory edits of `id`: the entity goes back to its saved draft, or its file. */
  discardUnsaved(id: string): void {
    if (!this.#unsaved.delete(id)) return;
    this.#working = restoreFromBase(this.#working, this.#savedModel(), id);
    this.#emit();
  }

  get drafts(): readonly Draft[] {
    return [...this.#drafts.values()];
  }

  get staleDrafts(): readonly Draft[] {
    return this.#staleDrafts;
  }

  changeState(id: string): ChangeState {
    if (this.#conflicts.has(id)) return 'conflict';
    if (this.#unsaved.has(id)) return 'unsaved';
    const draft = this.#drafts.get(id);
    if (!draft) return 'clean';
    return draft.op === 'create' ? 'created' : draft.op === 'delete' ? 'deleted' : 'updated';
  }

  /** Entities deleted by a saved draft, as the files still have them (for the explorer). */
  deletedEntities(): Array<{
    id: string;
    name: string;
    kind: Exclude<Draft['ref']['kind'], 'environment' | 'globals'>;
    parentId: string | null;
    method?: string;
  }> {
    const deleted = [];
    for (const draft of this.#drafts.values()) {
      if (draft.op !== 'delete' || draft.ref.kind === 'environment') continue;
      const found = locateEntity(this.#read.model, draft.ref.id);
      if (!found) continue;
      deleted.push({
        id: draft.ref.id,
        name: found.entity.name,
        kind: found.entity.kind,
        parentId: found.parentId,
        ...(found.entity.kind === 'request' ? { method: found.entity.method } : {}),
      });
    }
    return deleted;
  }

  /**
   * **Save** (file-format.md §5): turns the in-memory edits of `ids` (default: all) into drafts
   * in local state. New containers an entity lives in are saved with it. Project files don't
   * change.
   */
  async save(ids?: readonly string[]): Promise<void> {
    if (!this.#local) throw new Error('This project has no local state to save to.');
    const targets = new Set(ids ?? this.#unsaved);
    // Structural prerequisites: unsaved parents of created or moved entities.
    for (const id of [...targets]) {
      let parent = locateEntity(this.#working, id)?.parentId;
      while (parent && this.#unsaved.has(parent)) {
        targets.add(parent);
        parent = locateEntity(this.#working, parent)?.parentId;
      }
    }
    const now = new Date().toISOString();
    const changed: Array<{ id: string; before?: Draft; after?: Draft; wasUnsaved: boolean }> = [];
    for (const id of targets) {
      if (!this.#unsaved.has(id) && ids !== undefined && !this.#drafts.has(id)) continue;
      const draft = createDraft(
        this.#read.model,
        this.#working,
        id,
        (entityId) => this.#baseHash(entityId),
        now,
      );
      const before = this.#drafts.get(id);
      if (draft) this.#drafts.set(id, draft);
      else this.#drafts.delete(id);
      this.#savedCache = null;
      const wasUnsaved = this.#unsaved.delete(id);
      changed.push({
        id,
        ...(before ? { before } : {}),
        ...(draft ? { after: draft } : {}),
        wasUnsaved,
      });
    }
    try {
      await this.#persistDrafts();
    } catch (error) {
      // Nothing was saved: the edits stay unsaved and their drafts as they were, so Save can be
      // tried again. Drafts that changed since (another save, a discard) are not this save's.
      for (const { id, before, after, wasUnsaved } of changed) {
        if (this.#drafts.get(id) !== after) continue;
        if (before) this.#drafts.set(id, before);
        else this.#drafts.delete(id);
        if (wasUnsaved) this.#unsaved.add(id);
      }
      this.#savedCache = null;
      void this.#local?.update({ drafts: [...this.#drafts.values(), ...this.#staleDrafts] });
      this.#emit();
      throw error;
    }
    this.#emit();
  }

  /** Drops the draft and any unsaved edits of `id`: the entity is back to its file version. */
  async discard(id: string): Promise<void> {
    const created =
      this.#drafts.get(id)?.op === 'create' ||
      (!locateEntity(this.#read.model, id) && !!locateEntity(this.#working, id));
    // Discarding a new container discards what was created inside it too.
    const ids = created ? [id, ...descendantIds(this.#working, id)] : [id];
    for (const each of ids) {
      this.#drafts.delete(each);
      this.#savedCache = null;
      this.#unsaved.delete(each);
      this.#conflicts.delete(each);
      this.#externallyChanged.delete(each);
    }
    this.#staleDrafts = this.#staleDrafts.filter((draft) => !ids.includes(draft.ref.id));
    this.#working = restoreFromBase(this.#working, this.#read.model, id);
    await this.#persistDrafts();
    this.#emit();
  }

  /**
   * Plans Save for Commit of `ids` (default: every draft) against what is on disk now
   * (file-format.md §5.1). Unsaved edits are not included: save them first.
   */
  async planCommit(ids?: readonly string[]): Promise<CommitPlan> {
    return this.#plan([...this.#drafts.values()], ids);
  }

  /**
   * Like `planCommit`, but as if the unsaved edits of `ids` (default: all) were saved first;
   * nothing is saved. For previews in Pending Changes.
   */
  async previewCommit(ids?: readonly string[]): Promise<CommitPlan> {
    const drafts = new Map(this.#drafts);
    for (const id of ids ?? this.unsavedIds()) {
      if (!this.#unsaved.has(id)) continue;
      const draft = createDraft(this.#read.model, this.#working, id, (e) => this.#baseHash(e));
      if (draft) drafts.set(id, draft);
      else drafts.delete(id);
    }
    // Unsaved parents are prerequisites too (as in `save`).
    for (const id of ids ?? []) {
      let parent = locateEntity(this.#working, id)?.parentId;
      while (parent && this.#unsaved.has(parent)) {
        const draft = createDraft(this.#read.model, this.#working, parent, (e) =>
          this.#baseHash(e),
        );
        if (draft) drafts.set(parent, draft);
        parent = locateEntity(this.#working, parent)?.parentId;
      }
    }
    return this.#plan([...drafts.values()], ids);
  }

  async #plan(drafts: Draft[], ids?: readonly string[]): Promise<CommitPlan> {
    // Conflicts are judged on the entities as the files have them now.
    await this.checkForChanges();
    const brokenPaths = new Set(
      this.#read.problems.filter((p) => p.severity === 'error').map((p) => p.path),
    );
    const plan = await planCommit({
      base: this.#read.model,
      drafts,
      ...(ids ? { selection: ids } : {}),
      disk: await this.scanDisk(),
      knownPaths: new Set(this.#read.files.keys()),
      brokenPaths,
      hash: (bytes, path) => contentHash(path, bytes),
    });
    return { ...plan, warnings: [...plan.warnings, ...longPathWarnings(this.fs.root, plan)] };
  }

  /** Project files at the top of the folder (path → content hash). */
  async scanDisk(): Promise<DiskState> {
    const disk = new Map<ProjectPath, string | null>();
    const managed = (await this.fs.list(''))
      .filter((entry) => entry.kind === 'file' && isManagedPath(entry.path))
      .map((entry) => entry.path);
    // In parallel: sequential reads are slow through browser folder handles.
    const bytes = await readFilesConcurrently(this.fs, managed);
    for (const [i, path] of managed.entries()) disk.set(path, await contentHash(path, bytes[i]!));
    return disk;
  }

  /**
   * Applies a plan: case-only renames, writes (atomically, per file), deletes, then removes empty
   * directories. A file that fails (read-only, locked, …) doesn't stop the others: the drafts of
   * the entities whose files all landed are done, the others stay, and the error lists the files
   * that failed and why. The base follows the disk either way.
   */
  async commit(plan: CommitPlan): Promise<CommitResult> {
    if (this.readOnly) throw new Error('This project is read-only.');
    const written: ProjectPath[] = [];
    const deleted: ProjectPath[] = [];
    const failures: Array<{ path: ProjectPath; error: unknown }> = [];
    const { deletes, failed } = await this.#renameCaseOnly(plan);
    failures.push(...failed);
    for (const write of plan.writes) {
      try {
        await this.fs.writeFileAtomic(write.path, write.bytes);
        this.#ownWrites.set(write.path, await contentHash(write.path, write.bytes));
        written.push(write.path);
      } catch (error) {
        failures.push({ path: write.path, error });
      }
    }
    for (const path of deletes) {
      try {
        if (await this.fs.exists(path)) await this.fs.remove(path);
        this.#ownWrites.delete(path);
        deleted.push(path);
      } catch (error) {
        failures.push({ path, error });
      }
    }
    const removedDirs: ProjectPath[] = [];
    for (const dir of plan.rmdirs) {
      try {
        await this.fs.remove(dir);
        removedDirs.push(dir);
      } catch {
        // Not empty after all (a file appeared, or a delete failed) or already gone: keep it.
      }
    }
    // Drafts of entities whose file failed stay (a collection's file holds all its entities).
    const failedPaths = new Set(failures.map((failure) => failure.path));
    const base = this.#read.model;
    const done = plan.entityIds.filter(
      (id) =>
        ![entityFilePath(plan.model, id), entityFilePath(base, id)].some(
          (path) => path !== undefined && failedPaths.has(path),
        ),
    );
    for (const id of done) this.#drafts.delete(id);
    this.#savedCache = null;
    await this.reload();
    await this.#persistDrafts();
    if (failures.length > 0) {
      const total = plan.writes.length + plan.deletes.length;
      throw new CommitError(
        `Save for Commit could not change ${failures.length} of ${total} files: ${failures
          .map((failure) => `${failure.path} (${describeFsFailure(failure.error)})`)
          .join('; ')}. The other files were written; the drafts of what failed are kept.`,
        written,
        { cause: failures[0]!.error, failed: failures.map((failure) => failure.path) },
      );
    }
    return { written, deleted, removedDirs };
  }

  /**
   * Deletes whose path differs from a write only in case (an entity renamed from `Admin` to
   * `admin`) are renames on a case-insensitive disk: writing `admin/x` and deleting `Admin/x`
   * would delete the new file. The differing directory or file is renamed through a temporary
   * name instead (`Admin → .Admin.pigeon-case-… → admin`), and those deletes are dropped.
   */
  async #renameCaseOnly(
    plan: CommitPlan,
  ): Promise<{ deletes: ProjectPath[]; failed: Array<{ path: ProjectPath; error: unknown }> }> {
    const writes = new Map(plan.writes.map((write) => [write.path.toLowerCase(), write.path]));
    const renames = new Map<ProjectPath, ProjectPath>();
    const skipped = new Set<ProjectPath>();
    for (const from of plan.deletes) {
      const to = writes.get(from.toLowerCase());
      if (to === undefined || to === from) continue;
      skipped.add(from);
      const a = from.split('/');
      const b = to.split('/');
      const index = a.findIndex((segment, i) => segment !== b[i]);
      renames.set(a.slice(0, index + 1).join('/'), b.slice(0, index + 1).join('/'));
    }
    const failed: Array<{ path: ProjectPath; error: unknown }> = [];
    const done: Array<[ProjectPath, ProjectPath]> = [];
    const ordered = [...renames].sort(([a], [b]) => a.split('/').length - b.split('/').length);
    for (const [original, to] of ordered) {
      // A shallower rename already moved this path's parent.
      const moved = done.find(([f]) => original.startsWith(`${f}/`));
      const from = moved ? `${moved[1]}${original.slice(moved[0].length)}` : original;
      try {
        if (await this.fs.exists(from)) {
          const name = baseNameOf(from);
          const temp = `${parentOf(from)}${parentOf(from) ? '/' : ''}.${name}.pigeon-case-${crypto.randomUUID().slice(0, 8)}`;
          await this.fs.rename(from, temp);
          await this.fs.rename(temp, to);
        }
        done.push([original, to]);
      } catch (error) {
        failed.push({ path: from, error });
      }
    }
    return { deletes: plan.deletes.filter((path) => !skipped.has(path)), failed };
  }

  /** Save (if needed) and Save for Commit of `ids` (default: everything), in one step. */
  async saveForCommit(
    ids?: readonly string[],
  ): Promise<{ plan: CommitPlan; result: CommitResult }> {
    const unsaved = (ids ?? this.unsavedIds()).filter((id) => this.#unsaved.has(id));
    if (unsaved.length > 0) await this.save(unsaved);
    const plan = await this.planCommit(ids);
    const result = await this.commit(plan);
    return { plan, result };
  }

  /** True when `path` was last written by this session with exactly `hash`. */
  isOwnWrite(path: ProjectPath, hash: string): boolean {
    return this.#ownWrites.get(path) === hash;
  }

  /** The model with saved drafts only (no in-memory edits). */
  #savedModel(): ProjectModel {
    this.#savedCache ??= applyDrafts(this.#read.model, [...this.#drafts.values()]).model;
    return this.#savedCache;
  }

  #baseHash(id: string): string | null {
    return entityHash(this.#read.model, id);
  }

  async #persistDrafts(): Promise<void> {
    await this.#local?.update(
      { drafts: [...this.#drafts.values(), ...this.#staleDrafts] },
      { immediate: true },
    );
  }

  /** Problems reported for one file. */
  problemsFor(path: ProjectPath): Problem[] {
    return this.#read.problems.filter((problem) => problem.path === path);
  }

  findEnvironment(id: string): ProjectEnvironment | undefined {
    return this.getWorkingModel().environments.find((e) => e.id === id);
  }

  /** An example and its request in the working model. */
  findExample(id: string): { request: ProjectRequest; example: ProjectExample } | undefined {
    return findExample(this.getWorkingModel(), id);
  }

  findRequest(id: string): ProjectRequest | undefined {
    const found = this.locate(id)?.item;
    return found?.kind === 'request' ? found : undefined;
  }

  /** Where an item lives in the working model, or `undefined`. */
  locate(id: string): ItemLocation | undefined {
    for (const collection of this.getWorkingModel().collections) {
      const found = locateIn(collection.children, id, collectionPath(collection.fileKey), []);
      if (found) return { ...found, collection };
    }
    return undefined;
  }

  /** The file an entity is stored in, in the working model (its collection's, for items). */
  itemFilePath(id: string): ProjectPath | undefined {
    return filePathIn(this.getWorkingModel(), id);
  }

  /**
   * Re-reads the files (file-format.md §8): drafts and unsaved edits stay on top of the new
   * base; drafts whose file changed become conflicts; unsaved entities whose file changed are
   * flagged for "Reload or keep editing?".
   */
  async reload(): Promise<void> {
    const previousBase = this.#read.model;
    this.#read = await readProject(this.fs);
    this.#savedCache = null;
    const before = this.#working;
    this.#loadDrafts([...this.#drafts.values(), ...this.#staleDrafts]);
    let working = this.#working;
    for (const id of [...this.#unsaved]) {
      const edited = findItem(before, id);
      if (!edited || !findItem(working, id)) {
        this.#unsaved.delete(id);
        this.#externallyChanged.delete(id);
        continue;
      }
      working = replaceItem(working, id, (item) => keepChildren(edited, item));
      const oldFile = locateEntity(previousBase, id)?.entity;
      const newFile = locateEntity(this.#read.model, id)?.entity;
      if (JSON.stringify(withoutChildren(oldFile)) !== JSON.stringify(withoutChildren(newFile))) {
        this.#externallyChanged.add(id);
      }
    }
    this.#working = working;
    this.#detectConflicts();
    this.#emit();
  }

  get conflicts(): readonly Conflict[] {
    return [...this.#conflicts.values()];
  }

  conflictOf(id: string): Conflict | undefined {
    return this.#conflicts.get(id);
  }

  /**
   * Resolves a conflict: `mine` keeps the draft and rebases it on the new file (a draft on a
   * file deleted on disk becomes a create), `theirs` drops the draft (the file wins).
   */
  async resolveConflict(id: string, choice: 'mine' | 'theirs'): Promise<void> {
    const conflict = this.#conflicts.get(id);
    if (!conflict) return;
    if (choice === 'theirs') {
      this.#conflicts.delete(id);
      await this.discard(id);
      return;
    }
    const draft = this.#drafts.get(id) ?? this.#staleDrafts.find((d) => d.ref.id === id);
    if (!draft) return;
    const rebased: Draft =
      conflict.reason === 'deleted-on-disk'
        ? { ...draft, op: draft.op === 'delete' ? 'delete' : 'create', baseHash: null }
        : { ...draft, baseHash: this.#baseHash(id) };
    this.#staleDrafts = this.#staleDrafts.filter((d) => d.ref.id !== id);
    this.#drafts.set(id, rebased);
    this.#savedCache = null;
    const before = this.#working;
    this.#loadDrafts([...this.#drafts.values(), ...this.#staleDrafts]);
    this.#working = reapplyUnsaved(this.#working, before, this.#unsaved);
    this.#detectConflicts();
    await this.#persistDrafts();
    this.#emit();
  }

  /** File text on disk vs what the draft would write, for "Compare" (empty when missing). */
  async conflictTexts(
    id: string,
  ): Promise<{ theirs: string; mine: string; path: ProjectPath | undefined }> {
    const conflict = this.#conflicts.get(id);
    const draft = this.#drafts.get(id) ?? this.#staleDrafts.find((d) => d.ref.id === id);
    const mineModel = draft
      ? applyDrafts(this.#read.model, [
          conflict?.reason === 'deleted-on-disk' ? { ...draft, op: 'create' } : draft,
        ]).model
      : this.#read.model;
    const minePath = filePathIn(mineModel, id);
    const bytes = minePath ? serializeProject(mineModel).get(minePath) : undefined;
    const path = conflict?.path ?? minePath;
    const theirs = path && (await this.fs.exists(path)) ? await this.fs.readText(path) : '';
    return { theirs, mine: bytes ? new TextDecoder().decode(bytes) : '', path };
  }

  /** Unsaved entities whose file changed on disk since they were edited. */
  externallyChanged(): string[] {
    return [...this.#externallyChanged];
  }

  /** "Keep editing": the unsaved edits stay; the notice goes away. */
  keepEditing(id: string): void {
    if (this.#externallyChanged.delete(id)) this.#emit();
  }

  /** "Reload": drops the unsaved edits of `id` in favour of the new file (or its draft). */
  reloadEntity(id: string): void {
    this.#externallyChanged.delete(id);
    this.discardUnsaved(id);
    this.#emit();
  }

  /**
   * Compares managed files on disk with what was read (hashes; watcher events are only hints)
   * and reloads when they differ. Returns whether anything changed.
   */
  async checkForChanges(): Promise<boolean> {
    const disk = await this.scanDisk();
    const known = this.#read.files;
    let changed = false;
    for (const [path, hash] of disk) {
      if (hash !== null && known.get(path)?.hash !== hash) changed = true;
    }
    for (const path of known.keys()) if (!disk.has(path) && isManagedPath(path)) changed = true;
    if (changed) await this.reload();
    return changed;
  }

  /**
   * Watches the project folder when the filesystem can (`capabilities.fileWatch`): events are
   * coalesced for `WATCH_DEBOUNCE_MS` (a branch switch produces hundreds), then verified by
   * hash. Returns `null` when watching isn't available.
   */
  watch(onError?: (error: unknown) => void): Unsubscribe | null {
    if (!this.fs.watch) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running: Promise<unknown> = Promise.resolve();
    const unsubscribe = this.fs.watch((events) => {
      if (!events.some((event) => isManagedPath(event.path))) return;
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        running = running
          .then(() => this.checkForChanges())
          .catch((error: unknown) => onError?.(error));
      }, WATCH_DEBOUNCE_MS);
    });
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      unsubscribe();
    };
  }

  #detectConflicts(): void {
    this.#conflicts.clear();
    const base = this.#read.model;
    for (const draft of [...this.#drafts.values(), ...this.#staleDrafts]) {
      if (draft.op === 'create' || !draft.baseHash) continue;
      const environment = base.environments.find((e) => e.id === draft.ref.id);
      const found =
        locateEntity(base, draft.ref.id) ?? (environment ? { entity: environment } : undefined);
      const name =
        found?.entity.name ??
        (typeof draft.data?.['name'] === 'string' ? draft.data['name'] : draft.ref.id);
      if (!found) {
        if (draft.op === 'update') {
          this.#conflicts.set(draft.ref.id, {
            entityId: draft.ref.id,
            kind: draft.ref.kind,
            name,
            reason: 'deleted-on-disk',
            path: undefined,
          });
        }
        continue;
      }
      const path = filePathIn(base, draft.ref.id);
      if (entityHash(base, draft.ref.id) !== draft.baseHash) {
        this.#conflicts.set(draft.ref.id, {
          entityId: draft.ref.id,
          kind: draft.ref.kind,
          name,
          reason: 'changed-on-disk',
          path,
        });
      }
    }
  }

  onChange(listener: () => void): Unsubscribe {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}

/**
 * `working` with entity `id` back to its file version: an edited entity takes the base fields
 * (keeping its current children), a created one disappears, a deleted one returns to its old
 * place when that container still exists.
 */
function restoreFromBase(working: ProjectModel, base: ProjectModel, id: string): ProjectModel {
  if (id === GLOBALS_ENTITY_ID) {
    const { globals: _globals, ...rest } = working;
    return base.globals ? { ...rest, globals: base.globals } : rest;
  }
  const baseEnvironment = base.environments.find((e) => e.id === id);
  if (baseEnvironment || working.environments.some((e) => e.id === id)) {
    const others = working.environments.filter((e) => e.id !== id);
    const environments = baseEnvironment ? [...others, baseEnvironment] : others;
    return {
      ...working,
      environments: environments.sort((a, b) =>
        a.fileKey < b.fileKey ? -1 : a.fileKey > b.fileKey ? 1 : 0,
      ),
    };
  }
  const baseCollection = base.collections.find((c) => c.id === id);
  const workingCollection = working.collections.find((c) => c.id === id);
  if (baseCollection || workingCollection) {
    if (!baseCollection)
      return { ...working, collections: working.collections.filter((c) => c.id !== id) };
    if (!workingCollection) {
      const index = base.collections.indexOf(baseCollection);
      const collections = [...working.collections];
      collections.splice(Math.min(index, collections.length), 0, baseCollection);
      return { ...working, collections };
    }
    return {
      ...working,
      collections: working.collections.map((c) =>
        c.id === id ? { ...baseCollection, children: c.children } : c,
      ),
    };
  }
  const baseItem = findItem(base, id);
  const current = findItem(working, id);
  if (current) {
    return replaceItem(working, id, (item) =>
      baseItem && baseItem.kind === item.kind ? keepChildren(baseItem, item) : null,
    );
  }
  const placement = baseItem ? placementOf(base, id) : undefined;
  if (!baseItem || !placement?.parentId) return working;
  const parentId = placement.parentId;
  const parentCollection = working.collections.find((c) => c.id === parentId);
  const insert = <T extends { children: ProjectItem[] }>(container: T): T => {
    const children = [...container.children];
    children.splice(Math.min(placement.index, children.length), 0, baseItem);
    return { ...container, children };
  };
  if (parentCollection) {
    return {
      ...working,
      collections: working.collections.map((c) => (c === parentCollection ? insert(c) : c)),
    };
  }
  if (findItem(working, parentId)?.kind !== 'folder') return working;
  return replaceItem(working, parentId, (folder) =>
    folder.kind === 'folder' ? insert(folder) : folder,
  );
}

/** Separates scope and variable key in `SecretStore` keys (`env:<id>\0token`). */
export const SECRET_KEY_SEPARATOR = '\u0000';
/** Secret-store scope of OAuth 2.0 tokens. */
const OAUTH_SCOPE = 'oauth2';

/** The variables of a scope key in `model`. */
function variablesOfScope(model: ProjectModel, scope: string): readonly ProjectEnvVariable[] {
  if (scope === 'globals') return model.globals?.values ?? [];
  const [kind, id] = [scope.slice(0, scope.indexOf(':')), scope.slice(scope.indexOf(':') + 1)];
  if (kind === 'env') return model.environments.find((e) => e.id === id)?.values ?? [];
  if (kind === 'collection') return model.collections.find((c) => c.id === id)?.variables ?? [];
  if (kind === 'folder') {
    const folder = findItem(model, id);
    return folder?.kind === 'folder' ? folder.variables : [];
  }
  return [];
}

/** The variable scope a command edits, if any. */
function variableScopeOf(model: ProjectModel, command: EditCommand): string | undefined {
  switch (command.type) {
    case 'setEnvironmentValues':
      return `env:${command.id}`;
    case 'setGlobals':
      return 'globals';
    case 'setContainerVariables':
      return model.collections.some((c) => c.id === command.id)
        ? `collection:${command.id}`
        : `folder:${command.id}`;
    default:
      return undefined;
  }
}

/** The file of a collection, folder, request, environment or the globals in `model`. */
function filePathIn(model: ProjectModel, id: string): ProjectPath | undefined {
  return entityFilePath(model, id);
}

function descendantIds(model: ProjectModel, id: string): string[] {
  const entity = locateEntity(model, id)?.entity;
  if (!entity || entity.kind === 'request') return [];
  const ids: string[] = [];
  const walk = (items: readonly ProjectItem[]) => {
    for (const item of items) {
      ids.push(item.id);
      if (item.kind === 'folder') walk(item.children);
    }
  };
  walk(entity.children);
  return ids;
}

function withoutChildren(entity: Collection | ProjectItem | undefined): unknown {
  if (!entity || entity.kind === 'request') return entity;
  const { children: _children, ...rest } = entity;
  return rest;
}

/** `model` with the unsaved edits of `ids` (taken from `edited`) re-applied. */
function reapplyUnsaved(
  model: ProjectModel,
  edited: ProjectModel,
  ids: ReadonlySet<string>,
): ProjectModel {
  let working = model;
  for (const id of ids) {
    const item = findItem(edited, id);
    if (item && findItem(working, id))
      working = replaceItem(working, id, (current) => keepChildren(item, current));
  }
  return working;
}

/** `entity` with the children of `current` (folder edits never carry their children). */
function keepChildren(entity: ProjectItem, current: ProjectItem): ProjectItem {
  return entity.kind === 'folder' && current.kind === 'folder'
    ? { ...entity, children: current.children }
    : entity;
}

function locateIn(
  items: readonly ProjectItem[],
  id: string,
  file: ProjectPath,
  ancestors: Folder[],
): Omit<ItemLocation, 'collection'> | undefined {
  for (const item of items) {
    if (item.id === id) return { item, ancestors, file };
    if (item.kind === 'folder') {
      const found = locateIn(item.children, id, file, [...ancestors, item]);
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * True when the folder already holds a project: a Postman collection, environment or globals
 * file at its top level (file-format.md §1).
 */
export async function isPigeonProject(fs: ProjectFileSystem): Promise<boolean> {
  const candidates = (await fs.list(''))
    .filter((entry) => entry.kind === 'file' && isManagedPath(entry.path))
    .map((entry) => entry.path);
  if (candidates.some(hasPostmanSuffix)) return true;
  // Postman files saved under other names (`TravelVIP.postman.json`): look inside.
  for (const path of candidates) {
    try {
      if (postmanFileKind(path, await fs.readFile(path))) return true;
    } catch {
      // unreadable: not evidence either way
    }
  }
  return false;
}

/**
 * Turns a folder into a project: one empty collection named `name`, written as
 * `<name>.postman_collection.json` (nothing else is created).
 */
export async function initializeProject(fs: ProjectFileSystem, name: string): Promise<void> {
  const { files } = createEmptyProject(name);
  for (const [path, bytes] of files) {
    if (await fs.exists(path)) continue;
    await fs.writeFileAtomic(path, bytes);
  }
}

/** Windows' MAX_PATH is 260; beyond this many characters Pigeon warns (platform.md §5.3). */
export const LONG_PATH_LIMIT = 240;

/**
 * One warning when planned writes have full paths (project root included) longer than
 * `LONG_PATH_LIMIT`, naming the longest. The writes are still attempted.
 */
export function longPathWarnings(
  root: ProjectLocation,
  plan: Pick<CommitPlan, 'writes'>,
): string[] {
  if (root.kind !== 'native') return [];
  const base = root.absolutePath.replace(/[\\/]+$/, '').length + 1;
  const long = plan.writes
    .map((write) => ({ path: write.path, length: base + write.path.length }))
    .filter((write) => write.length > LONG_PATH_LIMIT)
    .sort((a, b) => b.length - a.length);
  const longest = long[0];
  if (!longest) return [];
  const files = long.length === 1 ? '1 file has' : `${long.length} files have`;
  return [
    `${files} a path longer than ${LONG_PATH_LIMIT} characters with the project folder (longest: ${longest.path}, ${longest.length}). Windows may fail to write or check them out: use shorter names or move the project closer to the drive root.`,
  ];
}
