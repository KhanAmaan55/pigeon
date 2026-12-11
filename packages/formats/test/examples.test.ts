import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MemoryFs } from '@pigeon/platform';
import { describe, expect, it } from 'vitest';

import type { ProjectModel, ProjectRequest } from '../src/index';
import {
  decodeBase64,
  encodeBase64,
  exampleBodyFileName,
  exampleBodyFromFile,
  exportCollection,
  isManagedPath,
  readProject,
  serializeProject,
} from '../src/index';

const fixtureDirectory = fileURLToPath(
  new URL('../../fixtures/projects/examples/', import.meta.url),
);
const decoder = new TextDecoder();

async function copyInto(
  local: string,
  project: string,
  fs: MemoryFs,
  files: Map<string, Uint8Array>,
) {
  for (const entry of await readdir(local, { withFileTypes: true })) {
    const path = project === '' ? entry.name : `${project}/${entry.name}`;
    if (entry.isDirectory()) {
      await copyInto(join(local, entry.name), path, fs, files);
      continue;
    }
    const bytes = new Uint8Array(await readFile(join(local, entry.name)));
    files.set(path, bytes);
    await fs.writeFileAtomic(path, bytes);
  }
}

async function fixture() {
  const fs = new MemoryFs();
  const files = new Map<string, Uint8Array>();
  await copyInto(fixtureDirectory, '', fs, files);
  return { files, result: await readProject(fs) };
}

function request(model: ProjectModel, id: string): ProjectRequest {
  const visit = (
    items: ProjectModel['collections'][number]['children'],
  ): ProjectRequest | undefined => {
    for (const item of items) {
      if (item.kind === 'request' && item.id === id) return item;
      if (item.kind === 'folder') {
        const found = visit(item.children);
        if (found) return found;
      }
    }
    return undefined;
  };
  return visit(model.collections[0]!.children)!;
}

