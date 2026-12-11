import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { MemoryFs } from '@pigeon/platform';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  collectProjectFiles,
  exportProjectZip,
  importProjectZip,
  readProjectZip,
} from '../src/index';

const fixtureDirectory = join(import.meta.dirname, '../../fixtures/projects/basic');

async function copyInto(fs: MemoryFs, local: string, prefix = ''): Promise<void> {
  for (const entry of await readdir(local, { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) await copyInto(fs, join(local, entry.name), path);
    else await fs.writeFileAtomic(path, new Uint8Array(await readFile(join(local, entry.name))));
  }
}

describe('project zip', () => {
  it('exports project files only and imports them byte-equal', async () => {
    const source = new MemoryFs();
    await copyInto(source, fixtureDirectory);
    await source.writeFileAtomic(
      'local.postman_environment.json',
      '{"name":"Local","values":[]}\n',
    );
    await source.writeFileAtomic('globals.postman_globals.json', '{"values":[]}\n');
    await source.writeFileAtomic('README.md', '# notes\n');
    await source.writeFileAtomic('docs/users-api.postman_collection.json', '{}');

    const zip = await exportProjectZip(source);
    expect(await exportProjectZip(source)).toEqual(zip); // deterministic

    const target = new MemoryFs();
    const contents = await importProjectZip(zip, target);
    expect(contents.projectName).toBeUndefined();
    expect(contents.skipped).toEqual([]);
    const before = await collectProjectFiles(source);
    const after = await collectProjectFiles(target);
    expect([...before.keys()].sort()).toEqual([
      'billing.postman_collection.json',
      'globals.postman_globals.json',
      'local.postman_environment.json',
      'users-api.postman_collection.json',
    ]);
    expect([...after.keys()]).toEqual([...before.keys()]);
    for (const [path, bytes] of before) expect(after.get(path), path).toEqual(bytes);
    expect(await target.exists('README.md')).toBe(false);
    expect(await target.exists('docs/users-api.postman_collection.json')).toBe(false);
  });

  it('unwraps a single top-level folder and skips unsafe or unmanaged entries', async () => {
    const zip = zipSync({
      'my-api/a.postman_collection.json': strToU8('{}'),
      'my-api/local.postman_environment.json': strToU8('{}'),
      'my-api/notes.txt': strToU8('x'),
      'my-api/sub/b.postman_collection.json': strToU8('{}'),
      'my-api/../evil.postman_collection.json': strToU8('x'),
      'other/c.postman_collection.json': strToU8('{}'),
    });
    const contents = await readProjectZip(zip);
    expect([...contents.files.keys()].sort()).toEqual([
      'a.postman_collection.json',
      'local.postman_environment.json',
    ]);
    expect(contents.projectName).toBe('my-api');
    expect(contents.skipped).toEqual([
      'my-api/../evil.postman_collection.json',
      'my-api/notes.txt',
      'my-api/sub/b.postman_collection.json',
      'other/c.postman_collection.json',
    ]);
  });

  it('rejects archives without Postman files and non-zip bytes', async () => {
    await expect(readProjectZip(zipSync({ 'a.txt': strToU8('x') }))).rejects.toThrow(
      /no Postman collection or environment files/,
    );
    await expect(
      readProjectZip(zipSync({ 'pigeon.json': strToU8('{"name":"Old"}') })),
    ).rejects.toThrow(/not a Pigeon project/);
    await expect(readProjectZip(new Uint8Array([1, 2, 3]))).rejects.toThrow(/not a valid zip/);
    const unnamed = await readProjectZip(
      zipSync({ 'globals.postman_globals.json': strToU8('not json') }),
    );
    expect(unnamed.projectName).toBeUndefined();
    expect([...unnamed.files.keys()]).toEqual(['globals.postman_globals.json']);
  });
});
