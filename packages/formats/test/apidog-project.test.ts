/**
 * Apidog project export → Postman collections (compatibility.md §B.2), against
 * packages/fixtures/apidog/apis-project.apidog.json: an anonymised export with the structure of
 * a real Apidog 1.2.0 project, extended with the body, auth and example kinds Apidog writes.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { Collection, ProjectItem, ProjectRequest } from '../src/index';
import {
  apidogBaseUrlVariableName,
  apidogCollections,
  countApidogApis,
  detectFormat,
  importPostmanCollection,
} from '../src/index';

const fixtures = fileURLToPath(new URL('../../fixtures/', import.meta.url));
const data = JSON.parse(
  readFileSync(join(fixtures, 'apidog/apis-project.apidog.json'), 'utf8'),
) as Record<string, unknown>;

const ids = () => {
  let n = 0;
  return () => `id-${++n}`;
};

/** The fixture's collections, read back through the Postman importer like a real import. */
function imported(): Array<{ collection: Collection; warnings: string[] }> {
  return apidogCollections(data, { baseUrlVariable: 'base_url' }).map((converted) => ({
    collection: importPostmanCollection(converted.postman, '2.1', { newId: ids() }).collection,
    warnings: converted.warnings,
  }));
}

/** The first module's collection (Pet Store API). */
function petStore(): Collection {
  return imported()[0]!.collection;
}

function find(items: readonly ProjectItem[], name: string): ProjectItem | undefined {
  for (const item of items) {
    if (item.name === name) return item;
    if (item.kind === 'folder') {
      const inner = find(item.children, name);
      if (inner) return inner;
    }
  }
  return undefined;
}

function request(collection: Collection, name: string): ProjectRequest {
  const item = find(collection.children, name);
  if (item?.kind !== 'request') throw new Error(`no request ${name}`);
  return item;
}

