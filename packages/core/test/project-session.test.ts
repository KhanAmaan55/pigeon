import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { projectIdentity } from '@pigeon/formats';
import type { ProjectFileSystem } from '@pigeon/platform';
import {
  createMemoryPlatform,
  MEMORY_CAPABILITIES,
  MemoryFs,
  MockTransport,
  PickedFileStore,
} from '@pigeon/platform';
import { describe, expect, it, vi } from 'vitest';

import {
  createExecutionContext,
  createRequest,
  initializeProject,
  isPigeonProject,
  ProjectSession,
  RequestExecutor,
} from '../src/index';

const fixtureDirectory = fileURLToPath(new URL('../../fixtures/projects/basic/', import.meta.url));

async function copyInto(fs: MemoryFs, local: string, prefix = ''): Promise<void> {
  for (const entry of await readdir(local, { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) await copyInto(fs, join(local, entry.name), path);
    else await fs.writeFileAtomic(path, new Uint8Array(await readFile(join(local, entry.name))));
  }
}

async function editJson(
  fs: ProjectFileSystem,
  path: string,
  edit: (json: { item: unknown[] }) => void,
): Promise<void> {
  const json = JSON.parse(await fs.readText(path)) as { item: unknown[] };
  edit(json);
  await fs.writeFileAtomic(path, `${JSON.stringify(json, null, '\t')}\n`);
}

async function fixtureSession(): Promise<ProjectSession> {
  const platform = createMemoryPlatform();
  const location = await platform.projects.createProject('basic');
  await copyInto((await platform.openProjectFs(location)) as MemoryFs, fixtureDirectory);
  return ProjectSession.open(location, platform);
}

describe('ProjectSession (read-only)', () => {
  it('opens a project through the platform and exposes the working model', async () => {
    const session = await fixtureSession();

    // A project is its folder: the id comes from the location, the name from the folder.
    const identity = await projectIdentity(session.location);
    expect(session.id).toBe(identity.id);
    expect(session.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(session.name).toBe(identity.name);
    expect(session.readOnly).toBe(false);
    expect(session.problems).toEqual([]);
    expect(session.getWorkingModel()).toBe(session.getBaseModel());
    expect(session.location.kind).toBe('memory');
    expect([...session.fileHashes.keys()].sort()).toEqual([
      'billing.postman_collection.json',
      'users-api.postman_collection.json',
    ]);
    expect(session.getBaseModel().collections.map((c) => c.id)).toEqual([
      'billing-collection',
      'users-collection',
    ]);
  });

  it('locates items and their files', async () => {
    const session = await fixtureSession();
    const audit = session.locate('get-audit')!;

    expect(audit.collection.fileKey).toBe('users-api');
    expect(audit.ancestors.map((folder) => folder.id)).toEqual(['admin-folder', 'nested-folder']);
    expect(audit.file).toBe('users-api.postman_collection.json');
    // A collection's file holds its folders and requests.
    for (const id of ['get-audit', 'admin-folder', 'users-collection']) {
      expect(session.itemFilePath(id)).toBe('users-api.postman_collection.json');
    }
    expect(session.locate('get-invoices')?.file).toBe('billing.postman_collection.json');
    expect(session.findRequest('list-users')?.name).toBe('List users');
    expect(session.findRequest('admin-folder')).toBeUndefined();
    expect(session.locate('nope')).toBeUndefined();
    expect(session.itemFilePath('nope')).toBeUndefined();
  });

  it('reloads from disk and notifies listeners', async () => {
    const session = await fixtureSession();
    const listener = vi.fn();
    const unsubscribe = session.onChange(listener);
    await session.fs.writeFileAtomic('broken.postman_collection.json', '{');
    await session.fs.writeFileAtomic('nested/ignored.postman_collection.json', '{');

    await session.reload();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(session.problemsFor('broken.postman_collection.json')).toHaveLength(1);
    expect(session.problemsFor('nested/ignored.postman_collection.json')).toEqual([]);
    expect(session.getBaseModel().collections.map((c) => c.fileKey)).toEqual([
      'billing',
      'broken',
      'users-api',
    ]);
    unsubscribe();
    await session.reload();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('initializeProject', () => {
  it('writes one empty collection named after the project', async () => {
    const fs = new MemoryFs({ id: 'my-folder' });
    expect(await isPigeonProject(fs)).toBe(false);

    await initializeProject(fs, 'My API');

    expect(await isPigeonProject(fs)).toBe(true);
    expect((await fs.list('')).map((entry) => entry.path)).toEqual([
      'my-api.postman_collection.json',
    ]);
    const session = await ProjectSession.fromFs(fs);
    expect(session.name).toBe('my-folder');
    expect(session.getBaseModel().collections.map((c) => c.name)).toEqual(['My API']);
    expect(session.problems).toEqual([]);
  });

  it('recognises a folder with any Postman file at its top level as a project', async () => {
    const nested = new MemoryFs();
    await nested.writeFileAtomic('api/users.postman_collection.json', '{}');
    await nested.writeFileAtomic('README.md', '# notes');
    expect(await isPigeonProject(nested)).toBe(false);
    for (const path of [
      'users.postman_collection.json',
      'local.postman_environment.json',
      'globals.postman_globals.json',
    ]) {
      const fs = new MemoryFs();
      await fs.writeFileAtomic(path, '{}');
      expect(await isPigeonProject(fs), path).toBe(true);
    }
  });

  it('recognises Postman exports saved under other names by their content', async () => {
    const plain = new MemoryFs();
    await plain.writeFileAtomic('package.json', '{"name":"x","values":[]}');
    expect(await isPigeonProject(plain)).toBe(false);

    const fs = new MemoryFs();
    await fs.writeFileAtomic('package.json', '{"name":"x"}');
    await fs.writeFileAtomic(
      'Api Staging Env.postman.json',
      '{"name":"Api Staging Env","values":[],"_postman_variable_scope":"environment"}',
    );
    expect(await isPigeonProject(fs)).toBe(true);
  });

  it('edits and renames keep a Postman file under its own name', async () => {
    const platform = createMemoryPlatform();
    const location = await platform.projects.createProject('local');
    const fs = (await platform.openProjectFs(location)) as MemoryFs;
    const schema = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';
    const original = `${JSON.stringify(
      {
        info: { _postman_id: 'travel', name: 'TravelVIP', schema },
        item: [{ id: 'token', name: 'Access Token', request: { method: 'GET', url: '/token' } }],
      },
      null,
      4,
    )}\n`;
    await fs.writeFileAtomic('TravelVIP.original.postman.json', original);
    await fs.writeFileAtomic(
      'Api Staging Env.postman.json',
      '{"id":"staging","name":"Api Staging Env","values":[],"_postman_variable_scope":"environment"}',
    );
    const session = await ProjectSession.open(location, platform);
    expect(session.problems).toEqual([]);

    session.apply({ type: 'updateRequest', id: 'token', patch: { method: 'POST' } });
    session.apply({ type: 'renameItem', id: 'travel', name: 'Travel API' });
    session.apply({ type: 'renameEnvironment', id: 'staging', name: 'Staging' });
    await session.save();
    const plan = await session.planCommit();
    expect(plan.writes.map((w) => w.path).sort()).toEqual([
      'Api Staging Env.postman.json',
      'TravelVIP.original.postman.json',
    ]);
    expect(plan.deletes).toEqual([]);
    await session.commit(plan);

    expect((await fs.list('')).map((entry) => entry.path).sort()).toEqual([
      'Api Staging Env.postman.json',
      'TravelVIP.original.postman.json',
    ]);
    const saved = JSON.parse(await fs.readText('TravelVIP.original.postman.json')) as {
      info: { name: string };
      item: Array<{ request: { method: string } }>;
    };
    expect(saved.info.name).toBe('Travel API');
    expect(saved.item[0]!.request.method).toBe('POST');
    const reopened = await ProjectSession.fromFs(fs);
    expect(reopened.getBaseModel().collections.map((c) => c.name)).toEqual(['Travel API']);
    expect(reopened.getBaseModel().environments.map((e) => e.name)).toEqual(['Staging']);
  });

  it('keeps an existing .gitattributes', async () => {
    const fs = new MemoryFs();
    await fs.writeFileAtomic('.gitattributes', '* text=auto\n');
    await initializeProject(fs, 'x');
    expect(await fs.readText('.gitattributes')).toBe('* text=auto\n');
  });
});

describe('project file references', () => {
  const formRequest = (src: string) =>
    createRequest({
      method: 'POST',
      url: 'http://localhost:4010/echo',
      body: { mode: 'formdata', params: [{ key: 'doc', value: '', kind: 'file', src }] },
    });

  it('reads project-relative files through the project and releases them after the send', async () => {
    const fs = new MemoryFs();
    await fs.writeFileAtomic('fixtures/avatar.png', new Uint8Array([1, 2, 3]));
    const pickedFiles = new PickedFileStore();
    const seen: Array<{ kind: string; bytes?: number[] }> = [];
    const transport = new MockTransport().on({ url: /echo/ }, (req) => {
      const part = req.body?.kind === 'multipart' ? req.body.parts[0] : undefined;
      if (part?.kind === 'file') {
        const ref = part.file;
        seen.push({
          kind: ref.kind,
          ...(ref.kind === 'picked' ? { bytes: [...pickedFiles.get(ref.id)!.bytes] } : {}),
        });
      }
      return { body: 'ok' };
    });
    const ctx = createExecutionContext({ capabilities: MEMORY_CAPABILITIES, projectFs: fs });

    const result = await new RequestExecutor(transport, { pickedFiles }).execute(
      formRequest('fixtures/avatar.png'),
      ctx,
    );

    expect(result.error).toBeUndefined();
    expect(seen).toEqual([{ kind: 'picked', bytes: [1, 2, 3] }]);
    expect(pickedFiles.size).toBe(0);
  });

  it('reports missing project files and requests without a project', async () => {
    const transport = new MockTransport().on({ url: /./ }, { body: 'x' });
    const pickedFiles = new PickedFileStore();
    const executor = new RequestExecutor(transport, { pickedFiles });

    const missing = await executor.execute(
      createRequest({ method: 'POST', url: 'http://x/', body: { mode: 'file', src: 'nope.bin' } }),
      createExecutionContext({ capabilities: MEMORY_CAPABILITIES, projectFs: new MemoryFs() }),
    );
    expect(missing.error).toMatchObject({
      kind: 'file-unavailable',
      message: 'The project file "nope.bin" cannot be read.',
    });

    const noProject = await executor.execute(
      formRequest('a.txt'),
      createExecutionContext({ capabilities: MEMORY_CAPABILITIES }),
    );
    expect(noProject.error?.kind).toBe('file-unavailable');
    expect(transport.requests).toHaveLength(0);
  });
});

describe('in-memory edits (PIGN-016)', () => {
  it('applies updateRequest with structural sharing and tracks unsaved entities', async () => {
    const session = await fixtureSession();
    const before = session.getWorkingModel();
    const listener = vi.fn();
    session.onChange(listener);

    session.apply({
      type: 'updateRequest',
      id: 'get-invoices',
      patch: { method: 'POST', name: 'Edited' },
    });

    const after = session.getWorkingModel();
    expect(after).not.toBe(before);
    expect(after.collections[1]).toBe(before.collections[1]); // untouched collection shared
    expect(after.collections[0]!.children[1]).toBe(before.collections[0]!.children[1]);
    expect(session.findRequest('get-invoices')).toMatchObject({ method: 'POST', name: 'Edited' });
    expect(session.getBaseModel().collections[0]!.children[0]).toMatchObject({ method: 'GET' });
    expect(session.isUnsaved('get-invoices')).toBe(true);
    expect(session.unsavedIds()).toEqual(['get-invoices']);
    expect(listener).toHaveBeenCalledTimes(1);

    session.discardUnsaved('get-invoices');
    expect(session.findRequest('get-invoices')).toBe(
      session.getBaseModel().collections[0]!.children[0],
    );
    expect(session.isUnsaved('get-invoices')).toBe(false);
    session.discardUnsaved('get-invoices'); // no-op
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('is no longer unsaved when an edit brings an entity back to its saved version (PIGN-063)', async () => {
    const session = await fixtureSession();
    const original = session.findRequest('get-invoices')!.name;
    session.apply({ type: 'updateRequest', id: 'get-invoices', patch: { name: 'Renamed' } });
    expect(session.isUnsaved('get-invoices')).toBe(true);
    session.apply({ type: 'updateRequest', id: 'get-invoices', patch: { name: original } });
    expect(session.isUnsaved('get-invoices')).toBe(false);
    expect(session.unsavedIds()).toEqual([]);

    // Two edits, one undone: still unsaved, by the other.
    session.apply({ type: 'updateRequest', id: 'get-invoices', patch: { method: 'POST' } });
    session.apply({ type: 'updateRequest', id: 'get-invoices', patch: { name: 'Renamed' } });
    session.apply({ type: 'updateRequest', id: 'get-invoices', patch: { name: original } });
    expect(session.isUnsaved('get-invoices')).toBe(true);
    session.apply({ type: 'updateRequest', id: 'get-invoices', patch: { method: 'GET' } });
    expect(session.isUnsaved('get-invoices')).toBe(false);

    // Back to the saved draft, not the file: after Save, editing back to the file is a change.
    session.apply({ type: 'updateRequest', id: 'get-invoices', patch: { name: 'Saved name' } });
    await session.save(['get-invoices']);
    session.apply({ type: 'updateRequest', id: 'get-invoices', patch: { name: original } });
    expect(session.isUnsaved('get-invoices')).toBe(true);
    session.apply({ type: 'updateRequest', id: 'get-invoices', patch: { name: 'Saved name' } });
    expect(session.isUnsaved('get-invoices')).toBe(false);
  });

  it('edits nested requests and keeps edits across a reload', async () => {
    const session = await fixtureSession();
    session.apply({
      type: 'updateRequest',
      id: 'get-audit',
      patch: { url: { raw: '/x', query: [], pathVariables: [], extra: {} } },
    });
    await editJson(session.fs, 'billing.postman_collection.json', (json) => {
      json.item.push({ id: 'n', name: 'N', request: { method: 'GET', url: '/n' } });
    });
    await session.reload();
    expect(session.findRequest('get-audit')?.url.raw).toBe('/x');
    expect(session.findRequest('n')).toBeDefined();
    expect(session.isUnsaved('get-audit')).toBe(true);
  });

  it('rejects edits to folders, broken files and unknown ids', async () => {
    const session = await fixtureSession();
    expect(() => session.apply({ type: 'updateRequest', id: 'admin-folder', patch: {} })).toThrow(
      /not a request/,
    );
    expect(() => session.apply({ type: 'updateRequest', id: 'nope', patch: {} })).toThrow(
      /No item/,
    );

    await session.fs.writeFileAtomic('bad.postman_collection.json', '{');
    await session.reload();
    const broken = session.getWorkingModel().collections.find((c) => c.broken)!;
    expect(broken.fileKey).toBe('bad');
    expect(() =>
      session.apply({ type: 'createRequest', id: 'x', parentId: broken.id, name: 'x' }),
    ).toThrow(/read-only/);
    expect(() => session.apply({ type: 'renameItem', id: broken.id, name: 'x' })).toThrow(
      /read-only/,
    );
  });
});
