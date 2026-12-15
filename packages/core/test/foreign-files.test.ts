import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { MemoryFs } from '@pigeon/platform';
import { describe, expect, it } from 'vitest';

import { findForeignImports, initializeProject } from '../src/index';

const fixtures = join(import.meta.dirname, '../../fixtures');
const fixture = async (path: string) => new Uint8Array(await readFile(join(fixtures, path)));
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

const empty = { environmentNames: [], hasGlobals: false };

async function folderWith(files: Record<string, Uint8Array>): Promise<MemoryFs> {
  const fs = new MemoryFs({ id: 'folder' });
  for (const [path, bytes] of Object.entries(files)) await fs.writeFileAtomic(path, bytes);
  return fs;
}

describe('findForeignImports', () => {
  it('finds Apidog and Echo API exports among the folder files, under any name', async () => {
    const fs = await folderWith({
      'apidog envs.json': await fixture('apidog/environment-export.apidog.json'),
      'echo.json': await fixture('echoapi/airport-gap.echoapi.json'),
      'package.json': encode({ name: 'not an export' }),
      'notes.txt': new TextEncoder().encode('hello'),
    });
    await initializeProject(fs, 'API');

    const found = await findForeignImports(fs, empty);

    expect(found.map((file) => [file.path, file.format])).toEqual([
      ['apidog envs.json', 'Apidog environment export'],
      ['echo.json', expect.stringMatching(/Echo API/)],
    ]);
    for (const file of found) {
      expect(file.newEnvironments.length).toBeGreaterThan(0);
      expect(file.hash).toMatch(/^[0-9a-f]+$/);
    }
  });

  it('finds Apidog project exports too', async () => {
    const fs = await folderWith({
      'project.json': await fixture('apidog/project-export.apidog.json'),
    });
    const [file] = await findForeignImports(fs, empty);
    expect(file?.format).toMatch(/^Apidog project export/);
  });

  it('leaves out files whose environments the project already has', async () => {
    const fs = await folderWith({
      'envs.json': await fixture('apidog/environment-export.apidog.json'),
    });
    const [first] = await findForeignImports(fs, empty);
    const names = first!.newEnvironments;

    // Names compare ignoring case and surrounding spaces.
    const imported = names.map((name) => ` ${name.toUpperCase()} `);
    expect(await findForeignImports(fs, { environmentNames: imported, hasGlobals: false })).toEqual(
      [],
    );
    // Only the missing ones are listed.
    if (names.length > 1) {
      const [rest] = await findForeignImports(fs, {
        environmentNames: names.slice(1),
        hasGlobals: false,
      });
      expect(rest?.newEnvironments).toEqual([names[0]]);
    }
  });

  it('ignores Postman files, unreadable JSON and other tools’ files without environments', async () => {
    const fs = await folderWith({
      'a.json': new TextEncoder().encode('{ not json'),
      'b.json': encode({ $schema: { app: 'apidog', type: 'project', version: '2.0' } }),
      'staging.postman_environment.json': encode({
        name: 'Staging',
        values: [],
        _postman_variable_scope: 'environment',
      }),
    });
    await initializeProject(fs, 'API');
    expect(await findForeignImports(fs, empty)).toEqual([]);
  });

  it('gives a different hash when the file changes', async () => {
    const bytes = await fixture('apidog/environment-export.apidog.json');
    const fs = await folderWith({ 'envs.json': bytes });
    const [before] = await findForeignImports(fs, empty);
    const changed = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    await fs.writeFileAtomic('envs.json', encode({ ...changed, extra: true }));
    const [after] = await findForeignImports(fs, empty);
    expect(after!.hash).not.toBe(before!.hash);
  });
});
