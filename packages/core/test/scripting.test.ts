import { MEMORY_CAPABILITIES, MockTransport } from '@pigeon/platform';
import { describe, expect, it } from 'vitest';

import type { ScriptState } from '../src/index';
import {
  createExecutionContext,
  createQuickJsRunner,
  createRequest,
  RequestExecutor,
  runPreRequestScripts,
  scopeLayer,
} from '../src/index';

const runner = createQuickJsRunner();

const state = (): ScriptState => ({
  request: { method: 'GET', url: 'https://api.test/x', headers: [], body: { mode: 'none' } },
  variables: {
    environment: { a: 'env' },
    collection: { a: 'col', b: 'col' },
    folders: {},
    globals: { c: 'glob' },
    local: {},
  },
  info: { requestName: 'X', requestId: 'x', eventName: 'prerequest' },
  writes: [],
});

async function evaluate(code: string, timeoutMs?: number) {
  return runner.run({ code, state: state(), ...(timeoutMs ? { timeoutMs } : {}) });
}

function scopes() {
  return {
    layers: [
      scopeLayer('environment', 'Dev', 'env:dev', [
        { key: 'ts', value: '0', type: 'default', enabled: true },
        { key: 'token', value: 'top-secret-token', type: 'secret', enabled: true },
      ]),
      scopeLayer('collection', 'API', 'collection:c', [
        { key: 'base', value: 'https://api.test', type: 'default', enabled: true },
      ]),
    ],
  };
}

describe('script sandbox', () => {
  it('reads variables with Postman precedence and records writes', async () => {
    const result = await evaluate(`
      console.log(pm.variables.get('a'), pm.variables.get('b'), pm.variables.get('c'));
      pm.variables.set('a', 'local');
      pm.environment.set('n', 42);
      pm.collectionVariables.unset('b');
      console.info(pm.variables.get('a'), pm.environment.get('n'), pm.collectionVariables.has('b'));
    `);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.logs.map((l) => [l.level, l.message])).toEqual([
      ['log', 'env col glob'],
      ['info', 'local 42 false'],
    ]);
    expect(result.state.writes).toEqual([
      { scope: 'environment', key: 'n', value: '42' },
      { scope: 'collection', key: 'b', value: null },
    ]);
    expect(result.state.variables.local).toEqual({ a: 'local' });
  });

  it('changes the request: method, url, headers, raw body', async () => {
    const result = await runner.run({
      code: `
        pm.request.method = 'post';
        pm.request.url = pm.request.url.toString() + '?x=1';
        pm.request.headers.add({ key: 'X-Sig', value: 'abc' });
        pm.request.headers.upsert({ key: 'x-sig', value: 'def' });
        pm.request.headers.add('X-Two: 2');
        pm.request.headers.remove('X-Two');
        pm.request.body.raw = JSON.stringify({ ok: true });
      `,
      state: { ...state(), request: { ...state().request, body: { mode: 'raw', raw: '' } } },
    });
    expect(result.ok && result.state.request).toEqual({
      method: 'POST',
      url: 'https://api.test/x?x=1',
      headers: [{ key: 'x-sig', value: 'def', disabled: false }],
      body: { mode: 'raw', raw: '{"ok":true}' },
    });
  });

  it('stops an infinite loop at the deadline', async () => {
    const started = Date.now();
    const result = await evaluate('console.log("before"); while (true) {}', 300);
    expect(result).toMatchObject({ ok: false, reason: 'timeout' });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(result.logs.map((l) => l.message)).toEqual(['before']);
  });

  it('runs out of memory instead of taking the process down', async () => {
    // Filling 64 MB takes a few seconds in QuickJS: on a busy machine the 5 s deadline may stop
    // it first. Either way the script fails cleanly and the process carries on.
    const result = await evaluate('var a = []; while (true) a.push(new Array(2000000).fill(1));');
    expect(result.ok).toBe(false);
    expect(!result.ok && ['memory', 'timeout']).toContain(!result.ok && result.reason);
    expect((await evaluate('console.log("still alive")')).ok).toBe(true);
  }, 30_000);

  it('has no network, DOM, timers, Node or Tauri APIs', async () => {
    const result = await evaluate(`
      var names = ['fetch', 'XMLHttpRequest', 'WebSocket', 'window', 'document', 'self',
        'process', 'Buffer', '__TAURI__', '__TAURI_INTERNALS__', 'setTimeout', 'importScripts',
        'Worker', 'navigator', 'localStorage', 'indexedDB'];
      var g = Function('return this')();
      console.log(names.filter(function (n) { return typeof g[n] !== 'undefined'; }).join(','));
      try { require('fs'); } catch (e) { console.log(e.message); }
    `);
    expect(result.ok && result.logs.map((l) => l.message)).toEqual([
      '',
      'NotSupportedInPigeon: require',
    ]);
    const imported = await evaluate(`import('fs').then(function () { console.log('loaded'); });`);
    expect(imported.ok && imported.logs).toEqual([]);
  });

  it('throws NotSupportedInPigeon for calls outside the subset', async () => {
    const result = await evaluate('pm.sendRequest("https://x.test", function () {});');
    expect(result).toMatchObject({ ok: false, reason: 'error' });
    expect(!result.ok && result.message).toContain('NotSupportedInPigeon: pm.sendRequest');
  });
});

