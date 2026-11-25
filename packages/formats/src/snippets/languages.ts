/**
 * Programming-language snippets added to the first four (PIGN-050): Node.js axios, PHP cURL,
 * Java HttpClient, C# HttpClient, Ruby Net::HTTP, Swift URLSession, Rust reqwest, Kotlin OkHttp
 * and Dart http. Each sends the headers in order (joined per name where the library keeps one
 * value per name), the body as written, files read from disk and multipart parts in order.
 */

import type { SnippetGenerator, SnippetPart, SnippetRequest } from './model';
import {
  baseName,
  csharpString,
  dartString,
  headerValue,
  javaString,
  kotlinString,
  mergedHeaders,
  partHeaders,
  phpString,
  quoted,
  requestHeaders,
  rubyString,
  rustString,
  swiftString,
  withoutHeader,
} from './model';

const method = (req: SnippetRequest) => req.method.toUpperCase();

/**
 * `"node:<name>"`, built at run time: the web build's bundle check rejects `from "node:…"` in
 * its output, which a literal here would look like.
 */
const nodeModule = (name: string) => quoted(`node:${name}`);

export const axiosSnippet: SnippetGenerator = {
  id: 'axios',
  label: 'Node.js (axios)',
  group: 'language',
  language: 'javascript',
  generate(req) {
    const body = req.body;
    const imports = ['import axios from "axios";'];
    if (body?.kind === 'multipart' && body.parts.some((p) => p.kind === 'file')) {
      imports.push(`import { openAsBlob } from ${nodeModule('fs')};`);
    }
    if (body?.kind === 'file')
      imports.push(`import { readFile } from ${nodeModule('fs/promises')};`);
    const out = [...imports, ''];
    if (body?.kind === 'multipart') {
      out.push('const form = new FormData();');
      for (const part of body.parts) {
        const type = part.contentType ? `, { type: ${quoted(part.contentType)} }` : '';
        if (part.kind === 'file') {
          out.push(
            `form.append(${quoted(part.name)}, await openAsBlob(${quoted(part.path)}${type}), ${quoted(baseName(part.path))});`,
          );
        } else if (part.contentType) {
          out.push(`form.append(${quoted(part.name)}, new Blob([${quoted(part.value)}]${type}));`);
        } else {
          out.push(`form.append(${quoted(part.name)}, ${quoted(part.value)});`);
        }
      }
      out.push('');
    }
    // An object takes each name once: duplicates are joined.
    const headers = mergedHeaders(requestHeaders(req));
    const options = [
      `  method: ${quoted(method(req).toLowerCase())},`,
      `  url: ${quoted(req.url)},`,
    ];
    if (headers.length > 0) {
      options.push('  headers: {');
      for (const [n, v] of headers) options.push(`    ${quoted(n)}: ${quoted(v)},`);
      options.push('  },');
    }
    if (body?.kind === 'text') {
      options.push(`  data: ${quoted(body.text)},`);
      if (/json/i.test(headerValue(headers, 'content-type') ?? '')) {
        // axios re-encodes JSON text it cannot parse (e.g. with {{variables}}): send it as is.
        options.push('  transformRequest: (data) => data,');
      }
    } else if (body?.kind === 'multipart') options.push('  data: form,');
    else if (body?.kind === 'file') options.push(`  data: await readFile(${quoted(body.path)}),`);
    out.push('const response = await axios.request({', ...options, '});', '');
    out.push('console.log(response.status);', 'console.log(response.data);');
    return out.join('\n') + '\n';
  },
};

