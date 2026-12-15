/**
 * The APIs of an Apidog project export (Apidog format, `$schema.app: 'apidog'`), as Postman
 * Collection v2.1 documents that `importPostmanCollection` then reads like any Postman file
 * (compatibility.md §B.2). One collection per Apidog module:
 *
 * - `apiCollection` roots (one per module, named "Root") → the collection; their child groups →
 *   folders; each `{ name, api }` entry with `api.type: 'http'` → a request.
 * - `api.method` / `api.path` → the URL `{{<base URL variable>}}/path`, with Apidog's `{name}`
 *   path parameters as Postman's `:name`.
 * - `api.parameters.{query,header,path,cookie}` → query, headers, path variables and a `Cookie`
 *   header; values from each parameter's `example`, else from the API's first debug case.
 * - `api.requestBody` (`none`, URL-encoded, form-data, raw JSON / XML / text, binary) → body.
 * - `auth` (API, group, root) → Postman auth; `{}` inherits.
 * - Enabled `customScript` pre- / post-processors → pre-request / test scripts (Apidog runs the
 *   same `pm` API).
 * - `responseExamples` → saved examples (with the code of the response they belong to).
 * - The module's `moduleVariables` → collection variables (`initialValue`, the shared value).
 *
 * Everything else (non-HTTP APIs, test cases, mocks, schemas, security schemes, database and
 * extractor processors) is reported as not imported.
 */

import { looksSecret } from '../environments/imported';
import type { JsonObject } from '../postman/json';
import { asArray, asObject, asString, isObject } from '../postman/json';

const V21_SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';

export interface ApidogCollection {
  /** The module's name, else the project's. */
  name: string;
  /** A Postman Collection v2.1 document. */
  postman: JsonObject;
  /** What this module holds that was not imported. */
  warnings: string[];
}

export interface ApidogCollectionsOptions {
  /** The variable request URLs start with: `{{baseUrl}}/path`. */
  baseUrlVariable: string;
}

interface ModuleContext {
  /** Variable names defined anywhere in the export, for path parameters without a value. */
  variables: ReadonlySet<string>;
  baseUrlVariable: string;
  notImported: Map<string, number>;
  serverIds: Set<string>;
}

/** Number of HTTP APIs in the export's `apiCollection`. */
export function countApidogApis(data: JsonObject): number {
  let count = 0;
  const walk = (node: JsonObject) => {
    for (const entry of asArray(node['items'])) {
      const item = asObject(entry);
      if (isObject(item['api'])) {
        if (asString(asObject(item['api'])['type']) === 'http' || !('type' in item['api']))
          count += 1;
      } else walk(item);
    }
  };
  for (const root of asArray(data['apiCollection'])) walk(asObject(root));
  return count;
}

/** Every variable name the export defines: module variables, environments, globals. */
export function apidogVariableNames(data: JsonObject): Set<string> {
  const names = new Set<string>();
  const add = (variables: unknown) => {
    for (const entry of asArray(variables)) {
      const name = asString(asObject(entry)['name']).trim();
      if (name !== '') names.add(name);
    }
  };
  for (const module of asArray(data['moduleSettings'])) add(asObject(module)['moduleVariables']);
  for (const environment of asArray(data['environments'])) add(asObject(environment)['variables']);
  for (const group of asArray(data['globalVariables'])) add(asObject(group)['variables']);
  return names;
}

/** A variable named like a base URL (`base_url`, `baseUrl`, `BASE-URL`), if the export has one. */
export function apidogBaseUrlVariableName(data: JsonObject): string | undefined {
  return [...apidogVariableNames(data)].find((name) => /^base[_-]?url$/i.test(name));
}

