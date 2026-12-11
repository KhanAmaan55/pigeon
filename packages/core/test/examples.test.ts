import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ProjectFileSystem } from '@pigeon/platform';
import { MEMORY_CAPABILITIES, MemoryAppState, MemoryFs, MockTransport } from '@pigeon/platform';
import { describe, expect, it } from 'vitest';

import type { NormalizedResponse } from '../src/index';
import {
  buildScopes,
  createExecutionContext,
  exampleFromResponse,
  normalizeResponse,
  ProjectSession,
  RequestExecutor,
  SECRET_MASK,
} from '../src/index';

const fixtureDirectory = join(import.meta.dirname, '../../fixtures/projects/examples');

async function copyInto(fs: ProjectFileSystem, local: string, prefix = ''): Promise<void> {
  for (const entry of await readdir(local, { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) await copyInto(fs, join(local, entry.name), path);
    else await fs.writeFileAtomic(path, new Uint8Array(await readFile(join(local, entry.name))));
  }
}

const FILE = 'users-api.postman_collection.json';

type JsonItem = { id: string; item?: JsonItem[]; response?: Array<Record<string, unknown>> };

/** Item `id` of a parsed collection file. */
function itemIn(items: readonly JsonItem[], id: string): JsonItem | undefined {
  for (const item of items) {
    if (item.id === id) return item;
    const found = item.item && itemIn(item.item, id);
    if (found) return found;
  }
  return undefined;
}

/** The examples fixture; `withoutExamples` drops every example (a project before any save). */
async function open({ withoutExamples = false } = {}) {
  const fs = new MemoryFs();
  await copyInto(fs, fixtureDirectory);
  if (withoutExamples) {
    const strip = (items: JsonItem[]): JsonItem[] =>
      items.map(({ response: _response, ...item }) =>
        item.item ? { ...item, item: strip(item.item) } : item,
      );
    const file = JSON.parse(await fs.readText(FILE));
    file.item = strip(file.item);
    await fs.writeFileAtomic(FILE, `${JSON.stringify(file, null, '\t')}\n`);
  }
  const session = await ProjectSession.fromFs(fs, { appState: new MemoryAppState() });
  return { fs, session };
}

async function readItem(fs: ProjectFileSystem, id: string): Promise<JsonItem> {
  return itemIn(JSON.parse(await fs.readText(FILE)).item, id)!;
}

const fixtureText = (path: string) => readFile(join(fixtureDirectory, path), 'utf8');

function response(init: {
  status?: number;
  statusText?: string;
  headers?: Array<[string, string]>;
  body: string | Uint8Array;
}): NormalizedResponse {
  return normalizeResponse({
    status: init.status ?? 200,
    statusText: init.statusText ?? 'OK',
    headers: init.headers ?? [],
    body: typeof init.body === 'string' ? new TextEncoder().encode(init.body) : init.body,
    url: 'https://api.example.test/users?limit=20',
    redirects: [],
    timings: { startedAt: 0, totalMs: 5 },
    headersRestricted: false,
  });
}

describe('save as example (PIGN-027)', () => {
  it('writes the example into the request’s response[] as in the golden fixture', async () => {
    const { fs, session } = await open({ withoutExamples: true });
    const request = session.findRequest('list-users')!;
    expect(request.examples).toEqual([]);
    const example = exampleFromResponse(
      request,
      response({
        headers: [
          ['Content-Type', 'application/json; charset=utf-8'],
          ['Date', 'Thu, 19 Nov 2026 10:00:00 GMT'],
          ['ETag', 'W/"abc"'],
          ['Set-Cookie', 'sid=1; Path=/'],
          ['X-Request-Id', 'req-1'],
          ['Content-Length', '58'],
        ],
        body: '[{"id":1,"name":"Ada Lovelace","big":12345678901234567890}]',
      }),
      { id: 'example-200' },
    );
    expect(example.name).toBe('200 OK');
    session.apply({ type: 'createExample', requestId: 'list-users', example });
    expect(session.isUnsaved('list-users')).toBe(true);

    const { plan } = await session.saveForCommit();
    expect(plan.writes.map((w) => w.path)).toEqual([FILE]);
    const golden = itemIn(JSON.parse(await fixtureText(FILE)).item, 'list-users')!;
    expect((await readItem(fs, 'list-users')).response).toEqual([golden.response![0]]);
    // The text body is inline, pretty-printed, with its big number intact.
    expect(await fs.readText(FILE)).toContain(
      '"body": "[\\n  {\\n    \\"id\\": 1,\\n    \\"name\\": \\"Ada Lovelace\\",\\n    \\"big\\": 12345678901234567890\\n  }\\n]\\n"',
    );
  });

  it('stores binary bodies byte for byte as _pigeon.bodyBase64, and no body without one', async () => {
    const { fs, session } = await open({ withoutExamples: true });
    const bytes = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 255, 254, 0x0a);
    const request = session.findRequest('list-users')!;
    session.apply({
      type: 'createExample',
      requestId: 'list-users',
      example: exampleFromResponse(
        request,
        response({ headers: [['Content-Type', 'image/png']], body: bytes }),
        { name: 'Avatar' },
      ),
    });
    session.apply({
      type: 'createExample',
      requestId: 'delete-user',
      example: exampleFromResponse(
        session.findRequest('delete-user')!,
        response({ status: 204, statusText: '', body: '' }),
      ),
    });
    await session.saveForCommit();
    const [avatar] = (await readItem(fs, 'list-users')).response!;
    expect(avatar).toMatchObject({
      name: 'Avatar',
      _pigeon: { bodyBase64: Buffer.from(bytes).toString('base64') },
    });
    expect(avatar).not.toHaveProperty('body');
    const [noContent] = (await readItem(fs, 'delete-user')).response!;
    expect(noContent).toMatchObject({ name: '204 No Content', code: 204 });
    expect(noContent).not.toHaveProperty('body');
    expect(noContent).not.toHaveProperty('_pigeon');

    const reopened = await ProjectSession.fromFs(fs, { appState: new MemoryAppState() });
    const body = reopened.findRequest('list-users')!.examples[0]!.response.body;
    expect(body.kind === 'binary' && Buffer.from(body.base64, 'base64')).toEqual(
      Buffer.from(bytes),
    );
  });

  it('keeps invalid JSON as a text body', () => {
    const example = exampleFromResponse(
      {
        method: 'GET',
        url: { raw: '', query: [], pathVariables: [], extra: {} },
        headers: [],
        body: { mode: 'none' },
      },
      response({ headers: [['Content-Type', 'application/json']], body: '{oops' }),
    );
    expect(example.response.body).toEqual({ kind: 'text', text: '{oops', format: 'text' });
    expect(example.response.previewLanguage).toBe('text');
  });

  it('never writes the secrets a send resolved', async () => {
    const { fs, session } = await open({ withoutExamples: true });
    session.apply({
      type: 'createEnvironment',
      id: 'env',
      name: 'Local',
      values: [{ key: 'token', value: '', type: 'secret', enabled: true }],
    });
    session.setCurrentValue('env:env', 'token', 'super-secret-token');
    session.apply({
      type: 'updateRequest',
      id: 'list-users',
      patch: {
        headers: [
          { key: 'Accept', value: 'application/json' },
          { key: 'X-Token', value: '{{token}}' },
        ],
      },
    });
    const request = session.findRequest('list-users')!;
    // An echo server reflects the header in the body and a response header.
    const transport = new MockTransport().on({ url: /./ }, (req) => ({
      headers: [
        ['Content-Type', 'application/json'],
        ['X-Echo-Token', req.headers.find(([k]) => k === 'X-Token')![1]],
      ],
      body: JSON.stringify({ headers: Object.fromEntries(req.headers) }),
    }));
    let secrets: readonly string[] = [];
    const result = await new RequestExecutor(transport).execute(
      request,
      createExecutionContext({
        capabilities: MEMORY_CAPABILITIES,
        scopes: buildScopes(session.getWorkingModel(), {
          environmentId: 'env',
          currentValues: (key) => session.currentValues(key),
          itemId: 'list-users',
        }),
      }),
      { onPrepared: (req) => (secrets = req.meta.secretValues) },
    );
    expect(result.response?.bodyText).toContain('super-secret-token');
    const example = exampleFromResponse(request, result.response!, { secretValues: secrets });
    expect(JSON.stringify(example)).not.toContain('super-secret-token');
    expect(example.response.headers).toContainEqual({ key: 'X-Echo-Token', value: SECRET_MASK });
    // The definition keeps the variable, never the value.
    expect(example.request?.headers[1]).toEqual({ key: 'X-Token', value: '{{token}}' });
    session.apply({ type: 'createExample', requestId: 'list-users', example });
    await session.saveForCommit();
    for (const entry of await fs.list('', { recursive: true })) {
      if (entry.kind === 'file') {
        expect(await fs.readText(entry.path), entry.path).not.toContain('super-secret-token');
      }
    }
  });
});