export const phpSnippet: SnippetGenerator = {
  id: 'php',
  label: 'PHP (cURL)',
  group: 'language',
  language: 'php',
  generate(req) {
    const m = method(req);
    const body = req.body;
    const options = [
      `    CURLOPT_URL => ${phpString(req.url)},`,
      '    CURLOPT_RETURNTRANSFER => true,',
    ];
    if (m === 'HEAD') options.push('    CURLOPT_NOBODY => true,');
    else if (!((m === 'GET' && !body) || (m === 'POST' && body))) {
      options.push(`    CURLOPT_CUSTOMREQUEST => ${phpString(m)},`);
    }
    const headers = requestHeaders(req);
    if (headers.length > 0) {
      options.push('    CURLOPT_HTTPHEADER => [');
      for (const [n, v] of headers) {
        // `Name:` would remove the header; `Name;` sends it empty.
        options.push(`        ${phpString(v === '' ? `${n};` : `${n}: ${v}`)},`);
      }
      options.push('    ],');
    }
    if (body?.kind === 'text') options.push(`    CURLOPT_POSTFIELDS => ${phpString(body.text)},`);
    else if (body?.kind === 'file') {
      options.push(`    CURLOPT_POSTFIELDS => file_get_contents(${phpString(body.path)}),`);
    } else if (body?.kind === 'multipart') {
      const names = body.parts.map((p) => p.name);
      const repeated = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
      if (repeated.length > 0) {
        options.push(
          `    // A PHP array has unique keys: only the last ${repeated.map(quoted).join(', ')} field is sent.`,
        );
      }
      // An array makes a multipart/form-data body; a value starting with "@" stays text.
      options.push('    CURLOPT_POSTFIELDS => [');
      for (const part of body.parts) {
        const value =
          part.kind === 'file'
            ? `new CURLFile(${phpString(part.path)}, ${part.contentType ? phpString(part.contentType) : 'null'}, ${phpString(baseName(part.path))})`
            : phpString(part.value);
        options.push(`        ${phpString(part.name)} => ${value},`);
      }
      options.push('    ],');
    }
    return (
      [
        '<?php',
        '',
        '$curl = curl_init();',
        '',
        'curl_setopt_array($curl, [',
        ...options,
        ']);',
        '',
        '$response = curl_exec($curl);',
        'if ($response === false) {',
        '    throw new RuntimeException(curl_error($curl));',
        '}',
        '',
        'echo curl_getinfo($curl, CURLINFO_RESPONSE_CODE), PHP_EOL;',
        'echo $response, PHP_EOL;',
      ].join('\n') + '\n'
    );
  },
};

/**
 * Builds a multipart body by hand (for libraries without a form builder): each part's headers
 * and value, files read from disk. `literal` quotes text; `write` and `writeFile` emit one
 * statement; the boundary is a variable named `boundary` in the generated code.
 */
function manualMultipart(
  parts: readonly SnippetPart[],
  literal: (text: string) => string,
  write: (code: string) => string,
  writeFile: (path: string) => string,
  delimiter: (closing: boolean) => string,
): string[] {
  const out: string[] = [];
  for (const part of parts) {
    out.push(write(delimiter(false)));
    out.push(write(literal(partHeaders(part))));
    out.push(part.kind === 'file' ? writeFile(part.path) : write(literal(part.value)));
    out.push(write(literal('\r\n')));
  }
  out.push(write(delimiter(true)));
  return out;
}