/** The export's HTTP APIs as one Postman collection per module (modules without APIs: none). */
export function apidogCollections(
  data: JsonObject,
  options: ApidogCollectionsOptions,
): ApidogCollection[] {
  const variables = apidogVariableNames(data);
  const modules = new Map<string, JsonObject>();
  for (const entry of asArray(data['moduleSettings'])) {
    const module = asObject(entry);
    if (module['id'] !== undefined) modules.set(String(module['id']), module);
  }
  const projectName = asString(asObject(data['info'])['name']).trim();

  // Roots grouped by module, in file order.
  const roots = new Map<string, JsonObject[]>();
  for (const entry of asArray(data['apiCollection'])) {
    const root = asObject(entry);
    const key = root['moduleId'] === undefined ? '' : String(root['moduleId']);
    roots.set(key, [...(roots.get(key) ?? []), root]);
  }

  const collections: ApidogCollection[] = [];
  for (const [moduleId, moduleRoots] of roots) {
    const context: ModuleContext = {
      variables,
      baseUrlVariable: options.baseUrlVariable,
      notImported: new Map(),
      serverIds: new Set(),
    };
    const children = moduleRoots.flatMap((root) => items(root, context));
    if (!children.some(hasRequest)) continue;
    const module = modules.get(moduleId);
    const name =
      asString(module?.['name']).trim() ||
      (moduleRoots.length === 1 && moduleRoots[0]!['name'] !== 'Root'
        ? asString(moduleRoots[0]!['name']).trim()
        : '') ||
      projectName ||
      'Apidog project';
    const first = moduleRoots[0]!;
    const postman: JsonObject = {
      info: {
        name,
        ...(asString(module?.['description']).trim()
          ? { description: asString(module!['description']) }
          : {}),
        schema: V21_SCHEMA,
      },
      item: children,
    };
    const auth = convertAuth(first['auth'], context);
    if (auth) postman['auth'] = auth;
    const events = convertScripts(first, context);
    if (events.length > 0) postman['event'] = events;
    const { variable, secrets } = moduleVariables(module);
    if (variable.length > 0) postman['variable'] = variable;

    const warnings: string[] = [];
    if (secrets.length > 0) {
      warnings.push(
        `${secrets.join(', ')} look${secrets.length === 1 ? 's' : ''} like ${secrets.length === 1 ? 'a secret' : 'secrets'}: ${secrets.length === 1 ? 'its value was' : 'their values were'} left out of the collection file. Set ${secrets.length === 1 ? 'it' : 'them'} as a secret variable in an environment.`,
      );
    }
    if (context.notImported.size > 0) {
      warnings.push(
        `Not imported: ${[...context.notImported]
          .map(([what, count]) => (count > 1 ? `${what} (${count})` : what))
          .join(', ')}.`,
      );
    }
    if (context.serverIds.size > 0) {
      warnings.push(
        `Some APIs use another Apidog service's base URL; every request starts with {{${options.baseUrlVariable}}}. Change the URL of those requests if needed.`,
      );
    }
    collections.push({ name, postman, warnings });
  }
  return collections;
}

function hasRequest(item: JsonObject): boolean {
  return (
    isObject(item['request']) || asArray(item['item']).some((child) => hasRequest(asObject(child)))
  );
}

function note(context: ModuleContext, what: string, count = 1): void {
  context.notImported.set(what, (context.notImported.get(what) ?? 0) + count);
}

/** The children of a root or group, as Postman items. */
function items(node: JsonObject, context: ModuleContext): JsonObject[] {
  const result: JsonObject[] = [];
  for (const entry of asArray(node['items'])) {
    const item = asObject(entry);
    if (isObject(item['api'])) {
      const request = convertApi(asString(item['name']), item['api'], context);
      if (request) result.push(request);
      continue;
    }
    if (!Array.isArray(item['items'])) continue;
    if (asString(item['serverId']) !== '') context.serverIds.add(asString(item['serverId']));
    const folder: JsonObject = {
      name: asString(item['name']).trim() || 'Folder',
      item: items(item, context),
    };
    if (asString(item['description']).trim() !== '')
      folder['description'] = asString(item['description']);
    const auth = convertAuth(item['auth'], context);
    if (auth) folder['auth'] = auth;
    const events = convertScripts(item, context);
    if (events.length > 0) folder['event'] = events;
    result.push(folder);
  }
  return result;
}

