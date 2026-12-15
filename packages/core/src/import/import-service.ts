/**
 * Import (docs/architecture.md §7): detect the file, map it, and describe what would
 * be added (`ImportPlan`) before anything changes. Applying is `importCollection` + Save for
 * Commit (or just saving as drafts).
 */

import type {
  BaseUrl,
  Collection,
  EnvironmentSource,
  ImportReport,
  ProjectEnvironment,
  ProjectGlobals,
  VariablesImportReport,
} from '@pigeon/formats';
import {
  apidogBaseUrlVariableName,
  apidogCollections,
  buildImportedEnvironment,
  DEFAULT_BASE_URL_VARIABLE,
  detectFormat,
  importApidog,
  importEchoApi,
  importPostmanCollection,
  importPostmanEnvironment,
  importPostmanGlobals,
} from '@pigeon/formats';

import { requestFromCurl } from '../execution/snippet';
import { GLOBALS_ENTITY_ID } from '../workspace/commands';
import type { ProjectSession } from '../workspace/project-session';

import type { ProjectItem, ProjectModel } from '../model/project';

export interface CollectionImportPlan {
  kind: 'collection';
  /** E.g. `Postman Collection v2.1`. */
  format: string;
  collection: Collection;
  report: ImportReport;
}

export type ImportPreview =
  { ok: true; plan: CollectionImportPlan } | { ok: false; message: string; format?: string };

/** Every id in use: collections, folders, requests, examples, environments. */
export function usedIds(model: ProjectModel): Set<string> {
  const ids = new Set<string>(model.environments.map((e) => e.id));
  const walk = (items: readonly ProjectItem[]) => {
    for (const item of items) {
      ids.add(item.id);
      if (item.kind === 'folder') walk(item.children);
      else for (const example of item.examples) ids.add(example.id);
    }
  };
  for (const collection of model.collections) {
    ids.add(collection.id);
    walk(collection.children);
  }
  for (const orphan of model.orphanExamples) ids.add(orphan.id);
  return ids;
}

/** What importing `input` into `model` would add, or why it can't be imported. */
export function previewImport(
  model: ProjectModel,
  input: string | Uint8Array,
  options: { newId?: () => string } = {},
): ImportPreview {
  return previewImportFile(input, usedIds(model), options);
}

/** `previewImport` given the ids in use (what a worker gets instead of the model). */
export function previewImportFile(
  input: string | Uint8Array,
  existingIds: ReadonlySet<string>,
  options: { newId?: () => string } = {},
): ImportPreview {
  const detected = detectFormat(input);
  switch (detected.kind) {
    case 'postman-collection': {
      const { collection, report } = importPostmanCollection(detected.data, detected.version, {
        existingIds,
        ...(options.newId ? { newId: options.newId } : {}),
      });
      return { ok: true, plan: { kind: 'collection', format: report.format, collection, report } };
    }
    case 'postman-environment':
    case 'postman-globals':
    case 'apidog':
    case 'echoapi':
      return {
        ok: false,
        format:
          detected.kind === 'postman-environment'
            ? 'Postman environment'
            : detected.kind === 'postman-globals'
              ? 'Postman globals'
              : detected.kind === 'apidog'
                ? 'Apidog export'
                : 'Echo API export',
        message:
          'This file holds variables, not a collection: import it from the Import dialog, which previews environments and globals.',
      };
    case 'curl':
      return {
        ok: false,
        format: 'cURL command',
        message: 'A cURL command creates a single request: paste it into the URL bar.',
      };
    case 'rejected':
      return { ok: false, format: detected.format, message: detected.message };
    case 'unknown':
      return { ok: false, message: detected.message };
  }
}

