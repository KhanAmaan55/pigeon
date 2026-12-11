import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MemoryFs } from '@pigeon/platform';
import { describe, expect, it } from 'vitest';

import { requestFromPostmanItem, requestToPostmanItem } from '../src/postman/item';
import { createEmptyProject } from '../src/project/create';
import { projectIdentity, readProject, stableId } from '../src/project/reader';
import type { ProjectItem, ProjectRequest } from '../src/project/types';
import { serializeProject } from '../src/project/writer';

const decoder = new TextDecoder();
const fixtureDirectory = fileURLToPath(new URL('../../fixtures/projects/basic/', import.meta.url));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';

describe('golden fixture: projects/basic', () => {
  it('round-trips byte-for-byte and ignores unmanaged files', async () => {
    const { fs, files } = await fixtureFs();
    const result = await readProject(fs);

    if (process.env['UPDATE_GOLDEN'] === '1') {
      for (const [path, bytes] of serializeProject(result.model)) {
        await mkdir(dirname(join(fixtureDirectory, path)), { recursive: true });
        await writeFile(join(fixtureDirectory, path), bytes);
      }
      return;
    }

    expect(result.problems).toEqual([]);
    expect(result.readOnly).toBe(false);
    // Collections are listed by file name; the file key is the file's stem.
    expect(result.model.collections.map((c) => c.fileKey)).toEqual(['billing', 'users-api']);
    expect(result.model.collections[1]?.children.map((child) => child.fileKey)).toEqual([
      'list-users',
      'admin',
      'create-user',
    ]);

    const serialized = serializeProject(result.model);
    expect([...serialized.keys()].sort()).toEqual([...files.keys()].sort());
    for (const [path, bytes] of serialized) {
      expect(decoder.decode(bytes), path).toBe(decoder.decode(files.get(path)));
    }

    // Other files and subfolders are the user's: never written. Top-level JSON files are looked
    // at (and hashed, to notice changes) but are not Postman files, so the model is unchanged.
    for (const [path, text] of UNMANAGED) await fs.writeFileAtomic(path, text);
    const withOthers = await readProject(fs);
    expect(withOthers.problems).toEqual([]);
    expect([...withOthers.files.keys()].sort()).toEqual(
      [...files.keys(), 'notes.json', 'pigeon.json'].sort(),
    );
    expect(withOthers.model).toEqual(result.model);
  });

  it('records a sha-256 per managed file', async () => {
    const { fs } = await fixtureFs();
    const { files } = await readProject(fs);
    expect(files.get('users-api.postman_collection.json')?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(files.size).toBe(2);
  });

  it('keeps unknown fields at collection, folder, item, request, url, header and body levels', async () => {
    const { fs } = await fixtureFs();
    const { model } = await readProject(fs);
    const collection = model.collections[1]!;
    const list = collection.children[0] as ProjectRequest;
    const admin = collection.children[1]!;

    expect(model.extra).toEqual({});
    expect(collection.extra).toEqual({
      'x-collection': 1,
      info: { 'x-info': 'preserved' },
      _pigeon: { 'x-pigeon': 'kept' },
    });
    expect(admin.extra).toEqual({ 'x-folder': 'kept', _pigeon: { 'x-pigeon': 'kept' } });
    expect(list).toMatchObject({
      extra: {
        'x-item': 'kept',
        request: { 'x-request': 'kept' },
        protocolProfileBehavior: { 'x-profile': 'kept' },
      },
      url: { extra: { 'x-url': 'kept' } },
      headers: [{ extra: { 'x-header': 'kept' } }],
      body: { mode: 'raw', language: 'json', extra: { 'x-body': 'kept' } },
      settings: { followRedirects: true },
    });
  });

  it('maps rows, settings and file sources into the model', async () => {
    const { fs } = await fixtureFs();
    const { model } = await readProject(fs);
    const [getInvoices, payInvoice] = model.collections[0]!.children as ProjectRequest[];

    expect(getInvoices!.url.query).toEqual([
      { key: 'status', value: 'open' },
      { key: 'archived', value: '', extra: { valueNull: true } },
      { key: 'page', value: '' },
      { key: 'debug', value: '1', disabled: true, description: 'Server-side debug flag' },
    ]);
    expect(getInvoices!.settings).toEqual({ timeoutMs: 5000 });
    expect(getInvoices!.body).toEqual({ mode: 'none' });
    expect(payInvoice!.settings).toEqual({
      followRedirects: false,
      maxRedirects: 3,
      strictSSL: false,
      disableBodyPruning: true,
    });
    expect(payInvoice!.body).toEqual({ mode: 'file', src: 'receipts/invoice.pdf' });
  });
});

describe('readProject tolerance', () => {
  it('reports invalid JSON as a parse problem and loads the rest', async () => {
    const fs = new MemoryFs();
    await fs.writeFileAtomic('broken.postman_collection.json', '{ invalid');
    await fs.writeFileAtomic('good.postman_collection.json', collection('good', [item('one')]));

    const result = await readProject(fs);

    expect(result.problems).toEqual([
      expect.objectContaining({
        path: 'broken.postman_collection.json',
        kind: 'parse',
        severity: 'error',
      }),
    ]);
    expect(result.model.collections.map((c) => [c.fileKey, c.id, c.broken])).toEqual([
      ['broken', 'broken:collection:broken', true],
      ['good', 'good', undefined],
    ]);
    expect(result.model.collections[1]!.children.map((child) => child.id)).toEqual(['one']);
    // The broken file is known (hashed) but never written back.
    expect(result.files.has('broken.postman_collection.json')).toBe(true);
    expect([...serializeProject(result.model).keys()]).toEqual(['good.postman_collection.json']);
  });

  it('keeps id and name of a schema-invalid collection and reports files that are not objects', async () => {
    const fs = new MemoryFs();
    await fs.writeFileAtomic(
      'odd.postman_collection.json',
      JSON.stringify({ info: { _postman_id: 'odd-id', name: 'Odd' } }),
    );
    await fs.writeFileAtomic('list.postman_collection.json', '[]');
    await fs.writeFileAtomic('binary.postman_collection.json', new Uint8Array([0xff, 0xfe, 0x00]));
    await fs.writeFileAtomic('conflict.postman_collection.json', '<<<<<<< HEAD\n{}');

    const result = await readProject(fs);
    const [binary, conflict, list, odd] = result.model.collections;

    expect(odd).toMatchObject({ id: 'odd-id', name: 'Odd', broken: true, children: [] });
    expect(list).toMatchObject({ id: 'broken:collection:list', name: 'list', broken: true });
    expect(binary).toMatchObject({ fileKey: 'binary', broken: true });
    expect(conflict).toMatchObject({ fileKey: 'conflict', broken: true });
    expect(result.problems.map((p) => [p.path, p.kind, p.severity])).toEqual([
      ['binary.postman_collection.json', 'parse', 'error'],
      ['conflict.postman_collection.json', 'parse', 'error'],
      ['list.postman_collection.json', 'schema', 'error'],
      ['odd.postman_collection.json', 'schema', 'error'],
    ]);
    expect(serializeProject(result.model).size).toBe(0);
  });

  it('fills missing ids with stable ids that survive a reload', async () => {
    const fs = new MemoryFs();
    await fs.writeFileAtomic(
      'hand.postman_collection.json',
      JSON.stringify({
        info: { name: 'Hand-written', schema: SCHEMA },
        item: [
          {
            name: 'Folder',
            item: [
              {
                name: 'Inner',
                request: { method: 'GET', url: '/inner' },
                response: [{ name: 'OK', code: 200, status: 'OK', header: [], body: 'hi' }],
              },
            ],
          },
          { name: 'Inner', request: { method: 'GET', url: '/top' } },
        ],
      }),
    );

    const first = await readProject(fs);
    const second = await readProject(fs);
    const ids = (items: readonly ProjectItem[]): string[] =>
      items.flatMap((entry) =>
        entry.kind === 'folder'
          ? [entry.id, ...ids(entry.children)]
          : [entry.id, ...entry.examples.map((e) => e.id)],
      );
    const collectionIds = (read: typeof first) =>
      read.model.collections.flatMap((c) => [c.id, ...ids(c.children)]);

    expect(first.problems).toEqual([]);
    expect(collectionIds(second)).toEqual(collectionIds(first));
    expect(collectionIds(first).every((id) => UUID.test(id))).toBe(true);
    expect(new Set(collectionIds(first)).size).toBe(5);
    expect(first.model.collections[0]!.id).toBe(stableId('collection:hand'));
  });

  it('replaces an id used in another collection with a stable one', async () => {
    const fs = new MemoryFs();
    await fs.writeFileAtomic('a.postman_collection.json', collection('a', [item('same')]));
    await fs.writeFileAtomic('b.postman_collection.json', collection('b', [item('same')]));

    const first = await readProject(fs);
    const second = await readProject(fs);
    const childIds = (read: typeof first) =>
      read.model.collections.map((c) => c.children.map((child) => child.id));

    expect(childIds(first)).toEqual([['same'], [stableId('b#duplicate#1')]]);
    expect(childIds(second)).toEqual(childIds(first));
  });

  it('lists collections by file name, keyed by the file’s stem', async () => {
    const fs = new MemoryFs();
    for (const key of ['zz', 'aa', 'mm']) {
      await fs.writeFileAtomic(`${key}.postman_collection.json`, collection(key));
    }
    await fs.writeFileAtomic('.postman_collection.json', collection('no-stem'));
    await fs.writeFileAtomic('nested/deep.postman_collection.json', collection('deep'));
    await fs.mkdirp('folder.postman_collection.json');

    const result = await readProject(fs);
    expect(result.problems).toEqual([]);
    expect(result.model.collections.map((c) => [c.fileKey, c.id])).toEqual([
      ['aa', 'aa'],
      ['mm', 'mm'],
      ['zz', 'zz'],
    ]);
  });

  it('reads environments and globals at the top level and ignores other files', async () => {
    const fs = new MemoryFs();
    await fs.writeFileAtomic(
      'local.postman_environment.json',
      '{"id":"env-local","name":"Local","values":[{"key":"a","value":"1"}]}',
    );
    await fs.writeFileAtomic('staging.postman_environment.json', '{"name":"Staging","values":[]}');
    await fs.writeFileAtomic('bad.postman_environment.json', '{"name":"Bad"}');
    await fs.writeFileAtomic(
      'team.postman_globals.json',
      '{"id":"g","values":[{"key":"g","value":"1"}],"_postman_variable_scope":"globals"}',
    );
    await fs.writeFileAtomic('zz.postman_globals.json', '{"values":[]}');
    for (const [path, text] of UNMANAGED) await fs.writeFileAtomic(path, text);

    const result = await readProject(fs);

    expect(result.problems.map((p) => [p.path, p.kind, p.severity])).toEqual([
      ['bad.postman_environment.json', 'schema', 'error'],
      ['zz.postman_globals.json', 'schema', 'warning'],
    ]);
    expect(result.model.collections).toEqual([]);
    expect(result.model.environments.map((e) => [e.fileKey, e.id, e.name, e.broken])).toEqual([
      ['bad', 'broken:environment:bad', 'Bad', true],
      ['local', 'env-local', 'Local', undefined],
      ['staging', 'environment:staging', 'Staging', undefined],
    ]);
    expect(result.model.globals).toMatchObject({
      id: 'g',
      fileKey: 'team',
      values: [{ key: 'g' }],
    });
    expect([...result.files.keys()].sort()).toEqual([
      'bad.postman_environment.json',
      'local.postman_environment.json',
      'notes.json',
      'pigeon.json',
      'staging.postman_environment.json',
      'team.postman_globals.json',
    ]);
    expect([...serializeProject(result.model).keys()].sort()).toEqual([
      'local.postman_environment.json',
      'staging.postman_environment.json',
      'team.postman_globals.json',
    ]);
  });

  it('reads any folder as a project named after it, identified by its location', async () => {
    const empty = await readProject(new MemoryFs({ id: 'my-api' }));
    expect(empty.readOnly).toBe(false);
    expect(empty.problems).toEqual([]);
    expect(empty.model).toMatchObject({
      name: 'my-api',
      formatVersion: 1,
      collections: [],
      environments: [],
      orphanExamples: [],
    });
    expect(empty.model.id).toMatch(UUID);
    expect(empty.model.id).toBe((await projectIdentity({ kind: 'memory', id: 'my-api' })).id);
    expect((await readProject(new MemoryFs({ id: 'my-api' }))).model.id).toBe(empty.model.id);
    expect((await readProject(new MemoryFs({ id: 'other' }))).model.id).not.toBe(empty.model.id);

    // A leftover pigeon.json is just another file.
    const legacy = new MemoryFs({ id: 'legacy' });
    await legacy.writeFileAtomic('pigeon.json', '{"pigeon":{"formatVersion":2}}');
    const result = await readProject(legacy);
    expect(result.readOnly).toBe(false);
    expect(result.problems).toEqual([]);
    expect(result.model.collections).toEqual([]);
    expect(result.model.environments).toEqual([]);
  });

  it('reads Postman exports saved under other names, by their content, and writes them back there', async () => {
    const fs = new MemoryFs();
    const exported = JSON.parse(collection('travel', [item('access-token')])) as {
      info: { name: string };
    };
    exported.info.name = 'TravelVIP';
    await fs.writeFileAtomic('TravelVIP.original.postman.json', JSON.stringify(exported));
    await fs.writeFileAtomic(
      'Api Staging Env.postman.json',
      '{"id":"env-staging","name":"Api Staging Env","values":[{"key":"baseUrl","value":"https://x"}],"_postman_variable_scope":"environment"}',
    );
    await fs.writeFileAtomic(
      'team globals.json',
      '{"id":"g","values":[],"_postman_variable_scope":"globals"}',
    );
    // Look-alikes without Postman's markers, hidden files and broken JSON are left alone.
    await fs.writeFileAtomic('package.json', '{"name":"nova-api","values":[]}');
    await fs.writeFileAtomic('data.json', '{"info":{"name":"x"},"item":[]}');
    await fs.writeFileAtomic('.eslintrc.json', '{"_postman_variable_scope":"globals","values":[]}');
    await fs.writeFileAtomic('broken.json', '{ nope');

    const result = await readProject(fs);
    expect(result.problems).toEqual([]);
    expect(result.model.collections.map((c) => [c.fileKey, c.name])).toEqual([
      ['TravelVIP.original.postman.json', 'TravelVIP'],
    ]);
    expect(result.model.collections[0]!.children.map((c) => c.name)).toEqual(['access-token']);
    expect(result.model.environments.map((e) => [e.fileKey, e.name])).toEqual([
      ['Api Staging Env.postman.json', 'Api Staging Env'],
    ]);
    expect(result.model.globals?.fileKey).toBe('team globals.json');

    // Saved back under the same names; nothing else is written.
    expect([...serializeProject(result.model).keys()].sort()).toEqual([
      'Api Staging Env.postman.json',
      'TravelVIP.original.postman.json',
      'team globals.json',
    ]);
  });

  it('names native projects after their folder', async () => {
    expect(
      await projectIdentity({ kind: 'native', absolutePath: '/Users/ada/projects/my-api/' }),
    ).toMatchObject({ name: 'my-api', id: expect.stringMatching(UUID) });
    expect(
      (await projectIdentity({ kind: 'native', absolutePath: 'C:\\work\\billing' })).name,
    ).toBe('billing');
  });
});

describe('Postman item mapping', () => {
  const roundTrip = (item: Record<string, unknown>): Record<string, unknown> =>
    requestToPostmanItem(requestFromPostmanItem(item, 'key'));

  it('preserves unsupported body modes verbatim', () => {
    const body = { mode: 'soap', soap: { envelope: '<x/>' } };
    const item = {
      id: 's',
      name: 'S',
      request: { method: 'POST', url: { raw: '/soap' }, body },
    };
    const request = requestFromPostmanItem(item, 's');
    expect(request.body.mode).toBe('none');
    expect(roundTrip(item)).toEqual(item);
  });

  it('keeps the GraphQL schema file in _pigeon.graphql.schemaFile (PIGN-055)', () => {
    const item = {
      id: 'g',
      name: 'G',
      request: {
        method: 'POST',
        url: { raw: '/graphql' },
        body: { mode: 'graphql', graphql: { query: '{ me { id } }', variables: '' } },
      },
      _pigeon: { graphql: { schemaFile: 'schemas/api.graphql', 'x-keep': true } },
    };
    const request = requestFromPostmanItem(item, 'g');
    expect(request.body).toMatchObject({ mode: 'graphql', schemaFile: 'schemas/api.graphql' });
    expect(roundTrip(item)).toEqual(item);
    // Cleared: the key goes, unknown keys stay.
    expect(
      requestToPostmanItem({
        ...request,
        body: { ...request.body, schemaFile: undefined } as never,
      })['_pigeon'],
    ).toEqual({ graphql: { 'x-keep': true } });
    const plain = requestFromPostmanItem(
      { ...item, _pigeon: { graphql: { schemaFile: 's.json' } } },
      'g',
    );
    expect(plain.extra['_pigeon']).toBeUndefined();
    expect(requestToPostmanItem(plain)['_pigeon']).toEqual({ graphql: { schemaFile: 's.json' } });
  });

  it('maps GraphQL bodies; the operation name lives in _pigeon unless the file has it (PIGN-032)', () => {
    const body = { mode: 'graphql', graphql: { query: '{ me { id } }', variables: '{"a": 1}' } };
    const item = {
      id: 'g',
      name: 'G',
      request: { method: 'POST', url: { raw: '/graphql' }, body },
    };
    const request = requestFromPostmanItem(item, 'g');
    expect(request.body).toEqual({
      mode: 'graphql',
      query: '{ me { id } }',
      variables: '{"a": 1}',
    });
    expect(roundTrip(item)).toEqual(item);

    const named = requestFromPostmanItem({ ...item, _pigeon: { operationName: 'Me' } }, 'g');
    expect(named.body).toMatchObject({ operationName: 'Me' });
    expect(
      requestToPostmanItem({ ...named, body: { ...named.body, operationName: 'Other' } as never }),
    ).toMatchObject({
      _pigeon: { operationName: 'Other' },
      request: { body: { graphql: { query: '{ me { id } }' } } },
    });
    // A file that keeps operationName (and unknown keys) inside `graphql` gets it back there.
    const inline = {
      ...item,
      request: {
        ...item.request,
        body: {
          mode: 'graphql',
          graphql: { query: 'q', variables: '', operationName: 'Q', 'x-g': 1 },
        },
      },
    };
    expect(requestFromPostmanItem(inline, 'g').body).toMatchObject({ operationName: 'Q' });
    expect(roundTrip(inline)).toEqual(inline);
    // Variables given as an object (not Postman) become JSON text.
    const objectVariables = requestFromPostmanItem(
      {
        ...item,
        request: {
          ...item.request,
          body: { mode: 'graphql', graphql: { query: 'q', variables: { a: 1 } } },
        },
      },
      'g',
    );
    expect(objectVariables.body).toMatchObject({ variables: '{\n  "a": 1\n}' });
  });

  it('keeps raw options and an unknown raw language unchanged', () => {
    const item = {
      id: 'r',
      name: 'R',
      request: {
        method: 'POST',
        url: { raw: '/r' },
        body: { mode: 'raw', raw: 'a: 1', options: { raw: { language: 'yaml' }, extra: true } },
      },
    };
    expect(requestFromPostmanItem(item, 'r').body).toMatchObject({ language: 'text' });
    expect(roundTrip(item)).toEqual(item);
  });

  it('writes a changed raw language and omits default options', () => {
    const request = requestFromPostmanItem(
      { id: 'r', name: 'R', request: { method: 'post', url: '/r' } },
      'r',
    );
    expect(request.method).toBe('POST');
    expect(request.url).toEqual({ raw: '/r', query: [], pathVariables: [], extra: {} });
    request.body = { mode: 'raw', raw: '{}', language: 'json' };
    expect(requestToPostmanItem(request)['request']).toMatchObject({
      body: { mode: 'raw', raw: '{}', options: { raw: { language: 'json' } } },
    });
    request.body = { mode: 'raw', raw: 'x', language: 'text' };
    expect((requestToPostmanItem(request)['request'] as { body: unknown }).body).toEqual({
      mode: 'raw',
      raw: 'x',
    });
  });

  it('round-trips disabled bodies, invalid descriptions, non-array events and odd values', () => {
    const item = {
      id: 'x',
      name: 'X',
      request: {
        method: 'GET',
        url: { raw: '/x', protocol: 'https', host: ['x'] },
        header: [{ key: 'n', value: 'v', description: 42 }],
        body: { mode: 'none', disabled: true },
        description: { content: 'Doc', type: 'text/markdown' },
      },
      event: 'not-an-array',
    };
    const request = requestFromPostmanItem(item, 'x');
    expect(request.headers[0]).toEqual({ key: 'n', value: 'v', extra: { description: 42 } });
    expect(request.url.extra).toEqual({});
    const written = requestToPostmanItem(request);
    expect(written).toEqual({ ...item, request: { ...item.request, url: { raw: '/x' } } });

    const numeric = requestFromPostmanItem(
      {
        id: 'n',
        name: 'N',
        request: { method: 'GET', url: '/n', header: [{ key: 'a', value: 5 }, { key: 'b' }] },
      },
      'n',
    );
    expect(numeric.headers).toEqual([
      { key: 'a', value: '5' },
      { key: 'b', value: '' },
    ]);
  });

  it('keeps unknown file-body keys and form-data rows with invalid src', () => {
    const item = {
      id: 'f',
      name: 'F',
      request: {
        method: 'POST',
        url: { raw: '/f' },
        body: {
          mode: 'formdata',
          formdata: [
            { key: 'bad', type: 'file', src: [1] },
            { key: 'txt', value: 'v', type: 'text' },
          ],
        },
      },
    };
    expect(roundTrip(item)).toEqual({
      ...item,
      request: {
        ...item.request,
        body: {
          mode: 'formdata',
          formdata: [
            { key: 'bad', value: '', type: 'file', src: [1] },
            item.request.body.formdata[1],
          ],
        },
      },
    });
    const file = {
      id: 'b',
      name: 'B',
      request: {
        method: 'POST',
        url: { raw: '/b' },
        body: { mode: 'file', file: { content: 'x' } },
      },
    };
    expect(roundTrip(file)).toEqual(file);
  });
});

describe('createEmptyProject', () => {
  it('creates one empty collection file named after the project that reads back cleanly', async () => {
    const created = createEmptyProject('New project');
    const collectionId = created.model.collections[0]!.id;

    expect(created.model).toMatchObject({
      name: 'New project',
      formatVersion: 1,
      collections: [{ kind: 'collection', name: 'New project', fileKey: 'new-project' }],
      environments: [],
    });
    expect([...created.files.keys()]).toEqual(['new-project.postman_collection.json']);
    expect(decoder.decode(created.files.get('new-project.postman_collection.json'))).toBe(
      `{\n\t"info": {\n\t\t"_postman_id": "${collectionId}",\n\t\t"name": "New project",\n\t\t"schema": "${SCHEMA}"\n\t},\n\t"item": []\n}\n`,
    );

    const fs = new MemoryFs();
    for (const [path, bytes] of created.files) await fs.writeFileAtomic(path, bytes);
    const read = await readProject(fs);
    expect(read.problems).toEqual([]);
    expect(read.model.collections).toEqual(created.model.collections);
    expect(serializeProject(read.model)).toEqual(created.files);
  });
});

// --- helpers -----------------------------------------------------------------------------------

/** Files that are not part of a project: never read or written. */
const UNMANAGED: ReadonlyArray<readonly [string, string]> = [
  ['README.md', '# Notes'],
  ['notes.json', '{"info":{"name":"Not Postman"},"item":[]}'],
  ['pigeon.json', '{"pigeon":{"formatVersion":1}}'],
  ['collections/users-api/collection.json', '{}'],
  ['environments/local.postman_environment.json', '{"name":"Nested","values":[]}'],
  ['sub/other.postman_collection.json', '{ invalid'],
];

function item(id: string): Record<string, unknown> {
  return { id, name: id, request: { method: 'GET', url: { raw: `/${id}` } } };
}

function collection(id: string, items: unknown[] = []): string {
  return JSON.stringify({ info: { _postman_id: id, name: id, schema: SCHEMA }, item: items });
}

async function fixtureFs(): Promise<{ fs: MemoryFs; files: Map<string, Uint8Array> }> {
  const fs = new MemoryFs();
  const files = new Map<string, Uint8Array>();
  await copyDirectory(fixtureDirectory, '', fs, files);
  return { fs, files };
}

async function copyDirectory(
  localDirectory: string,
  projectDirectory: string,
  fs: MemoryFs,
  files: Map<string, Uint8Array>,
): Promise<void> {
  for (const entry of await readdir(localDirectory, { withFileTypes: true })) {
    const projectPath = projectDirectory === '' ? entry.name : `${projectDirectory}/${entry.name}`;
    const localPath = join(localDirectory, entry.name);
    if (entry.isDirectory()) {
      await copyDirectory(localPath, projectPath, fs, files);
      continue;
    }
    const bytes = new Uint8Array(await readFile(localPath));
    files.set(projectPath, bytes);
    await fs.writeFileAtomic(projectPath, bytes);
  }
}

describe('managed paths', () => {
  it('matches file-format.md §1.1', async () => {
    const { hasPostmanSuffix, isManagedPath, isProjectFile } =
      await import('../src/project/managed');
    for (const path of [
      'users-api.postman_collection.json',
      'local.postman_environment.json',
      'globals.postman_globals.json',
      'Team Globals.postman_globals.json',
    ]) {
      expect(isManagedPath(path), path).toBe(true);
      expect(isProjectFile(path), path).toBe(true);
      expect(hasPostmanSuffix(path), path).toBe(true);
    }
    // Any other top-level JSON file is looked at; only its content makes it a Postman file.
    for (const path of ['TravelVIP.postman.json', 'notes.json', 'pigeon.json', 'Data.JSON']) {
      expect(isManagedPath(path), path).toBe(true);
      expect(hasPostmanSuffix(path), path).toBe(false);
    }
    for (const path of [
      'README.md',
      '.gitattributes',
      'INSTRUCTIONS.md',
      '.postman_collection.json',
      '.eslintrc.json',
      'collections/users-api/collection.json',
      'collections/users-api/x.request.json',
      'nested/x.postman_collection.json',
      'environments/local.postman_environment.json',
      'examples/users-api/list-users/compare.json',
      'users-api.postman_collection.json.bak',
    ]) {
      expect(isManagedPath(path), path).toBe(false);
      expect(isProjectFile(path), path).toBe(false);
      expect(hasPostmanSuffix(path), path).toBe(false);
    }
  });
});