function convertApi(name: string, api: JsonObject, context: ModuleContext): JsonObject | null {
  const type = asString(api['type']) || 'http';
  if (type !== 'http') {
    note(context, `${type} APIs`);
    return null;
  }
  if (asString(api['serverId']) !== '') context.serverIds.add(asString(api['serverId']));
  const debugCase = asArray(api['cases'])
    .map(asObject)
    .find((entry) => entry['type'] === 'DEBUG_CASE');
  const caseParameters = asObject(debugCase?.['parameters']);
  const parameters = asObject(api['parameters']);
  const valueOf = (kind: string, parameter: JsonObject): string => {
    const example = parameterValue(parameter['example']);
    if (example !== '') return example;
    const fromCase = asArray(caseParameters[kind])
      .map(asObject)
      .find((entry) => asString(entry['name']) === asString(parameter['name']));
    return fromCase ? parameterValue(fromCase['value']) : '';
  };

  const method = (asString(api['method']) || 'get').toUpperCase();
  // Apidog's `{name}` path parameters are Postman's `:name`; `{{variables}}` stay.
  const path = asString(api['path']).replace(/(?<!\{)\{([A-Za-z_][\w.-]*)\}(?!\})/g, ':$1');
  const base = /^(https?:\/\/|\{\{)/i.test(path)
    ? ''
    : `{{${context.baseUrlVariable}}}${path.startsWith('/') || path === '' ? '' : '/'}`;

  const query = asArray(parameters['query'])
    .map(asObject)
    .filter((parameter) => asString(parameter['name']) !== '')
    .map((parameter) => keyValue(parameter, valueOf('query', parameter)));
  const enabledQuery = query.filter((entry) => entry['disabled'] !== true);
  const raw =
    base +
    path +
    (enabledQuery.length > 0
      ? `?${enabledQuery.map((entry) => `${asString(entry['key'])}=${asString(entry['value'])}`).join('&')}`
      : '');

  const pathParameters = new Map(
    asArray(parameters['path'])
      .map(asObject)
      .map((parameter) => [asString(parameter['name']), parameter] as const),
  );
  const variable = [...path.matchAll(/:([A-Za-z_][\w.-]*)/g)].map(([, param]) => {
    const defined = pathParameters.get(param!);
    const value = defined ? valueOf('path', defined) : '';
    return {
      key: param,
      value: value !== '' ? value : context.variables.has(param!) ? `{{${param}}}` : '',
      ...(defined && asString(defined['description']).trim()
        ? { description: asString(defined['description']) }
        : {}),
    };
  });

  const header = asArray(parameters['header'])
    .map(asObject)
    .filter((parameter) => asString(parameter['name']) !== '')
    .map((parameter) => keyValue(parameter, valueOf('header', parameter)));
  const cookies = asArray(parameters['cookie'])
    .map(asObject)
    .filter((parameter) => asString(parameter['name']) !== '' && parameter['enable'] !== false)
    .map((parameter) => `${asString(parameter['name'])}=${valueOf('cookie', parameter)}`);
  if (cookies.length > 0) header.push({ key: 'Cookie', value: cookies.join('; ') });

  const request: JsonObject = {
    method,
    header,
    url: {
      raw,
      ...(query.length > 0 ? { query } : {}),
      ...(variable.length > 0 ? { variable } : {}),
    },
  };
  const body = convertBody(
    asObject(api['requestBody']),
    asObject(debugCase?.['requestBody']),
    context,
  );
  if (body) request['body'] = body;
  const auth = convertAuth(api['auth'], context);
  if (auth) request['auth'] = auth;
  if (asString(api['description']).trim() !== '')
    request['description'] = asString(api['description']);
  if (isObject(api['securityScheme']) && Object.keys(api['securityScheme']).length > 0)
    note(context, 'security schemes');
  if (asArray(api['mocks']).length > 0) note(context, 'mocks', asArray(api['mocks']).length);
  const testCases = asArray(api['cases']).filter(
    (entry) => asObject(entry)['type'] !== 'DEBUG_CASE',
  );
  if (testCases.length > 0) note(context, 'test cases', testCases.length);

  const item: JsonObject = { name: name.trim() || `${method} ${asString(api['path'])}`, request };
  const events = convertScripts(api, context);
  if (events.length > 0) item['event'] = events;
  const responses = convertExamples(api);
  if (responses.length > 0) item['response'] = responses;
  return item;
}

function parameterValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(parameterValue).join(',');
  return '';
}

function keyValue(parameter: JsonObject, value: string): JsonObject {
  return {
    key: asString(parameter['name']),
    value,
    ...(parameter['enable'] === false ? { disabled: true } : {}),
    ...(asString(parameter['description']).trim()
      ? { description: asString(parameter['description']) }
      : {}),
  };
}

const RAW_LANGUAGES: Array<[RegExp, string]> = [
  [/json/i, 'json'],
  [/xml/i, 'xml'],
  [/html/i, 'html'],
  [/javascript/i, 'javascript'],
];

function convertBody(
  body: JsonObject,
  fromCase: JsonObject,
  context: ModuleContext,
): JsonObject | null {
  const type = asString(body['type']).toLowerCase();
  if (type === '' || type === 'none') return null;
  const caseValues = new Map(
    asArray(fromCase['parameters'])
      .map(asObject)
      .map((entry) => [asString(entry['name']), parameterValue(entry['value'])] as const),
  );
  const fields = asArray(body['parameters'])
    .map(asObject)
    .filter((parameter) => asString(parameter['name']) !== '');
  const valueOf = (parameter: JsonObject) => {
    const example = parameterValue(parameter['example']);
    return example !== '' ? example : (caseValues.get(asString(parameter['name'])) ?? '');
  };
  if (type === 'application/x-www-form-urlencoded') {
    return {
      mode: 'urlencoded',
      urlencoded: fields.map((parameter) => keyValue(parameter, valueOf(parameter))),
    };
  }
  if (type === 'multipart/form-data') {
    return {
      mode: 'formdata',
      formdata: fields.map((parameter) =>
        asString(parameter['type']) === 'file'
          ? { ...keyValue(parameter, ''), type: 'file' }
          : { ...keyValue(parameter, valueOf(parameter)), type: 'text' },
      ),
    };
  }
  if (type === 'binary' || type === 'application/octet-stream') {
    note(context, 'binary body files');
    return { mode: 'file', file: {} };
  }
  if (
    type.includes('/') ||
    type === 'json' ||
    type === 'xml' ||
    type === 'raw' ||
    type === 'text'
  ) {
    const example =
      parameterValue(body['example']) ||
      parameterValue(asObject(asArray(body['examples'])[0])['value']) ||
      parameterValue(fromCase['data']);
    const language = RAW_LANGUAGES.find(([pattern]) => pattern.test(type))?.[1] ?? 'text';
    return { mode: 'raw', raw: example, options: { raw: { language } } };
  }
  note(context, `${type} bodies`);
  return null;
}

const POSTMAN_AUTH = new Set([
  'noauth',
  'basic',
  'bearer',
  'apikey',
  'digest',
  'oauth1',
  'oauth2',
  'hawk',
  'awsv4',
  'ntlm',
  'akamai',
  'edgegrid',
  'jwt',
  'asap',
]);

/** Apidog auth → Postman auth; `undefined` inherits (Apidog's `{}` and `inherit`). */
function convertAuth(value: unknown, context: ModuleContext): JsonObject | undefined {
  const auth = asObject(value);
  const type = asString(auth['type']).toLowerCase();
  if (type === '' || type === 'inherit') return undefined;
  if (type === 'noauth' || type === 'none') return { type: 'noauth' };
  const normalized = type === 'api_key' ? 'apikey' : type === 'aws' ? 'awsv4' : type;
  if (!POSTMAN_AUTH.has(normalized)) {
    note(context, `${type} auth`);
    return undefined;
  }
  const params = auth[type] ?? auth[normalized];
  const entries = Array.isArray(params)
    ? params
    : Object.entries(isObject(params) ? params : without(auth, ['type'])).map(([key, raw]) => ({
        key,
        value: typeof raw === 'string' ? raw : JSON.stringify(raw),
        type: 'string',
      }));
  return { type: normalized, [normalized]: entries };
}

function without(value: JsonObject, keys: readonly string[]): JsonObject {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
}

/** Enabled custom scripts → Postman events; other processor kinds are reported. */
function convertScripts(node: JsonObject, context: ModuleContext): JsonObject[] {
  const events: JsonObject[] = [];
  for (const [key, listen] of [
    ['preProcessors', 'prerequest'],
    ['postProcessors', 'test'],
  ] as const) {
    const scripts: string[] = [];
    for (const entry of asArray(node[key])) {
      const processor = asObject(entry);
      const type = asString(processor['type']);
      if (type === 'inheritProcessors') continue;
      if (type !== 'customScript') {
        note(context, `${type || 'unknown'} processors`);
        continue;
      }
      if (processor['enable'] === false) continue;
      const data = asString(processor['data']);
      if (data.trim() !== '') scripts.push(data);
    }
    if (scripts.length > 0) {
      events.push({
        listen,
        script: { type: 'text/javascript', exec: scripts.join('\n\n').split('\n') },
      });
    }
  }
  return events;
}

/** `responseExamples` → Postman responses, with the code of the response each belongs to. */
function convertExamples(api: JsonObject): JsonObject[] {
  const responses = new Map(
    asArray(api['responses'])
      .map(asObject)
      .map((response) => [String(response['id'] ?? ''), response] as const),
  );
  return asArray(api['responseExamples']).flatMap((entry) => {
    const example = asObject(entry);
    const response = responses.get(String(example['responseId'] ?? ''));
    const code = Number(example['code'] ?? response?.['code'] ?? 200) || 200;
    const data = example['data'];
    const body =
      typeof data === 'string' ? data : data === undefined ? '' : JSON.stringify(data, null, 2);
    const contentType = asString(response?.['contentType']) || 'json';
    const json = contentType === 'json' || contentType.includes('json');
    return [
      {
        name: asString(example['name']).trim() || `${code}`,
        code,
        header: json ? [{ key: 'Content-Type', value: 'application/json' }] : [],
        body,
      },
    ];
  });
}

/** Module variables → collection variables; values of secret-looking names are left out. */
function moduleVariables(module: JsonObject | undefined): {
  variable: JsonObject[];
  secrets: string[];
} {
  const secrets: string[] = [];
  const variable = asArray(module?.['moduleVariables']).flatMap((entry) => {
    const raw = asObject(entry);
    const key = asString(raw['name']).trim();
    if (key === '') return [];
    const shared =
      'initialValue' in raw ? parameterValue(raw['initialValue']) : parameterValue(raw['value']);
    if (shared !== '' && looksSecret(key)) {
      secrets.push(key);
      return [{ key, value: '' }];
    }
    return [{ key, value: shared }];
  });
  return { variable, secrets };
}
