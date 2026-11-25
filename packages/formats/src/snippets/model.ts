/**
 * The neutral request shape snippets are generated from (PIGN-050), and helpers the generators
 * share: string literals per language, header handling and multipart part headers.
 */

export type SnippetPart =
  | { name: string; kind: 'text'; value: string; contentType?: string }
  /** `path`: the file's project path or name; snippets read it from disk. */
  | { name: string; kind: 'file'; path: string; contentType?: string };

export type SnippetBody =
  | { kind: 'text'; text: string }
  | { kind: 'multipart'; parts: SnippetPart[] }
  | { kind: 'file'; path: string };

export interface SnippetRequest {
  method: string;
  url: string;
  /** In order, duplicates allowed. */
  headers: Array<[string, string]>;
  body?: SnippetBody;
}

/** The syntax a snippet is highlighted as. */
export type SnippetLanguage =
  | 'shell'
  | 'powershell'
  | 'javascript'
  | 'python'
  | 'go'
  | 'java'
  | 'csharp'
  | 'kotlin'
  | 'dart'
  | 'php'
  | 'ruby'
  | 'swift'
  | 'rust';

export interface SnippetGenerator {
  id: string;
  label: string;
  /** Where the language picker lists it: shell commands first, then programming languages. */
  group: 'shell' | 'language';
  /** For syntax highlighting. */
  language: SnippetLanguage;
  generate(request: SnippetRequest): string;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1f\x7f]/;

export function hasControl(text: string): boolean {
  return CONTROL.test(text);
}

function hex(c: string, width = 4): string {
  return c.charCodeAt(0).toString(16).padStart(width, '0');
}

/**
 * A bash word for `text`: bare when safe, `'…'` otherwise (`'` becomes `'\''`), and ANSI-C
 * `$'…'` when it holds control characters such as newlines (as Chromium's "Copy as cURL" does).
 */