describe('examples follow their request', () => {
  it('renaming the request keeps its examples inline in the collection file', async () => {
    const { fs, session } = await open();
    session.apply({ type: 'renameItem', id: 'list-users', name: 'All users' });
    const { plan } = await session.saveForCommit();
    expect(plan.writes.map((w) => w.path)).toEqual([FILE]);
    expect(plan.renames).toEqual([]);
    expect(plan.deletes).toEqual([]);
    const item = await readItem(fs, 'list-users');
    expect(item).toMatchObject({ name: 'All users' });
    expect(item.response!.map((r) => r['id'])).toEqual(['example-200', 'example-avatar']);
  });

  it('moving a request out of a folder takes its examples along', async () => {
    const { fs, session } = await open();
    session.apply({ type: 'moveItem', id: 'delete-user', parentId: 'users-collection', index: 0 });
    await session.saveForCommit();
    const file = JSON.parse(await fs.readText(FILE));
    expect(file.item.map((i: JsonItem) => i.id)).toEqual([
      'delete-user',
      'list-users',
      'admin-folder',
    ]);
    expect(file.item[0].response.map((r: { id: string }) => r.id)).toEqual(['example-204']);
    expect(itemIn(file.item, 'admin-folder')!.item).toEqual([]);
  });

  it('editing an example body changes only its body line of the collection file', async () => {
    const { fs, session } = await open();
    const example = session.findRequest('list-users')!.examples[0]!;
    session.apply({
      type: 'updateExample',
      id: example.id,
      patch: {
        response: { ...example.response, body: { kind: 'text', text: '[]\n', format: 'json' } },
      },
    });
    const { plan } = await session.saveForCommit();
    expect(plan.writes.map((w) => w.path)).toEqual([FILE]);
    expect(plan.deletes).toEqual([]);
    const before = (await fixtureText(FILE)).split('\n');
    const after = (await fs.readText(FILE)).split('\n');
    expect(after).toHaveLength(before.length);
    const changed = before.flatMap((line, i) => (line === after[i] ? [] : [after[i]]));
    expect(changed).toEqual(['\t\t\t\t\t"body": "[]\\n"']);
  });

  it('renaming an example renames it in place; deleting the request deletes its examples', async () => {
    const { fs, session } = await open();
    const example = session.findRequest('list-users')!.examples[0]!;
    session.apply({ type: 'renameExample', id: example.id, name: 'Success' });
    const renamed = await session.saveForCommit();
    expect(renamed.plan.writes.map((w) => w.path)).toEqual([FILE]);
    expect(renamed.plan.renames).toEqual([]);
    expect((await readItem(fs, 'list-users')).response!.map((r) => r['name'])).toEqual([
      'Success',
      'Avatar',
    ]);

    session.apply({ type: 'deleteItem', id: 'list-users' });
    const deleted = await session.saveForCommit();
    expect(deleted.plan.writes.map((w) => w.path)).toEqual([FILE]);
    expect(deleted.plan.deletes).toEqual([]);
    const text = await fs.readText(FILE);
    expect(text).not.toContain('example-200');
    expect(text).not.toContain('example-avatar');
    expect(text).toContain('example-204');
  });

  it('duplicating a request gives its examples new ids pointing at the copy', async () => {
    const { session } = await open();
    session.apply({ type: 'duplicateItem', id: 'list-users', newId: 'copy' });
    const copy = session.findRequest('copy')!;
    const original = session.findRequest('list-users')!;
    expect(copy.examples.map((e) => e.requestId)).toEqual(['copy', 'copy']);
    expect(copy.examples.map((e) => e.id)).not.toContain(original.examples[0]!.id);
    session.apply({ type: 'duplicateExample', id: original.examples[0]!.id, newId: 'dup' });
    expect(session.findRequest('list-users')!.examples.map((e) => e.fileKey)).toEqual([
      '200-ok',
      '200-ok-copy',
      'avatar',
    ]);
  });
});
