/**
 * Code snippets from a request (PIGN-050). Shells: cURL (bash), HTTPie, wget, PowerShell
 * (Invoke-RestMethod). Languages: C# HttpClient, Dart http, Go net/http, Java HttpClient,
 * JavaScript fetch, Kotlin OkHttp, Node.js axios, PHP cURL, Python requests, Ruby Net::HTTP, Rust
 * reqwest and Swift URLSession. Pure text generation from a neutral request shape; `core` builds
 * that shape (resolving variables and masking secrets when asked). New languages implement
 * `SnippetGenerator`.
 */

import type { SnippetGenerator } from './model';
import { baseName, mergedHeaders, quoted, shellQuote } from './model';
import {
  axiosSnippet,
  csharpSnippet,
  dartSnippet,
  javaSnippet,
  kotlinSnippet,
  phpSnippet,
  rubySnippet,
  rustSnippet,
  swiftSnippet,
} from './languages';
import { httpieSnippet, powershellSnippet, wgetSnippet } from './shells';

export type {
  SnippetBody,
  SnippetGenerator,
  SnippetLanguage,
  SnippetPart,
  SnippetRequest,
} from './model';
export { shellQuote } from './model';
export {
  axiosSnippet,
  csharpSnippet,
  dartSnippet,
  javaSnippet,
  kotlinSnippet,
  phpSnippet,
  rubySnippet,
  rustSnippet,
  swiftSnippet,
} from './languages';
export { httpieSnippet, powershellSnippet, wgetSnippet } from './shells';

export const curlSnippet: SnippetGenerator = {
  id: 'curl',
  label: 'cURL',
  group: 'shell',
  language: 'shell',
  generate(req) {
    const lines: string[] = [];
    const method = req.method.toUpperCase();
    const hasBody = req.body !== undefined;
    const first =
      method === 'HEAD'
        ? `curl --head ${shellQuote(req.url)}`
        : (method === 'GET' && !hasBody) || (method === 'POST' && hasBody)
          ? `curl ${shellQuote(req.url)}`
          : `curl --request ${method} ${shellQuote(req.url)}`;
    lines.push(first);
    for (const [name, value] of req.headers) {
      lines.push(`--header ${shellQuote(`${name}: ${value}`)}`);
    }
    const body = req.body;
    if (body?.kind === 'text') lines.push(`--data-raw ${shellQuote(body.text)}`);
    else if (body?.kind === 'file') lines.push(`--data-binary ${shellQuote(`@${body.path}`)}`);
    else if (body?.kind === 'multipart') {
      for (const part of body.parts) {
        if (part.kind === 'file') {
          const type = part.contentType ? `;type=${part.contentType}` : '';
          lines.push(`--form ${shellQuote(`${part.name}=@${part.path}${type}`)}`);
        } else {
          // --form-string never reads files, whatever the value starts with.
          lines.push(`--form-string ${shellQuote(`${part.name}=${part.value}`)}`);
        }
      }
    }
    return lines.join(' \\\n  ') + '\n';
  },
};

export const fetchSnippet: SnippetGenerator = {
  id: 'fetch',
  label: 'JavaScript (fetch)',
  group: 'language',
  language: 'javascript',
  generate(req) {
    const out: string[] = [];
    const body = req.body;
    if (body?.kind === 'multipart') {
      out.push('const form = new FormData();');
      for (const part of body.parts) {
        if (part.kind === 'file') {
          out.push(
            `form.append(${quoted(part.name)}, fileInput.files[0], ${quoted(baseName(part.path))}); // ${part.path}`,
          );
        } else if (part.contentType) {
          out.push(
            `form.append(${quoted(part.name)}, new Blob([${quoted(part.value)}], { type: ${quoted(part.contentType)} }));`,
          );
        } else {
          out.push(`form.append(${quoted(part.name)}, ${quoted(part.value)});`);
        }
      }
      out.push('');
    }
    const options: string[] = [`  method: ${quoted(req.method.toUpperCase())},`];
    if (req.headers.length > 0) {
      const duplicates =
        new Set(req.headers.map(([n]) => n.toLowerCase())).size !== req.headers.length;
      if (duplicates) {
        options.push('  headers: [');
        for (const [n, v] of req.headers) options.push(`    [${quoted(n)}, ${quoted(v)}],`);
        options.push('  ],');
      } else {
        options.push('  headers: {');
        for (const [n, v] of req.headers) options.push(`    ${quoted(n)}: ${quoted(v)},`);
        options.push('  },');
      }
    }
    if (body?.kind === 'text') options.push(`  body: ${quoted(body.text)},`);
    else if (body?.kind === 'multipart') options.push('  body: form,');
    else if (body?.kind === 'file') {
      options.push(`  body: fileInput.files[0], // ${body.path}`);
    }
    out.push(`const response = await fetch(${quoted(req.url)}, {`);
    out.push(...options);
    out.push('});');
    out.push('');
    out.push('console.log(response.status);');
    out.push('console.log(await response.text());');
    return out.join('\n') + '\n';
  },
};

