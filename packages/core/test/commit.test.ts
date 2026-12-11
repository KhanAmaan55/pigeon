import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readProject, serializeProject } from '@pigeon/formats';
import type { ProjectFileSystem } from '@pigeon/platform';
import { MemoryAppState, MemoryFs } from '@pigeon/platform';
import { NodeFs } from '@pigeon/platform-node';
import { describe, expect, it } from 'vitest';

import { CommitError, initializeProject, ProjectSession } from '../src/index';

const fixtureDirectory = join(import.meta.dirname, '../../fixtures/projects/basic');
const BILLING = 'billing.postman_collection.json';
const USERS = 'users-api.postman_collection.json';

async function copyInto(fs: ProjectFileSystem, local: string, prefix = ''): Promise<void> {
  for (const entry of await readdir(local, { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) await copyInto(fs, join(local, entry.name), path);
    else await fs.writeFileAtomic(path, new Uint8Array(await readFile(join(local, entry.name))));
  }
}

async function fixtureSession(fs: ProjectFileSystem = new MemoryFs()) {
  await copyInto(fs, fixtureDirectory);
  const appState = new MemoryAppState();
  return { fs, appState, session: await ProjectSession.fromFs(fs, { appState }) };
}

async function files(fs: ProjectFileSystem): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const entry of await fs.list('', { recursive: true })) {
    if (entry.kind === 'file') out.set(entry.path, await fs.readText(entry.path));
  }
  return out;
}

function changed(before: Map<string, string>, after: Map<string, string>): string[] {
  const paths = new Set([...before.keys(), ...after.keys()]);
  return [...paths].filter((path) => before.get(path) !== after.get(path)).sort();
}