export const javaSnippet: SnippetGenerator = {
  id: 'java',
  label: 'Java (HttpClient)',
  group: 'language',
  language: 'java',
  generate(req) {
    const m = method(req);
    const body = req.body;
    const imports = new Set([
      'java.net.URI',
      'java.net.http.HttpClient',
      'java.net.http.HttpRequest',
      'java.net.http.HttpResponse',
    ]);
    const prelude: string[] = [];
    let publisher = 'HttpRequest.BodyPublishers.noBody()';
    if (body?.kind === 'text')
      publisher = `HttpRequest.BodyPublishers.ofString(${javaString(body.text)})`;
    else if (body?.kind === 'file') {
      imports.add('java.nio.file.Path');
      publisher = `HttpRequest.BodyPublishers.ofFile(Path.of(${javaString(body.path)}))`;
    } else if (body?.kind === 'multipart') {
      for (const i of [
        'java.io.ByteArrayOutputStream',
        'java.nio.charset.StandardCharsets',
        'java.util.UUID',
      ]) {
        imports.add(i);
      }
      if (body.parts.some((p) => p.kind === 'file')) {
        imports.add('java.nio.file.Files');
        imports.add('java.nio.file.Path');
      }
      prelude.push(
        'String boundary = UUID.randomUUID().toString();',
        'ByteArrayOutputStream form = new ByteArrayOutputStream();',
        ...manualMultipart(
          body.parts,
          javaString,
          (code) => `form.writeBytes(${code}.getBytes(StandardCharsets.UTF_8));`,
          (path) => `form.writeBytes(Files.readAllBytes(Path.of(${javaString(path)})));`,
          (closing) => `("--" + boundary + ${closing ? '"--\\r\\n"' : '"\\r\\n"'})`,
        ),
        '',
      );
      publisher = 'HttpRequest.BodyPublishers.ofByteArray(form.toByteArray())';
    }
    const builder = [`.uri(URI.create(${javaString(req.url)}))`];
    for (const [n, v] of requestHeaders(req))
      builder.push(`.header(${javaString(n)}, ${javaString(v)})`);
    if (body?.kind === 'multipart') {
      builder.push('.header("Content-Type", "multipart/form-data; boundary=" + boundary)');
    }
    if (m === 'GET' && !body) builder.push('.GET()');
    else if (m === 'DELETE' && !body) builder.push('.DELETE()');
    else if (m === 'POST' || m === 'PUT') builder.push(`.${m}(${publisher})`);
    else builder.push(`.method(${javaString(m)}, ${publisher})`);
    builder.push('.build();');
    const main = [
      'HttpClient client = HttpClient.newHttpClient();',
      ...prelude,
      'HttpRequest request = HttpRequest.newBuilder()',
      ...builder.map((line) => `    ${line}`),
      '',
      'HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());',
      'System.out.println(response.statusCode());',
      'System.out.println(response.body());',
    ];
    return (
      [
        ...[...imports].sort().map((i) => `import ${i};`),
        '',
        'public class Main {',
        '    public static void main(String[] args) throws Exception {',
        ...main.map((line) => (line === '' ? '' : `        ${line}`)),
        '    }',
        '}',
      ].join('\n') + '\n'
    );
  },
};

/** Headers .NET keeps on the content (the body), not on the request. */
const CONTENT_HEADERS = new Set([
  'allow',
  'content-disposition',
  'content-encoding',
  'content-language',
  'content-length',
  'content-location',
  'content-md5',
  'content-range',
  'content-type',
  'expires',
  'last-modified',
]);

const CSHARP_METHODS: Record<string, string> = {
  GET: 'HttpMethod.Get',
  POST: 'HttpMethod.Post',
  PUT: 'HttpMethod.Put',
  PATCH: 'HttpMethod.Patch',
  DELETE: 'HttpMethod.Delete',
  HEAD: 'HttpMethod.Head',
  OPTIONS: 'HttpMethod.Options',
  TRACE: 'HttpMethod.Trace',
};