describe('Apidog project APIs', () => {
  it('is detected as an Apidog project with APIs to import', () => {
    expect(countApidogApis(data)).toBe(6);
    expect(detectFormat(JSON.stringify(data))).toMatchObject({
      kind: 'apidog',
      variant: 'project',
    });
    expect(apidogBaseUrlVariableName(data)).toBe('base_url');
  });

  it('makes one collection per module, with groups as folders, in file order', () => {
    const [pets, status] = imported();
    expect(pets!.collection.name).toBe('Pet Store API');
    expect(pets!.collection.description).toBe('Pets and their owners');
    expect(pets!.collection.children.map((item) => item.name)).toEqual(['Pets', 'Auth']);
    const folder = pets!.collection.children[0]!;
    expect(folder.kind === 'folder' && folder.children.map((item) => item.name)).toEqual([
      'List pets',
      'Get a pet',
      'Admin',
    ]);
    expect(folder.description).toBe('Everything about pets');
    expect(status!.collection.name).toBe('Status API');
    expect(status!.collection.children.map((item) => item.name)).toEqual(['Health']);
  });

  it('builds URLs from the base URL variable, query parameters and path parameters', () => {
    const collection = petStore();
    const list = request(collection, 'List pets');
    expect(list.method).toBe('GET');
    expect(list.url.raw).toBe('{{base_url}}/pets?page={{page}}');
    expect(list.url.query).toEqual([
      expect.objectContaining({ key: 'page', value: '{{page}}', description: 'Page number' }),
      expect.objectContaining({ key: 'limit', value: '20', disabled: true }),
    ]);
    expect(list.headers).toEqual([
      expect.objectContaining({ key: 'Accept', value: 'application/json' }),
    ]);
    expect(list.description).toBe('Returns pets, 20 per page.');

    // `{name}` becomes `:name`: a defined parameter keeps its example, an undefined one named
    // like a variable refers to it, `{{variables}}` stay as they are.
    const pet = request(collection, 'Get a pet');
    expect(pet.url.raw).toBe('{{base_url}}/pets/:pet_id/owners/:owner_id');
    expect(pet.url.pathVariables).toEqual([
      expect.objectContaining({ key: 'pet_id', value: '{{pet_id}}' }),
      expect.objectContaining({ key: 'owner_id', value: '7', description: 'The owner' }),
    ]);
    expect(request(collection, 'Upload photo').url.raw).toBe('{{base_url}}/pets/{{pet_id}}/photo');
    // Values missing from the definition come from the API's debug case.
    expect(pet.headers).toEqual([expect.objectContaining({ key: 'Cookie', value: 'session=abc' })]);
  });

  it('leaves absolute URLs alone', () => {
    const [, status] = imported();
    const health = request(status!.collection, 'Health');
    expect(health.method).toBe('HEAD');
    expect(health.url.raw).toBe('https://status.example.com/health');
  });

  it('maps bodies: JSON, form-data with files, URL-encoded with debug-case values', () => {
    const collection = petStore();
    expect(request(collection, 'Create pet').body).toMatchObject({
      mode: 'raw',
      raw: '{\n  "name": "{{pet_name}}"\n}',
      language: 'json',
    });
    expect(request(collection, 'Upload photo').body).toMatchObject({
      mode: 'formdata',
      params: [
        expect.objectContaining({ key: 'caption', value: 'Rex at the park' }),
        expect.objectContaining({ key: 'photo', kind: 'file' }),
      ],
    });
    expect(request(collection, 'Get token').body).toMatchObject({
      mode: 'urlencoded',
      params: [
        expect.objectContaining({ key: 'email', value: '{{email}}', description: 'Account email' }),
        expect.objectContaining({ key: 'password', value: '{{password}}' }),
      ],
    });
    expect(request(collection, 'List pets').body).toMatchObject({ mode: 'none' });
  });

  it('maps auth at every level; an empty Apidog auth inherits', () => {
    const collection = petStore();
    expect(collection.auth).toMatchObject({ type: 'noauth' });
    const admin = find(collection.children, 'Admin');
    expect(admin?.auth).toMatchObject({ type: 'bearer' });
    expect(JSON.stringify(admin?.auth)).toContain('{{admin_token}}');
    const pet = request(collection, 'Get a pet');
    expect(pet.auth).toMatchObject({ type: 'basic' });
    expect(JSON.stringify(pet.auth)).toContain('{{user}}');
    expect(request(collection, 'Create pet').auth).toBeUndefined();
  });

  it('keeps enabled custom scripts as pre-request and test scripts', () => {
    const collection = petStore();
    const scripts = (name: string) =>
      (
        request(collection, name).events as Array<{ listen: string; script: { exec: string[] } }>
      ).map((event) => [event.listen, event.script.exec.join('\n')]);
    expect(scripts('List pets')).toEqual([
      ['test', "pm.test('status is 200', function () {\n  pm.response.to.have.status(200);\n});"],
    ]);
    expect(scripts('Get a pet')).toEqual([
      ['prerequest', "pm.variables.set('started', Date.now());"],
    ]);
  });

  it('turns response examples into saved examples with their status code', () => {
    const collection = petStore();
    const [example] = request(collection, 'List pets').examples;
    expect(example).toMatchObject({ name: 'Two pets', response: { code: 200 } });
    expect(JSON.stringify(example)).toContain('Rex');
  });

  it('makes module variables collection variables, without secret values', () => {
    const [pets] = imported();
    expect(pets!.collection.variables).toEqual([
      expect.objectContaining({ key: 'base_url', value: 'https://api.example.com/v1' }),
      // The shared value (`initialValue`), not this machine's current one.
      expect.objectContaining({ key: 'page', value: '1' }),
      expect.objectContaining({ key: 'pet_id', value: '' }),
      expect.objectContaining({ key: 'admin_token', value: '' }),
    ]);
    expect(pets!.warnings[0]).toMatch(/^admin_token looks like a secret/);
  });

  it('reports what it could not import', () => {
    const [pets, status] = imported();
    expect(pets!.warnings[1]).toBe(
      'Not imported: test cases, extractor processors, mocks, websocket APIs.',
    );
    expect(status!.warnings).toEqual([]);
  });

  it('skips modules without HTTP APIs', () => {
    const onlySockets = {
      ...data,
      apiCollection: [
        {
          name: 'Root',
          moduleId: 501,
          items: [{ name: 'Live', api: { type: 'websocket', method: 'get', path: '/live' } }],
        },
      ],
    };
    expect(countApidogApis(onlySockets)).toBe(0);
    expect(apidogCollections(onlySockets, { baseUrlVariable: 'baseUrl' })).toEqual([]);
  });
});
