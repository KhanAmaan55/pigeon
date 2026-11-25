/**
 * PHP code (no HTML around it) for read-only snippets (PIGN-050), via the C-like mode:
 * `@codemirror/legacy-modes` has no PHP mode of its own. Loaded on demand (./languages.ts).
 */

import type { StreamParser, StringStream } from '@codemirror/language';
import { clike } from '@codemirror/legacy-modes/mode/clike';

const words = (text: string) => Object.fromEntries(text.split(' ').map((w) => [w, true]));

export const php: StreamParser<unknown> = clike({
  name: 'php',
  keywords: words(
    'abstract and as break case catch class clone const continue declare default do echo else ' +
      'elseif enum extends final finally fn for foreach function global if implements include ' +
      'instanceof interface match namespace new or print private protected public readonly ' +
      'require return static switch throw trait try use var while xor yield',
  ),
  atoms: words('true false null TRUE FALSE NULL'),
  builtin: words(
    'curl_init curl_setopt_array curl_exec curl_error curl_getinfo file_get_contents isset ' +
      'empty array list',
  ),
  multiLineStrings: true,
  hooks: {
    $: (stream: StringStream) => {
      stream.eatWhile(/[\w$]/);
      return 'variable-2';
    },
    '#': (stream: StringStream) => {
      stream.skipToEnd();
      return 'comment';
    },
    '<': (stream: StringStream) => (stream.match('?php') ? 'meta' : false),
  },
});
