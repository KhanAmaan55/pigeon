import type { RequestExample } from '@pigeon/core';
import { createMemoryPlatform, MemoryFs } from '@pigeon/platform';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PlatformProvider } from '../src/app/PlatformProvider';
import { ExampleView } from '../src/features/examples/ExampleView';
import { AppStoreProvider } from '../src/stores/AppStoreProvider';
import { createAppStore } from '../src/stores/app-store';

beforeEach(() => {
  // react-resizable-panels measures with ResizeObserver, which jsdom lacks.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const originalRequest: RequestExample = {
  method: 'POST',
  url: {
    raw: '{{baseUrl}}/users?apiKey=sk-live-1234',
    query: [{ key: 'apiKey', value: 'sk-live-1234' }],
    pathVariables: [],
    extra: {},
  },
  headers: [
    { key: 'Authorization', value: 'Bearer secret-token-abc' },
    { key: 'X-Old', value: 'off', disabled: true },
  ],
  body: { mode: 'raw', raw: '{"name":"Ada","password":"hunter2"}', language: 'json' },
  extra: {},
};

async function renderExample(request: RequestExample | undefined) {
  const platform = createMemoryPlatform();
  const store = createAppStore(platform);
  platform.projects.pickResult = platform.projects.add(new MemoryFs());
  await store.getState().openFolder();
  await store.getState().confirmInit('Examples');
  const { session, store: projectStore } = store.getState().project!;
  session.apply({ type: 'createCollection', id: 'c', name: 'Users' });
  session.apply({
    type: 'createRequest',
    id: 'r',
    parentId: 'c',
    name: 'Create user',
    request: { url: { raw: 'http://api.test/users', query: [], pathVariables: [], extra: {} } },
  });
  session.apply({
    type: 'createExample',
    requestId: 'r',
    example: {
      id: 'e',
      name: 'Created',
      ...(request ? { request } : {}),
      response: {
        code: 201,
        status: 'Created',
        headers: [
          { key: 'Content-Type', value: 'application/json' },
          { key: 'Set-Cookie', value: 'session=s3cr3t' },
        ],
        cookies: [],
        body: { kind: 'text', text: '{"id":7,"token":"tok-xyz"}', format: 'json' },
      },
      extra: {},
    },
  });
  render(
    <PlatformProvider platform={platform}>
      <AppStoreProvider store={store}>
        <ExampleView session={session} store={projectStore} exampleId="e" />
      </AppStoreProvider>
    </PlatformProvider>,
  );
  return { session };
}

describe('example view (Postman-like layout)', () => {
  it('shows the original request on top and the response below, nothing masked', async () => {
    await renderExample(originalRequest);
    const view = screen.getByTestId('example-view');
    expect(within(view).getByTestId('example-name').textContent).toBe('Created');
    // Examples live inline in their request's collection file.
    expect(within(view).getByTestId('example-file').textContent).toBe(
      'users.postman_collection.json',
    );

    // Request: the URL bar and the Params / Headers / Body tabs.
    const request = within(view).getByTestId('example-original-request');
    expect(within(request).getByTestId('example-request-method').textContent).toBe('POST');
    expect((within(request).getByTestId('example-request-url') as HTMLInputElement).value).toBe(
      '{{baseUrl}}/users?apiKey=sk-live-1234',
    );
    expect(within(request).getByTestId('example-request-params-tab-count').textContent).toBe('1');
    expect(within(request).getByTestId('example-request-params').textContent).toContain(
      'sk-live-1234',
    );
    // The disabled header is not counted.
    expect(within(request).getByTestId('example-request-headers-tab-count').textContent).toBe('1');
    await act(async () => within(request).getByTestId('example-request-headers-tab').focus());
    const headers = within(request).getAllByTestId('example-request-headers-row');
    expect(headers.map((row) => row.textContent)).toEqual([
      'AuthorizationBearer secret-token-abc',
      'X-Oldoff',
    ]);
    expect(headers[1]!.getAttribute('data-disabled')).toBe('true');
    await act(async () => within(request).getByTestId('example-request-body-tab').focus());
    await waitFor(() =>
      expect(within(request).getByTestId('example-request-body').textContent).toContain(
        '"password": "hunter2"',
      ),
    );

    // Response: status, Body by default (pretty JSON), Headers.
    const response = within(view).getByTestId('example-response');
    expect(within(response).getByTestId('example-status-line').textContent).toBe('201 Created');
    expect(within(response).getByTestId('example-size').textContent).toBe('26 B');
    await waitFor(() =>
      expect(within(response).getByTestId('example-body-editor').textContent).toContain(
        '"token": "tok-xyz"',
      ),
    );
    expect(within(response).getByTestId('example-headers-count').textContent).toBe('2');
    await act(async () => within(response).getByTestId('example-headers-tab').focus());
    expect(within(response).getByTestId('example-headers').textContent).toContain('session=s3cr3t');
  });

  it('edits the status, headers and body of the response', async () => {
    const { session } = await renderExample(originalRequest);
    const user = userEvent.setup();
    expect(screen.queryByTestId('example-status')).toBeNull();
    await user.click(screen.getByTestId('example-edit-toggle'));
    const status = screen.getByTestId('example-status');
    await act(async () => status.focus());
    await user.keyboard('{Backspace}'.repeat(7) + 'Made');
    expect(session.findExample('e')?.example.response.status).toBe('Made');
    await act(async () => screen.getByTestId('example-headers-tab').focus());
    expect(screen.getByTestId('example-headers-table')).toBeTruthy();
    await user.click(screen.getByTestId('example-edit-toggle'));
    expect(screen.getByTestId('example-status-line').textContent).toBe('201 Made');
  });

  it('shows only the response when the example has no original request', async () => {
    await renderExample(undefined);
    expect(screen.getByTestId('example-no-request')).toBeTruthy();
    expect(screen.queryByTestId('example-original-request')).toBeNull();
    expect(screen.getByTestId('example-status-line').textContent).toBe('201 Created');
  });
});