export const csharpSnippet: SnippetGenerator = {
  id: 'csharp',
  label: 'C# (HttpClient)',
  group: 'language',
  language: 'csharp',
  generate(req) {
    const m = method(req);
    const body = req.body;
    const out: string[] = [];
    let usesHeaders = false;
    out.push('using var client = new HttpClient();');
    out.push(
      `using var request = new HttpRequestMessage(${CSHARP_METHODS[m] ?? `new HttpMethod(${csharpString(m)})`}, ${csharpString(req.url)});`,
    );
    const headers = requestHeaders(req);
    const isContent = ([n]: [string, string]) =>
      body !== undefined && CONTENT_HEADERS.has(n.toLowerCase());
    for (const [n, v] of headers.filter((h) => !isContent(h))) {
      out.push(`request.Headers.TryAddWithoutValidation(${csharpString(n)}, ${csharpString(v)});`);
    }
    if (body?.kind === 'multipart') {
      out.push('', 'var form = new MultipartFormDataContent();');
      body.parts.forEach((part, index) => {
        const name = `part${index + 1}`;
        const content =
          part.kind === 'file'
            ? `new StreamContent(File.OpenRead(${csharpString(part.path)}))`
            : `new StringContent(${csharpString(part.value)})`;
        const filename = part.kind === 'file' ? `, ${csharpString(baseName(part.path))}` : '';
        if (part.contentType) {
          usesHeaders = true;
          out.push(
            `var ${name} = ${content};`,
            `${name}.Headers.ContentType = MediaTypeHeaderValue.Parse(${csharpString(part.contentType)});`,
            `form.Add(${name}, ${csharpString(part.name)}${filename});`,
          );
        } else {
          out.push(`form.Add(${content}, ${csharpString(part.name)}${filename});`);
        }
      });
      out.push('request.Content = form;');
    } else if (body) {
      out.push(
        '',
        body.kind === 'text'
          ? `request.Content = new StringContent(${csharpString(body.text)});`
          : `request.Content = new StreamContent(File.OpenRead(${csharpString(body.path)}));`,
      );
      const contentType = headerValue(headers, 'content-type');
      if (contentType !== undefined) {
        usesHeaders = true;
        out.push(
          `request.Content.Headers.ContentType = MediaTypeHeaderValue.Parse(${csharpString(contentType)});`,
        );
      } else if (body.kind === 'text') {
        // StringContent would send text/plain otherwise.
        out.push('request.Content.Headers.ContentType = null;');
      }
    }
    for (const [n, v] of withoutHeader(headers.filter(isContent), 'content-type')) {
      out.push(
        `request.Content.Headers.TryAddWithoutValidation(${csharpString(n)}, ${csharpString(v)});`,
      );
    }
    out.push(
      '',
      'using var response = await client.SendAsync(request);',
      'Console.WriteLine((int)response.StatusCode);',
      'Console.WriteLine(await response.Content.ReadAsStringAsync());',
    );
    return (
      [...(usesHeaders ? ['using System.Net.Http.Headers;', ''] : []), ...out].join('\n') + '\n'
    );
  },
};

const RUBY_METHODS: Record<string, string> = {
  GET: 'Get',
  POST: 'Post',
  PUT: 'Put',
  PATCH: 'Patch',
  DELETE: 'Delete',
  HEAD: 'Head',
  OPTIONS: 'Options',
  TRACE: 'Trace',
};

export const rubySnippet: SnippetGenerator = {
  id: 'ruby',
  label: 'Ruby (Net::HTTP)',
  group: 'language',
  language: 'ruby',
  generate(req) {
    const m = method(req);
    const body = req.body;
    const out = ["require 'net/http'", '', `uri = URI(${rubyString(req.url)})`];
    out.push(
      RUBY_METHODS[m]
        ? `request = Net::HTTP::${RUBY_METHODS[m]}.new(uri)`
        : `request = Net::HTTPGenericRequest.new(${rubyString(m)}, true, true, uri)`,
    );
    // `[]=` replaces a header (and Ruby's defaults); `add_field` adds another value.
    const seen = new Set<string>();
    for (const [n, v] of requestHeaders(req)) {
      const key = n.toLowerCase();
      out.push(
        seen.has(key)
          ? `request.add_field(${rubyString(n)}, ${rubyString(v)})`
          : `request[${rubyString(n)}] = ${rubyString(v)}`,
      );
      seen.add(key);
    }
    if (body?.kind === 'text') out.push(`request.body = ${rubyString(body.text)}`);
    else if (body?.kind === 'file')
      out.push(`request.body = File.binread(${rubyString(body.path)})`);
    else if (body?.kind === 'multipart') {
      out.push('request.set_form(', '  [');
      body.parts.forEach((part, index) => {
        const comma = index < body.parts.length - 1 ? ',' : '';
        if (part.kind === 'file') {
          const type = part.contentType ? `, content_type: ${rubyString(part.contentType)}` : '';
          out.push(
            `    [${rubyString(part.name)}, File.open(${rubyString(part.path)}, 'rb'), { filename: ${rubyString(baseName(part.path))}${type} }]${comma}`,
          );
        } else {
          out.push(`    [${rubyString(part.name)}, ${rubyString(part.value)}]${comma}`);
        }
      });
      out.push('  ],', "  'multipart/form-data'", ')');
    }
    out.push(
      '',
      "response = Net::HTTP.start(uri.hostname, uri.port, use_ssl: uri.scheme == 'https') do |http|",
      '  http.request(request)',
      'end',
      '',
      'puts response.code',
      'puts response.body',
    );
    return out.join('\n') + '\n';
  },
};

