import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ProjectFileSystem } from '@pigeon/platform';
import { MemoryAppState, MemoryFs } from '@pigeon/platform';
import { describe, expect, it } from 'vitest';

import type { ExecutionResult } from '../src/index';
import {
  compareExecution,
  effectiveComparison,
  normalizeResponse,
  ProjectSession,
  upsertRule,
} from '../src/index';

const fixtureDirectory = join(import.meta.dirname, '../../fixtures/projects/examples');

async function copyInto(fs: ProjectFileSystem, local: string, prefix = ''): Promise<void> {
  for (const entry of await readdir(local, { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) await copyInto(fs, join(local, entry.name), path);
    else await fs.writeFileAtomic(path, new Uint8Array(await readFile(join(local, entry.name))));
  }
}

async function open() {
  const fs = new MemoryFs();
  await copyInto(fs, fixtureDirectory);
  const appState = new MemoryAppState();
  return { fs, appState, session: await ProjectSession.fromFs(fs, { appState }) };
}

function result(body: unknown): ExecutionResult {
  return {
    id: 'exec',
    requestId: 'r',
    environmentId: null,
    startedAt: '',
    transport: 'mock',
    request: { method: 'GET', url: '', headers: [] },
    warnings: [],
    response: normalizeResponse({
      status: 200,
      statusText: 'OK',
      headers: [['Content-Type', 'application/json']],
      body: new TextEncoder().encode(JSON.stringify(body)),
      url: '',
      redirects: [],
      timings: { startedAt: 0, totalMs: 1 },
      headersRestricted: false,
    }),
  } as unknown as ExecutionResult;
}

function compare(session: ProjectSession, requestId: string, body: unknown) {
  const request = session.findRequest(requestId)!;
  const effective = effectiveComparison(session.getWorkingModel(), request);
  const outcome = compareExecution(request, result(body), effective.body, effective);
  if (outcome?.kind !== 'compared') throw new Error('not compared');
  return outcome.result;
}

describe('field rules in comparisons (PIGN-035)', () => {
  it('Mark optional: a removed field becomes a warning; the rule is committed to _pigeon.compare', async () => {
    const { fs, appState, session } = await open();
    // The fixture's delete-user baseline has no body: give it one.
    session.apply({
      type: 'createExample',
      requestId: 'delete-user',
      example: {
        id: 'deleted',
        name: 'Deleted',
        response: {
          code: 200,
          status: 'OK',
          headers: [{ key: 'Content-Type', value: 'application/json' }],
          cookies: [],
          body: { kind: 'text', text: '{"id":42,"reason":"spam"}', format: 'json' },
        },
        extra: {},
      },
      index: 0,
    });
    expect(compare(session, 'delete-user', { id: 42 }).outcome).toBe('fail');
    const request = session.findRequest('delete-user')!;
    session.apply({
      type: 'setComparisonConfig',
      requestId: 'delete-user',
      config: upsertRule(request.comparison, { path: '$.reason', optional: true }),
    });
    const relaxed = compare(session, 'delete-user', { id: 42 });
    expect(relaxed.outcome).toBe('warn');
    expect(relaxed.findings[0]).toMatchObject({ severity: 'warn', rule: { path: '$.reason' } });

    await session.saveForCommit();
    // The request item in the collection file carries the config, without file-only keys.
    const file = JSON.parse(await fs.readText('users-api.postman_collection.json'));
    const admin = file.item.find((item: { id: string }) => item.id === 'admin-folder');
    expect(admin.item[0]).toMatchObject({ id: 'delete-user' });
    expect(admin.item[0]._pigeon).toEqual({
      compare: { rules: [{ path: '$.reason', optional: true }] },
    });
    const reopened = await ProjectSession.fromFs(fs, { appState });
    expect(reopened.findRequest('delete-user')!.comparison).toMatchObject({
      rules: [{ path: '$.reason', optional: true }],
    });
    expect(compare(reopened, 'delete-user', { id: 42 }).outcome).toBe('warn');
  });

  it('merges flags into an existing rule for the same path', () => {
    const config = upsertRule(upsertRule(undefined, { path: '$.a', optional: true }), {
      path: '$.a',
      nullable: true,
    });
    expect(config.rules).toEqual([{ path: '$.a', optional: true, nullable: true }]);
  });

  it('project rules apply to every request; request body settings override project ones', async () => {
    const { session } = await open();
    // Project defaults are no longer read from files; effectiveComparison still merges them.
    const project = {
      comparison: {
        body: { additionalFields: 'ignore' },
        rules: [{ path: '$..id', ignore: true }],
      },
    };
    const request = session.findRequest('list-users')!;
    const effective = effectiveComparison(project, request);
    // list-users' _pigeon.compare sets additionalFields: fail over the project's ignore.
    expect(effective.body.additionalFields).toBe('fail');
    expect(effective.rules.map((r) => r.path)).toEqual(['$..id', '$.meta', '$[*].nickname']);
    const outcome = compareExecution(
      request,
      result([{ id: 'x', name: 'Ada Lovelace', big: 1 }]),
      effective.body,
      effective,
    );
    if (outcome?.kind !== 'compared') throw new Error('not compared');
    expect(outcome.result.findings.find((f) => f.path === '$[0].id')?.severity).toBe('ignored');
  });

  it("reads a request's comparison config from _pigeon.compare and keeps unknown keys", async () => {
    const { session } = await open();
    expect(session.getWorkingModel().comparison).toBeUndefined();
    const effective = effectiveComparison(
      session.getWorkingModel(),
      session.findRequest('list-users')!,
    );
    expect(effective.body.additionalFields).toBe('fail');
    expect(effective.rules.map((r) => r.path)).toEqual(['$.meta', '$[*].nickname']);
    expect(session.findRequest('list-users')!.comparison?.extra).toEqual({ 'x-compare': 'kept' });
  });

  it('baseline modes: none disables, example pins one', async () => {
    const { session } = await open();
    const request = session.findRequest('list-users')!;
    expect(
      compareExecution(request, result([]), undefined, { baseline: { mode: 'none' } }),
    ).toEqual({ kind: 'disabled', requestId: 'list-users' });
    const pinned = compareExecution(request, result([]), undefined, {
      baseline: { mode: 'example', exampleId: 'example-avatar' },
    });
    expect(pinned?.kind === 'compared' && pinned.result.exampleId).toBe('example-avatar');
  });
});