describe('golden fixture: projects/examples (PIGN-027)', () => {
  it('round-trips inline examples byte-for-byte', async () => {
    const { files, result } = await fixture();
    const serialized = serializeProject(result.model);
    if (process.env['UPDATE_GOLDEN'] === '1') {
      for (const [path, bytes] of serialized) {
        await mkdir(dirname(join(fixtureDirectory, path)), { recursive: true });
        await writeFile(join(fixtureDirectory, path), bytes);
      }
      return;
    }
    const managed = [...files.keys()].filter(isManagedPath).sort();
    expect([...serialized.keys()].sort()).toEqual(managed);
    for (const [path, bytes] of serialized) {
      expect(decoder.decode(bytes), path).toBe(decoder.decode(files.get(path)));
      expect(bytes, path).toEqual(files.get(path));
    }
    // Every example file and sidecar was hashed (known paths for the commit planner).
    for (const path of managed) expect(result.files.has(path), path).toBe(true);
  });

  it('attaches examples to their request, sorted by file key, with typed bodies', async () => {
    const { result } = await fixture();
    const list = request(result.model, 'list-users');
    expect(list.examples.map((e) => e.fileKey)).toEqual(['200-ok', 'avatar']);
    const [ok, avatar] = list.examples;
    expect(ok).toMatchObject({
      id: 'example-200',
      requestId: 'list-users',
      name: '200 OK',
      request: { method: 'GET', url: { raw: '{{baseUrl}}/users?limit=20' } },
      response: {
        code: 200,
        status: 'OK',
        previewLanguage: 'json',
        headers: [{ key: 'Content-Type', value: 'application/json; charset=utf-8' }],
        body: { kind: 'text', format: 'json' },
      },
    });
    expect(ok!.response.body.kind === 'text' && ok!.response.body.text).toContain(
      '12345678901234567890',
    );
    expect(avatar!.response.body.kind).toBe('binary');
    expect(
      avatar!.response.body.kind === 'binary' && [...decodeBase64(avatar!.response.body.base64)],
    ).toEqual([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 255, 254, 0x0a]);
    expect(avatar!.response.responseTimeMs).toBe(12);
    expect(avatar!.extra).toEqual({ 'x-example': 'kept', _pigeon: { 'x-pigeon': 'kept' } });

    const deleteUser = request(result.model, 'delete-user');
    expect(deleteUser.examples[0]).toMatchObject({
      fileKey: '204-no-content',
      response: { code: 204, body: { kind: 'none' } },
    });
    expect(exampleBodyFileName(deleteUser.examples[0]!)).toBeUndefined();
  });

  it('keeps every example inside its request: no orphans, no problems', async () => {
    const { result } = await fixture();
    expect(result.problems).toEqual([]);
    expect(result.model.orphanExamples).toEqual([]);
    expect(result.model.orphanComparisons ?? []).toEqual([]);
    expect(result.model.collections[0]!.id).toBe('users-collection');
  });

  it('stores a binary body as _pigeon.bodyBase64 in the project file, text in a plain export', async () => {
    const { result } = await fixture();
    const list = request(result.model, 'list-users');
    const [ok] = list.examples;
    const projectFile = JSON.parse(
      decoder.decode(serializeProject(result.model).get('users-api.postman_collection.json')),
    );
    const written = projectFile.item[0].response[1];
    expect(written).toMatchObject({
      id: 'example-avatar',
      _pigeon: { 'x-pigeon': 'kept', bodyBase64: 'iVBORwABAv/+Cg==' },
    });
    expect(written).not.toHaveProperty('body');
    // Text bodies are inline, as Postman keeps them.
    expect(ok!.response.body.kind === 'text' && ok!.response.body.text).toBe(
      projectFile.item[0].response[0].body,
    );

    // A plain Postman export has no `_pigeon` and keeps the bytes as Latin-1 text.
    const plain = exportCollection(result.model.collections[0]!);
    const exported = (plain.data['item'] as Array<{ response: Record<string, unknown>[] }>)[0]!
      .response[1]!;
    expect(exported).not.toHaveProperty('_pigeon');
    expect(exported['body']).toBe('\x89PNG\x00\x01\x02\xff\xfe\n');
    expect(plain.warnings).toEqual([
      'Example "Avatar" of "List users" has a binary body, exported as text.',
    ]);
  });

  it('writes examples inside their request’s item (rename and move follow)', async () => {
    const { result } = await fixture();
    const collection = result.model.collections[0]!;
    const list = request(result.model, 'list-users');
    list.fileKey = 'all-users';
    // Move the request into the Admin folder.
    collection.children = collection.children.filter((child) => child !== list);
    const admin = collection.children.find((child) => child.id === 'admin-folder')!;
    if (admin.kind === 'folder') admin.children.push(list);

    const files = serializeProject(result.model);
    expect([...files.keys()]).toEqual(['users-api.postman_collection.json']);
    const written = JSON.parse(decoder.decode(files.get('users-api.postman_collection.json')));
    expect(written.item.map((entry: { id: string }) => entry.id)).toEqual(['admin-folder']);
    const moved = written.item[0].item[1];
    expect(moved.id).toBe('list-users');
    expect(moved.response.map((e: { id: string }) => e.id)).toEqual([
      'example-200',
      'example-avatar',
    ]);

    const fs = new MemoryFs();
    for (const [path, bytes] of files) await fs.writeFileAtomic(path, bytes);
    const reread = await readProject(fs);
    expect(request(reread.model, 'list-users').examples).toEqual(list.examples);
  });
});