export const swiftSnippet: SnippetGenerator = {
  id: 'swift',
  label: 'Swift (URLSession)',
  group: 'language',
  language: 'swift',
  generate(req) {
    const body = req.body;
    const out = [
      'import Foundation',
      '#if canImport(FoundationNetworking)',
      'import FoundationNetworking',
      '#endif',
      '',
      `var request = URLRequest(url: URL(string: ${swiftString(req.url)})!)`,
      `request.httpMethod = ${swiftString(method(req))}`,
    ];
    // addValue appends to a header already set (comma-separated).
    for (const [n, v] of requestHeaders(req)) {
      out.push(`request.addValue(${swiftString(v)}, forHTTPHeaderField: ${swiftString(n)})`);
    }
    if (body?.kind === 'text') out.push(`request.httpBody = Data(${swiftString(body.text)}.utf8)`);
    else if (body?.kind === 'file') {
      out.push(
        `request.httpBody = try Data(contentsOf: URL(fileURLWithPath: ${swiftString(body.path)}))`,
      );
    } else if (body?.kind === 'multipart') {
      out.push(
        '',
        'let boundary = "Boundary-\\(UUID().uuidString)"',
        'var body = Data()',
        ...manualMultipart(
          body.parts,
          swiftString,
          (code) => `body.append(Data(${code}.utf8))`,
          (path) => `body.append(try Data(contentsOf: URL(fileURLWithPath: ${swiftString(path)})))`,
          (closing) => `"--\\(boundary)${closing ? '--' : ''}\\r\\n"`,
        ),
        'request.setValue("multipart/form-data; boundary=\\(boundary)", forHTTPHeaderField: "Content-Type")',
        'request.httpBody = body',
      );
    }
    out.push(
      '',
      'let (data, response) = try await URLSession.shared.data(for: request)',
      'print((response as! HTTPURLResponse).statusCode)',
      'print(String(decoding: data, as: UTF8.self))',
    );
    return out.join('\n') + '\n';
  },
};

const REQWEST_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);

export const rustSnippet: SnippetGenerator = {
  id: 'rust',
  label: 'Rust (reqwest)',
  group: 'language',
  language: 'rust',
  generate(req) {
    const m = method(req);
    const body = req.body;
    const multipart = body?.kind === 'multipart';
    const out = [
      `// Cargo.toml: reqwest = { version = "0.12", features = ["blocking"${multipart ? ', "multipart"' : ''}] }`,
    ];
    if (multipart) out.push('use reqwest::blocking::multipart;');
    out.push('', 'fn main() -> Result<(), Box<dyn std::error::Error>> {');
    const main = ['let client = reqwest::blocking::Client::new();'];
    if (body?.kind === 'multipart') {
      main.push('let form = multipart::Form::new()');
      for (const part of body.parts) {
        const mime = part.contentType ? `.mime_str(${rustString(part.contentType)})?` : '';
        if (part.kind === 'file') {
          main.push(
            mime
              ? `    .part(${rustString(part.name)}, multipart::Part::file(${rustString(part.path)})?${mime})`
              : `    .file(${rustString(part.name)}, ${rustString(part.path)})?`,
          );
        } else {
          main.push(
            mime
              ? `    .part(${rustString(part.name)}, multipart::Part::text(${rustString(part.value)})${mime})`
              : `    .text(${rustString(part.name)}, ${rustString(part.value)})`,
          );
        }
      }
      main[main.length - 1] += ';';
      main.push('');
    }
    main.push('let response = client');
    main.push(
      REQWEST_METHODS.has(m)
        ? `    .${m.toLowerCase()}(${rustString(req.url)})`
        : `    .request(reqwest::Method::from_bytes(${rustString(m)}.as_bytes())?, ${rustString(req.url)})`,
    );
    // `header` appends, so repeated names are all sent.
    for (const [n, v] of requestHeaders(req))
      main.push(`    .header(${rustString(n)}, ${rustString(v)})`);
    if (body?.kind === 'text') main.push(`    .body(${rustString(body.text)})`);
    else if (body?.kind === 'file')
      main.push(`    .body(std::fs::File::open(${rustString(body.path)})?)`);
    else if (body?.kind === 'multipart') main.push('    .multipart(form)');
    main.push(
      '    .send()?;',
      '',
      'println!("{}", response.status());',
      'println!("{}", response.text()?);',
      'Ok(())',
    );
    out.push(...main.map((line) => (line === '' ? '' : `    ${line}`)), '}');
    return out.join('\n') + '\n';
  },
};

