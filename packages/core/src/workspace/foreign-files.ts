/**
 * Exports of other API tools found in a project folder (Apidog, Echo API). Pigeon can't keep
 * them in their own format, so it doesn't read them as project files like Postman ones: it
 * offers what it can import from them (Apidog APIs as collections, environments, globals),
 * which writes Postman files next to them (file-format.md §1.1).
 */

import {
  apidogCollections,
  contentHash,
  DEFAULT_BASE_URL_VARIABLE,
  detectFormat,
  importApidog,
  importEchoApi,
  isManagedPath,
  postmanFileKind,
} from '@pigeon/formats';
import type { ProjectFileSystem, ProjectPath } from '@pigeon/platform';

export interface ForeignImportFile {
  path: ProjectPath;
  bytes: Uint8Array;
  /** A hash of the path and contents, to remember which version of the file was offered. */
  hash: string;
  /** The format, as the import preview names it (e.g. "Apidog environment export"). */
  format: string;
  /** Collections (Apidog modules with APIs) in the file that the project doesn't have yet. */
  newCollections: string[];
  /** Environment names in the file that the project doesn't have yet. */
  newEnvironments: string[];
  /** The file has global variables and the project has no globals yet. */
  newGlobals: boolean;
}

export interface ForeignImportContext {
  /** Names of the project's collections (compared ignoring case and surrounding spaces). */
  collectionNames?: Iterable<string>;
  /** Names of the project's environments (compared ignoring case and surrounding spaces). */
  environmentNames: Iterable<string>;
  hasGlobals: boolean;
}

const normalize = (name: string) => name.trim().toLowerCase();

/**
 * Top-level Apidog and Echo API exports in `fs` with something the project doesn't have yet:
 * a collection or an environment whose name isn't taken, or globals when the project has none.
 * Files that can't be read or hold nothing importable are left out. Sorted by path.
 */
export async function findForeignImports(
  fs: ProjectFileSystem,
  context: ForeignImportContext,
): Promise<ForeignImportFile[]> {
  const known = new Set([...context.environmentNames].map(normalize));
  const knownCollections = new Set([...(context.collectionNames ?? [])].map(normalize));
  const paths = (await fs.list(''))
    .filter((entry) => entry.kind === 'file' && isManagedPath(entry.path))
    .map((entry) => entry.path)
    .sort();
  const found: ForeignImportFile[] = [];
  for (const path of paths) {
    let bytes: Uint8Array;
    try {
      bytes = await fs.readFile(path);
    } catch {
      continue;
    }
    if (postmanFileKind(path, bytes)) continue;
    const detected = detectFormat(bytes);
    const imported =
      detected.kind === 'apidog'
        ? importApidog(detected)
        : detected.kind === 'echoapi'
          ? importEchoApi(detected.data)
          : null;
    if (!imported) continue;
    const newEnvironments = imported.environments
      .map((entry) => entry.environment.name)
      .filter((name) => !known.has(normalize(name)));
    const newCollections =
      detected.kind === 'apidog' && detected.variant === 'project'
        ? apidogCollections(detected.data, { baseUrlVariable: DEFAULT_BASE_URL_VARIABLE })
            .map((collection) => collection.name)
            .filter((name) => !knownCollections.has(normalize(name)))
        : [];
    const newGlobals = !context.hasGlobals && (imported.globals?.globals.values.length ?? 0) > 0;
    if (newCollections.length === 0 && newEnvironments.length === 0 && !newGlobals) continue;
    found.push({
      path,
      bytes,
      hash: await contentHash(path, bytes),
      format: imported.format,
      newCollections,
      newEnvironments,
      newGlobals,
    });
  }
  return found;
}