describe('Save for Commit (PIGN-019)', () => {
  it('rewrites only the collection file, with a minimal diff, for one header change', async () => {
    const { fs, session } = await fixtureSession();
    const before = await files(fs);
    const request = session.findRequest('get-invoices')!;
    session.apply({
      type: 'updateRequest',
      id: 'get-invoices',
      patch: { headers: [request.headers[0]!, { ...request.headers[1]!, value: '2' }] },
    });

    const { plan, result } = await session.saveForCommit(['get-invoices']);

    expect(plan.writes.map((w) => [w.path, w.kind, w.entityId])).toEqual([
      [BILLING, 'modify', 'billing-collection'],
    ]);
    expect(result.written).toEqual([BILLING]);
    const after = await files(fs);
    expect(changed(before, after)).toEqual([BILLING]);
    const oldLines = before.get(BILLING)!.split('\n');
    const newLines = after.get(BILLING)!.split('\n');
    expect(newLines).toHaveLength(oldLines.length);
    expect(newLines.filter((line, i) => line !== oldLines[i])).toEqual([
      '\t\t\t\t\t\t"value": "2",',
    ]);
    expect(session.drafts).toEqual([]);
    expect(session.changeState('get-invoices')).toBe('clean');
    expect(session.getWorkingModel()).toEqual(session.getBaseModel());
  });

  it('writes nothing without drafts', async () => {
    const { fs, session } = await fixtureSession();
    const before = await files(fs);
    const plan = await session.planCommit();
    expect([plan.writes, plan.deletes, plan.rmdirs, plan.warnings]).toEqual([[], [], [], []]);
    await session.commit(plan);
    expect(changed(before, await files(fs))).toEqual([]);
  });

  it('commits one request and keeps the other drafts of the same file as drafts', async () => {
    const { fs, session } = await fixtureSession();
    session.apply({ type: 'updateRequest', id: 'get-invoices', patch: { method: 'PUT' } });
    session.apply({ type: 'updateRequest', id: 'pay-invoice', patch: { method: 'PATCH' } });
    await session.save();

    const { plan } = await session.saveForCommit(['get-invoices']);
    expect(plan.entityIds).toEqual(['get-invoices']);
    expect(plan.writes.map((w) => w.path)).toEqual([BILLING]);
    const committed = await readProject(fs);
    const billing = committed.model.collections.find((c) => c.id === 'billing-collection')!;
    expect(billing.children.map((c) => (c.kind === 'request' ? c.method : c.kind))).toEqual([
      'PUT',
      'POST',
    ]);
    expect(session.drafts.map((d) => d.ref.id)).toEqual(['pay-invoice']);
    expect(session.changeState('pay-invoice')).toBe('updated');
    expect(session.findRequest('pay-invoice')?.method).toBe('PATCH');
    expect(session.conflicts).toEqual([]);

    await session.saveForCommit();
    expect(await fs.readText(BILLING)).toContain('"PATCH"');
    expect(session.drafts).toEqual([]);
  });

  it('shows a collection rename as R old → new (delete + write) and lists it by its new file', async () => {
    const { fs, session } = await fixtureSession();
    session.apply({ type: 'renameItem', id: 'users-collection', name: 'Accounts API' });
    await session.save();
    const plan = await session.planCommit(['users-collection']);
    expect(plan.renames).toEqual([
      { from: USERS, to: 'accounts-api.postman_collection.json', entityId: 'users-collection' },
    ]);
    expect(plan.writes.map((w) => [w.path, w.kind])).toEqual([
      ['accounts-api.postman_collection.json', 'add'],
    ]);
    expect(plan.deletes).toEqual([USERS]);
    expect(plan.deleteOwners).toEqual({ [USERS]: 'users-collection' });
    await session.commit(plan);
    expect(await fs.exists(USERS)).toBe(false);
    const read = await readProject(fs);
    expect(read.problems).toEqual([]);
    expect(read.model.collections.map((c) => [c.id, c.fileKey])).toEqual([
      ['users-collection', 'accounts-api'],
      ['billing-collection', 'billing'],
    ]);
    expect(session.getBaseModel()).toEqual(read.model);
  });

  it('renaming a request rewrites its collection file and renames no file', async () => {
    const { fs, session } = await fixtureSession();
    session.apply({ type: 'renameItem', id: 'list-users', name: 'List all users' });
    const { plan } = await session.saveForCommit();
    expect(plan.renames).toEqual([]);
    expect(plan.deletes).toEqual([]);
    expect(plan.writes.map((w) => w.path)).toEqual([USERS]);
    expect(await fs.readText(USERS)).toContain('"List all users"');
  });

  it('writes a new folder with a request committed inside it', async () => {
    const { fs, session } = await fixtureSession();
    session.apply({
      type: 'createFolder',
      id: 'f',
      parentId: 'billing-collection',
      name: 'Refunds',
    });
    session.apply({ type: 'createRequest', id: 'r', parentId: 'f', name: 'Refund' });
    await session.save();
    const plan = await session.planCommit(['r']);
    expect(plan.prerequisites.sort()).toEqual(['billing-collection', 'f']);
    expect(plan.writes.map((w) => [w.path, w.kind])).toEqual([[BILLING, 'modify']]);
    await session.commit(plan);
    const read = await readProject(fs);
    expect(read.model).toEqual(session.getBaseModel());
    expect(session.drafts).toEqual([]);
  });

  it('writes a new collection as a new file', async () => {
    const { fs, session } = await fixtureSession();
    session.apply({ type: 'createCollection', id: 'c', name: 'Orders' });
    session.apply({ type: 'createRequest', id: 'r', parentId: 'c', name: 'List orders' });
    const { plan } = await session.saveForCommit();
    expect(plan.writes.map((w) => [w.path, w.kind, w.entityId])).toEqual([
      ['orders.postman_collection.json', 'add', 'c'],
    ]);
    expect(session.getBaseModel().collections.map((c) => c.fileKey)).toEqual([
      'billing',
      'orders',
      'users-api',
    ]);
    expect((await fs.readText('orders.postman_collection.json')).endsWith('}\n')).toBe(true);
  });

  it("deletes a folder inside its file and a deleted collection's whole file; other files stay", async () => {
    const { fs, session } = await fixtureSession();
    await fs.writeFileAtomic('notes.md', 'mine');
    await fs.writeFileAtomic('docs/billing.postman_collection.json', 'not the project');
    session.apply({ type: 'deleteItem', id: 'admin-folder' });
    session.apply({ type: 'deleteItem', id: 'billing-collection' });
    await session.save();
    const plan = await session.planCommit();
    expect(plan.writes.map((w) => [w.path, w.kind])).toEqual([[USERS, 'modify']]);
    expect(plan.deletes).toEqual([BILLING]);
    expect(plan.deleteOwners).toEqual({ [BILLING]: 'billing-collection' });
    expect(plan.rmdirs).toEqual([]);
    expect(plan.warnings).toEqual([]);
    await session.commit(plan);
    expect(await fs.exists(BILLING)).toBe(false);
    expect(await fs.readText('notes.md')).toBe('mine');
    expect(await fs.readText('docs/billing.postman_collection.json')).toBe('not the project');
    expect(session.findRequest('get-audit')).toBeUndefined();
    expect(session.getBaseModel().collections.map((c) => c.id)).toEqual(['users-collection']);
    expect(session.drafts).toEqual([]);
  });

  it('never overwrites or deletes broken files', async () => {
    const { fs, session } = await fixtureSession();
    session.apply({ type: 'renameItem', id: 'billing-collection', name: 'Billing' });
    await session.save();
    // Not a collection, but with its id: the entity stays known and is marked broken.
    const broken = '{"info": {"_postman_id": "billing-collection", "name": "x"}}';
    await fs.writeFileAtomic(BILLING, broken);
    await fs.writeFileAtomic('conflicted.postman_collection.json', '<<<<<<<');
    await session.reload();
    session.apply({ type: 'deleteItem', id: 'users-collection' });
    await session.save();

    const plan = await session.planCommit();
    expect(plan.blocked).toEqual([
      { entityId: 'billing-collection', path: BILLING, reason: 'broken-file' },
    ]);
    expect(plan.deletes).toEqual([USERS]);
    expect(plan.writes).toEqual([]);
    await session.commit(plan);
    expect(await fs.readText(BILLING)).toBe(broken);
    expect(await fs.readText('conflicted.postman_collection.json')).toBe('<<<<<<<');
    expect(await fs.exists(USERS)).toBe(false);
    expect(session.drafts.map((d) => d.ref.id)).toEqual(['billing-collection']);
  });

  it('blocks an entity changed on disk after its draft, but not others in the same file', async () => {
    const { fs, session } = await fixtureSession();
    session.apply({ type: 'updateRequest', id: 'pay-invoice', patch: { method: 'PUT' } });
    session.apply({ type: 'updateRequest', id: 'get-invoices', patch: { method: 'PUT' } });
    await session.save();
    const original = await fs.readText(BILLING);
    await fs.writeFileAtomic(BILLING, original.replace('"Pay invoice"', '"Pay it"'));
    const plan = await session.planCommit();
    expect(plan.blocked).toEqual([
      { entityId: 'pay-invoice', path: BILLING, reason: 'changed-on-disk' },
    ]);
    expect(plan.entityIds).toEqual(['get-invoices']);
    expect(plan.writes.map((w) => w.path)).toEqual([BILLING]);
    await session.commit(plan);
    const text = await fs.readText(BILLING);
    // Their rename is kept; my blocked draft isn't written.
    expect(text).toContain('"Pay it"');
    expect(
      session.getBaseModel().collections[0]!.children.map((c) => c.kind === 'request' && c.method),
    ).toEqual(['PUT', 'POST']);
    expect(session.drafts.map((d) => d.ref.id)).toEqual(['pay-invoice']);
  });

  it('keeps the failed draft and leaves no temporary files when a write fails mid-plan', async () => {
    const memory = new MemoryFs();
    let writes = 0;
    const failing: ProjectFileSystem = {
      root: memory.root,
      readFile: (p) => memory.readFile(p),
      readText: (p) => memory.readText(p),
      writeFileAtomic: async (path, data) => {
        if (++writes === 2) throw new Error('disk full');
        return memory.writeFileAtomic(path, data);
      },
      exists: (p) => memory.exists(p),
      stat: (p) => memory.stat(p),
      list: (d, o) => memory.list(d, o),
      mkdirp: (d) => memory.mkdirp(d),
      remove: (p, o) => memory.remove(p, o),
      rename: (a, b) => memory.rename(a, b),
    };
    await copyInto(memory, fixtureDirectory);
    const session = await ProjectSession.fromFs(failing, { appState: new MemoryAppState() });
    // Two collections, so two files: the second write fails.
    session.apply({ type: 'createRequest', id: 'a', parentId: 'billing-collection', name: 'A' });
    session.apply({ type: 'createRequest', id: 'b', parentId: 'users-collection', name: 'B' });
    await session.save();

    const error = await session.commit(await session.planCommit()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CommitError);
    // The other files are still written (PIGN-040): only the failed file's entities keep drafts.
    const failed = (error as CommitError).failed;
    expect(failed).toEqual([USERS]);
    expect((error as CommitError).written).toEqual([BILLING]);
    expect((error as CommitError).message).toContain(`${USERS} (disk full)`);
    expect(session.drafts.map((d) => d.ref.id).sort()).toEqual(['b', 'users-collection']);
    expect(session.conflicts).toEqual([]);
    expect((await memory.list('', { recursive: true })).some((e) => e.path.includes('.tmp'))).toBe(
      false,
    );
    expect(session.findRequest('a')).toBeDefined();
    expect(session.findRequest('b')).toBeDefined();
  });

  it('commits through NodeFs into a Git working tree with only the expected diff', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pigeon-git-'));
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.email=test@example.invalid', '-c', 'user.name=Pigeon Test', ...args],
        {
          cwd: dir,
          encoding: 'utf8',
        },
      );
    try {
      git('init', '-q');
      const fs = new NodeFs(dir);
      await initializeProject(fs, 'Git API');
      const appState = new MemoryAppState();
      const session = await ProjectSession.fromFs(fs, { appState });
      session.apply({ type: 'createCollection', id: 'c', name: 'Users' });
      session.apply({ type: 'createRequest', id: 'r', parentId: 'c', name: 'List users' });
      await session.saveForCommit();
      git('add', '-A');
      git('commit', '-q', '-m', 'init');
      expect(git('ls-files').trim().split('\n')).toEqual([
        'git-api.postman_collection.json',
        'users.postman_collection.json',
      ]);

      session.apply({ type: 'updateRequest', id: 'r', patch: { method: 'POST' } });
      await session.saveForCommit(['r']);
      expect(git('diff', '--numstat').trim()).toBe('1\t1\tusers.postman_collection.json');
      expect(git('status', '--porcelain').trim()).toBe('M users.postman_collection.json');

      // Nothing to commit → nothing changes.
      await session.saveForCommit();
      expect(git('status', '--porcelain').trim()).toBe('M users.postman_collection.json');
      expect([...serializeProject(session.getBaseModel()).keys()]).toEqual([
        'git-api.postman_collection.json',
        'users.postman_collection.json',
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