export const kotlinSnippet: SnippetGenerator = {
  id: 'kotlin',
  label: 'Kotlin (OkHttp)',
  group: 'language',
  language: 'kotlin',
  generate(req) {
    const m = method(req);
    const body = req.body;
    const imports = new Set(['okhttp3.OkHttpClient', 'okhttp3.Request']);
    const media = (type: string) => {
      imports.add('okhttp3.MediaType.Companion.toMediaType');
      return `${kotlinString(type)}.toMediaType()`;
    };
    let headers = requestHeaders(req);
    const prelude: string[] = [];
    let bodyVar: string | undefined;
    if (body?.kind === 'text' || body?.kind === 'file') {
      // The body's media type is the Content-Type OkHttp sends.
      const type = headerValue(headers, 'content-type');
      headers = withoutHeader(headers, 'content-type');
      if (body.kind === 'text') {
        imports.add('okhttp3.RequestBody.Companion.toRequestBody');
        prelude.push(
          `val body = ${kotlinString(body.text)}.toRequestBody(${type !== undefined ? media(type) : ''})`,
        );
      } else {
        imports.add('java.io.File');
        imports.add('okhttp3.RequestBody.Companion.asRequestBody');
        prelude.push(
          `val body = File(${kotlinString(body.path)}).asRequestBody(${type !== undefined ? media(type) : ''})`,
        );
      }
      bodyVar = 'body';
    } else if (body?.kind === 'multipart') {
      imports.add('okhttp3.MultipartBody');
      prelude.push('val body = MultipartBody.Builder()', '    .setType(MultipartBody.FORM)');
      for (const part of body.parts) {
        if (part.kind === 'file') {
          imports.add('java.io.File');
          imports.add('okhttp3.RequestBody.Companion.asRequestBody');
          prelude.push(
            `    .addFormDataPart(${kotlinString(part.name)}, ${kotlinString(baseName(part.path))}, File(${kotlinString(part.path)}).asRequestBody(${media(part.contentType ?? 'application/octet-stream')}))`,
          );
        } else if (part.contentType) {
          imports.add('okhttp3.RequestBody.Companion.toRequestBody');
          prelude.push(
            `    .addFormDataPart(${kotlinString(part.name)}, null, ${kotlinString(part.value)}.toRequestBody(${media(part.contentType)}))`,
          );
        } else {
          prelude.push(
            `    .addFormDataPart(${kotlinString(part.name)}, ${kotlinString(part.value)})`,
          );
        }
      }
      prelude.push('    .build()');
      bodyVar = 'body';
    } else if (['POST', 'PUT', 'PATCH'].includes(m)) {
      // OkHttp requires a body for these methods.
      imports.add('okhttp3.RequestBody.Companion.toRequestBody');
      prelude.push('val body = "".toRequestBody()');
      bodyVar = 'body';
    }
    if (prelude.length > 0) prelude.push('');
    const builder = [`.url(${kotlinString(req.url)})`];
    for (const [n, v] of headers)
      builder.push(`.addHeader(${kotlinString(n)}, ${kotlinString(v)})`);
    if (bodyVar && (m === 'GET' || m === 'HEAD')) {
      prelude.unshift(
        `// OkHttp rejects a ${m} request with a body; the server may need another method.`,
      );
    }
    if (m === 'GET' && !bodyVar) builder.push('.get()');
    else if (m === 'HEAD' && !bodyVar) builder.push('.head()');
    else if (m === 'DELETE') builder.push(bodyVar ? `.delete(${bodyVar})` : '.delete()');
    else if (['POST', 'PUT', 'PATCH'].includes(m)) builder.push(`.${m.toLowerCase()}(${bodyVar})`);
    else builder.push(`.method(${kotlinString(m)}, ${bodyVar ?? 'null'})`);
    builder.push('.build()');
    const main = [
      'val client = OkHttpClient()',
      '',
      ...prelude,
      'val request = Request.Builder()',
      ...builder.map((line) => `    ${line}`),
      '',
      'client.newCall(request).execute().use { response ->',
      '    println(response.code)',
      '    println(response.body?.string())',
      '}',
    ];
    const sorted = [...imports].sort((a, b) => {
      // ktlint order: java.* after everything else.
      const rank = (i: string) => (i.startsWith('java.') ? 1 : 0);
      return rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);
    });
    return (
      [
        ...sorted.map((i) => `import ${i}`),
        '',
        'fun main() {',
        ...main.map((line) => (line === '' ? '' : `    ${line}`)),
        '}',
      ].join('\n') + '\n'
    );
  },
};

