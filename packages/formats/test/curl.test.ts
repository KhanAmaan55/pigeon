import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { CurlRequest, Shell, SnippetRequest } from '../src/index';
import {
  curlSnippet,
  detectFormat,
  detectShell,
  fetchSnippet,
  goSnippet,
  isCurlCommand,
  parseCurl,
  pythonSnippet,
  SNIPPET_GENERATORS,
  tokenizeShell,
} from '../src/index';
import {
  axiosSnippet,
  csharpSnippet,
  dartSnippet,
  httpieSnippet,
  javaSnippet,
  kotlinSnippet,
  phpSnippet,
  powershellSnippet,
  rubySnippet,
  rustSnippet,
  snippetGenerator,
  swiftSnippet,
  wgetSnippet,
} from '../src/snippets/index';

const fixtures = fileURLToPath(new URL('../../fixtures/curl/', import.meta.url));
const fixture = (name: string) => readFileSync(join(fixtures, name), 'utf8');

function parsed(text: string): CurlRequest {
  const result = parseCurl(text);
  if (!result.ok) throw new Error(result.message);
  return result.request;
}

const header = (request: CurlRequest, name: string) =>
  request.headers.filter((h) => h.key.toLowerCase() === name).map((h) => h.value);

describe('Chrome "Copy as cURL" fixtures (PIGN-050)', () => {
  const POST_JSON: Array<[string, Shell]> = [
    ['chrome-bash-post-json.txt', 'bash'],
    ['chrome-cmd-post-json.txt', 'cmd'],
    ['powershell-post-json.txt', 'powershell'],
  ];
  it.each(POST_JSON)('%s imports as the same POST request', (name, shell) => {
    const request = parsed(fixture(name));
    expect(request.shell).toBe(shell);
    expect(request.method).toBe('POST');
    expect(request.url).toBe('https://api.example.com/users?page=2&q=a%20b');
    expect(header(request, 'content-type')).toEqual(['application/json']);
    expect(header(request, 'cookie')).toEqual(['session=abc123; theme=dark']);
    expect(request.body).toEqual({
      mode: 'raw',
      raw: '{"name":"Ada","note":"it\'s \\"quoted\\""}',
      language: 'json',
    });
    expect(JSON.parse((request.body as { raw: string }).raw)).toEqual({
      name: 'Ada',
      note: 'it\'s "quoted"',
    });
    expect(request.warnings).toEqual([]);
  });

  it('bash and cmd keep the full user agent', () => {
    expect(header(parsed(fixture('chrome-bash-post-json.txt')), 'user-agent')[0]).toMatch(
      /^Mozilla\/5\.0 \(Macintosh;.*Safari\/537\.36$/,
    );
    expect(header(parsed(fixture('chrome-cmd-post-json.txt')), 'user-agent')[0]).toMatch(
      /^Mozilla\/5\.0 \(Windows NT.*Safari\/537\.36$/,
    );
  });

  it("decodes bash $'…' strings and an explicit -X", () => {
    const request = parsed(fixture('chrome-bash-ansi.txt'));
    expect(request.method).toBe('PUT');
    expect(request.body).toEqual({
      mode: 'raw',
      raw: "line one\nline two\ttabbed 'single' café",
      language: 'text',
    });
  });

  it('maps a urlencoded --data-raw to form fields; --compressed is accepted', () => {
    const request = parsed(fixture('chrome-bash-form.txt'));
    expect(request.method).toBe('POST');
    expect(request.body).toEqual({
      mode: 'urlencoded',
      params: [
        { key: 'user', value: 'ada@example.com' },
        { key: 'password', value: 'p&ss word' },
        { key: 'remember', value: 'on' },
      ],
    });
    expect(request.warnings).toEqual([]);
  });

  it('detectFormat recognizes cURL text', () => {
    const detected = detectFormat(new TextEncoder().encode(fixture('chrome-cmd-post-json.txt')));
    expect(detected.kind).toBe('curl');
    expect(detectFormat('curl').kind).toBe('unknown');
    expect(detectFormat('hello').kind).toBe('unknown');
  });
});

describe('tokenizer', () => {
  const CASES: Array<[Shell, string, string[]]> = [
    ['bash', `curl 'a b' "c \\"d\\" \\$e" f\\ g`, ['curl', 'a b', 'c "d" $e', 'f g']],
    ['bash', 'curl -H \'x: 1\' \\\n  -H "y: 2"', ['curl', '-H', 'x: 1', '-H', 'y: 2']],
    ['bash', "curl $'a\\x41\\u00e9\\'b'", ['curl', "aAé'b"]],
    ['bash', "curl ''", ['curl', '']],
    ['cmd', 'curl ^"a^&b^" ^\r\n  -d ^"x^"', ['curl', 'a&b', '-d', 'x']],
    ['cmd', 'curl "say \\"hi\\"" "back\\\\slash"', ['curl', 'say "hi"', 'back\\\\slash']],
    ['cmd', 'curl ^"one^\n\ntwo^"', ['curl', 'one\ntwo']],
    ['powershell', "curl.exe 'it''s' `\n  \"a`tb\"", ['curl.exe', "it's", 'a\tb']],
  ];
  it.each(CASES)('%s: %j', (shell, text, words) => {
    expect(tokenizeShell(text, shell)).toEqual(words);
  });

  it('detects the shell from its continuation and escape characters', () => {
    expect(detectShell('curl x \\\n -v')).toBe('bash');
    expect(detectShell('curl ^"x^"')).toBe('cmd');
    expect(detectShell('curl x `\n -v')).toBe('powershell');
    expect(detectShell('curl.exe x')).toBe('powershell');
  });
});

describe('options', () => {
  it('-u, -k, -L, -A, -e, --url, -m and bundled flags', () => {
    const request = parsed(
      "curl -sSLk -u 'ada:pa:ss' -A agent -e https://ref --url example.com/x -m 2.5 --max-redirs 3",
    );
    expect(request.url).toBe('http://example.com/x');
    expect(request.auth).toEqual({ type: 'basic', username: 'ada', password: 'pa:ss' });
    expect(request.settings).toEqual({
      followRedirects: true,
      strictSSL: false,
      timeoutMs: 2500,
      maxRedirects: 3,
    });
    expect(header(request, 'user-agent')).toEqual(['agent']);
    expect(header(request, 'referer')).toEqual(['https://ref']);
  });

  it('-G moves the data into the query string', () => {
    const request = parsed("curl -G https://x.test/s -d q=1 --data-urlencode 'name=a b'");
    expect(request.method).toBe('GET');
    expect(request.url).toBe('https://x.test/s?q=1&name=a%20b');
    expect(request.body).toEqual({ mode: 'none' });
  });

  it('-F builds form-data with text and file fields', () => {
    const request = parsed(
      "curl https://x.test/up -F 'title=Hello' -F 'doc=@./a b.pdf;type=application/pdf' --form-string 'raw=@literal'",
    );
    expect(request.method).toBe('POST');
    expect(request.body).toEqual({
      mode: 'formdata',
      params: [
        { key: 'title', value: 'Hello', kind: 'text' },
        { key: 'doc', value: '', kind: 'file', src: './a b.pdf', contentType: 'application/pdf' },
        { key: 'raw', value: '@literal', kind: 'text' },
      ],
    });
    expect(request.warnings).toEqual([expect.stringMatching(/"doc" uploads "\.\/a b\.pdf"/)]);
  });

  it('--json sets JSON headers; --data-binary @file is a file body', () => {
    const json = parsed(`curl --json '{"a":1}' https://x.test`);
    expect(json.body).toEqual({ mode: 'raw', raw: '{"a":1}', language: 'json' });
    expect(header(json, 'content-type')).toEqual(['application/json']);
    expect(header(json, 'accept')).toEqual(['application/json']);
    const file = parsed('curl -X PUT --data-binary @payload.bin https://x.test');
    expect(file).toMatchObject({ method: 'PUT', body: { mode: 'file', src: 'payload.bin' } });
  });

  it('--oauth2-bearer is bearer auth', () => {
    expect(parsed('curl --oauth2-bearer t0k https://x.test').auth).toEqual({
      type: 'bearer',
      token: 't0k',
    });
  });

  it('-I is HEAD; -X wins over the inferred method', () => {
    expect(parsed('curl -I https://x.test').method).toBe('HEAD');
    expect(parsed('curl -X delete https://x.test -d a=1').method).toBe('DELETE');
  });

  it('reports unknown options and keeps going', () => {
    const request = parsed('curl --proxy http://p:1 --frobnicate https://x.test -Z');
    expect(request.url).toBe('https://x.test');
    expect(request.warnings).toEqual([
      'Option --proxy was ignored.',
      'Unknown option --frobnicate was ignored.',
      'Unknown option -Z was ignored.',
    ]);
  });

  it('rejects non-cURL text and commands without a URL', () => {
    expect(isCurlCommand('  curl https://x')).toBe(true);
    expect(isCurlCommand('curly https://x')).toBe(false);
    expect(parseCurl('wget https://x')).toMatchObject({ ok: false });
    expect(parseCurl('curl -H "a: b"')).toEqual({
      ok: false,
      message: 'The cURL command has no URL.',
    });
  });
});

const SNIPPET_FIXTURES: Record<string, SnippetRequest> = {
  get: {
    method: 'GET',
    url: 'https://api.example.com/users?page=2',
    headers: [
      ['Accept', 'application/json'],
      ['Authorization', 'Bearer ••••••'],
    ],
  },
  postJson: {
    method: 'POST',
    url: 'https://api.example.com/users',
    headers: [['Content-Type', 'application/json']],
    body: { kind: 'text', text: '{"name":"Ada","note":"it\'s \\"quoted\\""}' },
  },
  putText: {
    method: 'PUT',
    url: 'http://localhost:4010/echo',
    headers: [['Content-Type', 'text/plain']],
    body: { kind: 'text', text: "line one\nline 'two'" },
  },
  form: {
    method: 'POST',
    url: 'https://x.test/login',
    headers: [['Content-Type', 'application/x-www-form-urlencoded']],
    body: { kind: 'text', text: 'user=ada%40example.com&password=p%26ss' },
  },
  multipart: {
    method: 'POST',
    url: 'https://x.test/upload',
    headers: [],
    body: {
      kind: 'multipart',
      parts: [
        { name: 'title', kind: 'text', value: '@not-a-file' },
        { name: 'doc', kind: 'file', path: 'files/a b.pdf', contentType: 'application/pdf' },
      ],
    },
  },
  file: {
    method: 'PUT',
    url: 'https://x.test/blob',
    headers: [['Content-Type', 'application/octet-stream']],
    body: { kind: 'file', path: 'files/data.bin' },
  },
  head: { method: 'HEAD', url: 'https://x.test', headers: [] },
  getWithBody: {
    method: 'GET',
    url: 'https://x.test/search',
    headers: [['Content-Type', 'application/json']],
    body: { kind: 'text', text: '{"q":1}' },
  },
};

describe('snippets (PIGN-050)', () => {
  for (const generator of SNIPPET_GENERATORS) {
    it(`${generator.label} snapshots`, () => {
      const out = Object.fromEntries(
        Object.entries(SNIPPET_FIXTURES).map(([name, request]) => [
          name,
          generator.generate(request),
        ]),
      );
      expect(out).toMatchSnapshot();
    });
  }

  it.each(Object.entries(SNIPPET_FIXTURES))(
    'generated cURL for %s round-trips through the parser',
    (_, request) => {
      const back = parsed(curlSnippet.generate(request));
      expect(back.method).toBe(request.method);
      expect(back.url).toBe(request.url);
      expect(back.headers.map((h) => [h.key, h.value])).toEqual(request.headers);
      const body = request.body;
      if (!body) expect(back.body).toEqual({ mode: 'none' });
      else if (body.kind === 'file') expect(back.body).toEqual({ mode: 'file', src: body.path });
      else if (body.kind === 'multipart') {
        expect(back.body).toEqual({
          mode: 'formdata',
          params: body.parts.map((p) =>
            p.kind === 'file'
              ? { key: p.name, value: '', kind: 'file', src: p.path, contentType: p.contentType }
              : { key: p.name, value: p.value, kind: 'text' },
          ),
        });
      } else if (back.body.mode === 'urlencoded') {
        expect(new URLSearchParams(body.text).toString()).toBe(
          new URLSearchParams(
            back.body.params.map((p): [string, string] => [p.key, p.value]),
          ).toString(),
        );
      } else {
        expect(back.body).toMatchObject({ mode: 'raw', raw: body.text });
      }
    },
  );

  it('string literals escape quotes and newlines for every language', () => {
    const request = SNIPPET_FIXTURES['putText']!;
    expect(fetchSnippet.generate(request)).toContain(`body: "line one\\nline 'two'",`);
    expect(pythonSnippet.generate(request)).toContain(`data = "line one\\nline 'two'"`);
    expect(goSnippet.generate(request)).toContain(
      `payload := strings.NewReader("line one\\nline 'two'")`,
    );
    expect(curlSnippet.generate(request)).toContain(`--data-raw $'line one\\nline \\'two\\''`);
    expect(httpieSnippet.generate(request)).toContain(`--raw=$'line one\\nline \\'two\\''`);
    expect(wgetSnippet.generate(request)).toContain(`--body-data $'line one\\nline \\'two\\''`);
    expect(powershellSnippet.generate(request)).toContain('Body = "line one`nline \'two\'"');
    expect(axiosSnippet.generate(request)).toContain(`data: "line one\\nline 'two'",`);
    expect(phpSnippet.generate(request)).toContain(
      `CURLOPT_POSTFIELDS => "line one\\nline 'two'",`,
    );
    expect(javaSnippet.generate(request)).toContain(`ofString("line one\\nline 'two'")`);
    expect(csharpSnippet.generate(request)).toContain(`new StringContent("line one\\nline 'two'")`);
    expect(rubySnippet.generate(request)).toContain(`request.body = "line one\\nline 'two'"`);
    expect(swiftSnippet.generate(request)).toContain(`Data("line one\\nline 'two'".utf8)`);
    expect(rustSnippet.generate(request)).toContain(`.body("line one\\nline 'two'")`);
    expect(kotlinSnippet.generate(request)).toContain(`"line one\\nline 'two'".toRequestBody(`);
    expect(dartSnippet.generate(request)).toContain(`request.body = 'line one\\nline \\'two\\'';`);
  });

  it('lists shells first with cURL as the default, then languages by name', () => {
    expect(SNIPPET_GENERATORS[0]).toBe(curlSnippet);
    expect(SNIPPET_GENERATORS.map((g) => g.label)).toEqual([
      'cURL',
      'HTTPie',
      'wget',
      'PowerShell',
      'C# (HttpClient)',
      'Dart (http)',
      'Go (net/http)',
      'Java (HttpClient)',
      'JavaScript (fetch)',
      'Kotlin (OkHttp)',
      'Node.js (axios)',
      'PHP (cURL)',
      'Python (requests)',
      'Ruby (Net::HTTP)',
      'Rust (reqwest)',
      'Swift (URLSession)',
    ]);
    expect(SNIPPET_GENERATORS.filter((g) => g.group === 'shell').map((g) => g.id)).toEqual([
      'curl',
      'httpie',
      'wget',
      'powershell',
    ]);
    expect(new Set(SNIPPET_GENERATORS.map((g) => g.id)).size).toBe(SNIPPET_GENERATORS.length);
    for (const g of SNIPPET_GENERATORS) expect(snippetGenerator(g.id)).toBe(g);
  });
});

/** Characters each language's string literals must escape, repeated headers and odd parts. */
const AWKWARD_FIXTURES: Record<string, SnippetRequest> = {
  quoting: {
    method: 'PATCH',
    url: "https://x.test/items?q=it's&v={{id}}",
    headers: [
      ['X-Tag', 'a'],
      ['x-tag', `b's "$HOME" #{x} \\d \`c\` ‘q’ =@`],
      ['X-Empty', ''],
      ['Content-Type', 'text/plain'],
    ],
    body: { kind: 'text', text: `line1\nprice: $5 #{x} \\n "q" 's\ttab\x01 ‘q’ \${x}` },
  },
  multipartRepeated: {
    method: 'PURGE',
    url: 'http://localhost:4010/echo',
    headers: [
      ['Content-Type', 'multipart/form-data'],
      ['X-A', '1'],
    ],
    body: {
      kind: 'multipart',
      parts: [
        { name: 'a', kind: 'text', value: 'one' },
        { name: 'a', kind: 'text', value: '=two', contentType: 'text/csv' },
        { name: 'na"me', kind: 'file', path: 'dir/f.txt' },
      ],
    },
  },
};

describe('snippets in more languages (PIGN-050)', () => {
  for (const generator of SNIPPET_GENERATORS) {
    it(`${generator.label} quoting and repeated names`, () => {
      const out = Object.fromEntries(
        Object.entries(AWKWARD_FIXTURES).map(([name, request]) => [
          name,
          generator.generate(request),
        ]),
      );
      expect(out).toMatchSnapshot();
    });
  }

  const quoting = AWKWARD_FIXTURES['quoting']!;
  const repeated = AWKWARD_FIXTURES['multipartRepeated']!;
  const multipart = SNIPPET_FIXTURES['multipart']!;

  it('HTTPie: separators escaped, empty headers with ";", text parts stay text', () => {
    const out = httpieSnippet.generate(quoting);
    expect(out).toContain("'X-Empty;'");
    expect(out).toContain("PATCH 'https://x.test/items?q=it'\\''s&v={{id}}'");
    expect(httpieSnippet.generate(multipart)).toContain(
      "http --multipart POST https://x.test/upload \\\n  'title=\\@not-a-file' \\\n  'doc@files/a b.pdf;type=application/pdf'\n",
    );
    // The library writes the multipart Content-Type (with its boundary).
    expect(httpieSnippet.generate(repeated)).not.toContain('Content-Type');
    expect(httpieSnippet.generate(repeated)).toContain("'a=\\=two'");
    expect(httpieSnippet.generate(SNIPPET_FIXTURES['file']!)).toContain('< files/data.bin\n');
  });

  it('wget says it leaves multipart fields out', () => {
    const out = wgetSnippet.generate(multipart);
    expect(out).toMatch(/^# wget cannot send multipart\/form-data/);
    expect(out).not.toContain('not-a-file');
    expect(wgetSnippet.generate(SNIPPET_FIXTURES['get']!)).not.toContain('--method');
    expect(wgetSnippet.generate(SNIPPET_FIXTURES['file']!)).toContain('--body-file files/data.bin');
  });

  it('PowerShell: one hashtable key per name, typographic quotes doubled, backtick escapes', () => {
    const out = powershellSnippet.generate(quoting);
    expect(out).toContain(`'X-Tag' = 'a, b''s "$HOME" #{x} \\d \`c\` ‘‘q’’ =@'`);
    expect(out).toContain("ContentType = 'text/plain'");
    expect(out).toContain(
      'Body = "line1`nprice: `$5 #{x} \\n `"q`" \'s`ttab$([char]0x01) ‘q’ `${x}"',
    );
    expect(powershellSnippet.generate(repeated)).toContain(`'a' = @('one', '=two')`);
    expect(powershellSnippet.generate(repeated)).toContain("CustomMethod = 'PURGE'");
    expect(powershellSnippet.generate(multipart)).toContain(
      "'doc' = Get-Item -LiteralPath 'files/a b.pdf'",
    );
  });

  it('Node.js axios: FormData with files from disk, JSON text sent as written', () => {
    expect(axiosSnippet.generate(multipart)).toContain(
      'form.append("doc", await openAsBlob("files/a b.pdf", { type: "application/pdf" }), "a b.pdf");',
    );
    expect(axiosSnippet.generate(SNIPPET_FIXTURES['postJson']!)).toContain(
      'transformRequest: (data) => data,',
    );
    expect(axiosSnippet.generate(quoting)).toContain('"X-Tag": "a, b\'s');
  });

  it('PHP: "@" values stay text, CURLFile for files, HEAD without a body', () => {
    const out = phpSnippet.generate(multipart);
    expect(out).toContain("'title' => '@not-a-file',");
    expect(out).toContain("'doc' => new CURLFile('files/a b.pdf', 'application/pdf', 'a b.pdf'),");
    expect(phpSnippet.generate(SNIPPET_FIXTURES['head']!)).toContain('CURLOPT_NOBODY => true,');
    expect(phpSnippet.generate(quoting)).toContain('"line1\\nprice: \\$5 #{x} \\\\n \\"q\\"');
    expect(phpSnippet.generate(repeated)).toContain('only the last "a" field is sent');
  });

  it('Java: octal escapes for control characters, a hand-built multipart body', () => {
    expect(javaSnippet.generate(quoting)).toContain('\\ttab\\001 ‘q’ ${x}"');
    const out = javaSnippet.generate(repeated);
    expect(out).toContain('.header("Content-Type", "multipart/form-data; boundary=" + boundary)');
    expect(out).toContain(
      'name=\\"na%22me\\"; filename=\\"f.txt\\"\\r\\nContent-Type: application/octet-stream',
    );
    expect(out).not.toContain('"multipart/form-data")');
    expect(out).toContain(
      '.method("PURGE", HttpRequest.BodyPublishers.ofByteArray(form.toByteArray()))',
    );
  });

  it('C#: content headers on the content, files as stream content', () => {
    const out = csharpSnippet.generate(quoting);
    expect(out).toContain(
      'request.Content.Headers.ContentType = MediaTypeHeaderValue.Parse("text/plain");',
    );
    expect(out).not.toContain('TryAddWithoutValidation("Content-Type"');
    expect(out).toContain('\\ttab\\u0001');
    expect(csharpSnippet.generate(multipart)).toContain('form.Add(part2, "doc", "a b.pdf");');
  });

  it('Ruby: add_field for repeated headers, "#" escaped in double quotes', () => {
    const out = rubySnippet.generate(quoting);
    expect(out).toContain("request['X-Tag'] = 'a'");
    expect(out).toContain("request.add_field('x-tag', 'b\\'s");
    expect(out).toContain('request.body = "line1\\nprice: $5 \\#{x}');
    expect(rubySnippet.generate(multipart)).toContain(
      "['doc', File.open('files/a b.pdf', 'rb'), { filename: 'a b.pdf', content_type: 'application/pdf' }]",
    );
  });

  it('Swift, Rust, Kotlin and Dart escape interpolation', () => {
    expect(swiftSnippet.generate({ ...quoting, body: { kind: 'text', text: '\\(x)' } })).toContain(
      'Data("\\\\(x)".utf8)',
    );
    expect(rustSnippet.generate(quoting)).toContain('\\ttab\\u{1} ‘q’ ${x}")');
    expect(kotlinSnippet.generate(quoting)).toContain('"line1\\nprice: \\$5 #{x}');
    expect(dartSnippet.generate(quoting)).toContain("'line1\\nprice: \\$5 #{x}");
  });

  it('multipart parts keep their order, names and content types', () => {
    expect(rustSnippet.generate(repeated)).toContain(
      '.part("a", multipart::Part::text("=two").mime_str("text/csv")?)',
    );
    expect(kotlinSnippet.generate(repeated)).toContain(
      '.addFormDataPart("a", null, "=two".toRequestBody("text/csv".toMediaType()))',
    );
    const dart = dartSnippet.generate(repeated);
    expect(dart).toContain(
      "request.files.add(http.MultipartFile.fromString('a', '=two', contentType: MediaType.parse('text/csv')));",
    );
    expect(dart).toContain("request.files.add(http.MultipartFile.fromString('a', 'one'));");
    expect(dartSnippet.generate(multipart)).toContain("request.fields['title'] = '@not-a-file';");
    for (const g of [
      javaSnippet,
      csharpSnippet,
      rubySnippet,
      swiftSnippet,
      rustSnippet,
      kotlinSnippet,
      dartSnippet,
      phpSnippet,
      axiosSnippet,
    ]) {
      expect(g.generate(repeated), g.label).not.toContain("'multipart/form-data')");
      expect(g.generate(repeated), g.label).not.toContain('"multipart/form-data")');
    }
  });
});