export function shellQuote(text: string): string {
  if (/^[A-Za-z0-9_\-./:=@%+,]+$/.test(text)) return text;
  if (hasControl(text)) {
    const named: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };
    // eslint-disable-next-line no-control-regex
    const escaped = text.replace(/[\\'\x00-\x1f\x7f]/g, (c) =>
      c === '\\' || c === "'" ? `\\${c}` : (named[c] ?? `\\x${hex(c, 2)}`),
    );
    return `$'${escaped}'`;
  }
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

/** A double-quoted string literal valid in JavaScript, Python 3 and Go. */
export function quoted(text: string): string {
  return JSON.stringify(text);
}

/**
 * A C-style double- or single-quoted literal: backslash, the quote and `extra` characters are
 * escaped with a backslash, control characters by name or with `control`.
 */
function cLiteral(
  text: string,
  options: {
    quote: '"' | "'";
    named: string;
    control: (c: string) => string;
    extra?: string;
  },
): string {
  const named: Record<string, string> = {
    '\0': '\\0',
    '\x07': '\\a',
    '\b': '\\b',
    '\t': '\\t',
    '\n': '\\n',
    '\v': '\\v',
    '\f': '\\f',
    '\r': '\\r',
    '\x1b': '\\e',
  };
  let out = options.quote;
  for (const c of text) {
    if (c === '\\' || c === options.quote || options.extra?.includes(c)) out += `\\${c}`;
    else if (hasControl(c)) {
      const name = named[c];
      out += name !== undefined && options.named.includes(name[1]!) ? name : options.control(c);
    } else out += c;
  }
  return out + options.quote;
}

/** Java: `\uXXXX` would be translated before lexing (a newline breaks the literal): octal. */
export function javaString(text: string): string {
  return cLiteral(text, {
    quote: '"',
    named: 'btnfr',
    control: (c) => `\\${c.charCodeAt(0).toString(8).padStart(3, '0')}`,
  });
}

export function csharpString(text: string): string {
  return cLiteral(text, { quote: '"', named: '0abtnvfr', control: (c) => `\\u${hex(c)}` });
}

/** Kotlin: `$` starts a template. */
export function kotlinString(text: string): string {
  return cLiteral(text, {
    quote: '"',
    named: 'btnr',
    control: (c) => `\\u${hex(c)}`,
    extra: '$',
  });
}

/** Swift: a backslash escapes `\(…)` interpolation too. */
export function swiftString(text: string): string {
  return cLiteral(text, {
    quote: '"',
    named: '0tnr',
    control: (c) => `\\u{${c.charCodeAt(0).toString(16)}}`,
  });
}

export function rustString(text: string): string {
  return cLiteral(text, {
    quote: '"',
    named: '0tnr',
    control: (c) => `\\u{${c.charCodeAt(0).toString(16)}}`,
  });
}

/** Dart: single quotes (Effective Dart); `$` starts interpolation. */
export function dartString(text: string): string {
  return cLiteral(text, {
    quote: "'",
    named: 'btnvfr',
    control: (c) => `\\u{${c.charCodeAt(0).toString(16)}}`,
    extra: '$',
  });
}

/** Ruby: `'…'`, or `"…"` (with `#` escaped against interpolation) for control characters. */
export function rubyString(text: string): string {
  if (!hasControl(text)) return `'${text.replace(/[\\']/g, (c) => `\\${c}`)}'`;
  return cLiteral(text, {
    quote: '"',
    named: 'abtnvfre',
    control: (c) => `\\u{${c.charCodeAt(0).toString(16)}}`,
    extra: '#',
  });
}

/** PHP: `'…'`, or `"…"` (with `$` escaped) for control characters. */
export function phpString(text: string): string {
  if (!hasControl(text)) return `'${text.replace(/[\\']/g, (c) => `\\${c}`)}'`;
  return cLiteral(text, {
    quote: '"',
    named: 'tnvfre',
    control: (c) => `\\x${hex(c, 2)}`,
    extra: '$',
  });
}

/**
 * PowerShell: `'…'` (typographic single quotes are quotes too, so all are doubled), or `"…"`
 * with backtick escapes for control characters.
 */
export function powershellString(text: string): string {
  if (!hasControl(text)) return `'${text.replace(/['‘’‚‛]/g, '$&$&')}'`;
  const named: Record<string, string> = {
    '\0': '`0',
    '\x07': '`a',
    '\b': '`b',
    '\f': '`f',
    '\n': '`n',
    '\r': '`r',
    '\t': '`t',
    '\v': '`v',
  };
  let out = '"';
  for (const c of text) {
    if ('`"$“”„'.includes(c)) out += `\`${c}`;
    else if (hasControl(c)) out += named[c] ?? `$([char]0x${hex(c, 2)})`;
    else out += c;
  }
  return out + '"';
}

export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/** Headers as one value per name (dictionaries): duplicates joined like HTTP allows. */
export function mergedHeaders(headers: ReadonlyArray<[string, string]>): Array<[string, string]> {
  const merged = new Map<string, [string, string]>();
  for (const [name, value] of headers) {
    const key = name.toLowerCase();
    const existing = merged.get(key);
    if (existing) existing[1] += key === 'cookie' ? `; ${value}` : `, ${value}`;
    else merged.set(key, [name, value]);
  }
  return [...merged.values()];
}

/** The last value of header `name`, if any. */
export function headerValue(
  headers: ReadonlyArray<[string, string]>,
  name: string,
): string | undefined {
  const lower = name.toLowerCase();
  return headers.filter(([n]) => n.toLowerCase() === lower).pop()?.[1];
}

export function withoutHeader(
  headers: ReadonlyArray<[string, string]>,
  name: string,
): Array<[string, string]> {
  const lower = name.toLowerCase();
  return headers.filter(([n]) => n.toLowerCase() !== lower);
}

/**
 * The headers to set by hand. With a multipart body the library (or the snippet) writes the
 * `Content-Type` itself, because it carries the boundary, so a `Content-Type` header is left out.
 */
export function requestHeaders(req: SnippetRequest): Array<[string, string]> {
  return req.body?.kind === 'multipart'
    ? withoutHeader(req.headers, 'content-type')
    : [...req.headers];
}

/** A `Content-Disposition` parameter value, escaped as browsers do (`"`, CR and LF). */
function dispositionValue(text: string): string {
  return text.replace(/"/g, '%22').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

/**
 * The header block of a multipart part (ending in the blank line), for languages whose HTTP
 * library has no form builder. Files default to `application/octet-stream`, as browsers send.
 */
export function partHeaders(part: SnippetPart): string {
  const filename =
    part.kind === 'file' ? `; filename="${dispositionValue(baseName(part.path))}"` : '';
  const type = part.contentType ?? (part.kind === 'file' ? 'application/octet-stream' : undefined);
  return (
    `Content-Disposition: form-data; name="${dispositionValue(part.name)}"${filename}\r\n` +
    (type ? `Content-Type: ${type}\r\n` : '') +
    '\r\n'
  );
}

/** Indents every non-empty line by `prefix`. */
export function indent(lines: readonly string[], prefix: string): string[] {
  return lines.map((line) => (line === '' ? line : prefix + line));
}