export const dartSnippet: SnippetGenerator = {
  id: 'dart',
  label: 'Dart (http)',
  group: 'language',
  language: 'dart',
  generate(req) {
    const body = req.body;
    const imports = new Set(["import 'package:http/http.dart' as http;"]);
    const uri = `Uri.parse(${dartString(req.url)})`;
    const main: string[] = [];
    main.push(
      body?.kind === 'multipart'
        ? `final request = http.MultipartRequest(${dartString(method(req))}, ${uri});`
        : `final request = http.Request(${dartString(method(req))}, ${uri});`,
    );
    // A map takes each name once: duplicates are joined.
    const headers = mergedHeaders(requestHeaders(req));
    if (headers.length > 0) {
      main.push('request.headers.addAll({');
      for (const [n, v] of headers) main.push(`  ${dartString(n)}: ${dartString(v)},`);
      main.push('});');
    }
    if (body?.kind === 'text') main.push(`request.body = ${dartString(body.text)};`);
    else if (body?.kind === 'file') {
      imports.add("import 'dart:io';");
      main.push(`request.bodyBytes = await File(${dartString(body.path)}).readAsBytes();`);
    } else if (body?.kind === 'multipart') {
      const counts = new Map<string, number>();
      for (const p of body.parts) counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
      const type = (part: SnippetPart) => {
        if (!part.contentType) return '';
        imports.add("import 'package:http_parser/http_parser.dart';");
        return `, contentType: MediaType.parse(${dartString(part.contentType)})`;
      };
      for (const part of body.parts) {
        if (part.kind === 'file') {
          main.push(
            `request.files.add(await http.MultipartFile.fromPath(${dartString(part.name)}, ${dartString(part.path)}${type(part)}));`,
          );
        } else if (!part.contentType && counts.get(part.name) === 1) {
          main.push(`request.fields[${dartString(part.name)}] = ${dartString(part.value)};`);
        } else {
          // `fields` holds one value per name and no content type.
          main.push(
            `request.files.add(http.MultipartFile.fromString(${dartString(part.name)}, ${dartString(part.value)}${type(part)}));`,
          );
        }
      }
    }
    main.push(
      '',
      'final response = await http.Response.fromStream(await request.send());',
      'print(response.statusCode);',
      'print(response.body);',
    );
    return (
      [
        ...[...imports].sort((a, b) => {
          // dart: imports first, then package: imports.
          const rank = (i: string) => (i.includes("'dart:") ? 0 : 1);
          return rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);
        }),
        '',
        'Future<void> main() async {',
        ...main.map((line) => (line === '' ? '' : `  ${line}`)),
        '}',
      ].join('\n') + '\n'
    );
  },
};
