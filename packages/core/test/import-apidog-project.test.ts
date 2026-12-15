import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MemoryAppState, MemoryFs, MemorySecretStore } from '@pigeon/platform';
import { describe, expect, it } from 'vitest';

import type { ImportItem } from '../src/index';
import {
  applyImport,
  findForeignImports,
  importContext,
  initializeProject,
  previewImportFiles,
  ProjectSession,
  withBaseUrlVariable,
} from '../src/index';

const apidog = join(import.meta.dirname, '../../fixtures/apidog');
const read = (name: string) =>
  JSON.parse(readFileSync(join(apidog, name), 'utf8')) as Record<string, unknown>;
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const project = read('apis-project.apidog.json');

async function emptySession() {
  const fs = new MemoryFs();
  await initializeProject(fs, 'API');
  const session = await ProjectSession.fromFs(fs, {
    appState: new MemoryAppState(),
    secrets: new MemorySecretStore(),
  });
  return { fs, session };
}

const collections = (items: readonly ImportItem[]) =>
  items.flatMap((item) => (item.kind === 'collection' ? [item] : []));

function firstRequestUrl(item: ImportItem): string | undefined {
  if (item.kind !== 'collection') return undefined;
  const walk = (children: (typeof item.collection)['children']): string | undefined => {
    for (const child of children) {
      if (child.kind === 'request') return child.url.raw;
      const inner = walk(child.children);
      if (inner) return inner;
    }
    return undefined;
  };
  return walk(item.collection.children);
}

describe('importing an Apidog project with APIs', () => {
  it('previews one collection per module and writes them as Postman collection files', async () => {
    const { fs, session } = await emptySession();
    const items = previewImportFiles(
      [{ name: 'pets.apidog.json', bytes: encode(project) }],
      importContext(session.getWorkingModel()),
    );
    expect(items.map((item) => [item.kind, item.format])).toEqual([
      ['collection', 'Apidog project export (format 1.2.0)'],
      ['collection', 'Apidog project export (format 1.2.0)'],
    ]);
    const [pets, status] = collections(items);
    expect(pets!.collection.name).toBe('Pet Store API');
    expect(pets!.report.counts).toEqual({ folders: 3, requests: 5, examples: 1 });
    expect(pets!.report.warnings).toEqual([
      expect.stringMatching(/^admin_token looks like a secret/),
      'Not imported: test cases, extractor processors, mocks, websocket APIs.',
    ]);
    // A variable named like a base URL (`base_url`) exists: requests start with it, and the
    // variable comes along as a collection variable, so they resolve right away.
    expect(firstRequestUrl(pets!)).toBe('{{base_url}}/pets?page={{page}}');
    expect(status!.collection.name).toBe('Status API');

    const ids = applyImport(session, items, {});
    await session.saveForCommit(ids);
    const files = (await fs.list('')).map((entry) => entry.path).sort();
    expect(files).toEqual([
      'api.postman_collection.json',
      'pet-store-api.postman_collection.json',
      'status-api.postman_collection.json',
    ]);
    const written = JSON.parse(await fs.readText('pet-store-api.postman_collection.json')) as {
      info: { schema: string };
      variable: Array<{ key: string; value: string }>;
      item: Array<{ name: string }>;
    };
    expect(written.info.schema).toBe(
      'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    );
    expect(written.item.map((item) => item.name)).toEqual(['Pets', 'Auth']);
    // No secret value reaches the file.
    expect(JSON.stringify(written)).not.toContain('shared-secret');
    expect(JSON.stringify(written)).not.toContain('local-secret');

    // The written files read back as an ordinary Pigeon project.
    const reopened = await ProjectSession.fromFs(fs, { appState: new MemoryAppState() });
    expect(
      reopened
        .getWorkingModel()
        .collections.map((c) => c.name)
        .sort(),
    ).toEqual(['API', 'Pet Store API', 'Status API']);
  });

  it('starts URLs with the environments’ base URL variable and follows its renaming', async () => {
    const { session } = await emptySession();
    const withEnvironments = {
      ...project,
      environments: read('project-export.apidog.json')['environments'],
    };
    const items = previewImportFiles(
      [{ name: 'pets.apidog.json', bytes: encode(withEnvironments) }],
      importContext(session.getWorkingModel()),
    );
    const [pets] = collections(items);
    expect(pets!.baseUrlVariable).toBe('baseUrl');
    expect(firstRequestUrl(pets!)).toBe('{{baseUrl}}/pets?page={{page}}');
    expect(items.some((item) => item.kind === 'environment')).toBe(true);

    const renamed = withBaseUrlVariable(items, 'host');
    expect(firstRequestUrl(collections(renamed)[0]!)).toBe('{{host}}/pets?page={{page}}');
    // Absolute URLs are not touched.
    expect(firstRequestUrl(collections(renamed)[1]!)).toBe('https://status.example.com/health');
  });

  it('asks for a base URL variable when the export defines none', async () => {
    const { session } = await emptySession();
    const modules = (project['moduleSettings'] as Array<Record<string, unknown>>).map((module) => ({
      ...module,
      moduleVariables: [],
    }));
    const items = previewImportFiles(
      [{ name: 'pets.apidog.json', bytes: encode({ ...project, moduleSettings: modules }) }],
      importContext(session.getWorkingModel()),
    );
    const [pets] = collections(items);
    expect(firstRequestUrl(pets!)).toBe('{{baseUrl}}/pets?page={{page}}');
    expect(pets!.report.warnings).toContain(
      "Requests start with {{baseUrl}}: set it in an environment to your API's base URL.",
    );
  });
});

describe('Apidog projects in an opened folder', () => {
  it('are offered while their collections are not in the project', async () => {
    const fs = new MemoryFs({ id: 'folder' });
    await fs.writeFileAtomic('pets.apidog.json', encode(project));
    const [found] = await findForeignImports(fs, { environmentNames: [], hasGlobals: false });
    expect(found).toMatchObject({
      path: 'pets.apidog.json',
      newCollections: ['Pet Store API', 'Status API'],
      newEnvironments: [],
    });
    expect(
      await findForeignImports(fs, {
        collectionNames: ['pet store api', 'Status API '],
        environmentNames: [],
        hasGlobals: false,
      }),
    ).toEqual([]);
  });
});
