/** Shell snippets besides cURL (PIGN-050): HTTPie, wget and PowerShell's Invoke-RestMethod. */

import type { SnippetGenerator, SnippetPart } from './model';
import {
  headerValue,
  mergedHeaders,
  powershellString,
  requestHeaders,
  shellQuote,
  withoutHeader,
} from './model';

/** Characters HTTPie reads as (parts of) request-item separators: `:` `=` `@` `;`. */
const HTTPIE_SPECIAL = /[:=@;]/g;

/**
 * An HTTPie request item `key` `separator` `value`. Separators in the key are escaped; so is a
 * leading character of the value that would make a longer separator (`:=`, `=@`, `==`, …).
 */
function httpieItem(key: string, separator: string, value: string): string {
  const escapedKey = key.replace(HTTPIE_SPECIAL, '\\$&');
  const escapedValue = /^[=@]/.test(value) ? `\\${value}` : value;
  return shellQuote(`${escapedKey}${separator}${escapedValue}`);
}

function httpiePart(part: SnippetPart): string {
  if (part.kind === 'text') return httpieItem(part.name, '=', part.value);
  const type = part.contentType ? `;type=${part.contentType}` : '';
  return shellQuote(`${part.name.replace(HTTPIE_SPECIAL, '\\$&')}@${part.path}${type}`);
}

export const httpieSnippet: SnippetGenerator = {
  id: 'httpie',
  label: 'HTTPie',
  group: 'shell',
  language: 'shell',
  generate(req) {
    const body = req.body;
    const options =
      body?.kind === 'text'
        ? ` --raw=${shellQuote(body.text)}`
        : body?.kind === 'multipart'
          ? ' --multipart'
          : '';
    const lines = [`http${options} ${shellQuote(req.method.toUpperCase())} ${shellQuote(req.url)}`];
    for (const [name, value] of requestHeaders(req)) {
      // `Name:` would remove the header; `Name;` sends it empty.
      lines.push(value === '' ? httpieItem(name, ';', '') : httpieItem(name, ':', value));
    }
    if (body?.kind === 'multipart') lines.push(...body.parts.map(httpiePart));
    if (body?.kind === 'file') lines.push(`< ${shellQuote(body.path)}`);
    return lines.join(' \\\n  ') + '\n';
  },
};

export const wgetSnippet: SnippetGenerator = {
  id: 'wget',
  label: 'wget',
  group: 'shell',
  language: 'shell',
  generate(req) {
    const method = req.method.toUpperCase();
    const body = req.body;
    const out: string[] = [];
    if (body?.kind === 'multipart') {
      out.push(
        '# wget cannot send multipart/form-data, so the form fields are left out.',
        '# The cURL and HTTPie snippets include them.',
      );
    }
    const lines = ['wget --quiet --output-document -'];
    const sendsBody = body?.kind === 'text' || body?.kind === 'file';
    if (method !== 'GET' || sendsBody) lines.push(`--method ${shellQuote(method)}`);
    for (const [name, value] of requestHeaders(req)) {
      lines.push(`--header ${shellQuote(`${name}: ${value}`)}`);
    }
    if (body?.kind === 'text') lines.push(`--body-data ${shellQuote(body.text)}`);
    else if (body?.kind === 'file') lines.push(`--body-file ${shellQuote(body.path)}`);
    lines.push(shellQuote(req.url));
    out.push(lines.join(' \\\n  '));
    return out.join('\n') + '\n';
  },
};

/** Invoke-RestMethod's `-Method` values; anything else goes in `-CustomMethod`. */
const POWERSHELL_METHODS: Record<string, string> = {
  GET: 'Get',
  POST: 'Post',
  PUT: 'Put',
  PATCH: 'Patch',
  DELETE: 'Delete',
  HEAD: 'Head',
  OPTIONS: 'Options',
  TRACE: 'Trace',
  MERGE: 'Merge',
};

export const powershellSnippet: SnippetGenerator = {
  id: 'powershell',
  label: 'PowerShell',
  group: 'shell',
  language: 'powershell',
  generate(req) {
    const method = req.method.toUpperCase();
    const body = req.body;
    const out: string[] = [];
    if (body?.kind === 'multipart') {
      out.push('# -Form needs PowerShell 6.1 or later.');
      if (body.parts.some((p) => p.contentType)) {
        out.push(
          '# -Form does not set part content types (files are sent as application/octet-stream).',
        );
      }
    }
    const params: string[] = [`    Uri = ${powershellString(req.url)}`];
    params.push(
      POWERSHELL_METHODS[method]
        ? `    Method = '${POWERSHELL_METHODS[method]}'`
        : `    CustomMethod = ${powershellString(method)}`,
    );
    // A hashtable takes each name once (case-insensitively): duplicates are joined.
    let headers = mergedHeaders(requestHeaders(req));
    const contentType =
      body?.kind === 'text' || body?.kind === 'file'
        ? headerValue(headers, 'content-type')
        : undefined;
    if (contentType !== undefined) headers = withoutHeader(headers, 'content-type');
    if (headers.length > 0) {
      params.push('    Headers = [ordered]@{');
      for (const [n, v] of headers)
        params.push(`        ${powershellString(n)} = ${powershellString(v)}`);
      params.push('    }');
    }
    if (contentType !== undefined)
      params.push(`    ContentType = ${powershellString(contentType)}`);
    if (body?.kind === 'text') params.push(`    Body = ${powershellString(body.text)}`);
    else if (body?.kind === 'file') params.push(`    InFile = ${powershellString(body.path)}`);
    else if (body?.kind === 'multipart') {
      // Keys are case-insensitive and unique: a repeated name gets an array of values.
      const fields = new Map<string, { name: string; values: string[] }>();
      for (const part of body.parts) {
        const value =
          part.kind === 'file'
            ? `Get-Item -LiteralPath ${powershellString(part.path)}`
            : powershellString(part.value);
        const key = part.name.toLowerCase();
        const field = fields.get(key) ?? { name: part.name, values: [] };
        field.values.push(value);
        fields.set(key, field);
      }
      params.push('    Form = [ordered]@{');
      for (const { name, values } of fields.values()) {
        const value =
          values.length === 1
            ? values[0]!
            : `@(${values.map((v) => (v.startsWith('Get-Item') ? `(${v})` : v)).join(', ')})`;
        params.push(`        ${powershellString(name)} = ${value}`);
      }
      params.push('    }');
    }
    out.push(
      '$params = @{',
      ...params,
      '}',
      '',
      '$response = Invoke-RestMethod @params',
      '$response',
    );
    return out.join('\n') + '\n';
  },
};