describe('example sidecars', () => {
  it('reads text extensions as text unless they are not UTF-8, everything else as bytes', () => {
    const text = new TextEncoder().encode('{"a":1}\n');
    expect(exampleBodyFromFile('x.body.json', text)).toEqual({
      kind: 'text',
      text: '{"a":1}\n',
      format: 'json',
    });
    expect(exampleBodyFromFile('x.body.txt', Uint8Array.of(0xff, 0xfe))).toEqual({
      kind: 'binary',
      base64: '//4=',
    });
    expect(exampleBodyFromFile('x.body.bin', text).kind).toBe('binary');
    expect(exampleBodyFromFile('x.body.js', text)).toMatchObject({ format: 'javascript' });
  });

  it('names sidecars from the example file key and body format', () => {
    const name = (body: Parameters<typeof exampleBodyFileName>[0]['response']['body']) =>
      exampleBodyFileName({
        fileKey: '200-ok',
        response: { code: 200, status: 'OK', headers: [], cookies: [], body },
      });
    expect(name({ kind: 'text', text: '', format: 'xml' })).toBe('200-ok.body.xml');
    expect(name({ kind: 'text', text: '', format: 'text' })).toBe('200-ok.body.txt');
    expect(name({ kind: 'text', text: '', format: 'html' })).toBe('200-ok.body.html');
    expect(name({ kind: 'binary', base64: '' })).toBe('200-ok.body.bin');
    expect(name({ kind: 'none' })).toBeUndefined();
  });

  it('base64 round-trips every byte value and length', () => {
    for (let length = 0; length < 260; length += 37) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 7) % 256);
      expect(decodeBase64(encodeBase64(bytes))).toEqual(bytes);
    }
    expect(encodeBase64(new TextEncoder().encode('ab'))).toBe('YWI=');
  });
});

describe('_pigeon.compare (PIGN-035)', () => {
  it('attaches the comparison config to its request and writes only what it sets', async () => {
    const { result } = await fixture();
    const list = request(result.model, 'list-users');
    expect(list.comparison).toEqual({
      body: { additionalFields: 'fail' },
      rules: [
        { path: '$.meta', ignore: true, note: 'server stamps' },
        { path: '$[*].nickname', optional: true, nullable: true },
      ],
      extra: { 'x-compare': 'kept' },
    });
    // The config is moved out of the item's `_pigeon` into `comparison`.
    expect(list.extra['_pigeon']).toBeUndefined();
    expect(request(result.model, 'delete-user').comparison).toBeUndefined();
  });

  it('sorts rules by path, keeps the config on the request item, drops empty configs', async () => {
    const { comparisonToFile, isEmptyComparison } = await import('../src/index');
    expect(
      comparisonToFile('r', {
        rules: [
          { path: '$.b', ignore: true },
          { path: '$.a', optional: true },
          { path: '$.a', nullable: true },
        ],
        extra: {},
      }),
    ).toEqual({
      pigeonCompare: 1,
      requestId: 'r',
      rules: [
        { path: '$.a', nullable: true },
        { path: '$.a', optional: true },
        { path: '$.b', ignore: true },
      ],
    });
    expect(isEmptyComparison({ rules: [], extra: {} })).toBe(true);

    const { result } = await fixture();
    const list = request(result.model, 'list-users');
    const listItem = () =>
      JSON.parse(
        decoder.decode(serializeProject(result.model).get('users-api.postman_collection.json')),
      ).item[0];
    list.comparison = {
      status: 'exact',
      rules: [
        { path: '$.z', ignore: true },
        { path: '$.a', optional: true },
      ],
      extra: {},
    };
    // No `pigeonCompare` / `requestId` inside a request item.
    expect(listItem()._pigeon).toEqual({
      compare: {
        status: 'exact',
        rules: [
          { path: '$.a', optional: true },
          { path: '$.z', ignore: true },
        ],
      },
    });
    list.comparison = { rules: [], extra: {} };
    expect(listItem()).not.toHaveProperty('_pigeon');
    list.extra['_pigeon'] = { 'x-keep': 1 };
    list.comparison = { rules: [{ path: '$.id', dynamic: true }], extra: {} };
    expect(listItem()._pigeon).toEqual({
      'x-keep': 1,
      compare: { rules: [{ path: '$.id', dynamic: true }] },
    });
  });
});