/** A short request name for a URL: `GET example.com/users`. */
export function requestNameFor(method: string, url: string): string {
  const withoutScheme = url.replace(/^[a-z][a-z\d+.-]*:\/\//i, '').split(/[?#]/)[0] ?? '';
  const trimmed = withoutScheme.replace(/\/$/, '');
  const short = trimmed.length > 60 ? `${trimmed.slice(0, 59)}…` : trimmed;
  return `${method} ${short || 'request'}`;
}

/** A collection plan with another name (the dialog's editable target name). */
export function renamePlan(plan: CollectionImportPlan, name: string): CollectionImportPlan {
  const trimmed = name.trim();
  if (trimmed === '' || trimmed === plan.collection.name) return plan;
  return { ...plan, collection: { ...plan.collection, name: trimmed } };
}

/** Ids of the entities an applied plan adds (for Save for Commit of just those). */
export function planEntityIds(plan: CollectionImportPlan): string[] {
  const ids = [plan.collection.id];
  const walk = (items: readonly ProjectItem[]) => {
    for (const item of items) {
      ids.push(item.id);
      if (item.kind === 'folder') walk(item.children);
    }
  };
  walk(plan.collection.children);
  return ids;
}

// --- Several files at once ---------------------------------------------------------

export type ImportItem =
  | ({
      kind: 'collection';
      fileName: string;
      /**
       * Apidog: the request URLs start with `{{<this>}}`, the base URL variable of the file's
       * environments, so renaming that variable (`withBaseUrlVariable`) renames it here too.
       */
      baseUrlVariable?: string;
    } & Omit<CollectionImportPlan, 'kind'>)
  | {
      kind: 'environment';
      fileName: string;
      format: string;
      environment: ProjectEnvironment;
      /** Every imported value (secrets included), for "use as my current values". */
      currentValues: Record<string, string>;
      report: VariablesImportReport;
      /** An environment with the same name already in the project. */
      collidesWith?: { id: string; name: string };
      regeneratedId?: string;
      /** From Apidog / Echo API: rebuilt when the base URL variable changes. */
      source?: EnvironmentSource;
      /** Base URLs from the export and the variables they became. */
      baseUrls?: BaseUrl[];
      /** About the whole file (what else it holds that is not imported). */
      fileWarnings?: string[];
    }
  | {
      kind: 'globals';
      fileName: string;
      format: string;
      globals: ProjectGlobals;
      currentValues: Record<string, string>;
      report: VariablesImportReport;
      fileWarnings?: string[];
    }
  | {
      /** One request from a cURL command. */
      kind: 'request';
      fileName: string;
      format: string;
      id: string;
      name: string;
      request: ReturnType<typeof requestFromCurl>;
      /** cURL options that were ignored or only partly mapped. */
      warnings: string[];
    }
  | { kind: 'rejected'; fileName: string; format?: string; message: string };

export interface ImportContext {
  usedIds: ReadonlySet<string>;
  environments: ReadonlyArray<{ id: string; name: string }>;
}

/** What a preview needs from the project (plain data, so it can cross into a worker). */
export function importContext(model: ProjectModel): ImportContext {
  return {
    usedIds: usedIds(model),
    environments: model.environments.map((e) => ({ id: e.id, name: e.name })),
  };
}

/** One combined preview for every file dropped or picked together. */
export function previewImportFiles(
  files: ReadonlyArray<{ name: string; bytes: Uint8Array | string }>,
  context: ImportContext,
  options: { newId?: () => string } = {},
): ImportItem[] {
  const taken = new Set(context.usedIds);
  const items: ImportItem[] = [];
  for (const file of files) {
    const detected = detectFormat(file.bytes);
    switch (detected.kind) {
      case 'postman-collection': {
        const { collection, report } = importPostmanCollection(detected.data, detected.version, {
          existingIds: taken,
          ...(options.newId ? { newId: options.newId } : {}),
        });
        for (const id of planEntityIds({ kind: 'collection', format: '', collection, report }))
          taken.add(id);
        items.push({
          kind: 'collection',
          fileName: file.name,
          format: report.format,
          collection,
          report,
        });
        break;
      }
      case 'postman-environment': {
        const imported = importPostmanEnvironment(detected.data, {
          existingIds: taken,
          ...(options.newId ? { newId: options.newId } : {}),
        });
        taken.add(imported.environment.id);
        const name = imported.environment.name.toLowerCase();
        const collidesWith =
          context.environments.find((e) => e.name.toLowerCase() === name) ??
          items
            .flatMap((item) => (item.kind === 'environment' ? [item.environment] : []))
            .find((e) => e.name.toLowerCase() === name);
        items.push({
          kind: 'environment',
          fileName: file.name,
          format: 'Postman environment',
          environment: imported.environment,
          currentValues: imported.currentValues,
          report: imported.report,
          ...(collidesWith
            ? { collidesWith: { id: collidesWith.id, name: collidesWith.name } }
            : {}),
          ...(imported.regeneratedId ? { regeneratedId: imported.regeneratedId } : {}),
        });
        break;
      }
      case 'postman-globals': {
        const imported = importPostmanGlobals(detected.data);
        items.push({
          kind: 'globals',
          fileName: file.name,
          format: 'Postman globals',
          globals: imported.globals,
          currentValues: imported.currentValues,
          report: imported.report,
        });
        break;
      }
      case 'apidog':
      case 'echoapi': {
        const newId = () => {
          let id = options.newId?.() ?? crypto.randomUUID();
          while (taken.has(id)) id = crypto.randomUUID();
          taken.add(id);
          return id;
        };
        const imported =
          detected.kind === 'apidog'
            ? importApidog(detected, { newId })
            : importEchoApi(detected.data, { newId });
        const first = items.length;
        if (detected.kind === 'apidog' && detected.variant === 'project') {
          // Requests start with the base URL variable of the file's environments when they
          // have base URLs, else with a variable named like one (`base_url`), else `baseUrl`.
          const envBaseUrls = imported.environments.some((env) => env.baseUrls.length > 0);
          const named = apidogBaseUrlVariableName(detected.data);
          const baseUrlVariable = envBaseUrls
            ? DEFAULT_BASE_URL_VARIABLE
            : (named ?? DEFAULT_BASE_URL_VARIABLE);
          for (const converted of apidogCollections(detected.data, { baseUrlVariable })) {
            const { collection, report } = importPostmanCollection(converted.postman, '2.1', {
              existingIds: taken,
              ...(options.newId ? { newId: options.newId } : {}),
            });
            for (const id of planEntityIds({ kind: 'collection', format: '', collection, report }))
              taken.add(id);
            const warnings = [...converted.warnings];
            if (!envBaseUrls && !named) {
              warnings.push(
                `Requests start with {{${baseUrlVariable}}}: set it in an environment to your API's base URL.`,
              );
            }
            items.push({
              kind: 'collection',
              fileName: file.name,
              format: imported.format,
              collection,
              report: {
                ...report,
                format: imported.format,
                warnings: [...warnings, ...report.warnings],
              },
              ...(envBaseUrls ? { baseUrlVariable } : {}),
            });
          }
        }
        for (const env of imported.environments) {
          const name = env.environment.name.toLowerCase();
          const collidesWith =
            context.environments.find((e) => e.name.toLowerCase() === name) ??
            items
              .flatMap((item) => (item.kind === 'environment' ? [item.environment] : []))
              .find((e) => e.name.toLowerCase() === name);
          items.push({
            kind: 'environment',
            fileName: file.name,
            format: imported.format,
            environment: env.environment,
            currentValues: env.currentValues,
            report: env.report,
            source: env.source,
            baseUrls: env.baseUrls,
            ...(collidesWith
              ? { collidesWith: { id: collidesWith.id, name: collidesWith.name } }
              : {}),
          });
        }
        if (imported.globals) {
          items.push({
            kind: 'globals',
            fileName: file.name,
            format: imported.format,
            globals: imported.globals.globals,
            currentValues: imported.globals.currentValues,
            report: imported.globals.report,
          });
        }
        const head = items[first];
        if (imported.warnings.length > 0 && head) {
          if (head.kind === 'environment' || head.kind === 'globals') {
            head.fileWarnings = imported.warnings;
          } else if (head.kind === 'collection') {
            head.report = {
              ...head.report,
              warnings: [...imported.warnings, ...head.report.warnings],
            };
          }
        }
        break;
      }
      case 'curl': {
        let id = options.newId?.() ?? crypto.randomUUID();
        while (taken.has(id)) id = crypto.randomUUID();
        taken.add(id);
        items.push({
          kind: 'request',
          fileName: file.name,
          format: 'cURL command',
          id,
          name: requestNameFor(detected.request.method, detected.request.url),
          request: requestFromCurl(detected.request),
          warnings: detected.request.warnings,
        });
        break;
      }
      case 'rejected':
        items.push({
          kind: 'rejected',
          fileName: file.name,
          format: detected.format,
          message: detected.message,
        });
        break;
      case 'unknown':
        items.push({ kind: 'rejected', fileName: file.name, message: detected.message });
        break;
    }
  }
  return items;
}

/** Variable names Pigeon can reference as `{{name}}`: no braces or whitespace. */
export function isValidVariableName(name: string): boolean {
  return name !== '' && !/[{}\s]/.test(name);
}

/**
 * The items with imported base URLs (Apidog, Echo API) under another variable name: `name` for the main
 * base URL and `name_<service>` for the others (the import dialog's "Base URL variable").
 */
export function withBaseUrlVariable(items: readonly ImportItem[], name: string): ImportItem[] {
  return items.map((item) => {
    if (item.kind === 'collection' && item.baseUrlVariable && item.baseUrlVariable !== name) {
      return {
        ...item,
        baseUrlVariable: name,
        collection: renameUrlPrefix(item.collection, item.baseUrlVariable, name),
      };
    }
    if (item.kind !== 'environment' || !item.source) return item;
    const built = buildImportedEnvironment(item.source, name);
    return {
      ...item,
      environment: { ...item.environment, values: built.values },
      currentValues: built.currentValues,
      report: built.report,
      baseUrls: built.baseUrls,
    };
  });
}

/** Request URLs of `collection` that start with `{{from}}` start with `{{to}}` instead. */
function renameUrlPrefix(collection: Collection, from: string, to: string): Collection {
  const prefix = `{{${from}}}`;
  const walk = (children: Collection['children']): Collection['children'] =>
    children.map((child) =>
      child.kind === 'folder'
        ? { ...child, children: walk(child.children) }
        : child.url.raw.startsWith(prefix)
          ? {
              ...child,
              url: { ...child.url, raw: `{{${to}}}${child.url.raw.slice(prefix.length)}` },
            }
          : child,
    );
  return { ...collection, children: walk(collection.children) };
}

export interface ApplyImportOptions {
  /** New names for collections, by item index (the dialog's editable names). */
  names?: Readonly<Record<number, string>>;
  /** Also set the imported values (secrets included) as this machine's current values. */
  useAsCurrentValues?: boolean;
  /** An environment named like an existing one: add it as "Name (2)" or replace its variables. */
  onCollision?: 'keep-both' | 'replace';
  /**
   * Collection or folder that receives requests from cURL commands (the explorer selection);
   * otherwise the first collection, or a new "Imported" collection.
   */
  targetId?: string;
}

function containerExists(model: ProjectModel, id: string): boolean {
  const walk = (items: readonly ProjectItem[]): boolean =>
    items.some((item) => item.kind === 'folder' && (item.id === id || walk(item.children)));
  return model.collections.some((c) => c.id === id || walk(c.children));
}

/** `name`, or `name (2)`, `name (3)`, … when taken. */
function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) {
    const candidate = `${name} (${i})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/**
 * Applies the importable items as in-memory edits and returns the ids of the entities they
 * created or changed (what "Import & write files" commits, or "local drafts" saves).
 */
export function applyImport(
  session: Pick<ProjectSession, 'apply' | 'getWorkingModel' | 'setCurrentValue'>,
  items: readonly ImportItem[],
  options: ApplyImportOptions = {},
): string[] {
  const ids: string[] = [];
  items.forEach((item, index) => {
    switch (item.kind) {
      case 'collection': {
        const plan = renamePlan({ ...item, kind: 'collection' }, options.names?.[index] ?? '');
        session.apply({ type: 'importCollection', collection: plan.collection });
        ids.push(...planEntityIds(plan));
        break;
      }
      case 'environment': {
        const model = session.getWorkingModel();
        const existing = model.environments.find(
          (e) => e.name.toLowerCase() === item.environment.name.toLowerCase(),
        );
        let id = item.environment.id;
        if (existing && options.onCollision === 'replace') {
          id = existing.id;
          session.apply({ type: 'setEnvironmentValues', id, values: item.environment.values });
        } else {
          const name = freeName(
            item.environment.name,
            new Set(model.environments.map((e) => e.name.toLowerCase())),
          );
          session.apply({
            type: 'createEnvironment',
            id,
            name,
            values: item.environment.values,
            extra: item.environment.extra,
          });
        }
        if (options.useAsCurrentValues) {
          for (const [key, value] of Object.entries(item.currentValues)) {
            session.setCurrentValue(`env:${id}`, key, value);
          }
        }
        ids.push(id);
        break;
      }
      case 'globals': {
        const current = session.getWorkingModel().globals?.values ?? [];
        const imported = new Map(item.globals.values.map((v) => [v.key, v]));
        const merged = [
          ...current.map((v) => imported.get(v.key) ?? v),
          ...item.globals.values.filter((v) => !current.some((c) => c.key === v.key)),
        ];
        session.apply({ type: 'setGlobals', values: merged });
        if (options.useAsCurrentValues) {
          for (const [key, value] of Object.entries(item.currentValues)) {
            session.setCurrentValue('globals', key, value);
          }
        }
        ids.push(GLOBALS_ENTITY_ID);
        break;
      }
      case 'request': {
        const model = session.getWorkingModel();
        let parentId =
          options.targetId && containerExists(model, options.targetId)
            ? options.targetId
            : model.collections[0]?.id;
        if (!parentId) {
          parentId = `${item.id}-collection`;
          session.apply({ type: 'createCollection', id: parentId, name: 'Imported' });
          ids.push(parentId);
        }
        session.apply({
          type: 'createRequest',
          id: item.id,
          parentId,
          name: options.names?.[index]?.trim() || item.name,
          request: item.request,
        });
        ids.push(item.id, parentId);
        break;
      }
      case 'rejected':
        break;
    }
  });
  return [...new Set(ids)];
}