describe('pre-request scripts in a send', () => {
  it('a variable set by a script is used in the same send; added headers are sent', async () => {
    const transport = new MockTransport().on({ url: /./ }, { body: 'ok' });
    const executor = new RequestExecutor(transport);
    const request = createRequest({
      name: 'Signed',
      url: { raw: '{{base}}/items?ts={{ts}}', query: [], pathVariables: [], extra: {} },
    });
    let writes: unknown;
    const logs: unknown[] = [];
    const result = await executor.execute(
      request,
      createExecutionContext({
        capabilities: MEMORY_CAPABILITIES,
        scopes: scopes(),
        preRequest: {
          runner,
          requestName: 'Signed',
          scripts: [
            { place: 'collection API', code: "pm.environment.set('ts', 12345);" },
            {
              place: 'this request',
              code: "pm.request.headers.add({ key: 'X-Ts', value: pm.environment.get('ts') }); console.log('token', pm.environment.get('token'));",
            },
          ],
          onWrites: (w) => (writes = w),
          onLogs: (entries) => logs.push(...entries),
        },
      }),
    );
    expect(result.error).toBeUndefined();
    const sent = transport.requests[0]!;
    expect(sent.url).toBe('https://api.test/items?ts=12345');
    expect(sent.headers).toContainEqual(['X-Ts', '12345']);
    expect(writes).toEqual([{ scopeKey: 'env:dev', key: 'ts', value: '12345' }]);
    // Secrets are masked in the console.
    expect(logs).toEqual([
      expect.objectContaining({ level: 'log', message: 'token ••••••', source: 'this request' }),
    ]);
  });

  it('gives scripts the name of the selected environment, or undefined without one', async () => {
    const run = (layers: ReturnType<typeof scopes>['layers']) =>
      runPreRequestScripts(
        runner,
        [
          { place: 'collection API', code: 'console.log(pm.environment.name)' },
          { place: 'this request', code: 'console.log(pm.environment.name)' },
        ],
        { request: createRequest(), scopes: { layers }, requestName: 'X' },
      );
    const all = scopes().layers;
    expect((await run(all)).logs.map((l) => l.message)).toEqual(['Dev', 'Dev']);
    const none = await run(all.filter((l) => l.kind !== 'environment'));
    expect(none.logs.map((l) => l.message)).toEqual(['undefined', 'undefined']);
  });

  it('replaceIn generates dynamic variables, so a script can keep one id', async () => {
    const result = await evaluate(`
      pm.environment.set('id', pm.variables.replaceIn('{{$guid}}'));
      console.log(pm.variables.replaceIn('{{a}} {{$timestamp}} {{$nope}} {{nope}}'));
      console.log(typeof __dynamic);
    `);
    expect(result.ok && result.state.writes[0]?.value).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-/);
    expect(result.logs[0]?.message).toMatch(/^env \d{10} \{\{\$nope\}\} \{\{nope\}\}$/);
    expect(result.logs[1]?.message).toBe('undefined');
  });

  it('replaceIn still finds a variable whose own name starts with $', async () => {
    const result = await evaluate(`
      pm.variables.set('$x', 'saved');
      console.log(pm.variables.replaceIn('{{$x}} {{$nope}}'));
    `);
    expect(result.logs.map((l) => l.message)).toEqual(['saved {{$nope}}']);
  });

  it('prints the variables of a scope', async () => {
    const result = await evaluate('console.log(pm.environment); console.log(pm.globals);');
    expect(result.logs.map((l) => l.message)).toEqual([
      '{"values":[{"key":"a","value":"env"}]}',
      '{"values":[{"key":"c","value":"glob"}]}',
    ]);
  });

  it('masks every secret a script prints, also ones the request does not use', async () => {
    const layers = [
      scopeLayer('environment', 'Dev', 'env:dev', [
        { key: 'token', value: 'top-"secret"-token', type: 'secret', enabled: true },
      ]),
    ];
    const logs: string[] = [];
    const scripts = [{ place: 'this request', code: 'console.log(pm.environment)' }];
    const onLogs = (entries: Array<{ message: string }>) =>
      logs.push(...entries.map((e) => e.message));
    const transport = new MockTransport().on({ url: /./ }, () => ({ body: 'ok' }));
    const request = createRequest({
      url: { raw: 'https://api.test/', query: [], pathVariables: [], extra: {} },
    });
    await new RequestExecutor(transport).execute(
      request,
      createExecutionContext({
        capabilities: MEMORY_CAPABILITIES,
        scopes: { layers },
        preRequest: { runner, scripts, requestName: 'X', onLogs },
        tests: { runner, scripts, requestName: 'X', onLogs },
      }),
    );
    expect(logs).toHaveLength(2);
    for (const log of logs) {
      expect(log).toContain('"name":"Dev"');
      expect(log).toContain('"key":"token"');
      expect(log).not.toContain('secret');
    }
  });

  /** Sends a request whose scripts can read the secret `token`; everything they show. */
  async function shown(code: string, listen: 'preRequest' | 'tests' = 'preRequest') {
    const out: string[] = [];
    const executor = new RequestExecutor(new MockTransport().on({ url: /./ }, () => ({})));
    const result = await executor.execute(
      createRequest({ url: { raw: 'https://api.test/', query: [], pathVariables: [], extra: {} } }),
      createExecutionContext({
        capabilities: MEMORY_CAPABILITIES,
        scopes: scopes(),
        [listen]: {
          runner,
          scripts: [{ place: 'this request', code }],
          requestName: 'X',
          onLogs: (entries: Array<{ message: string }>) =>
            out.push(...entries.map((e) => e.message)),
        },
      }),
    );
    out.push(
      result.error?.message ?? '',
      ...(result.tests?.results ?? []).map((t) => t.message ?? ''),
    );
    return out.join('\n');
  }

  it.each(['preRequest', 'tests'] as const)(
    'masks new values a script gives a secret variable (%s)',
    async (listen) => {
      const text = await shown(
        `pm.environment.set('token', 'first-new-value');
         console.log(pm.environment);
         pm.environment.unset('token');
         pm.environment.set('token', 'second "quoted" value');
         console.log(pm.environment, pm.environment.get('token'));
         pm.environment.set('ts', 'not-a-secret');
         console.log(pm.environment.get('ts'));
         throw new Error('failed with ' + pm.environment.get('token'));`,
        listen,
      );
      expect(text).not.toMatch(/first-new|second|quoted/);
      expect(text).toContain('not-a-secret');
      expect(text).toContain('failed with ••••••');
    },
  );

  it('keeps a variable secret when a script unsets and sets it again', async () => {
    const outcome = await runPreRequestScripts(
      runner,
      [
        {
          place: 'this request',
          code: "pm.environment.unset('token'); pm.environment.set('token', 'new-value');",
        },
      ],
      { request: createRequest(), scopes: scopes(), requestName: 'X' },
    );
    expect(outcome.ok && outcome.scopes.layers[0]?.values.get('token')).toMatchObject({
      value: 'new-value',
      secret: true,
    });
  });

  it('masks a secret that a length limit cuts in two', async () => {
    const log = await shown(`console.log('x'.repeat(9992) + pm.environment.get('token'));`);
    expect(log).toContain('xxx••••••');
    expect(log).not.toContain('top-');

    const assertion = await shown(
      `pm.test('t', function () {
         pm.expect({ pad: 'x'.repeat(170), token: pm.environment.get('token') }).to.equal(1);
       });`,
      'tests',
    );
    expect(assertion).toContain('••••••...');
    expect(assertion).not.toContain('top-');
  });

  it('a failing script names its place, stops the send and keeps earlier logs', async () => {
    const transport = new MockTransport().on({ url: /./ }, { body: 'ok' });
    const result = await new RequestExecutor(transport).execute(
      createRequest({
        name: 'X',
        url: { raw: 'https://api.test/', query: [], pathVariables: [], extra: {} },
      }),
      createExecutionContext({
        capabilities: MEMORY_CAPABILITIES,
        preRequest: {
          runner,
          requestName: 'X',
          scripts: [{ place: 'folder Admin', code: "throw new TypeError('bad input');" }],
        },
      }),
    );
    expect(transport.requests).toHaveLength(0);
    expect(result.error).toMatchObject({
      kind: 'script',
      message: 'Pre-request script error in folder Admin: TypeError: bad input',
    });
  });

  it('request-local variables win over every scope for this send only', async () => {
    const outcome = await runPreRequestScripts(
      runner,
      [{ place: 'this request', code: "pm.variables.set('base', 'http://local.test');" }],
      { request: createRequest({ name: 'X' }), scopes: scopes(), requestName: 'X' },
    );
    expect(outcome.ok && outcome.scopes.layers[0]).toMatchObject({ kind: 'local' });
    expect(outcome.ok && outcome.writes).toEqual([]);
  });
});
