/**
 * A large generated project for performance tests (PIGN-042, ui-ux.md §7): by default 5,000
 * requests in 500 folders (one collection file) and 1,000 examples, as project files
 * (path → text). Deterministic, so timings compare run to run.
 */

export interface LargeProjectOptions {
  requests?: number;
  folders?: number;
  examples?: number;
}

const pad = (n: number, width: number) => String(n).padStart(width, '0');
const json = (value: unknown) => `${JSON.stringify(value, null, '\t')}\n`;
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export function generateLargeProject(options: LargeProjectOptions = {}): Record<string, string> {
  const requests = options.requests ?? 5000;
  const folders = options.folders ?? 500;
  const examples = options.examples ?? 1000;
  const perFolder = Math.ceil(requests / folders);
  let examplesLeft = examples;
  const folderItems: unknown[] = [];
  for (let f = 0; f < folders; f++) {
    const items: unknown[] = [];
    for (let r = f * perFolder; r < Math.min(requests, (f + 1) * perFolder); r++) {
      const id = `large-r${r}`;
      const url = `{{baseUrl}}/resources/${r}?page=1`;
      const method = METHODS[r % METHODS.length];
      const response: unknown[] = [];
      // Examples on the first requests of each folder until the budget is used.
      if (examplesLeft > 0 && r % perFolder < Math.ceil(examples / folders)) {
        examplesLeft -= 1;
        response.push({
          id: `large-e${r}`,
          name: '200 OK',
          originalRequest: { method, header: [], url: { raw: url } },
          status: 'OK',
          code: 200,
          _postman_previewlanguage: 'json',
          header: [{ key: 'Content-Type', value: 'application/json' }],
          cookie: [],
          body: json({ id: r, name: `Resource ${r}`, active: true }),
        });
      }
      items.push({
        id,
        name: `Request ${r} ${['list', 'create', 'update', 'patch', 'delete'][r % 5]} resource`,
        request: {
          method,
          header: [{ key: 'Accept', value: 'application/json' }],
          url: { raw: url, query: [{ key: 'page', value: '1' }] },
        },
        ...(response.length > 0 ? { response } : {}),
      });
    }
    folderItems.push({ id: `large-f${f}`, name: `Folder ${pad(f, 3)}`, item: items });
  }
  return {
    'large.postman_collection.json': json({
      info: {
        _postman_id: 'large-collection',
        name: 'Large API',
        schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      },
      item: folderItems,
    }),
  };
}

/** A JSON document of about `megabytes` MB (an array of user-like records). */
export function generateLargeJson(megabytes = 5): string {
  const items: unknown[] = [];
  let size = 2;
  for (let i = 0; size < megabytes * 1024 * 1024; i++) {
    const item = {
      id: i,
      name: `User ${i}`,
      email: `user${i}@example.test`,
      active: i % 3 !== 0,
      roles: ['reader', i % 7 === 0 ? 'admin' : 'writer'],
      address: { street: `${i} Main Street`, city: 'Springfield', zip: pad(i % 100000, 5) },
    };
    size += JSON.stringify(item).length + 1;
    items.push(item);
  }
  return JSON.stringify(items);
}
