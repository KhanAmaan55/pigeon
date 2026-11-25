/**
 * Language support for `CodeEditor`, loaded on first use so the language packages stay out of
 * the initial bundle (Vite splits each dynamic import into its own chunk).
 */

import type { StreamParser } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import type { GraphQLSchema } from 'graphql';

export const CODE_LANGUAGES = ['json', 'xml', 'html', 'javascript', 'graphql', 'text'] as const;

/**
 * Highlighting only, for read-only code such as the Code tab's snippets (PIGN-050): ported
 * CodeMirror 5 modes from `@codemirror/legacy-modes`.
 */
export const SNIPPET_LANGUAGES = [
  'shell',
  'powershell',
  'python',
  'go',
  'java',
  'csharp',
  'kotlin',
  'dart',
  'php',
  'ruby',
  'swift',
  'rust',
] as const;

export type CodeLanguage = (typeof CODE_LANGUAGES)[number] | (typeof SNIPPET_LANGUAGES)[number];

export interface LanguageOptions {
  /** GraphQL (PIGN-055): schema-aware completion, diagnostics and hover docs. */
  graphqlSchema?: GraphQLSchema | null;
  onShowInDocs?: (type: string) => void;
}

type SnippetLanguage = (typeof SNIPPET_LANGUAGES)[number];

/** Each legacy mode, imported on demand (one chunk per module; clike holds the C-like ones). */
const LEGACY_MODES: Record<SnippetLanguage, () => Promise<StreamParser<unknown>>> = {
  shell: async () => (await import('@codemirror/legacy-modes/mode/shell')).shell,
  powershell: async () => (await import('@codemirror/legacy-modes/mode/powershell')).powerShell,
  python: async () => (await import('@codemirror/legacy-modes/mode/python')).python,
  go: async () => (await import('@codemirror/legacy-modes/mode/go')).go,
  java: async () => (await import('@codemirror/legacy-modes/mode/clike')).java,
  csharp: async () => (await import('@codemirror/legacy-modes/mode/clike')).csharp,
  kotlin: async () => (await import('@codemirror/legacy-modes/mode/clike')).kotlin,
  dart: async () => (await import('@codemirror/legacy-modes/mode/clike')).dart,
  php: async () => (await import('./php')).php,
  ruby: async () => (await import('@codemirror/legacy-modes/mode/ruby')).ruby,
  swift: async () => (await import('@codemirror/legacy-modes/mode/swift')).swift,
  rust: async () => (await import('@codemirror/legacy-modes/mode/rust')).rust,
};

const legacyLanguages = new Map<SnippetLanguage, Promise<Extension>>();

function legacyLanguage(language: SnippetLanguage): Promise<Extension> {
  let loaded = legacyLanguages.get(language);
  if (!loaded) {
    loaded = Promise.all([import('@codemirror/language'), LEGACY_MODES[language]()]).then(
      ([{ StreamLanguage }, parser]) => StreamLanguage.define(parser),
    );
    // A failed chunk load is retried next time.
    loaded.catch(() => legacyLanguages.delete(language));
    legacyLanguages.set(language, loaded);
  }
  return loaded;
}

/** The extensions for `language`; `lint` adds JSON syntax diagnostics (inline + gutter). */
export async function loadLanguage(
  language: CodeLanguage,
  lint: boolean,
  options: LanguageOptions = {},
): Promise<Extension> {
  switch (language) {
    case 'json': {
      const { json, jsonParseLinter } = await import('@codemirror/lang-json');
      if (!lint) return json();
      const { linter, lintGutter } = await import('@codemirror/lint');
      return [json(), linter(jsonParseLinter(), { delay: 300 }), lintGutter()];
    }
    case 'xml':
      return (await import('@codemirror/lang-xml')).xml();
    case 'html':
      return (await import('@codemirror/lang-html')).html();
    case 'javascript':
      return (await import('@codemirror/lang-javascript')).javascript();
    case 'graphql': {
      // cm6-graphql's parser always; completion, diagnostics and hover once a schema is known.
      const { loadGraphqlRuntime } = await import('../../features/graphql/load');
      const runtime = await loadGraphqlRuntime();
      return runtime.graphqlEditorExtension(options.graphqlSchema ?? null, {
        ...(options.onShowInDocs ? { onShowInDocs: options.onShowInDocs } : {}),
      });
    }
    case 'text':
      return [];
    default:
      return legacyLanguage(language);
  }
}