export const pythonSnippet: SnippetGenerator = {
  id: 'python',
  label: 'Python (requests)',
  group: 'language',
  language: 'python',
  generate(req) {
    const out = ['import requests', '', `url = ${quoted(req.url)}`];
    const args = ['url'];
    const headers = mergedHeaders(req.headers);
    if (headers.length > 0) {
      out.push('headers = {');
      for (const [n, v] of headers) out.push(`    ${quoted(n)}: ${quoted(v)},`);
      out.push('}');
      args.push('headers=headers');
    }
    const body = req.body;
    if (body?.kind === 'text') {
      out.push(`data = ${quoted(body.text)}`);
      args.push('data=data.encode("utf-8")');
    } else if (body?.kind === 'file') {
      out.push(`data = open(${quoted(body.path)}, "rb")`);
      args.push('data=data');
    } else if (body?.kind === 'multipart') {
      out.push('files = [');
      for (const part of body.parts) {
        const type = part.contentType ? `, ${quoted(part.contentType)}` : '';
        out.push(
          part.kind === 'file'
            ? `    (${quoted(part.name)}, (${quoted(baseName(part.path))}, open(${quoted(part.path)}, "rb")${type})),`
            : `    (${quoted(part.name)}, (None, ${quoted(part.value)}${type})),`,
        );
      }
      out.push(']');
      args.push('files=files');
    }
    out.push('');
    out.push(
      `response = requests.request(${quoted(req.method.toUpperCase())}, ${args.join(', ')})`,
    );
    out.push('');
    out.push('print(response.status_code)');
    out.push('print(response.text)');
    return out.join('\n') + '\n';
  },
};

export const goSnippet: SnippetGenerator = {
  id: 'go',
  label: 'Go (net/http)',
  group: 'language',
  language: 'go',
  generate(req) {
    const imports = new Set(['fmt', 'io', 'net/http']);
    const body: string[] = [];
    let reader = 'nil';
    const b = req.body;
    if (b?.kind === 'text') {
      imports.add('strings');
      body.push(`\tpayload := strings.NewReader(${quoted(b.text)})`, '');
      reader = 'payload';
    } else if (b?.kind === 'file') {
      imports.add('os');
      body.push(
        `\tpayload, err := os.Open(${quoted(b.path)})`,
        '\tif err != nil {',
        '\t\tpanic(err)',
        '\t}',
        '\tdefer payload.Close()',
        '',
      );
      reader = 'payload';
    } else if (b?.kind === 'multipart') {
      imports.add('bytes');
      imports.add('mime/multipart');
      body.push('\tpayload := &bytes.Buffer{}', '\twriter := multipart.NewWriter(payload)');
      for (const part of b.parts) {
        if (part.kind === 'file') {
          imports.add('os');
          body.push(
            '\t{',
            `\t\tfile, err := os.Open(${quoted(part.path)})`,
            '\t\tif err != nil {',
            '\t\t\tpanic(err)',
            '\t\t}',
            `\t\tpart, err := writer.CreateFormFile(${quoted(part.name)}, ${quoted(baseName(part.path))})`,
            '\t\tif err != nil {',
            '\t\t\tpanic(err)',
            '\t\t}',
            '\t\tif _, err := io.Copy(part, file); err != nil {',
            '\t\t\tpanic(err)',
            '\t\t}',
            '\t\tfile.Close()',
            '\t}',
          );
        } else {
          body.push(`\t_ = writer.WriteField(${quoted(part.name)}, ${quoted(part.value)})`);
        }
      }
      body.push('\tif err := writer.Close(); err != nil {', '\t\tpanic(err)', '\t}', '');
      reader = 'payload';
    }
    body.push(
      `\treq, err := http.NewRequest(${quoted(req.method.toUpperCase())}, ${quoted(req.url)}, ${reader})`,
      '\tif err != nil {',
      '\t\tpanic(err)',
      '\t}',
    );
    for (const [n, v] of req.headers) body.push(`\treq.Header.Add(${quoted(n)}, ${quoted(v)})`);
    if (b?.kind === 'multipart') {
      body.push('\treq.Header.Set("Content-Type", writer.FormDataContentType())');
    }
    body.push(
      '',
      '\tres, err := http.DefaultClient.Do(req)',
      '\tif err != nil {',
      '\t\tpanic(err)',
      '\t}',
      '\tdefer res.Body.Close()',
      '',
      '\tdata, err := io.ReadAll(res.Body)',
      '\tif err != nil {',
      '\t\tpanic(err)',
      '\t}',
      '\tfmt.Println(res.Status)',
      '\tfmt.Println(string(data))',
    );
    const sorted = [...imports].sort();
    return [
      'package main',
      '',
      'import (',
      ...sorted.map((i) => `\t${quoted(i)}`),
      ')',
      '',
      'func main() {',
      ...body,
      '}',
      '',
    ].join('\n');
  },
};

/** In picker order: cURL (the default) and the other shells, then languages by name. */
export const SNIPPET_GENERATORS: readonly SnippetGenerator[] = [
  curlSnippet,
  httpieSnippet,
  wgetSnippet,
  powershellSnippet,
  csharpSnippet,
  dartSnippet,
  goSnippet,
  javaSnippet,
  fetchSnippet,
  kotlinSnippet,
  axiosSnippet,
  phpSnippet,
  pythonSnippet,
  rubySnippet,
  rustSnippet,
  swiftSnippet,
];

export function snippetGenerator(id: string): SnippetGenerator | undefined {
  return SNIPPET_GENERATORS.find((g) => g.id === id);
}
