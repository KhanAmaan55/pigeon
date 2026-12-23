import { MEMORY_CAPABILITIES, MemoryAppState, MemoryFs, MockTransport } from '@pigeon/platform';
import { describe, expect, it, vi } from 'vitest';

import {
  applyScriptWrites,
  createQuickJsRunner,
  executeProjectRequest,
  ProjectSession,
  RequestExecutor,
} from '../src/index';

const ENVIRONMENT = 'local.postman_environment.json';

async function open() {
  const fs = new MemoryFs({ id: 'script-writes' });
  await fs.writeFileAtomic(ENVIRONMENT, '{"id":"env","name":"Local","values":[]}');
  const script = `
    pm.environment.set('partnerId', pm.variables.replaceIn('{{$guid}}'));
    pm.collectionVariables.set('fromCollection', 'c');
    pm.globals.set('fromGlobals', 'g');
    pm.environment.set('temporary', '1');
    pm.environment.unset('temporary');`;
  await fs.writeFileAtomic(
    'api.postman_collection.json',
    JSON.stringify({
      info: {
        _postman_id: 'api',
        name: 'API',
        schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      },
      item: [
        {
          id: 'create',
          name: 'Create',
          event: [{ listen: 'prerequest', script: { exec: script.split('\n') } }],
          request: { method: 'POST', url: 'https://api.test/partners/{{partnerId}}' },
        },
        {
          id: 'read',
          name: 'Read',
          request: {
            method: 'GET',
            url: 'https://api.test/partners/{{partnerId}}?c={{fromCollection}}&g={{fromGlobals}}',
          },
        },
      ],
    }),
  );
  const appState = new MemoryAppState();
  const session = await ProjectSession.fromFs(fs, { appState });
  return { fs, appState, session };
}

function send(session: ProjectSession, id: string) {
  return executeProjectRequest(session, id, {
    executor: new RequestExecutor(new MockTransport().on({ url: /./ }, () => ({ body: 'ok' }))),
    capabilities: MEMORY_CAPABILITIES,
    environmentId: 'env',
    scripts: { enabled: true, runner: createQuickJsRunner() },
    signal: new AbortController().signal,
  });
}

describe('variables set by scripts', () => {
  it('are added to their scope when missing, so later requests use them', async () => {
    const { fs, appState, session } = await open();
    const before = await fs.readText(ENVIRONMENT);
    const created = await send(session, 'create');
    const read = await send(session, 'read');
    const id = session.currentValues('env:env')['partnerId']!;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(created.request.url).toBe(`https://api.test/partners/${id}`);
    expect(read.request.url).toBe(`https://api.test/partners/${id}?c=c&g=g`);

    // Listed with an empty shared value; the generated value never leaves this machine.
    expect(session.findEnvironment('env')?.values).toEqual([
      { key: 'partnerId', value: '', type: 'default', enabled: true },
    ]);
    expect(await fs.readText(ENVIRONMENT)).toBe(before);

    // Saved, so it is still there after a restart; a second run does not add it again.
    await vi.waitFor(() => expect(session.unsavedIds()).toEqual([]));
    await send(session, 'create');
    await session.flushLocalState();
    const restarted = await ProjectSession.fromFs(fs, { appState });
    expect(restarted.findEnvironment('env')?.values).toHaveLength(1);
    expect(restarted.currentValues('env:env')['partnerId']).not.toBe(id);
  });

  it('does not save other unsaved edits of the environment', async () => {
    const { session } = await open();
    session.apply({ type: 'renameEnvironment', id: 'env', name: 'Mine' });
    applyScriptWrites(session, [{ scopeKey: 'env:env', key: 'a', value: '1' }]);
    expect(session.findEnvironment('env')?.values.map((v) => v.key)).toEqual(['a']);
    expect(session.changeState('env')).toBe('unsaved');
    expect(session.drafts).toEqual([]);
  });

  it('a save that fails keeps the drafts of a save started after it', async () => {
    const { fs, appState, session } = await open();
    vi.spyOn(appState, 'set').mockImplementationOnce(() => Promise.reject(new Error('disk full')));
    // Two scopes, so two saves at once: the first one fails.
    applyScriptWrites(session, [
      { scopeKey: 'env:env', key: 'a', value: '1' },
      { scopeKey: 'collection:api', key: 'b', value: '2' },
    ]);
    await vi.waitFor(() => expect(session.unsavedIds()).toEqual(['env']));
    expect(session.drafts.map((draft) => draft.ref.id)).toEqual(['api']);

    await session.flushLocalState();
    const restarted = await ProjectSession.fromFs(fs, { appState });
    expect(restarted.drafts.map((draft) => draft.ref.id)).toEqual(['api']);
  });

  it('ignores an environment deleted during the send', async () => {
    const { session } = await open();
    session.apply({ type: 'deleteEnvironment', id: 'env' });
    expect(() =>
      applyScriptWrites(session, [{ scopeKey: 'env:env', key: 'a', value: '1' }]),
    ).not.toThrow();
  });
});
