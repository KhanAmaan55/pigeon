import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { projectIdentity } from '@pigeon/formats';
import type { ProjectFileSystem } from '@pigeon/platform';
import { MemoryAppState, MemoryFs } from '@pigeon/platform';
import { describe, expect, it } from 'vitest';

import { ProjectSession } from '../src/index';

const fixtureDirectory = join(import.meta.dirname, '../../fixtures/projects/basic');

async function copyInto(fs: ProjectFileSystem, local: string, prefix = ''): Promise<void> {
  for (const entry of await readdir(local, { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) await copyInto(fs, join(local, entry.name), path);
    else await fs.writeFileAtomic(path, new Uint8Array(await readFile(join(local, entry.name))));
  }
}

async function fixtureFs(id?: string): Promise<MemoryFs> {
  const fs = new MemoryFs(id === undefined ? {} : { id });
  await copyInto(fs, fixtureDirectory);
  return fs;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('multiple projects (PIGN-021)', () => {
  it('derives the project id from its location and the name from the folder', async () => {
    const a = await ProjectSession.fromFs(await fixtureFs('basic'));
    const again = await ProjectSession.fromFs(await fixtureFs('basic'));
    const copy = await ProjectSession.fromFs(await fixtureFs('basic copy'));
    expect(a.id).toMatch(UUID);
    expect(a.id).toBe((await projectIdentity({ kind: 'memory', id: 'basic' })).id);
    expect(again.id).toBe(a.id);
    expect(copy.id).not.toBe(a.id);
    expect([a.name, copy.name]).toEqual(['basic', 'basic copy']);
    expect(a.getBaseModel().id).toBe(a.id);
  });

  it('keeps copies of the same project in different folders apart in local state', async () => {
    const appState = new MemoryAppState();
    const a = await ProjectSession.fromFs(await fixtureFs(), { appState });
    const b = await ProjectSession.fromFs(await fixtureFs(), { appState });
    expect(a.localKey).not.toBe(b.localKey);

    a.apply({ type: 'updateRequest', id: 'get-invoices', patch: { method: 'PUT' } });
    await a.save();
    expect(await appState.get(`project:${b.localKey}`, 'state')).toBeUndefined();
    b.apply({ type: 'updateRequest', id: 'get-invoices', patch: { method: 'PATCH' } });
    await b.save();

    const a2 = await ProjectSession.fromFs(a.fs, { appState });
    const b2 = await ProjectSession.fromFs(b.fs, { appState });
    expect(a2.findRequest('get-invoices')?.method).toBe('PUT');
    expect(b2.findRequest('get-invoices')?.method).toBe('PATCH');
  });

  it('keeps two sessions of the same folder apart with a local key', async () => {
    const appState = new MemoryAppState();
    const a = await ProjectSession.fromFs(await fixtureFs('basic'), { appState });
    const b = await ProjectSession.fromFs(await fixtureFs('basic'), {
      appState,
      localKey: (id) => `${id}@copy`,
    });
    expect([a.localKey, b.localKey]).toEqual([a.id, `${a.id}@copy`]);

    a.apply({ type: 'updateRequest', id: 'get-invoices', patch: { method: 'PUT' } });
    await a.save();
    expect(await appState.get(`project:${a.id}@copy`, 'state')).toBeUndefined();
    b.apply({ type: 'updateRequest', id: 'get-invoices', patch: { method: 'PATCH' } });
    await b.save();

    const a2 = await ProjectSession.fromFs(a.fs, { appState });
    const b2 = await ProjectSession.fromFs(b.fs, { appState, localKey: (id) => `${id}@copy` });
    expect(a2.findRequest('get-invoices')?.method).toBe('PUT');
    expect(b2.findRequest('get-invoices')?.method).toBe('PATCH');
  });
});
